import assert from 'node:assert/strict';
import { loadTs } from './load-ts.mjs';

globalThis.require = () => 0; // stores.ts also lists pictures with require(); the checks here do not need them
const m = await loadTs('../src/lib/stores.ts');

// Damascus is UTC+3: 09:00 UTC = 12:00 local.
const at = (utcHour, min = 0) => new Date(Date.UTC(2026, 11, 6, utcHour, min));
assert.equal(m.damascusHour(at(9)), 12);
assert.equal(m.damascusHour(at(21)), 0, '21:00 UTC is midnight in Damascus');
assert.equal(m.damascusHour(at(20, 59)), 23);

// ---------- hour labels ----------
assert.equal(m.formatHour(0), '12 ل'); assert.equal(m.formatHour(9), '9 ص'); assert.equal(m.formatHour(12), '12 ظ');
assert.equal(m.formatHour(13), '1 م'); assert.equal(m.formatHour(22), '10 م');
assert.equal(m.HOUR_OPTIONS.length, 24);
assert.equal(m.hoursLabel({ openHour: 9, closeHour: 22 }), '9 ص - 10 م');
assert.equal(m.hoursLabel({ openHour: 0, closeHour: 0 }), 'طول اليوم');
assert.equal(m.opensLabel({ openHour: 6 }), 'يفتح 6 ص');

// ---------- open now ----------
const day = { openHour: 9, closeHour: 22 };
assert.equal(m.isOpenNow(day, at(6)), true, '09:00 local');
assert.equal(m.isOpenNow(day, at(5, 59)), false, '08:59 local');
assert.equal(m.isOpenNow(day, at(18, 59)), true, '21:59 local');
assert.equal(m.isOpenNow(day, at(19)), false, '22:00 local is closed');
const late = { openHour: 12, closeHour: 1 };            // 12:00 -> 01:00 next day
assert.equal(m.isOpenNow(late, at(9)), true); assert.equal(m.isOpenNow(late, at(21)), true, 'midnight');
assert.equal(m.isOpenNow(late, at(22)), false, '01:00 local'); assert.equal(m.isOpenNow(late, at(3)), false, '06:00 local');
const midnight = { openHour: 12, closeHour: 0 };       // closes at midnight
assert.equal(m.isOpenNow(midnight, at(20)), true, '23:00'); assert.equal(m.isOpenNow(midnight, at(21)), false, '00:00');
assert.equal(m.isOpenNow({ openHour: 5, closeHour: 5 }, at(0)), true, 'same hour = all day');

// ---------- a small catalogue ----------
const store = {
  id: 's1', name: 'بزورية الرفاعي', kind: 'bazouriya', area: 'الميدان · دمشق', openHour: 9, closeHour: 22, tags: ['سمنة', 'مكسرات'], icon: 'storefront', tone: 'lime',
  items: [
    { id: 'i1', category: 'سمنة وزيوت', name: 'سمنة عربية', unit: 'علبة', description: null, emoji: '🧈', sortOrder: 0, soldOutUntil: null },
    { id: 'i2', category: 'سمنة وزيوت', name: 'زيت زيتون', unit: 'صفيحة', description: 'بكر', emoji: '🫒', sortOrder: 1, soldOutUntil: null },
    { id: 'i3', category: 'مكسرات', name: 'لوز', unit: 'كيلو', description: null, emoji: '🥜', sortOrder: 2, soldOutUntil: null },
  ],
  offers: [
    { id: 'o1', itemId: 'i1', need: 2, reward: 'هدية', emoji: '🎁', endsAt: null },
    { id: 'o2', itemId: 'i2', need: 1, reward: 'ربع كيلو بزر هدية', emoji: '🌻', endsAt: new Date(Date.now() + 2 * 86400000).toISOString() },
    { id: 'o3', itemId: 'i3', need: 3, reward: 'منتهي', emoji: '🥜', endsAt: new Date(Date.now() - 1000).toISOString() },
  ],
};
const now = new Date();

