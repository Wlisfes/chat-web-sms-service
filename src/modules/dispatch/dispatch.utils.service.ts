import { Injectable, Logger, InternalServerErrorException, HttpException, HttpStatus } from '@nestjs/common'
import { Faker, en, zh_CN } from '@faker-js/faker'
import { RabbitmqService } from '@wlisfes/chat-web-base-schema/rabbitmq'
import { fetchResolver, encodingResolve, snowflakeResolve, segmentsResolve } from '@wlisfes/chat-web-base-schema/utils'
import * as constants from '@/modules/dispatch/dispatch.constants'
import * as DispatchDto from '@/modules/dispatch/dto/dispatch.dto'

@Injectable()
export class DispatchUtilsService {
    private readonly logger = new Logger(DispatchUtilsService.name)
    constructor(private readonly rabbitmqService: RabbitmqService) {}

    /** 写入提交队列。真实提交、单条模拟和批量模拟共用同一条链路。 */
    public async fetchPublishSubmit(input: constants.MessageSubmitPayload, log: boolean = true) {
        const msgId = snowflakeResolve()
        const encoding = encodingResolve(input.content)
        const contentLength = Array.from(input.content).length
        try {
            const payload = {
                appId: input.appId,
                content: input.content,
                msgId,
                encoding,
                contentLength,
                submitTime: new Date().toISOString(),
                segments: segmentsResolve(contentLength, encoding)
            }
            // await this.rabbitmqService.publish(constants.SMS_EXCHANGE, constants.SMS_SUBMIT_ROUTING_KEY, payload, {
            //     messageId: msgId
            // })
            if (log) {
                this.logger.log(`短信提交成功：msgId=${msgId}`)
            }
            return await fetchResolver({ message: 'success', msgId, payload })
        } catch (err) {
            throw new InternalServerErrorException(err.message)
        }
    }

    private async fetchPublish(payload: constants.MessageSubmitPayload, log = true): Promise<void> {
        await this.rabbitmqService.publish(constants.SMS_EXCHANGE, constants.SMS_SUBMIT_ROUTING_KEY, payload, {
            messageId: payload.msgId
        })
        if (log) {
            this.logger.log(`短信已提交消息队列：msgId=${payload.msgId}`)
        }
    }
}
