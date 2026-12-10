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

await m.saveCustomerOrderDraft('u', { ...base, storeOrder: { ...store, storeId: 'not-a-uuid' } });
assert.equal((await m.loadCustomerOrderDraft('u')).storeOrder, undefined, 'a malformed store id is ignored');

await m.saveCustomerOrderDraft('u', { ...base, storeOrder: { ...store, block: 5 } });
assert.equal((await m.loadCustomerOrderDraft('u')).storeOrder, undefined, 'a malformed block is ignored');

console.log('order-draft: all checks passed');
