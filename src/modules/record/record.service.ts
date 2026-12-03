import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common'
import { InjectRepository, DataBaseService, In, Repository } from '@wlisfes/chat-web-base-schema/database'
import { PageResult, isNotEmpty } from '@wlisfes/chat-web-base-schema/utils'
import { type AuthPrincipal } from '@wlisfes/chat-web-base-schema/auth'
import { resolveCustomerKeyId } from '@/modules/customer/customer-principal'
import { maskSmsNumber, splitSmsNumber } from '@/modules/file/file.phone'
import { isFailedStatus, isSubmittedStatus, isSuccessStatus, resolveDeliveryRate, resolveSmsTypeLabel } from '@/modules/send/send.compose'
import { parsePlanTime } from '@/modules/task/task.utils.service'
import * as SmsRecordDto from '@/modules/record/dto/record.dto'
import * as Schema from '@wlisfes/chat-web-base-schema'

/** 当前客户的发送记录和发送统计。不建独立数仓，查询时汇总。 */
@Injectable()
export class SmsRecordService {
    constructor(
        @InjectRepository(Schema.TbSmsMessage) private readonly repository: Repository<Schema.TbSmsMessage>,
        @InjectRepository(Schema.TbSmsTemplate) private readonly templateRepository: Repository<Schema.TbSmsTemplate>,
        private readonly database: DataBaseService
    ) {}

    /** 分页查询当前客户的发送记录。号码打码，不返回完整号码。 */
    public async httpBaseSmsColumnMineRecord(
        principal: AuthPrincipal,
        body: SmsRecordDto.ListMineSmsRecordDto
    ): Promise<PageResult<SmsRecordDto.SmsRecordResponseDto>> {
        const userKeyId = resolveCustomerKeyId(principal)
        const range = this.resolveRange(body.startTime, body.endTime)
        return this.database.builder(this.repository, async qb => {
            qb.where('t.userKeyId = :userKeyId', { userKeyId })
            this.applyFilters(qb, body, range)
            qb.orderBy('t.submitTime', 'DESC').addOrderBy('t.keyId', 'DESC')
            qb.skip((body.page - 1) * body.size).take(body.size)
            const [list, total] = await qb.getManyAndCount()
            const names = await this.templateNames(
                userKeyId,
                list.map(item => item.templateId)
            )
            return { page: body.page, size: body.size, total, list: list.map(item => this.present(item, names)) }
        })
    }

    /** 当前客户的发送记录详情。同样不返回完整号码。 */
    public async httpBaseSmsMineRecordResolver(
        principal: AuthPrincipal,
        body: SmsRecordDto.ResolverMineSmsRecordDto
    ): Promise<SmsRecordDto.SmsRecordResponseDto> {
        const userKeyId = resolveCustomerKeyId(principal)
        const record = await this.repository.findOne({ where: { keyId: body.keyId, userKeyId } })
        if (!record) {
            throw new NotFoundException('发送记录不存在')
        }
        const names = await this.templateNames(userKeyId, [record.templateId])
        return this.present(record, names)
    }

    /** 按当前客户和时间范围汇总。没有按日序列。 */
    public async httpBaseSmsSummaryMineStat(
        principal: AuthPrincipal,
        body: SmsRecordDto.SmsStatQueryDto
    ): Promise<SmsRecordDto.SmsStatResponseDto> {
        const userKeyId = resolveCustomerKeyId(principal)
        const range = this.resolveRange(body.startTime, body.endTime, true)
        const rows = await this.repository
            .createQueryBuilder('t')
            .select('t.appKeyId', 'appKeyId')
            .addSelect('t.appAlias', 'appAlias')
            .addSelect('t.type', 'type')
            .addSelect('t.sendStatus', 'sendStatus')
            .addSelect('COUNT(1)', 'count')
            .where('t.userKeyId = :userKeyId', { userKeyId })
            .andWhere('t.submitTime >= :startTime AND t.submitTime <= :endTime', range)
            .groupBy('t.appKeyId')
            .addGroupBy('t.appAlias')
            .addGroupBy('t.type')
            .addGroupBy('t.sendStatus')
            .getRawMany<{ appKeyId: string; appAlias: string; type: string; sendStatus: string; count: string }>()
        return this.summarize(rows, await this.failureTop(userKeyId, range))
    }

    private present(record: Schema.TbSmsMessage, names: Map<string, string>): SmsRecordDto.SmsRecordResponseDto {
        const parts = splitSmsNumber(record.toNumber, record.countryCode, record.nationalNumber)
        const option = Schema.TbSmsMessageSendStatusDefinition.options.find(item => item.value === record.sendStatus)
        return {
            keyId: record.keyId,
            maskedPhone: maskSmsNumber(parts.countryCode, parts.nationalNumber),
            countryCode: parts.countryCode,
            appKeyId: record.appKeyId,
            appName: record.appAlias,
            templateId: record.templateId ?? null,
            templateName: record.templateId ? (names.get(record.templateId) ?? null) : null,
            sendStatus: record.sendStatus,
            status: record.sendStatus,
            statusLabel: option?.label ?? record.sendStatus,
            statusCode: record.statusCode ?? null,
            statusMessage: record.statusMessage ?? null,
            createTime: record.createTime ?? record.submitTime,
            sendTime: record.sendTime ?? record.submitTime
        }
    }

