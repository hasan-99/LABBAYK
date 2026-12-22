import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { supabase } from '@/lib/supabase';

/**
 * Small answers a page shows (a switch state, a few counters), kept for as long as the app stays open.
 * A page that is opened again starts from them, so its rows are in place at once instead of appearing one
 * by one as each request answers; the fresh answer then replaces the old one quietly. A page can also wait
 * until every one of its answers has arrived and show a skeleton until then.
 * Everything is forgotten when the account signs out or another one signs in.
 */
export type Seen<T> = { key: string; /** null: failed, or the database does not have the feature */ load: () => Promise<T | null> };

type Entry = { value: unknown; answered: boolean; loading: Promise<void> | null };
const entries = new Map<string, Entry>();
const listeners = new Set<() => void>();
let epoch = 0;
let account: string | null = null;

const entryOf = (key: string) => {
  let entry = entries.get(key);
  if (!entry) { entry = { value: null, answered: false, loading: null }; entries.set(key, entry); }
  return entry;
};
const changed = () => { listeners.forEach((listener) => listener()); };
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };

supabase?.auth.onAuthStateChange((event, session) => {
  const id = session?.user.id ?? null;
  if (event === 'SIGNED_OUT' || (id && account && id !== account)) { entries.clear(); epoch += 1; changed(); }
  if (id) account = id;
});

/** Asks the server once at a time. A failed or empty answer keeps the value already shown. */
export function loadSeen<T>(seen: Seen<T>): Promise<void> {
  const entry = entryOf(seen.key);
  if (entry.loading) return entry.loading;
  const startedIn = epoch;
  const done = (value: T | null) => {
    if (startedIn !== epoch) return;
    entry.loading = null;
    if (value !== null) entry.value = value;
    entry.answered = true;
    changed();
  };
  entry.loading = seen.load().then(done, () => done(null));
  return entry.loading;
}

/** Asks only when there has been no answer yet: for fetching ahead while the app opens. */
export function warmSeen<T>(seen: Seen<T>) {
  const entry = entries.get(seen.key);
  if (!entry?.answered && !entry?.loading) void loadSeen(seen);
}

/** The page changed the value itself (a switch it saved): everything showing it follows. */
export function setSeen<T>(seen: Seen<T>, value: T) {
  const entry = entryOf(seen.key);
  entry.value = value;
  entry.answered = true;
  changed();
}

/** The last answer, without asking the server. */
export function useSeenValue<T>(seen: Seen<T>, enabled = true): T | null {
  // The value itself is the snapshot, so a render never reads the store behind React's back.
  const read = useCallback(() => (enabled ? ((entries.get(seen.key)?.value ?? null) as T | null) : null), [seen, enabled]);
  return useSyncExternalStore(subscribe, read, read);
}

/** The last answer, refreshed when the page opens and whenever `round` changes. */
export function useSeen<T>(seen: Seen<T>, round: number, enabled = true): T | null {
  useEffect(() => { if (enabled) void loadSeen(seen); }, [seen, round, enabled]);
  return useSeenValue(seen, enabled);
}

/** True once every one of these has had an answer (good or bad) since the app opened. */
export function useSeenAnswered(list: readonly Seen<unknown>[]): boolean {
  const read = useCallback(() => list.every((seen) => entries.get(seen.key)?.answered === true), [list]);
  return useSyncExternalStore(subscribe, read, read);
}
