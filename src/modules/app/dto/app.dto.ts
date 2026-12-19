import { ApiProperty, IntersectionType, OmitType, PartialType, PickType } from '@nestjs/swagger'
import { EnumsResponseDto, PageResponseDataDto } from '@wlisfes/chat-web-base-schema/decorator'
import { IsEnum, IsInt, IsOptional, Min } from 'class-validator'
import { Type } from 'class-transformer'
import { PageDto, VagueDto } from '@wlisfes/chat-web-base-schema/utils'
import * as Schema from '@wlisfes/chat-web-base-schema'

/** 获取客户短信应用静态枚举响应：GET /app/enums。 */
export class SmsAppEnumsResponseDto extends EnumsResponseDto({
    typeOptions: { description: '短信应用类型选项', example: Schema.TbSmsAppTypeDefinition.options },
    statusOptions: { description: '短信应用状态选项', example: Schema.TbSmsAppStatusDefinition.options }
}) {}

/** 新增客户短信应用入参：POST /app/create。 */
export class CreateSmsAppDto extends IntersectionType(
    PickType(Schema.TbSmsAppDto, ['userKeyId', 'type'] as const),
    PartialType(PickType(Schema.TbSmsAppDto, ['appName', 'pushUrl', 'remark'] as const))
) {}

/** 更新客户短信应用入参：POST /app/update。 */
export class UpdateSmsAppDto extends IntersectionType(
    PickType(Schema.TbSmsAppDto, ['status', 'type'] as const),
    PartialType(PickType(Schema.TbSmsAppDto, ['appName', 'pushUrl', 'remark'] as const))
) {
    @ApiProperty({ description: '短信应用主键', example: 1 })
    @Type(() => Number)
    @IsInt({ message: '短信应用主键必须是整数' })
    @Min(1, { message: '短信应用主键必须大于0' })
    keyId: number
}

/** 分页查询客户短信应用入参：POST /app/column；vague 模糊匹配应用名称或应用ID。 */
export class ListSmsAppDto extends IntersectionType(
    PageDto,
    VagueDto,
    PartialType(PickType(Schema.TbSmsAppDto, ['userKeyId', 'appId', 'appAlias', 'status', 'type'] as const))
) {}

/** 获取短信应用下拉选项入参：POST /app/select；不传客户时查询全部应用，类型可选。 */
export class SelectSmsAppDto {
    @ApiProperty({ description: 'CRM 客户主键', required: false, example: 10241000 })
    @IsOptional()
    @Type(() => Number)
    @IsInt({ message: '客户主键必须是整数' })
    @Min(1, { message: '客户主键必须大于0' })
    userKeyId?: number

    @ApiProperty({ description: '短信类型', required: false, enum: Schema.TbSmsAppType })
    @IsOptional()
    @IsEnum(Schema.TbSmsAppType, { message: '短信类型格式错误' })
    type?: Schema.TbSmsAppType
}

/** 当前登录客户新增短信应用入参：POST /app/mine/create。客户主键从网关身份解析，不接收 userKeyId。应用名称由客户填写。 */
export class CreateMineSmsAppDto extends IntersectionType(
    PickType(Schema.TbSmsAppDto, ['type', 'appName'] as const),
    PartialType(PickType(Schema.TbSmsAppDto, ['pushUrl'] as const))
) {}

/** 当前登录客户更新短信应用入参：POST /app/mine/update。只改应用名称和推送地址，类型与状态沿用原值。 */
export class UpdateMineSmsAppDto extends IntersectionType(
    PickType(Schema.TbSmsAppDto, ['appName'] as const),
    PartialType(PickType(Schema.TbSmsAppDto, ['pushUrl'] as const))
) {
    @ApiProperty({ description: '短信应用主键', example: 1 })
    @Type(() => Number)
    @IsInt({ message: '短信应用主键必须是整数' })
    @Min(1, { message: '短信应用主键必须大于0' })
    keyId: number
}

/** 当前登录客户分页查询短信应用入参：POST /app/mine/column；vague 模糊匹配应用名称或应用ID。 */
export class ListMineSmsAppDto extends IntersectionType(
    PageDto,
    VagueDto,
    PartialType(PickType(Schema.TbSmsAppDto, ['appId', 'appAlias', 'status', 'type'] as const))
) {}

/** 当前登录客户查询短信应用下拉入参：POST /app/mine/select。客户主键从网关身份解析。 */
export class SelectMineSmsAppDto extends PartialType(PickType(Schema.TbSmsAppDto, ['status', 'type'] as const)) {}

/** 响应：POST /app/create、POST /app/update（新增客户短信应用；更新客户短信应用）。 */
export class SmsAppResponseDto extends OmitType(Schema.TbSmsAppDto, ['secret'] as const) {}

/** 短信应用下拉响应：POST /app/select、POST /app/mine/select。 */
export class SmsAppSelectResponseDto extends PickType(Schema.TbSmsAppDto, [
    'keyId',
    'userKeyId',
    'appId',
    'appName',
    'appAlias',
    'status',
    'type',
    'pushUrl'
] as const) {}

/** 分页查询客户短信应用响应：POST /app/column。 */
export class SmsAppPageResponseDto extends PageResponseDataDto {
    @ApiProperty({ description: '短信应用列表', type: [SmsAppResponseDto] })
    list: SmsAppResponseDto[]
}

/** 入参：POST /app/secret/resolve、POST /app/secret/reset（查看客户短信应用密钥；重置客户短信应用密钥）。 */
export class SmsAppSecretDto {
    @ApiProperty({ description: '短信应用主键', example: 1 })
    @Type(() => Number)
    @IsInt({ message: '短信应用主键必须是整数' })
    @Min(1, { message: '短信应用主键必须大于0' })
    keyId: number
}

/** 响应：POST /app/secret/resolve、POST /app/secret/reset（查看客户短信应用密钥；重置客户短信应用密钥）。 */
export class SmsAppSecretResponseDto extends PickType(Schema.TbSmsAppDto, ['appId', 'secret'] as const) {}
