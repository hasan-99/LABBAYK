import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

const source = await readFile(new URL('../src/lib/driver-application.ts', import.meta.url), 'utf8');
const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
const m = await import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`);

// ---------- Phone: every common way of typing a Syrian mobile gives 9XXXXXXXX ----------
for (const typed of ['933123456', '0933123456', '0933 123 456', '+963933123456', '963933123456', '00963933123456', '٠٩٣٣١٢٣٤٥٦']) {
  assert.equal(m.syrianMobile(typed), '933123456', typed);
}
for (const typed of ['', '0833123456', '93312345', '9331234567', '0113123456', 'abc']) {
  assert.equal(m.syrianMobile(typed), null, typed);
}

// ---------- Whole form ----------
const ok = { firstName: ' أحمد ', lastName: 'الخطيب', age: '24', phone: '0933123456', hasVehicle: true, vehicle: 'motorcycle' };
assert.deepEqual(m.validateDriverApplication(ok), {});
assert.deepEqual(m.validateDriverApplication({ ...ok, hasVehicle: false, vehicle: 'none' }), {}, 'no vehicle is fine');
assert.deepEqual(m.validateDriverApplication({ ...ok, age: '١٩' }), {}, 'Arabic digits in age');
assert.deepEqual(Object.keys(m.validateDriverApplication({ ...ok, firstName: 'أ' })), ['firstName']);
assert.deepEqual(Object.keys(m.validateDriverApplication({ ...ok, lastName: '  ' })), ['lastName']);
assert.deepEqual(Object.keys(m.validateDriverApplication({ ...ok, age: '17' })), ['age']);
assert.deepEqual(Object.keys(m.validateDriverApplication({ ...ok, age: '81' })), ['age']);
assert.deepEqual(Object.keys(m.validateDriverApplication({ ...ok, age: '' })), ['age']);
assert.deepEqual(Object.keys(m.validateDriverApplication({ ...ok, phone: '0833123456' })), ['phone']);
assert.deepEqual(Object.keys(m.validateDriverApplication({ ...ok, hasVehicle: null })), ['vehicle'], 'must answer the vehicle question');
assert.deepEqual(Object.keys(m.validateDriverApplication({ ...ok, hasVehicle: true, vehicle: 'none' })), ['vehicle'], 'yes needs a type');
assert.equal(m.cleanName('  علي   الأحمد '), 'علي الأحمد');

console.log('driver-application: all checks passed');
