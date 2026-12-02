import { ApiProperty } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import { IsInt, IsOptional, IsString, MaxLength, Min } from 'class-validator'
import { PageResponseDataDto } from '@wlisfes/chat-web-base-schema/decorator'
import { PageDto } from '@wlisfes/chat-web-base-schema/utils'
import * as Schema from '@wlisfes/chat-web-base-schema'

export class ListMineSmsRecordDto extends PageDto {
    @ApiProperty({ description: '号码，完整或部分匹配。响应仍打码', required: false, example: '1380013' })
    @IsOptional()
    @IsString({ message: '号码必须是字符串' })
    @MaxLength(32, { message: '号码长度不能超过 32 位' })
    phone?: string

    @ApiProperty({ description: '号码模糊匹配', required: false, example: '1380013' })
    @IsOptional()
    @IsString({ message: '号码必须是字符串' })
    @MaxLength(32, { message: '号码长度不能超过 32 位' })
    vague?: string

    @ApiProperty({ description: '号码，兼容字段', required: false, example: '1380013' })
    @IsOptional()
    @IsString({ message: '号码必须是字符串' })
    @MaxLength(32, { message: '号码长度不能超过 32 位' })
    number?: string

    @ApiProperty({ description: '短信应用主键', required: false, example: 1002009 })
    @IsOptional()
    @Type(() => Number)
    @IsInt({ message: '短信应用主键必须是整数' })
    @Min(1, { message: '短信应用主键必须大于 0' })
    appKeyId?: number

    @ApiProperty({
        description: '发送状态',
        required: false,
        enum: Schema.TbSmsMessageSendStatus,
        example: Schema.TbSmsMessageSendStatus.DELIVERED
    })
    @IsOptional()
    @IsString({ message: '发送状态必须是字符串' })
    sendStatus?: Schema.TbSmsMessageSendStatus

    @ApiProperty({ description: '发送状态，与 sendStatus 相同', required: false, example: 'delivered' })
    @IsOptional()
    @IsString({ message: '发送状态必须是字符串' })
    status?: Schema.TbSmsMessageSendStatus

    @ApiProperty({ description: '开始时间', required: false, example: '2026-12-01 00:00:00' })
    @IsOptional()
    @IsString({ message: '开始时间必须是字符串' })
    startTime?: string

    @ApiProperty({ description: '结束时间', required: false, example: '2026-12-03 23:59:59' })
    @IsOptional()
    @IsString({ message: '结束时间必须是字符串' })
    endTime?: string
}

export class ResolverMineSmsRecordDto {
    @ApiProperty({ description: '发送记录主键', example: 1 })
    @Type(() => Number)
    @IsInt({ message: '发送记录主键必须是整数' })
    @Min(1, { message: '发送记录主键必须大于 0' })
    keyId: number
}

export class SmsRecordResponseDto {
    @ApiProperty({ description: '发送记录主键', example: 1 })
    keyId: number

    @ApiProperty({ description: '打码号码。保留国家区号和末 4 位', example: '86138****8000' })
    maskedPhone: string

    @ApiProperty({ description: '国家区号', example: '86' })
    countryCode: string

    @ApiProperty({ description: '短信应用主键', example: 1002009 })
    appKeyId: number

    @ApiProperty({ description: '应用名', example: 'CSK1233NTFYA001' })
    appName: string

    @ApiProperty({ description: '模板 ID', required: false, example: 'TPL1001' })
    templateId: string | null

    @ApiProperty({ description: '模板名。查不到时为空', required: false, example: '登录验证码' })
    templateName: string | null

    @ApiProperty({ description: '发送状态', example: 'delivered' })
    sendStatus: string

    @ApiProperty({ description: '发送状态，与 sendStatus 相同', example: 'delivered' })
    status: string

    @ApiProperty({ description: '状态文案', example: '已送达' })
    statusLabel: string

    @ApiProperty({ description: '状态码。没有时为空', required: false, example: 'UNDELIV' })
    statusCode: string | null

    @ApiProperty({ description: '状态说明。没有时为空', required: false, example: '空号或停机' })
    statusMessage: string | null

    @ApiProperty({ description: '发送时间', example: '2026-12-03 12:00:00' })
    createTime: Date | string | null

    @ApiProperty({ description: '发送时间', example: '2026-12-03 12:00:00' })
    sendTime: Date | string | null
}

export class SmsRecordPageResponseDto extends PageResponseDataDto {
    @ApiProperty({ description: '发送记录列表', type: [SmsRecordResponseDto] })
    list: SmsRecordResponseDto[]
}

export class SmsStatQueryDto {
    @ApiProperty({ description: '开始时间', example: '2026-11-27 00:00:00' })
    @IsString({ message: '开始时间必须是字符串' })
    startTime: string

    @ApiProperty({ description: '结束时间', example: '2026-12-03 23:59:59' })
    @IsString({ message: '结束时间必须是字符串' })
    endTime: string
}

export class SmsStatAppDto {
    @ApiProperty({ description: '短信应用主键', example: 1002009 })
    appKeyId: number

    @ApiProperty({ description: '应用名', example: '通知应用' })
    appName: string

    @ApiProperty({ description: '提交', example: 10 })
    submitted: number

    @ApiProperty({ description: '成功', example: 8 })
    success: number

    @ApiProperty({ description: '失败', example: 1 })
    failed: number
}

export class SmsStatTypeDto {
    @ApiProperty({ description: '类型编码。未知类型为 OTHER', example: 'SOTP' })
    type: string

    @ApiProperty({ description: '类型文案', example: '验证码' })
    label: string

    @ApiProperty({ description: '提交', example: 10 })
    submitted: number

    @ApiProperty({ description: '成功', example: 8 })
    success: number

    @ApiProperty({ description: '失败', example: 1 })
    failed: number
}

export class SmsStatFailureDto {
    @ApiProperty({ description: '说明', example: '空号或停机' })
    statusMessage: string

    @ApiProperty({ description: '状态码', example: 'UNDELIV' })
    statusCode: string

    @ApiProperty({ description: '条数', example: 3 })
    count: number

    @ApiProperty({ description: '占失败比例，0 到 100', example: 60 })
    ratio: number
}

export class SmsStatResponseDto {
    @ApiProperty({ description: '提交。不含待提交和已取消', example: 10 })
    submitted: number

    @ApiProperty({ description: '成功，含发送成功和已送达', example: 8 })
    success: number

    @ApiProperty({ description: '失败，含提交失败和发送失败', example: 1 })
    failed: number

    @ApiProperty({ description: '送达率。已送达除以提交，提交为 0 时为空。单位是百分数', required: false, example: 80 })
    deliveryRate: number | null

    @ApiProperty({ description: '按应用。只含该范围内有数据的应用', type: [SmsStatAppDto] })
    apps: SmsStatAppDto[]

    @ApiProperty({ description: '按类型。未知类型单列其他，不并进营销', type: [SmsStatTypeDto] })
    types: SmsStatTypeDto[]

    @ApiProperty({ description: '失败原因前几名，默认最多 5 条', type: [SmsStatFailureDto] })
    failures: SmsStatFailureDto[]
}
