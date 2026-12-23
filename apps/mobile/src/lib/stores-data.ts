import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { supabase } from '@/lib/supabase';
import { cacheKey, isFresh, readMemory, readPersisted, writeMemory, writePersisted } from '@/lib/data-cache';
import { arabicLikePattern, itemPrices, mapItemRows, mapStoreRows, type ItemRow, type SaleItem, type Store, type StoreItem, type StoreRow } from '@/lib/stores';
import { useRetryWhile } from '@/lib/net-retry';
import { isSchemaError } from '@/lib/postgrest-errors';

// The store list (every visible store with its active offers) is one small request. A store's menu is loaded
// only when that store is opened, then kept (memory + disk) so it opens instantly next time and refreshes in
// the background. Searching for an item asks the server which stores have it, instead of downloading every menu.
const FRESH_MS = 2 * 60 * 1000;
// Changes reach the app through realtime; «خلص لليوم» / «معلّق» are timestamps checked on the phone.
// This slow check only catches up if the realtime connection dropped without notice.
const POLL_MS = 15 * 60 * 1000;
// Several edits by a store owner in a row become one download for every customer.
const REALTIME_DEBOUNCE_MS = 2000;
const STALE_OK_MS = 24 * 60 * 60 * 1000;
const MENU_STALE_OK_MS = 3 * 24 * 60 * 60 * 1000;
const LIST_COLUMNS = 'id,name,kind,area,open_hour,close_hour,tags,icon,tone,logo_path,cover_path,paused_until,sort_order,created_at,store_offers(id,item_id,need,reward,emoji,ends_at,created_at)';
// Each offer with the little the home page shows of its item, inside the same request. Asked for first, and
// dropped for good when this database cannot join the two.
const LIST_COLUMNS_WITH_OFFER_ITEM = LIST_COLUMNS.replace('ends_at,created_at)', 'ends_at,created_at,store_items(name,emoji,image_path,sold_out_until))');
let offerItemJoin: boolean | null = null;
const ITEM_COLUMNS = 'id,store_id,category,name,unit,description,emoji,image_path,sort_order,sold_out_until,fixed_price_minor,created_at';
// The offer price comes with a newer database: asked for first, dropped when the column is missing.
const ITEM_COLUMNS_WITH_OFFER = `${ITEM_COLUMNS},offer_price_minor`;
let offerPriceColumn: boolean | null = null;
const SALE_COLUMNS: string = 'id,store_id,name,emoji,image_path,fixed_price_minor,offer_price_minor,sold_out_until,sort_order';
type SaleRow = { id: string; store_id: string; name: string; emoji: string; image_path: string | null; fixed_price_minor: number | null; offer_price_minor: number | null; sold_out_until: string | null };

export const storeLogoUrl = (path: string) => supabase ? supabase.storage.from('store-logos').getPublicUrl(path).data.publicUrl : '';
export const storeCoverUrl = (path: string) => supabase ? supabase.storage.from('store-covers').getPublicUrl(path).data.publicUrl : '';
export const storeItemImageUrl = (path: string) => supabase ? supabase.storage.from('store-item-images').getPublicUrl(path).data.publicUrl : '';

