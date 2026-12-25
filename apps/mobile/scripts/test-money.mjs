// Money: what is stored is hundredths of the Syrian pound (one hundredth = one pound of the money used before 2026).
// People read and type pounds; these checks cover the one file that turns one into the other.
import assert from 'node:assert/strict';
import { loadTs } from './load-ts.mjs';

const m = await loadTs('../src/lib/money.ts');

// ---------- shown ----------
assert.equal(m.poundsText(15000), '150', 'a delivery fee stored as 15,000 is 150 pounds');
assert.equal(m.poundsText(115000), '1,150');
assert.equal(m.poundsText(13000000), '130,000');
assert.equal(m.poundsText(0), '0');
assert.equal(m.poundsText(3333), '33.33', 'a third of a fee keeps its hundredths');
assert.equal(m.poundsText(1050), '10.50', 'always two digits after the point');
assert.equal(m.poundsText(5), '0.05');
assert.equal(m.poundsText(-500000), '-5,000', 'a balance below zero');
assert.equal(m.poundsText(-3333), '-33.33');
assert.equal(m.poundsText(null), '0'); assert.equal(m.poundsText(undefined), '0'); assert.equal(m.poundsText(NaN), '0');
assert.equal(m.moneyText(115000), '1,150 ل.س');
assert.equal(m.writtenMoney(30000), '300 ل.س جديدة');
assert.equal(m.oldPoundsText(115000), '115,000', 'the same amount as people counted it before');

// ---------- typed ----------
assert.equal(m.minorFromField('1150'), 115000);
assert.equal(m.minorFromField('1,150'), 115000);
assert.equal(m.minorFromField(' ١٬١٥٠ '), 115000, 'Arabic digits and separators');
assert.equal(m.minorFromField('0'), 0, 'zero is an amount: an order that cost the customer nothing');
assert.equal(m.minorFromField('33.33'), 3333);
assert.equal(m.minorFromField('1.15'), 115, 'no rounding surprise from 1.15 × 100');
assert.equal(m.minorFromField('2.5'), 250);
assert.equal(m.minorFromField('٢٫٥'), 250, 'the Arabic decimal mark');
for (const bad of ['', ' ', 'abc', '12a', '1.234', '-5', '1.2.3', '.5', '5.'])
  assert.equal(m.minorFromField(bad), null, `«${bad}» is not an amount`);
assert.equal(m.minorFromField('99999999999999999999'), null, 'too large to be exact');

// ---------- what a field keeps while typing ----------
assert.equal(m.amountFieldText('1150'), '1150');
assert.equal(m.amountFieldText('١١٥٠'), '1150'); assert.equal(m.amountFieldText('۱۱۵۰'), '1150', 'Persian digits too');
assert.equal(m.amountFieldText('1,150 ل.س'), '1150', 'only the digits stay');
assert.equal(m.amountFieldText('123456789'), '1234567', 'no more than seven digits of pounds');
assert.equal(m.amountFieldText('151.15'), '151.15', 'an old amount filled in keeps its hundredths');
assert.equal(m.amountFieldText('151.1'), '151.1'); assert.equal(m.amountFieldText('151.159'), '151.15'); assert.equal(m.amountFieldText('1.2.3'), '1.23');
assert.equal(m.amountFieldText(''), ''); assert.equal(m.amountFieldText('abc'), '');
assert.equal(m.minorFromField(m.amountFieldText('١٬١٥٠')), 115000);

// ---------- a field shows what it would read back ----------
for (const minor of [0, 5, 115, 3333, 15000, 115000, 13000000, 99999900])
  assert.equal(m.minorFromField(m.poundsField(minor)), minor, `${minor} survives the field`);
assert.equal(m.poundsField(115000), '1150', 'no separators in a field');
assert.equal(m.poundsField(null), ''); assert.equal(m.poundsField(undefined), '');

// ---------- prices inside an order's text ----------
const inPounds = m.orderTextInPounds;
// written before the change (or by a phone that has not updated): the stored number, bare «ل.س»
assert.equal(inPounds('• 1 × كوكتيل — 25,000 ل.س'), '• 1 × كوكتيل — 250 ل.س جديدة');
assert.equal(inPounds('• 2 × عصير برتقال — 8,000 ل.س للوحدة'), '• 2 × عصير برتقال — 80 ل.س جديدة للوحدة');
assert.equal(inPounds('• 2 × عصير — 8,000 ل.س للوحدة (الإجمالي 16,000 ل.س) — ملاحظة: بلا سكر'), '• 2 × عصير — 80 ل.س جديدة للوحدة (الإجمالي 160 ل.س جديدة) — ملاحظة: بلا سكر');
assert.equal(inPounds('• 3 × بزر — بمبلغ 5,000 ل.س — ملاحظة: مملّح'), '• 3 × بزر — بمبلغ 50 ل.س جديدة — ملاحظة: مملّح');
assert.equal(inPounds('• 1 × سلطة — 400 ل.س بدون شوكولا'), '• 1 × سلطة — 4 ل.س جديدة بدون شوكولا', 'words typed after the price stay');
assert.equal(inPounds('➕ من المحل: كاسة تلج (4,000 ل.س)'), '➕ من المحل: كاسة تلج (40 ل.س جديدة)', 'what a shop added to the order');
// written now: left exactly as it is, however often it is read
const now = '• 1 × كوكتيل — 250 ل.س جديدة\n• 2 × عصير — 80 ل.س جديدة للوحدة — ملاحظة: بلا سكر\n➕ من المحل: كاسة تلج (40 ل.س جديدة)';
assert.equal(inPounds(now), now);
assert.equal(inPounds(inPounds('• 1 × كوكتيل — 25,000 ل.س')), '• 1 × كوكتيل — 250 ل.س جديدة', 'reading twice changes nothing more');
// what a person typed is never touched
for (const typed of ['جيبلي خضرة بـ 5,000 ل.س', '• 1 × تفاح — بالوزن 500 غ — ملاحظة: معي 5,000 ل.س بس', '• طلب خاص: كاسة تلج بـ 1,000 ل.س', 'ربطة خبز', ''])
  assert.equal(inPounds(typed), typed);
assert.equal(inPounds('• 1 × كوكتيل — 250 ل.س جديدة — ملاحظة: الباقي — 200 ل.س'), '• 1 × كوكتيل — 250 ل.س جديدة — ملاحظة: الباقي — 200 ل.س', 'a price in the customer\'s note is theirs');
// a whole order: each line on its own
assert.equal(inPounds('• 1 × كوكتيل — 25,000 ل.س\nدقّوا الباب\n• 1 × عصير — 80 ل.س جديدة'), '• 1 × كوكتيل — 250 ل.س جديدة\nدقّوا الباب\n• 1 × عصير — 80 ل.س جديدة');
// a block stays the start of its request, so a saved shop order keeps its shop
{ const block = '• 1 × كوكتيل — 25,000 ل.س\n'; const request = `${block}دقّوا الباب`; assert.ok(inPounds(request).startsWith(inPounds(block))); }

assert.equal(m.writtenPriceMinor('250 ل.س جديدة'), 25000); assert.equal(m.writtenPriceMinor('1,150 ل.س جديدة'), 115000); assert.equal(m.writtenPriceMinor('33.33 ل.س جديدة'), 3333);
assert.equal(m.writtenPriceMinor('250 ل.س'), null); assert.equal(m.writtenPriceMinor('بالوزن 500 غ'), null);

console.log('money: all checks passed');
