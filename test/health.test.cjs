const test = require('node:test')
const assert = require('node:assert/strict')
require('reflect-metadata')

const { HealthService } = require('../dist/health/health.service')
const { AppService } = require('../dist/app.service')
const { AppController } = require('../dist/app.controller')

function createHealthService(entityMetadatas = [], redisConnected = true, rows = []) {
    return new HealthService(
        {
            isInitialized: true,
            entityMetadatas,
            async query() {
                return rows
            }
        },
        { ping: async () => redisConnected }
    )
}

test('尚未注册业务表时只检查数据库连接和 Redis', async () => {
    const result = await createHealthService().getReadiness()
    assert.equal(result.status, 'UP')
    assert.equal(result.database.requiredTableCount, 0)
    assert.deepEqual(result.database.missingTables, [])
    assert.equal(result.auth.mode, 'gateway-principal')
})

test('缺失业务表或 Redis 断开时就绪检查返回 DOWN', async () => {
    const missing = await createHealthService([{ tableName: 'tb_sms_app' }], true, []).getReadiness()
    assert.equal(missing.status, 'DOWN')
    assert.deepEqual(missing.database.missingTables, ['tb_sms_app'])

    const redisDown = await createHealthService([], false).getReadiness()
    assert.equal(redisDown.status, 'DOWN')
    assert.equal(redisDown.redis.connected, false)
})

test('就绪检查路由同时注册 /health 与 /health/ready', () => {
    const path = Reflect.getMetadata('path', AppController.prototype.httpBaseSmsReadyHealth)
    assert.deepEqual(path, ['health', 'health/ready'])
})

test('就绪时返回明细，未就绪时抛出 503', async () => {
    const logger = { log() {} }
    const ready = { status: 'UP', database: {}, redis: {}, auth: {}, timestamp: '2026-12-20T00:00:00.000Z' }
    const appService = new AppService(logger, { getReadiness: async () => ready })
    assert.deepEqual(await appService.httpBaseSmsReadyHealth(), ready)

    const down = new AppService(logger, { getReadiness: async () => ({ ...ready, status: 'DOWN' }) })
    await assert.rejects(
        () => down.httpBaseSmsReadyHealth(),
        error => error.getStatus() === 503 && error.getResponse().message === 'SMS 服务尚未就绪'
    )
})
