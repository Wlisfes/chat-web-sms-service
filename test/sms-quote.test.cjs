const test = require('node:test')
const assert = require('node:assert/strict')
const { plainToInstance } = require('class-transformer')
const { validate } = require('class-validator')
const { InitSmsQuoteDraftDto, ListSmsQuoteDto } = require('../dist/modules/quote/dto/quote.dto')

test('报价初始化强制多选国家使用数组和 POST body DTO', async () => {
    const valid = plainToInstance(InitSmsQuoteDraftDto, { userKeyId: 5181000, appId: 'SMSDEMO000001', countryKeyIds: [1, 2] })
    assert.deepEqual(await validate(valid), [])
    const invalid = plainToInstance(InitSmsQuoteDraftDto, { userKeyId: 5181000, appId: 'SMSDEMO000001', countryKeyIds: 1 })
    assert.ok((await validate(invalid)).length > 0)
    const quoteList = plainToInstance(ListSmsQuoteDto, { statuses: ['effective', 'pending'], countryKeyIds: [1, 2] })
    assert.deepEqual(await validate(quoteList), [])
})

test('正式报价状态支持已失效筛选', async () => {
    const quoteList = plainToInstance(ListSmsQuoteDto, { statuses: ['effective', 'pending', 'expired', 'deleted'] })
    assert.deepEqual(await validate(quoteList), [])
    const tooMany = plainToInstance(ListSmsQuoteDto, { statuses: ['effective', 'pending', 'expired', 'deleted', 'effective'] })
    assert.ok((await validate(tooMany)).length > 0)
})

test('正式报价状态按生效、失效时间实时计算', () => {
    const { SmsQuoteUtilsService } = require('../dist/modules/quote/quote.utils.service')
    const service = new SmsQuoteUtilsService({}, {}, {})
    const now = new Date('2026-10-05T12:00:00+08:00')
    const at = value => new Date(value)
    assert.equal(
        service.resolveQuoteStatus({ status: 'pending', effectiveTime: at('2026-10-05T11:00:00+08:00'), expiryTime: null }, now),
        'effective'
    )
    assert.equal(
        service.resolveQuoteStatus({ status: 'effective', effectiveTime: at('2026-10-06T00:00:00+08:00'), expiryTime: null }, now),
        'pending'
    )
    assert.equal(
        service.resolveQuoteStatus(
            { status: 'effective', effectiveTime: at('2026-10-01T00:00:00+08:00'), expiryTime: at('2026-10-05T12:00:00+08:00') },
            now
        ),
        'expired'
    )
    assert.equal(
        service.resolveQuoteStatus({ status: 'deleted', effectiveTime: at('2026-10-01T00:00:00+08:00'), expiryTime: null }, now),
        'deleted'
    )
})

test('报价未变化时跳过发布，时间只比较到秒', () => {
    const { SmsQuoteUtilsService } = require('../dist/modules/quote/quote.utils.service')
    const service = new SmsQuoteUtilsService({}, {}, {})
    const existing = {
        upLocal: 7600,
        downLocal: 7500,
        effectiveTime: '2026-10-17 23:58:55.755',
        expiryTime: null
    }
    assert.equal(
        service.isQuoteUnchanged({ upLocal: 7600, downLocal: 7500, effectiveTime: '2026-10-17 23:58:55', expiryTime: null }, existing),
        true
    )
    assert.equal(
        service.isQuoteUnchanged(
            { upLocal: '7600', downLocal: '7500', effectiveTime: '2026-10-17 23:58:55.000', expiryTime: undefined },
            existing
        ),
        true
    )
    assert.equal(
        service.isQuoteUnchanged({ upLocal: 7601, downLocal: 7500, effectiveTime: '2026-10-17 23:58:55', expiryTime: null }, existing),
        false
    )
    assert.equal(
        service.isQuoteUnchanged({ upLocal: 7600, downLocal: 7500, effectiveTime: '2026-10-18 00:00:00', expiryTime: null }, existing),
        false
    )
    assert.equal(
        service.isQuoteUnchanged(
            { upLocal: 7600, downLocal: 7500, effectiveTime: '2026-10-17 23:58:55', expiryTime: '2026-12-01 00:00:00' },
            existing
        ),
        false
    )
})

test('报价生效时间归到分钟，秒和毫秒清零', () => {
    const { SmsQuoteUtilsService } = require('../dist/modules/quote/quote.utils.service')
    const service = new SmsQuoteUtilsService({}, {}, { async hGet() {}, async eval() {} })
    assert.equal(service.fetchQuoteMinute('2026-12-05 19:18:36').toISOString(), new Date('2026-12-05 19:18:00').toISOString())
    assert.equal(service.fetchQuoteMinute('2026-12-05T19:18:36.755+08:00').getSeconds(), 0)
    assert.equal(service.fetchQuoteMinute(null), null)
})

test('报价草稿变更状态：无现行报价为新增，价格相同为未变，否则为增长或降低', () => {
    const { SmsQuoteUtilsService } = require('../dist/modules/quote/quote.utils.service')
    const service = new SmsQuoteUtilsService({}, {}, {})
    assert.equal(service.fetchChangeStatus(320000, undefined), 'NEW')
    assert.equal(service.fetchChangeStatus(320000, 320000), 'CURRENT')
    assert.equal(service.fetchChangeStatus(320000, '320000'), 'CURRENT')
    assert.equal(service.fetchChangeStatus(320001, 320000), 'INCREASE')
    assert.equal(service.fetchChangeStatus(316406, 316400), 'INCREASE')
    assert.equal(service.fetchChangeStatus(7500, 7505), 'DECREASE')
})

test('报价缓存无变化时不写 Redis，有变化时一次原子替换', async () => {
    const { SmsQuoteUtilsService } = require('../dist/modules/quote/quote.utils.service')
    const { SMS_QUOTE_RATE_KEY, SMS_QUOTE_RATE_REPLACE_SCRIPT } = require('../dist/modules/quote/quote.constants')
    const calls = []
    const service = new SmsQuoteUtilsService(
        { manager: { getRepository: () => ({}) } },
        {
            async builder(_repository, build) {
                return build({
                    where() {
                        return this
                    },
                    andWhere() {
                        return this
                    },
                    orderBy() {
                        return this
                    },
                    addOrderBy() {
                        return this
                    },
                    async getMany() {
                        return [
                            { appKeyId: 11, mcc: '460', upLocal: 30000, downLocal: 50000, effectiveTime: '2026-12-05 21:00:00', keyId: 2 },
                            { appKeyId: 11, mcc: '460', upLocal: 10000, downLocal: 20000, effectiveTime: '2026-12-01 00:00:00', keyId: 1 }
                        ]
                    }
                })
            }
        },
        {
            async eval(script, keys, args) {
                calls.push({ script, keys, args })
                return 2
            }
        }
    )
    const changed = await service.refreshQuoteRates(new Date('2026-12-05T21:30:00+08:00'))
    assert.equal(changed, 2)
    assert.equal(calls.length, 1)
    assert.equal(calls[0].script, SMS_QUOTE_RATE_REPLACE_SCRIPT)
    assert.deepEqual(calls[0].keys, [SMS_QUOTE_RATE_KEY])
    assert.deepEqual(calls[0].args, ['11:up:460', 30000, '11:down:460', 50000])
    assert.equal(calls[0].script.includes("redis.call('DEL'"), false)
})