// expiry
assert.deepEqual(m.activeOffers(store, now).map((o) => o.id), ['o1', 'o2'], 'expired offers are hidden');
assert.equal(m.untilLabel(null, now), 'بدون تاريخ انتهاء');
assert.equal(m.untilLabel(new Date(now.getTime() - 1).toISOString(), now), 'انتهى');
assert.equal(m.untilLabel(new Date(now.getTime() + 3600e3).toISOString(), now), 'ينتهي اليوم');
assert.equal(m.untilLabel(new Date(now.getTime() + 1.5 * 86400e3).toISOString(), now), 'ينتهي بكرا');
assert.equal(m.untilLabel(new Date(now.getTime() + 5 * 86400e3 - 1000).toISOString(), now), 'ينتهي بعد 5 أيام');
assert.equal(m.untilLabel(new Date(now.getTime() + 14 * 86400e3 - 1000).toISOString(), now), 'ينتهي بعد 14 يوم');

// titles and progress
assert.equal(m.offerTitle(store, store.offers[0]), 'اطلب 2 × سمنة عربية وخد هدية');
assert.equal(m.offerTitle(store, store.offers[1]), 'اطلب زيت زيتون وخد ربع كيلو بزر هدية');
assert.deepEqual(m.offerProgress(store.offers[0], {}), { have: 0, need: 2, earned: false, left: 2 });
assert.deepEqual(m.offerProgress(store.offers[0], { i1: 1 }), { have: 1, need: 2, earned: false, left: 1 });
assert.equal(m.offerProgress(store.offers[0], { i1: 2 }).earned, true);
assert.equal(m.offerProgress(store.offers[0], { i1: 5 }).left, 0);

// the line under an item
const item1 = store.items[0];
assert.equal(m.perkText(item1, store.offers[0], {}).text, '🎁 اشتري 2 وخد هدية');
assert.equal(m.perkText(item1, store.offers[0], { i1: 1 }).text, 'ناقصك 1 علبة لتاخد هدية');
assert.deepEqual(m.perkText(item1, store.offers[0], { i1: 2 }), { text: '✓ حصلت على هدية 🎁', earned: true });

// earned offers ignore expired ones even if the quantity matches
assert.deepEqual(m.earnedOffers(store, { i3: 9 }, now).map((o) => o.id), [], 'expired offer never earns');
assert.deepEqual(m.earnedOffers(store, { i1: 2, i2: 1 }, now).map((o) => o.id).sort(), ['o1', 'o2']);

