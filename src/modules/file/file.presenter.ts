import * as Schema from '@wlisfes/chat-web-base-schema'
import * as SmsFileDto from '@/modules/file/dto/file.dto'

export function presentNumberFile(file: Schema.TbSmsNumberFile): SmsFileDto.SmsNumberFileResponseDto {
    const option = Schema.TbSmsNumberFileStatusDefinition.options.find(item => item.value === file.status)
    return {
        keyId: file.keyId,
        fileName: file.fileName,
        fileSize: file.fileSize,
        status: file.status,
        statusLabel: option?.label ?? file.status,
        validCount: file.validCount,
        invalidCount: file.invalidCount,
        duplicateCount: file.duplicateCount,
        totalCount: file.totalCount,
        errorMessage: file.errorMessage ?? null,
        createTime: file.createTime
    }
}
