const test = require('node:test')
const assert = require('node:assert/strict')
const { ROUTE_ARGS_METADATA } = require('@nestjs/common/constants')
const { BadRequestException, PayloadTooLargeException } = require('@nestjs/common')
const { UploadedFile } = require('@wlisfes/chat-web-base-schema/decorator')

function createContext(request) {
    return {
        switchToHttp: () => ({
            getRequest: () => request
        })
    }
}

/** 取参数装饰器写进路由参数元数据的工厂，按 Nest 运行时的方式调用。 */
function createDecoratedMethod(options) {
    class Probe {
        handler(file) {
            return file
        }
    }
    UploadedFile(options)(Probe.prototype, 'handler', 0)
    const metadata = Reflect.getMetadata(ROUTE_ARGS_METADATA, Probe, 'handler')
    const entry = Object.values(metadata ?? {})[0]
    assert.equal(typeof entry?.factory, 'function', '参数装饰器应注册路由参数元数据')
    return request => entry.factory(entry.data, createContext(request), entry.index, entry.pipes)
}

test('通用文件装饰器返回非空文件', () => {
    const readFile = createDecoratedMethod({ maxSize: 10 })
    const file = { buffer: Buffer.from('abc'), size: 3 }
    assert.equal(readFile({ file }), file)
})

test('通用文件装饰器缺少文件时抛 400', () => {
    const readFile = createDecoratedMethod()
    assert.throws(() => readFile({}), BadRequestException)
})

test('通用文件装饰器超过大小上限时抛 413，并支持自定义文案', () => {
    const readFile = createDecoratedMethod({ maxSize: 2, maxSizeMessage: '号码文件不能超过100MB' })
    const file = { buffer: Buffer.from('abc'), size: 3 }
    assert.throws(
        () => readFile({ file }),
        error => error instanceof PayloadTooLargeException && error.message === '号码文件不能超过100MB'
    )
})