/** The visible stores with their offers, without menus. */
export async function fetchStores(): Promise<Store[]> {
  if (!supabase) throw new Error('not configured');
  const query = (columns: string) => supabase!.from('stores').select(columns).eq('visible', true).order('sort_order', { ascending: true }).order('created_at', { ascending: true });
  // The items on an offer price, with what the home page shows of each: a small request beside the list,
  // never a reason for the list to fail.
  const sale: Promise<Map<string, SaleItem[]>> = offerPriceColumn === false ? Promise.resolve(new Map<string, SaleItem[]>())
    : Promise.resolve(supabase.from('store_items').select(SALE_COLUMNS).not('offer_price_minor', 'is', null).order('sort_order', { ascending: true }).limit(2000)).then(({ data: rows, error: saleError }) => {
      if (saleError) { if (isSchemaError(saleError)) offerPriceColumn = false; return new Map<string, SaleItem[]>(); }
      offerPriceColumn = true;
      const byStore = new Map<string, SaleItem[]>();
      for (const row of (rows ?? []) as unknown as SaleRow[]) {
        const price = itemPrices(row.fixed_price_minor ?? null, row.offer_price_minor ?? null);
        if (price.oldPriceMinor == null || price.fixedPriceMinor == null) continue; // an offer that is not below the usual price is no offer
        const list = byStore.get(row.store_id) ?? [];
        list.push({ id: row.id, name: row.name, emoji: row.emoji, imageUri: row.image_path ? storeItemImageUrl(row.image_path) || null : null, wasMinor: price.oldPriceMinor, nowMinor: price.fixedPriceMinor, soldOutUntil: row.sold_out_until ?? null });
        byStore.set(row.store_id, list);
      }
      return byStore;
    }, () => new Map<string, SaleItem[]>());
  let { data, error } = await query(offerItemJoin === false ? LIST_COLUMNS : LIST_COLUMNS_WITH_OFFER_ITEM);
  if (offerItemJoin !== false) {
    if (!error) offerItemJoin = true;
    else if (isSchemaError(error) || error.code === 'PGRST201') { if (offerItemJoin === null) offerItemJoin = false; ({ data, error } = await query(LIST_COLUMNS)); }
  }
  if (error && isSchemaError(error)) ({ data, error } = await query(LIST_COLUMNS.replace('cover_path,', '')));
  // Older databases lack the newer columns: fall back step by step. Only for a missing column:
  // a network failure or timeout is thrown straight away instead of repeating the slow request.
  if (error && isSchemaError(error)) ({ data, error } = await query(LIST_COLUMNS.replace('cover_path,', '').replace('paused_until,', '')));
  if (error && isSchemaError(error)) ({ data, error } = await query(LIST_COLUMNS.replace('cover_path,', '').replace('paused_until,', '').replace('logo_path,', '')));
  if (error) throw error;
  const onSale = await sale;
  return mapStoreRows((data ?? []) as unknown as StoreRow[], storeLogoUrl, storeItemImageUrl, storeCoverUrl).map((store) => { const saleItems = onSale.get(store.id); return saleItems ? { ...store, sale: true, saleItems } : store; });
}

/**
 * What these items cost the customer right now (the offer price while one is on). One small request, made right
 * before an order from a store is sent. Null when it could not be read in time: sending never waits on it for long.
 */
export async function fetchItemPrices(itemIds: string[], timeoutMs = 4000): Promise<Map<string, number | null> | null> {
  if (!supabase || !itemIds.length) return null;
  const read = async (): Promise<Map<string, number | null> | null> => {
    const query = (columns: string) => supabase!.from('store_items').select(columns).in('id', itemIds.slice(0, 100));
    let { data, error } = await query(offerPriceColumn === false ? 'id,fixed_price_minor' : 'id,fixed_price_minor,offer_price_minor');
    if (error && isSchemaError(error) && offerPriceColumn !== false) { offerPriceColumn = false; ({ data, error } = await query('id,fixed_price_minor')); }
    if (error) return null;
    return new Map(((data ?? []) as unknown as { id: string; fixed_price_minor: number | null; offer_price_minor?: number | null }[]).map((row) => [row.id, itemPrices(row.fixed_price_minor ?? null, row.offer_price_minor ?? null).fixedPriceMinor]));
  };
  try { return await Promise.race([read(), new Promise<null>((resolve) => setTimeout(() => resolve(null), timeoutMs))]); } catch { return null; }
}

/** One store's menu. */
export async function fetchStoreItems(storeId: string, storeName?: string): Promise<StoreItem[]> {
  if (!supabase) throw new Error('not configured');
  const query = (columns: string) => supabase!.from('store_items').select(columns).eq('store_id', storeId).order('sort_order', { ascending: true }).order('created_at', { ascending: true });
  let { data, error } = await query(offerPriceColumn === false ? ITEM_COLUMNS : ITEM_COLUMNS_WITH_OFFER);
  if (error && isSchemaError(error) && offerPriceColumn !== false) { offerPriceColumn = false; ({ data, error } = await query(ITEM_COLUMNS)); }
  else if (!error && offerPriceColumn === null) offerPriceColumn = true;
  if (error && isSchemaError(error)) ({ data, error } = await query(ITEM_COLUMNS.replace('image_path,', '').replace('sold_out_until,', '')));
  if (error && isSchemaError(error)) ({ data, error } = await query(ITEM_COLUMNS.replace('image_path,', '').replace('sold_out_until,', '').replace('fixed_price_minor,', '')));
  if (error) throw error;
  return mapItemRows((data ?? []) as unknown as ItemRow[], storeItemImageUrl, storeName);
}

