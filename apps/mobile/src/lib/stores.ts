// Partner stores: types, opening hours, offer progress and the text written into an order.
// Pure functions only (no React Native imports) so scripts/test-stores.mjs can test them directly.
import { minorFromField, moneyText, orderTextInPounds, writtenMoney, writtenPriceMinor } from './money';

export type StoreKind = 'bazouriya' | 'roastery' | 'restaurant' | 'asroniyeh' | 'accessories_gifts' | 'bookstore' | 'butcher' | 'sweets' | 'grocery' | 'bakery' | 'cleaning' | 'juice' | 'other';
export type StoreTone = 'lime' | 'dark' | 'mint' | 'sun' | 'rose' | 'sky';
export type StoreIcon = 'storefront' | 'restaurant' | 'bakery_dining' | 'shopping_cart' | 'local_cafe' | 'icecream';

export type StoreItem = { id: string; category: string; name: string; unit: string; description: string | null; emoji: string; imageUri?: string | null; imageSource?: number | null; sortOrder: number; soldOutUntil: string | null;
  /** What the customer pays for one unit: the offer price while an offer is on, else the usual price. */
  fixedPriceMinor?: number | null;
  /** The usual price, only while an offer price is on (shown crossed out). */
  oldPriceMinor?: number | null };
/** An item on an offer price, as the home page shows it: the menus themselves load only when a store is opened. */
export type SaleItem = { id: string; name: string; emoji: string; imageUri: string | null; wasMinor: number; nowMinor: number; soldOutUntil: string | null };
/** What the home page shows of an offer's item: the menus themselves load only when a store is opened. */
export type OfferItem = { name: string; emoji: string; imageUri: string | null; soldOutUntil: string | null };
export type StoreOffer = { id: string; itemId: string; need: number; reward: string; emoji: string; endsAt: string | null;
  /** Missing on older saved copies and older databases: the offer then shows inside its store only. */
  item?: OfferItem };
export type Store = { id: string; name: string; kind: StoreKind; area: string; openHour: number; closeHour: number; tags: string[]; icon: StoreIcon; tone: StoreTone; logoUri: string | null;
  /** The wide cover photo the admin uploaded; missing (older saved copies) or null = the drawn cover. */
  coverUri?: string | null; pausedUntil: string | null; items: StoreItem[]; offers: StoreOffer[];
  /** Some item of the store is on an offer price. */
  sale?: boolean;
  /** Those items, for the home page's «خصم» card. */
  saleItems?: SaleItem[];
  /** The menu is loaded per store when it is opened: false until its items arrived once (from the server or the saved copy). Undefined = items came with the store. */
  itemsReady?: boolean; itemsFailed?: boolean };
export type Cart = Record<string, number>; // item id -> total quantity, what offers count
/** One thing the customer picked: «by amount» (SYP to spend) or «by weight» (grams), plus how many of that selection. The shop sets prices. */
export type StoreMode = 'amount' | 'weight' | 'fixed' | 'request';
export type StoreLine = { id: string; itemId: string; mode: StoreMode; value: number; qty: number; customName?: string; customNote?: string };
export const WEIGHT_PRESETS = [{ grams: 250, label: 'ربع كيلو' }, { grams: 500, label: 'نص كيلو' }, { grams: 1000, label: 'كيلو' }] as const;
export const AMOUNT_PRESETS = [25000, 50000, 100000] as const;
export const MAX_LINE_QTY = 50;
export const MAX_WEIGHT_GRAMS = 50000;
export const MAX_AMOUNT = 10000000;
export const MAX_FIXED_PRICE = 1000000000;

