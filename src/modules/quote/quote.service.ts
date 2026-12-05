import { FeignClientCrmManager, FeignClientFinanceManager, resolveFeignServiceAuthorization } from '@wlisfes/chat-web-base-schema/feign'
import { PageResult, isNotEmpty, fetchZoomNumber, fetchUntiePagination } from '@wlisfes/chat-web-base-schema/utils'
import { InjectRepository, DataBaseService, In, Repository } from '@wlisfes/chat-web-base-schema/database'
import { BadRequestException, ConflictException, Injectable } from '@nestjs/common'
import { AffectedResponseDataDto } from '@wlisfes/chat-web-base-schema/decorator'
import { SmsQuoteUtilsService } from '@/modules/quote/quote.utils.service'
import { type AuthPrincipal } from '@wlisfes/chat-web-base-schema/auth'
import { SmsAppUtilsService } from '@/modules/app/app.utils.service'
import { ConfigService } from '@nestjs/config'
import { randomUUID } from 'node:crypto'
import * as SmsQuoteDto from '@/modules/quote/dto/quote.dto'
import * as Schema from '@wlisfes/chat-web-base-schema'

@Injectable()
export class SmsQuoteService {
    constructor(
        @InjectRepository(Schema.TbSmsQuoteDraft) private readonly draftRepository: Repository<Schema.TbSmsQuoteDraft>,
        @InjectRepository(Schema.TbSmsQuote) private readonly quoteRepository: Repository<Schema.TbSmsQuote>,
        private readonly database: DataBaseService,
        private readonly smsAppUtilsService: SmsAppUtilsService,
        private readonly smsQuoteUtilsService: SmsQuoteUtilsService,
        private readonly crmClient: FeignClientCrmManager,
        private readonly financeClient: FeignClientFinanceManager,
        private readonly configService: ConfigService
    ) {}

    /**短信报价静态枚举。*/
    public async httpBaseSmsQuoteEnums(): Promise<SmsQuoteDto.SmsQuoteEnumsResponseDto> {
        return {
            changeStatusOptions: Schema.TbSmsQuoteDraftChangeStatusDefinition.options,
            draftStatusOptions: Schema.TbSmsQuoteDraftStatusDefinition.options,
            sourceOptions: Schema.TbSmsQuoteDraftSourceDefinition.options,
            statusOptions: Schema.TbSmsQuoteStatusDefinition.options
        }
    }

    /**按 Feign 单次上限分批查询短信基础价格，并按入参顺序返回，缺失时抛错。*/
    private async findFrozenSmsRequired(serviceAuthorization: string, countryKeyIds: number[]) {
        const uniqueKeyIds = [...new Set(countryKeyIds)]
        const groups: number[][] = []
        for (let index = 0; index < uniqueKeyIds.length; index += 100) {
            groups.push(uniqueKeyIds.slice(index, index + 100))
        }
        const results = await Promise.all(
            groups.map(keyIds => this.financeClient.httpBaseFinanceColumnFrozenSmsResolver(serviceAuthorization, { countryKeyIds: keyIds }))
        )
        const rateByCountry = new Map(results.flat().map(rate => [rate.countryKeyId, rate]))
        const missingKeyIds = uniqueKeyIds.filter(keyId => !rateByCountry.has(keyId))
        if (missingKeyIds.length > 0) {
            throw new BadRequestException(`以下国家/地区尚未配置短信基础价格：${missingKeyIds.join(',')}`)
        }
        return uniqueKeyIds.map(keyId => rateByCountry.get(keyId)!)
    }

    /**按 Feign 单次上限分批查询 CRM 客户摘要，缺失客户不阻断列表展示。*/
    private async findCrmUsers(keyIds: number[]) {
        const uniqueKeyIds = [...new Set(keyIds)]
        if (uniqueKeyIds.length === 0) {
            return { items: [], userOptions: new Map() }
        }
        const serviceAuthorization = resolveFeignServiceAuthorization(this.configService)
        const groups: number[][] = []
        for (let index = 0; index < uniqueKeyIds.length; index += 100) {
            groups.push(uniqueKeyIds.slice(index, index + 100))
        }
        return await Promise.all(
            groups.map(group => this.crmClient.httpBaseCrmColumnUserResolver(serviceAuthorization, { keyIds: group }))
        ).then(results => {
            const items = results.flat().map(user => ({ keyId: user.keyId, name: user.name, alias: user.alias }))
            return { items, userOptions: new Map(items.map(user => [user.keyId, user])) }
        })
    }

