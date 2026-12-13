// Runs the real Supabase Auth client against fake answers to a login renewal (expired access token)
// and checks who gets signed out, with and without guardRefreshFetch.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const { createClient } = require('@supabase/supabase-js');
const source = await readFile(new URL('../src/lib/auth-refresh-guard.ts', import.meta.url), 'utf8');
const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
const g = await import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`);

// ---------- Classification ----------
const json = (o) => JSON.stringify(o);
assert.equal(g.refreshAnswerEndsSession(400, json({ code: 'refresh_token_not_found', msg: 'Invalid Refresh Token: Refresh Token Not Found' })), true);
assert.equal(g.refreshAnswerEndsSession(400, json({ error_code: 'refresh_token_already_used' })), true);
assert.equal(g.refreshAnswerEndsSession(403, json({ code: 'session_expired' })), true);
assert.equal(g.refreshAnswerEndsSession(400, json({ error: 'invalid_grant', error_description: 'Invalid Refresh Token' })), true);
assert.equal(g.refreshAnswerEndsSession(429, json({ code: 'over_request_rate_limit' })), false, 'rate limit is temporary');
assert.equal(g.refreshAnswerEndsSession(403, '<html>blocked</html>'), false, 'network filter page is temporary');
assert.equal(g.refreshAnswerEndsSession(400, ''), false, 'empty / cut-off body is temporary');
assert.equal(g.refreshAnswerEndsSession(400, json({ code: 'validation_failed' })), false);
assert.equal(g.isRefreshRequest('https://x.supabase.co/auth/v1/token?grant_type=refresh_token'), true);
assert.equal(g.isRefreshRequest('https://x.supabase.co/auth/v1/token?grant_type=password'), false);
assert.equal(g.isRefreshRequest('https://x.supabase.co/rest/v1/notifications'), false);

// ---------- Real Auth client ----------
const KEY = 'sb-fakeproj-auth-token';
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const past = Math.floor(Date.now() / 1000) - 600;
const expiredJwt = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: 'u1', role: 'authenticated', exp: past })}.sig`;
const savedSession = { access_token: expiredJwt, refresh_token: 'rt-old', token_type: 'bearer', expires_in: 3600, expires_at: past, user: { id: 'u1', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() } };

async function run(answer, guarded) {
  const store = new Map([[KEY, JSON.stringify(savedSession)]]);
  const storage = { getItem: async (k) => store.get(k) ?? null, setItem: async (k, v) => { store.set(k, v); }, removeItem: async (k) => { store.delete(k); } };
  const base = async (input) => {
    const url = String(typeof input === 'string' ? input : input.url);
    if (url.includes('grant_type=refresh_token')) return new Response(answer.body, { status: answer.status, headers: { 'content-type': answer.type ?? 'application/json', 'x-supabase-api-version': '2024-01-01' } });
    return new Response('[]', { status: 200, headers: { 'content-type': 'application/json' } });
  };
  const client = createClient('https://fakeproj.supabase.co', 'sb_publishable_fake', {
    auth: { storage, autoRefreshToken: false, persistSession: true, detectSessionInUrl: false },
    global: { fetch: guarded ? g.guardRefreshFetch(base) : base },
  });
  const events = [];
  client.auth.onAuthStateChange((event) => events.push(event));
  const origWarn = console.warn, origErr = console.error; console.warn = () => {}; console.error = () => {};
  try { await client.auth.getSession(); await new Promise((r) => setTimeout(r, 50)); } finally { console.warn = origWarn; console.error = origErr; }
  return { signedOut: events.includes('SIGNED_OUT'), kept: store.has(KEY) };
}

const answers = {
  rateLimited: { status: 429, body: json({ code: 'over_request_rate_limit', message: 'Request rate limit reached' }) },
  filterPage: { status: 403, body: '<html><body>Access denied</body></html>', type: 'text/html' },
  cutOff: { status: 400, body: '{"code":"refr' },
  tokenGone: { status: 400, body: json({ code: 'refresh_token_not_found', message: 'Invalid Refresh Token: Refresh Token Not Found' }) },
  tokenReused: { status: 400, body: json({ code: 'refresh_token_already_used', message: 'Invalid Refresh Token: Already Used' }) },
};
const before = {}; const after = {};
for (const [name, answer] of Object.entries(answers)) { before[name] = await run(answer, false); after[name] = await run(answer, true); }

// Without the guard these temporary problems signed people out (the bug).
assert.equal(before.rateLimited.signedOut, true, 'baseline: 429 signs out');
assert.equal(before.filterPage.signedOut, true, 'baseline: HTML page signs out');
// With the guard they keep their session...
for (const name of ['rateLimited', 'filterPage', 'cutOff']) {
  assert.equal(after[name].signedOut, false, `${name}: must stay signed in`);
  assert.equal(after[name].kept, true, `${name}: saved session must be kept`);
}
// ...while a really ended session still signs out, exactly as before.
for (const name of ['tokenGone', 'tokenReused']) {
  assert.equal(after[name].signedOut, true, `${name}: must sign out`);
  assert.equal(after[name].kept, false, `${name}: saved session must be removed`);
}
// ---------- A temporary failure, then the next renewal works: still signed in, new token saved ----------
{
  const store = new Map([[KEY, JSON.stringify(savedSession)]]);
  const storage = { getItem: async (k) => store.get(k) ?? null, setItem: async (k, v) => { store.set(k, v); }, removeItem: async (k) => { store.delete(k); } };
  const future = Math.floor(Date.now() / 1000) + 3600;
  const fresh = { ...savedSession, access_token: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: 'u1', role: 'authenticated', exp: future })}.sig`, refresh_token: 'rt-new', expires_at: future, expires_in: 3600 };
  let calls = 0;
  const base = async (input) => {
    const url = String(typeof input === 'string' ? input : input.url);
    if (!url.includes('grant_type=refresh_token')) return new Response('[]', { status: 200 });
    calls += 1;
    return calls === 1 ? new Response(json({ code: 'over_request_rate_limit' }), { status: 429, headers: { 'content-type': 'application/json' } })
      : new Response(json(fresh), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  const client = createClient('https://fakeproj.supabase.co', 'sb_publishable_fake', { auth: { storage, autoRefreshToken: false, persistSession: true, detectSessionInUrl: false }, global: { fetch: g.guardRefreshFetch(base) } });
  const events = []; client.auth.onAuthStateChange((event) => events.push(event));
  const w = console.warn, e = console.error; console.warn = () => {}; console.error = () => {};
  try {
    await client.auth.getSession();
    const { data, error } = await client.auth.refreshSession();
    assert.equal(error, null);
    assert.equal(data.session?.refresh_token, 'rt-new');
  } finally { console.warn = w; console.error = e; }
  assert.ok(!events.includes('SIGNED_OUT'), 'never signed out');
  assert.equal(JSON.parse(store.get(KEY)).refresh_token, 'rt-new', 'renewed session saved');
}
console.log('auth-refresh-guard: all checks passed', JSON.stringify({ before, after }));
