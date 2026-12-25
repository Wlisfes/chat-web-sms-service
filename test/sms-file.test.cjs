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
        await utils.buildSmsNumberFileTemplateFromRows(['号码', '13800138000', '+8613800138001', 'bad', '13800138000', ''])
    )
    assert.equal(parsed.status, TbSmsNumberFileStatus.VALIDATED)
    assert.equal(parsed.totalCount, 4)
    assert.equal(parsed.validCount, 2)
    assert.equal(parsed.invalidCount, 1)
    assert.equal(parsed.duplicateCount, 1)
})

test('号码文件超过行数上限时记为格式错误', async () => {
    const utils = createUtils()
    const parsed = await utils.parseSmsNumberFile(await utils.buildSmsNumberFileTemplateFromRows(['号码', '13800138000', '13800138001']), 1)
    assert.equal(parsed.status, TbSmsNumberFileStatus.FORMAT_ERROR)
    assert.equal(parsed.errorMessage, '超过 50 万行')
    assert.equal(parsed.totalCount, 0)
})

test('号码文件模板按指定行数生成且号码都合法', async () => {
    const utils = createUtils()
    const parsed = await utils.parseSmsNumberFile(await utils.buildSmsNumberFileTemplate(3))
    assert.equal(parsed.status, TbSmsNumberFileStatus.VALIDATED)
    assert.equal(parsed.invalidCount, 0)
    assert.equal(parsed.validCount, 3)
    assert.equal(parsed.totalCount, 3)
})

test('号码文件模板按国家方向生成且号码都以该区号开头', async () => {
    const utils = createUtils()
    const numbers = Array.from({ length: 5 }, () => utils.createFakeSmsNumber(utils.resolveSmsNumberDirections('86')[0]))
    assert.ok(numbers.every(number => number.startsWith('86')))
    assert.ok(numbers.every(number => /^\d{8,15}$/.test(number)))
    assert.throws(() => utils.resolveSmsNumberDirections('000'), Error)
})

test('不是 xlsx 的号码文件记为不可读', async () => {
    const utils = createUtils()
    const parsed = await utils.parseSmsNumberFile(Buffer.from('13800138000\n'))
    assert.equal(parsed.status, TbSmsNumberFileStatus.FORMAT_ERROR)
    assert.equal(parsed.errorMessage, '文件不可读')
})

test('号码文件模板名用当前时间替换日期占位符', () => {
    const utils = createUtils()
    assert.equal(utils.buildSmsNumberFileTemplateName(new Date(2026, 11, 6, 18, 55, 44)), '号码文件模板-20261206185544.xlsx')
})

test('号码文件名去掉路径并拒绝空名', () => {
    const utils = createUtils()
    assert.equal(utils.normalizeSmsNumberFileName('C:\\temp\\numbers.csv'), 'numbers.csv')
    assert.throws(() => utils.normalizeSmsNumberFileName('..'), Error)
})

test('号码文件名还原 multipart 的 latin1 中文名', () => {
    const utils = createUtils()
    const original = '号码文件模板-20261206194033.xlsx'
    const latin1Name = Buffer.from(original, 'utf8').toString('latin1')
    assert.equal(utils.normalizeSmsNumberFileName(latin1Name), original)
    assert.equal(utils.normalizeSmsNumberFileName(original), original)
})

test('号码文件归属校验拒绝他人文件', () => {
    const utils = createUtils()
    const file = { keyId: 1, userKeyId: 100, fileKey: 'sms/sheet/a', fileName: 'a.xlsx' }
    assert.doesNotThrow(() => utils.assertCustomerFile(file, 100))
    assert.throws(() => utils.assertCustomerFile(file, 200), ForbiddenException)
})

test('号码文件内容预览返回第一列并标记截断', async () => {
    const utils = createUtils()
    const buffer = await utils.buildSmsNumberFileTemplateFromRows(['号码', '13800138000', '13800138001'])
    const rows = await utils.readSmsNumberWorkbookAll(buffer)
    assert.deepEqual(
        rows.map(row => row.COLUMN_1),
        ['号码', '13800138000', '13800138001']
    )
    assert.deepEqual(await utils.readSmsNumberWorkbook(buffer), ['13800138000', '13800138001'])
    assert.equal(await utils.readSmsNumberWorkbookAll(Buffer.from('not xlsx')), undefined)
})
