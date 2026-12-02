import { Body, Post } from '@nestjs/common'
import { ApiServiceDecorator, ApifoxController } from '@wlisfes/chat-web-base-schema/decorator'
import { CurrentPrincipal, type AuthPrincipal } from '@wlisfes/chat-web-base-schema/auth'
import { SmsSendService } from '@/modules/send/send.service'
import * as SmsSendDto from '@/modules/send/dto/send.dto'

/** 与内部任务控制器同前缀，只增加客户 mine 创建，不改 /task/create 入参。 */
@ApifoxController('短信服务-客户发送任务', 'task', { bearerAuth: true })
export class SmsCustomerTaskController {
    constructor(private readonly smsSendService: SmsSendService) {}

    @ApiServiceDecorator(Post('mine/create'), {
        operation: { summary: '当前登录客户创建网页发送任务' },
        request: { source: 'body', type: SmsSendDto.CreateMineSmsTaskDto },
        response: { type: SmsSendDto.SmsMineTaskCreatedDto, description: '已创建的网页发送任务' }
    })
    public async httpBaseSmsCreateMineTask(
        @CurrentPrincipal() principal: AuthPrincipal,
        @Body() body: SmsSendDto.CreateMineSmsTaskDto
    ): Promise<SmsSendDto.SmsMineTaskCreatedDto> {
        return this.smsSendService.httpBaseSmsCreateMineTask(principal, body)
    }
}
