import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

const source = await readFile(new URL('../src/lib/geo.ts', import.meta.url), 'utf8');
const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
const m = await import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`);

const shop = { latitude: 33.5, longitude: 36.28 };
const at = (dLat) => ({ latitude: shop.latitude + dLat, longitude: shop.longitude });

// Same distances the database test produced for these pins (haversine, metres).
assert.equal(m.distanceMeters(shop, at(0.01)), 1112);
assert.equal(m.distanceMeters(shop, at(0.036)), 4003);
assert.equal(m.distanceMeters(shop, at(0.063)), 7005);
assert.equal(m.distanceMeters(shop, shop), 0);

// Fee rule: under 3 km 15,000; 3 km up to 5 km 20,000; beyond 5 km the administrators decide (null).
assert.equal(m.autoDeliveryFee(0), 15000);
assert.equal(m.autoDeliveryFee(2999), 15000);
assert.equal(m.autoDeliveryFee(3000), 20000);
assert.equal(m.autoDeliveryFee(5000), 20000);
assert.equal(m.autoDeliveryFee(5001), null);

// Coordinates that are missing or nonsense are treated as "no pin".
assert.equal(m.toLatLng(null, 36), null);
assert.equal(m.toLatLng(33, undefined), null);
assert.equal(m.toLatLng(91, 36), null);
assert.equal(m.toLatLng(Number.NaN, 36), null);
assert.deepEqual(m.toLatLng(33.5, 36.2), { latitude: 33.5, longitude: 36.2 });

// Display helpers.
assert.equal(m.formatDistance(1112), '1٫1 كم');
assert.equal(m.formatDistance(420), '400 م');
assert.ok(m.etaMinutes(300) >= 1);
assert.equal(m.etaMinutes(9000), 30);
assert.match(m.mapsDirectionsUrl(shop), /destination=33\.5,36\.28/);

// Delivery area: Damascus and Rif Dimashq only.
assert.equal(m.inServiceArea({ latitude: 33.5138, longitude: 36.2765 }), true);   // Damascus
assert.equal(m.inServiceArea({ latitude: 33.6, longitude: 36.9 }), true);         // Rif Dimashq, east
assert.equal(m.inServiceArea({ latitude: 36.2, longitude: 37.13 }), false);       // Aleppo
assert.equal(m.inServiceArea({ latitude: 0, longitude: 0 }), false);              // the classic empty pin
assert.equal(m.inServiceArea({ latitude: 33.5, longitude: 10 }), false);

console.log('geo tests passed');
