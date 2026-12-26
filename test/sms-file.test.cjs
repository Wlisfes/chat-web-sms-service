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

test('号码文件详情按 fileId 查询并原样返回 storage 文件信息与下载地址', async () => {
    const { SmsFileService } = require('../dist/modules/file/file.service')
    const service = Object.create(SmsFileService.prototype)
    const lookedUp = []
    const resolvedWith = []
    service.smsFileUtilsService = {
        resolveCustomerKeyId: value => Number(value.uid),
        findRequiredByFileId: async fileId => {
            lookedUp.push(fileId)
            return {
                fileId,
                fileName: 'numbers.xlsx',
                fileKey: 'sms/sheet/f-1.xlsx',
                fileSize: 20480
            }
        },
        assertCustomerFile: () => {}
    }
    service.configService = { get: () => 'feign-token' }
    service.storageClient = {
        httpBaseStorageObjectResolver: async (_authorization, input) => {
            resolvedWith.push(input)
            return {
                fileId: 'f-1',
                fileName: 'numbers.xlsx',
                fileKey: 'sms/sheet/f-1.xlsx',
                fileSize: 20480,
                bucket: 'web',
                source: 'chat-web-sms-service',
                fileUrl: 'https://garage/web/sms/sheet/f-1.xlsx?X-Amz-Expires=900',
                checkUrl: 'https://kkfileview/onlinePreview?url=abc',
                expire: '2026-12-26 16:42:24'
            }
        }
    }
    const result = await service.httpBaseSmsResolveMineFile({ uid: '10241010' }, { fileId: 'f-1' })
    assert.deepEqual(lookedUp, ['f-1'])
    assert.deepEqual(resolvedWith, [{ fileId: 'f-1' }])
    assert.deepEqual(result, {
        fileId: 'f-1',
        fileName: 'numbers.xlsx',
        fileKey: 'sms/sheet/f-1.xlsx',
        fileSize: 20480,
        bucket: 'web',
        source: 'chat-web-sms-service',
        fileUrl: 'https://garage/web/sms/sheet/f-1.xlsx?X-Amz-Expires=900',
        checkUrl: 'https://kkfileview/onlinePreview?url=abc',
        expire: '2026-12-26 16:42:24'
    })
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

function createUploadFileService({ uploaded, uploadError } = {}) {
    const { SmsFileService } = require('../dist/modules/file/file.service')
    const calls = []
    const saved = []
    const uploadInputs = []
    const manager = {
        create(_entity, values) {
            calls.push(['create'])
            return { keyId: 1, ...values }
        },
        async save(file) {
            calls.push(['save'])
            saved.push(file)
            return file
        }
    }
    const repository = {
        manager: {
            async transaction(callback) {
                calls.push(['transaction-start'])
                try {
                    const result = await callback(manager)
                    calls.push(['transaction-commit'])
                    return result
                } catch (error) {
                    calls.push(['transaction-rollback'])
                    throw error
                }
            }
        }
    }
    const principal = { uid: '10241010' }
    const file = { buffer: Buffer.from('x'), size: 1, mimetype: 'application/vnd.ms-excel', originalname: '1000条号码文件.xlsx' }
    const utils = Object.create(SmsFileUtilsService.prototype)
    utils.resolveCustomerKeyId = value => Number(value.uid)
    utils.parseSmsNumberFile = async () => {
        calls.push(['parse'])
        return { status: TbSmsNumberFileStatus.VALIDATED, validCount: 1, invalidCount: 0, duplicateCount: 0, totalCount: 1 }
    }
    const configService = { get: () => 'feign-token' }
    const storageClient = {
        httpBaseStorageUploadObject: async (_authorization, input) => {
            calls.push(['upload'])
            uploadInputs.push(input)
            if (uploadError) {
                throw uploadError
            }
            return (
                uploaded ?? {
                    fileId: 'f-1',
                    fileName: 'a.xlsx',
                    fileKey: 'sms/sheet/a.xlsx',
                    fileSize: 1,
                    fileUrl: 'https://u',
                    checkUrl: 'https://c',
                    expire: '2026-12-26 10:15:00'
                }
            )
        }
    }
    const service = Object.create(SmsFileService.prototype)
    service.repository = repository
    service.database = {}
    service.smsFileUtilsService = utils
    service.configService = configService
    service.storageClient = storageClient
    return { service, calls, saved, uploadInputs, principal, file }
}

test('上传号码文件在事务内完成解析、上传与落库', async () => {
    const { service, calls, uploadInputs, principal, file } = createUploadFileService()
    const result = await service.httpBaseSmsUploadMineFile(principal, file)
    assert.deepEqual(calls, [['transaction-start'], ['parse'], ['upload'], ['create'], ['save'], ['transaction-commit']])
    // 原始文件名经 multipart 的 originalname 传给 storage，并先还原 multer 的 latin1 解码，避免列表只显示 fileId 或中文乱码。
    assert.equal(uploadInputs[0].fileName, '1000条号码文件.xlsx')
    assert.equal(result.fileKey, 'sms/sheet/a.xlsx')
    assert.equal(result.fileUrl, 'https://u')
    // 过期时间直接取 storage 上传响应里的 expire，不在本服务再算一遍。
    assert.equal(result.expire, '2026-12-26 10:15:00')
})

test('上传号码文件时把 multer 的 latin1 文件名还原成 UTF-8 再传给 storage', async () => {
    const { service, uploadInputs, principal, file } = createUploadFileService()
    // busboy/multer 默认把 multipart 的 filename 按 latin1 解码：浏览器发出的 UTF-8 字节会变成 æ²³å·¥äººç¾¤ 这类乱码。
    const original = '1000河工人群.xlsx'
    const latin1Name = Buffer.from(original, 'utf8').toString('latin1')
    assert.notEqual(latin1Name, original)
    await service.httpBaseSmsUploadMineFile(principal, { ...file, originalname: latin1Name })
    assert.equal(uploadInputs[0].fileName, original)
})

test('上传号码文件失败时事务回滚且不落库', async () => {
    const { service, calls, saved, principal, file } = createUploadFileService({ uploadError: new Error('storage down') })
    await assert.rejects(() => service.httpBaseSmsUploadMineFile(principal, file), /storage down/)
    assert.deepEqual(calls, [['transaction-start'], ['parse'], ['upload'], ['transaction-rollback']])
    assert.equal(saved.length, 0)
})
