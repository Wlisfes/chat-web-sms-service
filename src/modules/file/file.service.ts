import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common'
import { InjectRepository, DataBaseService, In, Repository } from '@wlisfes/chat-web-base-schema/database'
import { PageResult } from '@wlisfes/chat-web-base-schema/utils'
import { type AuthPrincipal } from '@wlisfes/chat-web-base-schema/auth'
import { AffectedResponseDataDto } from '@wlisfes/chat-web-base-schema/decorator'
import { resolveCustomerKeyId } from '@/modules/customer/customer-principal'
import {
    SMS_NUMBER_FILE_INVALID_SAMPLE_LIMIT,
    SMS_NUMBER_FILE_MAX_BYTES,
    SMS_NUMBER_FILE_RAW_MAX,
    SMS_NUMBER_FILE_TEMPLATE_CSV,
    SMS_NUMBER_FILE_TEMPLATE_NAME,
    SMS_NUMBER_FILE_VALID_SUFFIX
} from '@/modules/file/file.constants'
import { formatNormalizedNumbers, parseNormalizedNumbers, parseNumberFile } from '@/modules/file/file.parse'
import { presentNumberFile } from '@/modules/file/file.presenter'
import { SmsFileStorage } from '@/modules/file/file.storage'
import { type ParsedSmsNumber } from '@/modules/file/file.phone'
import * as SmsFileDto from '@/modules/file/dto/file.dto'
import * as Schema from '@wlisfes/chat-web-base-schema'

export interface UploadedNumberFile {
    buffer: Buffer
    size: number
    originalname: string
}

/** 当前客户的号码文件。身份从 token 取，不接受调用方传 userKeyId。 */
@Injectable()
export class SmsFileService {
    private readonly logger = new Logger(SmsFileService.name)

    constructor(
        @InjectRepository(Schema.TbSmsNumberFile) private readonly repository: Repository<Schema.TbSmsNumberFile>,
        @InjectRepository(Schema.TbSmsNumberFileInvalid) private readonly invalidRepository: Repository<Schema.TbSmsNumberFileInvalid>,
        private readonly database: DataBaseService,
        private readonly storage: SmsFileStorage
    ) {}

    /** 标准模板。列是 country_code,phone，示例行 86,13800138000。 */
    public async httpBaseSmsMineFileTemplate(): Promise<SmsFileDto.SmsNumberFileTemplateResponseDto> {
        return { fileName: SMS_NUMBER_FILE_TEMPLATE_NAME, contentType: 'text/csv', content: SMS_NUMBER_FILE_TEMPLATE_CSV }
    }

    /** 上传号码文件。超过大小或扩展名不对时不入库。通过后先记为解析中。 */
    public async httpBaseSmsUploadMineFile(
        principal: AuthPrincipal,
        file: UploadedNumberFile | undefined
    ): Promise<SmsFileDto.SmsNumberFileResponseDto> {
        const userKeyId = resolveCustomerKeyId(principal)
        const checked = this.assertUpload(file)
        const fileKey = this.storage.createFileKey(userKeyId)
        await this.storage.put(fileKey, checked.buffer)
        const saved = await this.repository.save(
            this.repository.create({
                userKeyId,
                fileName: checked.fileName,
                fileKey,
                fileSize: checked.buffer.length,
                status: Schema.TbSmsNumberFileStatus.PARSING,
                validCount: 0,
                invalidCount: 0,
                duplicateCount: 0,
                totalCount: 0,
                errorMessage: null,
                createBy: principal.uid,
                modifyBy: principal.uid
            })
        )
        void this.finishParse(saved.keyId, checked.fileName, fileKey, checked.buffer, principal.uid).catch(error =>
            this.markParseFailed(saved.keyId, error, principal.uid)
        )
        return presentNumberFile(saved)
    }

    /** 当前客户的号码文件分页。 */
    public async httpBaseSmsColumnMineFile(
        principal: AuthPrincipal,
        body: SmsFileDto.ListMineSmsNumberFileDto
    ): Promise<PageResult<SmsFileDto.SmsNumberFileResponseDto>> {
        const userKeyId = resolveCustomerKeyId(principal)
        return this.database.builder(this.repository, async qb => {
            qb.where('t.userKeyId = :userKeyId', { userKeyId })
            qb.orderBy('t.createTime', 'DESC').addOrderBy('t.keyId', 'DESC')
            qb.skip((body.page - 1) * body.size).take(body.size)
            const [list, total] = await qb.getManyAndCount()
            return { page: body.page, size: body.size, total, list: list.map(presentNumberFile) }
        })
    }

