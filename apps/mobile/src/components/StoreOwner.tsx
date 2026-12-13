import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, AppState, Keyboard, Linking, Modal, Platform, RefreshControl, ScrollView, Switch, TextInput, Vibration, View, useWindowDimensions } from 'react-native';
import { Image } from 'expo-image';
import { confirmDialog } from '@/components/ConfirmDialog';
import { Pressable } from '@/components/PressableFeedback';
import { SafeAreaView } from 'react-native-safe-area-context';
import { SymbolView, type AndroidSymbol } from 'expo-symbols';
import { sfName } from '@/lib/sf-symbols';
import type { Database } from '@labbayk/shared/database.types';
import { AppText as Text } from '@/components/AppText';
import { useAppToast } from '@/components/Toast';
import { supabase } from '@/lib/supabase';
import { cacheKey, createRefreshScheduler, readMemory, readPersisted, writePersisted } from '@/lib/data-cache';
import { isSchemaError } from '@/lib/postgrest-errors';
import { ScrollEndProvider, useOnScrollEnd, useScrollEndHub } from '@/lib/scroll-end';
import { storeItemImageUrl, storeLogoUrl } from '@/lib/stores-data';
import { shrinkPhoto, type ShrunkPhoto } from '@/lib/image-compress';
import { launchPhotoPicker } from '@/lib/photo-picker';
import { useSupportContact, whatsappUrl } from '@/lib/support-contact';
import { agoLabel, formatHour, groupItems, hoursLabel, isFixedMenuStore, isPaused, isSoldOut, kindLabel, ownerOrderGroup, parseAmount, pauseEndLabel, pauseUntil, type StoreItem, type StoreKind } from '@/lib/stores';

// The restaurant-owner app: three tabs (الطلبات / القائمة / المحل). The owner answers new orders with a
// preparation time, types the purchase total when the order is ready, sees the driver's name and phone once one
// is assigned, can stop receiving orders for a while and mark items as sold out for the day.
// The owner never sees the customer's address or phone: orders come from the store_list_orders function.

type Theme = 'dark' | 'light';
type Palette = { bg: string; surface: string; raised: string; border: string; text: string; muted: string; accent: string; onAccent: string; danger: string; dangerBg: string; goldBg: string; goldFg: string; okBg: string; okFg: string; scrim: string; sheet: string };
const palettes: Record<Theme, Palette> = {
  dark: { bg: '#0B1411', surface: '#142119', raised: '#1B2C21', border: '#2C4034', text: '#F3F7F3', muted: '#A9B9B0', accent: '#B7FF30', onAccent: '#0B1411', danger: '#FF8A8A', dangerBg: '#2A1C1D', goldBg: '#3A2D18', goldFg: '#F0CC83', okBg: '#16301F', okFg: '#7FE3A8', scrim: 'rgba(5,12,8,0.72)', sheet: '#142119' },
  light: { bg: '#F4F8F1', surface: '#FFFFFF', raised: '#EFF5E8', border: '#DCE4D8', text: '#20241F', muted: '#5D645B', accent: '#287A55', onAccent: '#FFFFFF', danger: '#B42318', dangerBg: '#FBE9E7', goldBg: '#FFF1D6', goldFg: '#8A5A00', okBg: '#E3F4EA', okFg: '#1D6B45', scrim: 'rgba(20,30,24,0.45)', sheet: '#FFFFFF' },
};
const rtl = { direction: 'rtl' } as const;
const money = new Intl.NumberFormat('en-US');

type OStore = { id: string; name: string; kind: StoreKind; area: string; open_hour: number; close_hour: number; logo_path: string | null; paused_until: string | null };
type OItem = { id: string; store_id: string; category: string; name: string; unit: string; description: string | null; emoji: string; image_path: string | null; sort_order: number; sold_out_until: string | null; fixed_price_minor: number | null };
type OOrder = Database['public']['Functions']['store_list_orders']['Returns'][number];
type Sheet = { kind: 'accept' | 'reject' | 'add'; order: OOrder } | null;
type OwnerCatalog = { stores: OStore[]; items: OItem[]; phones: Record<string, string | null> };
type OwnerWorkspaceData = OwnerCatalog & { orders: OOrder[] };
type Busy = ReadonlySet<string>;
type ActionResult = { error: { message: string; code?: string } | null };

const OWNER_DATA_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const OWNER_CACHE_WRITE_MS = 60 * 1000;
/** Orders are polled this often; the menu and the store only every CATALOG_POLL_MS (they rarely change). */
const ORDERS_POLL_MS = 15 * 1000;
const CATALOG_POLL_MS = 5 * 60 * 1000;
/** A refresh that has not answered by then counts as failed, instead of waiting minutes on a hanging line. */
const READ_TIMEOUT_MS = 15 * 1000;
/** After the last good answer the buttons keep working this long: the server rejects anything outdated anyway. */
const WRITE_GRACE_MS = 2 * 60 * 1000;
const NAG_EVERY_MS = 60 * 1000;
const HIDDEN_FOR_GOOD_MS = 100 * 365 * 24 * 60 * 60 * 1000;
const freshCacheEntry = <T,>(entry: { value: T; at: number } | null) => entry && Date.now() - entry.at <= OWNER_DATA_TTL_MS ? entry : null;
const newItemId = () => 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (char) => { const value = Math.random() * 16 | 0; return (char === 'x' ? value : (value & 3 | 8)).toString(16); });
/** Keeps the old reference when nothing changed, so the screens do not redraw for an identical answer. */
const same = <T,>(previous: T | undefined, next: T): T => previous !== undefined && JSON.stringify(previous) === JSON.stringify(next) ? previous : next;
function timeoutSignal(ms: number) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  return { signal: controller.signal, done: () => clearTimeout(timer) };
}

const PREP_OPTIONS = [10, 20, 30, 45];
const REJECT_REASONS = ['خلص صنف من الطلب', 'المحل مشغول هلأ', 'المحل رح يسكّر', 'ما بنقدر نجهّز هالطلب'];

function Sym({ name, size = 18, color }: { name: AndroidSymbol; size?: number; color: string }) {
  return <SymbolView name={{ ios: sfName(name), android: name, web: name }} tintColor={color} size={size} />;
}
const ask = (title: string, message: string, label: string) => confirmDialog(title, message, label);
const errorText = (message: string) =>
  message.includes('already answered') ? 'تم الرد على هالطلب من قبل.' : message.includes('closed') ? 'هالطلب انتهى أو انلغى.' : message.includes('not being prepared') ? 'لازم تقبل الطلب أول.'
    : message.includes('Item photo too large') ? 'الصورة كبيرة حتى بعد الضغط. جرّب صورة ثانية.'
    : message.includes('Purchase already recorded') ? 'سعر هالطلب مسجّل من قبل.' : message.includes('Invalid item text') ? 'اكتب اسم الصنف (من حرفين لـ 60 حرف).' : message.includes('too long') ? 'نص الطلب صار طويل كتير.' : message.includes('Invalid price') ? 'اكتب السعر بشكل صحيح.' : message.includes('Preparation time') ? 'اختار وقت التجهيز.'
      : message.includes('not ready') ? 'الطلب لسا مو جاهز.' : message.includes('Invalid pause') ? 'مدة غير صحيحة.' : 'ما زبطت العملية. تأكد من الاتصال وحاول مرة ثانية.';

/** Height of the on-screen keyboard. Android does not resize a Modal for it, so the sheet lifts itself by this much. */
function useKeyboardHeight() {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    const show = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', (e) => setHeight(e.endCoordinates.height));
    const hide = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => setHeight(0));
    return () => { show.remove(); hide.remove(); };
  }, []);
  return height;
}

function Sheet_({ p, title, onClose, children, footer, centerTitle }: { p: Palette; title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; centerTitle?: boolean }) {
  const keyboard = useKeyboardHeight();
  const { height: screen } = useWindowDimensions();
  // with the keyboard up the sheet sits on top of it and may use only the room left above it
  const room = keyboard ? Math.max(220, screen - keyboard - 48) : screen * 0.9;
  return <Modal transparent animationType="slide" statusBarTranslucent onRequestClose={onClose}>
    <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: p.scrim, paddingBottom: keyboard }}>
      <Pressable onPress={onClose} accessibilityLabel="إغلاق" style={{ flex: 1 }} />
      <View style={{ ...rtl, maxHeight: room, backgroundColor: p.sheet, borderTopLeftRadius: 28, borderTopRightRadius: 28, borderWidth: 1, borderColor: p.border, paddingHorizontal: 16, paddingTop: 10, paddingBottom: footer ? 0 : keyboard ? 12 : 22 }}>
        <View style={{ alignSelf: 'center', width: 44, height: 5, borderRadius: 3, backgroundColor: p.border, marginBottom: 12 }} />
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: footer ? 20 : 14, paddingBottom: footer ? 16 : 8 }}><Text style={{ color: p.text, fontSize: 19, fontWeight: '900', textAlign: centerTitle ? 'center' : 'right' }}>{title}</Text>{children}</ScrollView>
        {footer ? <View style={{ marginHorizontal: -16, paddingHorizontal: 16, paddingTop: 14, paddingBottom: keyboard ? 14 : 34, gap: 10, backgroundColor: p.raised, borderTopWidth: 1, borderTopColor: p.border, borderTopLeftRadius: 24, borderTopRightRadius: 24 }}>{footer}</View> : null}
      </View>
    </View>
  </Modal>;
}
function Btn({ p, label, onPress, tone = 'primary', disabled, busy, flex }: { p: Palette; label: string; onPress: () => void; tone?: 'primary' | 'quiet' | 'danger'; disabled?: boolean; busy?: boolean; flex?: boolean }) {
  const bg = tone === 'primary' ? p.accent : tone === 'danger' ? p.dangerBg : p.raised; const fg = tone === 'primary' ? p.onAccent : tone === 'danger' ? p.danger : p.text;
  return <Pressable disabled={disabled || busy} onPress={onPress} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !!(disabled || busy), busy: !!busy }}
    style={{ flex: flex ? 1 : undefined, minHeight: 50, borderRadius: 16, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: bg, borderWidth: tone === 'primary' ? 0 : 1, borderColor: tone === 'danger' ? p.danger : p.border, opacity: disabled && !busy ? 0.45 : 1 }}>
    {busy ? <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><ActivityIndicator color={fg} /><Text style={{ color: fg, fontSize: 14, fontWeight: '800' }}>لحظة…</Text></View> : <Text style={{ color: fg, fontSize: 15, fontWeight: '900' }}>{label}</Text>}
  </Pressable>;
}
/** Shown inside a sheet while the connection is down: the sheet stays open and keeps what was typed. */
function OfflineNote({ p }: { p: Palette }) {
  return <Text style={{ color: p.goldFg, fontSize: 12.5, lineHeight: 19, textAlign: 'right', fontWeight: '800' }}>الاتصال مقطوع هلأ. استنى لحد ما يرجع، واللي كتبته بيضل محفوظ.</Text>;
}
function Chip({ p, label, on, onPress }: { p: Palette; label: string; on: boolean; onPress: () => void }) {
  return <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: on }} style={{ paddingHorizontal: 16, minHeight: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? p.accent : p.raised, borderWidth: 1, borderColor: on ? p.accent : p.border }}>
    <Text style={{ color: on ? p.onAccent : p.text, fontSize: 14, fontWeight: '800' }}>{label}</Text></Pressable>;
}

// Whether the database has store_owner_catalog (null = not known yet in this run of the app). Until the
// migration is applied the app keeps the older two-step read, without losing time asking for the missing function.
let catalogFunction: 'present' | 'missing' | null = null;
/** The owner's stores, their menu and phone numbers. null = the request failed. */
async function loadCatalog(userId: string, signal: AbortSignal): Promise<OwnerCatalog | null> {
  if (!supabase) return null;
  const readLinks = async () => {
    // Every visible store is readable by every signed-in user, so the owner's own stores are picked explicitly.
    let result = await supabase!.from('store_owners').select('store_id,phone').eq('user_id', userId).abortSignal(signal);
    // Older project schemas may not have the phone column; a network error is not retried with another query.
    if (result.error && isSchemaError(result.error)) result = (await supabase!.from('store_owners').select('store_id').eq('user_id', userId).abortSignal(signal)) as unknown as typeof result;
    return result;
  };
  let linksRequest: ReturnType<typeof readLinks> | null = null;
  if (catalogFunction !== 'missing') {
    // the first time, the older read starts alongside, so an older database costs no extra wait
    if (catalogFunction === null) linksRequest = readLinks();
    // one request for everything (stores, menu, phones) instead of two in a row
    const { data, error } = await supabase.rpc('store_owner_catalog').abortSignal(signal);
    if (!error && data && typeof data === 'object' && !Array.isArray(data)) {
      catalogFunction = 'present';
      const row = data as { stores?: unknown; items?: unknown; phones?: unknown };
      return { stores: (row.stores ?? []) as OStore[], items: (row.items ?? []) as OItem[], phones: (row.phones ?? {}) as Record<string, string | null> };
    }
    if (!error || !isSchemaError(error)) { void linksRequest?.catch(() => undefined); return null; }
    catalogFunction = 'missing';
  }
  const linked = await (linksRequest ?? readLinks());
  if (linked.error) return null;
  const ids = (linked.data ?? []).map((row) => row.store_id);
  const phones = Object.fromEntries((linked.data ?? []).map((row) => [row.store_id, (row as { phone?: string | null }).phone ?? null]));
  if (!ids.length) return { stores: [], items: [], phones };
  const [s, i] = await Promise.all([
    (async () => {
      let result = await supabase!.from('stores').select('id,name,kind,area,open_hour,close_hour,logo_path,paused_until').in('id', ids).order('created_at').abortSignal(signal);
      // Older project schemas may not have the logo column yet.
      if (result.error && isSchemaError(result.error)) result = await supabase!.from('stores').select('id,name,kind,area,open_hour,close_hour,paused_until').in('id', ids).order('created_at').abortSignal(signal) as typeof result;
      return result;
    })(),
    supabase.from('store_items').select('id,store_id,category,name,unit,description,emoji,image_path,sort_order,sold_out_until,fixed_price_minor').in('store_id', ids).order('sort_order').order('created_at').abortSignal(signal),
  ]);
  if (s.error || i.error) return null;
  return { stores: s.data as unknown as OStore[], items: i.data as unknown as OItem[], phones };
}
async function loadOrders(signal: AbortSignal): Promise<OOrder[] | null> {
  if (!supabase) return null;
  const { data, error } = await supabase.rpc('store_list_orders').abortSignal(signal);
  return error ? null : data ?? [];
}

