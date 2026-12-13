import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const ts = require('typescript');

const source = readFileSync(new URL('../src/lib/postgrest-errors.ts', import.meta.url), 'utf8');
const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
const { isSchemaError, isNetworkError } = await import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`);

// What postgrest-js / supabase-js hand back on a weak connection.
const offline = { message: 'TypeError: Network request failed', details: '', hint: '', code: '' };
const timedOut = { message: 'Error: Supabase request timed out', details: '', hint: '', code: '' };
const authFetch = { name: 'AuthRetryableFetchError', message: 'Failed to fetch', status: 0 };
// What an older database answers.
const missingColumn = { message: 'column orders.store_reject_reason does not exist', code: '42703' };
const cacheMiss = { message: "Could not find the 'store_price_minor' column of 'orders' in the schema cache", code: 'PGRST204' };
// What the server says when it refuses.
const wrongPassword = { name: 'AuthApiError', message: 'Invalid login credentials', status: 400 };
const refused = { message: 'Order cannot be cancelled after purchase', code: 'P0001' };

assert.equal(isSchemaError(missingColumn), true);
assert.equal(isSchemaError(cacheMiss), true);
assert.equal(isSchemaError({ message: 'Could not find the function public.save_customer_address(p_address_id) in the schema cache', code: 'PGRST202' }), true, 'a function the database does not have yet');
assert.equal(isSchemaError(offline), false, 'a network failure must not trigger the fewer-columns retry');
assert.equal(isSchemaError(timedOut), false);
assert.equal(isSchemaError(refused), false);
assert.equal(isSchemaError(null), false);

assert.equal(isNetworkError(offline), true);
assert.equal(isNetworkError(timedOut), true);
assert.equal(isNetworkError(authFetch), true);
assert.equal(isNetworkError(wrongPassword), false, 'a wrong password is not a connection problem');
assert.equal(isNetworkError(refused), false);
assert.equal(isNetworkError(missingColumn), false);
assert.equal(isNetworkError(undefined), false);

console.log('postgrest-errors: all checks passed');