    /** 当前客户的号码文件详情，含无效样例。 */
    public async httpBaseSmsMineFileResolver(
        principal: AuthPrincipal,
        body: SmsFileDto.ResolverMineSmsNumberFileDto
    ): Promise<SmsFileDto.SmsNumberFileDetailResponseDto> {
        const userKeyId = resolveCustomerKeyId(principal)
        const file = await this.findOwned(userKeyId, body.keyId)
        const samples = await this.invalidRepository.find({
            where: { fileKeyId: file.keyId },
            order: { rowNumber: 'ASC' },
            take: SMS_NUMBER_FILE_INVALID_SAMPLE_LIMIT
        })
        return {
            ...presentNumberFile(file),
            invalidSamples: samples.map(item => ({ rowNumber: item.rowNumber, rawContent: item.rawContent, reason: item.reason }))
        }
    }

    /** 文件数、可用号码、待处理。可用号码只算已校验文件。 */
    public async httpBaseSmsSummaryMineFile(principal: AuthPrincipal): Promise<SmsFileDto.SmsNumberFileSummaryResponseDto> {
        const userKeyId = resolveCustomerKeyId(principal)
        const rows = await this.repository
            .createQueryBuilder('t')
            .select('t.status', 'status')
            .addSelect('COUNT(1)', 'fileCount')
            .addSelect('COALESCE(SUM(t.validCount), 0)', 'validCount')
            .where('t.userKeyId = :userKeyId', { userKeyId })
            .groupBy('t.status')
            .getRawMany<{ status: string; fileCount: string; validCount: string }>()
        let fileCount = 0
        let availableCount = 0
        let pendingCount = 0
        for (const row of rows) {
            const count = Number(row.fileCount) || 0
            fileCount += count
            if (row.status === Schema.TbSmsNumberFileStatus.VALIDATED) {
                availableCount += Number(row.validCount) || 0
            }
            if (row.status === Schema.TbSmsNumberFileStatus.PARSING || row.status === Schema.TbSmsNumberFileStatus.FORMAT_ERROR) {
                pendingCount += count
            }
        }
        return { fileCount, availableCount, pendingCount }
    }

    /** 发送页可选文件。只返回已校验文件。 */
    public async httpBaseSmsSelectMineFile(principal: AuthPrincipal): Promise<SmsFileDto.SmsNumberFileSelectPageDto> {
        const userKeyId = resolveCustomerKeyId(principal)
        const list = await this.repository.find({ where: { userKeyId }, order: { createTime: 'DESC' } })
        const ready = list.filter(item => item.status === Schema.TbSmsNumberFileStatus.VALIDATED && item.validCount > 0)
        return {
            list: ready.map(item => ({ keyId: item.keyId, fileName: item.fileName, validCount: item.validCount, status: item.status })),
            total: ready.length,
            unavailableCount: list.length - ready.length
        }
    }

    /** 删除当前客户的号码文件。已创建的任务仍使用对象存储中的文件。 */
    public async httpBaseSmsDeleteMineFile(
        principal: AuthPrincipal,
        body: SmsFileDto.DeleteMineSmsNumberFileDto
    ): Promise<AffectedResponseDataDto> {
        const userKeyId = resolveCustomerKeyId(principal)
        const keyIds = [...new Set(body.keyIds?.length ? body.keyIds : body.keyId ? [body.keyId] : [])]
        if (keyIds.length < 1) {
            throw new BadRequestException('请选择号码文件')
        }
        return this.repository.manager.transaction(async manager => {
            const files = await manager.getRepository(Schema.TbSmsNumberFile).find({ where: { userKeyId, keyId: In(keyIds) } })
            if (files.length !== keyIds.length) {
                throw new NotFoundException('号码文件不存在')
            }
            const ids = files.map(item => item.keyId)
            await manager.getRepository(Schema.TbSmsNumberFileInvalid).delete({ fileKeyId: In(ids) })
            const result = await manager.getRepository(Schema.TbSmsNumberFile).delete({ keyId: In(ids), userKeyId })
            return { affected: result.affected ?? 0 }
        })
    }