/** A change the owner made that the next server answer may not show yet (it may have been read before the change). */
type Override<T> = { at: number; patch: Partial<T> | 'deleted' };
function applyOverrides<T extends { id?: string; order_id?: string }>(rows: T[], overrides: Map<string, Override<T>>, keyOf: (row: T) => string, extra: T[] = []): T[] {
  if (!overrides.size && !extra.length) return rows;
  const known = new Set(rows.map(keyOf));
  const next: T[] = [];
  for (const row of [...rows, ...extra.filter((row) => !known.has(keyOf(row)))]) {
    const change = overrides.get(keyOf(row));
    if (change?.patch === 'deleted') continue;
    next.push(change ? { ...row, ...change.patch } : row);
  }
  return next;
}
/** Drops the changes that a server answer read after them already contains (still-running changes stay). */
function settleOverrides<T>(overrides: Map<string, Override<T>>, readStartedAt: number) {
  for (const [key, change] of overrides) if (change.at < readStartedAt) overrides.delete(key);
}

export function StoreOwnerWorkspace({ userId, email, theme, onToggleTheme, onSignOut }: { userId: string; email: string; theme: Theme; onToggleTheme: () => void; onSignOut: () => void }) {
  const p = palettes[theme];
  const toast = useAppToast();
  const workspaceKey = cacheKey(userId, 'store-owner-workspace');
  const profileCacheKey = cacheKey(userId, 'store-owner-profile');
  const initialWorkspace = freshCacheEntry(readMemory<OwnerWorkspaceData>(workspaceKey));
  const initialProfile = freshCacheEntry(readMemory<string>(profileCacheKey));
  const [ownerName, setOwnerName] = useState(initialProfile?.value ?? '');
  const [profileLoaded, setProfileLoaded] = useState(!!initialProfile);
  const [tab, setTab] = useState<'orders' | 'menu' | 'history' | 'store'>('orders');
  const [historyOpened, setHistoryOpened] = useState(false);
  const [historySignal, setHistorySignal] = useState(0);
  const [data, setData] = useState<OwnerWorkspaceData | null>(initialWorkspace?.value ?? null);
  const dataRef = useRef<OwnerWorkspaceData | null>(initialWorkspace?.value ?? null);
  const [dataUpdatedAt, setDataUpdatedAt] = useState<number | null>(initialWorkspace?.at ?? null);
  // the last time the server answered; buttons work for WRITE_GRACE_MS after it
  const [lastOkAt, setLastOkAt] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  // the page's ScrollView tells long lists (history, menu) when the owner nears the bottom
  const scrollEnd = useScrollEndHub();
  const [retrying, setRetrying] = useState(false);
  const [storeId, setStoreId] = useState<string | null>(null);
  const [sheet, setSheet] = useState<Sheet>(null);
  const [busy, setBusy] = useState<Busy>(() => new Set());
  const locks = useRef(new Set<string>());
  const [now, setNow] = useState(() => new Date());
  const seenNew = useRef<Set<string> | null>(null);
  const inFlight = useRef<Promise<void> | null>(null);
  const queued = useRef({ again: false, catalog: false });
  const catalogLoadedAt = useRef(0);
  const lastNagAt = useRef(0);
  const serverDataLoaded = useRef(false);
  const profileFromServer = useRef(false);
  const lastCacheWriteAt = useRef(initialWorkspace?.at ?? 0);
  const itemOverrides = useRef(new Map<string, Override<OItem>>());
  const addedItems = useRef(new Map<string, OItem>());
  const orderOverrides = useRef(new Map<string, Override<OOrder>>());
  const ownedStoreIds = useRef(new Set<string>());
  useEffect(() => {
    ownedStoreIds.current = new Set(data?.stores.map((s) => s.id) ?? []);
  }, [data?.stores]);

  /** Every change of the workspace data goes through here, so dataRef always holds what is on screen. */
  const updateData = useCallback((change: (current: OwnerWorkspaceData | null) => OwnerWorkspaceData | null) => {
    const next = change(dataRef.current);
    if (next === dataRef.current) return;
    dataRef.current = next;
    setData(next);
  }, []);
  /** Re-applies the owner's own pending changes on top of the current data. */
  const withOverrides = useCallback((current: OwnerWorkspaceData): OwnerWorkspaceData => ({
    ...current,
    items: applyOverrides(current.items, itemOverrides.current, (row) => row.id, [...addedItems.current.values()]),
    orders: applyOverrides(current.orders, orderOverrides.current, (row) => row.order_id),
  }), []);

  useEffect(() => {
    let active = true;
    const cachedWorkspace = freshCacheEntry(readMemory<OwnerWorkspaceData>(workspaceKey));
    serverDataLoaded.current = false;
    catalogLoadedAt.current = 0;
    lastCacheWriteAt.current = cachedWorkspace?.at ?? 0;
    updateData(() => cachedWorkspace?.value ?? null);
    setDataUpdatedAt(cachedWorkspace?.at ?? null);
    setLastOkAt(null);
    setFailed(false);
    void readPersisted<OwnerWorkspaceData>(workspaceKey, OWNER_DATA_TTL_MS).then((entry) => {
      const cached = freshCacheEntry(entry);
      if (!active || !cached || serverDataLoaded.current) return;
      updateData((current) => current ?? cached.value);
      setDataUpdatedAt((current) => current ?? cached.at);
      lastCacheWriteAt.current = cached.at;
      seenNew.current ??= new Set(cached.value.orders.filter((order) => ownerOrderGroup({ orderId: order.order_id, storeStatus: order.store_status, status: order.status }) === 'new').map((order) => order.order_id));
    });
    return () => { active = false; };
  }, [updateData, workspaceKey]);

  /** Reads the owner's name. A failure keeps what we knew: it never blanks the name or locks the screens. */
  const profileRequest = useRef<Promise<boolean> | null>(null);
  const loadProfile = useCallback((): Promise<boolean> => {
    // one request at a time: the first refresh and the screen opening both ask for it
    profileRequest.current ??= readProfile().finally(() => { profileRequest.current = null; });
    return profileRequest.current;
    async function readProfile() {
    if (!supabase) return false;
    const t = timeoutSignal(READ_TIMEOUT_MS);
    try {
      const { data: row, error } = await supabase.from('profiles').select('display_name').eq('id', userId).abortSignal(t.signal).maybeSingle();
      if (error) return false;
      const name = row?.display_name?.trim() ?? '';
      profileFromServer.current = true;
      setOwnerName(name);
      writePersisted(profileCacheKey, name);
      setProfileLoaded(true);
      return true;
    } catch { return false; } finally { t.done(); }
    }
  }, [profileCacheKey, userId]);
  useEffect(() => {
    let active = true;
    const cachedProfile = freshCacheEntry(readMemory<string>(profileCacheKey));
    profileFromServer.current = false;
    setOwnerName(cachedProfile?.value ?? '');
    setProfileLoaded(!!cachedProfile);
    const fromDisk = readPersisted<string>(profileCacheKey, OWNER_DATA_TTL_MS).then((entry) => {
      const cached = freshCacheEntry(entry);
      if (!active || !cached || profileFromServer.current) return false;
      setOwnerName((current) => current || cached.value);
      setProfileLoaded(true);
      return true;
    });
    void Promise.all([loadProfile(), fromDisk]).then(([loaded, cached]) => {
      if (active && !loaded && !cached && !readMemory<string>(profileCacheKey)) toast('ما قدرنا نحمّل اسم صاحب المحل. اسحب لتحديث الصفحة.');
    });
    return () => { active = false; };
  }, [loadProfile, profileCacheKey, toast]);

  /**
   * Orders every time; the menu and the stores only when asked (or not loaded yet). A refresh asked for while one
   * is running is not dropped: it runs once more right after, so what the owner just changed is always read back.
   */
  const refresh = useCallback((options?: { catalog?: boolean }): Promise<void> => {
    if (inFlight.current) {
      queued.current.again = true;
      if (options?.catalog) queued.current.catalog = true;
      return inFlight.current;
    }
    const loop = async () => {
      let wantCatalog = !!options?.catalog;
      for (;;) {
        queued.current = { again: false, catalog: false };
        const startedAt = Date.now();
        const catalogNeeded = wantCatalog || !catalogLoadedAt.current || !dataRef.current;
        // Fallback for databases without pg_cron: this also makes the unanswered-order reminders go out.
        if (startedAt - lastNagAt.current >= NAG_EVERY_MS) { lastNagAt.current = startedAt; void supabase?.rpc('nag_unanswered_store_orders').then(() => undefined, () => undefined); }
        if (catalogNeeded && !profileFromServer.current) void loadProfile();
        const t = timeoutSignal(READ_TIMEOUT_MS);
        try {
          const [orders, catalog] = await Promise.all([loadOrders(t.signal), catalogNeeded ? loadCatalog(userId, t.signal) : Promise.resolve(undefined)]);
          const at = Date.now();
          if (orders) settleOverrides(orderOverrides.current, startedAt);
          if (catalog) { settleOverrides(itemOverrides.current, startedAt); for (const id of addedItems.current.keys()) if (catalog.items.some((item) => item.id === id)) addedItems.current.delete(id); }
          const previous = dataRef.current;
          const base: OwnerCatalog | null = catalog ?? previous;
          if (orders && base) {
            const merged = withOverrides({ stores: base.stores, items: base.items, phones: base.phones, orders });
            const next: OwnerWorkspaceData = { stores: same(previous?.stores, merged.stores), items: same(previous?.items, merged.items), phones: same(previous?.phones, merged.phones), orders: same(previous?.orders, merged.orders) };
            const changed = !previous || next.stores !== previous.stores || next.items !== previous.items || next.phones !== previous.phones || next.orders !== previous.orders;
            if (changed) updateData(() => next);
            serverDataLoaded.current = true;
            setDataUpdatedAt(at); setLastOkAt(at); setNow(new Date(at));
            if (catalog) catalogLoadedAt.current = at;
            if (changed && (catalog || at - lastCacheWriteAt.current >= OWNER_CACHE_WRITE_MS)) { writePersisted(workspaceKey, next); lastCacheWriteAt.current = at; }
            // A toast for a new order only counts after the latest server response.
            const fresh = orders.filter((order) => ownerOrderGroup({ orderId: order.order_id, storeStatus: order.store_status, status: order.status }) === 'new').map((order) => order.order_id);
            const known = seenNew.current;
            if (known) { const added = fresh.filter((id) => !known.has(id)); if (added.length) toast(added.length === 1 ? '🔔 وصلك طلب جديد' : `🔔 وصلك ${added.length} طلبات جديدة`); }
            seenNew.current = new Set(fresh);
          }
          // the orders answered but the menu did not: the menu is asked for again with the next refresh
          setFailed(!orders || (catalogNeeded && !catalog));
        } catch {
          setFailed(true);
        } finally {
          t.done();
        }
        if (!queued.current.again) break;
        wantCatalog = queued.current.catalog;
      }
    };
    const running = loop().finally(() => { inFlight.current = null; });
    inFlight.current = running;
    return running;
  }, [loadProfile, toast, updateData, userId, withOverrides, workspaceKey]);
  useEffect(() => { void Promise.resolve().then(() => refresh({ catalog: true })); }, [refresh]);
  useEffect(() => {
    const timer = setInterval(() => { if (AppState.currentState === 'active') void refresh({ catalog: Date.now() - catalogLoadedAt.current >= CATALOG_POLL_MS }); }, ORDERS_POLL_MS);
    const clock = setInterval(() => setNow(new Date()), 30000);
    const sub = AppState.addEventListener('change', (state) => { if (state === 'active') { setNow(new Date()); void refresh({ catalog: Date.now() - catalogLoadedAt.current >= 60000 }); } });
    return () => { clearInterval(timer); clearInterval(clock); sub.remove(); };
  }, [refresh]);
  useEffect(() => {
    if (!supabase) return;
    const ordersSoon = createRefreshScheduler(() => refresh(), 400);
    const catalogSoon = createRefreshScheduler(() => refresh({ catalog: true }), 800);
    const belongsToOwner = (payload: { new: unknown; old: unknown }, key: 'id' | 'store_id') => {
      const current = payload.new as Record<string, unknown>;
      const previous = payload.old as Record<string, unknown>;
      const id = current?.[key] ?? previous?.[key];
      return typeof id === 'string' && ownedStoreIds.current.has(id);
    };
    let subscribedBefore = false;
    const channel = supabase.channel(`store-owner-${userId}`)
      // Every new order, cancellation and driver change reaches the owner as a notification row: it shows at once
      // instead of waiting for the next poll.
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications', filter: `recipient_id=eq.${userId}` }, () => ordersSoon.schedule())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'stores' }, (payload) => {
        if (belongsToOwner(payload, 'id')) catalogSoon.schedule();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'store_items' }, (payload) => {
        if (belongsToOwner(payload, 'store_id')) catalogSoon.schedule();
      })
      .subscribe((status) => {
        // after a dropped connection comes back, whatever was missed meanwhile is read once
        if (status === 'SUBSCRIBED') { if (subscribedBefore) ordersSoon.schedule(); subscribedBefore = true; }
      });
    return () => { ordersSoon.cancel(); catalogSoon.cancel(); void supabase?.removeChannel(channel); };
  }, [refresh, userId]);

  const store = useMemo(() => data?.stores.find((s) => s.id === storeId) ?? data?.stores[0] ?? null, [data, storeId]);
  const ownerPhone = store ? data?.phones[store.id] ?? '' : '';
  const ownerNameReady = ownerName.trim().length >= 2;
  const emailReady = email.trim().length > 0;
  const phoneReady = /^\d{10}$/.test(ownerPhone);
  const ownerDetailsReady = profileLoaded && ownerNameReady && emailReady && phoneReady;
  // The owner is sent to the store tab only when we know the details are missing. While the name is still
  // unknown (a slow or failed request) the orders stay reachable.
  const detailsMissing = !!store && profileLoaded && !ownerDetailsReady;
  const activeTab = detailsMissing ? 'store' : tab;
  const orders = useMemo(() => (data?.orders ?? []).filter((o) => !store || o.store_id === store.id), [data, store]);
  const items = useMemo(() => (data?.items ?? []).filter((i) => !store || i.store_id === store.id), [data, store]);
  const canWrite = lastOkAt !== null && now.getTime() - lastOkAt < WRITE_GRACE_MS;
  const newCount = canWrite ? orders.filter((o) => ownerOrderGroup({ orderId: o.order_id, storeStatus: o.store_status, status: o.status }) === 'new').length : 0;
  const pausedNow = store ? isPaused({ pausedUntil: store.paused_until }, now) : false;
  const logoUri = store?.logo_path ? storeLogoUrl(store.logo_path) : null;
  // While an order waits for an answer the phone keeps vibrating (the push ring covers the background).
  useEffect(() => {
    if (!canWrite || !newCount || Platform.OS === 'web') return;
    const start = () => Vibration.vibrate([0, 800, 500, 800, 1800], true);
    if (AppState.currentState === 'active') start();
    // In the background the push ring takes over; the phone must not keep buzzing in a pocket.
    const sub = AppState.addEventListener('change', (state) => { if (state === 'active') start(); else Vibration.cancel(); });
    return () => { sub.remove(); Vibration.cancel(); };
  }, [canWrite, newCount]);
  // A sheet for an order that moved on meanwhile (answered elsewhere, cancelled by the customer) is not shown any
  // more. A dropped connection does not close it: what the owner typed stays.
  const liveSheet = useMemo<Sheet>(() => {
    if (!sheet || !data) return null;
    const current = data.orders.find((o) => o.order_id === sheet.order.order_id);
    if (!current) return sheet;
    const group = ownerOrderGroup({ orderId: current.order_id, storeStatus: current.store_status, status: current.status });
    return (sheet.kind === 'add' ? group === 'preparing' || group === 'ready' : group === 'new') ? sheet : null;
  }, [data, sheet]);

  const markBusy = (key: string, on: boolean) => {
    if (on) locks.current.add(key); else locks.current.delete(key);
    setBusy((current) => { const next = new Set(current); if (on) next.add(key); else next.delete(key); return next; });
  };
  /**
   * Runs one change on the server. The button spins only while the server works: the screen updates from the
   * answer right away (onDone) and the fresh data is read in the background.
   */
  const run = async (key: string, action: () => PromiseLike<ActionResult>, okMessage?: string, options?: { catalog?: boolean; onDone?: () => void }) => {
    if (!canWrite) { toast('الاتصال مقطوع هلأ. استنى لحد ما يرجع وجرّب مرة ثانية.'); return false; }
    if (locks.current.has(key)) return false;
    markBusy(key, true);
    try {
      const { error } = await action();
      if (error) { toast(errorText(error.message)); void refresh({ catalog: options?.catalog }); return false; }
      options?.onDone?.();
      if (okMessage) toast(okMessage);
      void refresh({ catalog: options?.catalog });
      return true;
    } catch {
      toast('ما زبطت العملية. تأكد من الاتصال وحاول مرة ثانية.');
      void refresh({ catalog: options?.catalog });
      return false;
    } finally {
      markBusy(key, false);
    }
  };
  /** Shows a change to one order at once; the next server answer read after it replaces it. */
  const patchOrder = (orderId: string, patch: Partial<OOrder>) => {
    orderOverrides.current.set(orderId, { at: Date.now(), patch });
    updateData((current) => current && { ...current, orders: applyOverrides(current.orders, orderOverrides.current, (row) => row.order_id) });
  };
  const patchItem = (itemId: string, patch: Partial<OItem> | 'deleted', at = Date.now()) => {
    itemOverrides.current.set(itemId, { at, patch });
    updateData((current) => current && withOverrides(current));
  };
  const dropItemPatch = (itemId: string, restore: OItem | null) => {
    itemOverrides.current.delete(itemId);
    addedItems.current.delete(itemId);
    updateData((current) => {
      if (!current) return current;
      const rows = restore ? current.items.map((row) => row.id === itemId ? restore : row) : current.items.filter((row) => row.id !== itemId);
      return withOverrides({ ...current, items: rows });
    });
  };

  // The switch flips the moment it is touched; only a failed save puts it back.
  const toggleItem = (item: OItem, available: boolean) => {
    if (!canWrite) { toast('الاتصال مقطوع هلأ. استنى لحد ما يرجع وجرّب مرة ثانية.'); return; }
    const key = `item-${item.id}`;
    if (locks.current.has(key)) return;
    const before = item;
    const soldOut = available ? null : new Date(Date.now() + HIDDEN_FOR_GOOD_MS).toISOString();
    // still running: kept on top of every answer until the server confirmed
    patchItem(item.id, { sold_out_until: soldOut }, Number.POSITIVE_INFINITY);
    markBusy(key, true);
    void Promise.resolve(supabase!.rpc('store_set_item_available', { p_item_id: item.id, p_available: available })).then(({ error }) => {
      if (error) { dropItemPatch(item.id, before); toast(errorText(error.message)); return; }
      patchItem(item.id, { sold_out_until: soldOut });
      void refresh({ catalog: true });
    }, () => { dropItemPatch(item.id, before); toast('ما زبط التغيير. تأكد من الاتصال وحاول مرة ثانية.'); })
      .finally(() => markBusy(key, false));
  };

  const redeemStoreInvite = async (code: string) => {
    if (!canWrite) { toast('الاتصال مقطوع هلأ. استنى لحد ما يرجع وجرّب مرة ثانية.'); return false; }
    if (locks.current.has('store-invite')) return false;
    markBusy('store-invite', true);
    try {
      const { data: storeName, error } = await supabase!.rpc('redeem_store_invite', { p_code: code.trim() });
      if (error || !storeName) {
        toast('الرمز غير صالح أو منتهي أو مستخدم. تأكد من الإدارة.');
        return false;
      }
      toast(`تم ربط ${storeName} بحسابك`);
      void refresh({ catalog: true });
      return true;
    } catch {
      toast('ما زبط ربط المحل. تأكد من الاتصال وحاول مرة ثانية.');
      return false;
    } finally {
      markBusy('store-invite', false);
    }
  };

  // Stable handlers for the memoised menu rows (the latest version is always called).
  const menuHandlers = useRef<{ toggle: (item: OItem, available: boolean) => void; remove: (item: OItem) => Promise<void> }>({ toggle: toggleItem, remove: async () => undefined });
  const removeItem = async (item: OItem) => {
    if (!(await ask('حذف الصنف؟', `رح ينحذف «${item.name}» من قائمة المحل، وأي عرض مرتبط فيه رح ينحذف كمان.`, 'حذف الصنف'))) return;
    if (!store) return;
    const storeIdNow = store.id;
    void run(`delete-item-${item.id}`, async () => {
      const deleted = await supabase!.from('store_items').delete().eq('id', item.id).eq('store_id', storeIdNow);
      if (!deleted.error && item.image_path) await supabase!.storage.from('store-item-images').remove([item.image_path]);
      return deleted;
    }, 'انحذف الصنف', { catalog: true, onDone: () => patchItem(item.id, 'deleted') });
  };
  useEffect(() => { menuHandlers.current = { toggle: toggleItem, remove: removeItem }; });
  const onToggleStable = useCallback((item: OItem, available: boolean) => menuHandlers.current.toggle(item, available), []);
  const onDeleteStable = useCallback((item: OItem) => { void menuHandlers.current.remove(item); }, []);

  const pullToRefresh = () => {
    setRefreshing(true);
    if (activeTab === 'history') setHistorySignal((value) => value + 1);
    void Promise.all([refresh({ catalog: true }), loadProfile()]).finally(() => setRefreshing(false));
  };

  const header = <View style={{ ...rtl, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 18, paddingTop: 10, paddingBottom: 12 }}>
    <View style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: p.raised, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>{logoUri ? <Image source={{ uri: logoUri }} cachePolicy="memory-disk" contentFit="cover" style={{ width: '100%', height: '100%' }} accessibilityLabel={`شعار ${store?.name ?? 'المحل'}`} /> : <Sym name="storefront" size={24} color={p.accent} />}</View>
    <View style={{ flex: 1, minWidth: 0 }}>
      <Text numberOfLines={1} style={{ color: p.text, fontSize: 18, fontWeight: '900', textAlign: 'right' }}>{store?.name ?? 'محلّي'}</Text>
      <Text style={{ color: detailsMissing ? p.goldFg : pausedNowColor(p, pausedNow), fontSize: 12, fontWeight: '800', textAlign: 'right' }}>{!store ? 'صاحب محل' : detailsMissing ? '⚠️ أكمل بيانات صاحب المحل لبدء استقبال الطلبات' : pausedNow ? `⏸️ موقّف الطلبات ${pauseEndLabel(store.paused_until, now)}` : '🟢 عم يستقبل طلبات'}</Text>
    </View>
    <Pressable onPress={onToggleTheme} accessibilityRole="button" accessibilityLabel="تبديل المظهر" style={{ width: 42, height: 42, borderRadius: 14, backgroundColor: p.raised, alignItems: 'center', justifyContent: 'center' }}><Sym name={theme === 'dark' ? 'light_mode' : 'dark_mode'} size={20} color={p.text} /></Pressable>
  </View>;

  const timeOf = (at: number) => new Date(at).toLocaleTimeString('ar', { hour: 'numeric', minute: '2-digit' });
  const statusLine = canWrite && !failed ? { bg: p.raised, fg: p.muted, text: `آخر تحديث: ${dataUpdatedAt ? timeOf(dataUpdatedAt) : 'الآن'}` }
    : canWrite ? { bg: p.goldBg, fg: p.goldFg, text: `الاتصال ضعيف · عم نعيد المحاولة. آخر تحديث ${dataUpdatedAt ? timeOf(dataUpdatedAt) : ''}` }
    : { bg: p.goldBg, fg: p.goldFg, text: `${failed ? 'الاتصال غير متاح' : 'عم نتحقق من الاتصال'} · عم نعرض آخر بيانات محفوظة${dataUpdatedAt ? ` من ${timeOf(dataUpdatedAt)}` : ''}. الإجراءات متوقفة لحد ما نتأكد من السيرفر.` };

  let body: ReactNode;
  if (!data) {
    body = <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 30 }}>
      {failed ? <><Text style={{ color: p.text, fontSize: 16, fontWeight: '900', textAlign: 'center' }}>ما قدرنا نحمّل بيانات المحل</Text><Text style={{ color: p.muted, fontSize: 13, textAlign: 'center' }}>تأكد من الاتصال وحاول مرة ثانية.</Text><Btn p={p} label="إعادة المحاولة" busy={retrying} onPress={() => { setRetrying(true); void refresh({ catalog: true }).finally(() => setRetrying(false)); }} /></> : <><ActivityIndicator color={p.accent} /><Text style={{ color: p.muted, fontSize: 13, textAlign: 'center' }}>عم نحمّل بيانات المحل…</Text></>}
    </View>;
  } else if (!store) {
    body = <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 30 }}>
      <Text style={{ color: p.text, fontSize: 16, fontWeight: '900', textAlign: 'center' }}>ما في محل مرتبط بحسابك</Text>
      <Text style={{ color: p.muted, fontSize: 13, lineHeight: 21, textAlign: 'center' }}>إذا الإدارة فكّت ارتباطك بالمحل، تواصل معهم.</Text>
      <Btn p={p} label="تسجيل الخروج" tone="quiet" onPress={onSignOut} />
    </View>;
  } else {
    body = <ScrollView onScroll={scrollEnd.onScroll} scrollEventThrottle={100} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={pullToRefresh} tintColor={p.accent} />} contentContainerStyle={{ ...rtl, paddingHorizontal: 18, paddingBottom: 24, gap: 12 }}><ScrollEndProvider hub={scrollEnd}>
      {data.stores.length > 1 ? <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, flexDirection: 'row' }}>{data.stores.map((s) => <Chip key={s.id} p={p} label={s.name} on={s.id === store.id} onPress={() => setStoreId(s.id)} />)}</ScrollView> : null}
      <View style={{ padding: 10, borderRadius: 14, backgroundColor: statusLine.bg }}><Text style={{ color: statusLine.fg, fontSize: 12, textAlign: 'right' }}>{statusLine.text}</Text></View>
      {activeTab === 'orders' && newCount ? <View accessibilityRole="alert" style={{ padding: 12, borderRadius: 16, backgroundColor: p.accent }}><Text style={{ color: p.onAccent, fontSize: 14.5, fontWeight: '900', textAlign: 'center' }}>🔔 {newCount === 1 ? 'في طلب بانتظار ردّك' : `في ${newCount} طلبات بانتظار ردّك`}</Text></View> : null}
      {historyOpened ? <View style={{ display: activeTab === 'history' ? 'flex' : 'none' }}><HistoryTab p={p} userId={userId} reloadSignal={historySignal} active={activeTab === 'history'} /></View> : null}
      {activeTab === 'orders' ? <OrdersTab p={p} orders={orders} now={now} busy={busy} paused={pausedNow} canWrite={canWrite} onSheet={setSheet}
        onReady={async (order) => { if (await ask('الطلب جاهز؟', `رح نبلّغ السائق والزبون إنو طلب #${order.order_id.slice(0, 6)} جاهز للاستلام.`, 'جاهز')) void run(`ready-${order.order_id}`, () => supabase!.rpc('store_mark_order_ready', { p_order_id: order.order_id }), 'الطلب جاهز وبلّغنا السائق والزبون', { onDone: () => patchOrder(order.order_id, { store_status: 'ready' }) }); }}
        />
        : activeTab === 'history' ? null
        : activeTab === 'menu' ? <MenuTab p={p} items={items} now={now} busy={busy} canWrite={canWrite} fixedPriceRequired={isFixedMenuStore(store.kind)} onToggle={onToggleStable}
          onSaveItem={async (initial, newId, values, imageDraft, removeImage) => {
            let uploadedPath: string | null = null;
            let savedImage: string | null = null;
            const storeIdNow = store.id;
            const result = await run(initial ? `save-item-${initial.id}` : 'add-item', async () => {
              let imagePath = removeImage ? null : initial?.image_path ?? null;
              if (imageDraft) {
                const response = await fetch(imageDraft.uri);
                const body = await response.arrayBuffer();
                if (body.byteLength > 1_000_000) return { error: { message: 'Item photo too large' } };
                uploadedPath = `${storeIdNow}/${Date.now()}-${Math.random().toString(36).slice(2, 10)}.jpg`;
                const { error: uploadError } = await supabase!.storage.from('store-item-images').upload(uploadedPath, body, { contentType: 'image/jpeg', cacheControl: '31536000', upsert: false });
                if (uploadError) { uploadedPath = null; return { error: uploadError }; }
                imagePath = uploadedPath;
              }
              savedImage = imagePath;
              const nextValues = { ...values, image_path: imagePath };
              const saved = initial
                ? await supabase!.from('store_items').update(nextValues).eq('id', initial.id).eq('store_id', storeIdNow)
                // the id is chosen here, so a second tap after a lost answer cannot add the same item twice
                : await supabase!.from('store_items').insert({ ...nextValues, id: newId, store_id: storeIdNow, sort_order: items.length });
              if (saved.error && uploadedPath) { await supabase!.storage.from('store-item-images').remove([uploadedPath]); uploadedPath = null; }
              if (saved.error?.code === '23505' && !initial) return { error: null };
              if (!saved.error && initial?.image_path && initial.image_path !== imagePath) await supabase!.storage.from('store-item-images').remove([initial.image_path]);
              return saved;
            }, initial ? `تعدّل ${values.name}` : `انضاف ${values.name}`, {
              catalog: true,
              onDone: () => {
                if (initial) { patchItem(initial.id, { ...values, image_path: savedImage }); return; }
                addedItems.current.set(newId, { ...values, id: newId, store_id: storeIdNow, image_path: savedImage, sort_order: items.length, sold_out_until: null });
                updateData((current) => current && withOverrides(current));
              },
            });
            return result;
          }}
          onDeleteItem={onDeleteStable} />
          : <StoreTab p={p} store={store} now={now} busy={busy} canWrite={canWrite} paused={pausedNow} ownerName={ownerName} email={email} profileComplete={!detailsMissing} phone={ownerPhone} profileLoaded={profileLoaded} onSignOut={onSignOut} onRedeemStoreInvite={redeemStoreInvite}
            onSaveStoreDetails={(area, openHour, closeHour) => run('store-details', () => supabase!.rpc('store_update_details', { p_store_id: store.id, p_area: area, p_open_hour: openHour, p_close_hour: closeHour }), 'انحفظ موقع المحل وساعات العمل', { catalog: true })}
            onSaveDetails={async (nameValue, phoneValue) => {
              const name = nameValue.trim();
              if (name !== ownerName.trim()) {
                const saved = await run('owner-name', () => supabase!.from('profiles').update({ display_name: name }).eq('id', userId));
                if (!saved) return false;
                setOwnerName(name);
                setProfileLoaded(true);
                writePersisted(profileCacheKey, name);
              }
              if (phoneValue !== ownerPhone) {
                const saved = await run('phone', () => supabase!.rpc('store_set_owner_phone', { p_store_id: store.id, p_phone: phoneValue }), undefined, { catalog: true, onDone: () => updateData((current) => current && { ...current, phones: { ...current.phones, [store.id]: phoneValue } }) });
                if (!saved) return false;
              }
              toast('انحفظت بيانات صاحب المحل');
              return true;
            }}
            onPause={(kind) => { const until = pauseUntil(kind); void run('pause', () => supabase!.rpc('store_set_paused', { p_store_id: store.id, p_until: until }), 'وقّفنا استقبال الطلبات. الزباين بيشوفوا المحل معلّق', { catalog: true, onDone: () => updateData((current) => current && { ...current, stores: current.stores.map((s) => s.id === store.id ? { ...s, paused_until: until } : s) }) }); }}
            onResume={() => void run('pause', () => supabase!.rpc('store_set_paused', { p_store_id: store.id, p_until: null }), 'رجع المحل يستقبل طلبات', { catalog: true, onDone: () => updateData((current) => current && { ...current, stores: current.stores.map((s) => s.id === store.id ? { ...s, paused_until: null } : s) }) })} />}
    </ScrollEndProvider></ScrollView>;
  }

  const tabs: { key: 'orders' | 'menu' | 'history' | 'store'; label: string; icon: AndroidSymbol; badge?: number }[] = [
    { key: 'orders', label: 'الطلبات', icon: 'receipt_long', badge: newCount }, { key: 'menu', label: 'القائمة', icon: 'restaurant_menu' }, { key: 'history', label: 'السجل', icon: 'history' }, { key: 'store', label: 'المحل', icon: 'storefront' },
  ];
  return <SafeAreaView style={{ flex: 1, backgroundColor: p.bg }}>
    {header}
    <View style={{ flex: 1 }}>{body}</View>
    <View style={{ ...rtl, flexDirection: 'row', borderTopWidth: 1, borderTopColor: p.border, backgroundColor: p.surface, paddingTop: 6, paddingBottom: 6 }}>
      {tabs.map((t) => { const on = activeTab === t.key; const locked = detailsMissing && t.key !== 'store'; return <Pressable key={t.key} disabled={locked} onPress={() => { setTab(t.key); if (t.key === 'history') setHistoryOpened(true); }} accessibilityRole="tab" accessibilityState={{ selected: on, disabled: locked }} accessibilityLabel={t.badge ? `${t.label}، ${t.badge} جديد` : t.label} style={{ flex: 1, alignItems: 'center', gap: 2, minHeight: 54, justifyContent: 'center', opacity: locked ? 0.45 : 1 }}>
        <View><Sym name={t.icon} size={24} color={on ? p.accent : p.muted} />{t.badge ? <View style={{ position: 'absolute', top: -6, right: -10, minWidth: 18, height: 18, borderRadius: 9, backgroundColor: p.danger, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 }}><Text style={{ color: '#FFFFFF', fontSize: 11, fontWeight: '900' }}>{t.badge}</Text></View> : null}</View>
        <Text style={{ color: on ? p.accent : p.muted, fontSize: 11.5, fontWeight: '800' }}>{t.label}</Text>
      </Pressable>; })}
    </View>
    {liveSheet?.kind === 'accept' ? <AcceptSheet p={p} order={liveSheet.order} offline={!canWrite} busy={busy.has(`resp-${liveSheet.order.order_id}`)} onClose={() => setSheet(null)}
      onAccept={(minutes, price) => { const id = liveSheet.order.order_id; void run(`resp-${id}`, () => supabase!.rpc('store_respond_order', { p_order_id: id, p_accept: true, p_prep_minutes: minutes, p_price_minor: price }), `قبلنا الطلب · جاهز بعد ${minutes} دقيقة`, { onDone: () => patchOrder(id, { store_status: 'preparing', price_minor: price, prep_minutes: minutes }) }).then((ok) => { if (ok) setSheet(null); }); }} /> : null}
    {liveSheet?.kind === 'add' ? <AddItemSheet p={p} order={liveSheet.order} offline={!canWrite} busy={busy.has(`add-${liveSheet.order.order_id}`)} onClose={() => setSheet(null)}
      onAdd={(text, price) => { const order = liveSheet.order; void run(`add-${order.order_id}`, () => supabase!.rpc('store_add_order_item', { p_order_id: order.order_id, p_text: text, p_price_minor: price }), 'انضاف للطلب وبلّغنا الزبون والسائق والإدارة', { onDone: () => patchOrder(order.order_id, { price_minor: (order.price_minor ?? 0) + price, request_text: `${order.request_text}\n${text}` }) }).then((ok) => { if (ok) setSheet(null); }); }} /> : null}
    {liveSheet?.kind === 'reject' ? <RejectSheet p={p} order={liveSheet.order} offline={!canWrite} busy={busy.has(`resp-${liveSheet.order.order_id}`)} onClose={() => setSheet(null)}
      onReject={(reason) => { const id = liveSheet.order.order_id; void run(`resp-${id}`, () => supabase!.rpc('store_respond_order', { p_order_id: id, p_accept: false, p_reason: reason }), 'رفضنا الطلب وانلغى. بلّغنا الزبون والإدارة', { onDone: () => patchOrder(id, { store_status: 'rejected', status: 'cancelled' }) }).then((ok) => { if (ok) setSheet(null); }); }} /> : null}
  </SafeAreaView>;
}
const pausedNowColor = (p: Palette, paused: boolean) => (paused ? p.goldFg : p.okFg);