    /**初始化短信报价草稿批次。*/
    public async httpBaseSmsInitQuoteDraft(
        principal: AuthPrincipal,
        body: SmsQuoteDto.InitSmsQuoteDraftDto
    ): Promise<SmsQuoteDto.InitSmsQuoteDraftResponseDto> {
        // CRM 与 Finance 均通过服务间 Feign 调用，统一使用服务凭据，不转发终端用户 Token。
        const serviceAuthorization = resolveFeignServiceAuthorization(this.configService)
        const [user, rates] = await Promise.all([
            this.crmClient.httpBaseCrmUserResolver(serviceAuthorization, { keyId: body.userKeyId }),
            this.findFrozenSmsRequired(serviceAuthorization, body.countryKeyIds)
        ])
        const app = await this.smsAppUtilsService.findForUser(body.userKeyId, body.appId)
        const exchange = await this.financeClient.httpBaseFinanceCurrencyExchangeResolver(serviceAuthorization, {
            currency: user.currency
        })

        return this.draftRepository.manager.transaction(async manager => {
            const draftRepository = manager.getRepository(Schema.TbSmsQuoteDraft)
            const countryKeyIds = rates.map(rate => rate.countryKeyId)
            const existingByCountry = await this.smsQuoteUtilsService.findExistingQuoteMap(
                { userKeyId: user.keyId, appKeyId: app.keyId, countryKeyIds },
                manager
            )
            const draftBatchId = randomUUID()
            const drafts = rates.map(rate => {
                const existing = existingByCountry.get(rate.countryKeyId)
                // 扣费以报价币种金额为准。已有报价沿用本币金额，并按当前汇率重算 USD 参照；新报价从基础 USD 价换算本币。
                const rateValue = Number(exchange.rate)
                const upLocal = existing ? existing.upLocal : Math.round(rate.upUsd * rateValue)
                const downLocal = existing ? existing.downLocal : Math.round(rate.downUsd * rateValue)
                const upUsd = existing ? this.smsQuoteUtilsService.fetchReferenceUsd(upLocal, rateValue) : rate.upUsd
                const downUsd = existing ? this.smsQuoteUtilsService.fetchReferenceUsd(downLocal, rateValue) : rate.downUsd
                return draftRepository.create({
                    draftBatchId,
                    userKeyId: user.keyId,
                    appKeyId: app.keyId,
                    appId: app.appId,
                    userAlias: user.alias,
                    appAlias: app.appAlias,
                    countryKeyId: rate.countryKeyId,
                    code: rate.code,
                    mcc: rate.mcc,
                    upUsd,
                    downUsd,
                    currency: exchange.currency,
                    upLocal,
                    downLocal,
                    exchangeRate: exchange.rate,
                    exchangeDate: exchange.date,
                    effectiveTime: existing?.effectiveTime,
                    expiryTime: existing?.expiryTime,
                    source: existing ? Schema.TbSmsQuoteDraftSource.EXISTING : Schema.TbSmsQuoteDraftSource.ADDITION,
                    status: Schema.TbSmsQuoteDraftStatus.ENABLE,
                    remark: existing?.remark,
                    createBy: principal.uid,
                    modifyBy: principal.uid
                })
            })
            await draftRepository.save(drafts)
            return { draftBatchId, total: drafts.length }
        })
    }

