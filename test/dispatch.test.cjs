const test = require('node:test')
const assert = require('node:assert/strict')
const { DispatchService } = require('../dist/modules/dispatch/dispatch.service')

test('真实提交的计费条数按内容计算，GSM7 扩展字符占 2 个 septet', async () => {
    const published = []
    const service = new DispatchService({
        async publish(_exchange, _routingKey, payload) {
            published.push(payload)
        }
    })
    service.logger.log = () => {}
    const extended = 'a'.repeat(159) + '^'
    const result = await service.fetchBaseSubmitCommit({
        userKeyId: 12,
        userName: '测试客户',
        appKeyId: 3,
        appId: 'app-id',
        type: 'NTFY',
        countryKeyId: 86,
        mcc: '460',
        toNumber: '8613800138000',
        content: extended,
        price: 100
    })
    assert.equal(published.length, 1)
    assert.equal(published[0].segments, 2)
    assert.equal(published[0].encoding, 'GSM7')
    assert.equal(published[0].contentLength, 160)
    assert.equal(result.payload.segments, 2)
    const ucs2 = '你'.repeat(135)
    await service.fetchBaseSubmitCommit({
        userKeyId: 12,
        userName: '测试客户',
        appKeyId: 3,
        appId: 'app-id',
        type: 'NTFY',
        countryKeyId: 86,
        mcc: '460',
        toNumber: '8613800138000',
        content: ucs2,
        price: 100
    })
    assert.equal(published[1].segments, 2)
    assert.equal(published[1].encoding, 'UCS2')
    const gsm7 = 'a'.repeat(307)
    await service.fetchBaseSubmitCommit({
        userKeyId: 12,
        userName: '测试客户',
        appKeyId: 3,
        appId: 'app-id',
        type: 'NTFY',
        countryKeyId: 86,
        mcc: '460',
        toNumber: '8613800138000',
        content: gsm7,
        price: 100
    })
    assert.equal(published[2].segments, 2)
    assert.equal(published[2].encoding, 'GSM7')
})
