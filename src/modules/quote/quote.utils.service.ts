import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common'
import { InjectRepository, Brackets, DataBaseService, EntityManager } from '@wlisfes/chat-web-base-schema/database'
import { QueryRunner, Repository, SelectQueryBuilder } from '@wlisfes/chat-web-base-schema/database'
import { RedisService } from '@wlisfes/chat-web-base-schema/redis'
import { isNotEmpty } from '@wlisfes/chat-web-base-schema/utils'
import { SMS_QUOTE_RATE_KEY, SMS_QUOTE_RATE_REPLACE_SCRIPT } from '@/modules/quote/quote.constants'
import * as Schema from '@wlisfes/chat-web-base-schema'

@Injectable()
export class SmsQuoteUtilsService {
    constructor(
        @InjectRepository(Schema.TbSmsQuoteDraft) private readonly draftRepository: Repository<Schema.TbSmsQuoteDraft>,
        private readonly database: DataBaseService,
        private readonly redisService: RedisService
    ) {}

    /**查询客户应用在指定国家/地区的现行报价（未作废、未失效，按生效时间取最新一条），作为草稿价格变更的对比基准。*/
    public async findExistingQuoteMap(
        scope: { userKeyId: number; appKeyId: number; countryKeyIds: number[] },
        manager?: EntityManager
    ): Promise<Map<number, Schema.TbSmsQuote>> {
        const existingMap = new Map<number, Schema.TbSmsQuote>()
        if (scope.countryKeyIds.length === 0) {
            return existingMap
        }
        const repository = (manager ?? this.draftRepository.manager).getRepository(Schema.TbSmsQuote)
        const list = await this.database.builder(repository, qb => {
            qb.where('t.userKeyId = :userKeyId AND t.appKeyId = :appKeyId', scope)
            qb.andWhere('t.countryKeyId IN (:...countryKeyIds)', scope)
            qb.andWhere('t.status <> :deleted', { deleted: Schema.TbSmsQuoteStatus.DELETED })
            qb.andWhere('(t.expiryTime IS NULL OR t.expiryTime > :now)', { now: new Date() })
            qb.orderBy('t.effectiveTime', 'DESC').addOrderBy('t.keyId', 'DESC')
            return qb.getMany()
        })
        for (const quote of list) {
            if (!existingMap.has(quote.countryKeyId)) {
                existingMap.set(quote.countryKeyId, quote)
            }
        }
        return existingMap
    }

    /**对比现行报价得出价格变更状态：无现行报价为新增，价格相同为未变，否则为增长或降低。*/
    public fetchChangeStatus(price: number, existing?: number): Schema.TbSmsQuoteDraftChangeStatus {
        if (!isNotEmpty(existing)) {
            return Schema.TbSmsQuoteDraftChangeStatus.NEW
        } else if (Number(price) === Number(existing)) {
            return Schema.TbSmsQuoteDraftChangeStatus.CURRENT
        }
        return Number(price) > Number(existing) ? Schema.TbSmsQuoteDraftChangeStatus.INCREASE : Schema.TbSmsQuoteDraftChangeStatus.DECREASE
    }

    /**页面只选到分钟，入库统一归到该分钟的 00 秒，避免秒和毫秒造成同一分钟内重复报价。*/
    public fetchQuoteMinute(value?: Date | string | null): Date | null {
        if (!isNotEmpty(value)) {
            return null
        }
        const date = new Date(value)
        if (Number.isNaN(date.getTime())) {
            throw new BadRequestException('生效时间格式错误')
        }
        date.setSeconds(0, 0)
        return date
    }

    /**报价时间统一截到秒再比较。草稿从库里读出的生效、失效时间会被格式化成秒，毫秒差不应当成时间变更。*/
    public fetchQuoteSecond(value?: Date | string | null): number | null {
        if (!isNotEmpty(value)) {
            return null
        }
        return Math.floor(new Date(value).getTime() / 1000)
    }

    /**判断草稿相对现行报价是否没有任何业务变化：本币上下行价格、生效时间、失效时间都一致才跳过发布。*/
    public isQuoteUnchanged(
        draft: Pick<Schema.TbSmsQuoteDraft, 'upLocal' | 'downLocal' | 'effectiveTime' | 'expiryTime'>,
        existing: Pick<Schema.TbSmsQuote, 'upLocal' | 'downLocal' | 'effectiveTime' | 'expiryTime'>
    ): boolean {
        return (
            Number(draft.upLocal) === Number(existing.upLocal) &&
            Number(draft.downLocal) === Number(existing.downLocal) &&
            this.fetchQuoteSecond(draft.effectiveTime) === this.fetchQuoteSecond(existing.effectiveTime) &&
            this.fetchQuoteSecond(draft.expiryTime) === this.fetchQuoteSecond(existing.expiryTime)
        )
    }