// ---------- the order text ----------
const L = (id, itemId, mode, value, qty) => ({ id, itemId, mode, value, qty });
const none = m.buildOrderBlock(store, [], now); assert.equal(none.text, ''); assert.equal(none.count, 0);
const one = m.buildOrderBlock(store, [L('a', 'i1', 'amount', 50000, 1)], now);
assert.equal(one.text, '• 1 × سمنة عربية — بمبلغ 500 ل.س جديدة\n'); assert.equal(one.gifts.length, 0);
const full = m.buildOrderBlock(store, [L('a', 'i1', 'amount', 25000, 1), L('b', 'i1', 'weight', 500, 1), L('c', 'i3', 'weight', 1000, 2)], now);
assert.equal(full.text, '• 1 × سمنة عربية — بمبلغ 250 ل.س جديدة\n• 1 × سمنة عربية — بالوزن 500 غ\n• 2 × لوز — بالوزن 1 كغ\n• 🎁 هدية (عرض: اطلب 2 × سمنة عربية وخد هدية)\n');
assert.equal(full.count, 4); assert.equal(full.gifts.length, 1, 'quantities of different selections of one item add up for offers');
assert.equal(m.buildOrderBlock(store, [L('z', 'i1', 'amount', 5000, 0), L('y', 'ghost', 'weight', 250, 4), L('x', 'i1', 'weight', 0, 1)], now).text, '', 'zero quantities, zero values and unknown items are ignored');
// selections: merge, edit, remove, validation
let ls = m.addLine([], 'i1', 'weight', 500, 1, 'a'); ls = m.addLine(ls, 'i1', 'weight', 500, 2, 'b'); ls = m.addLine(ls, 'i1', 'amount', 500, 1, 'c');
assert.deepEqual(ls.map((l) => [l.mode, l.value, l.qty]), [['weight', 500, 3], ['amount', 500, 1]], 'same item+mode+value merges; a different mode stays separate');
assert.equal(m.addLine([], 'i1', 'weight', 0, 1, 'a'), null); assert.equal(m.addLine([], 'i1', 'amount', 50000, 0, 'a'), null);
assert.equal(m.addLine([], 'i1', 'weight', 1.5, 1, 'a'), null); assert.equal(m.addLine([], 'i1', 'weight', m.MAX_WEIGHT_GRAMS + 1, 1, 'a'), null);
assert.deepEqual(m.changeLineQty(ls, 'a', -1).map((l) => l.qty), [2, 1]); assert.deepEqual(m.changeLineQty(ls, 'c', -1).map((l) => l.id), ['a'], 'quantity 0 removes the line');
assert.equal(m.changeLineQty([m.addLine([], 'i1', 'weight', 250, 50, 'q')[0]], 'q', 1)[0].qty, m.MAX_LINE_QTY);
assert.deepEqual(m.qtyByItem(ls), { i1: 4 }); assert.equal(m.linesCount(ls), 4);
assert.equal(m.requestedAmount([L('a', 'i1', 'amount', 25000, 2), L('b', 'i1', 'weight', 500, 3)]), 50000, 'weight lines are never priced');
assert.equal(m.weightLabel(250), '250 غ'); assert.equal(m.weightLabel(1000), '1 كغ'); assert.equal(m.weightLabel(1500), '1.5 كغ'); assert.equal(m.weightWords(500), 'نص كيلو'); assert.equal(m.weightWords(750), '750 غ');
// what is stored is hundredths of a pound (one hundredth = one pound of the money used before 2026)
assert.equal(m.amountLabel(100000), '1,000 ل.س'); assert.equal(m.amountLabel(500), '5 ل.س'); assert.equal(m.amountLabel(3333), '33.33 ل.س'); assert.equal(m.amountLabel(115000), '1,150 ل.س');
assert.equal(m.parseWhole('٥٠٠٠٠', 1e6), 50000); assert.equal(m.parseWhole('12ab', 1e6), 12); assert.equal(m.parseWhole('', 1e6), null); assert.equal(m.parseWhole('0', 1e6), null); assert.equal(m.parseWhole('9999999', 1e6), null);
assert.equal(m.stripOrderBlock(full.text + 'ربطة خبز', full.text), 'ربطة خبز');
assert.equal(m.stripOrderBlock('كتبت شي ثاني', full.text), 'كتبت شي ثاني', 'a block that is no longer at the start stays untouched');
assert.equal(m.stripOrderBlock('abc', ''), 'abc');

