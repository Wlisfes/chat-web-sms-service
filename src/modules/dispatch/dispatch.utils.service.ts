import { Injectable, Logger } from '@nestjs/common'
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
    private async fetchSublishSubmit(payload: constants.MessageSubmitPayload, op) {
        // return await this.publish(payload).then(async () => {
        //     return await fetchResolver({ message: 'success', payload })
        // })
        return await this.rabbitmqService.publish(constants.SMS_EXCHANGE, constants.SMS_SUBMIT_ROUTING_KEY, payload, {
            messageId: payload.msgId
        })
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
