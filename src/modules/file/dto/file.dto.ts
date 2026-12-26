import { ApiProperty, IntersectionType, PartialType, PickType } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import { IsInt, IsNotEmpty, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator'
import { EnumsResponseDto, PageResponseDataDto } from '@wlisfes/chat-web-base-schema/decorator'
import { PageDto, VagueDto } from '@wlisfes/chat-web-base-schema/utils'
import * as FeignStorageDto from '@wlisfes/chat-web-base-schema/feign'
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
    @ApiProperty({ description: '号码文件ID：对象键末尾的随机 UUID', example: '680b5a6e-6054-42ea-a3f7-e9032630471b' })
    @IsString({ message: '号码文件ID必须是字符串' })
    @IsNotEmpty({ message: '号码文件ID不能为空' })
    @MaxLength(36, { message: '号码文件ID长度不能超过36位' })
    fileId: string
}

/** 当前登录客户删除号码文件入参：POST /file/mine/delete。 */
export class DeleteMineSmsFileDto {
    @ApiProperty({ description: '号码文件主键', example: 1 })
    @Type(() => Number)
    @IsInt({ message: '号码文件主键必须是整数' })
    @Min(1, { message: '号码文件主键必须大于0' })
    keyId: number
}

/** 号码文件详情响应：与 storage 按文件 ID 查询文件信息响应（fileId / fileName / fileKey / fileSize / bucket / source / fileUrl / checkUrl / expire）同一份结构。 */
export class SmsFileResolverResponseDto extends FeignStorageDto.StorageObjectResolveResponseDto {}

/** 上传号码文件响应：与 storage 上传对象响应（fileId / fileName / fileKey / fileSize / fileUrl / checkUrl / expire）同一份结构。 */
export class SmsUploadFileResponseDto extends FeignStorageDto.StorageUploadObjectResponseDto {}

/** 分页查询号码文件响应：POST /file/mine/column。 */
export class SmsFilePageResponseDto extends PageResponseDataDto {
    @ApiProperty({ description: '号码文件列表', type: [SmsFileResponseDto] })
    list: SmsFileResponseDto[]
}
