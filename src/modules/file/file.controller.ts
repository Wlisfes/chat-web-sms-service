import { Body, Get, Post, Query, Res, UseInterceptors } from '@nestjs/common'
import { SmsFileUtilsService, type SmsUploadedNumberFile } from '@/modules/file/file.utils.service'
import { AffectedResponseDataDto, ApiServiceDecorator, ApifoxController, UploadedFile } from '@wlisfes/chat-web-base-schema/decorator'
import { CurrentPrincipal, type AuthPrincipal } from '@wlisfes/chat-web-base-schema/auth'
import { SMS_NUMBER_FILE_MAX_UPLOAD_BYTES } from '@/modules/file/file.constants'
import { SmsFileService } from '@/modules/file/file.service'
import { FileInterceptor } from '@nestjs/platform-express'
import { ApiConsumes } from '@nestjs/swagger'
import { type Response } from 'express'
import * as SmsFileDto from '@/modules/file/dto/file.dto'

@ApifoxController('短信服务-号码文件', 'file', { bearerAuth: true })
export class SmsFileController {
    constructor(
        private readonly smsFileService: SmsFileService,
        private readonly smsFileUtilsService: SmsFileUtilsService
    ) {}

    @ApiServiceDecorator(Get('mine/template'), {
        operation: { summary: '下载号码文件模板' },
        request: { source: 'query', type: SmsFileDto.DownloadMineSmsFileTemplateDto },
        response: {
            type: String,
            contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            envelope: false,
            description: '第一列填写号码的 xlsx 模板'
        },
        produces: ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']
    })
    public async httpBaseSmsDownloadMineFileTemplate(
        @Query() query: SmsFileDto.DownloadMineSmsFileTemplateDto,
        @Res() response: Response
    ): Promise<void> {
        const buffer = await this.smsFileService.httpBaseSmsDownloadMineFileTemplate(query)
        response.set({
            'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(this.smsFileUtilsService.buildSmsNumberFileTemplateName())}`
        })
        response.send(buffer)
    }

    @ApiServiceDecorator(Get('enums'), {
        operation: { summary: '获取号码文件静态枚举' },
        response: { type: SmsFileDto.SmsFileEnumsResponseDto, description: '号码文件静态枚举' }
    })
    public async httpBaseSmsFileEnums(): Promise<SmsFileDto.SmsFileEnumsResponseDto> {
        return this.smsFileService.httpBaseSmsFileEnums()
    }

    @ApiServiceDecorator(Post('mine/column'), {
        operation: { summary: '当前登录客户分页查询自己的号码文件' },
        request: { source: 'body', type: SmsFileDto.ListMineSmsFileDto },
        response: { type: SmsFileDto.SmsFilePageResponseDto, description: '当前客户的号码文件分页数据' }
    })
    public async httpBaseSmsColumnMineFile(@CurrentPrincipal() principal: AuthPrincipal, @Body() body: SmsFileDto.ListMineSmsFileDto) {
        return this.smsFileService.httpBaseSmsColumnMineFile(principal, body)
    }

    @ApiServiceDecorator(Post('mine/select'), {
        operation: { summary: '当前登录客户查询自己的号码文件下拉' },
        request: { source: 'body', type: SmsFileDto.SelectMineSmsFileDto },
        response: { type: SmsFileDto.SmsFileSelectResponseDto, isArray: true, description: '当前客户的号码文件列表' }
    })
    public async httpBaseSmsSelectMineFile(
        @CurrentPrincipal() principal: AuthPrincipal,
        @Body() body: SmsFileDto.SelectMineSmsFileDto
    ): Promise<SmsFileDto.SmsFileSelectResponseDto[]> {
        return this.smsFileService.httpBaseSmsSelectMineFile(principal, body)
    }

    @ApiConsumes('multipart/form-data')
    @ApiServiceDecorator(Post('mine/upload'), {
        operation: { summary: '当前登录客户上传号码文件' },
        response: { type: SmsFileDto.SmsUploadFileResponseDto, description: '上传后的号码文件记录与临时下载地址' }
    })
    @UseInterceptors(FileInterceptor('file', { limits: { fileSize: SMS_NUMBER_FILE_MAX_UPLOAD_BYTES } }))
    public async httpBaseSmsUploadMineFile(
        @CurrentPrincipal() principal: AuthPrincipal,
        @UploadedFile({
            maxSize: SMS_NUMBER_FILE_MAX_UPLOAD_BYTES,
            maxSizeLabel: '100MB',
            maxSizeMessage: '号码文件不能超过100MB'
        })
        file: SmsUploadedNumberFile
    ): Promise<SmsFileDto.SmsUploadFileResponseDto> {
        return this.smsFileService.httpBaseSmsUploadMineFile(principal, file)
    }

    @ApiServiceDecorator(Post('mine/resolve'), {
        operation: { summary: '当前登录客户查询自己的号码文件详情' },
        request: { source: 'body', type: SmsFileDto.ResolverMineSmsFileDto },
        response: { type: SmsFileDto.SmsFileResolverResponseDto, description: '号码文件详情与临时下载地址' }
    })
    public async httpBaseSmsResolveMineFile(
        @CurrentPrincipal() principal: AuthPrincipal,
        @Body() body: SmsFileDto.ResolverMineSmsFileDto
    ): Promise<SmsFileDto.SmsFileResolverResponseDto> {
        return this.smsFileService.httpBaseSmsResolveMineFile(principal, body)
    }

    @ApiServiceDecorator(Post('mine/delete'), {
        operation: { summary: '当前登录客户删除自己的号码文件' },
        request: { source: 'body', type: SmsFileDto.DeleteMineSmsFileDto },
        response: { type: AffectedResponseDataDto, description: '删除结果' }
    })
    public async httpBaseSmsDeleteMineFile(
        @CurrentPrincipal() principal: AuthPrincipal,
        @Body() body: SmsFileDto.DeleteMineSmsFileDto
    ): Promise<AffectedResponseDataDto> {
        return this.smsFileService.httpBaseSmsDeleteMineFile(principal, body)
    }

    @ApiServiceDecorator(Post('mine/content'), {
        operation: { summary: '当前登录客户读取自己的号码文件内容预览' },
        request: { source: 'body', type: SmsFileDto.ContentMineSmsFileDto },
        response: { type: SmsFileDto.SmsFileContentResponseDto, description: '第一列号码行与总行数' }
    })
    public async httpBaseSmsContentMineFile(
        @CurrentPrincipal() principal: AuthPrincipal,
        @Body() body: SmsFileDto.ContentMineSmsFileDto
    ): Promise<SmsFileDto.SmsFileContentResponseDto> {
        return this.smsFileService.httpBaseSmsContentMineFile(principal, body)
    }
}
