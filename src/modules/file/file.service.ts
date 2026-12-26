import { Injectable, NotFoundException } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { AffectedResponseDataDto } from '@wlisfes/chat-web-base-schema/decorator'
import { type AuthPrincipal } from '@wlisfes/chat-web-base-schema/auth'
import { DataBaseService, InjectRepository, Repository } from '@wlisfes/chat-web-base-schema/database'
import { FeignClientStorageManager, resolveFeignServiceAuthorization } from '@wlisfes/chat-web-base-schema/feign'
import { fetchVagueKeyword, isNotEmpty, PageResult } from '@wlisfes/chat-web-base-schema/utils'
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

    /**
     * 当前登录客户查询自己的号码文件详情与临时下载地址。
     * 先按 fileId 查本服务的号码文件校验归属，再原样返回 storage 按 fileId 返回的文件信息与一次性下载地址。
     */
    public async httpBaseSmsResolveMineFile(
        principal: AuthPrincipal,
        body: SmsFileDto.ResolverMineSmsFileDto
    ): Promise<SmsFileDto.SmsFileResolverResponseDto> {
        const userKeyId = this.smsFileUtilsService.resolveCustomerKeyId(principal)
        const fileNode = await this.smsFileUtilsService.findRequiredByFileId(body.fileId)
        this.smsFileUtilsService.assertCustomerFile(fileNode, userKeyId)
        const storageFile = await this.storageClient.httpBaseStorageObjectResolver(resolveFeignServiceAuthorization(this.configService), {
            fileId: body.fileId
        })
        if (!storageFile?.fileUrl) {
            throw new NotFoundException('号码文件不存在')
        }
        return storageFile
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

    /** 当前登录客户上传号码文件。解析、上传对象存储与落库在同一事务内完成，任一步失败整体回滚，不留下孤儿文件或半条记录；fileUrl 为临时下载地址，只返回前端不落库。 */
    public async httpBaseSmsUploadMineFile(
        principal: AuthPrincipal,
        file: SmsUploadedNumberFile
    ): Promise<SmsFileDto.SmsUploadFileResponseDto> {
        const userKeyId = this.smsFileUtilsService.resolveCustomerKeyId(principal)
        return this.repository.manager.transaction(async manager => {
            const parsed = await this.smsFileUtilsService.parseSmsNumberFile(file?.buffer ?? Buffer.alloc(0))
            // 统一走共享包声明的二进制上传接口：storage 负责生成对象键与文件信息、上传 Garage、落文件表并签发临下载地址。
            // multipart 的 originalname 被 multer 按 latin1 解码，中文会变成乱码，上传前先还原成 UTF-8 再传给 storage。
            const fileName = this.smsFileUtilsService.normalizeSmsNumberFileName(file?.originalname)
            const uploaded = await this.storageClient.httpBaseStorageUploadObject(resolveFeignServiceAuthorization(this.configService), {
                folder: FileConstants.SMS_NUMBER_FILE_KEY_PREFIX,
                fileName,
                buffer: file.buffer,
                contentType: file.mimetype,
                source: FileConstants.SMS_FILE_SOURCE,
                createBy: principal.uid
            })
            const newFile = manager.create(Schema.TbSmsNumberFile, {
                userKeyId,
                fileId: uploaded.fileId,
                fileName: uploaded.fileName ?? '',
                fileKey: uploaded.fileKey,
                fileSize: uploaded.fileSize ?? file.size,
                status: parsed.status,
                validCount: parsed.validCount,
                invalidCount: parsed.invalidCount,
                duplicateCount: parsed.duplicateCount,
                totalCount: parsed.totalCount,
                errorMessage: parsed.errorMessage,
                createBy: principal.uid,
                modifyBy: principal.uid
            })
            return await manager.save(newFile).then(() => uploaded)
        })
    }
}
