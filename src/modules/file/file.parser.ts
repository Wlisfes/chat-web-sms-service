import { BadRequestException } from '@nestjs/common'
import { TbSmsNumberFileStatus } from '@wlisfes/chat-web-base-schema'
import { SMS_NUMBER_FILE_MAX_LINES } from '@/modules/file/file.constants'

/** 号码文件解析结果。内容不落库，只保留计数和格式结论。 */
export interface SmsNumberFileParseResult {
    status: TbSmsNumberFileStatus
    validCount: number
    invalidCount: number
    duplicateCount: number
    totalCount: number
    errorMessage?: string
}

/** 有效号码：可带前导 +，主体 8 到 15 位数字。 */
const SMS_NUMBER_PATTERN = /^\+?\d{8,15}$/

/** 解析号码文件。超过行数上限或无法按文本读取时记为格式错误，其余文件按行统计。 */
export function parseSmsNumberFile(buffer: Buffer, maxLines = SMS_NUMBER_FILE_MAX_LINES): SmsNumberFileParseResult {
    const text = decodeSmsNumberFile(buffer)
    if (text === undefined) {
        return formatError('文件不可读')
    }
    const seen = new Set<string>()
    let validCount = 0
    let invalidCount = 0
    let duplicateCount = 0
    let totalCount = 0
    for (const line of text.split(/\r?\n/)) {
        const number = line.trim()
        if (!number) {
            continue
        }
        totalCount += 1
        if (totalCount > maxLines) {
            return formatError('超过 50 万行')
        }
        if (!SMS_NUMBER_PATTERN.test(number)) {
            invalidCount += 1
            continue
        }
        if (seen.has(number)) {
            duplicateCount += 1
            continue
        }
        seen.add(number)
        validCount += 1
    }
    return {
        status: TbSmsNumberFileStatus.VALIDATED,
        validCount,
        invalidCount,
        duplicateCount,
        totalCount
    }
}

/** 优先按 UTF-8 读取。带替换字符时再尝试 GB18030，两种都失败视为不可读。 */
function decodeSmsNumberFile(buffer: Buffer): string | undefined {
    if (buffer.includes(0)) {
        return undefined
    }
    const utf8 = new TextDecoder('utf-8', { fatal: false }).decode(buffer)
    if (!utf8.includes('\uFFFD')) {
        return utf8
    }
    try {
        return new TextDecoder('gb18030', { fatal: true }).decode(buffer)
    } catch {
        return undefined
    }
}

/** 格式错误不保留部分计数，避免把未读完的文件当成可发送文件。 */
function formatError(errorMessage: string): SmsNumberFileParseResult {
    return {
        status: TbSmsNumberFileStatus.FORMAT_ERROR,
        validCount: 0,
        invalidCount: 0,
        duplicateCount: 0,
        totalCount: 0,
        errorMessage
    }
}

/** 只保留文件名本身，去掉路径和首尾空白。 */
export function normalizeSmsNumberFileName(value: string | undefined): string {
    const name = (value ?? '').replace(/\\/g, '/').split('/').pop()?.trim() ?? ''
    if (!name || name === '.' || name === '..') {
        throw new BadRequestException('号码文件名不能为空')
    }
    return name.slice(0, 255)
}
