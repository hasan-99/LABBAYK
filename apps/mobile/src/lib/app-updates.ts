import { useEffect, useRef } from 'react';
import { AppState, Keyboard, Platform } from 'react-native';
import * as Updates from 'expo-updates';

// By itself the app looks for an update only when it is started from closed, and runs it only on the start
// after that. People rarely close the app, so a new version took days to reach them. This looks again while
// the app is in use, downloads quietly, and switches to the new version when the person comes back to the
// app after being away for a while (never in the middle of something they are doing).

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

const holds = new Set<string>();
/** While any hold is on, the new version waits: an unsent basket, an order being sent, signing in, picking a photo. */
export function holdAppUpdate(key: string, on: boolean) {
  if (on) holds.add(key); else holds.delete(key);
}
export function useAppUpdateHold(key: string, on: boolean) {
  useEffect(() => { holdAppUpdate(key, on); return () => holdAppUpdate(key, false); }, [key, on]);
}

export const appUpdatesEnabled = Platform.OS !== 'web' && !__DEV__ && Updates.isEnabled;

/** Mounted once at the root, only where updates exist (an installed build). Draws nothing. */
export function AppUpdates() {
  const { isUpdatePending, isChecking, isDownloading, isRestarting } = Updates.useUpdates();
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
      if (state.current.pending && away >= AWAY_FOR && holds.size === 0 && !leftWhileTyping) { void Updates.reloadAsync().catch(() => undefined); return; }
      void look();
    });
    const timer = setInterval(() => { void look(); }, TICK);
    return () => { subscription.remove(); shown.remove(); hidden.remove(); clearInterval(timer); };
  }, []);
  return null;
}
