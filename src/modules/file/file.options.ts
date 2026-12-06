import { S3Client } from '@aws-sdk/client-s3'
import { BadRequestException, Provider, ServiceUnavailableException } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { NacosService } from '@wlisfes/chat-web-base-schema/nacos'
import * as SmsFileConst from '@/modules/file/file.constants'

/** Garage 连接配置。优先读 Nacos garage 节点，缺省项回退环境变量和默认值。 */
export interface SmsFileGarageConfig {
    endpoint: string
    region: string
    bucket: string
    accessKeyId: string
    secretAccessKey: string
    forcePathStyle: boolean
}

/** 同机服务访问 Garage S3 的 Docker 网络地址，不是管理端口 3903。 */
const SMS_FILE_DEFAULT_ENDPOINT = 'http://chat-web-garage:3900'

/** 必须与 garage.toml 的 s3_region 一致。 */
const SMS_FILE_DEFAULT_REGION = 'garage'

/** 与 Skyline 共用同一存储桶，对象键用 sms/number-file 前缀隔离。Garage 中原 chat-web 已改名为 chat。 */
const SMS_FILE_DEFAULT_BUCKET = 'chat'

/** 把 Nacos 对象、环境变量和默认值收敛成 Garage 连接配置。 */
export function resolveSmsFileGarageConfig(
    source: Record<string, unknown> | undefined,
    env: NodeJS.ProcessEnv = process.env
): SmsFileGarageConfig {
    const config = source ?? {}
    return {
        endpoint: readString(config.endpoint, env.GARAGE_ENDPOINT, SMS_FILE_DEFAULT_ENDPOINT),
        region: readString(config.region, env.GARAGE_REGION, SMS_FILE_DEFAULT_REGION),
        bucket: readString(config.bucket, env.GARAGE_BUCKET, SMS_FILE_DEFAULT_BUCKET),
        accessKeyId: readString(config.accessKeyId, env.GARAGE_ACCESS_KEY_ID, ''),
        secretAccessKey: readString(config.secretAccessKey, env.GARAGE_SECRET_ACCESS_KEY, ''),
        forcePathStyle: readBoolean(config.forcePathStyle, env.GARAGE_FORCE_PATH_STYLE, true)
    }
}

/** 创建 path-style S3 客户端。关闭默认校验和，避免 Garage 拒绝额外的 checksum 头。 */
export function createSmsFileGarageClient(config: SmsFileGarageConfig): S3Client {
    if (!config.forcePathStyle) {
        throw new BadRequestException('Garage 客户端必须使用 path-style')
    }
    if (!config.accessKeyId || !config.secretAccessKey) {
        throw new ServiceUnavailableException('Garage 访问密钥未配置，请在 Nacos garage 节点或 GARAGE_ACCESS_KEY_ID 中配置')
    }
    return new S3Client({
        region: config.region,
        endpoint: config.endpoint,
        forcePathStyle: true,
        credentials: {
            accessKeyId: config.accessKeyId,
            secretAccessKey: config.secretAccessKey
        },
        requestChecksumCalculation: 'WHEN_REQUIRED',
        responseChecksumValidation: 'WHEN_REQUIRED'
    })
}

/** 先加载 Nacos，再解析 garage 连接配置。密钥缺失时由创建客户端的工厂拒绝启动。 */
async function loadSmsFileGarageConfig(configService: ConfigService, nacosService: NacosService): Promise<SmsFileGarageConfig> {
    await nacosService.loadConfig()
    return resolveSmsFileGarageConfig(configService.get<Record<string, unknown>>('garage'))
}

/** 解析后的连接配置。客户端工厂从这里取端点和密钥。 */
export const smsFileGarageConfigProvider: Provider = {
    provide: SmsFileConst.S3_CONFIG,
    inject: [ConfigService, NacosService],
    useFactory: (configService: ConfigService, nacosService: NacosService) => loadSmsFileGarageConfig(configService, nacosService)
}

/** 内部 S3 客户端。注入后直接使用 send。 */
export const smsFileGarageClientProvider: Provider = {
    provide: SmsFileConst.S3,
    inject: [SmsFileConst.S3_CONFIG],
    useFactory: (config: SmsFileGarageConfig) => createSmsFileGarageClient(config)
}

/** Nacos 字符串优先，其次环境变量，最后默认值。空白字符串视为未配置。 */
function readString(configValue: unknown, envValue: string | undefined, fallback: string): string {
    if (typeof configValue === 'string' && configValue.trim()) {
        return configValue.trim()
    }
    if (typeof envValue === 'string' && envValue.trim()) {
        return envValue.trim()
    }
    return fallback
}

/** 布尔配置。false、0、no、off 视为关闭，未配置时使用默认值。 */
function readBoolean(configValue: unknown, envValue: string | undefined, fallback: boolean): boolean {
    if (typeof configValue === 'boolean') {
        return configValue
    }
    const raw = typeof configValue === 'string' && configValue.trim() ? configValue : envValue
    if (typeof raw !== 'string' || !raw.trim()) {
        return fallback
    }
    return !['0', 'false', 'no', 'off'].includes(raw.trim().toLowerCase())
}
