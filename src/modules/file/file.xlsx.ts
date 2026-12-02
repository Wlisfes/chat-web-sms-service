import { inflateRawSync } from 'node:zlib'

/** 读取 xlsx 压缩包中的文件。只支持常规 ZIP，不支持 ZIP64。 */
export function readZipEntries(buffer: Buffer): Map<string, Buffer> {
    const eocd = findEndOfCentralDirectory(buffer)
    if (eocd < 0) {
        throw new Error('不是有效的 XLSX 文件')
    }
    const count = buffer.readUInt16LE(eocd + 10)
    let offset = buffer.readUInt32LE(eocd + 16)
    const entries = new Map<string, Buffer>()
    for (let index = 0; index < count; index += 1) {
        if (offset + 46 > buffer.length || buffer.readUInt32LE(offset) !== 0x02014b50) {
            throw new Error('不是有效的 XLSX 文件')
        }
        const method = buffer.readUInt16LE(offset + 10)
        const compressedSize = buffer.readUInt32LE(offset + 20)
        const nameLength = buffer.readUInt16LE(offset + 28)
        const extraLength = buffer.readUInt16LE(offset + 30)
        const commentLength = buffer.readUInt16LE(offset + 32)
        const localOffset = buffer.readUInt32LE(offset + 42)
        const name = buffer.toString('utf8', offset + 46, offset + 46 + nameLength).replace(/\\/g, '/')
        const localNameLength = buffer.readUInt16LE(localOffset + 26)
        const localExtraLength = buffer.readUInt16LE(localOffset + 28)
        const dataStart = localOffset + 30 + localNameLength + localExtraLength
        const compressed = buffer.subarray(dataStart, dataStart + compressedSize)
        if (method === 0) {
            entries.set(name, Buffer.from(compressed))
        } else if (method === 8) {
            entries.set(name, inflateRawSync(compressed))
        } else {
            throw new Error('XLSX 压缩方式不支持')
        }
        offset += 46 + nameLength + extraLength + commentLength
    }
    return entries
}

function findEndOfCentralDirectory(buffer: Buffer): number {
    const min = Math.max(0, buffer.length - 22 - 65535)
    for (let index = buffer.length - 22; index >= min; index -= 1) {
        if (buffer.readUInt32LE(index) === 0x06054b50) {
            return index
        }
    }
    return -1
}

/** 读取 xlsx 第一个工作表的前两列。表头可有可无。 */
export function readXlsxRows(buffer: Buffer): string[][] {
    const entries = readZipEntries(buffer)
    const sheetName = [...entries.keys()].filter(name => /^xl\/worksheets\/sheet\d+\.xml$/i.test(name)).sort()[0]
    if (!sheetName) {
        throw new Error('XLSX 缺少工作表')
    }
    const shared = readSharedStrings(entries.get('xl/sharedStrings.xml')?.toString('utf8') ?? '')
    return readSheetRows(entries.get(sheetName).toString('utf8'), shared)
}

function readSharedStrings(xml: string): string[] {
    const items: string[] = []
    for (const block of xml.match(/<si\b[\s\S]*?<\/si>/g) ?? []) {
        const texts = [...block.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map(match => decodeXml(match[1]))
        items.push(texts.join(''))
    }
    return items
}

function readSheetRows(xml: string, shared: string[]): string[][] {
    const rows: string[][] = []
    for (const row of xml.match(/<row\b[\s\S]*?<\/row>/g) ?? []) {
        const values = new Map<number, string>()
        let max = -1
        for (const cell of row.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
            const attrs = cell[1]
            const body = cell[2] ?? ''
            const ref = attrs.match(/\br="([A-Z]+)\d+"/)
            const column = ref ? columnIndex(ref[1]) : max + 1
            values.set(column, readCell(attrs, body, shared))
            max = Math.max(max, column)
        }
        const line: string[] = []
        for (let index = 0; index <= Math.max(max, 1); index += 1) {
            line.push(values.get(index) ?? '')
        }
        rows.push(line)
    }
    return rows
}

function readCell(attrs: string, body: string, shared: string[]): string {
    const type = attrs.match(/\bt="([^"]+)"/)?.[1]
    if (type === 'inlineStr') {
        return [...body.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)]
            .map(match => decodeXml(match[1]))
            .join('')
            .trim()
    }
    const raw = decodeXml(body.match(/<v>([\s\S]*?)<\/v>/)?.[1] ?? '').trim()
    if (type === 's') {
        return (shared[Number(raw)] ?? '').trim()
    }
    if (/e/i.test(raw) && Number.isFinite(Number(raw))) {
        return String(Math.round(Number(raw)))
    }
    return raw.replace(/\.0+$/, '')
}

function columnIndex(letters: string): number {
    let index = 0
    for (const char of letters) {
        index = index * 26 + (char.charCodeAt(0) - 64)
    }
    return index - 1
}

function decodeXml(text: string): string {
    return text
        .replace(/&#(\d+);/g, (_, value) => String.fromCodePoint(Number(value)))
        .replace(/&#x([0-9a-fA-F]+);/g, (_, value) => String.fromCodePoint(parseInt(value, 16)))
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'")
        .replace(/&amp;/g, '&')
}