    /**报价币种金额换算为 USD 参照金额。汇率是 USD 到报价币种，两边都是放大百万倍的存储值。该金额只用于报表统计，不参与扣费。*/
    public fetchReferenceUsd(local: number, exchangeRate: number | string): number {
        const rate = Number(exchangeRate)
        if (!Number.isFinite(rate) || rate <= 0) {
            throw new BadRequestException('报价汇率无效，无法换算 USD 参照金额')
        }
        return Math.round(Number(local) / rate)
    }

    /**为草稿列表追加现行报价原价与上下行价格变更状态；涨跌按报价币种金额对比，金额保持放大百万倍的存储值。*/
    public async fetchDraftChangeList(list: Schema.TbSmsQuoteDraft[]) {
        const existingMap = new Map<string, Schema.TbSmsQuote>()
        const scopes = new Map<string, Schema.TbSmsQuoteDraft[]>()
        for (const item of list) {
            const key = `${item.userKeyId}:${item.appKeyId}`
            scopes.set(key, [...(scopes.get(key) ?? []), item])
        }
        for (const items of scopes.values()) {
            const { userKeyId, appKeyId } = items[0]
            const countryKeyIds = [...new Set(items.map(item => item.countryKeyId))]
            const scopeMap = await this.findExistingQuoteMap({ userKeyId, appKeyId, countryKeyIds })
            scopeMap.forEach((quote, countryKeyId) => existingMap.set(`${userKeyId}:${appKeyId}:${countryKeyId}`, quote))
        }
        return list.map(item => {
            const existing = existingMap.get(`${item.userKeyId}:${item.appKeyId}:${item.countryKeyId}`)
            return {
                ...item,
                existingUpUsd: existing ? existing.upUsd : null,
                existingDownUsd: existing ? existing.downUsd : null,
                existingUpLocal: existing ? existing.upLocal : null,
                existingDownLocal: existing ? existing.downLocal : null,
                // 扣费和涨跌都按报价币种金额；USD 只是参照，不参与对比。
                upStatus: this.fetchChangeStatus(item.upLocal, existing?.upLocal),
                downStatus: this.fetchChangeStatus(item.downLocal, existing?.downLocal)
            }
        })
    }

    /**统计草稿批次（仅有效草稿，不含软删除）：报价条目、国家/地区、新增/涨价/降价（上行或下行报价币种金额任一满足）、定时生效数。*/
    public async fetchDraftSummary(draftBatchId: string) {
        const drafts = await this.database.builder(this.draftRepository, qb => {
            qb.where('t.draftBatchId = :draftBatchId', { draftBatchId })
            qb.andWhere('t.status = :status', { status: Schema.TbSmsQuoteDraftStatus.ENABLE })
            return qb.getMany()
        })
        const items = await this.fetchDraftChangeList(drafts)
        const now = Date.now()
        const count = (status: Schema.TbSmsQuoteDraftChangeStatus) => {
            return items.filter(item => item.upStatus === status || item.downStatus === status).length
        }
        return {
            total: items.length,
            countries: new Set(items.map(item => item.countryKeyId)).size,
            additions: count(Schema.TbSmsQuoteDraftChangeStatus.NEW),
            increases: count(Schema.TbSmsQuoteDraftChangeStatus.INCREASE),
            decreases: count(Schema.TbSmsQuoteDraftChangeStatus.DECREASE),
            scheduled: items.filter(item => item.effectiveTime && new Date(item.effectiveTime).getTime() > now).length
        }
    }

    /**查询报价草稿。*/
    public async findDraft(keyId: number, manager?: EntityManager): Promise<Schema.TbSmsQuoteDraft> {
        const repository = (manager ?? this.draftRepository.manager).getRepository(Schema.TbSmsQuoteDraft)
        const draft = await this.database.builder(repository, qb => {
            qb.where('t.keyId = :keyId', { keyId })
            if (isNotEmpty(manager)) {
                qb.setLock('pessimistic_write')
            }
            return qb.getOne()
        })
        if (!draft) {
            throw new NotFoundException('报价草稿不存在')
        }
        return draft
    }

    /**查询报价草稿批次。*/
    public async getActiveDraftBatch(
        draftBatchId: string,
        manager?: EntityManager,
        notFoundMessage = '没有可用的报价草稿'
    ): Promise<Schema.TbSmsQuoteDraft[]> {
        const repository = (manager ?? this.draftRepository.manager).getRepository(Schema.TbSmsQuoteDraft)
        const list = await this.database.builder(repository, qb => {
            // 软删除的草稿不参与预览和发布。
            qb.where('t.draftBatchId = :draftBatchId', { draftBatchId })
                .andWhere('t.status = :status', { status: Schema.TbSmsQuoteDraftStatus.ENABLE })
                .orderBy('t.countryKeyId', 'ASC')
            if (isNotEmpty(manager)) {
                qb.setLock('pessimistic_write')
            }
            return qb.getMany()
        })
        if (list.length === 0) {
            throw new NotFoundException(notFoundMessage)
        }
        return list
    }

