import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const ts = require('typescript');

const source = readFileSync(new URL('../src/lib/phone-login.ts', import.meta.url), 'utf8');
const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
const m = await import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`);

// Every way people type the same number ends as one international number.
for (const typed of ['0944123456', '944123456', '0944 123 456', '+963944123456', '963944123456', '00963944123456', '٠٩٤٤١٢٣٤٥٦', '+963 (0)944-123-456'.replace('(0)', '')]) {
  assert.equal(m.syrianMobileE164(typed), '+963944123456', typed);
  assert.equal(m.isSyrianMobile(typed), true, typed);
}
assert.equal(m.formatSyrianMobileInput('0944123456'), '0944 123 456');
assert.equal(m.formatSyrianMobileInput('0944'), '0944');
assert.equal(m.loginPhoneLabel('963944123456'), '0944 123 456', 'Supabase stores the phone without +');
assert.equal(m.loginPhoneLabel(null), '');

// The number box: national digits, grouped.
assert.equal(m.syrianMobileTyping('0944123456'), '944123456', 'a typed leading 0 is dropped');
assert.equal(m.syrianMobileTyping('+963 944 123 456'), '944123456', 'a pasted +963 is dropped');
assert.equal(m.formatSyrianNational('944123456'), '944 123 456');
assert.equal(m.formatSyrianNational('9441'), '944 1');
assert.equal(m.isSyrianMobile(m.syrianMobileTyping('+961 71 123 456')), false, 'a pasted Lebanese number is not cut into a Syrian one');

// Not Syrian mobiles.
for (const bad of ['', '0944', '011 223 3445', '0844123456', '+961 3 123 456', '+961 71 123 456', '0944123456789']) assert.equal(m.isSyrianMobile(bad), false, bad);
assert.equal(m.syrianMobileNational('0944123456789'), '944123456', 'extra digits are dropped');

// Supabase errors the screen reacts to.
assert.equal(m.isNoAccountError({ code: 'otp_disabled', message: 'Signups not allowed for otp', status: 422 }), true);
assert.equal(m.isNoAccountError({ message: 'Signups not allowed for otp' }), true);
assert.equal(m.isNoAccountError({ code: 'phone_provider_disabled', message: 'Unsupported phone provider' }), false);
assert.equal(m.isPhoneLoginOffError({ code: 'phone_provider_disabled', message: 'Unsupported phone provider' }), true);
assert.equal(m.isPhoneLoginOffError({ message: 'Unsupported phone provider' }), true);
assert.equal(m.isPhoneLoginOffError({ code: 'otp_disabled' }), false);
assert.equal(m.isTooManyCodesError({ code: 'over_sms_send_rate_limit', status: 429 }), true);
assert.equal(m.isTooManyCodesError({ message: 'For security purposes, you can only request this after 52 seconds.' }), true);
assert.equal(m.isTooManyCodesError({ message: 'Token has expired or is invalid' }), false);

assert.equal(m.isPhoneTakenError({ code: 'phone_exists', message: 'Phone number already registered by another user' }), true);
assert.equal(m.isPhoneTakenError({ message: 'A user with this phone number has already been registered' }), true);
assert.equal(m.isPhoneTakenError({ code: 'otp_expired', message: 'Token has expired or is invalid' }), false);
assert.equal(m.isPhoneOnExistingAccountError({ status: 400, message: 'phone_saved_on_existing_account' }), true);
assert.equal(m.isPhoneOnExistingAccountError({ code: 'otp_disabled', message: 'Signups not allowed for otp' }), false);
assert.equal(m.isSmsSendFailure({ name: 'AuthRetryableFetchError', status: 502, message: 'Could not send the SMS code' }), true);
assert.equal(m.isSmsSendFailure({ name: 'AuthRetryableFetchError', status: 0, message: 'Failed to fetch' }), false);
assert.equal(m.isSmsSendFailure({ status: 422, message: 'Phone number already registered' }), false);

// Phone + password sign-in helpers.
assert.equal(m.phoneLoginMethodFrom('password', null, false), 'password');
assert.equal(m.phoneLoginMethodFrom('code', null, false), 'code');
assert.equal(m.phoneLoginMethodFrom('new', null, false), 'new');
assert.equal(m.phoneLoginMethodFrom('unknown', null, false), 'unknown');
assert.equal(m.phoneLoginMethodFrom(null, { code: 'PGRST202' }, false), 'missing', 'old database: send the code as before');
assert.equal(m.phoneLoginMethodFrom(null, { message: 'Failed to fetch' }, true), 'network');
assert.equal(m.phoneLoginMethodFrom('something', null, false), 'missing');
assert.equal(m.phoneLoginMethodFrom(null, { code: '42883', message: 'function public.phone_login_method(text) does not exist' }, false), 'missing');
assert.equal(m.phoneLoginMethodFrom(null, { message: 'Could not find the function public.phone_login_method(p_phone) in the schema cache' }, false), 'missing');
assert.equal(m.phoneLoginMethodFrom(null, { code: '57014', message: 'canceling statement due to statement timeout' }, false), 'network', 'a server timeout must not skip the password');
assert.equal(m.phoneLoginMethodFrom(null, { message: 'Internal Server Error' }, false), 'network', 'a server error must not skip the password');
assert.equal(m.phoneLoginMethodFrom(null, { code: 'PGRST301', message: 'JWT expired' }, false), 'network');
assert.equal(m.isMissingFunction({ code: 'PGRST202' }), true);
assert.equal(m.isMissingFunction({ message: 'Failed to fetch' }), false);
assert.equal(m.isMissingFunction(null), false);
assert.equal(m.newPasswordProblem('1234567', '1234567') !== '', true, 'too short');
assert.equal(m.newPasswordProblem('12345678', '12345679') !== '', true, 'not the same');
assert.equal(m.newPasswordProblem('12345678', '12345678'), '');
assert.equal(m.passwordSaveError({ code: 'reauthentication_needed' }), 'reauth');
assert.equal(m.passwordSaveError({ code: 'weak_password' }), 'weak');
assert.equal(m.passwordSaveError({ code: 'same_password' }), 'same');
assert.equal(m.passwordSaveError({ message: 'boom' }), 'other');
assert.equal(m.ltrText('0944 123 456'), '\u20660944 123 456\u2069');

console.log('phone-login: all checks passed');