// ---------------------------------------------------------------- history
const dayKey = (iso: string) => { const d = new Date(iso); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };
function dayTitle(iso: string, now: Date) {
  if (dayKey(iso) === dayKey(now.toISOString())) return 'اليوم';
  if (dayKey(iso) === dayKey(new Date(now.getTime() - 86400000).toISOString())) return 'أمس';
  const d = new Date(iso); return `${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()}`;
}
type HistoryRow = Pick<OOrder, 'order_id' | 'store_status' | 'status' | 'created_at' | 'request_text' | 'price_minor'>;
const isSale = (o: HistoryRow) => (o.store_status === 'picked' || ['purchased', 'delivering', 'delivered', 'settled'].includes(o.status)) && o.store_status !== 'rejected' && o.price_minor !== null;
type SalesSummary = { day: string; todayTotal: number; todayCount: number; weekTotal: number; weekCount: number };
const freshSales = (value: SalesSummary | null | undefined) => value && value.day === dayKey(new Date().toISOString()) ? value : null;
// Set once the database answers that store_sales_summary does not exist yet: totals then come from the loaded list.
let salesFunctionMissing = false;
// Stays mounted once opened (hidden while another tab shows), so going back to it does not reload it.
function HistoryTab({ p, userId, reloadSignal, active }: { p: Palette; userId: string; reloadSignal: number; active: boolean }) {
  const historyCacheKey = cacheKey(userId, 'store-owner-history');
  const [rows, setRows] = useState<OOrder[]>(() => freshCacheEntry(readMemory<OOrder[]>(historyCacheKey))?.value ?? []);
  const [updatedAt, setUpdatedAt] = useState<number | null>(() => freshCacheEntry(readMemory<OOrder[]>(historyCacheKey))?.at ?? null);
  const [loading, setLoading] = useState(true);
  const [more, setMore] = useState(false);
  const [failed, setFailed] = useState(false);
  const serverRowsLoaded = useRef(false);
  const [serverHistoryCurrent, setServerHistoryCurrent] = useState(false);
  const salesCacheKey = cacheKey(userId, 'store-owner-sales');
  // totals counted by the server over every sale (the list below holds only the orders loaded so far)
  const [sales, setSales] = useState<SalesSummary | null>(() => freshSales(readMemory<SalesSummary>(salesCacheKey)?.value));
  const loadSales = useCallback(async () => {
    if (!supabase || salesFunctionMissing) return;
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const t = timeoutSignal(READ_TIMEOUT_MS + 5000);
    try {
      const { data, error } = await supabase.rpc('store_sales_summary', { p_today_start: todayStart.toISOString(), p_week_start: new Date(now.getTime() - 7 * 86400000).toISOString() }).abortSignal(t.signal);
      if (error) { if (isSchemaError(error)) { salesFunctionMissing = true; setSales(null); } return; }
      const row = data?.[0];
      if (!row) return;
      const next: SalesSummary = { day: dayKey(now.toISOString()), todayTotal: Number(row.today_total), todayCount: Number(row.today_count), weekTotal: Number(row.week_total), weekCount: Number(row.week_count) };
      setSales(next);
      writePersisted(salesCacheKey, next);
    } catch { /* the totals from the loaded list stay */ } finally { t.done(); }
  }, [salesCacheKey]);
  const load = useCallback(async (before: string | null) => {
    if (!supabase) return;
    setLoading(true); setFailed(false);
    if (!before) void loadSales();
    const t = timeoutSignal(READ_TIMEOUT_MS + 5000);
    const { data, error } = await supabase.rpc('store_order_history', { p_before: before, p_limit: 60 }).abortSignal(t.signal).then((result) => result, () => ({ data: null, error: { message: 'failed' } }));
    t.done();
    setLoading(false);
    if (error || !data) { setFailed(true); return; }
    if (before) setRows((prev) => [...prev, ...data]);
    else {
      serverRowsLoaded.current = true;
      setServerHistoryCurrent(true);
      setRows(data);
      setUpdatedAt(Date.now());
      writePersisted(historyCacheKey, data);
    }
    setMore(data.length >= 60);
  }, [historyCacheKey, loadSales]);
  useEffect(() => {
    let alive = true;
    serverRowsLoaded.current = false;
    void readPersisted<OOrder[]>(historyCacheKey, OWNER_DATA_TTL_MS).then((entry) => {
      const cached = freshCacheEntry(entry);
      if (!alive || !cached || serverRowsLoaded.current) return;
      setRows(cached.value); setUpdatedAt(cached.at); setMore(cached.value.length >= 60);
    });
    void readPersisted<SalesSummary>(salesCacheKey, OWNER_DATA_TTL_MS).then((entry) => {
      const cached = freshSales(entry?.value);
      if (alive && cached) setSales((current) => current ?? cached);
    });
    void load(null);
    return () => { alive = false; };
  }, [historyCacheKey, load, salesCacheKey]);
  // pull-to-refresh on this tab reads the history again
  const seenSignal = useRef(reloadSignal);
  useEffect(() => {
    if (reloadSignal === seenSignal.current) return;
    seenSignal.current = reloadSignal;
    void load(null);
  }, [load, reloadSignal]);
  const view = useMemo(() => {
    const now = new Date();
    const todayRows = rows.filter((o) => dayKey(o.created_at) === dayKey(now.toISOString()));
    const weekRows = rows.filter((o) => Date.parse(o.created_at) > now.getTime() - 7 * 86400000);
    const days: { key: string; title: string; list: HistoryRow[] }[] = [];
    for (const o of rows) { const k = dayKey(o.created_at); const last = days[days.length - 1]; if (last && last.key === k) last.list.push(o); else days.push({ key: k, title: dayTitle(o.created_at, now), list: [o] }); }
    return { todayRows, weekRows, days };
  }, [rows]);
  const sum = (list: HistoryRow[]) => list.filter(isSale).reduce((t, o) => t + (o.price_minor ?? 0), 0);
  const count = (list: HistoryRow[]) => list.filter(isSale).length;
  const tile = (title: string, list: HistoryRow[], server: { total: number; count: number } | null) => <View style={{ flex: 1, backgroundColor: p.surface, borderRadius: 18, borderWidth: 1, borderColor: p.border, padding: 13, gap: 3 }}>
    <Text style={{ color: p.muted, fontSize: 12, fontWeight: '800', textAlign: 'right' }}>{title}</Text>
    <Text style={{ color: p.text, fontSize: 18, fontWeight: '900', textAlign: 'right' }}>{money.format(server ? server.total : sum(list))} ل.س</Text>
    <Text style={{ color: p.muted, fontSize: 12, textAlign: 'right' }}>{server ? server.count : count(list)} طلب مكتمل للمحل</Text>
  </View>;
  // yesterday's saved totals are not shown as today's
  const serverSales = sales && sales.day === dayKey(new Date().toISOString()) ? sales : null;
  // scrolling to the end loads the next page (the «أقدم» button stays for short lists)
  const loadOlder = useCallback(() => { const last = rows[rows.length - 1]; if (last) void load(last.created_at); }, [rows, load]);
  useOnScrollEnd(loadOlder, active && more && !loading && rows.length > 0);
  return <View style={{ gap: 14, paddingBottom: 10 }}>
    {updatedAt ? <Text style={{ color: p.muted, fontSize: 11.5, textAlign: 'right' }}>{serverHistoryCurrent ? 'آخر تحديث للسجل' : 'سجل محفوظ'} · {new Date(updatedAt).toLocaleTimeString('ar', { hour: 'numeric', minute: '2-digit' })}{loading ? ' · عم نحدّث…' : ''}</Text> : null}
    <View style={{ flexDirection: 'row', gap: 10 }}>{tile('اليوم', view.todayRows, serverSales && { total: serverSales.todayTotal, count: serverSales.todayCount })}{tile('آخر 7 أيام', view.weekRows, serverSales && { total: serverSales.weekTotal, count: serverSales.weekCount })}</View>
    {failed && !loading ? <Pressable onPress={() => void load(null)} accessibilityRole="button" style={{ padding: 14, borderRadius: 16, backgroundColor: p.surface, borderWidth: 1, borderColor: p.border }}><Text style={{ color: p.text, textAlign: 'center', fontWeight: '800' }}>ما قدرنا نحمّل السجل. اضغط لإعادة المحاولة</Text></Pressable> : null}
    {!loading && !failed && !rows.length ? <Text style={{ color: p.muted, fontSize: 14, textAlign: 'center', marginTop: 10 }}>ما في طلبات منتهية لسا. بتظهر هون بعد ما تخلص.</Text> : null}
    {view.days.map((day) => <View key={day.key} style={{ gap: 8 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Text style={{ color: p.text, fontSize: 15, fontWeight: '900' }}>{day.title}</Text>
        <Text style={{ color: p.muted, fontSize: 12.5 }}>{day.list.length} طلب · مبيعات {money.format(sum(day.list))} ل.س</Text>
      </View>
      {day.list.map((o) => {
        const rejected = o.store_status === 'rejected'; const cancelled = o.status === 'cancelled';
        const label = rejected ? 'انرفض' : cancelled ? 'انلغى' : 'تم';
        const tone = rejected || cancelled ? p.danger : p.okFg;
        const lines = o.request_text.replace(/^الشراء من: .*\n/, '').replace(/ \(السعر يحدده المحل بعد التجهيز\)/g, '').trim();
        return <View key={o.order_id} style={{ ...rtl, backgroundColor: p.surface, borderRadius: 18, borderWidth: 1, borderColor: p.border, padding: 13, gap: 8 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text style={{ color: p.text, fontSize: 14, fontWeight: '900' }}>#{o.order_id.slice(0, 6)} · {new Date(o.created_at).toLocaleTimeString('ar', { hour: 'numeric', minute: '2-digit' })}</Text>
            <Text style={{ color: tone, fontSize: 12.5, fontWeight: '900' }}>{label}</Text>
          </View>
          <Text numberOfLines={4} style={{ color: p.muted, fontSize: 13.5, lineHeight: 22, textAlign: 'right' }}>{lines || o.request_text}</Text>
          {o.price_minor !== null && !rejected ? <Text style={{ color: p.text, fontSize: 14.5, fontWeight: '900', textAlign: 'right' }}>{money.format(o.price_minor)} ل.س</Text> : null}
        </View>;
      })}
    </View>)}
    {loading ? <ActivityIndicator color={p.accent} /> : null}
    {more && !loading && rows.length ? <Pressable onPress={loadOlder} accessibilityRole="button" style={{ minHeight: 48, borderRadius: 15, borderWidth: 1, borderColor: p.border, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: p.text, fontWeight: '900' }}>أقدم</Text></Pressable> : null}
  </View>;
}

// ---------------------------------------------------------------- orders
function OrdersTab({ p, orders, now, busy, paused, canWrite, onSheet, onReady }: { p: Palette; orders: OOrder[]; now: Date; busy: Busy; paused: boolean; canWrite: boolean; onSheet: (s: Sheet) => void; onReady: (o: OOrder) => void }) {
  const groupOf = (o: OOrder) => ownerOrderGroup({ orderId: o.order_id, storeStatus: o.store_status, status: o.status });
  // Finished, cancelled and picked-up orders live in the history tab; this tab is only what still needs the shop.
  const openOrders = orders.filter((o) => groupOf(o) !== 'done');
  const sections: { key: 'new' | 'preparing' | 'ready' | 'done'; title: string }[] = [{ key: 'new', title: 'طلبات جديدة' }, { key: 'preparing', title: 'عم نجهّزها' }, { key: 'ready', title: 'جاهزة' }];
  if (!openOrders.length) return <View style={{ alignItems: 'center', gap: 8, paddingVertical: 50 }}>
    <Text style={{ fontSize: 44 }}>🍽️</Text><Text style={{ color: p.text, fontSize: 16, fontWeight: '900' }}>ما في طلبات هلأ</Text>
    <Text style={{ color: p.muted, fontSize: 13, lineHeight: 21, textAlign: 'center' }}>{orders.some((o) => groupOf(o) === 'done') ? 'الطلبات المنتهية والملغية بتلاقيها بتبويب «السجل».' : paused ? 'استقبال الطلبات موقّف. فعّله من تبويب «المحل».' : 'أول ما يطلب حدا، رح يوصلك إشعار وبيظهر الطلب هون.'}</Text></View>;
  return <>{sections.map((section) => {
    const list = openOrders.filter((o) => groupOf(o) === section.key).slice(0, 50);
    if (!list.length) return null;
    return <View key={section.key} style={{ gap: 10 }}>
      <Text style={{ color: p.muted, fontSize: 13, fontWeight: '900', textAlign: 'right', marginTop: 6 }}>{section.title} · {list.length}</Text>
      {list.map((order) => <OrderCard key={order.order_id} p={p} order={order} group={section.key} now={now} busy={busy} canWrite={canWrite} onSheet={onSheet} onReady={onReady} />)}
    </View>;
  })}</>;
}

function OrderCard({ p, order, group, now, busy, canWrite, onSheet, onReady }: { p: Palette; order: OOrder; group: 'new' | 'preparing' | 'ready' | 'done'; now: Date; busy: Busy; canWrite: boolean; onSheet: (s: Sheet) => void; onReady: (o: OOrder) => void }) {
  const num = `#${order.order_id.slice(0, 6)}`;
  const cancelled = order.status === 'cancelled'; const rejected = order.store_status === 'rejected';
  const lines = order.request_text.replace(/^الشراء من: .*\n/, '').replace(/ \(السعر يحدده المحل بعد التجهيز\)/g, '').trim();
  const accent = group === 'new' ? p.accent : p.border;
  // finished orders start folded to one row; a tap opens the details, another folds them again
  const [expanded, setExpanded] = useState(false);
  const folded = group === 'done' && !expanded;
  const firstLine = (lines || order.request_text).split('\n')[0];
  const Header = group === 'done' ? Pressable : View;
  return <View style={{ ...rtl, backgroundColor: p.surface, borderRadius: 22, borderWidth: group === 'new' ? 2 : 1, borderColor: accent, padding: 14, gap: folded ? 8 : 12, opacity: group === 'done' ? 0.8 : 1 }}>
    <Header {...(group === 'done' ? { onPress: () => setExpanded((v) => !v), accessibilityRole: 'button' as const, accessibilityState: { expanded }, accessibilityLabel: `طلب ${num}، ${expanded ? 'اضغط للطي' : 'اضغط لعرض التفاصيل'}` } : {})} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <View style={{ paddingHorizontal: 11, height: 30, borderRadius: 11, backgroundColor: p.raised, justifyContent: 'center' }}><Text style={{ color: p.text, fontSize: 15, fontWeight: '900' }}>{num}</Text></View>
        <Text style={{ color: p.muted, fontSize: 12 }}>{agoLabel(order.created_at, now)}</Text>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <StatusBadge p={p} group={group} order={order} cancelled={cancelled} rejected={rejected} />
        {group === 'done' ? <Text style={{ color: p.muted, fontSize: 16, fontWeight: '900' }}>{expanded ? '⌃' : '⌄'}</Text> : null}
      </View>
    </Header>
    {folded ? <Pressable onPress={() => setExpanded(true)} accessibilityRole="button" accessibilityLabel={`عرض تفاصيل الطلب ${num}`} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
      <Text numberOfLines={1} style={{ flex: 1, minWidth: 0, color: p.muted, fontSize: 13, textAlign: 'right' }}>{firstLine}</Text>
      {order.price_minor !== null ? <Text style={{ color: p.text, fontSize: 13.5, fontWeight: '900' }}>{money.format(order.price_minor)} ل.س</Text> : null}
    </Pressable> : <>
    <View style={{ backgroundColor: p.raised, borderRadius: 16, padding: 12 }}><Text selectable style={{ color: p.text, fontSize: 15, lineHeight: 25, textAlign: 'right' }}>{lines || order.request_text}</Text></View>
    {order.price_minor !== null ? <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}><Text style={{ color: p.muted, fontSize: 13 }}>سعر الطلب (بدون التوصيل)</Text><Text style={{ color: p.text, fontSize: 16, fontWeight: '900' }}>{money.format(order.price_minor)} ل.س</Text></View> : null}
    {order.driver_name && !cancelled ? <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 11, borderRadius: 16, backgroundColor: p.okBg }}>
      <Text style={{ fontSize: 22 }}>🛵</Text>
      <View style={{ flex: 1, minWidth: 0 }}><Text style={{ color: p.okFg, fontSize: 11.5, fontWeight: '800', textAlign: 'right' }}>السائق</Text><Text numberOfLines={1} style={{ color: p.text, fontSize: 15, fontWeight: '900', textAlign: 'right' }}>{order.driver_name}</Text>{order.driver_phone ? <Text style={{ color: p.muted, fontSize: 12.5, textAlign: 'right', writingDirection: 'ltr' }}>{order.driver_phone}</Text> : null}</View>
      {order.driver_phone ? <Pressable onPress={() => void Linking.openURL(`tel:${order.driver_phone}`)} accessibilityRole="button" accessibilityLabel={`اتصال بالسائق ${order.driver_name}`} style={{ width: 46, height: 46, borderRadius: 16, backgroundColor: p.accent, alignItems: 'center', justifyContent: 'center' }}><Sym name="call" size={22} color={p.onAccent} /></Pressable> : null}
    </View> : group !== 'done' && group !== 'new' ? <Text style={{ color: p.muted, fontSize: 12.5, textAlign: 'right' }}>لسا ما انحدد سائق. رح تشوف اسمه ورقمه هون أول ما يقبل.</Text> : null}
    {group === 'new' ? <View style={{ flexDirection: 'row', gap: 10 }}>
      <Btn p={p} flex label="قبول" disabled={!canWrite} onPress={() => onSheet({ kind: 'accept', order })} />
      <Btn p={p} flex tone="danger" label="رفض" disabled={!canWrite} onPress={() => onSheet({ kind: 'reject', order })} />
    </View> : null}
    {group === 'preparing' || group === 'ready' ? <Btn p={p} tone="quiet" label="➕ إضافة شي للطلب" disabled={!canWrite} onPress={() => onSheet({ kind: 'add', order })} /> : null}
    {group === 'preparing' ? <Btn p={p} label="الطلب جاهز" disabled={!canWrite} busy={busy.has(`ready-${order.order_id}`)} onPress={() => onReady(order)} /> : null}
    </>}
  </View>;
}
function StatusBadge({ p, group, order, cancelled, rejected }: { p: Palette; group: string; order: OOrder; cancelled: boolean; rejected: boolean }) {
  const [text, bg, fg] = cancelled ? ['ملغي', p.dangerBg, p.danger] : rejected ? ['مرفوض', p.dangerBg, p.danger] : group === 'new' ? ['جديد', p.accent, p.onAccent] : group === 'preparing' ? [`عم يتجهّز${order.prep_minutes ? ` · ${order.prep_minutes} د` : ''}`, p.goldBg, p.goldFg] : group === 'ready' ? ['جاهز', p.okBg, p.okFg] : ['خلص', p.raised, p.muted];
  return <View style={{ paddingHorizontal: 11, height: 28, borderRadius: 14, backgroundColor: bg, justifyContent: 'center' }}><Text style={{ color: fg, fontSize: 12.5, fontWeight: '900' }}>{text}</Text></View>;
}

function AcceptSheet({ p, order, busy, offline, onClose, onAccept }: { p: Palette; order: OOrder; busy: boolean; offline: boolean; onClose: () => void; onAccept: (minutes: number, price: number) => void }) {
  const [minutes, setMinutes] = useState(20); const [text, setText] = useState('');
  const price = parseAmount(text);
  const footer = <>
    <View style={{ ...rtl, flexDirection: 'row', justifyContent: 'space-between' }}>
      <Text style={{ color: p.muted, fontSize: 13.5 }}>السعر <Text style={{ color: p.text, fontWeight: '800' }}>{price !== null ? `${money.format(price)} ل.س` : '—'}</Text></Text>
      <Text style={{ color: p.muted, fontSize: 13.5 }}>جاهز بعد <Text style={{ color: p.text, fontWeight: '800' }}>{minutes} دقيقة</Text></Text>
    </View>
    {offline ? <OfflineNote p={p} /> : null}
    <Btn p={p} label="قبول الطلب" disabled={offline || price === null || price < 1} busy={busy} onPress={() => { if (price !== null) onAccept(minutes, price); }} />
  </>;
  return <Sheet_ p={p} title={`قبول الطلب #${order.order_id.slice(0, 6)}`} onClose={onClose} footer={footer} centerTitle>
    <View style={{ backgroundColor: p.bg, borderColor: p.border, borderWidth: 1.5, borderRadius: 24, paddingTop: 16, paddingBottom: 14, paddingHorizontal: 14, alignItems: 'center', gap: 2 }}>
      <Text style={{ color: p.muted, fontSize: 13 }}>سعر الطلب</Text>
      <TextInput value={text} onChangeText={(v) => setText(v.replace(/[^0-9٠-٩]/g, '').slice(0, 9))} keyboardType="number-pad" placeholder="45000" placeholderTextColor={p.border} accessibilityLabel="سعر الطلب" style={{ alignSelf: 'stretch', color: p.accent, minHeight: 64, paddingVertical: 0, textAlign: 'center', writingDirection: 'ltr', fontSize: 42, fontWeight: '900' }} />
      <Text style={{ color: p.muted, fontSize: 13 }}>ليرة سورية · ما بيتعدّل بعد القبول</Text>
    </View>
    <View style={{ gap: 10 }}>
      <Text style={{ color: p.text, fontSize: 15, fontWeight: '900', textAlign: 'right' }}>بعد قد إيش بيكون جاهز؟</Text>
      <View style={{ ...rtl, flexDirection: 'row', backgroundColor: p.bg, borderColor: p.border, borderWidth: 1, borderRadius: 18, padding: 4, gap: 4 }}>
        {PREP_OPTIONS.map((m) => <Pressable key={m} onPress={() => setMinutes(m)} accessibilityRole="button" accessibilityLabel={`${m} دقيقة`} accessibilityState={{ selected: minutes === m }} style={{ flex: 1, minHeight: 46, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: minutes === m ? p.accent : 'transparent' }}>
          <Text style={{ color: minutes === m ? p.onAccent : p.text, fontSize: 14, fontWeight: '800' }}>{m} د</Text></Pressable>)}
      </View>
    </View>
  </Sheet_>;
}
function AddItemSheet({ p, order, busy, offline, onClose, onAdd }: { p: Palette; order: OOrder; busy: boolean; offline: boolean; onClose: () => void; onAdd: (text: string, price: number) => void }) {
  const [text, setText] = useState(''); const [priceText, setPriceText] = useState('');
  const price = parseAmount(priceText); const clean = text.trim();
  return <Sheet_ p={p} title={`إضافة للطلب #${order.order_id.slice(0, 6)}`} onClose={onClose}>
    <Text style={{ color: p.muted, fontSize: 12.5, lineHeight: 20, textAlign: 'right' }}>مثلاً كولا أو بطاطا زيادة. بتنضاف لنص الطلب، وسعر الطلب بيزيد، والزبون والسائق والإدارة بيشوفوها فوراً. ما بتقدر تضيف بعد ما السائق يدفع.</Text>
    <TextInput value={text} onChangeText={(v) => setText(v.slice(0, 60))} placeholder="اسم الصنف" placeholderTextColor={p.muted} accessibilityLabel="اسم الصنف" style={{ color: p.text, backgroundColor: p.bg, borderColor: p.border, borderWidth: 1, borderRadius: 15, paddingHorizontal: 14, minHeight: 52, textAlign: 'right', writingDirection: 'rtl', fontSize: 15 }} />
    <TextInput value={priceText} onChangeText={(v) => setPriceText(v.replace(/[^0-9٠-٩]/g, '').slice(0, 8))} keyboardType="number-pad" placeholder="سعرو" placeholderTextColor={p.muted} accessibilityLabel="سعر الصنف" style={{ color: p.accent, backgroundColor: p.bg, borderColor: p.border, borderWidth: 1, borderRadius: 15, paddingHorizontal: 14, minHeight: 56, textAlign: 'left', writingDirection: 'ltr', fontSize: 22, fontWeight: '900' }} />
    {price !== null && price > 10000000 ? <Text style={{ color: p.danger, fontSize: 12.5, textAlign: 'right' }}>سعر الصنف كبير كتير. الحد الأقصى 10,000,000 ل.س.</Text> : null}
    {order.price_minor !== null && price !== null ? <Text style={{ color: p.muted, fontSize: 13, textAlign: 'right' }}>سعر الطلب بيصير {money.format(order.price_minor + price)} ل.س</Text> : null}
    {offline ? <OfflineNote p={p} /> : null}
    <Btn p={p} label="إضافة للطلب" disabled={offline || clean.length < 2 || price === null || price < 1 || price > 10000000} busy={busy} onPress={() => { if (price !== null) onAdd(clean, price); }} />
  </Sheet_>;
}
function RejectSheet({ p, order, busy, offline, onClose, onReject }: { p: Palette; order: OOrder; busy: boolean; offline: boolean; onClose: () => void; onReject: (reason: string) => void }) {
  const [reason, setReason] = useState(REJECT_REASONS[0]); const [custom, setCustom] = useState('');
  const text = (custom.trim() || reason).slice(0, 200);
  return <Sheet_ p={p} title={`رفض الطلب #${order.order_id.slice(0, 6)}`} onClose={onClose}>
    <Text style={{ color: p.danger, fontSize: 13, lineHeight: 21, textAlign: 'right', fontWeight: '800' }}>الرفض بيلغي الطلب كامل، والزبون والإدارة بيشوفوا السبب. شو السبب؟</Text>
    <View style={{ ...rtl, flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{REJECT_REASONS.map((r) => <Chip key={r} p={p} label={r} on={!custom.trim() && reason === r} onPress={() => { setReason(r); setCustom(''); }} />)}</View>
    <TextInput value={custom} onChangeText={(v) => setCustom(v.slice(0, 200))} placeholder="سبب ثاني (اختياري)" placeholderTextColor={p.muted} accessibilityLabel="سبب الرفض" style={{ color: p.text, backgroundColor: p.bg, borderColor: p.border, borderWidth: 1, borderRadius: 15, paddingHorizontal: 14, minHeight: 50, textAlign: 'right', writingDirection: 'rtl', fontSize: 15 }} />
    {offline ? <OfflineNote p={p} /> : null}
    <Btn p={p} tone="danger" label="رفض الطلب" disabled={offline} busy={busy} onPress={() => onReject(text)} />
  </Sheet_>;
}
// ---------------------------------------------------------------- menu
type ItemDraft = Pick<OItem, 'category' | 'name' | 'unit' | 'description' | 'emoji' | 'fixed_price_minor'>;
function OwnerItemPhoto({ uri }: { uri: string }) {
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  return <>
    {!loaded && !failed ? <View pointerEvents="none" style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: '#304238', padding: 6, justifyContent: 'space-between' }}><View style={{ width: '60%', height: 6, borderRadius: 3, backgroundColor: '#40564A' }} /><View style={{ width: '80%', height: 6, borderRadius: 3, backgroundColor: '#40564A', alignSelf: 'flex-end' }} /></View> : null}
    {!failed ? <Image source={{ uri }} contentFit="cover" cachePolicy="memory-disk" transition={120} onLoad={() => setLoaded(true)} onError={() => setFailed(true)} style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, opacity: loaded ? 1 : 0 }} /> : null}
  </>;
}
type MenuEntry = StoreItem & { raw: OItem };
/** One menu line. Memoised: an answer from the server or a tap on another line does not redraw it. */
const MenuRow = memo(function MenuRow({ p, item, out, first, canWrite, toggling, deleting, onToggle, onEdit, onDelete }: { p: Palette; item: MenuEntry; out: boolean; first: boolean; canWrite: boolean; toggling: boolean; deleting: boolean; onToggle: (item: OItem, available: boolean) => void; onEdit: (item: OItem) => void; onDelete: (item: OItem) => void }) {
  return <View style={{ ...rtl, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 10, paddingVertical: 11, borderTopWidth: first ? 0 : 1, borderTopColor: p.border, opacity: deleting ? 0.5 : 1 }}>
    <View style={{ width: 46, height: 46, borderRadius: 14, backgroundColor: p.raised, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', opacity: out ? 0.45 : 1 }}><Text style={{ fontSize: 25 }}>{item.emoji}</Text>{item.imageUri ? <OwnerItemPhoto key={item.imageUri} uri={item.imageUri} /> : null}</View>
    <View style={{ flex: 1, minWidth: 0 }}><Text numberOfLines={1} style={{ color: out ? p.muted : p.text, fontSize: 14, fontWeight: '800', textAlign: 'right' }}>{item.name}</Text><Text numberOfLines={1} style={{ color: out ? p.danger : p.muted, fontSize: 11, fontWeight: out ? '800' : '400', textAlign: 'right' }}>{toggling ? (out ? 'عم نخفيه…' : 'عم نرجّعه…') : out ? 'مخفي' : item.fixedPriceMinor ? `${item.unit} · ${money.format(item.fixedPriceMinor)} ل.س` : item.unit}</Text></View>
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}>
      <View style={{ width: 52, height: 40, alignItems: 'center', justifyContent: 'center' }}><Switch value={!out} disabled={!canWrite || toggling || deleting} onValueChange={(next) => onToggle(item.raw, next)} accessibilityLabel={`${item.name}: ${out ? 'مخفي' : 'متوفر'}`} trackColor={{ true: p.accent, false: p.border }} /></View>
      <Pressable disabled={!canWrite || deleting} onPress={() => onEdit(item.raw)} accessibilityRole="button" accessibilityLabel={`تعديل ${item.name}`} style={{ width: 40, height: 40, borderRadius: 11, backgroundColor: p.raised, alignItems: 'center', justifyContent: 'center', opacity: !canWrite ? 0.45 : 1 }}><Sym name="edit" size={17} color={p.accent} /></Pressable>
      <Pressable disabled={!canWrite || deleting} onPress={() => onDelete(item.raw)} accessibilityRole="button" accessibilityLabel={`حذف ${item.name}`} accessibilityState={{ busy: deleting }} style={{ width: 40, height: 40, borderRadius: 11, backgroundColor: p.dangerBg, alignItems: 'center', justifyContent: 'center', opacity: !canWrite ? 0.45 : 1 }}>{deleting ? <ActivityIndicator size="small" color={p.danger} /> : <Sym name="delete" size={17} color={p.danger} />}</Pressable>
    </View>
  </View>;
});
const MENU_STEP = 60;
function MenuTab({ p, items, now, busy, canWrite, fixedPriceRequired, onToggle, onSaveItem, onDeleteItem }: { p: Palette; items: OItem[]; now: Date; busy: Busy; canWrite: boolean; fixedPriceRequired: boolean; onToggle: (item: OItem, available: boolean) => void; onSaveItem: (initial: OItem | null, newId: string, values: ItemDraft, imageDraft: ShrunkPhoto | null, removeImage: boolean) => Promise<boolean>; onDeleteItem: (item: OItem) => void }) {
  const [editing, setEditing] = useState<OItem | null | undefined>(undefined);
  const groups = useMemo(() => {
    const asStoreItems: MenuEntry[] = items.map((i) => ({ id: i.id, category: i.category, name: i.name, unit: i.unit, description: i.description, emoji: i.emoji, imageUri: i.image_path ? storeItemImageUrl(i.image_path) : null, sortOrder: i.sort_order, soldOutUntil: i.sold_out_until, fixedPriceMinor: i.fixed_price_minor, raw: i }));
    return groupItems(asStoreItems) as { category: string; items: MenuEntry[] }[];
  }, [items]);
  const categories = useMemo(() => [...new Set(items.map((item) => item.category))], [items]);
  const onEdit = useCallback((item: OItem) => setEditing(item), []);
  // A long menu draws MENU_STEP rows first and the next ones as the owner scrolls down, so opening the
  // tab with hundreds of items does not freeze the phone. Search for a row stays a scroll away.
  const [shownCount, setShownCount] = useState(MENU_STEP);
  const shownGroups = useMemo(() => {
    let left = shownCount;
    const out: { category: string; items: MenuEntry[] }[] = [];
    for (const group of groups) { if (left <= 0) break; out.push({ category: group.category, items: group.items.slice(0, left) }); left -= group.items.length; }
    return out;
  }, [groups, shownCount]);
  const hiddenCount = Math.max(0, items.length - shownCount);
  const showMore = useCallback(() => setShownCount((count) => count + MENU_STEP), []);
  useOnScrollEnd(showMore, hiddenCount > 0);
  const saving = editing !== undefined && busy.has(editing ? `save-item-${editing.id}` : 'add-item');
  return <>
    <View>
      <Pressable disabled={!canWrite} onPress={() => setEditing(null)} accessibilityRole="button" accessibilityLabel="إضافة صنف جديد" accessibilityState={{ disabled: !canWrite }} style={{ minHeight: 48, alignSelf: 'flex-start', paddingHorizontal: 16, borderRadius: 15, backgroundColor: p.accent, justifyContent: 'center', opacity: !canWrite ? 0.5 : 1 }}><Text style={{ color: p.onAccent, fontSize: 14, fontWeight: '900' }}>＋ إضافة صنف</Text></Pressable>
    </View>
    {!items.length ? <View style={{ alignItems: 'center', gap: 8, paddingVertical: 36 }}><Text style={{ fontSize: 44 }}>🍽️</Text><Text style={{ color: p.text, fontSize: 16, fontWeight: '900' }}>القائمة فاضية</Text><Text style={{ color: p.muted, fontSize: 13, lineHeight: 21, textAlign: 'center' }}>اضغط «＋ صنف» لتضيف أول صنف لمتجرك.</Text></View> : null}
    {shownGroups.map((group) => <View key={group.category} style={{ gap: 2 }}>
      <Text style={{ color: p.text, fontSize: 15.5, fontWeight: '900', textAlign: 'right', marginTop: 8, marginBottom: 4 }}>{group.category}</Text>
      <View style={{ backgroundColor: p.surface, borderRadius: 18, borderWidth: 1, borderColor: p.border, overflow: 'hidden' }}>
        {group.items.map((item, index) => <MenuRow key={item.id} p={p} item={item} out={isSoldOut(item, now)} first={index === 0} canWrite={canWrite} toggling={busy.has(`item-${item.id}`)} deleting={busy.has(`delete-item-${item.id}`)} onToggle={onToggle} onEdit={onEdit} onDelete={onDeleteItem} />)}
      </View>
    </View>)}
    {hiddenCount > 0 ? <Pressable onPress={showMore} accessibilityRole="button" style={{ minHeight: 46, borderRadius: 15, borderWidth: 1, borderColor: p.border, alignItems: 'center', justifyContent: 'center', marginTop: 4 }}><Text style={{ color: p.text, fontWeight: '900' }}>عرض باقي الأصناف ({hiddenCount})</Text></Pressable> : null}
    {editing !== undefined ? <OwnerItemSheet key={editing?.id ?? 'new-item'} p={p} busy={saving} offline={!canWrite} fixedPriceRequired={fixedPriceRequired} initial={editing} categories={categories} onClose={() => setEditing(undefined)} onSave={(newId, values, imageDraft, removeImage) => { void onSaveItem(editing, newId, values, imageDraft, removeImage).then((saved) => { if (saved) setEditing(undefined); }); }} /> : null}
  </>;
}

const OWNER_ITEM_UNITS = ['كيلو', 'غرام', 'حبة', 'عبوة', 'كيس', 'ربطة', 'صحن', 'وجبة', 'سندويشة', 'لتر', 'قطعة', 'علبة', 'باكيت', 'قارورة', 'صندوق', 'زوج', 'دستة', 'كوب', 'نفر', 'فروج'];
function OwnerItemSheet({ p, busy, offline, fixedPriceRequired, initial, categories, onSave, onClose }: { p: Palette; busy: boolean; offline: boolean; fixedPriceRequired: boolean; initial: OItem | null; categories: string[]; onSave: (newId: string, values: ItemDraft, imageDraft: ShrunkPhoto | null, removeImage: boolean) => void; onClose: () => void }) {
  const toast = useAppToast();
  // one id per sheet: tapping «إضافة» again after a lost answer finds the item already there instead of adding it twice
  const [newId] = useState(newItemId);
  const [imageDraft, setImageDraft] = useState<ShrunkPhoto | null>(null);
  const [removeImage, setRemoveImage] = useState(false);
  const [pickingImage, setPickingImage] = useState(false);
  const [previewLoaded, setPreviewLoaded] = useState(false);
  const [previewFailed, setPreviewFailed] = useState(false);
  const [name, setName] = useState(initial?.name ?? '');
  const [category, setCategory] = useState(initial?.category ?? categories[0] ?? '');
  const [unit, setUnit] = useState(initial?.unit ?? (fixedPriceRequired ? 'وجبة' : 'كيلو'));
  const [customUnit, setCustomUnit] = useState(!!initial?.unit && !OWNER_ITEM_UNITS.includes(initial.unit));
  const [priceText, setPriceText] = useState(initial?.fixed_price_minor ? String(initial.fixed_price_minor) : '');
  const [description, setDescription] = useState(initial?.description ?? '');
  const [emoji, setEmoji] = useState(initial?.emoji ?? '🛒');
  const price = parseAmount(priceText);
  const valid = name.trim().length >= 2 && name.trim().length <= 60 && category.trim().length > 0 && unit.trim().length > 0 && (!priceText.trim() || price !== null) && (!fixedPriceRequired || (price !== null && price > 0));
  const inputStyle = { color: p.text, backgroundColor: p.bg, borderColor: p.border, borderWidth: 1, borderRadius: 14, paddingHorizontal: 14, minHeight: 50, textAlign: 'right' as const, writingDirection: 'rtl' as const, fontSize: 15 };
  const existingImage = initial?.image_path && !removeImage ? storeItemImageUrl(initial.image_path) : null;
  const previewUri = imageDraft?.uri ?? existingImage;
  const pickImage = async () => {
    setPickingImage(true);
    try {
      const picked = await launchPhotoPicker({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.75, exif: false });
      if (!picked) return;
      if (picked.canceled) return;
      const asset = picked.assets[0];
      const compressed = await shrinkPhoto(asset, 720, 0.58);
      if (!compressed) { toast('ما قدرنا نضغط الصورة. جرّب صورة ثانية.'); return; }
      setImageDraft(compressed);
      setRemoveImage(false);
      setPreviewLoaded(false);
      setPreviewFailed(false);
    } catch { toast('ما قدرنا نفتح الصور. حاول مرة ثانية.'); }
    finally { setPickingImage(false); }
  };
  return <Sheet_ p={p} title={initial ? 'تعديل الصنف' : 'إضافة صنف جديد'} onClose={onClose}>
    <Text style={{ color: p.muted, fontSize: 12, lineHeight: 19, textAlign: 'right' }}>{categories.length ? 'القسم والوحدة مختارين تلقائياً.' : 'اكتب القسم واختر وحدة البيع.'} {fixedPriceRequired ? 'اكتب اسم الصنف وسعره الثابت؛ الوصف اختياري.' : 'اكتب اسم الصنف فقط؛ السعر والوصف اختياريان.'}</Text>
    <Text style={{ color: p.muted, fontSize: 12, fontWeight: '800', textAlign: 'right' }}>اسم الصنف</Text>
    <TextInput value={name} onChangeText={(value) => setName(value.slice(0, 60))} maxLength={60} placeholder="مثال: بزر دوار الشمس" placeholderTextColor={p.muted} style={inputStyle} />
    <Text style={{ color: p.muted, fontSize: 12, fontWeight: '800', textAlign: 'right' }}>صورة المنتج · اختيارية</Text>
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 10, borderRadius: 16, borderWidth: 1, borderColor: p.border, backgroundColor: p.bg }}>
      <View style={{ width: 82, height: 82, borderRadius: 15, backgroundColor: p.raised, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
        {previewUri && !previewFailed ? <>
          {!previewLoaded ? <View pointerEvents="none" style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: '#304238', padding: 8, justifyContent: 'space-between' }}><View style={{ width: '60%', height: 7, borderRadius: 4, backgroundColor: '#40564A' }} /><View style={{ width: '80%', height: 7, borderRadius: 4, backgroundColor: '#40564A', alignSelf: 'flex-end' }} /></View> : null}
          <Image key={previewUri} source={{ uri: previewUri }} contentFit="cover" cachePolicy="memory-disk" transition={120} onLoad={() => setPreviewLoaded(true)} onError={() => { setPreviewLoaded(true); setPreviewFailed(true); }} style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, opacity: previewLoaded ? 1 : 0 }} />
        </> : <Text style={{ fontSize: 31 }}>{emoji || '🛒'}</Text>}
      </View>
      <View style={{ flex: 1, gap: 8 }}>
        <Btn p={p} label={pickingImage ? 'جاري تجهيز الصورة…' : previewUri ? 'تغيير الصورة' : '＋ اختيار صورة'} tone="quiet" disabled={busy || pickingImage} busy={pickingImage} onPress={() => void pickImage()} />
        {previewUri ? <Pressable disabled={busy || pickingImage} onPress={() => { setImageDraft(null); setRemoveImage(!!initial?.image_path); setPreviewLoaded(false); setPreviewFailed(false); }} accessibilityRole="button" style={{ minHeight: 32, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: p.danger, fontSize: 12, fontWeight: '800' }}>إزالة الصورة</Text></Pressable> : <Text style={{ color: p.muted, fontSize: 11, lineHeight: 16, textAlign: 'right' }}>نضغط الصورة ونحولها قبل رفعها لتخفيف البيانات.</Text>}
      </View>
    </View>
    <Text style={{ color: p.muted, fontSize: 12, fontWeight: '800', textAlign: 'right' }}>القسم</Text>
    {categories.length ? <View style={{ ...rtl, flexDirection: 'row', flexWrap: 'wrap', gap: 7 }}>{categories.map((value) => <Pressable key={value} onPress={() => setCategory(value)} accessibilityRole="button" accessibilityState={{ selected: category === value }} style={{ minHeight: 38, paddingHorizontal: 11, borderRadius: 13, justifyContent: 'center', backgroundColor: category === value ? p.accent : p.bg, borderWidth: 1, borderColor: category === value ? p.accent : p.border }}><Text style={{ color: category === value ? p.onAccent : p.text, fontSize: 12, fontWeight: '800' }}>{value}</Text></Pressable>)}</View> : null}
    <TextInput value={category} onChangeText={(value) => setCategory(value.slice(0, 40))} maxLength={40} placeholder={categories.length ? 'أو اكتب قسماً جديداً' : 'اكتب اسم القسم'} placeholderTextColor={p.muted} style={inputStyle} />
    <Text style={{ color: p.muted, fontSize: 12, fontWeight: '800', textAlign: 'right' }}>وحدة البيع</Text>
    <View style={{ ...rtl, flexDirection: 'row', flexWrap: 'wrap', gap: 7 }}>{OWNER_ITEM_UNITS.slice(0, 12).map((value) => <Pressable key={value} onPress={() => { setUnit(value); setCustomUnit(false); }} accessibilityRole="button" accessibilityState={{ selected: !customUnit && unit === value }} style={{ minHeight: 38, paddingHorizontal: 11, borderRadius: 13, justifyContent: 'center', backgroundColor: !customUnit && unit === value ? p.accent : p.bg, borderWidth: 1, borderColor: !customUnit && unit === value ? p.accent : p.border }}><Text style={{ color: !customUnit && unit === value ? p.onAccent : p.text, fontSize: 12, fontWeight: '800' }}>{value}</Text></Pressable>)}</View>
    <Pressable onPress={() => setCustomUnit((value) => !value)} accessibilityRole="button" accessibilityState={{ selected: customUnit }} style={{ alignSelf: 'flex-start', minHeight: 38, justifyContent: 'center', paddingHorizontal: 10 }}><Text style={{ color: p.accent, fontSize: 13, fontWeight: '900' }}>{customUnit ? 'اختيار وحدة من القائمة' : '＋ وحدة مخصصة'}</Text></Pressable>
    {customUnit ? <TextInput value={unit} onChangeText={(value) => setUnit(value.slice(0, 20))} maxLength={20} placeholder="اكتب الوحدة" placeholderTextColor={p.muted} style={inputStyle} /> : null}
    <Text style={{ color: p.muted, fontSize: 12, fontWeight: '800', textAlign: 'right' }}>{fixedPriceRequired ? 'السعر الثابت · مطلوب للمطاعم والعصرونيات' : 'السعر الثابت · اختياري'}</Text>
    <TextInput value={priceText} onChangeText={(value) => setPriceText(value.replace(/[^0-9٠-٩]/g, '').slice(0, 9))} keyboardType="number-pad" placeholder={fixedPriceRequired ? 'السعر بالليرة السورية' : 'اتركه فارغاً للبيع بالوزن أو المبلغ'} placeholderTextColor={p.muted} style={inputStyle} />
    <TextInput value={description} onChangeText={(value) => setDescription(value.slice(0, 80))} maxLength={80} placeholder="وصف قصير (اختياري)" placeholderTextColor={p.muted} style={inputStyle} />
    <TextInput value={emoji} onChangeText={(value) => setEmoji(value.slice(0, 8))} maxLength={8} placeholder="إيموجي الصنف" placeholderTextColor={p.muted} style={{ ...inputStyle, textAlign: 'center' }} />
    {offline ? <OfflineNote p={p} /> : null}
    <Btn p={p} label={initial ? 'حفظ التعديلات' : 'إضافة الصنف'} disabled={!valid || offline} busy={busy || pickingImage} onPress={() => onSave(newId, { category: category.trim(), name: name.trim(), unit: unit.trim(), description: description.trim() || null, emoji: emoji.trim() || '🛒', fixed_price_minor: priceText.trim() ? price : null }, imageDraft, removeImage)} />
  </Sheet_>;
}

