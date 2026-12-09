import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { supabase } from '@/lib/supabase';
import { cacheKey, isFresh, readMemory, readPersisted, writePersisted } from '@/lib/data-cache';
import { mapStoreRows, type Store, type StoreRow } from '@/lib/stores';

// One request returns every visible store with its items and active offers (RLS hides the rest).
// The result is cached (memory + disk), so the home circles and the stores tab open instantly,
// also on a weak connection, and refresh in the background at most every few minutes.
const FRESH_MS = 2 * 60 * 1000;
// «خلص لليوم» and «معلّق» change while the app is open: refresh every few minutes and when it comes to the foreground.
const POLL_MS = 3 * 60 * 1000;
const STALE_OK_MS = 24 * 60 * 60 * 1000;
const COLUMNS = 'id,name,kind,area,open_hour,close_hour,tags,icon,tone,logo_path,paused_until,sort_order,created_at,store_items(id,category,name,unit,description,emoji,image_path,sort_order,sold_out_until,fixed_price_minor,created_at),store_offers(id,item_id,need,reward,emoji,ends_at,created_at)';

export const storeLogoUrl = (path: string) => supabase ? supabase.storage.from('store-logos').getPublicUrl(path).data.publicUrl : '';
export const storeItemImageUrl = (path: string) => supabase ? supabase.storage.from('store-item-images').getPublicUrl(path).data.publicUrl : '';

export async function fetchStores(): Promise<Store[]> {
  if (!supabase) throw new Error('not configured');
  const query = (columns: string) => supabase!.from('stores').select(columns).eq('visible', true).order('sort_order', { ascending: true }).order('created_at', { ascending: true });
  let { data, error } = await query(COLUMNS);
  // Until the logo migration is applied the column does not exist: show the stores without logos.
  // Older databases lack the newer columns: fall back step by step.
  if (error) ({ data, error } = await query(COLUMNS.replace('image_path,', '').replace('paused_until,', '').replace('sold_out_until,', '')));
  if (error) ({ data, error } = await query(COLUMNS.replace('image_path,', '').replace('paused_until,', '').replace('sold_out_until,', '').replace('logo_path,', '')));
  if (error) ({ data, error } = await query(COLUMNS.replace('image_path,', '').replace('paused_until,', '').replace('sold_out_until,', '').replace('logo_path,', '').replace('fixed_price_minor,', '')));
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
      refreshTimer = setTimeout(() => { refreshTimer = null; void refresh(true); }, 250);
    };
    const channel = db.channel(`store-catalog:${userId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'stores' }, refreshSoon)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'store_items' }, refreshSoon)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'store_offers' }, refreshSoon)
      .subscribe();
    void readPersisted<Store[]>(key, STALE_OK_MS).then((entry) => { if (active && entry) setStores((current) => current ?? entry.value); });
    void refresh();
    const timer = setInterval(() => { if (AppState.currentState === 'active') void refresh(true); }, POLL_MS);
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
