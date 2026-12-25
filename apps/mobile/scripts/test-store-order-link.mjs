// An order built from a partner store stays tied to that store: while the customer types in the request,
// when it is sent, and when the server call fails. Also how typed words after a price are read back.
import assert from 'node:assert/strict';
import { loadTs as load } from './load-ts.mjs';

globalThis.require = () => 0; // stores.ts also lists pictures with require(); the checks here do not need them
const { editedOrderBlock, newOrderRequest, sendNewOrder, storeOrderUnavailable } = await load('../src/lib/store-order-link.ts');

const STORE = '8a7a1b52-6d6e-4a0c-8f4e-2f2b3c4d5e6f';
const block = '• 1 × شوكولا مو — 300 ل.س جديدة\n• 1 × سلطة فواكة — 400 ل.س جديدة\n• 1 × كريب فواكة — 450 ل.س جديدة\n';

// ---------- typing in the request ----------
{
  // typed after the lines: the block is untouched
  assert.equal(editedOrderBlock(block, block, block + 'وكمان محارم'), block);
  assert.equal(editedOrderBlock(block + 'وكمان', block, block + 'وكمان محارم'), block);
  // the case that lost the store: a note typed after a price, inside the lines
  const noted = block.replace('400 ل.س جديدة', '400 ل.س جديدة بدون شوكولا');
  assert.equal(editedOrderBlock(block, block, noted), noted, 'a note typed inside the lines keeps the order tied to its store');
  assert.equal(editedOrderBlock(block + 'وكمان محارم', block, noted + 'وكمان محارم'), noted, 'what was typed after the lines stays outside them');
  // one character at a time, the way a keyboard sends it
  let text = block; let current = block;
  for (const ch of ' بدون شوكولا') { const at = text.indexOf('400 ل.س جديدة') + '400 ل.س جديدة'.length + (text.length - block.length); const next = text.slice(0, at) + ch + text.slice(at); current = editedOrderBlock(text, current, next); assert.ok(current, 'tied after every key'); text = next; }
  assert.equal(current, text); assert.ok(text.includes('400 ل.س جديدة بدون شوكولا'));
  // a line typed above the store's lines
  assert.equal(editedOrderBlock(block, block, 'بسرعة لو سمحت\n' + block), 'بسرعة لو سمحت\n' + block);
  // one of the lines deleted: still a store order
  const two = block.replace('• 1 × كريب فواكة — 450 ل.س جديدة\n', '');
  assert.equal(editedOrderBlock(block + 'ملاحظة', block, two + 'ملاحظة'), two);
  // every line deleted: the customer took the store order away
  assert.equal(editedOrderBlock(block + 'ربطة خبز', block, 'ربطة خبز'), null);
  assert.equal(editedOrderBlock(block, block, ''), null);
  assert.equal(editedOrderBlock(block, block, 'ربطة خبز وكيلو بندورة'), null, 'everything replaced by an ordinary request');
  // both parts changed at once (a paste over a selection across them): the store part runs to the last item line
  assert.equal(editedOrderBlock(block + 'ملاحظة قديمة', block, '• 1 × شوكولا مو — 300 ل.س جديدة\n• 1 × سلطة فواكة — 400 ل.س جديدة\nشي جديد'), '• 1 × شوكولا مو — 300 ل.س جديدة\n• 1 × سلطة فواكة — 400 ل.س جديدة\n');
  assert.equal(editedOrderBlock(block, '', block), null, 'no block, no store');
  // the block is always the start of the text (the saved draft is only restored when it is)
  for (const [prev, blk, next] of [[block, block, noted], [block + 'x', block, noted + 'x'], [block, block, 'أول\n' + block]]) assert.ok(next.startsWith(editedOrderBlock(prev, blk, next)));
}

// ---------- which server call a new order makes ----------
const args = { p_idempotency_key: '3f0f6f1c-0c1a-4a43-9c3f-5d1d2f2f6a10', p_address_id: 'a1', p_request_text: block, p_is_urgent: false, p_loyalty_discount_tier_points: 0 };
{
  assert.deepEqual(newOrderRequest(STORE, args), { fn: 'create_store_order', args: { p_store_id: STORE, ...args } }, 'a store draft goes to its store');
  assert.deepEqual(newOrderRequest(null, args), { fn: 'create_customer_order', args }, 'an ordinary request stays ordinary');
  assert.deepEqual(newOrderRequest(undefined, args), { fn: 'create_customer_order', args });
}

