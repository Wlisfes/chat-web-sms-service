import { BadGatewayException, Injectable } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { type AuthPrincipal } from '@wlisfes/chat-web-base-schema/auth'
import { DataBaseService, InjectRepository, Repository } from '@wlisfes/chat-web-base-schema/database'
import { FeignClientStorageManager, resolveFeignServiceAuthorization } from '@wlisfes/chat-web-base-schema/feign'
import { fetchVagueKeyword, isNotEmpty, PageResult } from '@wlisfes/chat-web-base-schema/utils'
import { SmsFileUtilsService, type SmsUploadedNumberFile } from '@/modules/file/file.utils.service'
import * as SmsFileDto from '@/modules/file/dto/file.dto'
import * as Schema from '@wlisfes/chat-web-base-schema'

@Injectable()
export class SmsFileService {
    constructor(
        @InjectRepository(Schema.TbSmsNumberFile) private readonly repository: Repository<Schema.TbSmsNumberFile>,
        private readonly database: DataBaseService,
        private readonly smsFileUtilsService: SmsFileUtilsService,
        private readonly configService: ConfigService,
        private readonly storageClient: FeignClientStorageManager
    ) {}

    /** 号码文件静态枚举。 */
    public async httpBaseSmsFileEnums(): Promise<SmsFileDto.SmsFileEnumsResponseDto> {
        return {
            statusOptions: Schema.TbSmsNumberFileStatusDefinition.options
        }
    }

    /** 生成号码文件模板。按入参行数用 faker 写号码，不传时按 0 生成空模板。传入国家方向时只生成该方向号码。内容由服务端用 exceljs 写成 xlsx，不读本地文件。 */
    public async httpBaseSmsDownloadMineFileTemplate(query: SmsFileDto.DownloadMineSmsFileTemplateDto): Promise<Buffer> {
        return this.smsFileUtilsService.buildSmsNumberFileTemplate(query.count ?? 0, query.code)
    }

    /** 当前登录客户分页查询自己的号码文件。文件内容不返回，只返回对象键和校验统计。 */
    public async httpBaseSmsColumnMineFile(
        principal: AuthPrincipal,
        body: SmsFileDto.ListMineSmsFileDto
    ): Promise<PageResult<SmsFileDto.SmsFileResponseDto>> {
        const userKeyId = this.smsFileUtilsService.resolveCustomerKeyId(principal)
        return this.database.builder(this.repository, async qb => {
            qb.andWhere('t.userKeyId = :userKeyId', { userKeyId })
            const vague = fetchVagueKeyword(body.vague)
            if (isNotEmpty(vague)) {
                qb.andWhere('t.fileName LIKE :vague', { vague: `%${vague}%` })
            }
            if (isNotEmpty(body.status)) {
                qb.andWhere('t.status = :status', { status: body.status })
            }
            qb.orderBy('t.createTime', 'DESC')
            qb.skip((body.page - 1) * body.size)
            qb.take(body.size)
            return await qb.getManyAndCount().then(([list, total]) => {
                return { page: body.page, size: body.size, total, list }
            })
        })
    }

    /** 当前登录客户查询自己的号码文件下拉。客户主键从网关身份解析，不接收 userKeyId。 */
    public async httpBaseSmsSelectMineFile(
        principal: AuthPrincipal,
        body: SmsFileDto.SelectMineSmsFileDto
    ): Promise<SmsFileDto.SmsFileSelectResponseDto[]> {
        const userKeyId = this.smsFileUtilsService.resolveCustomerKeyId(principal)
        return this.database.builder(this.repository, async qb => {
            qb.select([
                't.keyId',
                't.fileId',
                't.fileName',
                't.fileSize',
                't.status',
                't.validCount',
                't.invalidCount',
                't.duplicateCount',
                't.totalCount'
            ])
            qb.andWhere('t.userKeyId = :userKeyId', { userKeyId })
            if (isNotEmpty(body.status)) {
                qb.andWhere('t.status = :status', { status: body.status })
            }
            return qb.orderBy('t.createTime', 'DESC').getMany()
        })
    }

    /** 当前登录客户上传号码文件。文件进 Garage，数据库只保存对象键和解析统计。 */
    public async httpBaseSmsUploadMineFile(principal: AuthPrincipal, file: SmsUploadedNumberFile): Promise<SmsFileDto.SmsFileResponseDto> {
        const userKeyId = this.smsFileUtilsService.resolveCustomerKeyId(principal)
        const fileName = this.smsFileUtilsService.normalizeSmsNumberFileName(file?.originalname)
        const parsed = await this.smsFileUtilsService.parseSmsNumberFile(file?.buffer ?? Buffer.alloc(0))
        const fileKey = this.smsFileUtilsService.buildObjectKey()
        const fileId = this.smsFileUtilsService.resolveSmsNumberFileId(fileKey)
        const { contentType } = this.smsFileUtilsService.resolveNumberFileUpload(file)
        // 大文件不走 Base64 中转：先向 Storage 申请预签名上传地址，再把文件内容直传 Garage。
        const authorization = resolveFeignServiceAuthorization(this.configService)
        const presigned = await this.storageClient.httpBaseStoragePresignUpload(authorization, {
            key: fileKey,
            contentType
        })
        const upload = await fetch(presigned.url, {
            method: presigned.method,
            headers: presigned.headers,
            // fetch 的 BodyInit 不含 Buffer，包装为 Uint8Array 以同时满足 DOM 与 undici 类型。
            body: new Uint8Array(file.buffer)
        })
        if (!upload.ok) {
            throw new BadGatewayException(`号码文件写入存储失败：HTTP ${upload.status}`)
        }
        try {
            const newFile = this.repository.create({
                userKeyId,
                fileId,
                fileName,
                fileKey,
                fileSize: file.size,
                status: parsed.status,
                validCount: parsed.validCount,
                invalidCount: parsed.invalidCount,
                duplicateCount: parsed.duplicateCount,
                totalCount: parsed.totalCount,
                errorMessage: parsed.errorMessage,
                createBy: principal.uid,
                modifyBy: principal.uid
            })
            return await this.repository.save(newFile)
        } catch (error) {
            await this.storageClient
                .httpBaseStorageObjectDelete(resolveFeignServiceAuthorization(this.configService), {
                    key: fileKey
                })
                .catch(() => undefined)
            throw error
        }
    }
}