// ---------- search ----------
const stores = [store, { ...store, id: 's2', name: 'مأكولات خلفية', kind: 'restaurant', area: 'باب توما', tags: ['شورما'], items: [{ id: 'k1', category: 'شورما', name: 'ساندويش شورما', unit: 'ساندويش', description: null, emoji: '🌯', sortOrder: 0, soldOutUntil: null }], offers: [] }];
assert.equal(m.filterStores(stores, 'all', '').length, 2);
assert.deepEqual(m.filterStores(stores, 'restaurant', '').map((s) => s.id), ['s2']);
assert.deepEqual(m.filterStores(stores, 'all', 'شورما').map((s) => s.id), ['s2'], 'matches tags and item names');
assert.deepEqual(m.filterStores(stores, 'all', 'لَوز').map((s) => s.id), ['s1'], 'diacritics are ignored');
assert.deepEqual(m.filterStores(stores, 'all', 'سمنه').map((s) => s.id), ['s1'], 'ة and ه are treated the same');
assert.equal(m.filterStores(stores, 'bakery', '').length, 0);
assert.equal(m.filterStores(stores, 'all', 'لا يوجد').length, 0);
// menus are loaded per store: a store the server found the item in counts even without its menu on the phone
assert.deepEqual(m.filterStores(stores, 'all', 'زعتر', new Set(['s2'])).map((s) => s.id), ['s2'], 'server item matches count');
assert.deepEqual(m.filterStores(stores, 'restaurant', 'زعتر', new Set(['s1'])).map((s) => s.id), [], 'the kind filter still applies');
assert.equal(m.arabicLikePattern('ا'), null, 'one letter does not search');
assert.equal(m.arabicLikePattern('  '), null);
assert.equal(m.arabicLikePattern('سمنة'), '%سمن_%', 'ة/ه match either spelling');
assert.equal(m.arabicLikePattern('أرز'), '%_رز%', 'every alef form matches');
assert.equal(m.arabicLikePattern('50%_off'), '%50 off%', 'wildcards typed by the person are not wildcards');
const items = m.mapItemRows([{ id: 'b', category: 'c', name: 'ب', unit: 'u', description: null, emoji: 'e', sort_order: 2 }, { id: 'a', category: 'c', name: 'أ', unit: 'u', description: null, emoji: 'e', sort_order: 1, image_path: 'x.jpg' }], (path) => `https://cdn/${path}`);
assert.deepEqual(items.map((i) => i.id), ['a', 'b'], 'menu rows keep the admin order');
assert.equal(items[0].imageUri, 'https://cdn/x.jpg');

// ---------- database rows ----------
const mapped = m.mapStoreRows([{ id: 'x', name: 'محل', kind: 'weird', area: 'دمشق', open_hour: 8, close_hour: 20, tags: null, icon: 'rocket', tone: 'pink',
  store_items: [{ id: 'b', category: 'ب', name: 'ثاني', unit: 'قطعة', description: null, emoji: '🍎', sort_order: 2 }, { id: 'a', category: 'أ', name: 'أول', unit: 'قطعة', description: null, emoji: '🍌', sort_order: 1 }],
  store_offers: [{ id: 'o', item_id: 'a', need: 2, reward: 'هدية', emoji: '🎁', ends_at: null }] }]);
assert.equal(mapped[0].kind, 'other'); assert.equal(mapped[0].icon, 'storefront'); assert.equal(mapped[0].tone, 'lime'); assert.deepEqual(mapped[0].tags, []);
assert.deepEqual(mapped[0].items.map((i) => i.id), ['a', 'b'], 'items follow sort_order');
assert.equal(mapped[0].offers[0].itemId, 'a'); assert.equal(m.mapStoreRows([{ id: 'y', name: 'ن', kind: 'bakery', area: 'ا', open_hour: 1, close_hour: 2, tags: ['خبز'], icon: 'icecream', tone: 'mint' }])[0].items.length, 0, 'missing relations are empty');
assert.deepEqual(m.groupItems(mapped[0].items).map((g) => g.category), ['أ', 'ب']);
assert.deepEqual(m.groupItems(store.items).map((g) => [g.category, g.items.length]), [['سمنة وزيوت', 2], ['مكسرات', 1]]);