// ---------- sending ----------
// The app's own retry: up to three tries of the same call (src/lib/net-retry.ts), without the waits.
const retry = async (run) => { let result; for (let i = 0; i < 3; i += 1) { result = await run(); if (!result.error || !result.retryable) break; } return { result, unsure: false }; };
{
  // a store order that goes through is tied to the store
  const calls = [];
  const ok = await sendNewOrder(async (request) => { calls.push(request); return { data: 'order-1', error: null }; }, retry, STORE, args);
  assert.equal(ok.result.data, 'order-1');
  assert.deepEqual(calls.map((c) => [c.fn, c.args.p_store_id]), [['create_store_order', STORE]]);
}
for (const message of ['Could not find the function public.create_store_order(p_address_id, p_idempotency_key) in the schema cache', 'function public.create_store_order does not exist', 'Store is closed', 'canceling statement due to statement timeout']) {
  // a store order that fails is never sent as an ordinary one, whatever the failure
  const calls = [];
  const failed = await sendNewOrder(async (request) => { calls.push(request); return { data: null, error: { message }, retryable: /timeout/.test(message) }; }, retry, STORE, args);
  assert.equal(failed.result.error.message, message, 'the failure reaches the screen');
  assert.ok(calls.length >= 1);
  assert.ok(calls.every((c) => c.fn === 'create_store_order' && c.args.p_store_id === STORE), `still a store order after: ${message}`);
  assert.ok(calls.every((c) => c.args.p_idempotency_key === args.p_idempotency_key), 'every try carries the same request key, so the server keeps one order');
}
{
  // the customer presses send again after the failure: the same store, the same key
  const calls = []; let down = true;
  const call = async (request) => { calls.push(request); return down ? { data: null, error: { message: 'Could not find the function public.create_store_order in the schema cache' } } : { data: 'order-1', error: null }; };
  const first = await sendNewOrder(call, retry, STORE, args); down = false;
  const second = await sendNewOrder(call, retry, STORE, args);
  assert.ok(first.result.error); assert.equal(second.result.data, 'order-1');
  assert.deepEqual(calls.map((c) => c.fn), ['create_store_order', 'create_store_order']);
  assert.equal(new Set(calls.map((c) => c.args.p_idempotency_key)).size, 1);
}
{
  assert.equal(storeOrderUnavailable('Could not find the function public.create_store_order(…) in the schema cache'), true);
  assert.equal(storeOrderUnavailable('Store is closed'), false);
  assert.equal(storeOrderUnavailable(null), false);
}

// ---------- reading the order text back (totals) ----------
{
  globalThis.require = () => 0; // stores.ts also lists pictures with require(); they are not needed here
  const stores = await load('../src/lib/stores.ts');
  // amounts are kept in hundredths of a pound; the basket writes pounds followed by «ل.س جديدة»
  const typed = stores.parseOrderText('• 1 × شوكولا مو — 300 ل.س جديدة\n• 1 × سلطة فواكة — 400 ل.س جديدة بدون شوكولا\n• 1 × كريب فواكة — 450 ل.س جديدة\n');
  assert.deepEqual(typed.items[1], { qty: '1', name: 'سلطة فواكة', detail: '400 ل.س جديدة', note: 'بدون شوكولا' }, 'words typed after a price are a note, the price stays a price');
  assert.deepEqual(stores.orderTextTotal(typed.items), { total: 115000, complete: true }, 'all three items count: 1,150 pounds');
  assert.equal(stores.amountLabel(stores.orderTextTotal(typed.items).total), '1,150 ل.س');
  // the same order as it was written before the change: the numbers are the stored ones, so nothing is invented for it
  const before = stores.parseOrderText('• 1 × شوكولا مو — 300 ل.س\n• 1 × سلطة فواكة — 400 ل.س بدون شوكولا\n• 1 × كريب فواكة — 450 ل.س\n');
  assert.deepEqual(before.items[1], { qty: '1', name: 'سلطة فواكة', detail: '4 ل.س جديدة', note: 'بدون شوكولا' });
  assert.deepEqual(stores.orderTextTotal(before.items), { total: 1150, complete: true }, 'all three items still count');
  // what the basket itself writes is read as before, now and from older orders alike
  const basket = stores.parseOrderText('• 2 × عصير — 80 ل.س جديدة للوحدة\n• 1 × كريب — 450 ل.س جديدة — ملاحظة: بلا سكر\n• 3 × بزر — بمبلغ 50 ل.س جديدة\n• 1 × بندق — بالوزن 250 غ\n• 2 × عصير — 8,000 ل.س للوحدة (الإجمالي 16,000 ل.س)\n');
  assert.deepEqual(basket.items.map((i) => [i.detail, i.note]), [['80 ل.س جديدة للوحدة', ''], ['450 ل.س جديدة', 'بلا سكر'], ['بمبلغ 50 ل.س جديدة', ''], ['بالوزن 250 غ', ''], ['80 ل.س جديدة للوحدة (الإجمالي 160 ل.س جديدة)', '']]);
  assert.deepEqual(stores.orderTextTotal(basket.items), { total: 16000 + 45000 + 15000 + 16000, complete: false });
  const more = stores.parseOrderText('• 2 × عصير — 80 ل.س جديدة للوحدة بدون سكر\n• 1 × بزر — بمبلغ 50 ل.س جديدة - مملح\n• 2 × عصير — 8,000 ل.س للوحدة بدون سكر\n');
  assert.deepEqual(more.items.map((i) => [i.detail, i.note]), [['80 ل.س جديدة للوحدة', 'بدون سكر'], ['بمبلغ 50 ل.س جديدة', 'مملح'], ['80 ل.س جديدة للوحدة', 'بدون سكر']]);
  assert.deepEqual(stores.orderTextTotal(more.items), { total: 16000 + 5000 + 16000, complete: true });
}

console.log('store-order-link: all checks passed');
