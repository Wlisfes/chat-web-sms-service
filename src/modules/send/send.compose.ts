import { encodingResolve, segmentsResolve } from '@wlisfes/chat-web-base-schema/utils'
import { parsePlanTime } from '@/modules/task/task.utils.service'
import * as Schema from '@wlisfes/chat-web-base-schema'

const VARIABLE = /\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g
const FULL_DATETIME = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/

export const SMS_RENDERED_LENGTH_MAX = 1000

export interface SmsQuoteSnapshotItem {
    code: string
    mcc: string
    countryKeyId: number
    currency: string
    downLocal: number
}

export interface SmsQuoteSnapshot {
    quotes: SmsQuoteSnapshotItem[]
}

/** 提取模板变量名。变量语法与模板表一致，使用 ${name}。 */
export function findTemplateVariables(content: string): string[] {
    return [...new Set([...content.matchAll(VARIABLE)].map(match => match[1]))]
}

/** 整批使用同一组变量。缺任一变量则不能发送。 */
export function renderSmsTemplate(
    content: string,
    variables: Record<string, string> | undefined
): { ok: true; content: string } | { ok: false; missing: string[] } {
    const missing = findTemplateVariables(content).filter(name => {
        const value = variables?.[name]
        return typeof value !== 'string' || !value.trim()
    })
    if (missing.length > 0) {
        return { ok: false, missing }
    }
    const rendered = content.replace(VARIABLE, (_, name: string) => variables?.[name]?.trim() ?? '')
    return { ok: true, content: rendered }
}

export function measureSmsContent(content: string): {
    encoding: Schema.TbSmsMessageEncoding
    renderedLength: number
    billingSegments: number
} {
    const encoding = encodingResolve(content) as Schema.TbSmsMessageEncoding
    const renderedLength = Array.from(content).length
    // 计费条数必须传入内容。传入字符数时，GSM7 扩展字符只会被当成 1 个 septet。
    return { encoding, renderedLength, billingSegments: segmentsResolve(content, encoding) }
}

/** 定时必须是未来的日期时间，不能只有时分。空值表示立即发送。 */
export function resolveSchedule(
    value: string | null | undefined,
    now = new Date()
): { ok: true; planTime: Date | null } | { ok: false; reason: string } {
    const text = value?.trim()
    if (!text) {
        return { ok: true, planTime: null }
    }
    if (!FULL_DATETIME.test(text)) {
        return { ok: false, reason: '定时发送必须是未来的日期时间' }
    }
    let planTime: Date
    try {
        planTime = parsePlanTime(text)
    } catch {
        return { ok: false, reason: '定时发送必须是未来的日期时间' }
    }
    if (planTime.getTime() <= now.getTime()) {
        return { ok: false, reason: '定时发送必须是未来的日期时间' }
    }
    return { ok: true, planTime }
}

/** 网页来源要能区分手动输入和文件名。物理 source 仍是 web。 */
export function resolveWebSourceLabel(inputMode: string | null | undefined, fileName: string | null | undefined): string {
    const name = fileName?.trim()
    if ((inputMode === 'file' || (inputMode !== 'manual' && name)) && name) {
        return '网页 · ' + name
    }
    return '网页 · 手动输入'
}

/** 进度 =（成功 + 失败 + 取消）/ 总数。总数为 0 时为 0，不返回 NaN。 */
export function resolveTaskProgress(successCount: number, failCount: number, cancelCount: number, totalCount: number): number {
    const total = Number(totalCount)
    if (!Number.isFinite(total) || total <= 0) {
        return 0
    }
    const done = Number(successCount) + Number(failCount) + Number(cancelCount)
    if (!Number.isFinite(done) || done <= 0) {
        return 0
    }
    return Math.round((done / total) * 10000) / 10000
}

/** 送达率 = 已送达 / 提交。提交为 0 时为空，不返回 0 或 100。有提交时返回 0 到 100 的百分数。 */
export function resolveDeliveryRate(delivered: number, submitted: number): number | null {
    if (!submitted) {
        return null
    }
    return Math.round((delivered / submitted) * 10000) / 100
}

export function resolveSmsTypeLabel(type: string): string {
    if (type === Schema.TbSmsAppType.SOTP) {
        return '验证码'
    }
    if (type === Schema.TbSmsAppType.NTFY) {
        return '通知'
    }
    if (type === Schema.TbSmsAppType.MRKT) {
        return '营销'
    }
    return '其他'
}

export function isSubmittedStatus(status: string): boolean {
    return status !== Schema.TbSmsMessageSendStatus.PENDING && status !== Schema.TbSmsMessageSendStatus.CANCELLED
}

export function isSuccessStatus(status: string): boolean {
    return status === Schema.TbSmsMessageSendStatus.SUCCESS || status === Schema.TbSmsMessageSendStatus.DELIVERED
}

export function isFailedStatus(status: string): boolean {
    return status === Schema.TbSmsMessageSendStatus.REJECTED || status === Schema.TbSmsMessageSendStatus.FAILED
}

/** 报价金额在库内放大一百万倍。页面看到的是实际金额。 */
export const SMS_AMOUNT_SCALE = 1000000

export function toDisplayAmount(stored: number | null | undefined): number | null {
    if (stored === null || stored === undefined || Number.isNaN(Number(stored))) {
        return null
    }
    return Number((Number(stored) / SMS_AMOUNT_SCALE).toFixed(6))
}
