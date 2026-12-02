import { ConflictException, Injectable, NotFoundException } from '@nestjs/common'
import { InjectRepository, DataBaseService, In, Repository } from '@wlisfes/chat-web-base-schema/database'
import { PageResult, isNotEmpty } from '@wlisfes/chat-web-base-schema/utils'
import { type AuthPrincipal } from '@wlisfes/chat-web-base-schema/auth'
import { resolveCustomerKeyId } from '@/modules/customer/customer-principal'
import { resolveTaskProgress, resolveWebSourceLabel, toDisplayAmount } from '@/modules/send/send.compose'
import * as SmsTaskMineDto from '@/modules/task/dto/task-mine.dto'
import * as Schema from '@wlisfes/chat-web-base-schema'

/** 当前客户的发送任务。不改内部 /task/* 入参。 */
@Injectable()
export class SmsTaskMineService {
    constructor(
        @InjectRepository(Schema.TbSmsTask) private readonly repository: Repository<Schema.TbSmsTask>,
        @InjectRepository(Schema.TbSmsTemplate) private readonly templateRepository: Repository<Schema.TbSmsTemplate>,
        private readonly database: DataBaseService
    ) {}

    /** 分页查询当前客户的发送任务。 */
    public async httpBaseSmsColumnMineTask(
        principal: AuthPrincipal,
        body: SmsTaskMineDto.ListMineSmsTaskDto
    ): Promise<PageResult<SmsTaskMineDto.SmsMineTaskResponseDto>> {
        const userKeyId = resolveCustomerKeyId(principal)
        return this.database.builder(this.repository, async qb => {
            qb.where('t.userKeyId = :userKeyId', { userKeyId })
            if (isNotEmpty(body.status)) {
                qb.andWhere('t.status = :status', { status: body.status })
            }
            qb.orderBy('t.createTime', 'DESC').addOrderBy('t.keyId', 'DESC')
            qb.skip((body.page - 1) * body.size).take(body.size)
            const [list, total] = await qb.getManyAndCount()
            const names = await this.templateNames(
                userKeyId,
                list.map(item => item.templateId)
            )
            return { page: body.page, size: body.size, total, list: list.map(item => this.present(item, names)) }
        })
    }

    /** 当前客户的发送任务详情。 */
    public async httpBaseSmsMineTaskResolver(
        principal: AuthPrincipal,
        body: SmsTaskMineDto.ResolverMineSmsTaskDto
    ): Promise<SmsTaskMineDto.SmsMineTaskDetailResponseDto> {
        const userKeyId = resolveCustomerKeyId(principal)
        const task = await this.findOwned(userKeyId, body.keyId)
        const names = await this.templateNames(userKeyId, [task.templateId])
        return { ...this.present(task, names), billingSegments: task.billingSegments ?? null }
    }

    /** 汇总卡：待发送、发送中、已完成、失败。已取消不计入。 */
    public async httpBaseSmsSummaryMineTask(principal: AuthPrincipal): Promise<SmsTaskMineDto.SmsMineTaskSummaryResponseDto> {
        const userKeyId = resolveCustomerKeyId(principal)
        const rows = await this.repository
            .createQueryBuilder('t')
            .select('t.status', 'status')
            .addSelect('COUNT(1)', 'count')
            .where('t.userKeyId = :userKeyId', { userKeyId })
            .groupBy('t.status')
            .getRawMany<{ status: string; count: string }>()
        const summary = { pending: 0, sending: 0, completed: 0, failed: 0 }
        for (const row of rows) {
            const count = Number(row.count) || 0
            if (row.status === Schema.TbSmsTaskStatus.PENDING) summary.pending = count
            if (row.status === Schema.TbSmsTaskStatus.SENDING) summary.sending = count
            if (row.status === Schema.TbSmsTaskStatus.COMPLETED) summary.completed = count
            if (row.status === Schema.TbSmsTaskStatus.FAILED) summary.failed = count
        }
        return summary
    }

    /** 只有待发送可以取消。状态已经变了就拒绝，不改成已取消。 */
    public async httpBaseSmsCancelMineTask(
        principal: AuthPrincipal,
        body: SmsTaskMineDto.CancelMineSmsTaskDto
    ): Promise<SmsTaskMineDto.SmsMineTaskDetailResponseDto> {
        const userKeyId = resolveCustomerKeyId(principal)
        const task = await this.repository.manager.transaction(async manager => {
            const current = await manager.getRepository(Schema.TbSmsTask).findOne({ where: { keyId: body.keyId, userKeyId } })
            if (!current) {
                throw new NotFoundException('短信任务不存在')
            }
            if (current.status !== Schema.TbSmsTaskStatus.PENDING) {
                throw new ConflictException('任务已开始，不能取消。')
            }
            const result = await manager.update(
                Schema.TbSmsTask,
                { keyId: current.keyId, userKeyId, status: Schema.TbSmsTaskStatus.PENDING },
                {
                    status: Schema.TbSmsTaskStatus.CANCELLED,
                    version: Number(current.version) + 1,
                    endTime: new Date(),
                    modifyBy: principal.uid
                }
            )
            if (!result.affected) {
                throw new ConflictException('任务已开始，不能取消。')
            }
            return manager.getRepository(Schema.TbSmsTask).findOne({ where: { keyId: current.keyId } })
        })
        const names = await this.templateNames(userKeyId, [task.templateId])
        return { ...this.present(task, names), billingSegments: task.billingSegments ?? null }
    }

    private present(task: Schema.TbSmsTask, names: Map<string, string>): SmsTaskMineDto.SmsMineTaskResponseDto {
        const option = Schema.TbSmsTaskStatusDefinition.options.find(item => item.value === task.status)
        const inputMode = task.inputMode || (task.fileName ? Schema.TbSmsTaskInputMode.FILE : Schema.TbSmsTaskInputMode.MANUAL)
        const sourceLabel = task.source === Schema.TbSmsTaskSource.WEB ? resolveWebSourceLabel(inputMode, task.fileName) : 'API'
        const priced = Number(task.totalCount) > 0 || Number(task.chargeCount) > 0
        return {
            keyId: task.keyId,
            taskName: task.taskName,
            sourceLabel,
            inputMode,
            templateName: task.templateId ? (names.get(task.templateId) ?? null) : null,
            appName: task.appAlias,
            fileName: task.fileName ?? null,
            progress: resolveTaskProgress(task.successCount, task.failCount, task.cancelCount, task.totalCount),
            status: task.status,
            statusLabel: option?.label ?? task.status,
            planTime: task.planTime ?? null,
            createTime: task.createTime,
            amount: priced ? toDisplayAmount(task.amount) : null,
            currency: task.currency || null,
            chargeCount: task.chargeCount,
            totalCount: task.totalCount,
            successCount: task.successCount,
            failCount: task.failCount,
            cancelCount: task.cancelCount,
            failureReason: task.failureReason ?? null,
            version: task.version
        }
    }

    private async findOwned(userKeyId: number, keyId: number): Promise<Schema.TbSmsTask> {
        const task = await this.repository.findOne({ where: { keyId, userKeyId } })
        if (!task) {
            throw new NotFoundException('短信任务不存在')
        }
        return task
    }

    private async templateNames(userKeyId: number, templateIds: Array<string | null | undefined>): Promise<Map<string, string>> {
        const ids = [...new Set(templateIds.filter((item): item is string => Boolean(item)))]
        if (ids.length === 0) {
            return new Map()
        }
        const templates = await this.templateRepository.find({ where: { userKeyId, templateId: In(ids) } })
        return new Map(templates.map(item => [item.templateId, item.templateName]))
    }
}
