/** 号码文件对象键前缀。同桶内与其他服务对象隔离。 */
export const SMS_NUMBER_FILE_KEY_PREFIX = 'sms/sheet'

/** 写入 storage 文件记录时的来源服务标识，表明文件由本服务接口存入。 */
export const SMS_FILE_SOURCE = 'chat-web-sms-service'

/** 经本服务中转上传的大小上限。入口 Nginx 必须保持同一上限。 */
export const SMS_NUMBER_FILE_MAX_UPLOAD_BYTES = 100 * 1024 * 1024

/** 超过该行数记为格式错误，不能用于发送。 */
export const SMS_NUMBER_FILE_MAX_LINES = 500000

/** 号码文件模板下载名。${date} 在下载时替换为当前时间，精确到秒。 */
export const SMS_NUMBER_FILE_TEMPLATE_NAME = '号码文件模板-${date}.xlsx'

/** 号码文件内容预览最多返回的行数（含表头）。 */
export const SMS_NUMBER_FILE_PREVIEW_ROWS = 500

/** 上传后返回的临时下载地址有效期秒数，与 Storage 默认下载签名有效期一致。 */
export const SMS_NUMBER_FILE_DOWNLOAD_EXPIRES_IN = 900
