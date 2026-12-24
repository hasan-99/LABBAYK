// The decisions of the app updater, with nothing of the phone in it: when to ask the update server,
// when to download, when to try again after a failure, and when the downloaded version may take over.
// Everything it touches (the clock, timers, the Expo calls, storage) is handed in, so the same code
// runs on the phone (app-updates.ts) and in the tests (scripts/test-ota-engine.mjs) on a fake clock.
//
// Rules it keeps:
// - one check or download at a time, never two;
// - nothing while the app is in the background, and nothing while the phone says it has no network;
// - a failure is tried again later and later (with a random part), never in a tight loop;
// - a version that is already downloaded is not downloaded again;
// - the new version takes over only when the caller says the moment is safe;
// - a version that failed to start is not restarted into again, and restarts are limited per hour.

export type UpdateRef = { id: string | null; createdAt: number | null };
export type CheckResult = { available: false } | ({ available: true; rollback?: boolean } & UpdateRef);
export type FetchResult = { isNew: boolean; rollback?: boolean } & UpdateRef;
export type NativeState = {
  /** The native side is checking, downloading or restarting by itself (its own start-up check included). */
  busy: boolean;
  /** A downloaded version waiting to be started, as the native side reports it. */
  pending: UpdateRef | null;
};
export type Running = { id: string | null; createdAt: number | null; embedded: boolean; emergency: boolean; emergencyReason: string | null };

/** What survives a restart of the app. */
export type Saved = {
  /** The restart that was asked for, so the next start can tell whether it worked. */
  activation?: { id: string | null; at: number; from: string | null };
  /** When each automatic restart happened (kept for an hour). */
  reloads?: number[];
  /** Versions that did not start after a restart: never restarted into again. */
  failedIds?: string[];
  /** When the waiting version finished downloading. */
  downloaded?: { id: string | null; at: number; ms: number | null };
  /** The version that was running the last time the app started. */
  runningId?: string | null;
};

export type EngineEvent =
  | { type: 'check-failed' | 'download-failed' | 'reload-failed'; error: string; failures: number }
  | { type: 'download-started' } & UpdateRef
  | { type: 'downloaded'; ms: number } & UpdateRef
  | { type: 'download-stalled' }
  | { type: 'activating'; id: string | null }
  | { type: 'activated'; id: string | null; via: 'restart' | 'cold-start'; waitedMs: number | null; downloadMs: number | null }
  | { type: 'activation-failed'; id: string | null; reason: string }
  | { type: 'restart-limit' }
  | { type: 'up-to-date' };

export type EngineDeps = {
  now: () => number;
  random: () => number;
  setTimer: (run: () => void, ms: number) => unknown;
  clearTimer: (handle: unknown) => void;
  check: () => Promise<CheckResult>;
  fetch: () => Promise<FetchResult>;
  reload: () => Promise<void>;
  native: () => NativeState;
  running: Running;
  load: () => Promise<Saved | null>;
  save: (saved: Saved) => Promise<void>;
  /** The app is on screen. */
  active: () => boolean;
  /** True only when the phone itself says there is no network at all. */
  offline: () => boolean;
  /** 'safe', or a short word for what is in the way. `awayMs` is set when the person just came back to the app. */
  safety: (awayMs: number | null) => string;
  /** Last thing before the restart: remember where the person was. */
  beforeReload?: () => Promise<void>;
  report: (event: EngineEvent) => void;
};

export const TIMING = {
  /** The native side checks by itself when the app starts; the first look of our own comes after it. */
  firstLook: 8_000,
  /** While the app stays open. */
  regular: 15 * 60_000,
  /** Coming back to the app looks again only if the last look is older than this. */
  foregroundGap: 3 * 60_000,
  /** Never two attempts closer than this, whatever triggers them. */
  minGap: 15_000,
  /** After the network comes back, wait a moment for it to settle. */
  networkSettle: 2_000,
  /** Waits after the 1st, 2nd, ... failure in a row; after the last one the regular pace applies. */
  backoff: [20_000, 45_000, 90_000, 3 * 60_000, 6 * 60_000, 12 * 60_000],
  /** The native side is busy: look at it again after this. */
  nativeBusy: 5_000,
  checkTimeout: 45_000,
  /** A download with no end in sight is reported (it cannot be cancelled). */
  downloadStall: 15 * 60_000,
  /** At most this many automatic restarts in ten minutes, and in an hour. */
  reloadsPerTenMinutes: 2,
  reloadsPerHour: 4,
} as const;