    /**分页查询短信报价草稿。*/
    public async httpBaseSmsColumnQuoteDraft(
        body: SmsQuoteDto.ListSmsQuoteDraftDto
    ): Promise<PageResult<SmsQuoteDto.SmsQuoteDraftListItemResponseDto>> {
        return this.database.builder(this.draftRepository, async qb => {
            qb.where('t.draftBatchId = :draftBatchId', { draftBatchId: body.draftBatchId })
            if (isNotEmpty(body.status)) {
                qb.andWhere('t.status = :status', { status: body.status })
            }
            qb.orderBy('t.countryKeyId', 'ASC')
            return await qb.getManyAndCount().then(async ([list, total]) => {
                // 变更状态实时对比现行报价：无现行报价为新增，价格相同为未变，否则为增长/降低；客户信息通过 CRM Feign 补充。
                // 统计基于整批有效草稿计算，不受分页和状态筛选影响。
                const [changeList, { userOptions }, summary] = await Promise.all([
                    this.smsQuoteUtilsService.fetchDraftChangeList(list),
                    this.findCrmUsers(list.map(item => item.userKeyId)),
                    this.smsQuoteUtilsService.fetchDraftSummary(body.draftBatchId)
                ])
                return {
                    page: body.page,
                    size: body.size,
                    total,
                    summary,
                    list: changeList.map(item => ({ ...item, userOptions: userOptions.get(item.userKeyId) }))
                }
            })
        })
    }

    /**更新短信报价草稿。*/
    public async httpBaseSmsUpdateQuoteDraft(
        principal: AuthPrincipal,
        body: SmsQuoteDto.UpdateSmsQuoteDraftDto
    ): Promise<SmsQuoteDto.SmsQuoteDraftListItemResponseDto> {
        if ([body.upLocal, body.downLocal, body.upUsd, body.downUsd, body.effectiveTime].every(value => !isNotEmpty(value))) {
            throw new BadRequestException('报价币种费率、参照金额、生效时间至少修改一项')
        }
        return this.draftRepository.manager
            .transaction(async manager => {
                const draft = await this.smsQuoteUtilsService.findDraft(body.keyId, manager)
                // 报价和扣费以报价币种金额为准。传入本币时反算 USD 参照；只传 USD 时仍换算本币，兼容旧调用。
                if (isNotEmpty(body.upLocal)) {
                    const upLocal = Math.round(fetchZoomNumber(Number(body.upLocal)))
                    manager.merge(Schema.TbSmsQuoteDraft, draft, {
                        upLocal,
                        upUsd: this.smsQuoteUtilsService.fetchReferenceUsd(upLocal, draft.exchangeRate)
                    })
                } else if (isNotEmpty(body.upUsd)) {
                    const upUsd = Math.round(fetchZoomNumber(Number(body.upUsd)))
                    manager.merge(Schema.TbSmsQuoteDraft, draft, { upUsd, upLocal: Math.round(upUsd * Number(draft.exchangeRate)) })
                }
                if (isNotEmpty(body.downLocal)) {
                    const downLocal = Math.round(fetchZoomNumber(Number(body.downLocal)))
                    manager.merge(Schema.TbSmsQuoteDraft, draft, {
                        downLocal,
                        downUsd: this.smsQuoteUtilsService.fetchReferenceUsd(downLocal, draft.exchangeRate)
                    })
                } else if (isNotEmpty(body.downUsd)) {
                    const downUsd = Math.round(fetchZoomNumber(Number(body.downUsd)))
                    manager.merge(Schema.TbSmsQuoteDraft, draft, { downUsd, downLocal: Math.round(downUsd * Number(draft.exchangeRate)) })
                }
                if (isNotEmpty(body.effectiveTime)) {
                    manager.merge(Schema.TbSmsQuoteDraft, draft, {
                        effectiveTime: this.smsQuoteUtilsService.fetchQuoteMinute(body.effectiveTime)
                    })
                }
                manager.merge(Schema.TbSmsQuoteDraft, draft, { modifyBy: principal.uid })
                return await manager.save(draft)
            })
            .then(async draft => {
                // 返回与列表一致的结构（含原价、最新变更状态），前端改价后直接回写当前行。
                const [node] = await this.smsQuoteUtilsService.fetchDraftChangeList([draft])
                return node
            })
    }

    /**批量变更短信报价草稿状态：删除为软删除，可再恢复为正常。*/
    public async httpBaseSmsUpdateQuoteDraftStatus(
        principal: AuthPrincipal,
        body: SmsQuoteDto.UpdateSmsQuoteDraftStatusDto
    ): Promise<AffectedResponseDataDto> {
        const keyIds = [...new Set(body.keyIds)]
        const result = await this.draftRepository.update({ keyId: In(keyIds) }, { status: body.status, modifyBy: principal.uid })
        return { affected: result.affected ?? 0 }
    }

