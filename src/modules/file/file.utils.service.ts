import { allLocales, Faker } from '@faker-js/faker'
import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common'
import { type UploadedFileInfo } from '@wlisfes/chat-web-base-schema/decorator'
import { type AuthPrincipal } from '@wlisfes/chat-web-base-schema/auth'
import { DataBaseService, EntityManager, InjectRepository, Repository } from '@wlisfes/chat-web-base-schema/database'
import { isNotEmpty, moment } from '@wlisfes/chat-web-base-schema/utils'
import * as Schema from '@wlisfes/chat-web-base-schema'
import * as FileConstants from '@/modules/file/file.constants'

/** 经 multipart 上传的号码文件。 */
export type SmsUploadedNumberFile = UploadedFileInfo

/** 号码文件解析结果。内容不落库，只保留计数和格式结论。 */
export interface SmsNumberFileParseResult {
    status: Schema.TbSmsNumberFileStatus
    validCount: number
    invalidCount: number
    duplicateCount: number
    totalCount: number
    errorMessage?: string
}

/** 有效号码：可带前导 +，主体 8 到 15 位数字。 */
const SMS_NUMBER_PATTERN = /^\+?\d{8,15}$/

/** 一个可生成合法号码的国家方向。code 是国际区号，format 是 faker 的国际号码模板。 */
interface SmsNumberDirection {
    code: string
    format: string
}

/** 只用于随机挑选国家方向，号码本身按模板数字位生成。 */
const SMS_NUMBER_FAKER = new Faker({ locale: [allLocales.en] })

@Injectable()
export class SmsFileUtilsService {
    /** 国家方向只整理一次，后续下载直接复用。 */
    private smsNumberDirections?: SmsNumberDirection[]

    constructor(
        @InjectRepository(Schema.TbSmsNumberFile) private readonly repository: Repository<Schema.TbSmsNumberFile>,
        private readonly database: DataBaseService
    ) {}

    /** 网关把 C 端客户主键放在 uid。 */
    public resolveCustomerKeyId(principal: AuthPrincipal): number {
        const userKeyId = Number(principal.uid)
        if (!Number.isInteger(userKeyId) || userKeyId < 1) {
            throw new ForbiddenException('当前登录客户无效')
        }
        return userKeyId
    }

    /** 解析号码文件。只接受模板 xlsx，第一列每个非空单元格算一个号码。 */
    public async parseSmsNumberFile(buffer: Buffer, maxLines = FileConstants.SMS_NUMBER_FILE_MAX_LINES): Promise<SmsNumberFileParseResult> {
        const numbers = await this.readSmsNumberWorkbook(buffer)
        if (numbers === undefined) {
            return this.formatError('文件不可读')
        }
        const filled = numbers.map(value => value.trim()).filter(Boolean)
        if (filled.length > maxLines) {
            return this.formatError('超过 50 万行')
        }
        const invalid = filled.filter(number => !SMS_NUMBER_PATTERN.test(number))
        const valid = filled.filter(number => SMS_NUMBER_PATTERN.test(number))
        const unique = new Set(valid)
        return {
            status: Schema.TbSmsNumberFileStatus.VALIDATED,
            validCount: unique.size,
            invalidCount: invalid.length,
            duplicateCount: valid.length - unique.size,
            totalCount: filled.length
        }
    }

    /** 生成号码文件模板下载名。${date} 用 dayjs 替换为当前本地时间，精确到秒。 */
    public buildSmsNumberFileTemplateName(date = new Date()): string {
        return FileConstants.SMS_NUMBER_FILE_TEMPLATE_NAME.replace('${date}', moment(date).format('YYYYMMDDHHmmss'))
    }

    /** 生成号码文件模板。第一列是号码，count 指定行数，code 指定国家方向。不传 code 时每行随机一个国家。 */
    public async buildSmsNumberFileTemplate(count = 0, code?: string): Promise<Buffer> {
        const directions = this.resolveSmsNumberDirections(code)
        const rows = Array.from({ length: count }, () => ({
            number: this.createFakeSmsNumber(SMS_NUMBER_FAKER.helpers.arrayElement(directions))
        }))
        return this.writeSmsNumberRows(rows)
    }

    /** 按给定第一列内容生成工作簿，供解析测试构造非法号码。第一行是表头，不计入号码。 */
    public async buildSmsNumberFileTemplateFromRows(values: string[]): Promise<Buffer> {
        const [header = '号码', ...numbers] = values
        return Schema.writeExcelSheet(
            numbers.map(number => ({ number })),
            {
                columns: [{ header, key: 'number', width: 20 }]
            }
        )
    }

    /** 把号码行写成第一列表头为号码的 xlsx。 */
    private async writeSmsNumberRows(rows: Array<{ number: string }>): Promise<Buffer> {
        return Schema.writeExcelSheet(rows, {
            columns: [{ header: '号码', key: 'number', width: 20 }]
        })
    }

    /** 按国家方向取号码模板。未知方向直接拒绝，避免生成无法校验的号码。 */
    public resolveSmsNumberDirections(code?: string): SmsNumberDirection[] {
        const directions = this.listSmsNumberDirections()
        if (!code) {
            return directions
        }
        const matched = directions.filter(direction => direction.code === code)
        if (matched.length === 0) {
            throw new BadRequestException('不支持的国家方向')
        }
        return matched
    }

