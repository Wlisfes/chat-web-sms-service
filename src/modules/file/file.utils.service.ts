import { DeleteObjectCommand, PutObjectCommand, S3Client, S3ServiceException } from '@aws-sdk/client-s3'
import { BadGatewayException, BadRequestException, ForbiddenException, Inject, Injectable, PayloadTooLargeException } from '@nestjs/common'
import { type AuthPrincipal } from '@wlisfes/chat-web-base-schema/auth'
import { type SmsFileGarageConfig } from '@/modules/file/file.options'
import * as Schema from '@wlisfes/chat-web-base-schema'
import * as FileConstants from '@/modules/file/file.constants'

/** 经 multipart 上传的号码文件。 */
export interface SmsUploadedNumberFile {
    buffer: Buffer
    originalname?: string
    mimetype?: string
    size: number
}

/** 写入 Garage 后的对象信息。 */
export interface SmsNumberFileObject {
    key: string
    size: number
    contentType: string
}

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

/** 日期分段补零，保证对象键按天可排序。 */
function pad(value: number): string {
    return String(value).padStart(2, '0')
}

@Injectable()
export class SmsFileUtilsService {
    constructor(
        @Inject(FileConstants.S3) private readonly s3: S3Client,
        @Inject(FileConstants.S3_CONFIG) private readonly config: SmsFileGarageConfig
    ) {}

    /** 网关把 C 端客户主键放在 uid。 */
    public resolveCustomerKeyId(principal: AuthPrincipal): number {
        const userKeyId = Number(principal.uid)
        if (!Number.isInteger(userKeyId) || userKeyId < 1) {
            throw new ForbiddenException('当前登录客户无效')
        }
        return userKeyId
    }

    /** 生成客户隔离的对象键。文件名不进入键，避免超长和特殊字符。 */
    public buildObjectKey(userKeyId: number): string {
        const date = new Date()
        const day = `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}`
        return `${FileConstants.SMS_NUMBER_FILE_KEY_PREFIX}/${userKeyId}/${day}/${crypto.randomUUID()}`
    }

    /** 把号码文件写入 Garage。超过上限时拒绝，不改走预签名。 */
    public async putNumberFile(file: SmsUploadedNumberFile, key: string): Promise<SmsNumberFileObject> {
        if (!file?.buffer?.length) {
            throw new BadRequestException('上传文件不能为空')
        }
        if (file.size > FileConstants.SMS_NUMBER_FILE_MAX_UPLOAD_BYTES) {
            throw new PayloadTooLargeException('号码文件不能超过20MB')
        }
        const contentType = file.mimetype || 'text/plain'
        try {
            await this.s3.send(
                new PutObjectCommand({
                    Bucket: this.config.bucket,
                    Key: key,
                    Body: file.buffer,
                    ContentType: contentType
                })
            )
            return { key, size: file.size, contentType }
        } catch (error) {
            throw this.toException(error)
        }
    }

    /** 数据库写入失败时删除已经上传的对象，避免留下无记录文件。 */
    public async removeNumberFile(key: string): Promise<void> {
        try {
            await this.s3.send(new DeleteObjectCommand({ Bucket: this.config.bucket, Key: key }))
        } catch (error) {
            throw this.toException(error)
        }
    }

    /** 把 S3 SDK 错误转成中文 HTTP 异常。已是业务异常的原样抛出。 */
    private toException(error: unknown): Error {
        if (error instanceof BadRequestException || error instanceof PayloadTooLargeException || error instanceof BadGatewayException) {
            return error
        }
        const sdkError = error as S3ServiceException
        const status = sdkError.$metadata?.httpStatusCode
        if (status === 404 || sdkError.name === 'NotFound' || sdkError.name === 'NoSuchKey') {
            return new BadGatewayException('Garage 对象不存在')
        }
        return new BadGatewayException('Garage 对象存储暂不可用')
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

    /** 生成号码文件模板。第一列是号码，示例供填写后直接上传。 */
    public async buildSmsNumberFileTemplate(rows = ['号码', '8613800138000', '8613800138001', '8613800138002']): Promise<Buffer> {
        return Schema.writeExcelSheet(
            rows.slice(1).map(number => ({ number })),
            { columns: [{ header: rows[0], key: 'number', width: 20 }] }
        )
    }

    /** 只保留文件名本身，去掉路径和首尾空白。 */
    public normalizeSmsNumberFileName(value: string | undefined): string {
        const name = (value ?? '').replace(/\\/g, '/').split('/').pop()?.trim() ?? ''
        if (!name || name === '.' || name === '..') {
            throw new BadRequestException('号码文件名不能为空')
        }
        return name.slice(0, 255)
    }

    /** 读取工作簿第一列。打不开或没有工作表时返回 undefined。表头不计入号码。 */
    private async readSmsNumberWorkbook(buffer: Buffer): Promise<string[] | undefined> {
        try {
            const parsed = await Schema.parseExcelSheet(buffer)
            if (parsed.total === 0) {
                return []
            }
            return parsed.list.slice(1).map(row => row.COLUMN_1 ?? '')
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
