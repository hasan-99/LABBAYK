import AsyncStorage from '@react-native-async-storage/async-storage';
import { readUpdateMode, type UpdateMode } from '@/lib/ota-engine';
import { isSchemaError } from '@/lib/postgrest-errors';
import { supabase } from '@/lib/supabase';

// Which updater runs is decided by the app owner from the statistics page, without publishing anything:
// - 'classic' is the updater exactly as it was before the new one was written. It is what every phone
//   does until the backend says otherwise, and what it goes back to the moment the backend says so.
// - 'smart' is the new one (ota-engine.ts).
// A phone that cannot ask (no network) keeps what it was last told; a backend that does not know the
// question (the database change is not there) means classic.

export type { UpdateMode };
export const CLASSIC: UpdateMode = { mode: 'classic', reports: true };

const modeKey = 'labbayk:ota-mode';
/** The backend is asked again at most this often. */
const ASK_EVERY = 10 * 60_000;

let current: UpdateMode = CLASSIC;
let askedAt = 0;
let asking = false;
const listeners = new Set<(mode: UpdateMode) => void>();

const same = (a: UpdateMode, b: UpdateMode) => a.mode === b.mode && a.reports === b.reports;
function set(next: UpdateMode) {
  if (same(current, next)) return;
  current = next;
  void AsyncStorage.setItem(modeKey, JSON.stringify(next)).catch(() => undefined);
  listeners.forEach((listener) => { try { listener(next); } catch { /* a listener never breaks the switch */ } });
}

/** What this phone was last told (classic when it was never told anything). */
export async function loadUpdateMode(): Promise<UpdateMode> {
  try { current = readUpdateMode(JSON.parse((await AsyncStorage.getItem(modeKey)) ?? 'null')) ?? CLASSIC; } catch { current = CLASSIC; }
  return current;
}
export function onUpdateMode(listener: (mode: UpdateMode) => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
/** An answer that came along with something else (the update report). */
export function noteUpdateMode(answer: unknown) {
  const told = readUpdateMode(answer);
  if (told) { askedAt = Date.now(); set(told); }
}

/** Asks the backend, rarely. Never throws. */
export async function refreshUpdateMode() {
  if (asking || !supabase || Date.now() - askedAt < ASK_EVERY) return;
  asking = true;
  try {
    const { data, error } = await supabase.rpc('get_app_update_mode');
    if (error) {
      // A backend without the switch: the updater as it always was. No answer at all: keep what we know.
      if (isSchemaError(error)) { askedAt = Date.now(); set(CLASSIC); }
      return;
    }
    askedAt = Date.now();
    set(readUpdateMode(data) ?? CLASSIC);
  } catch {
    /* no connection: asked again on the next occasion */
  } finally {
    asking = false;
  }
}
