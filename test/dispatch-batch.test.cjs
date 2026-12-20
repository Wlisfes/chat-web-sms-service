const test = require('node:test')
const assert = require('node:assert/strict')

const { DispatchService } = require('../dist/modules/dispatch/dispatch.service')
const constants = require('../dist/modules/dispatch/dispatch.constants')

function service() {
    const published = []
    const rabbitmqService = {
        publish: async (exchange, routingKey, payload, options) => {
            published.push({ exchange, routingKey, payload, options })
        }
    }
    return { service: new DispatchService(rabbitmqService), published }
}

test('单条模拟提交行为不变：一次发布、字段齐全', async () => {
    const { service: dispatch, published } = service()
    const response = await dispatch.fetchBaseSubmitSimulate()
    assert.equal(published.length, 1)
    assert.equal(published[0].exchange, constants.SMS_EXCHANGE)
    assert.equal(published[0].routingKey, constants.SMS_SUBMIT_ROUTING_KEY)
    assert.equal(published[0].options.messageId, published[0].payload.msgId)
    const payload = response.payload
    assert.equal(payload.userKeyId, 10241010)
    assert.equal(payload.appKeyId, 1002009)
    assert.equal(payload.mcc, '460')
    assert.equal(payload.price, 108200)
    assert.ok(['MRKT', 'NTFY', 'SOTP'].includes(payload.type))
    assert.ok(['UCS2', 'GSM7'].includes(payload.encoding))
    assert.ok(payload.segments >= 1)
})

test('批量提交按 count 生成独立短信ID，全部投到同一提交队列', async () => {
    const { service: dispatch, published } = service()
    const response = await dispatch.fetchBaseSubmitSimulateBatch({ count: 37, batchSize: 10 })
    assert.equal(published.length, 37)
    assert.equal(response.payload.count, 37)
    assert.equal(response.payload.submitted, 37)
    assert.equal(response.payload.msgIds.length, 37)
    assert.equal(response.payload.msgIdsTruncated, false)
    assert.equal(new Set(published.map(item => item.payload.msgId)).size, 37)
    assert.ok(published.every(item => item.exchange === constants.SMS_EXCHANGE && item.routingKey === constants.SMS_SUBMIT_ROUTING_KEY))
    assert.ok(published.every(item => item.options.messageId === item.payload.msgId))
})

test('批量可固定短信类型，且只返回前 100 个短信ID', async () => {
    const { service: dispatch, published } = service()
    const response = await dispatch.fetchBaseSubmitSimulateBatch({ count: 150, type: 'SOTP' })
    assert.ok(published.every(item => item.payload.type === 'SOTP'))
    assert.equal(response.payload.msgIds.length, 100)
    assert.equal(response.payload.msgIdsTruncated, true)
    assert.deepEqual(
        response.payload.msgIds,
        published.slice(0, 100).map(item => item.payload.msgId)
    )
})

test('batchSize 控制并发批次，不丢条数', async () => {
    const { service: dispatch, published } = service()
    let inFlight = 0
    let maxInFlight = 0
    const tracked = new DispatchService({
        publish: async (exchange, routingKey, payload, options) => {
            inFlight++
            maxInFlight = Math.max(maxInFlight, inFlight)
            await new Promise(resolve => setImmediate(resolve))
            inFlight--
            published.push({ exchange, routingKey, payload, options })
        }
    })
    const response = await tracked.fetchBaseSubmitSimulateBatch({ count: 45, batchSize: 7 })
    assert.equal(published.length, 45)
    assert.equal(response.payload.submitted, 45)
    assert.ok(maxInFlight <= 7, `并发不应超过 batchSize，实际 ${maxInFlight}`)
})
