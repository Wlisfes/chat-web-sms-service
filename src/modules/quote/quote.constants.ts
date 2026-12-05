/** 短信服务独占的 Redis 库号，与 Auth 0、Skyline 1、CRM 2、Finance 和 Charge 3、SRM 4、Dispatch 5、Channel 6 错开。 */
export const SMS_REDIS_DATABASE = 7

/** 现行报价哈希：字段为应用主键、方向、MCC，值是报价币种金额（放大百万倍的整数）。 */
export const SMS_QUOTE_RATE_KEY = 'chat-web-sms:quote:rate'

/**
 * 原子替换现行报价哈希：只改有差异的字段，删除已经失效的字段，内容相同时不写。
 * KEYS[1] 是报价哈希，ARGV 是 field、value 交替的完整现行报价。返回本次写入或删除的字段数。
 */
export const SMS_QUOTE_RATE_REPLACE_SCRIPT = `
local current = redis.call('HGETALL', KEYS[1])
local desired = {}
local changed = 0
for index = 1, #ARGV, 2 do
    desired[ARGV[index]] = ARGV[index + 1]
end
for index = 1, #current, 2 do
    local field = current[index]
    local value = desired[field]
    if value == nil then
        redis.call('HDEL', KEYS[1], field)
        changed = changed + 1
    elseif value ~= current[index + 1] then
        redis.call('HSET', KEYS[1], field, value)
        changed = changed + 1
        desired[field] = nil
    else
        desired[field] = nil
    end
end
for field, value in pairs(desired) do
    redis.call('HSET', KEYS[1], field, value)
    changed = changed + 1
end
return changed
`
