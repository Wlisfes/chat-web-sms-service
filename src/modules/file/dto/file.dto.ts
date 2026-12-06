import { ApiProperty, IntersectionType, PartialType, PickType } from '@nestjs/swagger'
import { EnumsResponseDto, PageResponseDataDto } from '@wlisfes/chat-web-base-schema/decorator'
import { PageDto, VagueDto } from '@wlisfes/chat-web-base-schema/utils'
import * as Schema from '@wlisfes/chat-web-base-schema'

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

/** 号码文件响应。 */
export class SmsFileResponseDto extends Schema.TbSmsNumberFileDto {}

/** 分页查询号码文件响应：POST /file/mine/column。 */
export class SmsFilePageResponseDto extends PageResponseDataDto {
    @ApiProperty({ description: '号码文件列表', type: [SmsFileResponseDto] })
    list: SmsFileResponseDto[]
}