    /**批量移除短信报价草稿。*/
    public async httpBaseSmsDeleteQuoteDraft(body: SmsQuoteDto.DeleteSmsQuoteDraftDto): Promise<AffectedResponseDataDto> {
        // 移除是物理删除，删除后不可恢复；可恢复的删除走 draft/status/update。
        const result = await this.draftRepository.delete({ keyId: In([...new Set(body.keyIds)]) })
        return { affected: result.affected ?? 0 }
    }

    /**发布短信报价草稿批次。*/
    public async httpBaseSmsPublishQuote(
        principal: AuthPrincipal,
        body: SmsQuoteDto.SmsQuoteDraftBatchDto
    ): Promise<SmsQuoteDto.PublishSmsQuoteResponseDto> {
        const queryRunner = await this.database.transaction()
        const lockedScopes: Array<{ userKeyId: number; appKeyId: number }> = []
        try {
            const manager = queryRunner.manager
            const drafts = await this.smsQuoteUtilsService.getActiveDraftBatch(body.draftBatchId, manager, '没有可发布的报价草稿')
            const scopes = new Map<string, { userKeyId: number; appKeyId: number }>()
            for (const draft of drafts) {
                scopes.set(`${draft.userKeyId}:${draft.appKeyId}`, { userKeyId: draft.userKeyId, appKeyId: draft.appKeyId })
            }
            // 按固定顺序加锁，避免多个批次交叉发布时出现锁等待环。
            for (const [, scope] of [...scopes.entries()].sort(([a], [b]) => a.localeCompare(b))) {
                const acquired = await this.smsQuoteUtilsService.acquireQuotePublishLock(queryRunner, scope.userKeyId, scope.appKeyId)
                if (!acquired) {
                    throw new ConflictException('报价发布繁忙，请稍后重试')
                }
                lockedScopes.push(scope)
            }
            const quoteRepository = manager.getRepository(Schema.TbSmsQuote)
            const publishedTime = new Date()
            // 一个批次可能覆盖多个客户应用，按应用分别取现行报价，避免跨应用串用。
            const existingByScope = new Map<string, Schema.TbSmsQuote>()
            const draftsByScope = new Map<string, Schema.TbSmsQuoteDraft[]>()
            for (const draft of drafts) {
                const key = `${draft.userKeyId}:${draft.appKeyId}`
                draftsByScope.set(key, [...(draftsByScope.get(key) ?? []), draft])
            }
            for (const items of draftsByScope.values()) {
                const { userKeyId, appKeyId } = items[0]
                const scopeMap = await this.smsQuoteUtilsService.findExistingQuoteMap(
                    { userKeyId, appKeyId, countryKeyIds: items.map(item => item.countryKeyId) },
                    manager
                )
                scopeMap.forEach((quote, countryKeyId) => existingByScope.set(`${userKeyId}:${appKeyId}:${countryKeyId}`, quote))
            }
            const quotes: Schema.TbSmsQuote[] = []
            for (const draft of drafts) {
                const existing = existingByScope.get(`${draft.userKeyId}:${draft.appKeyId}:${draft.countryKeyId}`)
                // 价格和生效、失效时间都没变的国家不重复发布，避免原价重发把现行报价整批作废。
                if (isNotEmpty(existing) && this.smsQuoteUtilsService.isQuoteUnchanged(draft, existing)) {
                    continue
                }
                const effectiveTime = isNotEmpty(draft.effectiveTime)
                    ? this.smsQuoteUtilsService.fetchQuoteMinute(draft.effectiveTime)
                    : this.smsQuoteUtilsService.fetchQuoteMinute(publishedTime)
                const expiryTime = isNotEmpty(draft.expiryTime) ? new Date(draft.expiryTime) : null
                if (isNotEmpty(expiryTime) && expiryTime.getTime() <= effectiveTime.getTime()) {
                    throw new BadRequestException(`${draft.code} 报价失效时间必须晚于生效时间`)
                }
                const scope = {
                    userKeyId: draft.userKeyId,
                    appKeyId: draft.appKeyId,
                    countryKeyId: draft.countryKeyId,
                    deleted: Schema.TbSmsQuoteStatus.DELETED,
                    effectiveTime
                }
                // 新生效时间不晚于旧报价时，旧报价会被替换，标记为已作废。时间按秒比较，毫秒差不算变更。
                await quoteRepository
                    .createQueryBuilder()
                    .update(Schema.TbSmsQuote)
                    .set({ status: Schema.TbSmsQuoteStatus.DELETED, modifyBy: principal.uid })
                    .where('userKeyId = :userKeyId AND appKeyId = :appKeyId AND countryKeyId = :countryKeyId', scope)
                    .andWhere("status <> :deleted AND effectiveTime >= DATE_FORMAT(:effectiveTime, '%Y-%m-%d %H:%i:%s')", scope)
                    .execute()
                // 仍覆盖新生效时间的旧报价只截断失效时间，保留历史价格，状态由时间实时计算。
                await quoteRepository
                    .createQueryBuilder()
                    .update(Schema.TbSmsQuote)
                    .set({ expiryTime: effectiveTime, modifyBy: principal.uid })
                    .where('userKeyId = :userKeyId AND appKeyId = :appKeyId AND countryKeyId = :countryKeyId', scope)
                    .andWhere("status <> :deleted AND effectiveTime < DATE_FORMAT(:effectiveTime, '%Y-%m-%d %H:%i:%s')", scope)
                    .andWhere("(expiryTime IS NULL OR expiryTime > DATE_FORMAT(:effectiveTime, '%Y-%m-%d %H:%i:%s'))", scope)
                    .execute()
                const quote = quoteRepository.create({
                    userKeyId: draft.userKeyId,
                    appKeyId: draft.appKeyId,
                    appId: draft.appId,
                    userAlias: draft.userAlias,
                    appAlias: draft.appAlias,
                    countryKeyId: draft.countryKeyId,
                    code: draft.code,
                    mcc: draft.mcc,
                    upUsd: draft.upUsd,
                    downUsd: draft.downUsd,
                    currency: draft.currency,
                    upLocal: draft.upLocal,
                    downLocal: draft.downLocal,
                    exchangeRate: draft.exchangeRate,
                    exchangeDate: draft.exchangeDate,
                    effectiveTime,
                    expiryTime,
                    publishedTime,
                    remark: draft.remark,
                    createBy: principal.uid,
                    modifyBy: principal.uid
                })
                quote.status = this.smsQuoteUtilsService.resolveQuoteStatus(quote, publishedTime)
                quotes.push(quote)
            }
            await quoteRepository.save(quotes)
            // 没选生效时间时按发布时间立即生效，对应应用从「未激活」改为「已激活」。
            const effectiveAppKeyIds = quotes
                .filter(quote => quote.status === Schema.TbSmsQuoteStatus.EFFECTIVE)
                .map(quote => quote.appKeyId)
            await this.smsAppUtilsService.activateAppsForEffectiveQuotes(effectiveAppKeyIds, manager, principal.uid)
            // 发布可能让报价立即生效或被替换，同步刷新发送侧使用的报价缓存。
            await this.smsQuoteUtilsService.refreshQuoteRates(publishedTime)
            // 发布成功后草稿已转为正式报价，直接物理删除该批次草稿。
            await manager.getRepository(Schema.TbSmsQuoteDraft).delete({ draftBatchId: body.draftBatchId })
            await queryRunner.commitTransaction()
            return { draftBatchId: body.draftBatchId, published: quotes.length }
        } catch (error) {
            if (queryRunner.isTransactionActive) {
                await queryRunner.rollbackTransaction()
            }
            throw error
        } finally {
            try {
                for (const scope of lockedScopes) {
                    await this.smsQuoteUtilsService.releaseQuotePublishLock(queryRunner, scope.userKeyId, scope.appKeyId)
                }
            } finally {
                await queryRunner.release()
            }
        }
    }

