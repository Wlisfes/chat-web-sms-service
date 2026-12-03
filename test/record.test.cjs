const test = require('node:test')
const assert = require('node:assert/strict')
const { SmsRecordService } = require('../dist/modules/record/record.service')

const reasons = [
    { statusCode: 'A', statusMessage: '空号', count: '20' },
    { statusCode: 'B', statusMessage: '停机', count: '15' },
    { statusCode: 'C', statusMessage: '拒收', count: '10' },
    { statusCode: 'D', statusMessage: '黑名单', count: '8' },
    { statusCode: 'E', statusMessage: '超时', count: '7' },
    { statusCode: 'F', statusMessage: '其他', count: '40' }
]
const failedTotal = reasons.reduce((sum, row) => sum + Number(row.count), 0)

function createQueryBuilder() {
    const state = { selects: [], limit: 0 }
    const qb = {
        select(field) {
            state.selects.push(field)
            return qb
        },
        addSelect(field) {
            state.selects.push(field)
            return qb
        },
        where() {
            return qb
        },
        andWhere() {
            return qb
        },
        groupBy() {
            return qb
        },
        addGroupBy() {
            return qb
        },
        orderBy() {
            return qb
        },
        limit(size) {
            state.limit = size
            return qb
        },
        async getRawOne() {
            return { count: String(failedTotal) }
        },
        async getRawMany() {
            if (!state.selects.includes('t.statusCode')) {
                return []
            }
            const rows = reasons.slice().sort((left, right) => Number(right.count) - Number(left.count))
            return state.limit ? rows.slice(0, state.limit) : rows
        }
    }
    return qb
}

test('超过 5 种失败原因时，前 5 条比例按失败总数计算且合计小于 100%', async () => {
    const repository = { createQueryBuilder }
    const service = new SmsRecordService(repository, {}, {})
    const result = await service.httpBaseSmsSummaryMineStat(
        { uid: '12' },
        { startTime: '2026-12-01 00:00:00', endTime: '2026-12-03 23:59:59' }
    )
    assert.equal(result.failures.length, 5)
    assert.equal(
        result.failures.some(item => item.statusCode === 'E'),
        false
    )
    let ratioSum = 0
    for (const item of result.failures) {
        const expected = Math.round((item.count / failedTotal) * 10000) / 100
        assert.equal(item.ratio, expected)
        ratioSum += item.ratio
    }
    assert.ok(ratioSum < 100)
    assert.equal(
        result.failures.reduce((sum, item) => sum + item.count, 0),
        failedTotal - 7
    )
})
