import { BadRequestException, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common'
import { InjectRepository, Repository } from '@wlisfes/chat-web-base-schema/database'
import { FeignClientCrmManager, resolveFeignServiceAuthorization } from '@wlisfes/chat-web-base-schema/feign'
import { type AuthPrincipal } from '@wlisfes/chat-web-base-schema/auth'
import { ConfigService } from '@nestjs/config'
import { SmsAppUtilsService } from '@/modules/app/app.utils.service'
import { SmsBillingService } from '@/modules/billing/billing.service'
import { resolveCustomerKeyId } from '@/modules/customer/customer-principal'
import { SMS_MANUAL_NUMBER_SUFFIX, SMS_NUMBER_FILE_VALID_SUFFIX } from '@/modules/file/file.constants'
import { formatNormalizedNumbers, parseNormalizedNumbers } from '@/modules/file/file.parse'
import { inspectSmsNumber, type ParsedSmsNumber } from '@/modules/file/file.phone'
import { SmsFileStorage } from '@/modules/file/file.storage'
import { SmsTaskQueueService } from '@/modules/task/task.queue.service'
import { SmsTemplateUtilsService } from '@/modules/template/template.utils.service'
import {
    measureSmsContent,
    renderSmsTemplate,
    resolveSchedule,
    resolveWebSourceLabel,
    SMS_RENDERED_LENGTH_MAX,
    toDisplayAmount,
    type SmsQuoteSnapshot
} from '@/modules/send/send.compose'
import * as SmsSendDto from '@/modules/send/dto/send.dto'
import * as Schema from '@wlisfes/chat-web-base-schema'

interface PreparedSend {
    reasons: string[]
    app?: Schema.TbSmsApp
    template?: Schema.TbSmsTemplate
    rendered?: string
    measure?: ReturnType<typeof measureSmsContent>
    planTime?: Date | null
    numbers: ParsedSmsNumber[]
    fileKey?: string
    fileName?: string | null
    snapshot?: SmsQuoteSnapshot
    storedAmount: number | null
    currency: string | null
    countries: SmsSendDto.SmsQuoteCountryDto[]
}

/** 客户网页发送。预览不落任务，创建才写 source=web 的任务。 */
@Injectable()
export class SmsSendService {
    private readonly logger = new Logger(SmsSendService.name)

    constructor(
        @InjectRepository(Schema.TbSmsTask) private readonly taskRepository: Repository<Schema.TbSmsTask>,
        @InjectRepository(Schema.TbSmsNumberFile) private readonly fileRepository: Repository<Schema.TbSmsNumberFile>,
        private readonly smsAppUtilsService: SmsAppUtilsService,
        private readonly smsTemplateUtilsService: SmsTemplateUtilsService,
        private readonly smsBillingService: SmsBillingService,
        private readonly smsTaskQueueService: SmsTaskQueueService,
        private readonly storage: SmsFileStorage,
        private readonly crmClient: FeignClientCrmManager,
        private readonly configService: ConfigService
    ) {}

    /** 按本次内容估算报价，不创建任务。报价查询失败走错误响应。 */
    public async httpBaseSmsPreviewMineQuote(
        principal: AuthPrincipal,
        body: SmsSendDto.PreviewMineSmsQuoteDto
    ): Promise<SmsSendDto.SmsQuotePreviewResponseDto> {
        const prepared = await this.prepare(principal, body, true)
        return this.toPreview(prepared)
    }

    /** 创建网页发送任务。阻断原因放进错误 message，不落任务。 */
    public async httpBaseSmsCreateMineTask(
        principal: AuthPrincipal,
        body: SmsSendDto.CreateMineSmsTaskDto
    ): Promise<SmsSendDto.SmsMineTaskCreatedDto> {
        const userKeyId = resolveCustomerKeyId(principal)
        const prepared = await this.prepare(principal, body, false)
        if (prepared.reasons.length > 0) {
            throw new BadRequestException(prepared.reasons[0])
        }
        if (!prepared.app || !prepared.template || !prepared.rendered || !prepared.measure || !prepared.snapshot || !prepared.currency) {
            throw new BadRequestException(prepared.reasons[0] || '不能发送')
        }
        let fileKey = prepared.fileKey
        const fileName = prepared.fileName ?? null
        if (body.recipientMode === 'manual') {
            fileKey = this.storage.createFileKey(userKeyId) + SMS_MANUAL_NUMBER_SUFFIX
            await this.storage.put(
                fileKey + SMS_NUMBER_FILE_VALID_SUFFIX,
                Buffer.from(formatNormalizedNumbers(prepared.numbers), 'utf8'),
                'text/plain'
            )
        }
        const user = await this.crmClient
            .httpBaseCrmUserResolver(resolveFeignServiceAuthorization(this.configService), { keyId: userKeyId })
            .catch(error => {
                this.logger.error('读取客户快照失败：' + (error instanceof Error ? error.message : String(error)))
                throw new ServiceUnavailableException('客户信息暂时无法获取')
            })
        const task = await this.taskRepository.save(
            this.taskRepository.create({
                taskName: body.taskName.trim().slice(0, 128),
                userKeyId,
                userName: user.name,
                userAlias: user.alias,
                appKeyId: prepared.app.keyId,
                appId: prepared.app.appId,
                appAlias: prepared.app.appAlias,
                type: prepared.app.type,
                content: prepared.rendered,
                templateId: prepared.template.templateId,
                currency: prepared.currency,
                planTime: prepared.planTime,
                status: Schema.TbSmsTaskStatus.PENDING,
                source: Schema.TbSmsTaskSource.WEB,
                inputMode: body.recipientMode === 'file' ? Schema.TbSmsTaskInputMode.FILE : Schema.TbSmsTaskInputMode.MANUAL,
                fileKey,
                fileName,
                variablesJson: (body.variables ?? null) as unknown as Record<string, unknown>,
                renderedLength: prepared.measure.renderedLength,
                encoding: prepared.measure.encoding,
                billingSegments: prepared.measure.billingSegments,
                quoteSnapshotJson: prepared.snapshot as unknown as Record<string, unknown>,
                totalCount: prepared.numbers.length,
                successCount: 0,
                failCount: 0,
                cancelCount: 0,
                chargeCount: prepared.measure.billingSegments * prepared.numbers.length,
                amount: prepared.storedAmount ?? 0,
                version: 1,
                failureReason: null,
                createBy: principal.uid,
                modifyBy: principal.uid
            })
        )
        await this.smsTaskQueueService.enqueueAfterSave(task)
        return {
            keyId: task.keyId,
            sourceLabel: resolveWebSourceLabel(task.inputMode, task.fileName),
            status: task.status
        }
    }

    private async prepare(
        principal: AuthPrincipal,
        body: SmsSendDto.PreviewMineSmsQuoteDto | SmsSendDto.CreateMineSmsTaskDto,
        preview: boolean
    ): Promise<PreparedSend> {
        const userKeyId = resolveCustomerKeyId(principal)
        const reasons: string[] = []
        const prepared: PreparedSend = { reasons, numbers: [], storedAmount: null, currency: null, countries: [] }
        const app = await this.loadApp(userKeyId, body.appKeyId, reasons)
        const template = app ? await this.loadTemplate(userKeyId, app, body.templateKeyId, reasons) : undefined
        prepared.app = app
        prepared.template = template
        const rendered = this.render(body, template, reasons)
        if (rendered) {
            prepared.rendered = rendered
            prepared.measure = measureSmsContent(rendered)
            if (prepared.measure.renderedLength > SMS_RENDERED_LENGTH_MAX) {
                reasons.push('渲染后超过 1000 字，不能发送')
            }
        }
        if (!preview) {
            const schedule = resolveSchedule('planTime' in body ? body.planTime : undefined)
            if (schedule.ok === false) {
                reasons.push(schedule.reason)
            } else {
                prepared.planTime = schedule.planTime
            }
        }
        const numbers = await this.loadNumbers(userKeyId, body, reasons)
        prepared.numbers = numbers.numbers
        prepared.fileKey = numbers.fileKey
        prepared.fileName = numbers.fileName
        if (prepared.measure && numbers.numbers.length > 0 && app && reasons.length === 0) {
            await this.price(userKeyId, app, prepared, preview)
        } else if (numbers.numbers.length > 0 && app && reasons.length === 0) {
            await this.price(userKeyId, app, prepared, preview)
        }
        return prepared
    }

    private render(
        body: SmsSendDto.PreviewMineSmsQuoteDto | SmsSendDto.CreateMineSmsTaskDto,
        template: Schema.TbSmsTemplate | undefined,
        reasons: string[]
    ): string | undefined {
        if ('variables' in body || !('content' in body)) {
            if (!template) {
                return undefined
            }
            const rendered = renderSmsTemplate(template.content, this.stringVariables('variables' in body ? body.variables : undefined))
            if (rendered.ok === false) {
                reasons.push('变量未填：' + rendered.missing.join('、'))
                return undefined
            }
            return rendered.content
        }
        const content = body.content?.trim()
        if (content) {
            return content
        }
        if (!template) {
            return undefined
        }
        return template.content
    }

    private async loadApp(userKeyId: number, appKeyId: number, reasons: string[]): Promise<Schema.TbSmsApp | undefined> {
        try {
            const app = await this.smsAppUtilsService.findRequired(appKeyId)
            if (app.userKeyId !== userKeyId) {
                reasons.push('无权使用该短信应用')
                return undefined
            }
            if (app.status !== Schema.TbSmsAppStatus.ACTIVE) {
                reasons.push('短信应用未激活，不能发送')
                return undefined
            }
            return app
        } catch {
            reasons.push('短信应用未激活，不能发送')
            return undefined
        }
    }

    private async loadTemplate(
        userKeyId: number,
        app: Schema.TbSmsApp,
        templateKeyId: number,
        reasons: string[]
    ): Promise<Schema.TbSmsTemplate | undefined> {
        try {
            const template = await this.smsTemplateUtilsService.findRequired(templateKeyId)
            if (template.userKeyId !== userKeyId) {
                reasons.push('无权使用该短信模板')
                return undefined
            }
            if (template.appKeyId !== app.keyId) {
                reasons.push('短信模板不属于该应用')
                return undefined
            }
            if (template.audit !== Schema.TbSmsTemplateAudit.PASSED) {
                reasons.push('短信模板未通过审核，不能发送')
                return undefined
            }
            return template
        } catch {
            reasons.push('短信模板未通过审核，不能发送')
            return undefined
        }
    }

    private async loadNumbers(
        userKeyId: number,
        body: SmsSendDto.PreviewMineSmsQuoteDto | SmsSendDto.CreateMineSmsTaskDto,
        reasons: string[]
    ): Promise<{ numbers: ParsedSmsNumber[]; fileKey?: string; fileName?: string | null }> {
        if (body.recipientMode === 'file') {
            if (!body.fileKeyId) {
                reasons.push('没有有效号码或文件未校验完成')
                return { numbers: [] }
            }
            const file = await this.fileRepository.findOne({ where: { keyId: body.fileKeyId, userKeyId } })
            if (!file || file.status !== Schema.TbSmsNumberFileStatus.VALIDATED || file.validCount < 1) {
                reasons.push('没有有效号码或文件未校验完成')
                return { numbers: [] }
            }
            try {
                const numbers = parseNormalizedNumbers(
                    (await this.storage.get(file.fileKey + SMS_NUMBER_FILE_VALID_SUFFIX)).toString('utf8')
                )
                if (numbers.length < 1) {
                    reasons.push('没有有效号码或文件未校验完成')
                    return { numbers: [] }
                }
                return { numbers, fileKey: file.fileKey, fileName: file.fileName }
            } catch {
                reasons.push('没有有效号码或文件未校验完成')
                return { numbers: [] }
            }
        }
        const countryCode = body.countryCode?.trim() || '86'
        const rawNumbers = body.numbers ?? []
        if (rawNumbers.length < 1) {
            reasons.push('没有有效号码或文件未校验完成')
            return { numbers: [], fileName: null }
        }
        const numbers: ParsedSmsNumber[] = []
        const invalid = new Set<string>()
        const seen = new Set<string>()
        for (const raw of rawNumbers) {
            const checked = inspectSmsNumber(countryCode, raw)
            if (checked.ok === false) {
                invalid.add(checked.reason)
                continue
            }
            if (seen.has(checked.value.toNumber)) {
                continue
            }
            seen.add(checked.value.toNumber)
            numbers.push(checked.value)
        }
        if (invalid.size > 0) {
            reasons.push([...invalid][0])
        }
        if (numbers.length < 1) {
            reasons.push('没有有效号码或文件未校验完成')
        }
        return { numbers, fileName: null }
    }

    private async price(userKeyId: number, app: Schema.TbSmsApp, prepared: PreparedSend, preview: boolean): Promise<void> {
        const counts = new Map<string, number>()
        for (const number of prepared.numbers) {
            counts.set(number.countryCode, (counts.get(number.countryCode) ?? 0) + 1)
        }
        let quotes: Map<string, Schema.TbSmsQuote>
        try {
            quotes = await this.smsBillingService.findEffectiveQuotes(userKeyId, app.keyId, [...counts.keys()])
        } catch (error) {
            this.logger.error('读取生效报价失败：' + (error instanceof Error ? error.message : String(error)))
            if (preview) {
                throw new ServiceUnavailableException('报价暂时无法获取')
            }
            prepared.reasons.push('报价暂时无法获取')
            return
        }
        const segments = prepared.measure?.billingSegments ?? 1
        const countries: SmsSendDto.SmsQuoteCountryDto[] = []
        const missing: string[] = []
        let storedAmount = 0
        for (const [code, count] of counts) {
            const quote = quotes.get(code)
            if (!quote) {
                missing.push(code)
                countries.push({
                    country: code,
                    count,
                    amount: null,
                    currency: null,
                    missing: true,
                    reason: '没有生效报价：应用 ' + app.appAlias + ' 的国家区号 ' + code
                })
                continue
            }
            const lineStored = Number(quote.downLocal) * segments * count
            storedAmount += lineStored
            countries.push({
                country: code,
                count,
                amount: toDisplayAmount(lineStored),
                currency: quote.currency,
                missing: false,
                reason: null
            })
        }
        prepared.countries = countries
        if (missing.length > 0) {
            prepared.reasons.push('没有生效报价：应用 ' + app.appAlias + ' 的国家区号 ' + missing.join('、'))
            return
        }
        const currencies = new Set(countries.map(item => item.currency).filter((item): item is string => Boolean(item)))
        if (currencies.size !== 1) {
            prepared.reasons.push('报价币种不一致，不能发送')
            return
        }
        prepared.storedAmount = storedAmount
        prepared.currency = [...currencies][0]
        prepared.snapshot = {
            quotes: [...counts.keys()].map(code => {
                const quote = quotes.get(code)
                return {
                    code,
                    mcc: quote.mcc,
                    countryKeyId: quote.countryKeyId,
                    currency: quote.currency,
                    downLocal: Number(quote.downLocal)
                }
            })
        }
    }

    private stringVariables(variables: Record<string, string> | undefined): Record<string, string> | undefined {
        if (!variables) {
            return undefined
        }
        const result: Record<string, string> = {}
        for (const [key, value] of Object.entries(variables)) {
            if (typeof value === 'string') {
                result[key] = value
            }
        }
        return result
    }

    private toPreview(prepared: PreparedSend): SmsSendDto.SmsQuotePreviewResponseDto {
        const available = prepared.reasons.length === 0 && prepared.storedAmount !== null
        return {
            available,
            reason: prepared.reasons[0] ?? null,
            amount: available ? toDisplayAmount(prepared.storedAmount) : null,
            currency: available ? prepared.currency : null,
            countries: prepared.countries
        }
    }
}
