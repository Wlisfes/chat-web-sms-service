import { ConfirmChannel } from 'amqplib'
import { setupSmsTaskTopology } from '@/modules/task/task.topology'
import * as constants from '@/modules/dispatch/dispatch.constants'

/**
 * 声明提交队列和它的死信队列。SMS 和 SRM 每次（重新）连接都会执行，声明是幂等的。
 * 提交队列的参数必须与 SRM 声明的完全一致，否则后声明的一方会被 RabbitMQ 拒绝。
 */
export async function setupSmsTopology(channel: ConfirmChannel): Promise<void> {
    await channel.assertExchange(constants.SMS_EXCHANGE, 'direct', { durable: true })
    await channel.assertExchange(constants.SMS_DEAD_EXCHANGE, 'direct', { durable: true })
    await channel.assertQueue(constants.SMS_SUBMIT_DEAD_QUEUE, { durable: true })
    await channel.bindQueue(constants.SMS_SUBMIT_DEAD_QUEUE, constants.SMS_DEAD_EXCHANGE, constants.SMS_SUBMIT_DEAD_ROUTING_KEY)
    await channel.assertQueue(constants.SMS_SUBMIT_QUEUE, {
        durable: true,
        deadLetterExchange: constants.SMS_DEAD_EXCHANGE,
        deadLetterRoutingKey: constants.SMS_SUBMIT_DEAD_ROUTING_KEY
    })
    await channel.bindQueue(constants.SMS_SUBMIT_QUEUE, constants.SMS_EXCHANGE, constants.SMS_SUBMIT_ROUTING_KEY)
}

/** 声明本服务全部 RabbitMQ 拓扑。投递队列和任务队列共用同一个连接。 */
export async function setupSmsRabbitmqTopology(channel: ConfirmChannel): Promise<void> {
    await setupSmsTopology(channel)
    await setupSmsTaskTopology(channel)
}
