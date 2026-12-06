/** 号码文件对象键前缀。同桶内与其他服务对象隔离。 */
export const SMS_NUMBER_FILE_KEY_PREFIX = 'sms/sheet'

/** 号码文件业务编号固定 16 位，由大小写字母和数字组成，不是对象键。 */
export const SMS_NUMBER_FILE_ID_LENGTH = 16

/** 经本服务中转上传的大小上限，与 Skyline 经服务上传上限一致。 */
export const SMS_NUMBER_FILE_MAX_UPLOAD_BYTES = 20 * 1024 * 1024

/** 超过该行数记为格式错误，不能用于发送。 */
export const SMS_NUMBER_FILE_MAX_LINES = 500000

/** 号码文件模板下载名。${date} 在下载时替换为当前时间，精确到秒。 */
export const SMS_NUMBER_FILE_TEMPLATE_NAME = '号码文件模板-${date}.xlsx'

/** 内部 S3 操作客户端注入标记。同机请求走 Docker 网络端点。 */
export const S3 = Symbol('SMS_S3')

/** 已解析的 Garage 连接配置注入标记。 */
export const S3_CONFIG = Symbol('SMS_S3_CONFIG')