    /** 读取已校验号码。供发送和到点展开使用，不把号码写入任务行。 */
    public async readSendableNumbers(fileKey: string): Promise<ParsedSmsNumber[]> {
        const text = (await this.storage.get(fileKey + SMS_NUMBER_FILE_VALID_SUFFIX)).toString('utf8')
        return parseNormalizedNumbers(text)
    }

    private assertUpload(file: UploadedNumberFile | undefined): { buffer: Buffer; fileName: string } {
        if (!file?.buffer?.length) {
            throw new BadRequestException('请上传 CSV、TXT 或 XLSX 文件，未保存')
        }
        if (file.size > SMS_NUMBER_FILE_MAX_BYTES || file.buffer.length > SMS_NUMBER_FILE_MAX_BYTES) {
            throw new BadRequestException('文件超过 20MB，未保存')
        }
        const fileName = decodeFileName(file.originalname || '')
        const extension = fileName.split('.').pop()?.toLowerCase()
        if (!fileName || !extension || !['csv', 'txt', 'xlsx'].includes(extension)) {
            throw new BadRequestException('仅支持 CSV、TXT、XLSX 文件，未保存')
        }
        return { buffer: file.buffer, fileName: fileName.slice(0, 255) }
    }

    /** 对象存储、解析或计数更新失败时改为格式错误。停在解析中的文件不能发送，也无法看出原因。 */
    private async markParseFailed(keyId: number, error: unknown, uid: string): Promise<void> {
        const message = error instanceof Error ? error.message : String(error)
        this.logger.error('号码文件解析失败：keyId=' + keyId + '，原因=' + message)
        try {
            await this.repository.update(
                { keyId },
                {
                    status: Schema.TbSmsNumberFileStatus.FORMAT_ERROR,
                    errorMessage: (message || '号码文件解析失败').slice(0, 512),
                    validCount: 0,
                    invalidCount: 0,
                    duplicateCount: 0,
                    totalCount: 0,
                    modifyBy: uid
                }
            )
        } catch (updateError) {
            const updateMessage = updateError instanceof Error ? updateError.message : String(updateError)
            this.logger.error('号码文件解析失败后更新状态失败：keyId=' + keyId + '，原因=' + updateMessage)
        }
    }

    private async finishParse(keyId: number, fileName: string, fileKey: string, buffer: Buffer, uid: string): Promise<void> {
        const parsed = parseNumberFile(buffer, fileName)
        if (parsed.errorMessage) {
            await this.repository.update(
                { keyId },
                {
                    status: Schema.TbSmsNumberFileStatus.FORMAT_ERROR,
                    errorMessage: parsed.errorMessage.slice(0, 512),
                    validCount: 0,
                    invalidCount: 0,
                    duplicateCount: 0,
                    totalCount: 0,
                    modifyBy: uid
                }
            )
            return
        }
        if (parsed.valid.length > 0) {
            await this.storage.put(
                fileKey + SMS_NUMBER_FILE_VALID_SUFFIX,
                Buffer.from(formatNormalizedNumbers(parsed.valid), 'utf8'),
                'text/plain'
            )
        }
        await this.invalidRepository.delete({ fileKeyId: keyId })
        const samples = parsed.invalid.slice(0, SMS_NUMBER_FILE_INVALID_SAMPLE_LIMIT).map(item =>
            this.invalidRepository.create({
                fileKeyId: keyId,
                rowNumber: item.rowNumber,
                rawContent: item.rawContent.slice(0, SMS_NUMBER_FILE_RAW_MAX),
                reason: item.reason.slice(0, 512)
            })
        )
        if (samples.length > 0) {
            await this.invalidRepository.save(samples)
        }
        await this.repository.update(
            { keyId },
            {
                status: Schema.TbSmsNumberFileStatus.VALIDATED,
                validCount: parsed.valid.length,
                invalidCount: parsed.invalid.length,
                duplicateCount: parsed.duplicateCount,
                totalCount: parsed.totalCount,
                errorMessage: null,
                modifyBy: uid
            }
        )
    }

    private async findOwned(userKeyId: number, keyId: number): Promise<Schema.TbSmsNumberFile> {
        const file = await this.repository.findOne({ where: { keyId, userKeyId } })
        if (!file) {
            throw new NotFoundException('号码文件不存在')
        }
        return file
    }
}

function decodeFileName(name: string): string {
    const decoded = Buffer.from(name, 'latin1').toString('utf8')
    return decoded.includes('\uFFFD') ? name : decoded
}
