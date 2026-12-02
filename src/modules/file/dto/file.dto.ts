import { ApiProperty } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import { ArrayMaxSize, IsArray, IsInt, IsOptional, Min } from 'class-validator'
import { PageResponseDataDto } from '@wlisfes/chat-web-base-schema/decorator'
import { PageDto } from '@wlisfes/chat-web-base-schema/utils'
import * as Schema from '@wlisfes/chat-web-base-schema'

/** 标准模板响应：GET /file/mine/template。 */
export class SmsNumberFileTemplateResponseDto {
    @ApiProperty({ description: '下载文件名', example: '号码文件模板.csv' })
    fileName: string

    @ApiProperty({ description: '文件类型', example: 'text/csv' })
    contentType: string

    @ApiProperty({
        description: 'CSV 内容。列是 country_code,phone，示例行 86,13800138000',
        example: 'country_code,phone\n86,13800138000\n'
    })
    content: string
}

/** 号码文件响应。不返回对象键。 */
export class SmsNumberFileResponseDto {
    @ApiProperty({ description: '号码文件主键', example: 1002001 })
    keyId: number

    @ApiProperty({ description: '号码文件名', example: 'numbers.csv' })
    fileName: string

    @ApiProperty({ description: '文件字节数', example: 20480 })
    fileSize: number

    @ApiProperty({ description: '号码文件状态', enum: Schema.TbSmsNumberFileStatus, example: Schema.TbSmsNumberFileStatus.VALIDATED })
    status: Schema.TbSmsNumberFileStatus

    @ApiProperty({ description: '状态文案', example: '已校验' })
    statusLabel: string

    @ApiProperty({ description: '有效号码数', example: 100 })
    validCount: number

    @ApiProperty({ description: '无效号码数', example: 2 })
    invalidCount: number

    @ApiProperty({ description: '重复号码数', example: 1 })
    duplicateCount: number

    @ApiProperty({ description: '总行数', example: 103 })
    totalCount: number

    @ApiProperty({ description: '格式错误原因。校验通过时为空', required: false, example: '超出 50 万行' })
    errorMessage: string | null

    @ApiProperty({ description: '上传时间', example: '2026-12-03 12:00:00' })
    createTime: Date
}

export class SmsNumberFileInvalidSampleDto {
    @ApiProperty({ description: '文件行号，从 1 开始', example: 3 })
    rowNumber: number

    @ApiProperty({ description: '原始内容', example: '+8613800138000' })
    rawContent: string

    @ApiProperty({ description: '无效原因', example: '含加号或非数字' })
    reason: string
}

export class SmsNumberFileDetailResponseDto extends SmsNumberFileResponseDto {
    @ApiProperty({ description: '无效样例。不是全量无效行', type: [SmsNumberFileInvalidSampleDto] })
    invalidSamples: SmsNumberFileInvalidSampleDto[]
}

export class ListMineSmsNumberFileDto extends PageDto {}

export class SmsNumberFilePageResponseDto extends PageResponseDataDto {
    @ApiProperty({ description: '号码文件列表', type: [SmsNumberFileResponseDto] })
    list: SmsNumberFileResponseDto[]
}

export class SmsNumberFileSummaryResponseDto {
    @ApiProperty({ description: '文件数', example: 2 })
    fileCount: number

    @ApiProperty({ description: '可用号码，只统计已校验文件的有效号码', example: 100 })
    availableCount: number

    @ApiProperty({ description: '待处理文件数，解析中加格式错误', example: 1 })
    pendingCount: number
}

export class SmsNumberFileSelectResponseDto {
    @ApiProperty({ description: '号码文件主键', example: 1002001 })
    keyId: number

    @ApiProperty({ description: '号码文件名', example: 'numbers.csv' })
    fileName: string

    @ApiProperty({ description: '有效号码数', example: 100 })
    validCount: number

    @ApiProperty({ description: '号码文件状态', example: 'validated' })
    status: string
}

export class SmsNumberFileSelectPageDto {
    @ApiProperty({ description: '已校验且有有效号码的文件', type: [SmsNumberFileSelectResponseDto] })
    list: SmsNumberFileSelectResponseDto[]

    @ApiProperty({ description: '可用文件数', example: 1 })
    total: number

    @ApiProperty({ description: '还不能用于发送的文件数', example: 1 })
    unavailableCount: number
}

export class DeleteMineSmsNumberFileDto {
    @ApiProperty({ description: '号码文件主键列表。单条和批量都传数组', type: [Number], example: [1002001] })
    @IsOptional()
    @IsArray({ message: '号码文件主键必须是数组' })
    @ArrayMaxSize(100, { message: '单次最多删除 100 个号码文件' })
    @Type(() => Number)
    @IsInt({ each: true, message: '号码文件主键必须是整数' })
    @Min(1, { each: true, message: '号码文件主键必须大于 0' })
    keyIds?: number[]

    @ApiProperty({ description: '单个号码文件主键。与 keyIds 二选一或同时传', required: false, example: 1002001 })
    @IsOptional()
    @Type(() => Number)
    @IsInt({ message: '号码文件主键必须是整数' })
    @Min(1, { message: '号码文件主键必须大于 0' })
    keyId?: number
}

export class ResolverMineSmsNumberFileDto {
    @ApiProperty({ description: '号码文件主键', example: 1002001 })
    @Type(() => Number)
    @IsInt({ message: '号码文件主键必须是整数' })
    @Min(1, { message: '号码文件主键必须大于 0' })
    keyId: number
}