export const STORE_KINDS: { key: StoreKind; label: string; plural: string }[] = [
  { key: 'bazouriya', label: 'بزورية', plural: 'بزوريات' },
  { key: 'roastery', label: 'محمصة', plural: 'محامص' },
  { key: 'restaurant', label: 'مطعم', plural: 'مطاعم' },
  { key: 'asroniyeh', label: 'عصرونية', plural: 'عصرونيات' },
  { key: 'accessories_gifts', label: 'عطورات وهدايا', plural: 'عطورات وهدايا' },
  { key: 'bookstore', label: 'مكتبة', plural: 'مكتبات' },
  { key: 'butcher', label: 'لحّام', plural: 'ملاحم' },
  { key: 'sweets', label: 'حلويات', plural: 'حلويات' },
  { key: 'grocery', label: 'سوبرماركت', plural: 'سوبرماركت' },
  { key: 'bakery', label: 'مخبز', plural: 'مخابز' },
  { key: 'cleaning', label: 'منظفات', plural: 'منظفات' },
  { key: 'juice', label: 'عصائر', plural: 'عصائر' },
  { key: 'other', label: 'غير ذلك', plural: 'غير ذلك' },
];
export const STORE_ICONS: { key: StoreIcon; label: string }[] = [
  { key: 'storefront', label: 'محل' }, { key: 'restaurant', label: 'مطعم' }, { key: 'bakery_dining', label: 'مخبز' },
  { key: 'shopping_cart', label: 'سوبرماركت' }, { key: 'local_cafe', label: 'كافيه' }, { key: 'icecream', label: 'بوظة' },
];
export const STORE_TONES: StoreTone[] = ['lime', 'dark', 'mint', 'sun', 'rose', 'sky'];
/** Tile colours the admin screens use to show a store's tone. */
export const STORE_TONE_COLORS: Record<StoreTone, { bg: string; fg: string }> = {
  lime: { bg: '#B7FF30', fg: '#0B1411' }, dark: { bg: '#1F4A2E', fg: '#DFFFAD' }, mint: { bg: '#52D5A0', fg: '#062418' }, sun: { bg: '#F5C268', fg: '#3A2400' },
  rose: { bg: '#F28B82', fg: '#3C1010' }, sky: { bg: '#72A7F7', fg: '#102746' },
};
export const kindLabel = (kind: string) => STORE_KINDS.find((k) => k.key === kind)?.label ?? 'محل';
/** Kinds that sell at fixed prices (a dish, a cup): an item shows to customers once it has a price. */
export const isFixedMenuStore = (kind: StoreKind | string) => kind === 'restaurant' || kind === 'asroniyeh' || kind === 'juice';

// ---------- Opening hours (Damascus local time) ----------
export const DAMASCUS_TZ = 'Asia/Damascus';
/** 0 -> «12 ل» (midnight), 1-11 -> «ص», 12 -> «12 ظ» (noon), 13-23 -> «م». */
export function formatHour(hour: number): string {
  if (hour === 0) return '12 ل';
  if (hour < 12) return `${hour} ص`;
  if (hour === 12) return '12 ظ';
  return `${hour - 12} م`;
}
export const HOUR_OPTIONS = Array.from({ length: 24 }, (_, hour) => ({ hour, label: formatHour(hour) }));

export function damascusHour(now: Date): number {
  try {
    const part = new Intl.DateTimeFormat('en-GB', { timeZone: DAMASCUS_TZ, hour: '2-digit', hourCycle: 'h23' }).formatToParts(now).find((p) => p.type === 'hour');
    const value = part ? parseInt(part.value, 10) : NaN;
    if (Number.isFinite(value)) return value % 24;
  } catch { /* fall through to a fixed offset */ }
  return (now.getUTCHours() + 3) % 24; // Syria has used UTC+3 year-round since 2022
}

/** close < open: closes after midnight. close == open: open all day. */
export function isOpenNow(store: Pick<Store, 'openHour' | 'closeHour'>, now: Date = new Date()): boolean {
  const hour = damascusHour(now);
  const { openHour: open, closeHour: close } = store;
  if (open === close) return true;
  return open < close ? hour >= open && hour < close : hour >= open || hour < close;
}
export const hoursLabel = (store: Pick<Store, 'openHour' | 'closeHour'>) => store.openHour === store.closeHour ? 'طول اليوم' : `${formatHour(store.openHour)} - ${formatHour(store.closeHour)}`;
/** The store stopped taking orders for a while («ساعة» / «لبكرا الصبح»); an administrator sets it. */
export const isPaused = (store: Pick<Store, 'pausedUntil'>, now: Date = new Date()) => !!store.pausedUntil && Date.parse(store.pausedUntil) > now.getTime();
/** Orders can be placed: inside opening hours and not paused. */
export const acceptsOrders = (store: Pick<Store, 'openHour' | 'closeHour' | 'pausedUntil'>, now: Date = new Date()) => isOpenNow(store, now) && !isPaused(store, now);
/** Marked «خلص» by an administrator until they turn availability back on. */
export const isSoldOut = (item: Pick<StoreItem, 'soldOutUntil'>, now: Date = new Date()) => !!item.soldOutUntil && Date.parse(item.soldOutUntil) > now.getTime();
/** When a pause ends, as words: «بعد ساعة» is not exact, so say the clock time in Damascus. */
export function pauseEndLabel(until: string | null, now: Date = new Date()): string {
  if (!until) return '';
  const end = new Date(until); if (!(end.getTime() > now.getTime())) return '';
  const day = (d: Date) => { try { return new Intl.DateTimeFormat('en-CA', { timeZone: DAMASCUS_TZ }).format(d); } catch { return d.toISOString().slice(0, 10); } };
  const hour = damascusHour(end);
  return day(end) === day(now) ? `لحدود ${formatHour(hour)}` : `لبكرا ${formatHour(hour)}`;
}
export const opensLabel = (store: Pick<Store, 'openHour'>) => `يفتح ${formatHour(store.openHour)}`;

