import { BadRequestException, Injectable } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { AffectedResponseDataDto } from '@wlisfes/chat-web-base-schema/decorator'
import { type AuthPrincipal } from '@wlisfes/chat-web-base-schema/auth'
import { DataBaseService, InjectRepository, Repository } from '@wlisfes/chat-web-base-schema/database'
import { FeignClientStorageManager, resolveFeignServiceAuthorization } from '@wlisfes/chat-web-base-schema/feign'
import { fetchVagueKeyword, isNotEmpty, moment, PageResult } from '@wlisfes/chat-web-base-schema/utils'
import { SmsFileUtilsService, type SmsUploadedNumberFile } from '@/modules/file/file.utils.service'
import * as FileConstants from '@/modules/file/file.constants'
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

    /** 当前登录客户查询自己的号码文件详情，并附带一次新的临时下载地址。地址不落库，过期需重新获取。 */
    public async httpBaseSmsResolveMineFile(
        principal: AuthPrincipal,
        body: SmsFileDto.ResolverMineSmsFileDto
    ): Promise<SmsFileDto.SmsFileResolverResponseDto> {
        const userKeyId = this.smsFileUtilsService.resolveCustomerKeyId(principal)
        const fileNode = await this.smsFileUtilsService.findRequired(body.keyId)
        this.smsFileUtilsService.assertCustomerFile(fileNode, userKeyId)
        const authorization = resolveFeignServiceAuthorization(this.configService)
        return await this.storageClient.httpBaseStoragePresignDownload(authorization, { key: fileNode.fileKey }).then(data => {
            return {
                fileId: fileNode.fileId,
                fileName: fileNode.fileName,
                fileSize: fileNode.fileSize,
                fileKey: fileNode.fileKey,
                fileUrl: data.url,
                expires: moment(data.expiresAt).format('YYYY-MM-DD HH:mm:ss')
            }
        })
    }

    /** 当前登录客户读取自己的号码文件内容，返回第一列前若干行用于预览。文件字节由存储层直取，不经 Base64 中转。 */
    public async httpBaseSmsContentMineFile(
        principal: AuthPrincipal,
        body: SmsFileDto.ContentMineSmsFileDto
    ): Promise<SmsFileDto.SmsFileContentResponseDto> {
        const userKeyId = this.smsFileUtilsService.resolveCustomerKeyId(principal)
        const file = await this.smsFileUtilsService.findRequired(body.keyId)
        this.smsFileUtilsService.assertCustomerFile(file, userKeyId)
        const content = await this.storageClient.httpBaseStorageObjectDownload(resolveFeignServiceAuthorization(this.configService), {
            key: file.fileKey
        })
        const rows = await this.smsFileUtilsService.readSmsNumberWorkbookAll(Buffer.from(content.contentBase64, 'base64'))
        if (rows === undefined) {
            throw new BadRequestException('文件不可读')
        }
        const limit = FileConstants.SMS_NUMBER_FILE_PREVIEW_ROWS
        return {
            keyId: file.keyId,
            rows: rows.slice(0, limit).map(row => row.COLUMN_1 ?? ''),
            total: rows.length,
            truncated: rows.length > limit
        }
    }

    /** 当前登录客户删除自己的号码文件。先删对象存储，再删数据库记录；对象删除失败不留下孤儿记录。 */
    public async httpBaseSmsDeleteMineFile(
        principal: AuthPrincipal,
        body: SmsFileDto.DeleteMineSmsFileDto
    ): Promise<AffectedResponseDataDto> {
        const userKeyId = this.smsFileUtilsService.resolveCustomerKeyId(principal)
        return this.repository.manager.transaction(async manager => {
            const file = await this.smsFileUtilsService.findRequired(body.keyId, manager)
            this.smsFileUtilsService.assertCustomerFile(file, userKeyId)
            await this.storageClient.httpBaseStorageObjectDelete(resolveFeignServiceAuthorization(this.configService), {
                key: file.fileKey
            })
            const result = await manager.delete(Schema.TbSmsNumberFile, { keyId: file.keyId })
            return { affected: result.affected ?? 0 }
        })
    }

    /** 当前登录客户上传号码文件。文件进 Garage，数据库只保存对象键和解析统计；fileUrl 为临时下载地址，只返回前端不落库。 */
    public async httpBaseSmsUploadMineFile(
        principal: AuthPrincipal,
        file: SmsUploadedNumberFile
    ): Promise<SmsFileDto.SmsUploadFileResponseDto> {
        const userKeyId = this.smsFileUtilsService.resolveCustomerKeyId(principal)
        const fileName = this.smsFileUtilsService.normalizeSmsNumberFileName(file?.originalname)
        const parsed = await this.smsFileUtilsService.parseSmsNumberFile(file?.buffer ?? Buffer.alloc(0))
        // 统一走 base-schema 封装的预签名直传：存储层生成对象键、直传 Garage 并签临时下载地址。
        const uploaded = await this.storageClient.uploadStorageBuffer(resolveFeignServiceAuthorization(this.configService), {
            directory: FileConstants.SMS_NUMBER_FILE_KEY_PREFIX,
            buffer: file.buffer,
            contentType: file.mimetype
        })
        try {
            const newFile = this.repository.create({
                userKeyId,
                fileId: uploaded.id,
                fileName,
                fileKey: uploaded.key,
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
            const saved = await this.repository.save(newFile)
            return {
                ...saved,
                fileUrl: uploaded.fileUrl,
                fileUrlExpiresAt: uploaded.fileUrlExpiresAt
            }
        } catch (error) {
            await this.storageClient
                .httpBaseStorageObjectDelete(resolveFeignServiceAuthorization(this.configService), {
                    key: uploaded.key
                })
                .catch(() => undefined)
            throw error
        }
    }
}