// ---------- owner pause + sold-out ----------
const pausedStore = { ...day, pausedUntil: new Date(at(8).getTime() + 2 * 60 * 60 * 1000).toISOString() }; // paused until 10:00 UTC = 13:00 local
assert.equal(m.isPaused(pausedStore, at(9)), true); assert.equal(m.isPaused(pausedStore, at(10)), false, 'pause ended');
assert.equal(m.isPaused({ pausedUntil: null }, at(9)), false);
assert.equal(m.acceptsOrders(pausedStore, at(9)), false, 'paused blocks ordering inside opening hours');
assert.equal(m.acceptsOrders({ ...day, pausedUntil: null }, at(9)), true); assert.equal(m.acceptsOrders({ ...day, pausedUntil: null }, at(5)), false, 'closed hours still block');
assert.equal(m.pauseEndLabel(pausedStore.pausedUntil, at(8)), 'لحدود 1 م', 'same day');
assert.equal(m.pauseEndLabel('2026-12-07T05:00:00Z', at(8)), 'لبكرا 8 ص', 'next morning 08:00 local');
assert.equal(m.pauseEndLabel(null, at(8)), '');
const gone = { soldOutUntil: '2026-12-07T02:00:00Z' };
assert.equal(m.isSoldOut(gone, at(8)), true); assert.equal(m.isSoldOut(gone, new Date('2026-12-07T02:00:01Z')), false, 'back at 5am Damascus'); assert.equal(m.isSoldOut({ soldOutUntil: null }, at(8)), false);
const withOut = { ...store, items: store.items.map((i, k) => k === 0 ? { ...i, soldOutUntil: gone.soldOutUntil } : i) };
assert.ok(!m.buildOrderBlock(withOut, [L('a', 'i1', 'weight', 500, 2), L('b', 'i2', 'amount', 50000, 1)], at(8)).text.includes('سمنة عربية'), 'sold-out items never reach the order text');
assert.ok(m.buildOrderBlock(withOut, [L('a', 'i1', 'weight', 500, 2), L('b', 'i2', 'amount', 50000, 1)], at(8)).text.includes('زيت زيتون'));
const rows = m.mapStoreRows([{ id: 'p', name: 'م', kind: 'bakery', area: 'ا', open_hour: 1, close_hour: 2, tags: [], icon: 'storefront', tone: 'lime', paused_until: '2026-12-07T05:00:00Z', store_items: [{ id: 'z', category: 'ج', name: 'خ', unit: 'ق', description: null, emoji: '🍞', sort_order: 0, sold_out_until: '2026-12-07T02:00:00Z' }], store_offers: [] }]);
assert.equal(rows[0].pausedUntil, '2026-12-07T05:00:00Z'); assert.equal(rows[0].items[0].soldOutUntil, '2026-12-07T02:00:00Z');
// The admin's wide cover photo: a URL when there is one, null otherwise (the drawn cover stays).
const covered = m.mapStoreRows([{ id: 'c', name: 'م', kind: 'bakery', area: 'ا', open_hour: 1, close_hour: 2, tags: [], icon: 'storefront', tone: 'lime', cover_path: 'c/x.jpg' }, { id: 'd', name: 'ن', kind: 'bakery', area: 'ا', open_hour: 1, close_hour: 2, tags: [], icon: 'storefront', tone: 'lime' }], () => '', () => '', (path) => `https://img/${path}`);
assert.equal(covered[0].coverUri, 'https://img/c/x.jpg'); assert.equal(covered[1].coverUri, null);

// ---------- owner screens ----------
assert.equal(m.pauseUntil('hour', at(8)), at(9).toISOString());
assert.equal(m.pauseUntil('tomorrow', at(8)), '2026-12-07T04:00:00.000Z', 'tomorrow 07:00 Damascus = 04:00 UTC');
assert.equal(m.pauseUntil('tomorrow', at(22)), '2026-12-08T04:00:00.000Z', '01:00 local already on Dec 7: next morning is Dec 8');
assert.ok(Date.parse(m.pauseUntil('tomorrow', at(8))) - at(8).getTime() < 2 * 24 * 3600 * 1000, 'within the 2-day server limit');
assert.equal(m.agoLabel(at(8, 0).toISOString(), at(8, 0)), 'هلأ'); assert.equal(m.agoLabel(at(8, 0).toISOString(), at(8, 2)), 'قبل دقيقتين');
assert.equal(m.agoLabel(at(8, 0).toISOString(), at(8, 30)), 'قبل 30 دقيقة'); assert.equal(m.agoLabel(at(6, 0).toISOString(), at(8, 5)), 'قبل ساعتين');
assert.equal(m.parseAmount('450'), 45000, 'pounds typed, hundredths stored'); assert.equal(m.parseAmount('٤٬٥٠٠'), 450000, 'Arabic-Indic digits and separators'); assert.equal(m.parseAmount('450', 40000), null, 'over the limit given');
assert.equal(m.parseAmount(''), null); assert.equal(m.parseAmount('abc'), null); assert.equal(m.parseAmount('0'), null); assert.equal(m.parseAmount('99999999'), null, 'over the limit');

