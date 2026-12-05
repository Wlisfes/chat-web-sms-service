/** 短信服务独占的 Redis 库号，与 Auth 0、Skyline 1、CRM 2、Finance 和 Charge 3、SRM 4、Dispatch 5、Channel 6 错开。 */
export const SMS_REDIS_DATABASE = 7

/** 现行报价哈希：字段为应用主键、方向、MCC，值是报价币种金额（放大百万倍的整数）。 */
export const SMS_QUOTE_RATE_KEY = 'chat-web-sms:quote:rate'