    private applyFilters(
        qb: { andWhere: (sql: string, params?: object) => void },
        body: SmsRecordDto.ListMineSmsRecordDto,
        range: { startTime?: Date; endTime?: Date }
    ): void {
        const phone = body.phone?.trim() || body.vague?.trim() || body.number?.trim()
        if (isNotEmpty(phone)) {
            qb.andWhere('t.toNumber LIKE :number', { number: '%' + phone + '%' })
        }
        if (isNotEmpty(body.appKeyId)) {
            qb.andWhere('t.appKeyId = :appKeyId', { appKeyId: body.appKeyId })
        }
        const sendStatus = body.sendStatus || body.status
        if (isNotEmpty(sendStatus)) {
            qb.andWhere('t.sendStatus = :sendStatus', { sendStatus })
        }
        if (range.startTime) {
            qb.andWhere('t.submitTime >= :startTime', { startTime: range.startTime })
        }
        if (range.endTime) {
            qb.andWhere('t.submitTime <= :endTime', { endTime: range.endTime })
        }
    }

    private resolveRange(startTime?: string, endTime?: string, required = false): { startTime?: Date; endTime?: Date } {
        if (required && (!startTime?.trim() || !endTime?.trim())) {
            throw new BadRequestException('开始时间和结束时间必填')
        }
        const start = startTime?.trim() ? parsePlanTime(startTime) : undefined
        const end = endTime?.trim() ? parsePlanTime(endTime) : undefined
        if (start && end && start.getTime() > end.getTime()) {
            throw new BadRequestException('开始时间不能晚于结束时间')
        }
        return { startTime: start, endTime: end }
    }

    private async templateNames(userKeyId: number, templateIds: Array<string | null | undefined>): Promise<Map<string, string>> {
        const ids = [...new Set(templateIds.filter((item): item is string => Boolean(item)))]
        if (ids.length === 0) {
            return new Map()
        }
        const templates = await this.templateRepository.find({ where: { userKeyId, templateId: In(ids) } })
        return new Map(templates.map(item => [item.templateId, item.templateName]))
    }

    private summarize(
        rows: Array<{ appKeyId: string; appAlias: string; type: string; sendStatus: string; count: string }>,
        failures: SmsRecordDto.SmsStatFailureDto[]
    ): SmsRecordDto.SmsStatResponseDto {
        const apps = new Map<number, SmsRecordDto.SmsStatAppDto>()
        const types = new Map<string, SmsRecordDto.SmsStatTypeDto>()
        let submitted = 0
        let success = 0
        let failed = 0
        let delivered = 0
        for (const row of rows) {
            const count = Number(row.count) || 0
            const status = row.sendStatus
            if (status === Schema.TbSmsMessageSendStatus.DELIVERED) {
                delivered += count
            }
            if (!isSubmittedStatus(status)) {
                continue
            }
            submitted += count
            const successCount = isSuccessStatus(status) ? count : 0
            const failedCount = isFailedStatus(status) ? count : 0
            success += successCount
            failed += failedCount
            const appKeyId = Number(row.appKeyId)
            const app = apps.get(appKeyId) ?? { appKeyId, appName: row.appAlias, submitted: 0, success: 0, failed: 0 }
            app.submitted += count
            app.success += successCount
            app.failed += failedCount
            apps.set(appKeyId, app)
            const label = resolveSmsTypeLabel(row.type)
            const typeKey = label === '其他' ? 'OTHER' : row.type
            const typeRow = types.get(typeKey) ?? { type: typeKey, label, submitted: 0, success: 0, failed: 0 }
            typeRow.submitted += count
            typeRow.success += successCount
            typeRow.failed += failedCount
            types.set(typeKey, typeRow)
        }
        return {
            submitted,
            success,
            failed,
            deliveryRate: resolveDeliveryRate(delivered, submitted),
            apps: [...apps.values()].sort((left, right) => right.submitted - left.submitted),
            types: [...types.values()],
            failures
        }
    }

    /** 失败原因最多 5 条。比例分母是该时间范围内的失败总数，不是前几名的合计。 */
    private async failureTop(userKeyId: number, range: { startTime?: Date; endTime?: Date }): Promise<SmsRecordDto.SmsStatFailureDto[]> {
        const failedTotal = await this.countFailures(userKeyId, range)
        if (!failedTotal) {
            return []
        }
        const rows = await this.failureQuery(userKeyId, range)
            .select('t.statusCode', 'statusCode')
            .addSelect('t.statusMessage', 'statusMessage')
            .addSelect('COUNT(1)', 'count')
            .groupBy('t.statusCode')
            .addGroupBy('t.statusMessage')
            .orderBy('count', 'DESC')
            .limit(5)
            .getRawMany<{ statusCode: string | null; statusMessage: string | null; count: string }>()
        return rows.map(row => ({
            statusMessage: row.statusMessage || '—',
            statusCode: row.statusCode || '—',
            count: Number(row.count) || 0,
            ratio: Math.round(((Number(row.count) || 0) / failedTotal) * 10000) / 100
        }))
    }

    /** 时间范围内提交失败和发送失败的条数。失败原因为空的记录也计入。 */
    private async countFailures(userKeyId: number, range: { startTime?: Date; endTime?: Date }): Promise<number> {
        const row = await this.failureQuery(userKeyId, range).select('COUNT(1)', 'count').getRawOne<{ count: string }>()
        return Number(row?.count) || 0
    }

    private failureQuery(userKeyId: number, range: { startTime?: Date; endTime?: Date }) {
        return this.repository
            .createQueryBuilder('t')
            .where('t.userKeyId = :userKeyId', { userKeyId })
            .andWhere('t.submitTime >= :startTime AND t.submitTime <= :endTime', range)
            .andWhere('t.sendStatus IN (:...failed)', {
                failed: [Schema.TbSmsMessageSendStatus.REJECTED, Schema.TbSmsMessageSendStatus.FAILED]
            })
    }
}
