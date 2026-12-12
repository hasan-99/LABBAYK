import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { supabase } from '@/lib/supabase';
import { cacheKey, isFresh, readMemory, readPersisted, writePersisted } from '@/lib/data-cache';
import { mapStoreRows, type Store, type StoreRow } from '@/lib/stores';
import { isSchemaError } from '@/lib/postgrest-errors';

// One request returns every visible store with its items and active offers (RLS hides the rest).
// The result is cached (memory + disk), so the home circles and the stores tab open instantly,
// also on a weak connection, and refresh in the background at most every few minutes.
const FRESH_MS = 2 * 60 * 1000;
// Changes reach the app through realtime; «خلص لليوم» / «معلّق» are timestamps checked on the phone.
// This slow check only catches up if the realtime connection dropped without notice.
const POLL_MS = 15 * 60 * 1000;
// Several edits by a store owner in a row become one download for every customer.
const REALTIME_DEBOUNCE_MS = 2000;
const STALE_OK_MS = 24 * 60 * 60 * 1000;
const COLUMNS = 'id,name,kind,area,open_hour,close_hour,tags,icon,tone,logo_path,paused_until,sort_order,created_at,store_items(id,category,name,unit,description,emoji,image_path,sort_order,sold_out_until,fixed_price_minor,created_at),store_offers(id,item_id,need,reward,emoji,ends_at,created_at)';

export const storeLogoUrl = (path: string) => supabase ? supabase.storage.from('store-logos').getPublicUrl(path).data.publicUrl : '';
export const storeItemImageUrl = (path: string) => supabase ? supabase.storage.from('store-item-images').getPublicUrl(path).data.publicUrl : '';

export async function fetchStores(): Promise<Store[]> {
  if (!supabase) throw new Error('not configured');
  const query = (columns: string) => supabase!.from('stores').select(columns).eq('visible', true).order('sort_order', { ascending: true }).order('created_at', { ascending: true });
  let { data, error } = await query(COLUMNS);
  // Older databases lack the newer columns: fall back step by step. Only for a missing column:
  // a network failure or timeout is thrown straight away instead of repeating the slow request.
  if (error && isSchemaError(error)) ({ data, error } = await query(COLUMNS.replace('image_path,', '').replace('paused_until,', '').replace('sold_out_until,', '')));
  if (error && isSchemaError(error)) ({ data, error } = await query(COLUMNS.replace('image_path,', '').replace('paused_until,', '').replace('sold_out_until,', '').replace('logo_path,', '')));
  if (error && isSchemaError(error)) ({ data, error } = await query(COLUMNS.replace('image_path,', '').replace('paused_until,', '').replace('sold_out_until,', '').replace('logo_path,', '').replace('fixed_price_minor,', '')));
  if (error) throw error;
  return mapStoreRows((data ?? []) as unknown as StoreRow[], storeLogoUrl, storeItemImageUrl);
}

export type StoresState = { stores: Store[] | null; loading: boolean; failed: boolean; refresh: (force?: boolean) => Promise<void> };

export function useStores(userId: string, enabled = true): StoresState {
  const key = cacheKey(userId, 'stores');
  const [stores, setStores] = useState<Store[] | null>(() => readMemory<Store[]>(key)?.value ?? null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const running = useRef(false);
  const refresh = useCallback(async (force = false) => {
    if (running.current || !supabase) return;
    if (!force && isFresh(key, FRESH_MS)) return;
    running.current = true; setLoading(true);
    try {
      const next = await fetchStores();
      writePersisted(key, next); setStores(next); setFailed(false);
    } catch {
      // keep whatever is on screen; only say so when there is nothing to show
      setFailed(true);
    } finally { running.current = false; setLoading(false); }
  }, [key]);
  useEffect(() => {
    if (!enabled || !supabase) return;
    let active = true;
    let refreshTimer: ReturnType<typeof setTimeout> | null = null;
    const db = supabase;
    const refreshSoon = () => {
      if (refreshTimer) clearTimeout(refreshTimer);
      refreshTimer = setTimeout(() => { refreshTimer = null; void refresh(true); }, REALTIME_DEBOUNCE_MS);
    };
    let dropped = false;
    const channel = db.channel(`store-catalog:${userId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'stores' }, refreshSoon)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'store_items' }, refreshSoon)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'store_offers' }, refreshSoon)
      .subscribe((status) => {
        // Back after a dropped connection: changes made meanwhile were missed, fetch once.
        if (status === 'SUBSCRIBED') { if (dropped) { dropped = false; refreshSoon(); } }
        else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') dropped = true;
      });
    void readPersisted<Store[]>(key, STALE_OK_MS).then((entry) => { if (active && entry) setStores((current) => current ?? entry.value); });
    // Started from a resolved promise, not synchronously inside the effect body.
    void Promise.resolve().then(() => (active ? refresh() : undefined));
    const timer = setInterval(() => { if (AppState.currentState === 'active' && !isFresh(key, POLL_MS)) void refresh(true); }, POLL_MS);
    const sub = AppState.addEventListener('change', (state) => { if (state === 'active') void refresh(); });
    return () => {
      active = false;
      if (refreshTimer) clearTimeout(refreshTimer);
      clearInterval(timer);
      sub.remove();
      void db.removeChannel(channel);
    };
  }, [enabled, key, refresh, userId]);
  return { stores, loading, failed, refresh };
}
