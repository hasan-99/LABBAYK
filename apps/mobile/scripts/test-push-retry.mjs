import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

const source = await readFile(new URL('../src/lib/push-retry.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
const { createPushRetryLoop, PUSH_RETRY_WAITS_MS } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`);

// A clock the test moves by hand.
function clock() {
  let now = 0; let next = 1; const timers = new Map();
  return {
    setTimer: (run, ms) => { const id = next; next += 1; timers.set(id, { at: now + ms, run }); return id; },
    clearTimer: (id) => { timers.delete(id); },
    pending: () => timers.size,
    advance(ms) {
      const end = now + ms;
      for (;;) {
        const due = [...timers.entries()].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        timers.delete(due[0]); now = due[1].at; due[1].run();
      }
      now = end;
    },
  };
}

// 1) A connection that stays bad: one try after each wait, in order, then rest.
{
  const c = clock(); let tries = 0;
  const loop = createPushRetryLoop({ tryAgain: () => { tries += 1; loop.onStatus('error'); }, setTimer: c.setTimer, clearTimer: c.clearTimer });
  loop.onStatus('error');
  assert.equal(tries, 0, 'nothing is tried before the first wait');
  c.advance(19_999); assert.equal(tries, 0);
  c.advance(1); assert.equal(tries, 1, 'first try after 20 seconds');
  c.advance(40_000); assert.equal(tries, 2, 'second try after 40 more seconds');
  c.advance(80_000 + 160_000); assert.equal(tries, 4);
  c.advance(4 * 300_000); assert.equal(tries, PUSH_RETRY_WAITS_MS.length, 'one try per wait');
  c.advance(24 * 3600_000); assert.equal(tries, PUSH_RETRY_WAITS_MS.length, 'then it rests instead of trying all day');
  assert.equal(c.pending(), 0);
  // Opening the app again starts a fresh round at once.
  loop.onAppOpened('error'); assert.equal(tries, PUSH_RETRY_WAITS_MS.length + 1, 'opening the app tries straight away');
  c.advance(20_000); assert.equal(tries, PUSH_RETRY_WAITS_MS.length + 2, 'and the waits start over');
}

// 2) The connection comes back on the third try: the loop stops and nothing is left waiting.
{
  const c = clock(); let tries = 0;
  const loop = createPushRetryLoop({ tryAgain: () => { tries += 1; loop.onStatus(tries === 3 ? 'enabled' : 'error'); }, setTimer: c.setTimer, clearTimer: c.clearTimer });
  loop.onStatus('error');
  c.advance(3600_000);
  assert.equal(tries, 3, 'stops as soon as it works');
  assert.equal(c.pending(), 0);
  // A later failure starts from the short wait again.
  loop.onStatus('error'); c.advance(20_000); assert.equal(tries, 4);
}

// 3) Several failure reports in a row keep a single timer.
{
  const c = clock(); let tries = 0;
  const loop = createPushRetryLoop({ tryAgain: () => { tries += 1; }, setTimer: c.setTimer, clearTimer: c.clearTimer });
  loop.onStatus('error'); loop.onStatus('error'); loop.onStatus('error');
  assert.equal(c.pending(), 1);
  c.advance(20_000); assert.equal(tries, 1);
}

// 4) Things waiting cannot fix are never retried, and they cancel a waiting try.
for (const status of ['permission-denied', 'unsupported', 'missing-project-id', 'development-build-required', 'enabled', null]) {
  const c = clock(); let tries = 0;
  const loop = createPushRetryLoop({ tryAgain: () => { tries += 1; }, setTimer: c.setTimer, clearTimer: c.clearTimer });
  loop.onStatus(status); loop.onAppOpened(status);
  c.advance(24 * 3600_000);
  assert.equal(tries, 0, `no retry for ${status}`);
  loop.onStatus('error'); assert.equal(c.pending(), 1);
  loop.onStatus(status); assert.equal(c.pending(), 0, `${status} cancels the waiting try`);
}

// 5) After stop (sign-out, another account) nothing runs any more.
{
  const c = clock(); let tries = 0;
  const loop = createPushRetryLoop({ tryAgain: () => { tries += 1; }, setTimer: c.setTimer, clearTimer: c.clearTimer });
  loop.onStatus('error'); loop.stop();
  assert.equal(c.pending(), 0);
  loop.onStatus('error'); loop.onAppOpened('error');
  c.advance(24 * 3600_000);
  assert.equal(tries, 0);
}

console.log('push retry: ok');