    /**获取同一客户、同一应用的报价发布锁，防止并发发布产生重叠有效报价。*/
    public async acquireQuotePublishLock(queryRunner: QueryRunner, userKeyId: number, appKeyId: number): Promise<boolean> {
        const lockName = `sms:quote:${userKeyId}:${appKeyId}`
        const [result] = (await queryRunner.query('SELECT GET_LOCK(?, ?) AS acquired', [lockName, 5])) as Array<{
            acquired: number | string | null
        }>
        return Number(result?.acquired) === 1
    }

    /**释放报价发布锁。*/
    public async releaseQuotePublishLock(queryRunner: QueryRunner, userKeyId: number, appKeyId: number): Promise<void> {
        const lockName = `sms:quote:${userKeyId}:${appKeyId}`
        await queryRunner.query('SELECT RELEASE_LOCK(?) AS released', [lockName])
    }

    /**按生效、失效时间实时计算报价状态；deleted 为手动作废，不随时间变化。*/
    public resolveQuoteStatus(
        quote: Pick<Schema.TbSmsQuote, 'status' | 'effectiveTime' | 'expiryTime'>,
        now: Date
    ): Schema.TbSmsQuoteStatus {
        if (quote.status === Schema.TbSmsQuoteStatus.DELETED) {
            return Schema.TbSmsQuoteStatus.DELETED
        }
        if (isNotEmpty(quote.expiryTime) && new Date(quote.expiryTime).getTime() <= now.getTime()) {
            return Schema.TbSmsQuoteStatus.EXPIRED
        }
        if (new Date(quote.effectiveTime).getTime() <= now.getTime()) {
            return Schema.TbSmsQuoteStatus.EFFECTIVE
        }
        return Schema.TbSmsQuoteStatus.PENDING
    }

    /**发送侧按应用、方向和 MCC 直接取报价，字段不存在时返回 null。*/
    public async fetchQuoteRate(appKeyId: number, direction: 'up' | 'down', mcc: string): Promise<number | null> {
        const value = await this.redisService.hGet(SMS_QUOTE_RATE_KEY, `${appKeyId}:${direction}:${mcc}`)
        if (!isNotEmpty(value)) {
            return null
        }
        const rate = Number(value)
        return Number.isFinite(rate) ? rate : null
    }

    /**按当前已生效报价增量刷新 Redis。同一应用、方向、MCC 只保留生效时间最新的一条；与缓存一致时不写 Redis。*/
    public async refreshQuoteRates(now = new Date()): Promise<number> {
        const repository = this.draftRepository.manager.getRepository(Schema.TbSmsQuote)
        const quotes = await this.database.builder(repository, qb => {
            qb.where('t.status <> :deleted', { deleted: Schema.TbSmsQuoteStatus.DELETED })
            qb.andWhere('t.effectiveTime <= :now', { now })
            qb.andWhere('(t.expiryTime IS NULL OR t.expiryTime > :now)', { now })
            qb.orderBy('t.effectiveTime', 'DESC').addOrderBy('t.keyId', 'DESC')
            return qb.getMany()
        })
        const fields: Record<string, number> = {}
        const seen = new Set<string>()
        for (const quote of quotes) {
            const base = `${quote.appKeyId}`
            const upField = `${base}:up:${quote.mcc}`
            const downField = `${base}:down:${quote.mcc}`
            if (!seen.has(upField)) {
                seen.add(upField)
                fields[upField] = quote.upLocal
            }
            if (!seen.has(downField)) {
                seen.add(downField)
                fields[downField] = quote.downLocal
            }
        }
        // 对比和替换在 Redis 内一次完成，避免先删后写的空窗，也避免发布和定时刷新互相覆盖。
        const changed = await this.redisService.eval(SMS_QUOTE_RATE_REPLACE_SCRIPT, [SMS_QUOTE_RATE_KEY], Object.entries(fields).flat())
        return Number(changed)
    }

    /**按实时状态追加查询条件，不依赖库内状态是否已经刷新。*/
    public whereQuoteStatuses(qb: SelectQueryBuilder<Schema.TbSmsQuote>, statuses: Schema.TbSmsQuoteStatus[], now: Date): void {
        const deleted = Schema.TbSmsQuoteStatus.DELETED
        qb.andWhere(
            new Brackets(scope => {
                for (const status of new Set(statuses)) {
                    if (status === Schema.TbSmsQuoteStatus.DELETED) {
                        scope.orWhere('t.status = :deleted', { deleted })
                    } else if (status === Schema.TbSmsQuoteStatus.EXPIRED) {
                        scope.orWhere('(t.status <> :deleted AND t.expiryTime IS NOT NULL AND t.expiryTime <= :now)', { deleted, now })
                    } else if (status === Schema.TbSmsQuoteStatus.EFFECTIVE) {
                        scope.orWhere(
                            '(t.status <> :deleted AND t.effectiveTime <= :now AND (t.expiryTime IS NULL OR t.expiryTime > :now))',
                            { deleted, now }
                        )
                    } else {
                        scope.orWhere(
                            '(t.status <> :deleted AND t.effectiveTime > :now AND (t.expiryTime IS NULL OR t.expiryTime > :now))',
                            { deleted, now }
                        )
                    }
                }
            })
        )
    }
}
