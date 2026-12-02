/** 号码文件大小上限：20MB。超过则不入库。 */
export const SMS_NUMBER_FILE_MAX_BYTES = 20 * 1024 * 1024

/** 单个号码文件最多 50 万行数据，不含表头。 */
export const SMS_NUMBER_FILE_MAX_ROWS = 500000

/** 详情只返回无效样例，不落全量无效行。 */
export const SMS_NUMBER_FILE_INVALID_SAMPLE_LIMIT = 50

/** 无效行原文入库前截断，与表字段长度一致。 */
export const SMS_NUMBER_FILE_RAW_MAX = 1024

/** 对象键最长 128，与 tb_sms_number_file.file_key 一致。 */
export const SMS_NUMBER_FILE_KEY_MAX = 128

/** 下载给客户的标准模板文件名。 */
export const SMS_NUMBER_FILE_TEMPLATE_NAME = '号码文件模板.csv'

/** 标准模板内容。区号留空按 86，示例行只作格式说明。 */
export const SMS_NUMBER_FILE_TEMPLATE_CSV = 'country_code,phone\n86,13800138000\n'

/** 号码文件对象键前缀。键不含客户文件名，避免超过 128。 */
export const SMS_NUMBER_FILE_KEY_PREFIX = 'sms/nf'

/** 已校验号码旁路对象后缀。内容不进数据库。 */
export const SMS_NUMBER_FILE_VALID_SUFFIX = '.valid'

/** 手输号码在对象存储中的后缀。任务只存这个键，号码不写任务行。 */
export const SMS_MANUAL_NUMBER_SUFFIX = '.normalized.txt'

export const SMS_NUMBER_INVALID_REASON = {
    MISSING: '缺少号码',
    NOT_DIGIT: '含加号或非数字',
    UNKNOWN_CODE: '区号无法识别',
    LENGTH: '号码位数不符合该国家',
    TOO_MANY: '超出 50 万行'
} as const

/** Garage 连接配置来自本服务 Nacos 的 garage 节点，键名与 Skyline 一致。密钥只放 Nacos，不写入仓库。 */
export const SMS_GARAGE_CONFIG_KEY = 'garage'
