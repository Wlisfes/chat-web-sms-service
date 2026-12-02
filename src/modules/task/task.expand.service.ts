import { Injectable, Logger } from '@nestjs/common'
import { InjectRepository, Repository } from '@wlisfes/chat-web-base-schema/database'
import { RabbitmqService } from '@wlisfes/chat-web-base-schema/rabbitmq'
import { snowflakeResolve } from '@wlisfes/chat-web-base-schema/utils'
import { SmsBillingService } from '@/modules/billing/billing.service'
import { SMS_NUMBER_FILE_VALID_SUFFIX } from '@/modules/file/file.constants'
import { parseNormalizedNumbers } from '@/modules/file/file.parse'
import { type ParsedSmsNumber } from '@/modules/file/file.phone'
import { SmsFileStorage } from '@/modules/file/file.storage'
import { SMS_EXCHANGE, SMS_SUBMIT_ROUTING_KEY, type MessageSubmitPayload } from '@/modules/dispatch/dispatch.constants'
import { type SmsQuoteSnapshot } from '@/modules/send/send.compose'
import * as Schema from '@wlisfes/chat-web-base-schema'

/** 到点后展开号码、写发送记录并进入提交通道。可由到点消费者调用。 */
@Injectable()
export class SmsTaskExpandService {
    private readonly logger = new Logger(SmsTaskExpandService.name)

    constructor(
        @InjectRepository(Schema.TbSmsTask) private readonly taskRepository: Repository<Schema.TbSmsTask>,
        @InjectRepository(Schema.TbSmsMessage) private readonly messageRepository: Repository<Schema.TbSmsMessage>,
        private readonly storage: SmsFileStorage,
        private readonly smsBillingService: SmsBillingService,
        private readonly rabbitmqService: RabbitmqService
    ) {}

