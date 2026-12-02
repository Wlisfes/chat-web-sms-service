import { ArgumentsHost, Catch, ExceptionFilter, HttpStatus } from '@nestjs/common'
import { createApiResponse } from '@wlisfes/chat-web-base-schema/utils'

/** Multer 超限时改成明确中文，并且不入库。 */
@Catch()
export class SmsFileUploadExceptionFilter implements ExceptionFilter {
    catch(exception: unknown, host: ArgumentsHost): void {
        if (!isFileTooLarge(exception)) {
            throw exception
        }
        const response = host.switchToHttp().getResponse<{ status: (code: number) => { json: (body: unknown) => void } }>()
        response.status(HttpStatus.OK).json(createApiResponse(null, { code: HttpStatus.BAD_REQUEST, message: '文件超过 20MB，未保存' }))
    }
}

function isFileTooLarge(error: unknown): boolean {
    return typeof error === 'object' && error !== null && (error as { code?: string }).code === 'LIMIT_FILE_SIZE'
}