    /**刷新报价状态并增量更新发送侧报价缓存。到点的待生效改为已生效，到点的已生效改为已失效，有生效报价的未激活应用改为已激活。*/
    public async httpBaseSmsQuoteActivate(): Promise<SmsQuoteDto.SmsQuoteActivateResponseDto> {
        const now = new Date()
        const activated = await this.quoteRepository
            .createQueryBuilder()
            .update(Schema.TbSmsQuote)
            .set({ status: Schema.TbSmsQuoteStatus.EFFECTIVE })
            .where('status = :pending', { pending: Schema.TbSmsQuoteStatus.PENDING })
            .andWhere('effectiveTime <= :now', { now })
            .andWhere('(expiryTime IS NULL OR expiryTime > :now)', { now })
            .execute()
        // 不依赖本次更新行数：发布时已写成已生效、但应用仍未激活的，也要在这里补激活。
        const effectiveQuotes = await this.quoteRepository
            .createQueryBuilder('t')
            .select('t.appKeyId', 'appKeyId')
            .where('t.status = :effective', { effective: Schema.TbSmsQuoteStatus.EFFECTIVE })
            .andWhere('t.effectiveTime <= :now', { now })
            .andWhere('(t.expiryTime IS NULL OR t.expiryTime > :now)', { now })
            .distinct(true)
            .getRawMany<{ appKeyId: number | string }>()
        await this.smsAppUtilsService.activateAppsForEffectiveQuotes(
            effectiveQuotes.map(item => Number(item.appKeyId)),
            this.quoteRepository.manager
        )
        const expired = await this.quoteRepository
            .createQueryBuilder()
            .update(Schema.TbSmsQuote)
            .set({ status: Schema.TbSmsQuoteStatus.EXPIRED })
            .where('status <> :deleted', { deleted: Schema.TbSmsQuoteStatus.DELETED })
            .andWhere('expiryTime IS NOT NULL AND expiryTime <= :now', { now })
            .execute()
        const cached = await this.smsQuoteUtilsService.refreshQuoteRates(now)
        return { activated: activated.affected ?? 0, expired: expired.affected ?? 0, cached }
    }

