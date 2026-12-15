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

/** Shows a number or email left to right inside Arabic text. Without this, Android puts the
 * digit groups of 0937 393 283 in the wrong order (283 393 0937); writingDirection alone is iOS only. */
export function ltrText(value: string): string {
  return value ? `\u2066${value}\u2069` : value;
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

/** Adding a number that already belongs to another account. */
export function isPhoneTakenError(error: unknown): boolean {
  const e = error as { code?: unknown; message?: unknown } | null;
  return e?.code === 'phone_exists' || /phone.*(already|exists)|already (been )?registered/i.test(String(e?.message ?? ''));
}

// Syrian flag for the fixed +963 box (drawn, so it needs no image file).
export const SYRIA_FLAG = '<svg viewBox="0 0 30 20" xmlns="http://www.w3.org/2000/svg"><rect width="30" height="6.67" fill="#007A3D"/><rect y="6.67" width="30" height="6.66" fill="#FFFFFF"/><rect y="13.33" width="30" height="6.67" fill="#000000"/><polygon fill="#CE1126" points="9.00,7.30 9.65,9.11 11.57,9.17 10.05,10.34 10.59,12.18 9.00,11.10 7.41,12.18 7.95,10.34 6.43,9.17 8.35,9.11"/><polygon fill="#CE1126" points="15.00,7.30 15.65,9.11 17.57,9.17 16.05,10.34 16.59,12.18 15.00,11.10 13.41,12.18 13.95,10.34 12.43,9.17 14.35,9.11"/><polygon fill="#CE1126" points="21.00,7.30 21.65,9.11 23.57,9.17 22.05,10.34 22.59,12.18 21.00,11.10 19.41,12.18 19.95,10.34 18.43,9.17 20.35,9.11"/></svg>';

/** Too many codes asked for this number (Supabase rate limit). */
// The database refuses a new phone account when the number is already saved on an existing
// account (supabase migration «block_phone_signup_on_existing_account»).
export function isPhoneOnExistingAccountError(error: unknown): boolean {
  const e = error as { message?: unknown } | null;
  return String(e?.message ?? '').includes('phone_saved_on_existing_account');
}
// The server answered but could not send the SMS (our send-sms hook failed: provider refused, did not
// answer, or is not set up). supabase-js reports 502/503/504 as a "retryable fetch" error, which would
// otherwise read as "no internet".
export function isSmsSendFailure(error: unknown): boolean {
  const status = (error as { status?: unknown } | null)?.status;
  return typeof status === 'number' && status >= 500;
}
export function isTooManyCodesError(error: unknown): boolean {
  const e = error as { code?: unknown; status?: unknown; message?: unknown } | null;
  return e?.code === 'over_sms_send_rate_limit' || e?.code === 'over_request_rate_limit' || e?.status === 429 || /for security purposes|rate limit/i.test(String(e?.message ?? ''));
}

/** How a number signs in, from the database function phone_login_method. 'missing' means the database
 * does not have the function yet (or answered something unexpected): the app then sends the SMS code
 * as it always did. 'network' means no answer at all. */
export type PhoneLoginMethod = 'password' | 'code' | 'new' | 'unknown' | 'invalid' | 'missing' | 'network';
/**
 * The database has no such function yet (an older database), as opposed to a failed request,
 * a timeout or a server error. Only this case may fall back to the old code-only sign-in.
 */
export function isMissingFunction(error: unknown): boolean {
  if (!error) return false;
  const value = error as { code?: string | null; message?: string | null };
  if (value.code === 'PGRST202' || value.code === '42883') return true;
  const message = String(value.message ?? '').toLowerCase();
  if (/network|fetch|timeout|timed out|abort/.test(message)) return false;
  return /could not find the function|function .* does not exist/.test(message);
}

export function phoneLoginMethodFrom(data: unknown, error: unknown, offline: boolean): PhoneLoginMethod {
  // Any other failure is treated as a connection problem: the person tries again, and no code is
  // sent that would let a new account in without a password.
  if (error) return !offline && isMissingFunction(error) ? 'missing' : 'network';
  return data === 'password' || data === 'code' || data === 'new' || data === 'unknown' || data === 'invalid' ? data : 'missing';
}

/** What is wrong with a new password, or '' when it can be saved. */
export function newPasswordProblem(password: string, confirm: string): string {
  if (password.length < 8) return 'كلمة السر لازم تكون 8 أحرف على الأقل.';
  if (password.length > 72) return 'كلمة السر طويلة كتير. خليها أقل من 72 حرف.';
  if (password !== confirm) return 'كلمتين السر مو متطابقين. اكتبها نفسها بالخانتين.';
  return '';
}

/** Supabase error codes when saving a new password. */
export function passwordSaveError(error: unknown): 'reauth' | 'weak' | 'same' | 'other' {
  const e = error as { code?: unknown; message?: unknown } | null;
  const code = String(e?.code ?? '');
  const message = String(e?.message ?? '');
  if (code === 'reauthentication_needed' || code === 'reauth_nonce_missing' || /reauthenticat/i.test(message)) return 'reauth';
  if (code === 'weak_password' || /weak|should be at least|characters/i.test(message)) return 'weak';
  if (code === 'same_password' || /different from the old/i.test(message)) return 'same';
  return 'other';
}
