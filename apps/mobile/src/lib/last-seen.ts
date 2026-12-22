import { supabase } from '@/lib/supabase';

/**
 * The last answer a page showed, kept for as long as the app stays open. A page that is opened again starts
 * from it, so its rows are in place at once instead of appearing one by one as each request answers; the
 * fresh answer then replaces it quietly. Forgotten when the account signs out or another one signs in.
 */
const seen = new Map<string, unknown>();
let account: string | null = null;

supabase?.auth.onAuthStateChange((event, session) => {
  const id = session?.user.id ?? null;
  if (event === 'SIGNED_OUT' || (id && account && id !== account)) seen.clear();
  if (id) account = id;
});

export const lastSeen = <T,>(key: string): T | null => (seen.has(key) ? (seen.get(key) as T) : null);
export const rememberSeen = (key: string, value: unknown) => { seen.set(key, value); };
