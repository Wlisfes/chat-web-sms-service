const test = require('node:test')
const assert = require('node:assert/strict')
const { ForbiddenException } = require('@nestjs/common')
const { TbSmsNumberFileStatus } = require('@wlisfes/chat-web-base-schema')
const { SmsFileUtilsService } = require('../dist/modules/file/file.utils.service')

function createUtils() {
    return Object.create(SmsFileUtilsService.prototype)
}

test('号码文件从网关身份解析当前客户主键', () => {
    const utils = createUtils()
    assert.equal(utils.resolveCustomerKeyId({ uid: '10241010' }), 10241010)
    assert.throws(() => utils.resolveCustomerKeyId({ uid: '0' }), ForbiddenException)
    assert.throws(() => utils.resolveCustomerKeyId({ uid: 'abc' }), ForbiddenException)
})

test('号码文件按第一列统计有效、无效和重复号码', async () => {
    const utils = createUtils()
    const parsed = await utils.parseSmsNumberFile(
        await utils.buildSmsNumberFileTemplate(['号码', '13800138000', '+8613800138001', 'bad', '13800138000', ''])
    )
    assert.equal(parsed.status, TbSmsNumberFileStatus.VALIDATED)
    assert.equal(parsed.totalCount, 4)
    assert.equal(parsed.validCount, 2)
    assert.equal(parsed.invalidCount, 1)
    assert.equal(parsed.duplicateCount, 1)
})

test('号码文件超过行数上限时记为格式错误', async () => {
    const utils = createUtils()
    const parsed = await utils.parseSmsNumberFile(await utils.buildSmsNumberFileTemplate(['号码', '13800138000', '13800138001']), 1)
    assert.equal(parsed.status, TbSmsNumberFileStatus.FORMAT_ERROR)
    assert.equal(parsed.errorMessage, '超过 50 万行')
    assert.equal(parsed.totalCount, 0)
})

test('号码文件模板由服务端生成且示例号码都合法', async () => {
    const utils = createUtils()
    const parsed = await utils.parseSmsNumberFile(await utils.buildSmsNumberFileTemplate())
    assert.equal(parsed.status, TbSmsNumberFileStatus.VALIDATED)
    assert.equal(parsed.invalidCount, 0)
    assert.ok(parsed.validCount > 0)
})

test('不是 xlsx 的号码文件记为不可读', async () => {
    const utils = createUtils()
    const parsed = await utils.parseSmsNumberFile(Buffer.from('13800138000\n'))
    assert.equal(parsed.status, TbSmsNumberFileStatus.FORMAT_ERROR)
    assert.equal(parsed.errorMessage, '文件不可读')
})

test('号码文件名去掉路径并拒绝空名', () => {
    const utils = createUtils()
    assert.equal(utils.normalizeSmsNumberFileName('C:\\temp\\numbers.csv'), 'numbers.csv')
    assert.throws(() => utils.normalizeSmsNumberFileName('..'), Error)
})