    /** 从 faker 国际号码模板提取国家方向。区号取 + 后、第一个占位符前的数字，并限制在 1 到 4 位。 */
    private listSmsNumberDirections(): SmsNumberDirection[] {
        if (this.smsNumberDirections) {
            return this.smsNumberDirections
        }
        const directions: SmsNumberDirection[] = []
        const seen = new Set<string>()
        Object.values(allLocales).forEach(locale => {
            const formats = locale.phone_number?.format?.international ?? []
            formats.forEach(format => {
                if (!format.startsWith('+')) {
                    return
                }
                const code = format
                    .slice(1)
                    .split('#')[0]
                    .replace(/[^0-9]/g, '')
                if (!/^[1-9]\d{0,3}$/.test(code) || seen.has(`${code}:${format}`)) {
                    return
                }
                const sample = format.replace(/[^0-9#]/g, '').replace(/#/g, '0')
                if (sample.length < 8 || sample.length > 15) {
                    return
                }
                seen.add(`${code}:${format}`)
                directions.push({ code, format })
            })
        })
        this.smsNumberDirections = directions
        return directions
    }

    /** 按号码模板生成一个可通过号码文件校验的国际号码，不带前导 +。 */
    public createFakeSmsNumber(direction: SmsNumberDirection): string {
        return direction.format.replace(/[^0-9#]/g, '').replace(/#/g, () => SMS_NUMBER_FAKER.string.numeric(1))
    }

    /** 只保留文件名本身，去掉路径和首尾空白。Multer 默认把 multipart 文件名按 latin1 解析，中文名要还原成 UTF-8。 */
    public normalizeSmsNumberFileName(value: string | undefined): string {
        const decoded = this.decodeSmsNumberFileName(value)
        const name = decoded.replace(/\\/g, '/').split('/').pop()?.trim() ?? ''
        if (!name || name === '.' || name === '..') {
            throw new BadRequestException('号码文件名不能为空')
        }
        return name.slice(0, 255)
    }

    /** multipart 文件名没有 charset 时按 latin1 字节还原 UTF-8。已经是合法中文名或不是 UTF-8 字节时保持原样。 */
    private decodeSmsNumberFileName(value: string | undefined): string {
        const name = value ?? ''
        const decoded = Buffer.from(name, 'latin1').toString('utf8')
        if (decoded.includes('\uFFFD')) {
            return name
        }
        // 只还原 latin1 误解码：合法中文名（如「1000条号码文件」）经 latin1 截断后会被解成错误的汉字，必须以原样为准。
        if (/[^\u0000-\u00ff]/.test(name)) {
            return name
        }
        return decoded
    }

    /** 查询必需的号码文件；传入事务管理器时加写锁。 */
    public async findRequired(keyId: number, manager?: EntityManager): Promise<Schema.TbSmsNumberFile> {
        const repository = (manager ?? this.repository.manager).getRepository(Schema.TbSmsNumberFile)
        const file = await this.database.builder(repository, qb => {
            qb.where('t.keyId = :keyId', { keyId })
            if (isNotEmpty(manager)) {
                qb.setLock('pessimistic_write')
            }
            return qb.getOne()
        })
        if (!file) {
            throw new NotFoundException('号码文件不存在')
        }
        return file
    }

    /** 按文件 ID 查询必需的号码文件；fileId 即对象键末尾的随机 UUID。 */
    public async findRequiredByFileId(fileId: string, manager?: EntityManager): Promise<Schema.TbSmsNumberFile> {
        const repository = (manager ?? this.repository.manager).getRepository(Schema.TbSmsNumberFile)
        const file = await this.database.builder(repository, qb => {
            qb.where('t.fileId = :fileId', { fileId })
            if (isNotEmpty(manager)) {
                qb.setLock('pessimistic_write')
            }
            return qb.getOne()
        })
        if (!file) {
            throw new NotFoundException('号码文件不存在')
        }
        return file
    }

    /** 号码文件归属校验：只能操作当前登录客户自己的文件。 */
    public assertCustomerFile(file: Schema.TbSmsNumberFile, userKeyId: number): void {
        if (file.userKeyId !== userKeyId) {
            throw new ForbiddenException('无权操作该号码文件')
        }
    }

    /** 读取工作簿第一列。打不开或没有工作表时返回 undefined。表头不计入号码。 */
    public async readSmsNumberWorkbook(buffer: Buffer): Promise<string[] | undefined> {
        const rows = await this.readSmsNumberWorkbookAll(buffer)
        if (rows === undefined) {
            return undefined
        }
        return rows.length === 0 ? [] : rows.slice(1).map(row => row.COLUMN_1 ?? '')
    }

    /** 读取工作簿第一列全部行（含表头）。打不开或没有工作表时返回 undefined。 */
    public async readSmsNumberWorkbookAll(buffer: Buffer): Promise<Schema.ExcelParseResult['list'] | undefined> {
        try {
            const parsed = await Schema.parseExcelSheet(buffer)
            return parsed.list
        } catch {
            return undefined
        }
    }

    /** 格式错误不保留部分计数，避免把未读完的文件当成可发送文件。 */
    private formatError(errorMessage: string): SmsNumberFileParseResult {
        return {
            status: Schema.TbSmsNumberFileStatus.FORMAT_ERROR,
            validCount: 0,
            invalidCount: 0,
            duplicateCount: 0,
            totalCount: 0,
            errorMessage
        }
    }
}
