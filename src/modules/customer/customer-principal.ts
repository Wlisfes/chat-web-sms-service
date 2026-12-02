import { ForbiddenException } from '@nestjs/common'
import { type AuthPrincipal } from '@wlisfes/chat-web-base-schema/auth'

/** 网关把 C 端客户主键放在 uid，和短信应用、短信模板 mine 接口同一套方式。 */
export function resolveCustomerKeyId(principal: AuthPrincipal): number {
    const userKeyId = Number(principal.uid)
    if (!Number.isInteger(userKeyId) || userKeyId < 1) {
        throw new ForbiddenException('当前登录客户无效')
    }
    return userKeyId
}
