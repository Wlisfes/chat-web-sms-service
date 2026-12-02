import { getCountries, getCountryCallingCode, parsePhoneNumberFromString } from 'libphonenumber-js'
import { SMS_NUMBER_INVALID_REASON } from '@/modules/file/file.constants'

const CALLING_CODES = new Set<string>(getCountries().map(country => getCountryCallingCode(country)))

/** 区号留空时按中国 86。 */
export const SMS_DEFAULT_COUNTRY_CODE = '86'

export interface ParsedSmsNumber {
    countryCode: string
    nationalNumber: string
    toNumber: string
}

export type SmsNumberCheck = { ok: true; value: ParsedSmsNumber } | { ok: false; reason: string }

/** 校验国际号码。国家区号加国内号码，不含加号。区号留空按 86。 */
export function inspectSmsNumber(countryCodeRaw: string | null | undefined, nationalRaw: string | null | undefined): SmsNumberCheck {
    const countryText = (countryCodeRaw ?? '').trim()
    const nationalText = (nationalRaw ?? '').trim()
    if (!nationalText) {
        return { ok: false, reason: SMS_NUMBER_INVALID_REASON.MISSING }
    }
    if (
        countryText.includes('+') ||
        nationalText.includes('+') ||
        (countryText && !/^\d+$/.test(countryText)) ||
        !/^\d+$/.test(nationalText)
    ) {
        return { ok: false, reason: SMS_NUMBER_INVALID_REASON.NOT_DIGIT }
    }
    const countryCode = countryText || SMS_DEFAULT_COUNTRY_CODE
    if (!CALLING_CODES.has(countryCode)) {
        return { ok: false, reason: SMS_NUMBER_INVALID_REASON.UNKNOWN_CODE }
    }
    const phone = parsePhoneNumberFromString('+' + countryCode + nationalText)
    if (!phone || phone.countryCallingCode !== countryCode || !phone.isValid()) {
        return { ok: false, reason: SMS_NUMBER_INVALID_REASON.LENGTH }
    }
    return {
        ok: true,
        value: {
            countryCode,
            nationalNumber: nationalText,
            toNumber: countryCode + nationalText
        }
    }
}

/** 保留国家区号和国内号码前段、末 4 位，中间用 ****。例如 86138****8000。 */
export function maskSmsNumber(countryCode: string, nationalNumber: string): string {
    const code = (countryCode ?? '').replace(/\D/g, '')
    const national = (nationalNumber ?? '').replace(/\D/g, '')
    if (!national) {
        return code ? code + '****' : '****'
    }
    if (national.length <= 4) {
        return code + '****' + national
    }
    const head = national.length > 7 ? national.slice(0, 3) : national.slice(0, national.length - 4)
    return code + head + '****' + national.slice(-4)
}

/** 把完整号码拆成区号和国内号码。拆不开时不猜区号，避免打码错位。 */
export function splitSmsNumber(
    toNumber: string,
    countryCode?: string | null,
    nationalNumber?: string | null
): { countryCode: string; nationalNumber: string } {
    if (countryCode && nationalNumber) {
        return { countryCode, nationalNumber }
    }
    const digits = (toNumber ?? '').replace(/\D/g, '')
    const phone = digits ? parsePhoneNumberFromString('+' + digits) : undefined
    if (phone?.countryCallingCode && phone.nationalNumber) {
        return { countryCode: phone.countryCallingCode, nationalNumber: phone.nationalNumber }
    }
    return { countryCode: countryCode ?? '', nationalNumber: nationalNumber ?? digits }
}