// ---------- Offers ----------
export function activeOffers(store: Pick<Store, 'offers'>, now: Date = new Date()): StoreOffer[] {
  return store.offers.filter((offer) => !offer.endsAt || Date.parse(offer.endsAt) > now.getTime());
}
const DAY = 24 * 60 * 60 * 1000;
export function untilLabel(endsAt: string | null, now: Date = new Date()): string {
  if (!endsAt) return 'بدون تاريخ انتهاء';
  const left = Date.parse(endsAt) - now.getTime();
  if (!Number.isFinite(left) || left <= 0) return 'انتهى';
  const days = Math.ceil(left / DAY);
  return days <= 1 ? 'ينتهي اليوم' : days === 2 ? 'ينتهي بكرا' : days <= 10 ? `ينتهي بعد ${days} أيام` : `ينتهي بعد ${days} يوم`;
}
export const itemOf = (store: Pick<Store, 'items'>, itemId: string) => store.items.find((item) => item.id === itemId);
export const offerTitle = (store: Pick<Store, 'items'>, offer: StoreOffer) => {
  const item = itemOf(store, offer.itemId);
  return item ? `اطلب ${offer.need > 1 ? `${offer.need} × ` : ''}${item.name} وخد ${offer.reward}` : offer.reward;
};
export const offerProgress = (offer: StoreOffer, cart: Cart) => { const have = cart[offer.itemId] ?? 0; return { have, need: offer.need, earned: have >= offer.need, left: Math.max(0, offer.need - have) }; };
export const earnedOffers = (store: Pick<Store, 'offers'>, cart: Cart, now: Date = new Date()) => activeOffers(store, now).filter((offer) => offerProgress(offer, cart).earned);
/** The small line shown under an item that has an offer. */
export function perkText(item: Pick<StoreItem, 'unit'>, offer: StoreOffer, cart: Cart): { text: string; earned: boolean } {
  const { have, left, earned } = offerProgress(offer, cart);
  if (earned) return { text: `✓ حصلت على ${offer.reward} ${offer.emoji}`, earned };
  if (have > 0) return { text: `ناقصك ${left} ${item.unit} لتاخد ${offer.reward}`, earned };
  return { text: `${offer.emoji} اشتري ${offer.need} وخد ${offer.reward}`, earned };
}