    /**分页查询正式短信报价。*/
    public async httpBaseSmsColumnQuote(body: SmsQuoteDto.ListSmsQuoteDto): Promise<PageResult<SmsQuoteDto.SmsQuoteListItemResponseDto>> {
        const now = new Date()
        const { page, size } = fetchUntiePagination(body)
        return this.database.builder(this.quoteRepository, async qb => {
            if (isNotEmpty(body.userKeyId)) {
                qb.andWhere('t.userKeyId = :userKeyId', { userKeyId: body.userKeyId })
            }
            if (isNotEmpty(body.userAlias?.trim())) {
                qb.andWhere('t.userAlias LIKE :userAlias', { userAlias: `%${body.userAlias.trim()}%` })
            }
            if (isNotEmpty(body.appId?.trim())) {
                qb.andWhere('t.appId = :appId', { appId: body.appId.trim() })
            }
            if (isNotEmpty(body.appAlias?.trim())) {
                qb.andWhere('t.appAlias LIKE :appAlias', { appAlias: `%${body.appAlias.trim()}%` })
            }
            if (isNotEmpty(body.code?.trim())) {
                qb.andWhere('t.code = :code', { code: body.code.trim() })
            }
            if (isNotEmpty(body.mcc?.trim())) {
                qb.andWhere('t.mcc LIKE :mcc', { mcc: `%${body.mcc.trim()}%` })
            }
            if (isNotEmpty(body.statuses) && body.statuses.length > 0) {
                this.smsQuoteUtilsService.whereQuoteStatuses(qb, body.statuses, now)
            }
            if (isNotEmpty(body.countryKeyIds) && body.countryKeyIds.length > 0) {
                qb.andWhere('t.countryKeyId IN (:...countryKeyIds)', { countryKeyIds: body.countryKeyIds })
            }
            qb.orderBy('t.publishedTime', 'DESC')
            qb.addOrderBy('t.keyId', 'DESC')
            qb.skip((page - 1) * size)
            qb.take(size)
            return await qb.getManyAndCount().then(async ([quotes, total]) => {
                const { userOptions } = await this.findCrmUsers(quotes.map(quote => quote.userKeyId))
                return {
                    page: body.page,
                    size: body.size,
                    total,
                    list: quotes.map(quote => ({
                        ...quote,
                        status: this.smsQuoteUtilsService.resolveQuoteStatus(quote, now),
                        userOptions: userOptions.get(quote.userKeyId)
                    }))
                }
            })
        })
    }
}
