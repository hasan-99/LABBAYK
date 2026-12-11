import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

const load = async (path) => {
  const source = await readFile(new URL(path, import.meta.url), 'utf8');
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
  return import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`);
};
const m = await load('../../../supabase/functions/price-store-order/route.ts');
const geo = await load('../src/lib/geo.ts');

const a = { latitude: 33.5, longitude: 36.28 };
const b = { latitude: 33.51, longitude: 36.28 };
// the function and the app use the same distance formula as the database
assert.equal(m.straightMeters(a, b), 1112);
assert.equal(m.straightMeters(a, b), geo.distanceMeters(a, b));
assert.equal(m.estimateMeters(a, b), Math.ceil(1112 * 1.3));

assert.equal(m.parseOrsDistance({ routes: [{ summary: { distance: 3141.6 } }] }), 3142);
assert.equal(m.parseOrsDistance({ routes: [] }), null);
assert.equal(m.parseOrsDistance({}), null);
assert.equal(m.parseOrsDistance(null), null);
assert.equal(m.parseOrsDistance({ routes: [{ summary: { distance: -5 } }] }), null);
assert.equal(m.parseOrsDistance({ routes: [{ summary: { distance: 'far' } }] }), null);
assert.equal(m.validPoint(91, 0), null);
assert.equal(m.validPoint(null, 0), null);

const ok = (body) => async () => ({ ok: true, json: async () => body });
// road distance when the service answers
let seen;
let r = await m.roadDistance(a, b, 'key', async (url, init) => { seen = { url, init }; return { ok: true, json: async () => ({ routes: [{ summary: { distance: 2500 } }] }) }; });
assert.deepEqual(r, { meters: 2500, source: 'road' });
assert.match(seen.url, /driving-car/);
assert.equal(seen.init.headers.Authorization, 'key');
assert.deepEqual(JSON.parse(seen.init.body).coordinates, [[36.28, 33.5], [36.28, 33.51]]); // longitude first
// every failure falls back to the estimate and never throws
assert.deepEqual(await m.roadDistance(a, b, undefined, ok({})), { meters: 1446, source: 'estimate' });                 // no key
assert.deepEqual(await m.roadDistance(a, b, 'k', async () => ({ ok: false, json: async () => ({}) })), { meters: 1446, source: 'estimate' }); // 429 / 5xx
assert.deepEqual(await m.roadDistance(a, b, 'k', ok({ routes: [] })), { meters: 1446, source: 'estimate' });           // no route
assert.deepEqual(await m.roadDistance(a, b, 'k', async () => { throw new Error('network'); }), { meters: 1446, source: 'estimate' });
assert.deepEqual(await m.roadDistance(a, b, 'k', ok({ routes: [{ summary: { distance: 'x' } }] })), { meters: 1446, source: 'estimate' });
// a hung service is cut off by the timeout
const hung = (url, init) => new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(new Error('aborted'))));
assert.deepEqual(await m.roadDistance(a, b, 'k', hung, 30), { meters: 1446, source: 'estimate' });

console.log('route function tests passed');