// ---------- The order text ----------
const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';
/** Digits only (Arabic-Indic too) as a positive safe integer under `max`, otherwise null. */
export function parseWhole(text: string, max: number): number | null {
  const digits = text.replace(/[٠-٩]/g, (d) => String(AR_DIGITS.indexOf(d))).replace(/\D/g, '');
  if (!digits) return null; const n = Number(digits);
  return Number.isSafeInteger(n) && n > 0 && n <= max ? n : null;
}
const plain = (n: number) => String(n);
/** «500 غ», «1 كغ», «1.5 كغ». */
export const weightLabel = (grams: number) => grams >= 1000 ? `${plain(Math.round((grams / 1000) * 1000) / 1000)} كغ` : `${plain(grams)} غ`;
/** «500 ل.س» for a stored amount (money.ts: what is stored is hundredths of a pound). */
export const amountLabel = (amount: number) => moneyText(amount);
/** An amount typed in pounds, as a stored amount no larger than `max`; null when it is not one. */
export function parseAmount(text: string, max = 100000000): number | null {
  const minor = minorFromField(text);
  return minor !== null && minor > 0 && minor <= max ? minor : null;
}
export const lineValueLabel = (line: Pick<StoreLine, 'mode' | 'value'>) => line.mode === 'weight' ? weightLabel(line.value) : line.mode === 'request' ? 'طلب خاص' : amountLabel(line.value);
export const PRICE_BY_SHOP = 'السعر بيتحدد عند الشراء من المحل';
/** The size picked for a line, in words («نص كيلو» for 500 g) when it is one of the quick choices. */
export const weightWords = (grams: number) => WEIGHT_PRESETS.find((p) => p.grams === grams)?.label ?? weightLabel(grams);
export const qtyByItem = (lines: StoreLine[]): Cart => { const cart: Cart = {}; for (const line of lines) if (line.qty > 0 && !line.customName) cart[line.itemId] = (cart[line.itemId] ?? 0) + line.qty; return cart; };
export const linesCount = (lines: StoreLine[]) => lines.reduce((total, line) => total + Math.max(0, line.qty), 0);
/** Sum of the amounts the customer asked to spend. Weight lines are never priced here: their price is known when the driver buys them. */
export const requestedAmount = (lines: StoreLine[]) => lines.reduce((total, line) => line.mode === 'amount' || line.mode === 'fixed' ? total + line.value * line.qty : total, 0);
/** Adds a selection, merging with an identical one (same item, mode and value) by raising its quantity. Returns null when the selection is invalid. */
export function addLine(lines: StoreLine[], itemId: string, mode: StoreMode, value: number, qty: number, id: string): StoreLine[] | null {
  const cap = mode === 'amount' ? MAX_AMOUNT : mode === 'weight' ? MAX_WEIGHT_GRAMS : MAX_FIXED_PRICE;
  if (!Number.isSafeInteger(value) || value <= 0 || value > cap || !Number.isSafeInteger(qty) || qty <= 0) return null;
  const same = lines.find((l) => l.itemId === itemId && l.mode === mode && l.value === value);
  if (same) return lines.map((l) => l === same ? { ...l, qty: Math.min(MAX_LINE_QTY, l.qty + qty) } : l);
  return [...lines, { id, itemId, mode, value, qty: Math.min(MAX_LINE_QTY, qty) }];
}
/** Adds an unlisted product. It stays in the store order but never affects catalog offers. */
export function addCustomLine(lines: StoreLine[], name: string, note: string, mode: Exclude<StoreMode, 'fixed'>, value: number, qty: number, id: string): StoreLine[] | null {
  const cleanName = name.trim().slice(0, 80);
  const cleanNote = note.trim().slice(0, 160);
  const cap = mode === 'amount' ? MAX_AMOUNT : mode === 'weight' ? MAX_WEIGHT_GRAMS : 1;
  if (!cleanName || !Number.isSafeInteger(value) || value <= 0 || value > cap || !Number.isSafeInteger(qty) || qty <= 0 || qty > MAX_LINE_QTY || mode === 'request' && (value !== 1 || qty !== 1)) return null;
  return [...lines, { id, itemId: `custom:${id}`, customName: cleanName, ...(cleanNote ? { customNote: cleanNote } : {}), mode, value, qty }];
}
/** Changes a line's quantity by delta; at zero the line is removed. */
export const changeLineQty = (lines: StoreLine[], lineId: string, delta: 1 | -1): StoreLine[] =>
  lines.flatMap((l) => l.id !== lineId ? [l] : l.qty + delta <= 0 ? [] : [{ ...l, qty: Math.min(MAX_LINE_QTY, l.qty + delta) }]);
/** Adds an optional preparation note to a menu line, keeping it on that item in the order. */
export const setLineNote = (lines: StoreLine[], lineId: string, note: string): StoreLine[] => {
  const cleanNote = note.replace(/[\r\n]+/g, ' ').slice(0, 160);
  return lines.map((line) => line.id !== lineId ? line : { ...line, customNote: cleanNote });
};
/** One order line as written in the request, so the store, the admin, the driver and the receipt all read the same words. */
export const orderLineText = (name: string, line: Pick<StoreLine, 'mode' | 'value' | 'qty'>) =>
  line.mode === 'request' ? `• طلب خاص: ${name}` : line.mode === 'amount' ? `• ${line.qty} × ${name} — بمبلغ ${writtenMoney(line.value)}` : line.mode === 'weight' ? `• ${line.qty} × ${name} — بالوزن ${weightLabel(line.value)}` : `• ${line.qty} × ${name} — ${writtenMoney(line.value)}${line.qty > 1 ? ' للوحدة' : ''}`;
