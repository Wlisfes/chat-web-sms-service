import { SMS_NUMBER_FILE_MAX_ROWS, SMS_NUMBER_INVALID_REASON } from '@/modules/file/file.constants'
import { inspectSmsNumber, type ParsedSmsNumber } from '@/modules/file/file.phone'
import { readXlsxRows } from '@/modules/file/file.xlsx'

export interface NumberFileRow {
    rowNumber: number
    rawContent: string
    countryCode: string
    nationalNumber: string
}

export interface NumberFileParseResult {
    valid: ParsedSmsNumber[]
    invalid: Array<{ rowNumber: number; rawContent: string; reason: string }>
    duplicateCount: number
    totalCount: number
    errorMessage?: string
}

/** 解析 CSV、TXT、XLSX。表头 country_code,phone 可有可无。 */
export function parseNumberFile(buffer: Buffer, fileName: string, maxRows = SMS_NUMBER_FILE_MAX_ROWS): NumberFileParseResult {
    const extension = fileName.split('.').pop()?.toLowerCase()
    let rows: string[][]
    try {
        if (extension === 'xlsx') {
            rows = readXlsxRows(buffer)
        } else if (extension === 'csv' || extension === 'txt') {
            rows = readDelimitedRows(buffer.toString('utf8'))
        } else {
            return emptyResult('仅支持 CSV、TXT、XLSX 文件')
        }
    } catch {
        return emptyResult('文件不可读')
    }
    return classifyRows(rows, maxRows)
}

export function parseNormalizedNumbers(text: string): ParsedSmsNumber[] {
    const numbers: ParsedSmsNumber[] = []
    for (const line of text.split(/\r?\n/)) {
        const trimmed = line.trim()
        if (!trimmed) {
            continue
        }
        const [countryCode, nationalNumber] = splitCsvLine(trimmed)
        const checked = inspectSmsNumber(countryCode, nationalNumber)
        if (checked.ok) {
            numbers.push(checked.value)
        }
    }
    return numbers
}

export function formatNormalizedNumbers(numbers: ParsedSmsNumber[]): string {
    return numbers.map(item => item.countryCode + ',' + item.nationalNumber).join('\n') + (numbers.length ? '\n' : '')
}

function classifyRows(rows: string[][], maxRows: number): NumberFileParseResult {
    const data = dropHeader(rows)
    if (data.length > maxRows) {
        return emptyResult(SMS_NUMBER_INVALID_REASON.TOO_MANY)
    }
    const valid: ParsedSmsNumber[] = []
    const invalid: NumberFileParseResult['invalid'] = []
    const seen = new Set<string>()
    let duplicateCount = 0
    for (const row of data) {
        const checked = inspectSmsNumber(row.countryCode, row.nationalNumber)
        if (checked.ok === false) {
            invalid.push({ rowNumber: row.rowNumber, rawContent: row.rawContent, reason: checked.reason })
            continue
        }
        if (seen.has(checked.value.toNumber)) {
            duplicateCount += 1
            continue
        }
        seen.add(checked.value.toNumber)
        valid.push(checked.value)
    }
    return { valid, invalid, duplicateCount, totalCount: data.length }
}

function dropHeader(rows: string[][]): NumberFileRow[] {
    const mapped = rows.map((cells, index) => ({
        rowNumber: index + 1,
        rawContent: cells.slice(0, 2).join(','),
        countryCode: cells.length > 1 ? (cells[0] ?? '').trim() : '',
        nationalNumber: cells.length > 1 ? (cells[1] ?? '').trim() : (cells[0] ?? '').trim()
    }))
    const first = mapped[0]
    if (!first) {
        return []
    }
    const header = first.countryCode.toLowerCase() === 'country_code' && first.nationalNumber.toLowerCase() === 'phone'
    const data = header ? mapped.slice(1) : mapped
    return data.filter(row => row.countryCode || row.nationalNumber || row.rawContent)
}

function readDelimitedRows(text: string): string[][] {
    const source = text.replace(/^\uFEFF/, '')
    const rows: string[][] = []
    let row: string[] = []
    let cell = ''
    let quoted = false
    for (let index = 0; index < source.length; index += 1) {
        const char = source[index]
        if (quoted) {
            if (char === '"') {
                if (source[index + 1] === '"') {
                    cell += '"'
                    index += 1
                } else {
                    quoted = false
                }
            } else {
                cell += char
            }
            continue
        }
        if (char === '"') {
            quoted = true
            continue
        }
        if (char === ',') {
            row.push(cell)
            cell = ''
            continue
        }
        if (char === '\n') {
            row.push(cell)
            rows.push(row)
            row = []
            cell = ''
            continue
        }
        if (char !== '\r') {
            cell += char
        }
    }
    if (cell || row.length) {
        row.push(cell)
        rows.push(row)
    }
    return rows
}

function splitCsvLine(line: string): [string, string] {
    const cells = readDelimitedRows(line)[0] ?? []
    if (cells.length <= 1) {
        return ['', cells[0] ?? '']
    }
    return [cells[0] ?? '', cells[1] ?? '']
}

function emptyResult(errorMessage: string): NumberFileParseResult {
    return { valid: [], invalid: [], duplicateCount: 0, totalCount: 0, errorMessage }
}
