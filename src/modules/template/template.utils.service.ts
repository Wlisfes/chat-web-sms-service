import { randomInt } from 'node:crypto'
import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common'
import { type AuthPrincipal } from '@wlisfes/chat-web-base-schema/auth'
import { DataBaseService, EntityManager, In, InjectRepository, QueryRunner, Repository } from '@wlisfes/chat-web-base-schema/database'
import { isNotEmpty } from '@wlisfes/chat-web-base-schema/utils'
import { SmsAppUtilsService } from '@/modules/app/app.utils.service'
import * as SmsTemplateDto from '@/modules/template/dto/template.dto'
import * as constants from '@/modules/template/template.constants'
import * as Schema from '@wlisfes/chat-web-base-schema'

@Injectable()
export class SmsTemplateUtilsService {
    private readonly RANDOM_CHARACTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'

    constructor(
        @InjectRepository(Schema.TbSmsTemplate) private readonly repository: Repository<Schema.TbSmsTemplate>,
        private readonly database: DataBaseService,
        private readonly smsAppUtilsService: SmsAppUtilsService
    ) {}

    /** 获取短信模板创建锁。 */
    public async acquireCreateLock(queryRunner: QueryRunner): Promise<boolean> {
        const [result] = (await queryRunner.query('SELECT GET_LOCK(?, ?) AS acquired', [constants.SMS_TEMPLATE_CREATE_LOCK, 5])) as Array<{
            acquired: number | string | null
        }>
        return Number(result?.acquired) === 1
    }

    /** 释放短信模板创建锁。 */
    public async releaseCreateLock(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query('SELECT RELEASE_LOCK(?) AS released', [constants.SMS_TEMPLATE_CREATE_LOCK])
    }

    /** 网关把 C 端客户主键放在 uid。 */
    public resolveCustomerKeyId(principal: AuthPrincipal): number {
        const userKeyId = Number(principal.uid)
        if (!Number.isInteger(userKeyId) || userKeyId < 1) {
            throw new ForbiddenException('当前登录客户无效')
        }
        return userKeyId
    }

    /** 确认短信应用属于当前客户。 */
    public assertCustomerApp(app: Schema.TbSmsApp, userKeyId: number): void {
        if (app.userKeyId !== userKeyId) {
            throw new ForbiddenException('无权使用该短信应用')
        }
    }

    /** 确认短信模板属于当前客户。 */
    public assertCustomerTemplate(template: Schema.TbSmsTemplate, userKeyId: number): void {
        if (template.userKeyId !== userKeyId) {
            throw new ForbiddenException('无权操作该短信模板')
        }
    }

    /** 查询必需的短信模板；传入事务管理器时加写锁。 */
    public async findRequired(keyId: number, manager?: EntityManager): Promise<Schema.TbSmsTemplate> {
        const repository = (manager ?? this.repository.manager).getRepository(Schema.TbSmsTemplate)
        const template = await this.database.builder(repository, qb => {
            qb.where('t.keyId = :keyId', { keyId })
            if (isNotEmpty(manager)) {
                qb.setLock('pessimistic_write')
            }
            return qb.getOne()
        })
        if (!template) {
            throw new NotFoundException('短信模板不存在')
        }
        return template
    }

    /**
     * 按列表字段批量查询本服务短信应用，把应用主键还原为 `<字段名>Options`。
     * 入参形态对齐创建人、更新人还原工具，查询不经过 Feign。
     * fields 不传时返回除应用密钥外的全部字段；传入时始终包含 keyId，并只额外返回指定字段。
     * 应用不存在时保留 `{ keyId }`，字段为空时返回 undefined。
     */
    public async appendAppOptions<TItem extends object, const TKey extends keyof TItem & string>(
        list: TItem[],
        keys: readonly TKey[],
        fields?: readonly SmsTemplateDto.SmsTemplateAppOptionField[]
    ): Promise<TItem[]> {
        const keyIds = [
            ...new Set(
                list.flatMap(item =>
                    keys.map(key => item[key] as unknown).filter((value): value is number => typeof value === 'number' && value > 0)
                )
            )
        ]
        const apps =
            keyIds.length === 0
                ? []
                : await this.repository.manager.getRepository(Schema.TbSmsApp).find({
                      where: { keyId: In(keyIds) },
                      select: this.resolveAppSelect(fields)
                  })
        const options = new Map(apps.map(app => [app.keyId, this.pickAppOption(this.smsAppUtilsService.sanitize(app), fields)]))
        for (const item of list) {
            const result = item as Record<string, unknown>
            for (const key of keys) {
                const keyId = item[key] as unknown
                result[`${key}Options`] = typeof keyId === 'number' && keyId > 0 ? (options.get(keyId) ?? { keyId }) : undefined
            }
        }
        return list
    }

    /** 按指定字段裁剪应用选项；未指定字段时保留全部可展示字段。 */
    private pickAppOption(
        app: SmsTemplateDto.SmsTemplateAppOptionResponseDto,
        fields?: readonly SmsTemplateDto.SmsTemplateAppOptionField[]
    ): Partial<SmsTemplateDto.SmsTemplateAppOptionResponseDto> {
        if (!fields) {
            return app
        }
        const option: Partial<SmsTemplateDto.SmsTemplateAppOptionResponseDto> = { keyId: app.keyId }
        for (const field of fields) {
            if (field === 'keyId') {
                continue
            }
            const value = app[field]
            if (isNotEmpty(value)) {
                Object.assign(option, { [field]: value })
            }
        }
        return option
    }

    /** 解析批量查询列；未指定字段时查询除应用密钥外的全部列。 */
    private resolveAppSelect(fields?: readonly SmsTemplateDto.SmsTemplateAppOptionField[]): (keyof Schema.TbSmsApp)[] {
        if (!fields) {
            return this.allAppOptionFields()
        }
        return [...new Set<keyof Schema.TbSmsApp>(['keyId', ...fields])]
    }

    /** 短信应用可返回字段，固定排除应用密钥。 */
    private allAppOptionFields(): (keyof Schema.TbSmsApp)[] {
        return Object.keys(new Schema.TbSmsApp()).filter((field): field is keyof Schema.TbSmsApp => field !== 'secret')
    }

    /** 生成不重复的 16 位模板 ID。 */
    public async generateTemplateId(manager: EntityManager): Promise<string> {
        const repository = manager.getRepository(Schema.TbSmsTemplate)
        for (let attempt = 0; attempt < 8; attempt += 1) {
            const templateId = this.randomString(constants.SMS_TEMPLATE_ID_LENGTH)
            const exists = await repository.exists({ where: { templateId } })
            if (!exists) {
                return templateId
            }
        }
        throw new ConflictException('短信模板ID生成失败，请稍后重试')
    }

    private randomString(length: number): string {
        return Array.from({ length }, () => this.RANDOM_CHARACTERS[randomInt(this.RANDOM_CHARACTERS.length)]).join('')
    }
}