/** Lines written at the top of the order request: each selection, then each gift the person earned. */
export function buildOrderBlock(store: Store, lines: StoreLine[], now: Date = new Date()): { text: string; count: number; gifts: StoreOffer[] } {
  const out: string[] = [];
  const kept: StoreLine[] = []; // sold-out items drop out, and so does any gift that depended on them
  for (const line of lines) {
    const item = itemOf(store, line.itemId);
    const name = line.customName ?? item?.name;
    if (name && line.qty > 0 && line.value > 0 && (!item || !isSoldOut(item, now))) {
      out.push(`${orderLineText(name, line)}${line.customNote ? ` — ملاحظة: ${line.customNote}` : ''}`);
      kept.push(line);
    }
  }
  const gifts = earnedOffers(store, qtyByItem(kept), now);
  for (const offer of gifts) out.push(`• ${offer.emoji} ${offer.reward} (عرض: ${offerTitle(store, offer)})`);
  return { text: out.length ? `${out.join('\n')}\n` : '', count: linesCount(kept), gifts };
}
/** A fixed-price item as the order block was written with it. */
export type PricedLine = { itemId: string; name: string; value: number };
export type PriceChange = { name: string; from: number; to: number };
/** The fixed-price lines of a basket, as remembered beside the order block. */
export function pricedLines(store: Store, lines: StoreLine[], now: Date = new Date()): PricedLine[] {
  const seen = new Set<string>(); const out: PricedLine[] = [];
  for (const line of lines) {
    const item = itemOf(store, line.itemId);
    if (line.mode !== 'fixed' || line.customName || !item || line.qty <= 0 || line.value <= 0 || isSoldOut(item, now)) continue;
    const key = `${line.itemId}:${line.value}`;
    if (!seen.has(key)) { seen.add(key); out.push({ itemId: line.itemId, name: item.name, value: line.value }); }
  }
  return out;
}
/** Basket lines whose item now costs something else, with the lines brought to today's price. */
export function repriceLines(store: Store, lines: StoreLine[]): { lines: StoreLine[]; changes: PriceChange[] } {
  const changes: PriceChange[] = [];
  const next = lines.map((line) => {
    if (line.mode !== 'fixed' || line.customName) return line;
    const item = itemOf(store, line.itemId); const price = item?.fixedPriceMinor;
    if (!item || price == null || price <= 0 || price === line.value) return line;
    if (!changes.some((change) => change.name === item.name && change.from === line.value)) changes.push({ name: item.name, from: line.value, to: price });
    return { ...line, value: price };
  });
  return { lines: changes.length ? next : lines, changes };
}
/**
 * An order block written earlier, brought to today's prices: `current` is what each item costs now (missing = unknown,
 * left alone). Only the price written after the item's own name is replaced, nothing the customer typed.
 */
