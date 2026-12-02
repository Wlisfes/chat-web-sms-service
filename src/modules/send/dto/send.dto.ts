import { ApiProperty } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import { IsArray, IsIn, IsInt, IsObject, IsOptional, IsString, MaxLength, Min } from 'class-validator'

/** 发送预览入参：POST /quote/mine/preview。客户主键从 token 取。 */
export class PreviewMineSmsQuoteDto {
    @ApiProperty({ description: '短信应用主键', example: 1002009 })
    @Type(() => Number)
    @IsInt({ message: '短信应用主键必须是整数' })
    @Min(1, { message: '短信应用主键必须大于 0' })
    appKeyId: number

    @ApiProperty({ description: '短信模板主键', example: 1 })
    @Type(() => Number)
    @IsInt({ message: '短信模板主键必须是整数' })
    @Min(1, { message: '短信模板主键必须大于 0' })
    templateKeyId: number

    @ApiProperty({ description: '接收方式。manual 为手动输入，file 为号码文件', enum: ['manual', 'file'], example: 'manual' })
    @IsIn(['manual', 'file'], { message: '接收方式只能是手动输入或号码文件' })
    recipientMode: 'manual' | 'file'

    @ApiProperty({ description: '手动输入时的国家区号，不含加号。留空按 86', required: false, example: '86' })
    @IsOptional()
    @IsString({ message: '国家区号必须是字符串' })
    @MaxLength(10, { message: '国家区号长度不能超过 10 位' })
    countryCode?: string

    @ApiProperty({ description: '手动输入的国内号码', required: false, type: [String], example: ['13800138000'] })
    @IsOptional()
    @IsArray({ message: '号码必须是数组' })
    @IsString({ each: true, message: '号码必须是字符串' })
    numbers?: string[]

    @ApiProperty({ description: '号码文件主键', required: false, example: 1002001 })
    @IsOptional()
    @Type(() => Number)
    @IsInt({ message: '号码文件主键必须是整数' })
    @Min(1, { message: '号码文件主键必须大于 0' })
    fileKeyId?: number

    @ApiProperty({ description: '渲染后的短信内容。预览用，创建任务时以模板和变量为准', required: false, example: '您的验证码是 123456' })
    @IsOptional()
    @IsString({ message: '短信内容必须是字符串' })
    @MaxLength(2000, { message: '短信内容过长' })
    content?: string

    @ApiProperty({ description: '页面估算编码。服务端仍会按内容重算', required: false, example: 'GSM7' })
    @IsOptional()
    @IsString({ message: '编码必须是字符串' })
    encoding?: string

    @ApiProperty({ description: '页面估算计费条数。服务端仍会按内容重算', required: false, example: 1 })
    @IsOptional()
    @Type(() => Number)
    @IsInt({ message: '计费条数必须是整数' })
    segments?: number
}

/** 创建发送任务入参：POST /task/mine/create。 */
export class CreateMineSmsTaskDto {
    @ApiProperty({ description: '短信应用主键', example: 1002009 })
    @Type(() => Number)
    @IsInt({ message: '短信应用主键必须是整数' })
    @Min(1, { message: '短信应用主键必须大于 0' })
    appKeyId: number

    @ApiProperty({ description: '短信模板主键', example: 1 })
    @Type(() => Number)
    @IsInt({ message: '短信模板主键必须是整数' })
    @Min(1, { message: '短信模板主键必须大于 0' })
    templateKeyId: number

    @ApiProperty({ description: '任务名称', example: '登录验证码' })
    @IsString({ message: '任务名称必须是字符串' })
    @MaxLength(128, { message: '任务名称长度不能超过 128 位' })
    taskName: string

    @ApiProperty({ description: '接收方式。manual 为手动输入，file 为号码文件', enum: ['manual', 'file'], example: 'manual' })
    @IsIn(['manual', 'file'], { message: '接收方式只能是手动输入或号码文件' })
    recipientMode: 'manual' | 'file'

    @ApiProperty({ description: '手动输入时的国家区号，不含加号', required: false, example: '86' })
    @IsOptional()
    @IsString({ message: '国家区号必须是字符串' })
    @MaxLength(10, { message: '国家区号长度不能超过 10 位' })
    countryCode?: string

    @ApiProperty({ description: '手动输入的国内号码', required: false, type: [String], example: ['13800138000'] })
    @IsOptional()
    @IsArray({ message: '号码必须是数组' })
    @IsString({ each: true, message: '号码必须是字符串' })
    numbers?: string[]

    @ApiProperty({ description: '号码文件主键', required: false, example: 1002001 })
    @IsOptional()
    @Type(() => Number)
    @IsInt({ message: '号码文件主键必须是整数' })
    @Min(1, { message: '号码文件主键必须大于 0' })
    fileKeyId?: number

    @ApiProperty({ description: '模板变量。整批同一组', required: false, example: { code: '123456' } })
    @IsOptional()
    @IsObject({ message: '模板变量必须是对象' })
    variables?: Record<string, string>

    @ApiProperty({ description: '计划发送时间。空表示立即发送，格式 YYYY-MM-DD HH:mm:ss', required: false, example: '2026-12-04 09:30:00' })
    @IsOptional()
    @IsString({ message: '计划发送时间必须是字符串' })
    @MaxLength(32, { message: '计划发送时间长度不能超过 32 位' })
    planTime?: string
}

export class SmsQuoteCountryDto {
    @ApiProperty({ description: '国家或区号', example: '86' })
    country: string

    @ApiProperty({ description: '号码数', example: 2 })
    count: number

    @ApiProperty({ description: '该国家金额。实际金额，不是放大后的整数。没有报价时为空', required: false, example: 0.09 })
    amount: number | null

    @ApiProperty({ description: '币种。没有报价时为空', required: false, example: 'USD' })
    currency: string | null

    @ApiProperty({ description: '该国家是否缺少生效报价', example: false })
    missing: boolean

    @ApiProperty({ description: '缺少报价时的原因', required: false, example: '没有生效报价：应用 CSK 的国家区号 86' })
    reason: string | null
}

export class SmsQuotePreviewResponseDto {
    @ApiProperty({ description: '是否可以按当前报价发送', example: true })
    available: boolean

    @ApiProperty({ description: '不能发送时的原因。可以发送时为空', required: false, example: '没有生效报价：应用 CSK 的国家区号 86' })
    reason: string | null

    @ApiProperty({ description: '合计金额。实际金额，不是放大后的整数。没有统一报价时为空', required: false, example: 0.09 })
    amount: number | null

    @ApiProperty({ description: '币种。币种不一致或没有报价时为空', required: false, example: 'USD' })
    currency: string | null

    @ApiProperty({ description: '按国家计价', type: [SmsQuoteCountryDto] })
    countries: SmsQuoteCountryDto[]
}

export class SmsMineTaskCreatedDto {
    @ApiProperty({ description: '短信任务主键', example: 1 })
    keyId: number

    @ApiProperty({ description: '来源文案', example: '网页 · 手动输入' })
    sourceLabel: string

    @ApiProperty({ description: '任务状态', example: 'pending' })
    status: string
}
