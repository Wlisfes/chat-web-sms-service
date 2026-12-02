import { Injectable } from '@nestjs/common'
import { InjectRepository, DataBaseService, Repository } from '@wlisfes/chat-web-base-schema/database'
import * as Schema from '@wlisfes/chat-web-base-schema'

/** 按客户、应用和国家区号读取当前生效报价。报价在本库，不直连 Finance。 */
@Injectable()
export class SmsBillingService {
    constructor(
        @InjectRepository(Schema.TbSmsQuote) private readonly repository: Repository<Schema.TbSmsQuote>,
        private readonly database: DataBaseService
    ) {}

    public async findEffectiveQuotes(
        userKeyId: number,
        appKeyId: number,
        codes: string[],
        now = new Date()
    ): Promise<Map<string, Schema.TbSmsQuote>> {
        const unique = [...new Set(codes.map(code => code.trim()).filter(Boolean))]
        const found = new Map<string, Schema.TbSmsQuote>()
        if (unique.length === 0) {
            return found
        }
        const list = await this.database.builder(this.repository, qb => {
            qb.where('t.userKeyId = :userKeyId AND t.appKeyId = :appKeyId', { userKeyId, appKeyId })
            qb.andWhere('t.code IN (:...codes)', { codes: unique })
            qb.andWhere('t.status <> :deleted', { deleted: Schema.TbSmsQuoteStatus.DELETED })
            qb.andWhere('t.effectiveTime <= :now', { now })
            qb.andWhere('(t.expiryTime IS NULL OR t.expiryTime > :now)', { now })
            qb.orderBy('t.effectiveTime', 'DESC').addOrderBy('t.keyId', 'DESC')
            return qb.getMany()
        })
        for (const quote of list) {
            if (!found.has(quote.code)) {
                found.set(quote.code, quote)
            }
        }
        return found
    }
}