    /** 展开已经置为发送中的任务。没有对象键的旧任务保持原行为，不在这里失败。 */
    public async expandSendingTask(taskKeyId: number): Promise<void> {
        const task = await this.taskRepository.findOne({ where: { keyId: taskKeyId } })
        if (!task || task.status !== Schema.TbSmsTaskStatus.SENDING || !task.fileKey?.startsWith('sms/nf/')) {
            return
        }
        const existing = await this.messageRepository.count({ where: { taskKeyId: task.keyId } })
        if (existing > 0) {
            await this.publishPending(task)
            return
        }
        try {
            const numbers = await this.readNumbers(task.fileKey)
            if (numbers.length === 0) {
                await this.fail(task, '没有有效号码或文件未校验完成')
                return
            }
            const priced = await this.price(task, numbers)
            if (priced.ok === false) {
                await this.fail(task, priced.reason)
                return
            }
            await this.insertMessages(task, priced.messages)
            await this.taskRepository.update(
                { keyId: task.keyId },
                {
                    totalCount: priced.messages.length,
                    chargeCount: priced.messages.reduce((sum, item) => sum + item.segments, 0),
                    amount: priced.messages.reduce((sum, item) => sum + item.price, 0),
                    currency: priced.currency
                }
            )
            await this.publishPending(task)
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error)
            this.logger.error('短信任务展开失败：taskKeyId=' + task.keyId + '，原因=' + message)
            await this.fail(task, message.includes('报价') ? message : '号码文件暂时无法读取')
        }
    }

    private async readNumbers(fileKey: string): Promise<ParsedSmsNumber[]> {
        const key = fileKey.endsWith(SMS_NUMBER_FILE_VALID_SUFFIX) ? fileKey : fileKey + SMS_NUMBER_FILE_VALID_SUFFIX
        const buffer = await this.storage.get(key)
        return parseNormalizedNumbers(buffer.toString('utf8'))
    }

    private async price(
        task: Schema.TbSmsTask,
        numbers: ParsedSmsNumber[]
    ): Promise<{ ok: true; messages: PricedMessage[]; currency: string } | { ok: false; reason: string }> {
        const snapshot = this.snapshotOf(task)
        const segments = Number(task.billingSegments) || 1
        const content = task.content?.trim()
        if (!content) {
            return { ok: false, reason: '短信内容为空，不能发送' }
        }
        let quotes = snapshot
        if (!quotes) {
            try {
                const live = await this.smsBillingService.findEffectiveQuotes(
                    task.userKeyId,
                    task.appKeyId,
                    numbers.map(item => item.countryCode)
                )
                quotes = {
                    quotes: [...live.values()].map(quote => ({
                        code: quote.code,
                        mcc: quote.mcc,
                        countryKeyId: quote.countryKeyId,
                        currency: quote.currency,
                        downLocal: Number(quote.downLocal)
                    }))
                }
            } catch {
                return { ok: false, reason: '报价暂时无法获取' }
            }
        }
        const byCode = new Map(quotes.quotes.map(item => [item.code, item]))
        const missing = [...new Set(numbers.map(item => item.countryCode))].filter(code => !byCode.has(code))
        if (missing.length > 0) {
            return { ok: false, reason: '没有生效报价：应用 ' + task.appAlias + ' 的国家区号 ' + missing.join('、') }
        }
        const currencies = new Set([...byCode.values()].map(item => item.currency))
        if (currencies.size !== 1) {
            return { ok: false, reason: '报价币种不一致，不能发送' }
        }
        const messages = numbers.map(number => {
            const quote = byCode.get(number.countryCode)
            return {
                number,
                countryKeyId: quote.countryKeyId,
                mcc: quote.mcc,
                currency: quote.currency,
                segments,
                price: Number(quote.downLocal) * segments,
                content
            }
        })
        return { ok: true, messages, currency: [...currencies][0] }
    }

    private snapshotOf(task: Schema.TbSmsTask): SmsQuoteSnapshot | null {
        const raw = task.quoteSnapshotJson as unknown as SmsQuoteSnapshot | null
        if (!raw || !Array.isArray(raw.quotes) || raw.quotes.length === 0) {
            return null
        }
        return raw
    }

    private async insertMessages(task: Schema.TbSmsTask, messages: PricedMessage[]): Promise<void> {
        const now = new Date()
        const encoding = task.encoding || Schema.TbSmsMessageEncoding.GSM7
        const contentLength = Number(task.renderedLength) || Array.from(messages[0]?.content ?? '').length
        for (let index = 0; index < messages.length; index += 200) {
            const batch = messages.slice(index, index + 200).map(item =>
                this.messageRepository.create({
                    msgId: snowflakeResolve(),
                    taskKeyId: task.keyId,
                    taskName: task.taskName,
                    userKeyId: task.userKeyId,
                    userName: task.userName,
                    userAlias: task.userAlias,
                    appKeyId: task.appKeyId,
                    appId: task.appId,
                    appAlias: task.appAlias,
                    type: task.type,
                    templateId: task.templateId,
                    countryKeyId: item.countryKeyId,
                    mcc: item.mcc,
                    countryCode: item.number.countryCode,
                    nationalNumber: item.number.nationalNumber,
                    toNumber: item.number.toNumber,
                    content: item.content,
                    encoding,
                    contentLength,
                    segments: item.segments,
                    currency: item.currency,
                    price: item.price,
                    submitTime: now,
                    sendStatus: Schema.TbSmsMessageSendStatus.PENDING
                })
            )
            await this.messageRepository.save(batch)
        }
    }

    private async publishPending(task: Schema.TbSmsTask): Promise<void> {
        while (true) {
            const pending = await this.messageRepository.find({
                where: { taskKeyId: task.keyId, sendStatus: Schema.TbSmsMessageSendStatus.PENDING },
                take: 200
            })
            if (pending.length === 0) {
                return
            }
            for (const message of pending) {
                const payload: MessageSubmitPayload = {
                    msgId: message.msgId,
                    userKeyId: message.userKeyId,
                    userName: message.userName,
                    appKeyId: message.appKeyId,
                    appId: message.appId,
                    type: message.type,
                    countryKeyId: message.countryKeyId,
                    mcc: message.mcc,
                    toNumber: message.toNumber,
                    content: message.content,
                    contentLength: message.contentLength,
                    encoding: message.encoding,
                    segments: message.segments,
                    price: message.price,
                    submitTime: new Date().toISOString(),
                    taskId: task.keyId,
                    taskName: task.taskName,
                    templateId: message.templateId
                }
                await this.rabbitmqService.publish(SMS_EXCHANGE, SMS_SUBMIT_ROUTING_KEY, payload, { messageId: message.msgId })
                await this.messageRepository.update(
                    { keyId: message.keyId },
                    { sendStatus: Schema.TbSmsMessageSendStatus.QUEUED, sendTime: new Date() }
                )
            }
        }
    }

    private async fail(task: Schema.TbSmsTask, reason: string): Promise<void> {
        await this.taskRepository.update(
            { keyId: task.keyId, status: Schema.TbSmsTaskStatus.SENDING },
            { status: Schema.TbSmsTaskStatus.FAILED, failureReason: reason.slice(0, 1024), endTime: new Date() }
        )
    }
}

interface PricedMessage {
    number: ParsedSmsNumber
    countryKeyId: number
    mcc: string
    currency: string
    segments: number
    price: number
    content: string
}
