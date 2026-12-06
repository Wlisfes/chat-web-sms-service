const test = require('node:test')
const assert = require('node:assert/strict')
const { ForbiddenException } = require('@nestjs/common')
const { TbSmsNumberFileStatus } = require('@wlisfes/chat-web-base-schema')
const { parseSmsNumberFile, normalizeSmsNumberFileName } = require('../dist/modules/file/file.parser')
const { SmsFileUtilsService } = require('../dist/modules/file/file.utils.service')

test('号码文件从网关身份解析当前客户主键', () => {
    const utils = Object.create(SmsFileUtilsService.prototype)
    assert.equal(utils.resolveCustomerKeyId({ uid: '10241010' }), 10241010)
    assert.throws(() => utils.resolveCustomerKeyId({ uid: '0' }), ForbiddenException)
    assert.throws(() => utils.resolveCustomerKeyId({ uid: 'abc' }), ForbiddenException)
})

test('号码文件按行统计有效、无效和重复号码', () => {
    const parsed = parseSmsNumberFile(Buffer.from('13800138000\n+8613800138001\nbad\n13800138000\n\n'))
    assert.equal(parsed.status, TbSmsNumberFileStatus.VALIDATED)
    assert.equal(parsed.totalCount, 4)
    assert.equal(parsed.validCount, 2)
    assert.equal(parsed.invalidCount, 1)
    assert.equal(parsed.duplicateCount, 1)
})

test('号码文件超过行数上限时记为格式错误', () => {
    const parsed = parseSmsNumberFile(Buffer.from('13800138000\n13800138001\n'), 1)
    assert.equal(parsed.status, TbSmsNumberFileStatus.FORMAT_ERROR)
    assert.equal(parsed.errorMessage, '超过 50 万行')
    assert.equal(parsed.totalCount, 0)
})

test('号码文件名去掉路径并拒绝空名', () => {
    assert.equal(normalizeSmsNumberFileName('C:\\temp\\numbers.csv'), 'numbers.csv')
    assert.throws(() => normalizeSmsNumberFileName('..'), Error)
})
