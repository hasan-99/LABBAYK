import { useEffect, useRef } from 'react';
import { AppState, Keyboard } from 'react-native';
import * as Updates from 'expo-updates';
import { startUpdateReports, type ReportState } from '@/lib/ota-report';
import { hasClassicUpdateHold } from '@/lib/update-holds';

// The updater as it was before the new one (ota-engine.ts) was written, kept line for line. It is what runs
// unless the app owner switches the new one on, and what the app goes back to when it is switched off.
// By itself the app looks for an update only when it is started from closed, and runs it only on the start
// after that. This looks again while the app is in use, downloads quietly, and switches to the new version
// when the person comes back to the app after being away for a while (never in the middle of something).
// The one difference from before: it waits for every kind of hold the app now knows (an open window, a
// request on its way), not only the four it knew then. More waiting, never less.

const CHECK_EVERY = 10 * 60_000;
/** A check or download that failed (a weak connection) is tried again sooner. */
const RETRY_AFTER = 60_000;
/** The first look after opening: the app's own start-up check has had its turn by then. */
const FIRST_LOOK_AFTER = 30_000;
/** How often the clock is looked at. A look at the server happens only when one is due. */
const TICK = 15_000;
/** A keyboard that was open this shortly before leaving means something half-typed is on the screen. */
const TYPING_WINDOW = 3_000;
/** Away at least this long before the new version takes over: reading an SMS code or picking a photo is shorter. */
const AWAY_FOR = 5 * 60_000;

const stamp = (value: unknown) => { const ms = value instanceof Date ? value.getTime() : NaN; return Number.isFinite(ms) ? ms : null; };

export function ClassicAppUpdates({ reports }: { reports: boolean }) {
  const updates = Updates.useUpdates();
  const { isUpdatePending, isChecking, isDownloading, isRestarting } = updates;
  const state = useRef({ pending: false, busy: false });
  const busy = isChecking || isDownloading || isRestarting;
  useEffect(() => { state.current = { pending: isUpdatePending, busy }; }, [isUpdatePending, busy]);

  useEffect(() => {
    let nextLook = Date.now() + FIRST_LOOK_AFTER;
    let looking = false;
    let leftAt = 0;
    let leftWhileTyping = false;
    let keyboardOpen = false;
    let keyboardClosedAt = 0;
    const shown = Keyboard.addListener('keyboardDidShow', () => { keyboardOpen = true; });
    const hidden = Keyboard.addListener('keyboardDidHide', () => { keyboardOpen = false; keyboardClosedAt = Date.now(); });
    const look = async () => {
      if (looking || state.current.busy || state.current.pending || Date.now() < nextLook || AppState.currentState !== 'active') return;
      looking = true;
      nextLook = Date.now() + CHECK_EVERY;
      try {
        const found = await Updates.checkForUpdateAsync();
        if (found.isAvailable) await Updates.fetchUpdateAsync();
      } catch {
        nextLook = Date.now() + RETRY_AFTER;
      } finally {
        looking = false;
      }
    };
    const subscription = AppState.addEventListener('change', (next) => {
      if (next !== 'active') {
        if (!leftAt) { leftAt = Date.now(); leftWhileTyping = keyboardOpen || Date.now() - keyboardClosedAt < TYPING_WINDOW; }
        return;
      }
      const away = leftAt ? Date.now() - leftAt : 0;
      leftAt = 0;
      if (state.current.pending && away >= AWAY_FOR && !hasClassicUpdateHold() && !leftWhileTyping) { void Updates.reloadAsync().catch(() => undefined); return; }
      void look();
    });
    const timer = setInterval(() => { void look(); }, TICK);
    return () => { subscription.remove(); shown.remove(); hidden.remove(); clearInterval(timer); };
  }, []);

  // Which update this phone runs and which one waits, for the owner's statistics. Nothing here touches the updater above.
  const pendingId = isUpdatePending ? updates.downloadedUpdate?.updateId ?? null : null;
  const pendingAt = isUpdatePending ? stamp(updates.downloadedUpdate?.createdAt) : null;
  const checkedAt = stamp(updates.lastCheckForUpdateTimeSinceRestart);
  const told = useRef<ReportState>({ phase: 'idle', failures: 0, blockedBy: null, lastError: null, pending: null, seen: null, lastAttemptAt: null, lastCheckOkAt: null });
  useEffect(() => {
    const waiting = pendingId ? { id: pendingId, createdAt: pendingAt } : null;
    told.current = { phase: isDownloading ? 'downloading' : 'idle', failures: 0, blockedBy: null, lastError: null, pending: waiting, seen: waiting, lastAttemptAt: checkedAt, lastCheckOkAt: checkedAt };
  }, [pendingId, pendingAt, checkedAt, isDownloading]);
  useEffect(() => {
    if (!reports) return undefined;
    return startUpdateReports(() => told.current, () => undefined);
  }, [reports]);
  return null;
}
