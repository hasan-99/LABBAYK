import { createElement, useEffect, useRef, useState } from 'react';
import { AppState, Keyboard, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Network from 'expo-network';
import * as Updates from 'expo-updates';
import { ClassicAppUpdates } from '@/lib/app-updates-classic';
import { subscribeBackendHealth, type BackendHealth } from '@/lib/network-health';
import { createUpdateEngine, restartSafety, SAFETY, type NativeState, type Saved, type UpdateEngine } from '@/lib/ota-engine';
import { loadUpdateMode, onUpdateMode, refreshUpdateMode, type UpdateMode } from '@/lib/ota-mode';
import { noteUpdateEvent, reportOnReturn, startUpdateReports } from '@/lib/ota-report';
import { lastScreenChangeAt, saveResumePoint } from '@/lib/resume-point';
import { hasHardUpdateHold, hasSoftUpdateHold, lastSaveFinishedAt, onUpdateHoldsChanged, setUpdateHold, updateHoldNames } from '@/lib/update-holds';

// By itself the app looks for an update only when it is started from closed, and runs it only on the start
// after that. People rarely close the app, so a new version took days to reach them. This file connects the
// updater's rules (ota-engine.ts) to the phone: it looks again while the app is in use and when the network
// comes back, downloads quietly, and lets the new version take over at the first safe moment:
// - on coming back to the app after a short absence, or
// - while the app is open but has been left alone for a while,
// and never while something is being typed, saved, sent or picked (update-holds.ts).

/** While a version waits, how often the "is it quiet now?" question is asked. Nothing leaves the phone. */
const QUIET_TICK = 10_000;

const stateKey = 'labbayk:ota-state';
const themeKey = 'labbayk-theme';

/** While any hold is on, the new version waits: an order being sent, signing in, picking a photo. */
export function holdAppUpdate(key: string, on: boolean) { setUpdateHold(key, on); }
export function useAppUpdateHold(key: string, on: boolean, kind: 'hard' | 'soft' = 'hard') {
  useEffect(() => { setUpdateHold(key, on, kind); return () => setUpdateHold(key, false, kind); }, [key, on, kind]);
}

// EXPO_PUBLIC_OTA_PREVIEW is never set in a real build: it lets the browser tests run this file against a
// pretend update server (the same idea as EXPO_PUBLIC_SPLASH_PREVIEW).
export const appUpdatesEnabled = (Platform.OS !== 'web' || process.env.EXPO_PUBLIC_OTA_PREVIEW === '1') && !__DEV__ && Updates.isEnabled;

let lastTouchAt = Date.now();
/** The root view reports every touch. Windows drawn above it are holds of their own. */
export function noteTouch() { lastTouchAt = Date.now(); }

const stamp = (value: unknown) => { const ms = value instanceof Date ? value.getTime() : typeof value === 'string' ? Date.parse(value) : NaN; return Number.isFinite(ms) ? ms : null; };

/**
 * Mounted once at the root, only where updates exist (an installed build). Draws nothing.
 * Runs the updater the app owner chose: the classic one (as it always was) unless the backend says the new
 * one is on for this phone. Switching takes effect at once, without a restart.
 */
export function AppUpdates() {
  const [mode, setMode] = useState<UpdateMode | null>(null);
  useEffect(() => {
    let alive = true;
    void loadUpdateMode().then((known) => { if (alive) setMode(known); });
    const stop = onUpdateMode((next) => { if (alive) setMode(next); });
    // Asked a moment after opening, and when the person comes back to the app (at most every ten minutes).
    const first = setTimeout(() => { void refreshUpdateMode(); }, 5_000);
    const appState = AppState.addEventListener('change', (next) => { if (next === 'active') void refreshUpdateMode(); });
    return () => { alive = false; stop(); clearTimeout(first); appState.remove(); };
  }, []);
  // While the new updater runs, a phone that stays open keeps asking (at most every ten minutes), so the
  // owner's switch back to the classic one reaches it without the app being left and opened again.
  const smart = mode?.mode === 'smart';
  useEffect(() => {
    if (!smart) return;
    const id = setInterval(() => { if (AppState.currentState === 'active') void refreshUpdateMode(); }, 60_000);
    return () => clearInterval(id);
  }, [smart]);
  if (!mode) return null;
  return mode.mode === 'smart'
    ? createElement(SmartAppUpdates, { key: `smart-${mode.reports}`, reports: mode.reports })
    : createElement(ClassicAppUpdates, { key: 'classic', reports: mode.reports });
}

/** The new updater (ota-engine.ts) connected to the phone. */
function SmartAppUpdates({ reports }: { reports: boolean }) {
  const updates = Updates.useUpdates();
  const waiting = updates.isUpdatePending
    // A waiting version without an id is a return to the version built into the app, asked for by the update server.
    ? (updates.downloadedUpdate?.updateId ? { id: updates.downloadedUpdate.updateId, createdAt: stamp(updates.downloadedUpdate.createdAt) } : { id: null, createdAt: null })
    : null;
  const busy = updates.isChecking || updates.isDownloading || updates.isRestarting || updates.isStartupProcedureRunning;
  const native = useRef<NativeState>({ busy, pending: waiting });
  const engine = useRef<UpdateEngine | null>(null);
  const waitingId = waiting ? waiting.id ?? 'rollback' : '';
  const waitingCreatedAt = waiting?.createdAt ?? null;
  useEffect(() => {
    native.current = { busy, pending: waitingId ? { id: waitingId === 'rollback' ? null : waitingId, createdAt: waitingCreatedAt } : null };
    engine.current?.onNativeChange();
  }, [busy, waitingId, waitingCreatedAt]);

  useEffect(() => {
    let keyboardOpen = false;
    let typedAt = 0;
    let offline = false;
    let leftAt = 0;
    let returnedAt = 0;
    let returnedAwayMs = 0;
    const shown = Keyboard.addListener('keyboardDidShow', () => { keyboardOpen = true; typedAt = Date.now(); });
    const hidden = Keyboard.addListener('keyboardDidHide', () => { keyboardOpen = false; typedAt = Date.now(); });

    const safety = (awayMs: number | null) => restartSafety({
      now: Date.now(), awayMs, hardHold: hasHardUpdateHold(), holdNames: updateHoldNames(), softHold: hasSoftUpdateHold(),
      keyboardOpen, typedAt, lastSaveAt: lastSaveFinishedAt(), lastScreenChangeAt: lastScreenChangeAt(), lastTouchAt, returnedAt, returnedAwayMs,
    });

    const made = createUpdateEngine({
      now: Date.now,
      random: Math.random,
      setTimer: (run, ms) => setTimeout(run, ms),
      clearTimer: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
      check: async () => {
        const found = await Updates.checkForUpdateAsync();
        if (found.isAvailable) return { available: true, id: typeof found.manifest.id === 'string' ? found.manifest.id : null, createdAt: stamp((found.manifest as { createdAt?: unknown }).createdAt) };
        if (found.isRollBackToEmbedded) return { available: true, rollback: true, id: null, createdAt: null };
        return { available: false };
      },
      fetch: async () => {
        const got = await Updates.fetchUpdateAsync();
        if (got.isNew) return { isNew: true, id: typeof got.manifest.id === 'string' ? got.manifest.id : null, createdAt: stamp((got.manifest as { createdAt?: unknown }).createdAt) };
        return { isNew: false, rollback: got.isRollBackToEmbedded === true, id: null, createdAt: null };
      },
      reload: async () => {
        let light = false;
        try { light = (await AsyncStorage.getItem(themeKey)) === 'light'; } catch { light = false; }
        // The restart shows a plain screen in the app's own colour for a moment, not a white flash.
        await Updates.reloadAsync({ reloadScreenOptions: { backgroundColor: light ? '#F5F7F2' : '#0B1411', fade: true, spinner: { enabled: true, color: light ? '#287A55' : '#B7FF30', size: 'medium' } } });
      },
      native: () => native.current,
      running: { id: Updates.updateId, createdAt: stamp(Updates.createdAt), embedded: Updates.isEmbeddedLaunch, emergency: Updates.isEmergencyLaunch, emergencyReason: Updates.emergencyLaunchReason },
      load: async () => { const raw = await AsyncStorage.getItem(stateKey); return raw ? JSON.parse(raw) as Saved : null; },
      save: (saved) => AsyncStorage.setItem(stateKey, JSON.stringify(saved)),
      active: () => AppState.currentState === 'active',
      offline: () => offline,
      safety,
      beforeReload: saveResumePoint,
      report: noteUpdateEvent,
    });
    engine.current = made;
    void made.start();
    const stopReports = reports ? startUpdateReports(made.snapshot, made.onHint) : () => undefined;

    // The phone's own word on the network. "Connected" does not prove the internet works, so it is only
    // used the safe way round: no network means do not try; anything else means try and see.
    let heard = false;
    const network = (state: { isConnected?: boolean }) => {
      const was = offline;
      offline = state.isConnected === false;
      if (was && !offline) made.onNetworkBack();
    };
    // (an event that arrived first is newer than this first answer)
    void Network.getNetworkStateAsync().then((state) => { if (!heard) network(state); }, () => undefined);
    let networkListener: { remove: () => void } | null = null;
    try { networkListener = Network.addNetworkStateListener((state) => { heard = true; network(state); }); } catch { networkListener = null; }
    // A real answer from our backend after it could not be reached is the proof that the internet is back.
    let health: BackendHealth = 'unknown';
    const stopHealth = subscribeBackendHealth((next) => {
      const was = health; health = next;
      if (next !== 'reachable') return;
      // An answer from the backend proves there is a network, whatever the phone said last.
      if (offline) { offline = false; made.onNetworkBack(); } else if (was === 'unreachable') made.onNetworkBack();
    });

    const stopHolds = onUpdateHoldsChanged(() => { if (!hasHardUpdateHold()) setTimeout(() => made.onQuiet(), SAFETY.afterSave + 100); });
    const quiet = setInterval(() => {
      if (AppState.currentState !== 'active') return;
      // "No network" is asked again (on the phone itself, nothing is sent) in case its end was never announced.
      if (offline) void Network.getNetworkStateAsync().then(network, () => undefined);
      if (made.snapshot().pending) made.onQuiet();
    }, QUIET_TICK);
    const appState = AppState.addEventListener('change', (next) => {
      if (next !== 'active') { if (!leftAt) leftAt = Date.now(); return; }
      const away = leftAt ? Date.now() - leftAt : 0;
      leftAt = 0;
      // Whoever just came back is looking at the screen: the idle clock starts again.
      lastTouchAt = returnedAt = Date.now();
      returnedAwayMs = away;
      made.onForeground(away);
      reportOnReturn();
    });
    return () => {
      made.stop(); engine.current = null; stopReports(); stopHealth(); stopHolds(); networkListener?.remove();
      appState.remove(); shown.remove(); hidden.remove(); clearInterval(quiet);
    };
  }, [reports]);
  return null;
}
