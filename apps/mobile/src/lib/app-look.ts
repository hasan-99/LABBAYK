// «الشكل الحيّ»: whether the customer app shows its new look (moving home banner, small animations,
// animated store page). An administrator switches it for everyone; the answer is kept on the device
// so the app opens in the right look straight away. Unknown, missing or failed always means "off":
// the app then looks exactly as it did before.
import { useEffect, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '@/lib/supabase';

const STORAGE_KEY = 'labbayk-living-look';
const RECHECK_MS = 10 * 60 * 1000;

let living = false;
let hydrated: Promise<void> | null = null;
let checkedAt = 0;
const listeners = new Set<() => void>();

function apply(next: boolean) {
  if (next === living) return;
  living = next;
  for (const listener of [...listeners]) listener();
}

/** Reads the answer kept on the device (once). */
function hydrate(): Promise<void> {
  hydrated ??= AsyncStorage.getItem(STORAGE_KEY).then((saved) => { if (saved === '1') apply(true); }, () => undefined);
  return hydrated;
}

/** The database's answer: true / false, or null when it could not be read. */
export function readAppLook(value: unknown): boolean | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const flag = (value as Record<string, unknown>).living;
  return typeof flag === 'boolean' ? flag : null;
}

/** Sets the look on this device (after the server answered) and remembers it. */
export function rememberAppLook(next: boolean) {
  hydrated ??= Promise.resolve();
  apply(next);
  void AsyncStorage.setItem(STORAGE_KEY, next ? '1' : '0').catch(() => undefined);
}

async function ask(): Promise<boolean | null> {
  if (!supabase) return null;
  try {
    const { data, error } = await supabase.rpc('get_app_look');
    return error ? null : readAppLook(data);
  } catch { return null; }
}

/** Asks the server, at most once every ten minutes unless `force`. A failed read keeps what is shown. */
export async function refreshAppLook(force = false): Promise<boolean | null> {
  await hydrate();
  if (!force && Date.now() - checkedAt < RECHECK_MS) return living;
  checkedAt = Date.now();
  const next = await ask();
  if (next === null) { checkedAt = 0; return null; }
  rememberAppLook(next);
  return next;
}

const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
const snapshot = () => living;

/** True while the new look is on. Re-renders when it changes. */
export function useLivingLook(): boolean {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}

/** Keeps the look in step with the server while a customer screen is open: at start and when the app comes back. */
export function useAppLookSync(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    void refreshAppLook();
    const subscription = AppState.addEventListener('change', (state) => { if (state === 'active') void refreshAppLook(); });
    return () => subscription.remove();
  }, [enabled]);
}
