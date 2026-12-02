import { Body, Post, UploadedFile, UseFilters, UseInterceptors } from '@nestjs/common'
import { FileInterceptor } from '@nestjs/platform-express'
import { ApiConsumes } from '@nestjs/swagger'
import { AffectedResponseDataDto, ApiServiceDecorator, ApifoxController } from '@wlisfes/chat-web-base-schema/decorator'
import { CurrentPrincipal, type AuthPrincipal } from '@wlisfes/chat-web-base-schema/auth'
import { SMS_NUMBER_FILE_MAX_BYTES } from '@/modules/file/file.constants'
import { SmsFileUploadExceptionFilter } from '@/modules/file/file.upload.filter'
import { SmsFileService, type UploadedNumberFile } from '@/modules/file/file.service'
import * as SmsFileDto from '@/modules/file/dto/file.dto'

@ApifoxController('短信服务-号码文件', 'file', { bearerAuth: true })
export class SmsFileController {
    constructor(private readonly smsFileService: SmsFileService) {}

    @UseFilters(SmsFileUploadExceptionFilter)
    @ApiConsumes('multipart/form-data')
    @ApiServiceDecorator(Post('mine/upload'), {
        operation: { summary: '当前登录客户上传号码文件' },
        consumes: ['multipart/form-data'],
        response: { type: SmsFileDto.SmsNumberFileResponseDto, description: '已入库的号码文件，状态为解析中' }
    })
    @UseInterceptors(FileInterceptor('file', { limits: { fileSize: SMS_NUMBER_FILE_MAX_BYTES } }))
    public async httpBaseSmsUploadMineFile(
        @CurrentPrincipal() principal: AuthPrincipal,
        @UploadedFile() file: UploadedNumberFile
    ): Promise<SmsFileDto.SmsNumberFileResponseDto> {
        return this.smsFileService.httpBaseSmsUploadMineFile(principal, file)
    }

    @ApiServiceDecorator(Post('mine/column'), {
        operation: { summary: '当前登录客户分页查询号码文件' },
        request: { source: 'body', type: SmsFileDto.ListMineSmsNumberFileDto },
        response: { type: SmsFileDto.SmsNumberFilePageResponseDto, description: '当前客户的号码文件分页数据' }
    })
    public async httpBaseSmsColumnMineFile(
        @CurrentPrincipal() principal: AuthPrincipal,
        @Body() body: SmsFileDto.ListMineSmsNumberFileDto
    ) {
        return this.smsFileService.httpBaseSmsColumnMineFile(principal, body)
    }

    @ApiServiceDecorator(Post('mine/resolve'), {
        operation: { summary: '当前登录客户查询号码文件详情' },
        request: { source: 'body', type: SmsFileDto.ResolverMineSmsNumberFileDto },
        response: { type: SmsFileDto.SmsNumberFileDetailResponseDto, description: '号码文件详情和无效样例' }
    })
    public async httpBaseSmsMineFileResolver(
        @CurrentPrincipal() principal: AuthPrincipal,
        @Body() body: SmsFileDto.ResolverMineSmsNumberFileDto
    ): Promise<SmsFileDto.SmsNumberFileDetailResponseDto> {
        return this.smsFileService.httpBaseSmsMineFileResolver(principal, body)
    }

    @ApiServiceDecorator(Post('mine/summary'), {
        operation: { summary: '当前登录客户查询号码文件汇总' },
        response: { type: SmsFileDto.SmsNumberFileSummaryResponseDto, description: '文件数、可用号码和待处理' }
    })
    public async httpBaseSmsSummaryMineFile(
        @CurrentPrincipal() principal: AuthPrincipal
    ): Promise<SmsFileDto.SmsNumberFileSummaryResponseDto> {
        return this.smsFileService.httpBaseSmsSummaryMineFile(principal)
    }

    @ApiServiceDecorator(Post('mine/select'), {
        operation: { summary: '当前登录客户查询可用于发送的号码文件' },
        response: { type: SmsFileDto.SmsNumberFileSelectPageDto, description: '已校验文件和还不能发送的文件数' }
    })
    public async httpBaseSmsSelectMineFile(@CurrentPrincipal() principal: AuthPrincipal): Promise<SmsFileDto.SmsNumberFileSelectPageDto> {
        return this.smsFileService.httpBaseSmsSelectMineFile(principal)
    }

    @ApiServiceDecorator(Post('mine/delete'), {
        operation: { summary: '当前登录客户删除号码文件' },
        request: { source: 'body', type: SmsFileDto.DeleteMineSmsNumberFileDto },
        response: { type: AffectedResponseDataDto, description: '删除结果。已创建的任务不受影响' }
    })
    public async httpBaseSmsDeleteMineFile(
        @CurrentPrincipal() principal: AuthPrincipal,
        @Body() body: SmsFileDto.DeleteMineSmsNumberFileDto
    ): Promise<AffectedResponseDataDto> {
        return this.smsFileService.httpBaseSmsDeleteMineFile(principal, body)
    }
}
