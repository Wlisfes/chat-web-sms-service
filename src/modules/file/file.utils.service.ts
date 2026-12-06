import { DeleteObjectCommand, PutObjectCommand, S3Client, S3ServiceException } from '@aws-sdk/client-s3'
import { BadGatewayException, BadRequestException, ForbiddenException, Inject, Injectable, PayloadTooLargeException } from '@nestjs/common'
import { type AuthPrincipal } from '@wlisfes/chat-web-base-schema/auth'
import { SMS_NUMBER_FILE_KEY_PREFIX, SMS_NUMBER_FILE_MAX_UPLOAD_BYTES, S3, S3_CONFIG } from '@/modules/file/file.constants'
import { type SmsFileGarageConfig } from '@/modules/file/file.options'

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

@Injectable()
export class SmsFileUtilsService {
    constructor(
        @Inject(S3) private readonly s3: S3Client,
        @Inject(S3_CONFIG) private readonly config: SmsFileGarageConfig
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
        return `${SMS_NUMBER_FILE_KEY_PREFIX}/${userKeyId}/${day}/${crypto.randomUUID()}`
    }

    /** 把号码文件写入 Garage。超过上限时拒绝，不改走预签名。 */
    public async putNumberFile(file: SmsUploadedNumberFile, key: string): Promise<SmsNumberFileObject> {
        if (!file?.buffer?.length) {
            throw new BadRequestException('上传文件不能为空')
        }
        if (file.size > SMS_NUMBER_FILE_MAX_UPLOAD_BYTES) {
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
}

/** 日期分段补零，保证对象键按天可排序。 */
function pad(value: number): string {
    return String(value).padStart(2, '0')
}