// ---------------------------------------------------------------- the store
function StoreTab({ p, store, now, busy, canWrite, paused, ownerName, email, profileComplete, phone, profileLoaded, onSaveDetails, onSaveStoreDetails, onPause, onResume, onSignOut, onRedeemStoreInvite }: { p: Palette; store: OStore; now: Date; busy: Busy; canWrite: boolean; paused: boolean; ownerName: string; email: string; profileComplete: boolean; phone: string; profileLoaded: boolean; onSaveDetails: (name: string, phone: string) => PromiseLike<boolean>; onSaveStoreDetails: (area: string, openHour: number, closeHour: number) => PromiseLike<boolean>; onPause: (kind: 'hour' | 'tomorrow') => void; onResume: () => void; onSignOut: () => void; onRedeemStoreInvite: (code: string) => Promise<boolean> }) {
  const [editingDetails, setEditingDetails] = useState(false);
  const [nameText, setNameText] = useState(ownerName);
  const [phoneText, setPhoneText] = useState(phone);
  const [editingStoreDetails, setEditingStoreDetails] = useState(false);
  const [areaText, setAreaText] = useState(store.area);
  const [openHour, setOpenHour] = useState(store.open_hour);
  const [closeHour, setCloseHour] = useState(store.close_hour);
  const [inviteCode, setInviteCode] = useState('');
  const [showInviteForm, setShowInviteForm] = useState(false);
  const support = useSupportContact();
  useEffect(() => setNameText(ownerName), [ownerName]);
  useEffect(() => setPhoneText(phone), [phone, store.id]);
  useEffect(() => { setAreaText(store.area); setOpenHour(store.open_hour); setCloseHour(store.close_hour); }, [store.id, store.area, store.open_hour, store.close_hour]);
  useEffect(() => { if (editingDetails) { setNameText(ownerName); setPhoneText(phone); } }, [editingDetails, ownerName, phone]);
  const confirmPause = async (kind: 'hour' | 'tomorrow') => { if (await ask('توقيف استقبال الطلبات؟', kind === 'hour' ? 'المحل رح يظهر معلّق عند الزباين لمدة ساعة.' : 'المحل رح يظهر معلّق عند الزباين لبكرا الصبح.', 'توقيف')) onPause(kind); };
  return <>
    <View style={{ backgroundColor: paused ? p.goldBg : p.surface, borderRadius: 22, borderWidth: 1, borderColor: paused ? p.goldFg : p.border, padding: 16, gap: 12 }}>
      <Text style={{ color: !profileComplete ? p.goldFg : paused ? p.goldFg : p.text, fontSize: 17, fontWeight: '900', textAlign: 'right' }}>{!profileComplete ? '⚠️ كمّل بيانات صاحب المحل لبدء استقبال الطلبات' : paused ? `⏸️ استقبال الطلبات موقّف ${pauseEndLabel(store.paused_until, now)}` : '🟢 عم نستقبل طلبات'}</Text>
      <Text style={{ color: p.muted, fontSize: 12.5, lineHeight: 20, textAlign: 'right' }}>{!profileComplete ? 'الاسم والبريد الإلكتروني ورقم الهاتف مطلوبة. بعد حفظها بيقدر المحل يستقبل الطلبات.' : paused ? 'الزباين بيشوفوا المحل «معلّق» وما بيقدروا يطلبوا. الطلبات اللي وصلت قبل بتضل معك.' : 'إذا المحل مزدحم أو بدك ترتاح، وقّف الطلبات. بيظهر معلّق عند الزباين فوراً.'}</Text>
      {!profileComplete ? <Btn p={p} label="أكمل بيانات صاحب المحل" disabled={!profileLoaded || !canWrite} onPress={() => setEditingDetails(true)} /> : null}
      {!profileComplete ? null : paused ? <Btn p={p} label="رجّع استقبال الطلبات" disabled={!canWrite} busy={busy.has('pause')} onPress={onResume} />
        : <View style={{ flexDirection: 'row', gap: 10 }}><Btn p={p} flex tone="quiet" label="وقّف ساعة" disabled={!canWrite} busy={busy.has('pause')} onPress={() => void confirmPause('hour')} /><Btn p={p} flex tone="quiet" label="وقّف لبكرا الصبح" disabled={!canWrite} busy={busy.has('pause')} onPress={() => void confirmPause('tomorrow')} /></View>}
    </View>
    <View style={{ backgroundColor: p.surface, borderRadius: 22, borderWidth: 1, borderColor: p.border, paddingHorizontal: 16 }}>
      <View style={{ ...rtl, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: 12 }}>
        <Pressable disabled={!canWrite} onPress={() => setEditingStoreDetails(true)} accessibilityRole="button" accessibilityLabel="تعديل موقع المحل وساعات العمل" style={{ minHeight: 36, paddingHorizontal: 13, borderRadius: 12, borderWidth: 1, borderColor: p.accent, alignItems: 'center', justifyContent: 'center', opacity: canWrite ? 1 : 0.5 }}><Text style={{ color: p.accent, fontSize: 12.5, fontWeight: '900' }}>تعديل ✎</Text></Pressable>
        <Text style={{ color: p.text, fontSize: 15, fontWeight: '900', textAlign: 'right' }}>بيانات المحل</Text>
      </View>
      {[['🏪', 'المحل', `${store.name} · ${kindLabel(store.kind)}`], ['📍', 'الموقع', store.area], ['🕐', 'ساعات العمل', hoursLabel({ openHour: store.open_hour, closeHour: store.close_hour }) + (store.open_hour === store.close_hour ? '' : ` (${formatHour(store.open_hour)} → ${formatHour(store.close_hour)})`)]].map(([icon, title, text], index) => <View key={title} style={{ ...rtl, flexDirection: 'row', gap: 12, paddingVertical: 13, borderTopWidth: index ? 1 : 0, borderTopColor: p.border }}>
        <View style={{ width: 38, height: 38, borderRadius: 12, backgroundColor: p.raised, alignItems: 'center', justifyContent: 'center' }}><Text style={{ fontSize: 19 }}>{icon}</Text></View>
        <View style={{ flex: 1 }}><Text style={{ color: p.muted, fontSize: 11.5, textAlign: 'right' }}>{title}</Text><Text style={{ color: p.text, fontSize: 14, fontWeight: '800', textAlign: 'right' }}>{text}</Text></View>
      </View>)}
    </View>
    {showInviteForm ? <View style={{ backgroundColor: p.surface, borderRadius: 20, borderWidth: 1, borderColor: p.border, padding: 14, gap: 10 }}>
      <View style={{ ...rtl, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Pressable onPress={() => { setShowInviteForm(false); setInviteCode(''); }} accessibilityRole="button" accessibilityLabel="إغلاق ربط محل آخر" style={{ width: 36, height: 36, borderRadius: 12, backgroundColor: p.raised, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: p.muted, fontSize: 20, fontWeight: '900' }}>×</Text></Pressable>
        <Text style={{ color: p.text, fontSize: 15, fontWeight: '900', textAlign: 'right' }}>ربط محل آخر</Text>
      </View>
      <Text style={{ color: p.muted, fontSize: 12.5, lineHeight: 19, textAlign: 'right' }}>أدخل رمز الدعوة الذي أعطتك إياه الإدارة لربط المحل بنفس حسابك.</Text>
      <TextInput value={inviteCode} onChangeText={(value) => setInviteCode(value.replace(/[^0-9a-z]/gi, '').toUpperCase().slice(0, 12))} maxLength={12} autoCapitalize="characters" autoCorrect={false} placeholder="رمز الدعوة" placeholderTextColor={p.muted} accessibilityLabel="رمز دعوة المحل" style={{ color: p.text, backgroundColor: p.bg, borderColor: p.border, borderWidth: 1, borderRadius: 15, paddingHorizontal: 14, minHeight: 50, textAlign: 'center', writingDirection: 'ltr', letterSpacing: 2, fontSize: 17, fontWeight: '900' }} />
      <Btn p={p} label="ربط محل جديد" disabled={!canWrite || inviteCode.length < 6} busy={busy.has('store-invite')} onPress={() => void onRedeemStoreInvite(inviteCode).then((linked) => { if (linked) { setInviteCode(''); setShowInviteForm(false); } })} />
    </View> : <Btn p={p} tone="quiet" label="＋ ربط محل جديد" onPress={() => setShowInviteForm(true)} />}
    <View style={{ backgroundColor: p.surface, borderRadius: 20, borderWidth: 1, borderColor: profileComplete ? p.border : p.goldFg, padding: 14, gap: 10 }}>
      <View style={{ ...rtl, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <View style={{ flex: 1, gap: 3 }}><Text style={{ color: p.text, fontSize: 15, fontWeight: '900', textAlign: 'right' }}>بيانات صاحب المحل</Text>{!profileComplete ? <Text style={{ color: p.goldFg, fontSize: 11.5, textAlign: 'right' }}>الاسم والإيميل والجوال مطلوبين لاستقبال الطلبات</Text> : null}</View>
        <Pressable disabled={!profileLoaded || !canWrite} onPress={() => setEditingDetails(true)} accessibilityRole="button" accessibilityLabel="تعديل بيانات صاحب المحل" style={{ minHeight: 38, paddingHorizontal: 14, borderRadius: 12, borderWidth: 1, borderColor: p.accent, alignItems: 'center', justifyContent: 'center', opacity: profileLoaded && canWrite ? 1 : 0.5 }}><Text style={{ color: p.accent, fontSize: 13, fontWeight: '900' }}>تعديل ✎</Text></Pressable>
      </View>
      <View style={{ gap: 8 }}>
        {[[ 'الاسم', ownerName || (profileLoaded ? 'غير مضاف' : '…') ], [ 'الإيميل', email || 'غير مضاف' ], [ 'رقم الجوال', phone || 'غير مضاف' ]].map(([label, value], index) => <View key={label} style={{ ...rtl, flexDirection: 'row', alignItems: 'center', gap: 10, paddingTop: index ? 8 : 2, borderTopWidth: index ? 1 : 0, borderTopColor: p.border }}>
          <Text style={{ color: p.muted, fontSize: 12, width: 78, textAlign: 'right' }}>{label}</Text><Text selectable style={{ color: value === 'غير مضاف' ? p.goldFg : p.text, flex: 1, fontSize: 13.5, fontWeight: '800', textAlign: label === 'الإيميل' || label === 'رقم الجوال' ? 'left' : 'right', writingDirection: label === 'الإيميل' || label === 'رقم الجوال' ? 'ltr' : 'rtl' }}>{value}</Text>
        </View>)}
      </View>
    </View>
    <View style={{ flexDirection: 'row', gap: 10 }}>
      {support?.phone ? <Pressable onPress={() => void Linking.openURL(`tel:${support.phone}`).catch(() => undefined)} accessibilityRole="button" accessibilityLabel="اتصل بالإدارة" style={{ flex: 1, minHeight: 50, borderRadius: 15, borderWidth: 1, borderColor: p.border, backgroundColor: p.surface, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: p.text, fontSize: 14, fontWeight: '900' }}>📞 اتصل بالإدارة</Text></Pressable> : null}
      {support?.whatsapp ? <Pressable onPress={() => void Linking.openURL(whatsappUrl(support.whatsapp as string)).catch(() => undefined)} accessibilityRole="button" accessibilityLabel="واتساب الإدارة" style={{ flex: 1, minHeight: 50, borderRadius: 15, backgroundColor: '#25D366', alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: '#06210F', fontSize: 14, fontWeight: '900' }}>💬 واتساب الإدارة</Text></Pressable> : null}
    </View>
    <Text style={{ color: p.muted, fontSize: 12, lineHeight: 20, textAlign: 'right' }}>تقدر تعدّل موقع المحل وساعات دوامه من زر «تعديل». لتعديل اسم المحل أو أصنافه، تواصل مع الإدارة.</Text>
    <Btn p={p} tone="quiet" label="تسجيل الخروج" onPress={onSignOut} />
    {editingDetails ? <Sheet_ p={p} title="تعديل بيانات صاحب المحل" onClose={() => setEditingDetails(false)}>
      <Text style={{ color: p.muted, fontSize: 12, textAlign: 'right' }}>الإيميل المرتبط بالحساب: {email || 'غير مضاف'}</Text>
      <Text style={{ color: p.muted, fontSize: 12, fontWeight: '800', textAlign: 'right' }}>الاسم</Text>
      <TextInput value={nameText} onChangeText={(value) => setNameText(value.slice(0, 120))} maxLength={120} autoCapitalize="words" placeholder="اكتب اسمك الكامل" placeholderTextColor={p.muted} accessibilityLabel="اسم صاحب المحل" style={{ color: p.text, backgroundColor: p.bg, borderColor: p.border, borderWidth: 1, borderRadius: 15, paddingHorizontal: 14, minHeight: 52, textAlign: 'right', fontSize: 16, fontWeight: '800' }} />
      <Text style={{ color: p.muted, fontSize: 12, fontWeight: '800', textAlign: 'right' }}>رقم الجوال · 10 أرقام</Text>
      <TextInput value={phoneText} onChangeText={(value) => setPhoneText(value.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/\D/g, '').slice(0, 10))} keyboardType="phone-pad" maxLength={10} placeholder="مثال: 0944123456" placeholderTextColor={p.muted} accessibilityLabel="رقم الجوال، 10 أرقام" style={{ color: p.text, backgroundColor: p.bg, borderColor: p.border, borderWidth: 1, borderRadius: 15, paddingHorizontal: 14, minHeight: 52, textAlign: 'left', writingDirection: 'ltr', fontSize: 18, fontWeight: '800' }} />
      {nameText.trim().length < 2 ? <Text style={{ color: p.goldFg, fontSize: 12, textAlign: 'right' }}>اكتب الاسم الكامل.</Text> : null}
      {email.trim() === '' ? <Text style={{ color: p.goldFg, fontSize: 12, textAlign: 'right' }}>لازم يكون في إيميل مرتبط بحسابك.</Text> : null}
      {phoneText !== '' && !/^\d{10}$/.test(phoneText) ? <Text style={{ color: p.goldFg, fontSize: 12, textAlign: 'right' }}>أدخل رقمًا مؤلفًا من 10 أرقام.</Text> : null}
      <Btn p={p} label="حفظ البيانات" disabled={nameText.trim().length < 2 || !email.trim() || !/^\d{10}$/.test(phoneText)} busy={busy.has('owner-name') || busy.has('phone')} onPress={() => void onSaveDetails(nameText, phoneText).then((saved) => { if (saved) setEditingDetails(false); })} />
    </Sheet_> : null}
    {editingStoreDetails ? <Sheet_ p={p} title="تعديل بيانات المحل" onClose={() => setEditingStoreDetails(false)}>
      <Text style={{ color: p.muted, fontSize: 12, textAlign: 'right' }}>عدّل المنطقة وساعات الدوام الظاهرة للزبائن.</Text>
      <Text style={{ color: p.muted, fontSize: 12, fontWeight: '800', textAlign: 'right' }}>موقع المحل / المنطقة</Text>
      <TextInput value={areaText} onChangeText={(value) => setAreaText(value.slice(0, 80))} maxLength={80} autoCapitalize="sentences" placeholder="مثال: شارع العام · ريف دمشق" placeholderTextColor={p.muted} accessibilityLabel="موقع المحل أو المنطقة" style={{ color: p.text, backgroundColor: p.bg, borderColor: p.border, borderWidth: 1, borderRadius: 15, paddingHorizontal: 14, minHeight: 52, textAlign: 'right', fontSize: 15, fontWeight: '700' }} />
      <OwnerHourStepper p={p} label="يفتح" value={openHour} onChange={setOpenHour} />
      <OwnerHourStepper p={p} label="يسكّر" value={closeHour} onChange={setCloseHour} />
      <Text style={{ color: p.muted, fontSize: 12, lineHeight: 18, textAlign: 'right' }}>الدوام بتوقيت دمشق. اختيار نفس ساعة الفتح والإغلاق يعني المحل مفتوح طول اليوم.</Text>
      <Btn p={p} label="حفظ بيانات المحل" disabled={!areaText.trim() || areaText.trim().length > 80} busy={busy.has('store-details')} onPress={() => void onSaveStoreDetails(areaText.trim(), openHour, closeHour).then((saved) => { if (saved) setEditingStoreDetails(false); })} />
    </Sheet_> : null}
  </>;
}

function OwnerHourStepper({ p, label, value, onChange }: { p: Palette; label: string; value: number; onChange: (hour: number) => void }) {
  return <View style={{ gap: 7 }}>
    <Text style={{ color: p.muted, fontSize: 12, fontWeight: '800', textAlign: 'right' }}>{label}</Text>
    <View style={{ ...rtl, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 52, paddingHorizontal: 12, borderRadius: 15, borderWidth: 1, borderColor: p.border, backgroundColor: p.bg }}>
      <Pressable onPress={() => onChange((value + 23) % 24)} accessibilityRole="button" accessibilityLabel={`تقليل ساعة ${label}`} style={{ width: 38, height: 38, borderRadius: 12, backgroundColor: p.raised, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: p.accent, fontSize: 22, fontWeight: '900' }}>−</Text></Pressable>
      <Text style={{ color: p.text, fontSize: 17, fontWeight: '900' }}>{formatHour(value)}</Text>
      <Pressable onPress={() => onChange((value + 1) % 24)} accessibilityRole="button" accessibilityLabel={`زيادة ساعة ${label}`} style={{ width: 38, height: 38, borderRadius: 12, backgroundColor: p.raised, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: p.accent, fontSize: 22, fontWeight: '900' }}>+</Text></Pressable>
    </View>
  </View>;
}