/** Which updater runs on this phone, as the backend tells it (see ota-mode.ts). */
export type UpdateMode = { mode: 'classic' | 'smart'; reports: boolean };
/** Only a well-formed answer counts; anything else is "not told". */
export function readUpdateMode(value: unknown): UpdateMode | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const { mode, reports } = value as { mode?: unknown; reports?: unknown };
  if (mode !== 'classic' && mode !== 'smart') return null;
  return { mode, reports: reports !== false };
}

/** When the downloaded version may take over (see `restartSafety`). */
export const SAFETY = {
  /** Away at least this long: coming back may start the new version. Shorter is a glance at another app. */
  awayFor: 20_000,
  /** Away this long: an open page or window, a filled basket or a half-typed field no longer keeps it waiting. */
  longAway: 3 * 60 * 60_000,
  /** With the app open: nobody touched the screen for this long. */
  idleFor: 3 * 60_000,
  /** Something was typed and not saved since: wait this long after the keyboard closed. */
  typedFor: 10 * 60_000,
  /** A moment after a save for the screen to settle (the order page opening, a list refreshing). */
  afterSave: 1_500,
  /** Coming back starts a few refreshes of the app's own; until they end and the person touches nothing, it still counts as "just came back". */
  returnGrace: 15_000,
} as const;

export type SafetyFacts = {
  now: number;
  /** Set when the person just came back to the app after this long; null while the app simply stays open. */
  awayMs: number | null;
  /** Something is being sent, saved, uploaded, signed in or picked right now. */
  hardHold: boolean;
  holdNames: string[];
  /** A window, an inner page or a filled basket is open. */
  softHold: boolean;
  keyboardOpen: boolean;
  /** When the keyboard was last opened or closed (0: never). */
  typedAt: number;
  /** When the last save finished (0: never), and when the person last moved to another tab. */
  lastSaveAt: number;
  lastScreenChangeAt: number;
  lastTouchAt: number;
  /** The last return to the app: when, and after how long away (0: none yet). */
  returnedAt: number;
  returnedAwayMs: number;
};

/**
 * 'safe', or a short word for what is in the way. The order matters: work in flight always wins, then what
 * the person has open or typed (unless they have been gone for a long while), then whether they are
 * using the app this very moment.
 */
export function restartSafety(facts: SafetyFacts): string {
  // The return was a moment ago, something was in flight right then, and the screen has not been touched since.
  const stillReturning = facts.awayMs === null && facts.returnedAt > 0 && facts.now - facts.returnedAt < SAFETY.returnGrace && facts.lastTouchAt <= facts.returnedAt;
  const f = stillReturning ? { ...facts, awayMs: facts.returnedAwayMs } : facts;
  if (f.hardHold) return `busy:${f.holdNames.join(',')}`.slice(0, 60);
  if (f.now - f.lastSaveAt < SAFETY.afterSave) return 'just-saved';
  if (f.awayMs === null || f.awayMs < SAFETY.longAway) {
    if (f.softHold) return 'window-open';
    if (f.keyboardOpen) return 'typing';
    // Typed, and since then neither saved nor moved to another tab: the text is still on the screen.
    // Time spent away does not make it older.
    if (f.typedAt > Math.max(f.lastSaveAt, f.lastScreenChangeAt) && f.now - (f.awayMs ?? 0) - f.typedAt < SAFETY.typedFor) return 'typed';
  }
  if (f.awayMs !== null && f.awayMs >= SAFETY.awayFor) return 'safe';
  return f.now - f.lastTouchAt >= SAFETY.idleFor ? 'safe' : 'in-use';
}

const TEN_MINUTES = 10 * 60_000;
const HOUR = 60 * 60_000;

