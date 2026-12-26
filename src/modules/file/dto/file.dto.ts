import { ApiProperty, IntersectionType, PartialType, PickType } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import { IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator'
import { EnumsResponseDto, PageResponseDataDto } from '@wlisfes/chat-web-base-schema/decorator'
import { PageDto, VagueDto } from '@wlisfes/chat-web-base-schema/utils'
import * as Schema from '@wlisfes/chat-web-base-schema'

/** 下载号码文件模板入参：GET /file/mine/template。count 是要生成的号码行数，不传时按 0 生成空模板。code 是国家方向，传入时只生成该方向号码。 */
export class DownloadMineSmsFileTemplateDto {
    @ApiProperty({ description: '生成的号码行数，不传时按 0 生成空模板', required: false, example: 10 })
    @IsOptional()
    @Type(() => Number)
    @IsInt({ message: '号码行数必须是整数' })
    @Min(0, { message: '号码行数不能小于0' })
    @Max(500000, { message: '号码行数不能超过50万' })
    count?: number

    @ApiProperty({ description: '国家方向国际区号，不传时随机生成不同国家号码', required: false, example: '86' })
    @IsOptional()
    @IsString({ message: '国家方向必须是字符串' })
    @MaxLength(4, { message: '国家方向长度不能超过4位' })
    @Matches(/^[1-9]\d{0,3}$/, { message: '国家方向必须是1到4位数字' })
    code?: string
}

/** 获取号码文件静态枚举响应：GET /file/enums。 */
export class SmsFileEnumsResponseDto extends EnumsResponseDto({
    statusOptions: { description: '号码文件状态选项', example: Schema.TbSmsNumberFileStatusDefinition.options }
}) {}

/** 当前登录客户分页查询号码文件入参：POST /file/mine/column。vague 模糊匹配文件名。 */
export class ListMineSmsFileDto extends IntersectionType(
    PageDto,
    VagueDto,
    PartialType(PickType(Schema.TbSmsNumberFileDto, ['status'] as const))
) {}

/** 当前登录客户查询号码文件下拉入参：POST /file/mine/select。客户主键从网关身份解析，不接收 userKeyId。 */
export class SelectMineSmsFileDto extends PartialType(PickType(Schema.TbSmsNumberFileDto, ['status'] as const)) {}

/** 号码文件下拉响应：POST /file/mine/select。不返回对象键和错误原因。 */
export class SmsFileSelectResponseDto extends PickType(Schema.TbSmsNumberFileDto, [
    'keyId',
    'fileId',
    'fileName',
    'fileSize',
    'status',
    'validCount',
    'invalidCount',
    'duplicateCount',
    'totalCount'
] as const) {}

/** 号码文件响应。 */
export class SmsFileResponseDto extends Schema.TbSmsNumberFileDto {}

/** 当前登录客户查询号码文件详情入参：POST /file/mine/resolve。 */
export class ResolverMineSmsFileDto {
    @ApiProperty({ description: '号码文件主键', example: 1 })
    @Type(() => Number)
    @IsInt({ message: '号码文件主键必须是整数' })
    @Min(1, { message: '号码文件主键必须大于0' })
    keyId: number
}

/** 当前登录客户删除号码文件入参：POST /file/mine/delete。 */
export class DeleteMineSmsFileDto {
    @ApiProperty({ description: '号码文件主键', example: 1 })
    @Type(() => Number)
    @IsInt({ message: '号码文件主键必须是整数' })
    @Min(1, { message: '号码文件主键必须大于0' })
    keyId: number
}

/** 号码文件详情响应：只返回文件标识、名称、大小、对象键和当前可用的临时下载地址，地址过期后需重新获取。 */
export class SmsFileResolverResponseDto {
    @ApiProperty({ description: '号码文件ID，取对象键末尾的 UUID', example: '680b5a6e-6054-42ea-a3f7-e9032630471b' })
    fileId: string

    @ApiProperty({ description: '号码文件名', example: 'numbers.csv' })
    fileName: string

    @ApiProperty({ description: '文件字节数', example: 20480 })
    fileSize: number

    @ApiProperty({
        description: '号码文件对象键：文件内容不进数据库，与任务 file_key 使用同一键',
        example: 'sms/sheet/20261203/numbers.csv'
    })
    fileKey: string

    @ApiProperty({
        description: '临时下载预签名地址，默认 900 秒过期',
        example: 'https://chat-web-garage.lisfes.cn/web/sms/sheet/a.bin?X-Amz-Expires=900'
    })
    fileUrl: string

    @ApiProperty({
        description: '在线预览地址（checkUrl）：由 storage 随 fileUrl 配套返回的 kkFileView 预览入口，与 fileUrl 同时过期',
        example:
            'https://chat-web-kkfileview.lisfes.cn/onlinePreview?url=aHR0cHMlM0ElMkYlMkZjaGF0LXdlYi1nYXJhZ2UubGlzZmVzLmNuJTJGd2ViJTJGc21zJTJGc2hlZXQlMkZhLmJpbiUzRlgtQW16LUV4cGlyZXMlM0Q5MDA%3D'
    })
    checkUrl: string

    @ApiProperty({ description: '临时下载地址过期时间，格式 yyyy-MM-dd HH:mm:ss', example: '2026-12-25 10:15:00' })
    expires: string
}

/** 上传号码文件响应：在落库字段基础上附带临时下载地址，地址过期后不可访问，不落库。 */
export class SmsUploadFileResponseDto extends SmsFileResponseDto {
    @ApiProperty({
        description: '临时下载预签名地址，默认 900 秒过期',
        example: 'https://chat-web-garage.lisfes.cn/web/sms/sheet/a.bin?X-Amz-Expires=900'
    })
    fileUrl: string

    @ApiProperty({
        description: '在线预览地址（checkUrl）：由 storage 随 fileUrl 配套返回的 kkFileView 预览入口，与 fileUrl 同时过期',
        example:
            'https://chat-web-kkfileview.lisfes.cn/onlinePreview?url=aHR0cHMlM0ElMkYlMkZjaGF0LXdlYi1nYXJhZ2UubGlzZmVzLmNuJTJGd2ViJTJGc21zJTJGc2hlZXQlMkZhLmJpbiUzRlgtQW16LUV4cGlyZXMlM0Q5MDA%3D'
    })
    checkUrl: string

    @ApiProperty({ description: '临时下载地址过期时间，格式 yyyy-MM-dd HH:mm:ss', example: '2026-12-25 10:15:00' })
    expires: string
}

/** 分页查询号码文件响应：POST /file/mine/column。 */
export class SmsFilePageResponseDto extends PageResponseDataDto {
    @ApiProperty({ description: '号码文件列表', type: [SmsFileResponseDto] })
    list: SmsFileResponseDto[]
}

/** 当前登录客户查询号码文件内容入参：POST /file/mine/content。 */
export class ContentMineSmsFileDto {
    @ApiProperty({ description: '号码文件主键', example: 1 })
    @Type(() => Number)
    @IsInt({ message: '号码文件主键必须是整数' })
    @Min(1, { message: '号码文件主键必须大于0' })
    keyId: number
}

/** 号码文件内容响应：POST /file/mine/content。返回第一列号码行（含表头）与总行数，供前端预览前若干行。 */
export class SmsFileContentResponseDto {
    @ApiProperty({ description: '号码文件主键', example: 1 })
    keyId: number

    @ApiProperty({ description: '第一列各行文本，第一行为表头', type: [String], example: ['号码', '13800138000'] })
    rows: string[]

    @ApiProperty({ description: '文件实际总行数（含表头），可能大于返回的 rows 长度', example: 1001 })
    total: number

    @ApiProperty({ description: '是否只返回了前若干行', example: true })
    truncated: boolean
}