export function repriceOrderBlock(block: string, priced: PricedLine[], current: Map<string, number | null>): { block: string; priced: PricedLine[]; changes: PriceChange[] } {
  const changes: PriceChange[] = []; let text = orderTextInPounds(block);
  const next = priced.map((line) => {
    const price = current.get(line.itemId);
    if (price == null || price <= 0 || price === line.value) return line;
    const old = `× ${line.name} — ${writtenMoney(line.value)}`;
    if (!text.includes(old)) return line;
    text = text.split(old).join(`× ${line.name} — ${writtenMoney(price)}`);
    changes.push({ name: line.name, from: line.value, to: price });
    return { ...line, value: price };
  });
  return { block: changes.length ? text : block, priced: next, changes };
}
/** What the customer is told about prices that moved. */
export const priceChangeNotice = (changes: PriceChange[], tail: string) => `${changes.map((change) => `سعر ${change.name} تغيّر من ${amountLabel(change.from)} لـ ${amountLabel(change.to)}`).join('، ')}. ${tail}`;
export type OrderTextItem = { qty: string; name: string; detail: string; note: string };
/** A price as the basket writes it after an item's name: pounds, then «ل.س جديدة». */
const PRICE_DETAIL = /^(?:بمبلغ )?[\d,.]+ ل\.س جديدة(?: للوحدة)?$/;
/** Reads an order request back into its item lines (as buildOrderBlock wrote them) and whatever the customer typed around them. */
export function parseOrderText(body: string): { items: OrderTextItem[]; extra: string } {
  const items: OrderTextItem[] = [];
  const extra: string[] = [];
  // Prices written before the pound lost two zeros are read in today's pounds, like everything else on the screen.
  for (const raw of orderTextInPounds(body).split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    if (!line.startsWith('•')) { extra.push(line); continue; }
    let text = line.replace(/^•\s*/, '');
    let note = '';
    const noteAt = text.indexOf(' — ملاحظة: ');
    if (noteAt >= 0) { note = text.slice(noteAt + ' — ملاحظة: '.length).trim(); text = text.slice(0, noteAt).trim(); }
    const match = /^(\d+)\s*×\s*(.+?)(?:\s+—\s+(.+))?$/.exec(text);
    let detail = match?.[3] ?? '';
    // Words the customer typed after a price («400 ل.س بدون شوكولا») are a note on that item: the price stays a price
    // (it used to stop counting in the total), as long as the line is not one of the forms the basket itself writes.
    if (match && !note && !PRICE_DETAIL.test(detail) && !/\(الإجمالي [\d,.]+ ل\.س جديدة\)$/.test(detail)) {
      const typed = /^((?:بمبلغ )?[\d,.]+ ل\.س جديدة(?: للوحدة)?)\s+(\S.*)$/.exec(detail);
      if (typed) { detail = typed[1]; note = typed[2].replace(/^[—\-–:،,]\s*/, '').trim(); }
    }
    items.push(match ? { qty: match[1], name: match[2], detail, note } : { qty: '', name: text, detail: '', note });
  }
  return { items, extra: extra.join('\n') };
}
/** A line's detail as shown in a list: orders written before carried a per-line total, which the list's own total replaces, and said «للوحدة» even for a single piece. */
export const lineDetailLabel = (detail: string, qty?: string) => { const text = detail.replace(/\s*\(الإجمالي [\d,.]+ ل\.س(?: جديدة)?\)$/, '').replace(/ ل\.س جديدة/, ' ل.س'); return qty === '1' ? text.replace(/ للوحدة$/, '') : text; };
/** What the priced lines of an order add up to, as a stored amount. `complete` is false while some line still gets its price at the shop; null when no line carries a price. */
export function orderTextTotal(items: OrderTextItem[]): { total: number; complete: boolean } | null {
  const amount = (text: string) => writtenPriceMinor(`${text} ل.س جديدة`) ?? NaN;
  let total = 0;
  let priced = 0;
  let open = 0;
  for (const item of items) {
    const lineTotal = /\(الإجمالي ([\d,.]+) ل\.س جديدة\)$/.exec(item.detail); // how fixed-price lines were written before
    const each = /^(?:بمبلغ )?([\d,.]+) ل\.س جديدة(?: للوحدة)?$/.exec(item.detail);
    const value = lineTotal ? amount(lineTotal[1]) : each ? amount(each[1]) * Number(item.qty || 1) : NaN;
    if (Number.isSafeInteger(value) && value > 0) { total += value; priced += 1; }
    else if (item.qty || !/\(عرض: /.test(item.name)) open += 1; // a gift line is free, it is not waiting for a price
  }
  return priced ? { total, complete: !open } : null;
}
/** Removes a block written by buildOrderBlock when it is still the start of the text. */
export const stripOrderBlock = (request: string, block: string) => block && request.startsWith(block) ? request.slice(block.length) : request;

// ---------- Search ----------
const TASHKEEL = /[ً-ْٰـ]/g;
export const normalizeArabic = (text: string) => text.replace(TASHKEEL, '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').toLowerCase().trim();
/** itemMatches: stores the server found an item in (menus are not all on the phone). */
export function filterStores(stores: Store[], kind: StoreKind | 'all', query: string, itemMatches?: ReadonlySet<string>): Store[] {
  const q = normalizeArabic(query);
  return stores.filter((store) => (kind === 'all' || store.kind === kind) && (!q || itemMatches?.has(store.id) || normalizeArabic([store.name, kindLabel(store.kind), store.area, ...store.tags, ...store.items.map((i) => i.name)].join(' ')).includes(q)));
}
/** A database ILIKE pattern for a search word that matches the spelling variants normalizeArabic folds (ا/أ/إ/آ, ي/ى, ه/ة). */
export function arabicLikePattern(query: string): string | null {
  const q = normalizeArabic(query).replace(/[%_*\\,()]/g, ' ').replace(/\s+/g, ' ').trim();
  if (q.length < 2) return null;
  return `%${q.replace(/[ايه]/g, '_')}%`;
}

// ---------- Rows from the database ----------
export type ItemRow = { id: string; category: string; name: string; unit: string; description: string | null; emoji: string; image_path?: string | null; sort_order: number; sold_out_until?: string | null; fixed_price_minor?: number | null; offer_price_minor?: number | null; created_at?: string };
type OfferRow = { id: string; item_id: string; need: number; reward: string; emoji: string; ends_at: string | null; created_at?: string; store_items?: { name: string; emoji: string; image_path?: string | null; sold_out_until?: string | null } | null };
export type StoreRow = { id: string; name: string; kind: string; area: string; open_hour: number; close_hour: number; tags: string[] | null; icon: string; tone: string; logo_path?: string | null; cover_path?: string | null; paused_until?: string | null; sort_order?: number; created_at?: string; store_items?: ItemRow[] | null; store_offers?: OfferRow[] | null };
const KIND_KEYS = new Set<string>(STORE_KINDS.map((k) => k.key));
const ICON_KEYS = new Set<string>(STORE_ICONS.map((i) => i.key));
export function mapStoreRows(rows: StoreRow[], logoUrl: (path: string) => string = () => '', itemImageUrl: (path: string) => string = () => '', coverUrl: (path: string) => string = () => ''): Store[] {
  return rows.map((row) => ({
    pausedUntil: row.paused_until ?? null,
    logoUri: row.logo_path ? logoUrl(row.logo_path) || null : null,
    coverUri: row.cover_path ? coverUrl(row.cover_path) || null : null,
    id: row.id, name: row.name, area: row.area, openHour: row.open_hour, closeHour: row.close_hour, tags: row.tags ?? [],
    kind: (KIND_KEYS.has(row.kind) ? row.kind : 'other') as StoreKind,
    icon: (ICON_KEYS.has(row.icon) ? row.icon : 'storefront') as StoreIcon,
    tone: (STORE_TONES as string[]).includes(row.tone) ? (row.tone as StoreTone) : 'lime',
    items: mapItemRows(row.store_items ?? [], itemImageUrl, row.name),
    offers: [...(row.store_offers ?? [])].sort((a, b) => (b.created_at ?? '').localeCompare(a.created_at ?? ''))
      .map((o) => ({ id: o.id, itemId: o.item_id, need: o.need, reward: o.reward, emoji: o.emoji, endsAt: o.ends_at,
        ...(o.store_items && typeof o.store_items.name === 'string' ? { item: { name: o.store_items.name, emoji: o.store_items.emoji, imageUri: o.store_items.image_path ? itemImageUrl(o.store_items.image_path) || null : null, soldOutUntil: o.store_items.sold_out_until ?? null } } : null) })),
  }));
}
/** The price to pay and, while an offer is on, the usual price beside it. An offer that is not below the usual price is ignored. */
export function itemPrices(usual: number | null, offer: number | null): { fixedPriceMinor: number | null; oldPriceMinor: number | null } {
  const on = usual != null && offer != null && offer > 0 && offer < usual;
  return { fixedPriceMinor: on ? offer : usual, oldPriceMinor: on ? usual : null };
}
// Small bundled menu thumbnails keep the 21-item Al-Zein menu clear even on a slow connection.
// A store-uploaded image always takes priority; these are the fallback photos for this menu.
const LOCAL_ITEM_IMAGES: Record<string, number> = {
  'وجبة مارينا': require('../../assets/items/zen-marina.webp'),
  'رز': require('../../assets/items/zad-alkhair/rice.webp'),
  'زيت': require('../../assets/items/zad-alkhair/oil.webp'),
  'سكر': require('../../assets/items/zad-alkhair/sugar.webp'),
  'شاي': require('../../assets/items/zad-alkhair/tea.webp'),
  'معلبات': require('../../assets/items/zad-alkhair/canned.webp'),
  'طحين': require('../../assets/items/zad-alkhair/flour.webp'),
  'معكرونة': require('../../assets/items/zad-alkhair/pasta.webp'),
  'موالح': require('../../assets/items/zad-alkhair/salty-snacks.webp'),
  'سمن': require('../../assets/items/zad-alkhair/ghee.webp'),
  'عسل': require('../../assets/items/zad-alkhair/honey.webp'),
  'منظفات': require('../../assets/items/zad-alkhair/cleaners.webp'),
  'وجبة شاورما عربي': require('../../assets/items/zen-shawarma-arabic.webp'),
  'سندويش شاورما': require('../../assets/items/zen-shawarma-sandwich.webp'),
  'خرطوش شاورما': require('../../assets/items/zen-shawarma-wrap.webp'),
  'كيلو شاورما فرط': require('../../assets/items/zen-shawarma-kilo.webp'),
  'وجبة كريسبي': require('../../assets/items/zen-crispy-meal.webp'),
  'كيلو الكريسبي': require('../../assets/items/zen-crispy-kilo.webp'),
  'فروج مشوي': require('../../assets/items/zen-grilled-whole.webp'),
  'نص مشوي': require('../../assets/items/zen-grilled-half.webp'),
  'فروج بروستد': require('../../assets/items/zen-broasted-whole.webp'),
  'نص بروستد': require('../../assets/items/zen-broasted-half.webp'),
  'سندويش بطاطا': require('../../assets/items/zen-potato-sandwich.webp'),
  'صحن بطاطا': require('../../assets/items/zen-fries-plate.webp'),
  'خبز سياحي': require('../../assets/items/zen-tourist-bread.webp'),
  'كولا ماستر عائلي': require('../../assets/items/zen-master-family.webp'),
  'كولا ماستر 1 لتر': require('../../assets/items/zen-master-1l.webp'),
  'كولا ماستر صغير': require('../../assets/items/zen-master-small.webp'),
  'كيلو المايونيز': require('../../assets/items/zen-mayo.webp'),
  'كيلو المخلل': require('../../assets/items/zen-pickles.webp'),
  'كيلو الكاتشب': require('../../assets/items/zen-ketchup.webp'),
  'كيلو دبس رمان': require('../../assets/items/zen-pomegranate-molasses.webp'),
};
const STORE_ITEM_IMAGES: Record<string, Record<string, number>> = {
  'مأكولات خليفة': {
    'كولا': require('../../assets/items/khalife/cola.webp'),
    'كيلو الشاورما': require('../../assets/items/khalife/shawarma-kilo.webp'),
    'فروج مشوي': require('../../assets/items/khalife/grilled-chicken.webp'),
    'كيلو كريسبي': require('../../assets/items/khalife/crispy-kilo.webp'),
    'وجبة شاورما': require('../../assets/items/khalife/shawarma-meal.webp'),
    'وجبة شاورما دبل': require('../../assets/items/khalife/shawarma-double.webp'),
    'وجبة كريسبي (3 قطع)': require('../../assets/items/khalife/crispy-meal-3.webp'),
    'وجبة كريسبي (4 قطع)': require('../../assets/items/khalife/crispy-meal-4.webp'),
    'وجبة ماريا': require('../../assets/items/khalife/maria-meal.webp'),
    'وجبة بروستد': require('../../assets/items/khalife/broasted-meal.webp'),
    'فروج بروستد': require('../../assets/items/khalife/broasted-chicken.webp'),
    'سندويشة شاورما صغيرة': require('../../assets/items/khalife/shawarma-small.webp'),
    'سندويشة شاورما وسط': require('../../assets/items/khalife/shawarma-medium.webp'),
    'سندويشة شاورما كبيرة': require('../../assets/items/khalife/shawarma-large.webp'),
    'سندويشة شاورما 200 غ': require('../../assets/items/khalife/shawarma-200g.webp'),
    'سندويشة كرسبي 3 قطع': require('../../assets/items/khalife/crispy-sandwich-3.webp'),
    'سندويشة كرسبي 4 قطع': require('../../assets/items/khalife/crispy-sandwich-4.webp'),
    'سندويشة بطاطا': require('../../assets/items/khalife/fries-sandwich.webp'),
    'صحن البطاطا صغير': require('../../assets/items/khalife/fries-small.webp'),
    'صحن البطاطا الكبير': require('../../assets/items/khalife/fries-large.webp'),
    'خرطوشة': require('../../assets/items/khalife/fries-cartridge.webp'),
  },
};
/** Bundled fallback photo for a known menu item, shared by customer and shop-owner views. */
export const localItemImage = (name: string, storeName?: string): number | null => STORE_ITEM_IMAGES[storeName ?? '']?.[name] ?? LOCAL_ITEM_IMAGES[name] ?? null;
export function mapItemRows(rows: ItemRow[], itemImageUrl: (path: string) => string = () => '', storeName?: string): StoreItem[] {
  return [...rows].sort((a, b) => a.sort_order - b.sort_order || (a.created_at ?? '').localeCompare(b.created_at ?? ''))
    .map((i) => ({ id: i.id, category: i.category, name: i.name, unit: i.unit, description: i.description, emoji: i.emoji, imageUri: i.image_path ? itemImageUrl(i.image_path) || null : null, imageSource: i.image_path ? null : localItemImage(i.name, storeName), sortOrder: i.sort_order, soldOutUntil: i.sold_out_until ?? null, ...itemPrices(i.fixed_price_minor ?? null, i.offer_price_minor ?? null) }));
}
/** Items grouped by category, keeping the order the admin gave them. */
export function groupItems(items: StoreItem[]): { category: string; items: StoreItem[] }[] {
  const groups: { category: string; items: StoreItem[] }[] = [];
  for (const item of items) { const group = groups.find((g) => g.category === item.category); if (group) group.items.push(item); else groups.push({ category: item.category, items: [item] }); }
  return groups;
}

// ---------- Pausing a store (administrators) ----------
/** When a «pause» ends: an hour from now, or tomorrow at 7 am Damascus time. */
export function pauseUntil(kind: 'hour' | 'tomorrow', now: Date = new Date()): string {
  if (kind === 'hour') return new Date(now.getTime() + 60 * 60 * 1000).toISOString();
  const OFFSET = 3 * 60 * 60 * 1000; // Syria has used UTC+3 year-round since 2022
  const local = new Date(now.getTime() + OFFSET);
  return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + 1, 7) - OFFSET).toISOString();
}
/** «قبل 5 دقائق» style label for how long ago something happened. */
export function agoLabel(iso: string, now: Date = new Date()): string {
  const minutes = Math.floor((now.getTime() - Date.parse(iso)) / 60000);
  if (!Number.isFinite(minutes) || minutes < 1) return 'هلأ';
  if (minutes < 60) return minutes === 1 ? 'قبل دقيقة' : minutes === 2 ? 'قبل دقيقتين' : minutes <= 10 ? `قبل ${minutes} دقائق` : `قبل ${minutes} دقيقة`;
  const hours = Math.floor(minutes / 60);
  return hours === 1 ? 'قبل ساعة' : hours === 2 ? 'قبل ساعتين' : hours <= 10 ? `قبل ${hours} ساعات` : `قبل ${hours} ساعة`;
}
