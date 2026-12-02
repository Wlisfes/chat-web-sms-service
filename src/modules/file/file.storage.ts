import { createHash, createHmac, randomUUID } from 'node:crypto'
import { Injectable, ServiceUnavailableException } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { SMS_GARAGE_CONFIG_KEY, SMS_NUMBER_FILE_KEY_MAX, SMS_NUMBER_FILE_KEY_PREFIX } from '@/modules/file/file.constants'

interface GarageConfig {
    endpoint: string
    region: string
    bucket: string
    accessKeyId: string
    secretAccessKey: string
}

/** 号码文件对象存储。连接本服务 Nacos garage 节点，与 Skyline 使用同一套 Garage。 */
@Injectable()
export class SmsFileStorage {
    constructor(private readonly configService: ConfigService) {}

    public createFileKey(userKeyId: number): string {
        const key = SMS_NUMBER_FILE_KEY_PREFIX + '/' + userKeyId + '/' + randomUUID()
        if (key.length > SMS_NUMBER_FILE_KEY_MAX) {
            throw new ServiceUnavailableException('号码文件对象键超长，未保存')
        }
        return key
    }

    public async put(key: string, body: Buffer, contentType = 'application/octet-stream'): Promise<void> {
        const response = await this.signedFetch('PUT', key, body, contentType)
        if (!response.ok) {
            throw new ServiceUnavailableException('号码文件未能写入对象存储，未保存')
        }
    }

    public async get(key: string): Promise<Buffer> {
        const response = await this.signedFetch('GET', key)
        if (response.status === 404) {
            throw new ServiceUnavailableException('号码文件不存在或已无法读取')
        }
        if (!response.ok) {
            throw new ServiceUnavailableException('号码文件暂时无法读取')
        }
        return Buffer.from(await response.arrayBuffer())
    }

    private config(): GarageConfig {
        const source = this.configService.get<Record<string, unknown>>(SMS_GARAGE_CONFIG_KEY) ?? {}
        const config = {
            endpoint: readString(source.endpoint, process.env.GARAGE_ENDPOINT, 'http://chat-web-garage:3900'),
            region: readString(source.region, process.env.GARAGE_REGION, 'garage'),
            bucket: readString(source.bucket, process.env.GARAGE_BUCKET, 'chat-web'),
            accessKeyId: readString(source.accessKeyId, process.env.GARAGE_ACCESS_KEY_ID, ''),
            secretAccessKey: readString(source.secretAccessKey, process.env.GARAGE_SECRET_ACCESS_KEY, '')
        }
        if (!config.accessKeyId || !config.secretAccessKey) {
            throw new ServiceUnavailableException('对象存储未配置，号码文件未保存')
        }
        return config
    }

    private async signedFetch(method: string, key: string, body?: Buffer, contentType?: string): Promise<Response> {
        const config = this.config()
        const endpoint = new URL(config.endpoint)
        const amzDate = new Date().toISOString().replace(/[:-]|\.\d{3}/g, '')
        const dateStamp = amzDate.slice(0, 8)
        const payload = body ?? Buffer.alloc(0)
        const payloadHash = sha256(payload)
        const canonicalUri = '/' + encodePath(config.bucket) + '/' + encodePath(key)
        const headers: Record<string, string> = {
            host: endpoint.host,
            'x-amz-content-sha256': payloadHash,
            'x-amz-date': amzDate
        }
        if (contentType && method !== 'GET') {
            headers['content-type'] = contentType
        }
        const signedHeaderNames = Object.keys(headers).sort()
        const canonicalHeaders = signedHeaderNames.map(name => name + ':' + headers[name].trim() + '\n').join('')
        const signedHeaders = signedHeaderNames.join(';')
        const canonicalRequest = [method, canonicalUri, '', canonicalHeaders, signedHeaders, payloadHash].join('\n')
        const scope = dateStamp + '/' + config.region + '/s3/aws4_request'
        const stringToSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256(canonicalRequest)].join('\n')
        const signingKey = hmac(hmac(hmac(hmac('AWS4' + config.secretAccessKey, dateStamp), config.region), 's3'), 'aws4_request')
        const signature = createHmac('sha256', signingKey).update(stringToSign).digest('hex')
        const authorization =
            'AWS4-HMAC-SHA256 Credential=' +
            config.accessKeyId +
            '/' +
            scope +
            ', SignedHeaders=' +
            signedHeaders +
            ', Signature=' +
            signature
        const requestHeaders: Record<string, string> = {
            authorization,
            'x-amz-content-sha256': payloadHash,
            'x-amz-date': amzDate
        }
        if (headers['content-type']) {
            requestHeaders['content-type'] = headers['content-type']
        }
        return fetch(endpoint.origin + canonicalUri, {
            method,
            headers: requestHeaders,
            body: method === 'GET' ? undefined : payload
        })
    }
}

function readString(configValue: unknown, envValue: string | undefined, fallback: string): string {
    if (typeof configValue === 'string' && configValue.trim()) {
        return configValue.trim()
    }
    if (typeof envValue === 'string' && envValue.trim()) {
        return envValue.trim()
    }
    return fallback
}

function encodePath(value: string): string {
    return value
        .split('/')
        .map(part => encodeURIComponent(part))
        .join('/')
}

function sha256(value: Buffer | string): string {
    return createHash('sha256').update(value).digest('hex')
}

function hmac(key: Buffer | string, value: string): Buffer {
    return createHmac('sha256', key).update(value, 'utf8').digest()
}
