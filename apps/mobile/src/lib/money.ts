/**
 * Money, in one place.
 *
 * Every amount the database keeps (the columns named *_minor) is counted in hundredths of the Syrian pound. One
 * hundredth is exactly one pound of the money used before 2026, when the pound lost two zeros, so every amount stored
 * before that change is still right as it is: 15,000 stored is 150 pounds.
 *
 * People read and type pounds. Only this file turns one into the other, so no screen does the arithmetic itself.
 */
export const MINOR_PER_POUND = 100;
/** Beside a live number on a screen. */
export const CURRENCY = 'ل.س';
/** In words that are kept (an order's text, a notification): they are read later, beside texts written in the old pounds. */
export const WRITTEN_CURRENCY = 'ل.س جديدة';

const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';
const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const latinDigits = (text: string) => text.replace(/[٠-٩]/g, (digit) => String(ARABIC_DIGITS.indexOf(digit))).replace(/[۰-۹]/g, (digit) => String(PERSIAN_DIGITS.indexOf(digit)));
const grouped = (digits: string) => digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');

/** «1,150», «33.33», «-50»: a stored amount in pounds, without the currency. */
export function poundsText(minor: number | null | undefined): string {
  if (minor == null || !Number.isFinite(minor)) return '0';
  const whole = Math.round(Math.abs(minor));
  const pounds = Math.floor(whole / MINOR_PER_POUND);
  const rest = whole % MINOR_PER_POUND;
  return `${minor < 0 && whole > 0 ? '-' : ''}${grouped(String(pounds))}${rest ? `.${String(rest).padStart(2, '0')}` : ''}`;
}
/** «1,150 ل.س». */
export const moneyText = (minor: number | null | undefined) => `${poundsText(minor)} ${CURRENCY}`;
/** «1,150 ل.س جديدة», for words that are kept. */
export const writtenMoney = (minor: number) => `${poundsText(minor)} ${WRITTEN_CURRENCY}`;
/** What an amount field shows for a stored amount: pounds without separators, so it can be edited. Nothing stored shows nothing. */
export const poundsField = (minor: number | null | undefined) => minor == null || !Number.isFinite(minor) ? '' : poundsText(minor).replace(/,/g, '');
/**
 * What was typed in an amount field, as a stored amount; null when it is not an amount. Arabic digits and separators
 * are fine, and so are hundredths, which only a field filled from an amount stored long ago ever holds.
 */
export function minorFromField(text: string): number | null {
  const clean = latinDigits(text).replace(/[,٬،\s]/g, '').replace('٫', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) return null;
  const [pounds, rest = ''] = clean.split('.');
  const minor = Number(pounds) * MINOR_PER_POUND + Number(rest.padEnd(2, '0') || 0);
  return Number.isSafeInteger(minor) ? minor : null;
}
/**
 * What an amount field keeps of what was typed: digits (Arabic ones too), no more than `wholeDigits` of them, and a
 * point with two digits after it only if one is there (a number pad has none; an old amount filled in may).
 */
export function amountFieldText(typed: string, wholeDigits = 7): string {
  // a point counts only right after a digit: the one in a pasted «ل.س» is not part of the amount
  const [whole, ...rest] = latinDigits(typed).replace('٫', '.').replace(/(^|[^\d])\./g, '$1').replace(/[^\d.]/g, '').split('.');
  return whole.slice(0, wholeDigits) + (rest.length ? `.${rest.join('').slice(0, 2)}` : '');
}
/** The same amount in the pounds used before 2026: what many people still count their cash in. */
export const oldPoundsText = (minor: number) => grouped(String(Math.round(Math.abs(minor))));

// ---------- Prices inside an order's text ----------
// A basket writes each price after the item's name, and a shop that adds to an order writes its price in brackets.
// Texts written before this change (and by a phone that has not updated yet) carry the stored number with a bare «ل.س»;
// texts written now carry pounds followed by «ل.س جديدة». Reading turns the first kind into the second, once.
const bare = (digits: string) => Number(digits.replace(/,/g, ''));
const rewritten = (digits: string) => { const minor = bare(digits); return Number.isSafeInteger(minor) ? poundsText(minor) : digits; };
const ITEM_LINE = /^\s*•\s*\d+\s*×\s*\S/;
const OLD_PRICE = /^((?:بمبلغ )?)([\d,]+) ل\.س(?! جديدة)((?: للوحدة)?)(?: \(الإجمالي ([\d,]+) ل\.س\))?/;
const SHOP_ADDED = /^(\s*➕ من المحل: .*\()([\d,]+) ل\.س\)\s*$/;
/** An order's text with every price the app itself wrote in today's pounds. What a person typed is left as typed. */
export function orderTextInPounds(text: string): string {
  if (!text.includes('ل.س')) return text;
  return text.split('\n').map((line) => {
    const added = SHOP_ADDED.exec(line);
    if (added) return `${added[1]}${rewritten(added[2])} ${WRITTEN_CURRENCY})`;
    if (!ITEM_LINE.test(line)) return line;
    // The price sits right after the first dash, where the item's name ends; a later one is the customer's own note.
    const dash = /\s+—\s+/.exec(line);
    if (!dash) return line;
    const start = dash.index + dash[0].length;
    const price = OLD_PRICE.exec(line.slice(start));
    if (!price) return line;
    const total = price[4] ? ` (الإجمالي ${rewritten(price[4])} ${WRITTEN_CURRENCY})` : '';
    return `${line.slice(0, start)}${price[1]}${rewritten(price[2])} ${WRITTEN_CURRENCY}${price[3]}${total}${line.slice(start + price[0].length)}`;
  }).join('\n');
}
/** A price as an order's text carries it now («300 ل.س جديدة»), as a stored amount; null for anything else. */
export function writtenPriceMinor(text: string): number | null {
  const match = /^([\d,]+(?:\.\d{1,2})?) ل\.س جديدة$/.exec(text.trim());
  return match ? minorFromField(match[1]) : null;
}