/**
 * Whether a changed menu row changes what the store list says about offers (the «تخفيضات» badge and the home
 * page's offers card): the row is on an offer price now, the list still shows it as one, or a gift offer shown
 * on the home page is tied to it.
 */
export function itemChangeTouchesSales(list: Store[] | null, payload: { new: unknown; old: unknown }): boolean {
  const row = (payload.new ?? {}) as { id?: unknown; offer_price_minor?: unknown };
  const old = (payload.old ?? {}) as { id?: unknown };
  if (row.offer_price_minor != null) return true;
  const itemId = typeof row.id === 'string' ? row.id : typeof old.id === 'string' ? old.id : null;
  return !!itemId && (list ?? []).some((store) => store.saleItems?.some((item) => item.id === itemId) || store.offers.some((offer) => offer.itemId === itemId && !!offer.item));
}

type Menu = { items: StoreItem[]; at: number };
export type StoresState = {
  stores: Store[] | null; loading: boolean; failed: boolean; refresh: (force?: boolean) => Promise<void>;
  /** Loads one store's menu (instantly from the saved copy, then from the server when it is older than a couple of minutes). */
  loadItems: (storeId: string, force?: boolean) => Promise<void>;
};

export function useStores(userId: string, enabled = true): StoresState {
  const key = cacheKey(userId, 'stores-list');
  const menuKey = useCallback((storeId: string) => cacheKey(userId, `store-menu:${storeId}`), [userId]);
  const [list, setList] = useState<Store[] | null>(() => readMemory<Store[]>(key)?.value ?? null);
  const [menus, setMenus] = useState<Record<string, Menu>>({});
  const [menuFailed, setMenuFailed] = useState<Record<string, boolean>>({});
  const menusRef = useRef<Record<string, Menu>>({});
  const listRef = useRef<Store[] | null>(list);
  useEffect(() => { listRef.current = list; }, [list]);
  const menuRequests = useRef(new Map<string, Promise<void>>());
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const running = useRef(false);
  const refresh = useCallback(async (force = false) => {
    if (running.current || !supabase) return;
    if (!force && isFresh(key, FRESH_MS)) return;
    running.current = true; setLoading(true);
    try {
      const next = await fetchStores();
      writePersisted(key, next); setList(next); setFailed(false);
    } catch {
      // keep whatever is on screen; only say so when there is nothing to show
      setFailed(true);
    } finally { running.current = false; setLoading(false); }
  }, [key]);

  // The list failed to load: ask again by itself (5 s, 15 s, 30 s, then every minute) until it comes.
  useRetryWhile(enabled && failed, () => { void refresh(true); });

  const keepMenu = useCallback((storeId: string, menu: Menu) => {
    menusRef.current = { ...menusRef.current, [storeId]: menu };
    setMenus(menusRef.current);
  }, []);
  const loadItems = useCallback((storeId: string, force = false): Promise<void> => {
    const running = menuRequests.current.get(storeId);
    if (running) return running;
    const request = (async () => {
      // the saved copy first: the menu shows at once, also without a connection
      if (!menusRef.current[storeId]) {
        const saved = await readPersisted<StoreItem[]>(menuKey(storeId), MENU_STALE_OK_MS);
        if (saved && !menusRef.current[storeId]) keepMenu(storeId, { items: saved.value, at: saved.at });
      }
      const current = menusRef.current[storeId];
      if (!force && current && Date.now() - current.at < FRESH_MS) return;
      if (!supabase) return;
      try {
        const storeName = list?.find((store) => store.id === storeId)?.name;
        const items = await fetchStoreItems(storeId, storeName);
        writePersisted(menuKey(storeId), items);
        keepMenu(storeId, { items, at: Date.now() });
        setMenuFailed((state) => (state[storeId] ? { ...state, [storeId]: false } : state));
      } catch {
        setMenuFailed((state) => ({ ...state, [storeId]: true }));
      }
    })().finally(() => { menuRequests.current.delete(storeId); });
    menuRequests.current.set(storeId, request);
    return request;
  }, [keepMenu, list, menuKey]);

  useEffect(() => {
    if (!enabled || !supabase) return;
    let active = true;
    let refreshTimer: ReturnType<typeof setTimeout> | null = null;
    const menuTimers = new Map<string, ReturnType<typeof setTimeout>>();
    const db = supabase;
    const refreshSoon = () => {
      if (refreshTimer) clearTimeout(refreshTimer);
      refreshTimer = setTimeout(() => { refreshTimer = null; void refresh(true); }, REALTIME_DEBOUNCE_MS);
    };
    // an item change reloads only that store's menu, and only if this phone has it
    const menuSoon = (payload: { new: unknown; old: unknown }) => {
      const row = (payload.new ?? {}) as { store_id?: unknown };
      const old = (payload.old ?? {}) as { store_id?: unknown };
      const storeId = typeof row.store_id === 'string' ? row.store_id : typeof old.store_id === 'string' ? old.store_id : null;
      if (itemChangeTouchesSales(listRef.current, payload)) refreshSoon(); // the offers shown from the list follow at once
      if (!storeId) return;
      if (!menusRef.current[storeId]) return;
      const pending = menuTimers.get(storeId);
      if (pending) clearTimeout(pending);
      menuTimers.set(storeId, setTimeout(() => { menuTimers.delete(storeId); void loadItems(storeId, true); }, REALTIME_DEBOUNCE_MS));
    };
    let dropped = false;
    const channel = db.channel(`store-catalog:${userId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'stores' }, refreshSoon)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'store_items' }, menuSoon)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'store_offers' }, refreshSoon)
      .subscribe((status) => {
        // Back after a dropped connection: changes made meanwhile were missed, fetch once.
        if (status === 'SUBSCRIBED') {
          // menus saved meanwhile may have missed changes: the next open reloads them
          if (dropped) { dropped = false; refreshSoon(); menusRef.current = Object.fromEntries(Object.entries(menusRef.current).map(([id, menu]) => [id, { ...menu, at: 0 }])); }
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') dropped = true;
      });
    void readPersisted<Store[]>(key, STALE_OK_MS).then((entry) => { if (active && entry) setList((current) => current ?? entry.value); });
    // Started from a resolved promise, not synchronously inside the effect body.
    void Promise.resolve().then(() => (active ? refresh() : undefined));
    const timer = setInterval(() => { if (AppState.currentState === 'active' && !isFresh(key, POLL_MS)) void refresh(true); }, POLL_MS);
    const sub = AppState.addEventListener('change', (state) => { if (state === 'active') void refresh(); });
    return () => {
      active = false;
      if (refreshTimer) clearTimeout(refreshTimer);
      for (const pending of menuTimers.values()) clearTimeout(pending);
      clearInterval(timer);
      sub.remove();
      void db.removeChannel(channel);
    };
  }, [enabled, key, loadItems, menuKey, refresh, userId]);

  const stores = useMemo(() => list?.map((store) => {
    const menu = menus[store.id];
    return { ...store, items: menu?.items ?? [], itemsReady: !!menu, itemsFailed: !menu && !!menuFailed[store.id] };
  }) ?? null, [list, menuFailed, menus]);
  return { stores, loading, failed, refresh, loadItems };
}

/**
 * Stores whose menu has an item matching the search, asked from the server (a short pause after typing, one
 * small request; repeated searches come from memory). Menus are not all on the phone any more.
 */
export function useItemSearch(query: string): ReadonlySet<string> {
  const pattern = arabicLikePattern(query);
  const [found, setFound] = useState<{ pattern: string; ids: ReadonlySet<string> } | null>(null);
  useEffect(() => {
    if (!pattern || !supabase) return;
    const cached = readMemory<string[]>(`item-search:${pattern}`);
    let active = true;
    const timer = setTimeout(() => {
      if (cached && Date.now() - cached.at < FRESH_MS) { setFound({ pattern, ids: new Set(cached.value) }); return; }
      void Promise.resolve(supabase!.from('store_items').select('store_id').ilike('name', pattern).limit(500)).then(({ data, error }) => {
        if (!active || error) return;
        const ids = [...new Set((data ?? []).map((row) => row.store_id))];
        writeMemory(`item-search:${pattern}`, ids);
        setFound({ pattern, ids: new Set(ids) });
      }, () => undefined);
    }, cached ? 0 : 350);
    return () => { active = false; clearTimeout(timer); };
  }, [pattern]);
  return useMemo(() => (found && pattern && found.pattern === pattern ? found.ids : new Set<string>()), [found, pattern]);
}
