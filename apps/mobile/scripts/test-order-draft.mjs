import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const ts = require('typescript');

// The draft module with its storage swapped for an in-memory one.
const source = readFileSync(new URL('../src/lib/customer-order-draft.ts', import.meta.url), 'utf8')
  .replace("from './offline-storage'", `from 'data:text/javascript,${encodeURIComponent("const m = new Map(); export const getOfflineItem = async (k) => m.get(k) ?? null; export const setOfflineItem = async (k, v) => { m.set(k, v); }; export const removeOfflineItem = async (k) => { m.delete(k); };")}'`);
const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
const m = await import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`);

const KEY = '3f0f6f1c-0c1a-4a43-9c3f-5d1d2f2f6a10';
const STORE = '8a7a1b52-6d6e-4a0c-8f4e-2f2b3c4d5e6f';
const block = '• 1 × بندق — بالوزن 250 غ\n';
const base = { schemaVersion: 1, savedAt: new Date().toISOString(), request: block + 'ربطة خبز', addressId: 'a1', idempotencyKey: KEY };
const store = { block, store: 'بزورية الرفاعي', storeId: STORE, summary: '1 صنف' };

await m.saveCustomerOrderDraft('u', { ...base, storeOrder: store });
let draft = await m.loadCustomerOrderDraft('u');
assert.deepEqual(draft.storeOrder, store, 'the store link survives closing and reopening the app');
assert.equal(draft.request, block + 'ربطة خبز');

await m.saveCustomerOrderDraft('u', { ...base });
assert.equal((await m.loadCustomerOrderDraft('u')).storeOrder, undefined, 'a normal order stays normal');

await m.saveCustomerOrderDraft('u', { ...base, request: 'نص آخر', storeOrder: store });
assert.equal((await m.loadCustomerOrderDraft('u')).storeOrder, undefined, 'the link is dropped once its lines are no longer at the start of the text');

// A draft whose store lines the customer edited (a note typed after a price): the link comes back with it.
const edited = '• 1 × سلطة فواكة — 400 ل.س بدون شوكولا\n';
await m.saveCustomerOrderDraft('u', { ...base, request: edited + 'ربطة خبز', storeOrder: { ...store, block: edited, priced: [{ itemId: 'i1', name: 'سلطة فواكة', value: 400 }] } });
draft = await m.loadCustomerOrderDraft('u');
assert.equal(draft.storeOrder.storeId, STORE, 'an edited store order is still a store order after a restart');
assert.equal(draft.storeOrder.block, edited);
assert.deepEqual(draft.storeOrder.priced, [{ itemId: 'i1', name: 'سلطة فواكة', value: 400 }]);
assert.equal(draft.idempotencyKey, KEY, 'the request key comes back, so a retry after a restart cannot make a second order');

// A long store order (the store's part can be as long as the request itself).
const long = Array.from({ length: 55 }, (_, i) => `• 1 × صنف رقم ${i + 1} — 1,000 ل.س — ملاحظة: بدون إضافات أبداً لو سمحت`).join('\n') + '\n';
assert.ok(long.length > 3000 && long.length <= 4000);
await m.saveCustomerOrderDraft('u', { ...base, request: long, storeOrder: { ...store, block: long } });
assert.equal((await m.loadCustomerOrderDraft('u')).storeOrder?.storeId, STORE, 'a long store order keeps its store after a restart');

await m.saveCustomerOrderDraft('u', { ...base, storeOrder: { ...store, storeId: 'not-a-uuid' } });
assert.equal((await m.loadCustomerOrderDraft('u')).storeOrder, undefined, 'a malformed store id is ignored');

await m.saveCustomerOrderDraft('u', { ...base, storeOrder: { ...store, block: 5 } });
assert.equal((await m.loadCustomerOrderDraft('u')).storeOrder, undefined, 'a malformed block is ignored');

// «طلباتي» snapshot: the text is kept (shortened), finished and cancelled orders stay, driver and delivery time survive.
const ORDER = '11111111-2222-4333-8444-555555555555';
const order = { id: ORDER, status: 'delivering', delivery_fee_minor: 5000, delivery_quote_set_at: null, delivery_quote_approved_at: null, purchase_amount_minor: null, purchase_approved_at: null, created_at: new Date().toISOString(), accepted_at: null, delivery_proof_path: null, loyalty_discount_minor: 0, request_text: 'خ'.repeat(m.SNAPSHOT_TEXT_LIMIT + 50), driver_id: 'd1', delivered_at: null, secret_extra: 'x' };
await m.saveCustomerOrdersSnapshot('u', [order, { ...order, id: ORDER.replace('1111', '2222'), status: 'cancelled', request_text: 'قصير' }, { ...order, id: ORDER.replace('1111', '3333'), status: 'not-a-status' }]);
const snapshot = await m.loadCustomerOrdersSnapshot('u');
assert.equal(snapshot.orders.length, 2, 'unknown statuses are dropped, cancelled ones kept');
assert.equal(snapshot.orders[0].request_text.length, m.SNAPSHOT_TEXT_LIMIT, 'long order text is shortened');
assert.equal(snapshot.orders[1].request_text, 'قصير');
assert.equal(snapshot.orders[0].driver_id, 'd1', 'the driver survives so the call row can show offline');
assert.equal(snapshot.orders[0].secret_extra, undefined, 'only the summary fields are stored');
await m.clearCustomerOrdersSnapshot('u');
assert.equal(await m.loadCustomerOrdersSnapshot('u'), null);

console.log('order-draft: all checks passed');