{
  const parsed = m.parseOrderText('• 2 × عصير برتقال — 8,000 ل.س للوحدة (الإجمالي 16,000 ل.س) — ملاحظة: بلا سكر\n• طلب خاص: كاسة تلج\n• 1 × تفاح — بالوزن 500 غ\n\nدقّوا الباب');
  assert.equal(parsed.items.length, 3);
  // this text is from before the pound lost two zeros: its prices are read in today's pounds
  assert.deepEqual(parsed.items[0], { qty: '2', name: 'عصير برتقال', detail: '80 ل.س جديدة للوحدة (الإجمالي 160 ل.س جديدة)', note: 'بلا سكر' });
  assert.deepEqual(parsed.items[1], { qty: '', name: 'طلب خاص: كاسة تلج', detail: '', note: '' });
  assert.equal(parsed.items[2].detail, 'بالوزن 500 غ');
  assert.equal(parsed.extra, 'دقّوا الباب', 'what the customer typed after the items');
  assert.deepEqual(m.parseOrderText('ربطة خبز وكيلو بندورة'), { items: [], extra: 'ربطة خبز وكيلو بندورة' }, 'an ordinary order has no item lines');
  assert.deepEqual(m.orderTextTotal(parsed.items), { total: 16000, complete: false }, 'weight and special-request lines are priced at the shop');
  const priced = m.parseOrderText('• 2 × عصير برتقال — 8,000 ل.س للوحدة (الإجمالي 16,000 ل.س)\n• 3 × بزر — بمبلغ 5,000 ل.س — ملاحظة: مملّح\n• 🎁 كاسة عصير (عرض: اشترِ 2 وخود هدية)');
  assert.deepEqual(m.orderTextTotal(priced.items), { total: 31000, complete: true }, 'fixed and by-amount lines add up, a gift does not hold the total open');
  assert.equal(m.orderTextTotal(m.parseOrderText('• 1 × تفاح — بالوزن 500 غ').items), null, 'nothing priced, no total');
  assert.equal(m.orderTextTotal([]), null);
  const built = m.buildOrderBlock(store, [L('a', 'i1', 'fixed', 12500, 3), L('b', 'i1', 'amount', 5000, 2), L('c', 'i1', 'weight', 500, 1)], now);
  assert.deepEqual(m.orderTextTotal(m.parseOrderText(built.text).items), { total: 47500, complete: false }, 'reads back what buildOrderBlock wrote');
  assert.equal(m.lineDetailLabel(parsed.items[0].detail), '80 ل.س للوحدة', 'older orders are listed without the per-line total');
  assert.equal(m.lineDetailLabel('بالوزن 500 غ'), 'بالوزن 500 غ');
  assert.equal(m.lineDetailLabel('250 ل.س جديدة للوحدة (الإجمالي 250 ل.س جديدة)', '1'), '250 ل.س', 'a single piece of an older order shows just its price');
  assert.equal(m.lineDetailLabel('80 ل.س جديدة للوحدة', '2'), '80 ل.س للوحدة');
  assert.equal(m.orderLineText('كوكتيل فواكه', { mode: 'fixed', value: 25000, qty: 1 }), '• 1 × كوكتيل فواكه — 250 ل.س جديدة', 'one unit: the price alone, no line total');
  assert.equal(m.orderLineText('عصير برتقال', { mode: 'fixed', value: 8000, qty: 2 }), '• 2 × عصير برتقال — 80 ل.س جديدة للوحدة', 'several units: the unit price, no line total');
  assert.deepEqual(m.orderTextTotal(m.parseOrderText('• 1 × كوكتيل فواكه — 25,000 ل.س\n• 2 × عصير برتقال — 8,000 ل.س للوحدة — ملاحظة: بلا سكر').items), { total: 41000, complete: true });
}

console.log('stores: all checks passed');
