import { ApiProperty } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import { IsEnum, IsInt, IsOptional, Min } from 'class-validator'
import { PageResponseDataDto } from '@wlisfes/chat-web-base-schema/decorator'
import { PageDto } from '@wlisfes/chat-web-base-schema/utils'
import * as Schema from '@wlisfes/chat-web-base-schema'

/** 当前客户分页查询发送任务。已取消只在筛选里出现。 */
export class ListMineSmsTaskDto extends PageDto {
    @ApiProperty({ description: '任务状态', required: false, enum: Schema.TbSmsTaskStatus, example: Schema.TbSmsTaskStatus.PENDING })
    @IsOptional()
    @IsEnum(Schema.TbSmsTaskStatus, { message: '短信任务状态格式错误' })
    status?: Schema.TbSmsTaskStatus
}

export class ResolverMineSmsTaskDto {
    @ApiProperty({ description: '短信任务主键', example: 1 })
    @Type(() => Number)
    @IsInt({ message: '短信任务主键必须是整数' })
    @Min(1, { message: '短信任务主键必须大于 0' })
    keyId: number
}

export class CancelMineSmsTaskDto extends ResolverMineSmsTaskDto {}

export class SmsMineTaskResponseDto {
    @ApiProperty({ description: '短信任务主键', example: 1 })
    keyId: number

    @ApiProperty({ description: '来源文案', example: '网页 · 手动输入' })
    sourceLabel: string

    @ApiProperty({ description: '录入方式', example: 'manual' })
    inputMode: string

    @ApiProperty({ description: '模板名。查不到时为空', required: false, example: '登录验证码' })
    templateName: string | null

    @ApiProperty({ description: '应用名', example: 'CSK1233NTFYA001' })
    appName: string

    @ApiProperty({ description: '进度。总数为 0 时为 0', example: 0 })
    progress: number

    @ApiProperty({ description: '任务状态', example: 'pending' })
    status: string

    @ApiProperty({ description: '状态文案', example: '待发送' })
    statusLabel: string

    @ApiProperty({ description: '创建时间', example: '2026-12-03 12:00:00' })
    createTime: Date

    @ApiProperty({ description: '任务名称', example: '登录验证码' })
    taskName: string

    @ApiProperty({ description: '号码文件名。手动输入时为空', required: false, example: '客户包.csv' })
    fileName: string | null

    @ApiProperty({ description: '计划发送时间。空表示立即发送', required: false, example: '2026-12-04 09:30:00' })
    planTime: Date | null

    @ApiProperty({ description: '金额。实际金额，不是放大后的整数。没有时为空', required: false, example: 0.09 })
    amount: number | null

    @ApiProperty({ description: '币种。没有时为空', required: false, example: 'USD' })
    currency: string | null

    @ApiProperty({ description: '合计计费条数', example: 2 })
    chargeCount: number

    @ApiProperty({ description: '总数', example: 2 })
    totalCount: number

    @ApiProperty({ description: '成功', example: 0 })
    successCount: number

    @ApiProperty({ description: '失败', example: 0 })
    failCount: number

    @ApiProperty({ description: '取消', example: 0 })
    cancelCount: number

    @ApiProperty({ description: '失败说明。没有时为空', required: false, example: '没有生效报价' })
    failureReason: string | null

    @ApiProperty({ description: '发送计划版本', example: 1 })
    version: number
}

export class SmsMineTaskDetailResponseDto extends SmsMineTaskResponseDto {
    @ApiProperty({ description: '单条计费条数。没有时为空', required: false, example: 1 })
    billingSegments: number | null
}

export class SmsMineTaskPageResponseDto extends PageResponseDataDto {
    @ApiProperty({ description: '发送任务列表', type: [SmsMineTaskResponseDto] })
    list: SmsMineTaskResponseDto[]
}

export class SmsMineTaskSummaryResponseDto {
    @ApiProperty({ description: '待发送', example: 1 })
    pending: number

    @ApiProperty({ description: '发送中', example: 0 })
    sending: number

    @ApiProperty({ description: '已完成', example: 2 })
    completed: number

    @ApiProperty({ description: '失败', example: 0 })
    failed: number
}
