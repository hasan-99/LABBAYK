import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

const load = async (path) => {
  const source = await readFile(new URL(path, import.meta.url), 'utf8');
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
  return import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`);
};
const { createUpdateEngine, readUpdateMode, restartSafety, TIMING } = await load('../src/lib/ota-engine.ts');
const holds = await load('../src/lib/update-holds.ts');

const unhandled = [];
process.on('unhandledRejection', (error) => { unhandled.push(error); });

const MIN = 60_000;
const A = { id: 'aaaaaaaa', createdAt: 1000 }, B = { id: 'bbbbbbbb', createdAt: 2000 }, C = { id: 'cccccccc', createdAt: 3000 };

/** A phone on a fake clock: timers run only when the test moves time forward. */
function world(options = {}) {
  let now = 1_000_000;
  let seq = 0;
  const timers = new Map();
  const w = {
    running: { id: options.running ?? A.id, createdAt: A.createdAt, embedded: false, emergency: false, emergencyReason: null },
    saved: options.saved ?? null,
    server: options.server ?? null,          // the newest version on the update server
    native: { busy: false, pending: options.pending ?? null },
    active: true, offline: false, safety: 'safe',
    checks: 0, fetches: 0, reloads: 0, inFlight: 0, maxInFlight: 0,
    checkFails: false, fetchFails: 0, checkHangs: false, fetchTakes: 0,
    events: [], saves: 0,
  };
  const flight = async (work) => { w.inFlight += 1; w.maxInFlight = Math.max(w.maxInFlight, w.inFlight); try { return await work(); } finally { w.inFlight -= 1; } };
  const sleep = (ms) => new Promise((resolve) => { timers.set(++seq, { at: now + ms, run: resolve }); });
  w.engine = createUpdateEngine({
    now: () => now,
    random: () => 0.5,
    setTimer: (run, ms) => { const id = ++seq; timers.set(id, { at: now + ms, run }); return id; },
    clearTimer: (id) => { timers.delete(id); },
    check: () => flight(async () => {
      w.checks += 1;
      if (w.checkHangs) await new Promise(() => {});
      if (w.checkFails) throw new Error('ERR_UPDATES_CHECK Failed to check for update https://u.expo.dev/x');
      const s = w.server;
      if (!s || s.id === w.running.id) return { available: false };
      return { available: true, ...s };
    }),
    fetch: () => flight(async () => {
      w.fetches += 1;
      if (w.fetchTakes) await sleep(w.fetchTakes);
      if (w.fetchFails > 0) { w.fetchFails -= 1; throw new Error('ERR_UPDATES_FETCH Failed to download asset'); }
      if (w.fetchSaysOld) return { isNew: false, id: null, createdAt: null };
      if (!w.nativeLags) w.native.pending = { ...w.server };
      return { isNew: true, ...w.server };
    }),
    reload: async () => { w.reloads += 1; w.reloadedInto = JSON.parse(JSON.stringify(w.saved?.activation ?? null)); if (w.reloadFails) throw new Error('ERR_UPDATES_RELOAD'); },
    native: () => w.native,
    running: w.running,
    load: async () => w.saved,
    save: async (saved) => { w.saves += 1; w.saved = JSON.parse(JSON.stringify(saved)); },
    active: () => w.active,
    offline: () => w.offline,
    safety: () => w.safety,
    report: (event) => { w.events.push(event); },
  });
  /** Moves the clock forward, running every timer that comes due, in order. */
  w.pass = async (ms) => {
    const end = now + ms;
    for (;;) {
      await new Promise((resolve) => setImmediate(resolve));
      const due = [...timers.entries()].filter(([, t]) => t.at <= end).sort((x, y) => x[1].at - y[1].at)[0];
      if (!due) break;
      timers.delete(due[0]);
      now = Math.max(now, due[1].at);
      due[1].run();
    }
    now = end;
    await new Promise((resolve) => setImmediate(resolve));
  };
  w.now = () => now;
  w.types = () => w.events.map((event) => event.type);
  return w;
}

// 1. Nothing new: one small question, no download, and the next question only at the regular pace.
{
  const w = world();
  await w.engine.start();
  await w.pass(TIMING.firstLook - 1);
  assert.equal(w.checks, 0, 'the native start-up check has its turn first');
  await w.pass(2);
  assert.equal(w.checks, 1);
  assert.equal(w.fetches, 0);
  await w.pass(10 * MIN);
  assert.equal(w.checks, 1, 'no second question before the regular pace');
  await w.pass(10 * MIN);
  assert.equal(w.checks, 2);
  assert.equal(w.reloads, 0);
}

// 2. A new version: downloaded once, waits while the person is busy, takes over at the first quiet moment.
{
  const w = world({ server: B });
  w.safety = 'in-use';
  await w.engine.start();
  await w.pass(TIMING.firstLook + 10);
  assert.equal(w.fetches, 1);
  assert.equal(w.reloads, 0, 'not while the screen is in use');
  assert.equal(w.engine.snapshot().blockedBy, 'in-use');
  w.engine.onQuiet(); await w.pass(10);
  assert.equal(w.reloads, 0);
  w.safety = 'safe';
  w.engine.onQuiet(); await w.pass(10);
  assert.equal(w.reloads, 1, 'no five-minute wait once it is quiet');
  assert.equal(w.saved.activation.id, B.id);
  w.engine.onQuiet(); w.engine.onForeground(60 * MIN); await w.pass(10);
  assert.equal(w.reloads, 1, 'one restart, not two');
  assert.deepEqual(w.types().filter((t) => t !== 'up-to-date'), ['download-started', 'downloaded', 'activating']);

  // 3. The next start runs the new version: reported once, and the note is cleared.
  const after = world({ running: B.id, saved: w.saved, server: B });
  await after.engine.start();
  assert.equal(after.events[0].type, 'activated');
  assert.equal(after.events[0].via, 'restart');
  assert.equal(after.saved.activation, undefined);
  await after.pass(TIMING.firstLook + 10);
  assert.equal(after.fetches, 0, 'what is running is not downloaded again');
  assert.equal(after.reloads, 0);
}

// 4. The new version did not start (the old one came back): reported, and never restarted into again.
{
  const before = world({ server: B });
  await before.engine.start(); await before.pass(TIMING.firstLook + 10);
  assert.equal(before.reloads, 1);
  const w = world({ running: A.id, saved: before.saved, server: B, pending: B });
  await w.engine.start();
  assert.equal(w.events[0].type, 'activation-failed');
  assert.deepEqual(w.saved.failedIds, [B.id]);
  await w.pass(2 * 60 * MIN);
  w.engine.onForeground(60 * MIN); w.engine.onQuiet(); await w.pass(MIN);
  assert.equal(w.reloads, 0, 'no restart loop into a version that failed');
  assert.equal(w.engine.snapshot().blockedBy, 'failed-before');
  // A later, fixed version is still taken.
  w.server = C; w.fetchTakes = 0;
  await w.pass(20 * MIN);
  assert.equal(w.native.pending.id, C.id);
  assert.equal(w.reloads, 1);
}

// 5. The update server is down for hours: a few spaced attempts, never a tight loop, and nothing thrown.
{
  const w = world({ server: B });
  w.checkFails = true;
  await w.engine.start();
  const at = [];
  let seen = 0;
  for (let minute = 0; minute < 180; minute++) { await w.pass(MIN); if (w.checks > seen) { at.push(minute); seen = w.checks; } }
  assert.ok(w.checks <= 20, `too many attempts in three hours: ${w.checks}`);
  assert.ok(w.checks >= 10, `gave up: ${w.checks}`);
  const firstHour = at.filter((m) => m < 60).length;
  assert.ok(firstHour <= 9, `too many attempts in the first hour: ${firstHour}`);
  assert.equal(w.maxInFlight, 1);
  assert.equal(w.fetches, 0);
  assert.match(w.engine.snapshot().lastError.error, /ERR_UPDATES_CHECK/);
  assert.doesNotMatch(w.engine.snapshot().lastError.error, /https?:/, 'no addresses in the report');
  // It comes back: the very next attempt succeeds and the count starts over.
  w.checkFails = false;
  await w.pass(16 * MIN);
  assert.equal(w.engine.snapshot().failures, 0);
  assert.equal(w.native.pending.id, B.id);
}

// 6. The connection drops in the middle of the download, twice: tried again later, then it works.
{
  const w = world({ server: B });
  w.fetchFails = 2; w.safety = 'in-use';
  await w.engine.start();
  await w.pass(TIMING.firstLook + 10);
  assert.equal(w.fetches, 1);
  assert.equal(w.events.at(-1).type, 'download-failed');
  await w.pass(TIMING.backoff[0] * 0.5);
  assert.equal(w.fetches, 1, 'not retried at once');
  await w.pass(TIMING.backoff[0]);
  assert.equal(w.fetches, 2);
  await w.pass(TIMING.backoff[1] * 1.3);
  assert.equal(w.fetches, 3);
  assert.equal(w.native.pending.id, B.id);
  assert.equal(w.engine.snapshot().failures, 0);
  await w.pass(60 * MIN);
  assert.equal(w.fetches, 3, 'a finished download is not downloaded again');
  assert.equal(w.maxInFlight, 1);
}

// 7. The network comes back: tried soon, not at the end of the long wait. Offline: no request at all.
{
  const w = world({ server: B });
  w.offline = true; w.safety = 'in-use';
  await w.engine.start();
  await w.pass(30 * MIN);
  assert.equal(w.checks, 0, 'no request while the phone has no network');
  w.offline = false;
  w.engine.onNetworkBack();
  await w.pass(TIMING.networkSettle + 10);
  assert.equal(w.checks, 1);
  assert.equal(w.fetches, 1);
}
{
  const w = world({ server: B });
  w.checkFails = true;
  await w.engine.start();
  await w.pass(30 * MIN);
  const before = w.checks;
  w.checkFails = false;
  w.engine.onNetworkBack(); w.engine.onNetworkBack(); w.engine.onNetworkBack();
  await w.pass(TIMING.networkSettle + TIMING.minGap);
  assert.equal(w.checks, before + 1, 'three signals, one attempt');
}

// 8. Opening and leaving the app again and again does not multiply the questions.
{
  const w = world();
  await w.engine.start();
  await w.pass(TIMING.firstLook + 10);
  assert.equal(w.checks, 1);
  for (let i = 0; i < 12; i++) { w.active = false; await w.pass(4_000); w.active = true; w.engine.onForeground(4_000); await w.pass(4_000); }
  assert.equal(w.checks, 1, 'twelve quick returns inside two minutes: no new question');
  await w.pass(2 * MIN);
  w.active = false; await w.pass(MIN); w.active = true; w.engine.onForeground(MIN); await w.pass(100);
  assert.equal(w.checks, 2, 'a return after three minutes asks once');
}

// 9. In the background nothing runs; the return asks at once.
{
  const w = world({ server: B });
  await w.engine.start();
  w.active = false;
  await w.pass(3 * 60 * MIN);
  assert.equal(w.checks, 0);
  w.active = true; w.safety = 'in-use';
  w.engine.onForeground(3 * 60 * MIN);
  await w.pass(100);
  assert.equal(w.checks, 1);
  assert.equal(w.fetches, 1);
}

// 10. A version already downloaded before this start: not downloaded again, taken on the return to the app.
{
  const w = world({ server: B, pending: B });
  w.safety = 'in-use';
  await w.engine.start();
  await w.pass(TIMING.firstLook + 10);
  assert.equal(w.checks, 1);
  assert.equal(w.fetches, 0);
  w.safety = 'safe';
  w.active = false; await w.pass(MIN); w.active = true;
  w.engine.onForeground(MIN); await w.pass(10);
  assert.equal(w.reloads, 1);
}

// 11. Two versions published one after the other: the second replaces the first, one restart into the newest.
{
  const w = world({ server: B });
  w.safety = 'in-use';
  await w.engine.start();
  await w.pass(TIMING.firstLook + 10);
  assert.equal(w.native.pending.id, B.id);
  w.server = C;
  await w.pass(16 * MIN);
  assert.equal(w.fetches, 2);
  assert.equal(w.native.pending.id, C.id);
  w.safety = 'safe'; w.engine.onQuiet(); await w.pass(10);
  assert.equal(w.reloads, 1);
  assert.equal(w.saved.activation.id, C.id);
}

// 12. The native side is downloading by itself at start: we wait for it instead of starting a second download.
{
  const w = world({ server: B });
  w.native.busy = true;
  await w.engine.start();
  await w.pass(MIN);
  assert.equal(w.checks, 0);
  w.native.busy = false; w.native.pending = { ...B };
  w.engine.onNativeChange(); await w.pass(TIMING.nativeBusy + 10);
  assert.equal(w.fetches, 0);
  assert.equal(w.reloads, 1);
  assert.ok(w.types().includes('downloaded'));
}

// 13. An order is being sent when the download finishes: nothing restarts until it has been sent.
{
  const w = world({ server: B });
  w.fetchTakes = 30_000;
  await w.engine.start();
  await w.pass(TIMING.firstLook + 10);
  w.safety = 'busy:saving';
  await w.pass(31_000);
  assert.equal(w.native.pending.id, B.id);
  assert.equal(w.reloads, 0);
  w.engine.onForeground(10 * MIN); await w.pass(10);
  assert.equal(w.reloads, 0, 'not even on a return to the app');
  w.safety = 'safe'; w.engine.onQuiet(); await w.pass(10);
  assert.equal(w.reloads, 1);
}

// 14. Restarts are limited: a third one inside ten minutes does not happen.
{
  const stamp = 1_000_000;
  const w = world({ server: B, pending: B, saved: { reloads: [stamp - 2 * MIN, stamp - MIN], runningId: A.id } });
  await w.engine.start();
  w.engine.onQuiet(); await w.pass(10);
  assert.equal(w.reloads, 0);
  assert.equal(w.engine.snapshot().blockedBy, 'restart-limit');
  assert.equal(w.types().filter((t) => t === 'restart-limit').length, 1);
  await w.pass(10 * MIN);
  w.engine.onQuiet(); await w.pass(10);
  assert.equal(w.reloads, 1, 'allowed again later');
}

// 15. A check that never answers: counted as a failure after a while, and no second one piles up on it.
{
  const w = world({ server: B });
  w.checkHangs = true;
  await w.engine.start();
  await w.pass(TIMING.firstLook + TIMING.checkTimeout + 100);
  assert.equal(w.engine.snapshot().failures, 1);
  w.native.busy = true; // the native side still shows the hung check
  await w.pass(10 * MIN);
  assert.equal(w.checks, 1);
}

// 16. Everything at once (return, network, timer, hint): still one request in flight.
{
  const w = world({ server: B });
  w.fetchTakes = 20_000; w.safety = 'in-use';
  await w.engine.start();
  await w.pass(TIMING.firstLook + 10);
  for (let i = 0; i < 5; i++) { w.engine.onForeground(10 * MIN); w.engine.onNetworkBack(); w.engine.onHint(C); w.engine.onQuiet(); await w.pass(3_000); }
  await w.pass(MIN);
  assert.equal(w.maxInFlight, 1);
  assert.equal(w.fetches, 1);
}

// 17. The backend says a newer version exists: looked for now, not at the end of the regular wait.
{
  const w = world();
  w.safety = 'in-use';
  await w.engine.start();
  await w.pass(TIMING.firstLook + MIN);
  assert.equal(w.checks, 1);
  w.engine.onHint({ id: A.id, createdAt: A.createdAt }); await w.pass(MIN);
  assert.equal(w.checks, 1, 'a hint about what is already running changes nothing');
  w.server = B;
  w.engine.onHint(B); await w.pass(100);
  assert.equal(w.checks, 2);
  assert.equal(w.fetches, 1);
}

// 18. Opened after being closed, with the new version started by the phone itself: reported as taken.
{
  const w = world({ running: B.id, saved: { runningId: A.id, downloaded: { id: B.id, at: 1_000_000 - 5 * MIN, ms: 40_000 } } });
  await w.engine.start();
  assert.equal(w.events[0].type, 'activated');
  assert.equal(w.events[0].via, 'cold-start');
  assert.equal(w.events[0].waitedMs, 5 * MIN);
  assert.equal(w.events[0].downloadMs, 40_000);
}

// 19. The server offers a version the phone refuses to take as new: no restart, no loop, the regular pace goes on.
{
  const w = world({ server: B });
  w.fetchSaysOld = true;
  await w.engine.start();
  await w.pass(60 * MIN);
  assert.equal(w.reloads, 0);
  assert.equal(w.engine.snapshot().pending, null);
  assert.ok(w.fetches >= 2 && w.fetches <= 5, `fetches: ${w.fetches}`);
  assert.equal(w.engine.snapshot().failures, 0);
}

// 20. The phone's own updater is still on a request (one this code gave up waiting for): no restart is
// queued behind it; it happens once the updater is free.
{
  const w = world({ pending: B });
  w.native.busy = true;
  await w.engine.start();
  await w.pass(3 * MIN);
  w.engine.onQuiet(); w.engine.onForeground(MIN);
  await w.pass(1000);
  assert.equal(w.reloads, 0, 'no restart while the native updater is busy');
  assert.equal(w.engine.snapshot().blockedBy, 'updater-busy');
  assert.equal(w.checks, 0, 'and no second request on top of it');
  w.native.busy = false; w.engine.onNativeChange();
  await w.pass(1000);
  assert.equal(w.reloads, 1);
}

// 21. A connection that comes and goes: each return of the network does not start the download again.
{
  const w = world({ server: B });
  w.fetchFails = 1000; w.fetchTakes = 30_000;
  await w.engine.start();
  for (let i = 0; i < 90; i += 1) { await w.pass(40_000); w.engine.onNetworkBack(); }
  assert.ok(w.fetches >= 8 && w.fetches <= 22, `between 8 and 22 download attempts in an hour of flapping, got ${w.fetches}`);
  assert.equal(w.maxInFlight, 1);
}

// 22. An older version was waiting when a newer one finished downloading, and the phone's own state has
// not caught up yet: the restart is recorded for the newer one.
{
  const w = world({ pending: B, server: C });
  w.nativeLags = true; w.safety = 'in-use';
  await w.engine.start();
  await w.pass(TIMING.firstLook + 1000);
  assert.equal(w.fetches, 1);
  assert.equal(w.engine.snapshot().pending.id, C.id);
  w.safety = 'safe'; w.engine.onQuiet();
  await w.pass(100);
  assert.equal(w.reloads, 1);
  assert.equal(w.reloadedInto.id, C.id);
  assert.equal(w.events.filter((e) => e.type === 'downloaded').at(-1).id, C.id);
}

// 23. The restart itself fails: tried again rarely, not every ten seconds, and the looks go on.
{
  const w = world({ pending: B });
  w.reloadFails = true;
  await w.engine.start();
  for (let i = 0; i < 360; i += 1) { await w.pass(10_000); w.engine.onQuiet(); }
  assert.ok(w.reloads >= 2 && w.reloads <= 8, `a handful of restart attempts in an hour, got ${w.reloads}`);
  assert.ok(w.checks >= 3, 'the regular looks continue');
  assert.notEqual(w.engine.snapshot().nextLookAt, null);
  assert.equal((w.saved.reloads ?? []).length, 0, 'failed attempts do not count as restarts');
}

// 24. Storage holds something that is not this code's note: ignored, the updater still works.
for (const junk of ['text', 7, [1, 2], { reloads: 'x', failedIds: 5, activation: 3, downloaded: 'y' }, { reloads: [1e15, 1e15, 1e15, 1e15, 1e15] }]) {
  const w = world({ saved: junk, pending: B });
  await w.engine.start();
  await w.pass(TIMING.firstLook + 1000);
  assert.equal(w.checks, 1);
  w.engine.onQuiet(); await w.pass(100);
  assert.equal(w.reloads, 1, `works with ${JSON.stringify(junk)} in storage (a clock that was wrong does not block restarts)`);
}

// 25. The backend keeps naming a version the update server does not offer to this phone: one look, not one per report.
{
  const w = world();
  await w.engine.start();
  await w.pass(TIMING.firstLook + 1000);
  assert.equal(w.checks, 1);
  for (let i = 0; i < 5; i += 1) { await w.pass(MIN); w.engine.onHint({ id: 'ffffffff', createdAt: 9000 }); }
  await w.pass(1000);
  assert.equal(w.checks, 2);
}

// ---------- is this moment safe? ----------
{
  const T = 10_000_000;
  const facts = (over = {}) => ({ now: T, awayMs: null, hardHold: false, holdNames: [], softHold: false, keyboardOpen: false, typedAt: 0, lastSaveAt: 0, lastScreenChangeAt: 0, lastTouchAt: T - 10 * MIN, returnedAt: 0, returnedAwayMs: 0, ...over });
  const S = (over) => restartSafety(facts(over));
  // the app is open and nobody is touching it
  assert.equal(S(), 'safe');
  assert.equal(S({ lastTouchAt: T - 179_000 }), 'in-use');
  assert.equal(S({ lastTouchAt: T - 181_000 }), 'safe');
  // coming back
  assert.equal(S({ awayMs: 5_000, lastTouchAt: T }), 'in-use', 'a glance at another app is not enough');
  assert.equal(S({ awayMs: 21_000, lastTouchAt: T }), 'safe', 'no five-minute wait');
  // work in flight always wins: an order being sent, a driver accepting, a shop pricing, an upload, a sign-in
  for (const awayMs of [null, 21_000, 3 * 60 * MIN, 48 * 60 * MIN]) {
    assert.match(S({ awayMs, hardHold: true, holdNames: ['saving'] }), /^busy:saving/);
    assert.match(S({ awayMs, hardHold: true, holdNames: ['customer-order', 'signed-out'] }), /^busy:customer-order,signed-out/);
  }
  assert.equal(S({ lastSaveAt: T - 1_000 }), 'just-saved');
  assert.equal(S({ lastSaveAt: T - 2_000 }), 'safe');
  // an open window, an inner page, a filled basket: waits while the person is around, not for ever
  assert.equal(S({ softHold: true }), 'window-open');
  assert.equal(S({ softHold: true, awayMs: 21_000 }), 'window-open');
  assert.equal(S({ softHold: true, awayMs: 179 * MIN }), 'window-open');
  assert.equal(S({ softHold: true, awayMs: 181 * MIN }), 'safe', 'a basket left since yesterday does not block the update');
  // typing
  assert.equal(S({ keyboardOpen: true }), 'typing');
  assert.equal(S({ keyboardOpen: true, awayMs: 21_000 }), 'typing');
  assert.equal(S({ typedAt: T - 5 * MIN }), 'typed', 'typed five minutes ago and not saved');
  assert.equal(S({ typedAt: T - 5 * MIN, lastSaveAt: T - 4 * MIN }), 'safe', 'typed, then saved');
  assert.equal(S({ typedAt: T - 5 * MIN, lastScreenChangeAt: T - 4 * MIN }), 'safe', 'typed, then left that page');
  assert.equal(S({ typedAt: T - 11 * MIN }), 'safe');
  assert.equal(S({ typedAt: T - 25 * MIN, awayMs: 20 * MIN }), 'typed', 'time away does not make the text older');
  assert.equal(S({ typedAt: T - 200 * MIN, awayMs: 190 * MIN }), 'safe', 'gone for a long while');
  // back from another app while the app's own refreshes were in flight: the moment after they end still counts
  const back = { returnedAt: T - 4_000, returnedAwayMs: 25_000, lastTouchAt: T - 4_000 };
  assert.match(S({ ...back, hardHold: true, holdNames: ['saving'] }), /^busy/, 'not while the refresh is in flight');
  assert.equal(S(back), 'safe', 'right after it');
  assert.equal(S({ ...back, lastTouchAt: T - 1_000 }), 'in-use', 'the person already touched the screen');
  assert.equal(S({ ...back, returnedAt: T - 16_000, lastTouchAt: T - 16_000 }), 'in-use', 'too long ago to count as coming back');
  assert.equal(S({ ...back, returnedAwayMs: 5_000 }), 'in-use', 'a glance away stays a glance');
  assert.equal(S({ ...back, softHold: true }), 'window-open');
}

// ---------- which updater runs ----------
{
  assert.deepEqual(readUpdateMode({ mode: 'smart', reports: true }), { mode: 'smart', reports: true });
  assert.deepEqual(readUpdateMode({ mode: 'classic', reports: false, latest_id: null }), { mode: 'classic', reports: false });
  assert.deepEqual(readUpdateMode({ mode: 'smart' }), { mode: 'smart', reports: true });
  // anything else is "not told": the phone stays on what it knew, or on the classic updater
  for (const junk of [null, undefined, 'smart', 7, [], ['smart'], {}, { mode: 'testers' }, { mode: 'SMART' }, { mode: true }, { latest_id: 'x' }]) assert.equal(readUpdateMode(junk), null, JSON.stringify(junk));
}

// ---------- holds ----------
{
  let calls = 0;
  holds.onUpdateHoldsChanged(() => { calls += 1; });
  assert.equal(holds.hasHardUpdateHold(), false);
  holds.setUpdateHold('basket', true);
  holds.setUpdateHold('basket', true);
  holds.setUpdateHold('window:1', true, 'soft');
  assert.equal(holds.hasHardUpdateHold(), true);
  assert.equal(holds.hasSoftUpdateHold(), true);
  assert.deepEqual(holds.updateHoldNames(), ['basket', 'window']);
  holds.setUpdateHold('basket', false);
  assert.equal(holds.hasHardUpdateHold(), false);
  holds.setUpdateHold('window:1', false, 'soft');
  assert.equal(calls, 4);
  // the classic updater waits for what it always waited for, and for nothing the new one added
  assert.equal(holds.hasClassicUpdateHold(), false);
  for (const added of ['window:9', 'saving#1', 'driver-order:orders', 'admin-page', 'customer-page', 'order-unconfirmed']) {
    holds.setUpdateHold(added, true, 'soft');
    assert.equal(holds.hasClassicUpdateHold(), false, added);
    holds.setUpdateHold(added, false, 'soft');
  }
  for (const known of ['customer-order', 'basket', 'signed-out', 'photo-picker']) {
    holds.setUpdateHold(known, true);
    assert.equal(holds.hasClassicUpdateHold(), true, known);
    holds.setUpdateHold(known, false);
  }
  assert.equal(holds.hasClassicUpdateHold(), false);

  // Requests that change something hold the new version until they are answered; plain reads do not.
  let release;
  const slow = holds.holdUpdatesWhileSaving(() => new Promise((resolve) => { release = () => resolve({ status: 200 }); }));
  const sending = slow('https://x.supabase.co/rest/v1/rpc/create_customer_order', { method: 'POST' });
  assert.equal(holds.hasHardUpdateHold(), true, 'held while an order is being sent');
  assert.equal(holds.savingNow(), true);
  release(); await sending;
  assert.equal(holds.hasHardUpdateHold(), false);
  assert.ok(holds.lastSaveFinishedAt() > 0);
  const failing = holds.holdUpdatesWhileSaving(async () => { throw new Error('offline'); });
  await assert.rejects(failing('https://x.supabase.co/auth/v1/token?grant_type=refresh_token', { method: 'POST' }));
  assert.equal(holds.hasHardUpdateHold(), false, 'released when the request fails too');
  let seenDuring = null;
  const read = holds.holdUpdatesWhileSaving(async () => { seenDuring = holds.hasHardUpdateHold(); return { status: 200 }; });
  await read('https://x.supabase.co/rest/v1/orders?select=id');
  assert.equal(seenDuring, false, 'a read is not a hold');
  await read('https://x.supabase.co/rest/v1/rpc/report_app_update', { method: 'POST' });
  assert.equal(seenDuring, false, 'the update report never holds the update back');
}

// what counts as "the person just saved"
{
  const call = holds.holdUpdatesWhileSaving(async () => ({ ok: true }));
  const before = holds.lastSaveFinishedAt();
  await new Promise((resolve) => setTimeout(resolve, 5));
  for (const url of ['https://x.supabase.co/rest/v1/rpc/my_store_orders', 'https://x.supabase.co/rest/v1/rpc/get_welcome_offer', 'https://x.supabase.co/rest/v1/rpc/my_store',
    'https://x.supabase.co/rest/v1/rpc/admin_find_gift_customers', 'https://x.supabase.co/rest/v1/rpc/register_push_token', 'https://x.supabase.co/auth/v1/token?grant_type=refresh_token']) {
    await call(url, { method: 'POST' });
    assert.equal(holds.lastSaveFinishedAt(), before, `${url.split('/').pop()} is a read, not a save`);
  }
  for (const url of ['https://x.supabase.co/rest/v1/rpc/my_store_save_item', 'https://x.supabase.co/rest/v1/rpc/my_store_update_info', 'https://x.supabase.co/rest/v1/rpc/create_customer_order',
    'https://x.supabase.co/rest/v1/rpc/accept_order_offer', 'https://x.supabase.co/rest/v1/rpc/admin_send_order_to_store', 'https://x.supabase.co/rest/v1/rpc/something_new',
    'https://x.supabase.co/rest/v1/addresses', 'https://x.supabase.co/auth/v1/token?grant_type=password', 'https://x.supabase.co/auth/v1/verify']) {
    const was = holds.lastSaveFinishedAt();
    await new Promise((resolve) => setTimeout(resolve, 3));
    await call(url, { method: 'POST' });
    assert.ok(holds.lastSaveFinishedAt() > was, `${url.split('/').pop()} is a save`);
  }
}

// ---------- «حدّث الآن»: the person asks for the newest version themselves ----------
{
  const { updateNow } = await load('../src/lib/update-now.ts');
  const fast = { checkTimeout: 40, fetchTimeout: 60, pause: 1 };
  const never = () => new Promise(() => {});
  const go = async (over = {}) => {
    const seen = []; const did = [];
    const deps = {
      check: async () => { did.push('check'); return { isAvailable: true }; },
      fetch: async () => { did.push('fetch'); return { isNew: true }; },
      reload: async () => { did.push('reload'); },
      busy: () => false, pending: () => false,
      tell: (step) => seen.push(step), wait: async () => {},
      beforeRestart: async () => { did.push('note'); },
      ...over,
    };
    const ended = await updateNow(deps, fast);
    return { ended, seen: seen.join(' > '), did: did.join(' > ') };
  };
  // a new version: look, download, remember the page, restart
  assert.deepEqual(await go(), { ended: 'restarting', seen: 'checking > downloading > restarting', did: 'check > fetch > note > reload' });
  // nothing new: no download, no restart
  assert.deepEqual(await go({ check: async () => ({ isAvailable: false }) }), { ended: 'latest', seen: 'checking > latest', did: '' });
  // the server offered one but the phone already runs it
  assert.deepEqual(await go({ fetch: async () => ({ isNew: false }) }), { ended: 'latest', seen: 'checking > downloading > latest', did: 'check' });
  // already downloaded and waiting: no look at the server at all (works without a connection), straight to the restart
  assert.deepEqual(await go({ pending: () => true, check: async () => { throw new Error('offline'); } }), { ended: 'restarting', seen: 'restarting', did: 'note > reload' });
  // downloaded by the app itself while this one was looking
  let waiting = false;
  assert.deepEqual(await go({ check: async () => { waiting = true; return { isAvailable: false }; }, pending: () => waiting }), { ended: 'restarting', seen: 'checking > restarting', did: 'note > reload' });
  // an order is being sent: nothing is even looked at
  assert.deepEqual(await go({ busy: () => true }), { ended: 'busy', seen: 'busy', did: '' });
  // something started while it was downloading: downloaded, but no restart
  let sending = false;
  assert.deepEqual(await go({ fetch: async () => { sending = true; return { isNew: true }; }, busy: () => sending }), { ended: 'busy', seen: 'checking > downloading > busy', did: 'check' });
  // something started while «التحديث جاهز» was on the screen: no restart
  let late = false;
  assert.deepEqual(await go({ wait: async () => { late = true; }, busy: () => late }), { ended: 'busy', seen: 'checking > downloading > restarting > busy', did: 'check > fetch' });
  // no connection, a download that fails, a restart that fails: said plainly, nothing else happens
  assert.deepEqual(await go({ check: async () => { throw new Error('network'); } }), { ended: 'failed', seen: 'checking > failed', did: '' });
  assert.deepEqual(await go({ fetch: async () => { throw new Error('cut'); } }), { ended: 'failed', seen: 'checking > downloading > failed', did: 'check' });
  assert.deepEqual(await go({ reload: async () => { throw new Error('no'); } }), { ended: 'failed', seen: 'checking > downloading > restarting > failed', did: 'check > fetch > note' });
  // a look or a download that never answers does not leave the row working for ever
  assert.equal((await go({ check: never })).ended, 'failed');
  assert.equal((await go({ fetch: never })).ended, 'failed');
  // a rollback to the version inside the app counts as something to restart into
  assert.equal((await go({ check: async () => ({ isAvailable: false, isRollBackToEmbedded: true }), fetch: async () => ({ isNew: false, isRollBackToEmbedded: true }) })).ended, 'restarting');
  // remembering the page fails: the restart still happens
  assert.equal((await go({ beforeRestart: async () => { throw new Error('storage'); } })).did, 'check > fetch > reload');
}

await new Promise((resolve) => setImmediate(resolve));
assert.equal(unhandled.length, 0, `unhandled rejection: ${unhandled[0]}`);
console.log('ota engine: all scenarios passed');
