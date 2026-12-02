import { Body, Post } from '@nestjs/common'
import { ApiServiceDecorator, ApifoxController } from '@wlisfes/chat-web-base-schema/decorator'
import { CurrentPrincipal, type AuthPrincipal } from '@wlisfes/chat-web-base-schema/auth'
import { SmsRecordService } from '@/modules/record/record.service'
import * as SmsRecordDto from '@/modules/record/dto/record.dto'

@ApifoxController('短信服务-发送统计', 'stat', { bearerAuth: true })
export class SmsStatController {
    constructor(private readonly smsRecordService: SmsRecordService) {}

    @ApiServiceDecorator(Post('mine/summary'), {
        operation: { summary: '当前登录客户按时间范围汇总发送统计' },
        request: { source: 'body', type: SmsRecordDto.SmsStatQueryDto },
        response: { type: SmsRecordDto.SmsStatResponseDto, description: '提交、成功、失败、送达率和分组汇总' }
    })
    public async httpBaseSmsSummaryMineStat(
        @CurrentPrincipal() principal: AuthPrincipal,
        @Body() body: SmsRecordDto.SmsStatQueryDto
    ): Promise<SmsRecordDto.SmsStatResponseDto> {
        return this.smsRecordService.httpBaseSmsSummaryMineStat(principal, body)
    }
}
