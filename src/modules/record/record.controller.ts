import { Body, Post } from '@nestjs/common'
import { ApiServiceDecorator, ApifoxController } from '@wlisfes/chat-web-base-schema/decorator'
import { CurrentPrincipal, type AuthPrincipal } from '@wlisfes/chat-web-base-schema/auth'
import { SmsRecordService } from '@/modules/record/record.service'
import * as SmsRecordDto from '@/modules/record/dto/record.dto'

@ApifoxController('短信服务-发送记录', 'record', { bearerAuth: true })
export class SmsRecordController {
    constructor(private readonly smsRecordService: SmsRecordService) {}

    @ApiServiceDecorator(Post('mine/column'), {
        operation: { summary: '当前登录客户分页查询发送记录' },
        request: { source: 'body', type: SmsRecordDto.ListMineSmsRecordDto },
        response: { type: SmsRecordDto.SmsRecordPageResponseDto, description: '打码后的发送记录' }
    })
    public async httpBaseSmsColumnMineRecord(
        @CurrentPrincipal() principal: AuthPrincipal,
        @Body() body: SmsRecordDto.ListMineSmsRecordDto
    ) {
        return this.smsRecordService.httpBaseSmsColumnMineRecord(principal, body)
    }

    @ApiServiceDecorator(Post('mine/resolve'), {
        operation: { summary: '当前登录客户查询发送记录详情' },
        request: { source: 'body', type: SmsRecordDto.ResolverMineSmsRecordDto },
        response: { type: SmsRecordDto.SmsRecordResponseDto, description: '打码后的发送记录详情' }
    })
    public async httpBaseSmsMineRecordResolver(
        @CurrentPrincipal() principal: AuthPrincipal,
        @Body() body: SmsRecordDto.ResolverMineSmsRecordDto
    ): Promise<SmsRecordDto.SmsRecordResponseDto> {
        return this.smsRecordService.httpBaseSmsMineRecordResolver(principal, body)
    }
}