const message = (error: unknown) => {
  const raw = error instanceof Error ? `${(error as { code?: unknown }).code ?? ''} ${error.message}` : String(error);
  return raw.replace(/https?:\/\/\S+/g, '(url)').replace(/\s+/g, ' ').trim().slice(0, 200) || 'unknown';
};
const sameUpdate = (a: UpdateRef | null, b: UpdateRef | null) => !!a && !!b && (a.id !== null || b.id !== null ? a.id === b.id : a.createdAt === b.createdAt);

export function createUpdateEngine(deps: EngineDeps) {
  let phase: 'idle' | 'checking' | 'downloading' | 'reloading' = 'idle';
  let started = false;
  let stopped = false;
  let saved: Saved = {};
  let timer: unknown = null;
  let timerAt = 0;
  let stallTimer: unknown = null;
  let lastAttemptAt = 0;
  let lastCheckOkAt = 0;
  let failures = 0;
  let lastError: { stage: 'check' | 'download' | 'reload'; error: string; at: number } | null = null;
  let pending: UpdateRef | null = null;
  let seen: UpdateRef | null = null;
  let blockedBy: string | null = null;
  let limitReported = false;
  let wanted = false;
  /** The version the last download handed over, until the native side shows the same one. */
  let fresh: UpdateRef | null = null;
  let busyPolls = 0;
  let reloadFailures = 0;
  let reloadNotBefore = 0;
  let hintedId: string | null = null;

  const jitter = (ms: number, spread: number) => Math.round(ms * (1 - spread + 2 * spread * deps.random()));
  const pendingNow = (): UpdateRef | null => fresh ?? deps.native().pending ?? pending;
  const persist = () => deps.save(saved).catch(() => undefined);

  const schedule = (ms: number) => {
    if (stopped) return;
    const at = deps.now() + Math.max(0, ms);
    if (timer !== null) deps.clearTimer(timer);
    timerAt = at;
    timer = deps.setTimer(() => { timer = null; void look(); }, Math.max(0, ms));
  };
  /** Bring the next look forward, never push it back. */
  const scheduleSooner = (ms: number) => { if (timer === null || deps.now() + ms < timerAt) schedule(ms); };
  /**
   * A look asked for by something that happened (back in the app, network back, a hint). After failures it
   * still keeps a distance from the last attempt, a third of the current retry delay: a connection that
   * comes and goes every few seconds must not turn into a download started over and over.
   */
  const lookSoon = (ms: number) => {
    const floor = failures > 0 ? Math.round((TIMING.backoff[failures - 1] ?? TIMING.regular) / 3) : 0;
    const since = deps.now() - lastAttemptAt;
    scheduleSooner(lastAttemptAt && since >= 0 && since < floor ? Math.max(ms, floor - since) : ms);
  };

  const succeeded = () => { failures = 0; lastError = null; lastCheckOkAt = deps.now(); wanted = false; };
  const failed = (stage: 'check' | 'download', error: unknown) => {
    failures += 1;
    lastError = { stage, error: message(error), at: deps.now() };
    deps.report({ type: stage === 'check' ? 'check-failed' : 'download-failed', error: lastError.error, failures });
    const step = TIMING.backoff[failures - 1];
    schedule(step === undefined ? jitter(TIMING.regular, 0.1) : jitter(step, 0.25));
  };

  const withTimeout = <T,>(work: Promise<T>, ms: number): Promise<T> => new Promise<T>((resolve, reject) => {
    const handle = deps.setTimer(() => reject(new Error('timed out')), ms);
    work.then((value) => { deps.clearTimer(handle); resolve(value); }, (error) => { deps.clearTimer(handle); reject(error); });
  });

  async function look() {
    if (stopped || !started || phase !== 'idle') return;
    // In the background timers are unreliable and the person is not waiting: the next look happens on return.
    if (!deps.active()) { wanted = true; return; }
    // No network at all: asking would only burn a retry. The return of the network starts a look; the slow
    // timer is only there in case the phone never tells us the network is back.
    if (deps.offline()) { wanted = true; schedule(jitter(TIMING.regular, 0.1)); return; }
    // The phone's own updater is at work (its start-up look, or a request this code gave up waiting for).
    // Asked again shortly; if it never finishes, ever more rarely.
    if (deps.native().busy) { busyPolls += 1; schedule(busyPolls <= 12 ? TIMING.nativeBusy : busyPolls <= 30 ? 60_000 : jitter(TIMING.regular, 0.1)); return; }
    busyPolls = 0;
    const since = deps.now() - lastAttemptAt;
    // (a clock set back makes `since` negative: no waiting for that)
    if (lastAttemptAt && since >= 0 && since < TIMING.minGap) { schedule(TIMING.minGap - since); return; }

    phase = 'checking';
    lastAttemptAt = deps.now();
    let found: CheckResult;
    try {
      found = await withTimeout(deps.check(), TIMING.checkTimeout);
    } catch (error) {
      phase = 'idle';
      if (!stopped) failed('check', error);
      return;
    }
    if (stopped) return;
    if (!found.available) {
      phase = 'idle';
      succeeded();
      deps.report({ type: 'up-to-date' });
      schedule(jitter(TIMING.regular, 0.1));
      void activate(null);
      return;
    }
    seen = { id: found.id, createdAt: found.createdAt };
    // Already on the phone, waiting to start: nothing to download.
    if (sameUpdate(pendingNow(), seen)) {
      phase = 'idle';
      succeeded();
      schedule(jitter(TIMING.regular, 0.1));
      void activate(null);
      return;
    }

    phase = 'downloading';
    const startedAt = deps.now();
    deps.report({ type: 'download-started', id: found.id, createdAt: found.createdAt });
    stallTimer = deps.setTimer(() => { stallTimer = null; if (phase === 'downloading') deps.report({ type: 'download-stalled' }); }, TIMING.downloadStall);
    let got: FetchResult;
    try {
      got = await deps.fetch();
    } catch (error) {
      if (stallTimer !== null) { deps.clearTimer(stallTimer); stallTimer = null; }
      phase = 'idle';
      if (!stopped) failed('download', error);
      return;
    }
    if (stallTimer !== null) { deps.clearTimer(stallTimer); stallTimer = null; }
    if (stopped) return;
    phase = 'idle';
    succeeded();
    // The phone looked and decided there is nothing new for it after all (it already has that version, or it
    // is one that failed here before): nothing is waiting, and the regular pace goes on.
    if (!got.isNew && !got.rollback && !deps.native().pending) {
      schedule(jitter(TIMING.regular, 0.1));
      return;
    }
    const ms = deps.now() - startedAt;
    // What this download returned is the version that waits now. The native state reaches this code a
    // moment later and may still show an older waiting version.
    if (got.isNew) pending = fresh = { id: got.id ?? found.id, createdAt: got.createdAt ?? found.createdAt };
    else if (got.rollback) pending = fresh = { id: null, createdAt: null };
    else pending = deps.native().pending ?? { id: found.id, createdAt: found.createdAt };
    seen = pending;
    saved.downloaded = { id: pending.id, at: deps.now(), ms };
    void persist();
    deps.report({ type: 'downloaded', id: pending.id, createdAt: pending.createdAt, ms });
    schedule(jitter(TIMING.regular, 0.1));
    void activate(null);
  }

  const restartsWithin = (ms: number) => (saved.reloads ?? []).filter((at) => at <= deps.now() && deps.now() - at < ms).length;

  /** Hands over to the downloaded version if there is one and the moment is safe. */
  async function activate(awayMs: number | null) {
    if (stopped || !started || phase !== 'idle') return;
    const target = pendingNow();
    if (!target) { blockedBy = null; return; }
    if (target.id && (saved.failedIds ?? []).includes(target.id)) { blockedBy = 'failed-before'; return; }
    if (!deps.active()) return;
    // The phone's updater works through its jobs one after the other. A restart asked for while it is
    // still on a request would wait in line and happen later, at a moment nobody checked.
    if (deps.native().busy) { blockedBy = 'updater-busy'; return; }
    if (deps.now() < reloadNotBefore) { blockedBy = 'restart-failed'; return; }
    if (restartsWithin(TEN_MINUTES) >= TIMING.reloadsPerTenMinutes || restartsWithin(HOUR) >= TIMING.reloadsPerHour) {
      blockedBy = 'restart-limit';
      if (!limitReported) { limitReported = true; deps.report({ type: 'restart-limit' }); }
      return;
    }
    const why = deps.safety(awayMs);
    if (why !== 'safe') { blockedBy = why; return; }
    blockedBy = null;
    phase = 'reloading';
    if (saved.downloaded === undefined || saved.downloaded.id !== target.id) saved.downloaded = { id: target.id, at: deps.now(), ms: null };
    saved.activation = { id: target.id, at: deps.now(), from: deps.running.id };
    saved.reloads = [...(saved.reloads ?? []).filter((at) => deps.now() - at < HOUR), deps.now()];
    try {
      await deps.save(saved);
      // Switched off while the note was being written: this updater restarts nothing any more.
      if (stopped) throw Object.assign(new Error('stopped'), { blocked: true });
      // Something started while the note was being written (a tap, a request): not now.
      const still = deps.safety(awayMs);
      if (still !== 'safe') throw Object.assign(new Error(still), { blocked: true });
      if (deps.beforeReload) await deps.beforeReload().catch(() => undefined);
      deps.report({ type: 'activating', id: target.id });
      await deps.reload();
      // The restart is on its way. If this code is somehow still alive later, let it work again.
      deps.setTimer(() => { if (phase !== 'reloading' || stopped) return; phase = 'idle'; if (timer === null) schedule(jitter(TIMING.regular, 0.1)); }, 20_000);
    } catch (error) {
      phase = 'idle';
      saved.activation = undefined;
      saved.reloads = (saved.reloads ?? []).slice(0, -1);
      void persist();
      // A look that came due meanwhile found this code busy and left: plan the next one.
      if (timer === null && !stopped) schedule(jitter(TIMING.regular, 0.1));
      if ((error as { blocked?: boolean } | null)?.blocked) { blockedBy = (error as Error).message; return; }
      // The restart itself did not work: tried again later and ever more rarely, not every few seconds.
      reloadFailures += 1;
      reloadNotBefore = deps.now() + Math.min(60_000 * 2 ** (reloadFailures - 1), 30 * 60_000);
      lastError = { stage: 'reload', error: message(error), at: deps.now() };
      deps.report({ type: 'reload-failed', error: lastError.error, failures: reloadFailures });
    }
  }

  return {
    /** Reads what the last run left behind, tells how the last restart went, and plans the first look. */
    async start() {
      if (started || stopped) return;
      try { saved = (await deps.load()) ?? {}; } catch { saved = {}; }
      // Whatever storage held, only a well-formed note is used.
      if (typeof saved !== 'object' || saved === null || Array.isArray(saved)) saved = {};
      if (!Array.isArray(saved.reloads) || saved.reloads.some((at) => typeof at !== 'number')) saved.reloads = [];
      if (!Array.isArray(saved.failedIds) || saved.failedIds.some((id) => typeof id !== 'string')) saved.failedIds = [];
      if (saved.activation !== undefined && (typeof saved.activation !== 'object' || saved.activation === null)) saved.activation = undefined;
      if (saved.downloaded !== undefined && (typeof saved.downloaded !== 'object' || saved.downloaded === null)) saved.downloaded = undefined;
      if (stopped) return;
      started = true;
      const running = deps.running;
      const asked = saved.activation;
      const downloaded = saved.downloaded;
      if (asked) {
        const worked = asked.id ? running.id === asked.id : running.embedded;
        if (worked) {
          deps.report({ type: 'activated', id: running.id, via: 'restart', waitedMs: downloaded && downloaded.id === asked.id ? asked.at - downloaded.at : null, downloadMs: downloaded?.id === asked.id ? downloaded.ms : null });
        } else {
          if (asked.id) saved.failedIds = [...(saved.failedIds ?? []).filter((id) => id !== asked.id), asked.id].slice(-5);
          deps.report({ type: 'activation-failed', id: asked.id, reason: (running.emergencyReason ?? (running.id === asked.from ? 'the old version started again' : 'another version started')).slice(0, 200) });
        }
      } else if (saved.runningId !== undefined && saved.runningId !== running.id) {
        // The app was closed and opened: the native side started the new version by itself.
        const known = downloaded && downloaded.id === running.id ? downloaded : null;
        deps.report({ type: 'activated', id: running.id, via: 'cold-start', waitedMs: known ? deps.now() - known.at : null, downloadMs: known?.ms ?? null });
      }
      saved.activation = undefined;
      if (saved.downloaded && saved.downloaded.id === running.id) saved.downloaded = undefined;
      saved.runningId = running.id;
      // (a time in the future is a clock that was wrong: it does not count against the limit)
      saved.reloads = (saved.reloads ?? []).filter((at) => at <= deps.now() && deps.now() - at < HOUR);
      void persist();
      pending = deps.native().pending;
      schedule(TIMING.firstLook);
    },
    stop() {
      stopped = true;
      if (timer !== null) deps.clearTimer(timer);
      if (stallTimer !== null) deps.clearTimer(stallTimer);
      timer = null; stallTimer = null;
    },
    /** The person came back to the app after `awayMs`. */
    onForeground(awayMs: number) {
      if (!started || stopped) return;
      void activate(awayMs).then(() => {
        if (stopped || phase !== 'idle') return;
        if (wanted || failures > 0 || deps.now() - Math.max(lastCheckOkAt, lastAttemptAt) >= TIMING.foregroundGap) lookSoon(0);
        else if (timer === null) schedule(jitter(TIMING.regular, 0.1));
      });
    },
    /** The network came back, or the backend answered again after being unreachable. */
    onNetworkBack() {
      if (!started || stopped || phase !== 'idle') return;
      if (wanted || failures > 0 || deps.now() - Math.max(lastCheckOkAt, lastAttemptAt) >= TIMING.foregroundGap) lookSoon(TIMING.networkSettle);
    },
    /** The native side changed: its own download finished, or it stopped being busy. */
    onNativeChange() {
      if (!started || stopped) return;
      const native = deps.native();
      if (fresh && native.pending && sameUpdate(native.pending, fresh)) fresh = null;
      if (!fresh && native.pending && !sameUpdate(native.pending, pending)) {
        pending = native.pending;
        seen = native.pending;
        if (!saved.downloaded || saved.downloaded.id !== native.pending.id) { saved.downloaded = { id: native.pending.id, at: deps.now(), ms: null }; void persist(); }
        deps.report({ type: 'downloaded', id: native.pending.id, createdAt: native.pending.createdAt, ms: 0 });
      }
      void activate(null);
    },
    /** A hold was released, or the screen has been left alone for a while. */
    onQuiet() { if (started && !stopped) void activate(null); },
    /** The backend knows of a version this phone neither runs nor holds: look now instead of waiting for the regular pace. */
    onHint(latest: UpdateRef) {
      if (!started || stopped || !latest.id) return;
      if (latest.id === deps.running.id || latest.id === pendingNow()?.id || (saved.failedIds ?? []).includes(latest.id)) return;
      if (deps.running.createdAt !== null && latest.createdAt !== null && latest.createdAt <= deps.running.createdAt) return;
      // One look per hinted version: if the update server does not offer it to this phone, asking again changes nothing.
      if (latest.id === hintedId) return;
      hintedId = latest.id;
      lookSoon(0);
    },
    snapshot() {
      const waiting = started ? pendingNow() : null;
      return {
        phase, failures, lastError, blockedBy,
        pending: waiting, seen: seen ?? waiting,
        lastAttemptAt: lastAttemptAt || null, lastCheckOkAt: lastCheckOkAt || null,
        nextLookAt: timer === null ? null : timerAt,
        failedIds: saved.failedIds ?? [],
      };
    },
  };
}

export type UpdateEngine = ReturnType<typeof createUpdateEngine>;
