// Sign-in with a Syrian mobile number (SMS code). Pure helpers, no app imports, so they are testable.

/** Arabic-Indic and Persian digits to ASCII, then digits only. */
export function digitsOnly(value: string): string {
  return value.replace(/[٠-٩۰-۹]/g, (digit) => {
    const code = digit.charCodeAt(0);
    return String(code >= 0x06F0 ? code - 0x06F0 : code - 0x0660);
  }).replace(/\D/g, '');
}

/** The 9-digit national part of a Syrian mobile (9XXXXXXXX) from 09…, 9…, 963…, 00963… or +963…. */
function nationalDigits(value: string): string {
  const digits = digitsOnly(value);
  const national = digits.startsWith('00963') ? digits.slice(5) : digits.startsWith('963') ? digits.slice(3) : digits;
  return national.startsWith('0') ? national.slice(1) : national;
}

export function syrianMobileNational(value: string): string {
  return nationalDigits(value).slice(0, 9);
}

/** Syrian mobiles are 9 followed by exactly 8 digits (checked on the full number, not a cut one). */
export function isSyrianMobile(value: string): boolean {
  return /^9\d{8}$/.test(nationalDigits(value));
}

/** What the number box keeps while typing: national digits only (a leading 0 or 963 is dropped). Up to 12
 * digits are kept so a pasted foreign number fails the check instead of being cut into a Syrian-looking one. */
export function syrianMobileTyping(value: string): string {
  return nationalDigits(value).slice(0, 12);
}

/** The national part grouped for the number box: 944 123 456. */
export function formatSyrianNational(value: string): string {
  return syrianMobileTyping(value).replace(/^(\d{3})(\d{0,3})(\d{0,6})$/, (_m, a: string, b: string, c: string) => [a, b, c].filter(Boolean).join(' '));
}

/** International form Supabase Auth expects: +9639XXXXXXXX. */
export function syrianMobileE164(value: string): string {
  return `+963${syrianMobileNational(value)}`;
}

/** Local display while typing: 0944 123 456. */
export function formatSyrianMobileInput(value: string): string {
  const national = syrianMobileNational(value);
  return national ? `0${national}`.replace(/^(\d{4})(\d{0,3})(\d{0,3})$/, (_m, a: string, b: string, c: string) => [a, b, c].filter(Boolean).join(' ')) : '';
}

/** What a phone-only account shows where an email would be: 0944 123 456. */
export function loginPhoneLabel(phone: string | null | undefined): string {
  return phone ? formatSyrianMobileInput(phone) : '';
}

/** Supabase answers this when the number has no account and creating one was not allowed. */
export function isNoAccountError(error: unknown): boolean {
  const e = error as { code?: unknown; message?: unknown } | null;
  return e?.code === 'otp_disabled' || /signups? not allowed/i.test(String(e?.message ?? ''));
}

/** Phone sign-in is switched off in the Supabase dashboard (or the SMS hook is not set up). */
export function isPhoneLoginOffError(error: unknown): boolean {
  const e = error as { code?: unknown; message?: unknown } | null;
  return e?.code === 'phone_provider_disabled' || /unsupported phone provider|phone (logins?|signups?) (are )?disabled/i.test(String(e?.message ?? ''));
}

/** Too many codes asked for this number (Supabase rate limit). */
export function isTooManyCodesError(error: unknown): boolean {
  const e = error as { code?: unknown; status?: unknown; message?: unknown } | null;
  return e?.code === 'over_sms_send_rate_limit' || e?.code === 'over_request_rate_limit' || e?.status === 429 || /for security purposes|rate limit/i.test(String(e?.message ?? ''));
}
