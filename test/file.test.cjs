const test = require('node:test')
const assert = require('node:assert/strict')
const { inspectSmsNumber, maskSmsNumber } = require('../dist/modules/file/file.phone')
const { parseNumberFile } = require('../dist/modules/file/file.parse')
const {
    resolveTaskProgress,
    resolveDeliveryRate,
    resolveSchedule,
    renderSmsTemplate,
    resolveWebSourceLabel,
    measureSmsContent
} = require('../dist/modules/send/send.compose')

test('国际号码按区号和国内号码校验，区号留空按 86', () => {
    const ok = inspectSmsNumber('', '13800138000')
    assert.equal(ok.ok, true)
    assert.equal(ok.value.toNumber, '8613800138000')
    assert.equal(inspectSmsNumber('86', '').ok, false)
    assert.equal(inspectSmsNumber('86', '').reason, '缺少号码')
    assert.equal(inspectSmsNumber('+86', '13800138000').reason, '含加号或非数字')
    assert.equal(inspectSmsNumber('999', '13800138000').reason, '区号无法识别')
    assert.equal(inspectSmsNumber('86', '12345').reason, '号码位数不符合该国家')
})

test('号码打码保留国家区号和末 4 位', () => {
    assert.equal(maskSmsNumber('86', '13800138000'), '86138****8000')
})

test('CSV 跳过表头并去重，TXT 单列按 86', () => {
    const csv = parseNumberFile(
        Buffer.from('country_code,phone\n86,13800138000\n86,13800138000\n,13800138001\n+1,2025550100\n'),
        'numbers.csv'
    )
    assert.equal(csv.valid.length, 2)
    assert.equal(csv.duplicateCount, 1)
    assert.equal(csv.invalid.length, 1)
    assert.equal(csv.invalid[0].reason, '含加号或非数字')
    const txt = parseNumberFile(Buffer.from('13800138000\n'), 'numbers.txt')
    assert.equal(txt.valid[0].countryCode, '86')
})

test('超过行数上限记为超出 50 万行', () => {
    const text = 'country_code,phone\n' + '86,13800138000\n'.repeat(3)
    const parsed = parseNumberFile(Buffer.from(text), 'numbers.csv', 2)
    assert.equal(parsed.errorMessage, '超出 50 万行')
})

test('进度在总数为 0 时为 0，送达率在提交为 0 时为空', () => {
    assert.equal(resolveTaskProgress(1, 1, 1, 0), 0)
    assert.equal(resolveTaskProgress(1, 1, 0, 4), 0.5)
    assert.equal(resolveDeliveryRate(1, 0), null)
    assert.equal(resolveDeliveryRate(1, 2), 50)
})

test('定时必须是未来的日期时间，变量缺一不可', () => {
    assert.equal(resolveSchedule('18:30').ok, false)
    assert.equal(resolveSchedule('').ok, true)
    assert.equal(renderSmsTemplate('验证码 ${code}', {}).ok, false)
    assert.equal(renderSmsTemplate('验证码 ${code}', { code: '123456' }).content, '验证码 123456')
    assert.equal(resolveWebSourceLabel('manual', null), '网页 · 手动输入')
    assert.equal(resolveWebSourceLabel('file', '客户包.csv'), '网页 · 客户包.csv')
    assert.equal(measureSmsContent('hello').encoding, 'GSM7')
    assert.equal(measureSmsContent('你好').encoding, 'UCS2')
})

test('对象存储写入失败后号码文件改为格式错误并记下原因', async () => {
    const { SmsFileService } = require('../dist/modules/file/file.service')
    const Schema = require('@wlisfes/chat-web-base-schema')
    let settle
    const updated = new Promise(resolve => {
        settle = resolve
    })
    const repository = {
        create(data) {
            return data
        },
        async save(data) {
            return { ...data, keyId: 9, createTime: new Date('2026-12-03T04:00:00Z') }
        },
        async update(where, patch) {
            settle({ where, patch })
            return { affected: 1 }
        }
    }
    const storage = {
        createFileKey() {
            return 'sms/nf/12/test-key'
        },
        async put(key) {
            if (String(key).endsWith('.valid')) {
                throw new Error('对象存储写入失败')
            }
        }
    }
    const service = new SmsFileService(repository, {}, {}, storage)
    service.logger.error = () => {}
    const uploaded = await service.httpBaseSmsUploadMineFile(
        { uid: '12' },
        {
            buffer: Buffer.from('country_code,phone\n86,13800138000\n'),
            size: Buffer.from('country_code,phone\n86,13800138000\n').length,
            originalname: 'numbers.csv'
        }
    )
    assert.equal(uploaded.status, Schema.TbSmsNumberFileStatus.PARSING)
    const saved = await Promise.race([
        updated,
        new Promise((_, reject) => setTimeout(() => reject(new Error('解析失败后状态没有更新')), 2000))
    ])
    assert.equal(saved.where.keyId, 9)
    assert.equal(saved.patch.status, Schema.TbSmsNumberFileStatus.FORMAT_ERROR)
    assert.equal(saved.patch.errorMessage, '对象存储写入失败')
    assert.notEqual(saved.patch.status, Schema.TbSmsNumberFileStatus.PARSING)
})

test('计费条数按内容计算：307 个 GSM7 基本字符和 135 个 UCS2 字符都是 2 条，扩展字符占 2 个 septet', () => {
    const gsm7 = measureSmsContent('a'.repeat(307))
    assert.equal(gsm7.encoding, 'GSM7')
    assert.equal(gsm7.billingSegments, 2)
    const ucs2 = measureSmsContent('你'.repeat(135))
    assert.equal(ucs2.encoding, 'UCS2')
    assert.equal(ucs2.billingSegments, 2)
    assert.equal(measureSmsContent('a'.repeat(160)).billingSegments, 1)
    assert.equal(measureSmsContent('a'.repeat(159) + '^').encoding, 'GSM7')
    assert.equal(measureSmsContent('a'.repeat(159) + '^').billingSegments, 2)
})
