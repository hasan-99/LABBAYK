import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, AppState, Keyboard, Linking, Modal, Platform, Pressable, RefreshControl, ScrollView, Switch, TextInput, Vibration, View, useWindowDimensions } from 'react-native';
import { Image } from 'expo-image';
import { confirmDialog } from '@/components/ConfirmDialog';
import { SafeAreaView } from 'react-native-safe-area-context';
import { SymbolView, type AndroidSymbol } from 'expo-symbols';
import { sfName } from '@/lib/sf-symbols';
import type { Database } from '@labbayk/shared/database.types';
import { AppText as Text } from '@/components/AppText';
import { useAppToast } from '@/components/Toast';
import { supabase } from '@/lib/supabase';
import { cacheKey, createRefreshScheduler, readMemory, readPersisted, writePersisted } from '@/lib/data-cache';
import { storeItemImageUrl, storeLogoUrl } from '@/lib/stores-data';
import { shrinkPhoto, type ShrunkPhoto } from '@/lib/image-compress';
import { launchPhotoPicker } from '@/lib/photo-picker';
import { useSupportContact, whatsappUrl } from '@/lib/support-contact';
import { PinPicker } from '@/components/Maps';
import { toLatLng, type LatLng } from '@/lib/geo';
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
type OwnerWorkspaceData = { stores: OStore[]; items: OItem[]; orders: OOrder[]; phones: Record<string, string | null> };

const OWNER_DATA_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const OWNER_CACHE_WRITE_MS = 60 * 1000;
const freshCacheEntry = <T,>(entry: { value: T; at: number } | null) => entry && Date.now() - entry.at <= OWNER_DATA_TTL_MS ? entry : null;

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
    style={{ flex: flex ? 1 : undefined, minHeight: 50, borderRadius: 16, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: bg, borderWidth: tone === 'primary' ? 0 : 1, borderColor: tone === 'danger' ? p.danger : p.border, opacity: disabled || busy ? 0.45 : 1 }}>
    {busy ? <ActivityIndicator color={fg} /> : <Text style={{ color: fg, fontSize: 15, fontWeight: '900' }}>{label}</Text>}
  </Pressable>;
}
function Chip({ p, label, on, onPress }: { p: Palette; label: string; on: boolean; onPress: () => void }) {
  return <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: on }} style={{ paddingHorizontal: 16, minHeight: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? p.accent : p.raised, borderWidth: 1, borderColor: on ? p.accent : p.border }}>
    <Text style={{ color: on ? p.onAccent : p.text, fontSize: 14, fontWeight: '800' }}>{label}</Text></Pressable>;
}

async function loadAll(userId: string): Promise<OwnerWorkspaceData | null> {
  if (!supabase) return null;
  // Every visible store is readable by every signed-in user, so the owner's own stores are picked explicitly.
  let linked = await supabase.from('store_owners').select('store_id,phone').eq('user_id', userId);
  if (linked.error) linked = (await supabase.from('store_owners').select('store_id').eq('user_id', userId)) as unknown as typeof linked;
  if (linked.error) return null;
  const ids = (linked.data ?? []).map((row) => row.store_id);
  const phones = Object.fromEntries((linked.data ?? []).map((row) => [row.store_id, (row as { phone?: string | null }).phone ?? null]));
  if (!ids.length) return { stores: [], items: [], orders: [], phones };
  const [s, i, o] = await Promise.all([
    (async () => {
      let result = await supabase!.from('stores').select('id,name,kind,area,open_hour,close_hour,logo_path,paused_until').in('id', ids).order('created_at');
      // Older project schemas may not have the logo column yet.
      if (result.error) result = await supabase!.from('stores').select('id,name,kind,area,open_hour,close_hour,paused_until').in('id', ids).order('created_at') as typeof result;
      return result;
    })(),
    supabase.from('store_items').select('id,store_id,category,name,unit,description,emoji,image_path,sort_order,sold_out_until,fixed_price_minor').in('store_id', ids).order('sort_order').order('created_at'),
    supabase.rpc('store_list_orders'),
  ]);
  if (s.error || i.error || o.error) return null;
  return { stores: s.data as unknown as OStore[], items: i.data as unknown as OItem[], orders: o.data ?? [], phones };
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
  const [data, setData] = useState<OwnerWorkspaceData | null>(initialWorkspace?.value ?? null);
  const [dataUpdatedAt, setDataUpdatedAt] = useState<number | null>(initialWorkspace?.at ?? null);
  const [liveVerified, setLiveVerified] = useState(false);
  const [failed, setFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [storeId, setStoreId] = useState<string | null>(null);
  const [sheet, setSheet] = useState<Sheet>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const actionLock = useRef(false);
  const [now, setNow] = useState(() => new Date());
  const seenNew = useRef<Set<string> | null>(null);
  const refreshingRef = useRef(false);
  const serverDataLoaded = useRef(false);
  const lastCacheWriteAt = useRef(initialWorkspace?.at ?? 0);
  const ownedStoreIds = useRef(new Set<string>());
  useEffect(() => {
    ownedStoreIds.current = new Set(data?.stores.map((s) => s.id) ?? []);
  }, [data?.stores]);

  useEffect(() => {
    let active = true;
    const cachedWorkspace = freshCacheEntry(readMemory<OwnerWorkspaceData>(workspaceKey));
    serverDataLoaded.current = false;
    refreshingRef.current = false;
    lastCacheWriteAt.current = 0;
    setData(cachedWorkspace?.value ?? null);
    setDataUpdatedAt(cachedWorkspace?.at ?? null);
    setLiveVerified(false);
    setFailed(false);
    if (cachedWorkspace) lastCacheWriteAt.current = cachedWorkspace.at;
    void readPersisted<OwnerWorkspaceData>(workspaceKey, OWNER_DATA_TTL_MS).then((entry) => {
      const cached = freshCacheEntry(entry);
      if (!active || !cached || serverDataLoaded.current) return;
      setData((current) => current ?? cached.value);
      setDataUpdatedAt((current) => current ?? cached.at);
      lastCacheWriteAt.current = cached.at;
      seenNew.current ??= new Set(cached.value.orders.filter((order) => ownerOrderGroup({ orderId: order.order_id, storeStatus: order.store_status, status: order.status }) === 'new').map((order) => order.order_id));
    });
    return () => { active = false; };
  }, [workspaceKey]);

  useEffect(() => {
    let active = true;
    const cachedProfile = freshCacheEntry(readMemory<string>(profileCacheKey));
    setOwnerName(cachedProfile?.value ?? '');
    setProfileLoaded(!!cachedProfile);
    void readPersisted<string>(profileCacheKey, OWNER_DATA_TTL_MS).then((entry) => {
      const cached = freshCacheEntry(entry);
      if (!active || !cached) return;
      setOwnerName((current) => current || cached.value);
      setProfileLoaded(true);
    });
    void supabase?.from('profiles').select('display_name').eq('id', userId).maybeSingle().then(({ data, error }) => {
      if (!active) return;
      if (error) toast('ما قدرنا نحمّل اسم صاحب المحل. اسحب لتحديث الصفحة.');
      else {
        const name = data?.display_name?.trim() ?? '';
        setOwnerName(name);
        writePersisted(profileCacheKey, name);
      }
      setProfileLoaded(true);
    });
    return () => { active = false; };
  }, [profileCacheKey, toast, userId]);

  const refresh = useCallback(async () => {
    if (refreshingRef.current) return;
    refreshingRef.current = true;
    // Fallback for databases without pg_cron: this also makes the unanswered-order reminders go out.
    void supabase?.rpc('nag_unanswered_store_orders').then(() => undefined, () => undefined);
    try {
      const next = await loadAll(userId);
      if (!next) { setFailed(true); setLiveVerified(false); return; }
      const at = Date.now();
      serverDataLoaded.current = true;
      setFailed(false); setData(next); setDataUpdatedAt(at); setLiveVerified(true); setNow(new Date(at));
      if (at - lastCacheWriteAt.current >= OWNER_CACHE_WRITE_MS) {
        writePersisted(workspaceKey, next);
        lastCacheWriteAt.current = at;
      }
      // A toast for a new order only counts after the latest server response.
      const fresh = next.orders.filter((order) => ownerOrderGroup({ orderId: order.order_id, storeStatus: order.store_status, status: order.status }) === 'new').map((order) => order.order_id);
      const known = seenNew.current;
      if (known) { const added = fresh.filter((id) => !known.has(id)); if (added.length) toast(added.length === 1 ? '🔔 وصلك طلب جديد' : `🔔 وصلك ${added.length} طلبات جديدة`); }
      seenNew.current = new Set(fresh);
    } catch {
      setFailed(true); setLiveVerified(false);
    } finally {
      refreshingRef.current = false;
    }
  }, [toast, userId, workspaceKey]);
  useEffect(() => { void Promise.resolve().then(refresh); }, [refresh]);
  useEffect(() => {
    const timer = setInterval(() => { if (AppState.currentState === 'active') void refresh(); }, 15000);
    const sub = AppState.addEventListener('change', (state) => { if (state === 'active') void refresh(); });
    return () => { clearInterval(timer); sub.remove(); };
  }, [refresh]);
  useEffect(() => {
    if (!supabase) return;
    const scheduler = createRefreshScheduler(refresh, 400);
    const belongsToOwner = (payload: { new: unknown; old: unknown }, key: 'id' | 'store_id') => {
      const current = payload.new as Record<string, unknown>;
      const previous = payload.old as Record<string, unknown>;
      const id = current?.[key] ?? previous?.[key];
      return typeof id === 'string' && ownedStoreIds.current.has(id);
    };
    const channel = supabase.channel(`store-owner-catalog-${userId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'stores' }, (payload) => {
        if (belongsToOwner(payload, 'id')) scheduler.schedule();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'store_items' }, (payload) => {
        if (belongsToOwner(payload, 'store_id')) scheduler.schedule();
      })
      .subscribe();
    return () => { scheduler.cancel(); void supabase?.removeChannel(channel); };
  }, [refresh, userId]);

  const store = useMemo(() => data?.stores.find((s) => s.id === storeId) ?? data?.stores[0] ?? null, [data, storeId]);
  const ownerPhone = store ? data?.phones[store.id] ?? '' : '';
  const ownerNameReady = ownerName.trim().length >= 2;
  const emailReady = email.trim().length > 0;
  const phoneReady = /^\d{10}$/.test(ownerPhone);
  const ownerDetailsReady = profileLoaded && ownerNameReady && emailReady && phoneReady;
  const activeTab = ownerDetailsReady ? tab : 'store';
  const orders = useMemo(() => (data?.orders ?? []).filter((o) => !store || o.store_id === store.id), [data, store]);
  const items = useMemo(() => (data?.items ?? []).filter((i) => !store || i.store_id === store.id), [data, store]);
  const canWrite = liveVerified;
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
  // A sheet for an order that moved on meanwhile (answered elsewhere, cancelled by the customer) is not shown any more.
  const liveSheet = useMemo<Sheet>(() => {
    if (!sheet || !data || !canWrite) return null;
    const current = data.orders.find((o) => o.order_id === sheet.order.order_id);
    if (!current) return sheet;
    const group = ownerOrderGroup({ orderId: current.order_id, storeStatus: current.store_status, status: current.status });
    return (sheet.kind === 'add' ? group === 'preparing' || group === 'ready' : group === 'new') ? sheet : null;
  }, [canWrite, data, sheet]);

  const run = async (key: string, action: () => PromiseLike<{ error: { message: string } | null }>, okMessage?: string) => {
    if (!canWrite) { toast('ما في اتصال مؤكد. حدّث الصفحة قبل تنفيذ التغيير.'); return false; }
    if (actionLock.current) return false;
    actionLock.current = true;
    setBusy(key);
    try {
      const { error } = await action();
      if (error) { toast(errorText(error.message)); await refresh(); return false; }
      if (okMessage) toast(okMessage);
      await refresh();
      return true;
    } catch {
      toast('ما زبطت العملية. تأكد من الاتصال وحاول مرة ثانية.');
      await refresh();
      return false;
    } finally {
      actionLock.current = false;
      setBusy(null);
    }
  };

  const redeemStoreInvite = async (code: string) => {
    if (!canWrite) { toast('ما في اتصال مؤكد. حدّث الصفحة قبل تنفيذ التغيير.'); return false; }
    if (actionLock.current) return false;
    actionLock.current = true;
    setBusy('store-invite');
    try {
      const { data: storeName, error } = await supabase!.rpc('redeem_store_invite', { p_code: code.trim() });
      if (error || !storeName) {
        toast('الرمز غير صالح أو منتهي أو مستخدم. تأكد من الإدارة.');
        return false;
      }
      toast(`تم ربط ${storeName} بحسابك`);
      await refresh();
      return true;
    } catch {
      toast('ما زبط ربط المحل. تأكد من الاتصال وحاول مرة ثانية.');
      return false;
    } finally {
      actionLock.current = false;
      setBusy(null);
    }
  };

  const header = <View style={{ ...rtl, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 18, paddingTop: 10, paddingBottom: 12 }}>
    <View style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: p.raised, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>{logoUri ? <Image source={{ uri: logoUri }} cachePolicy="memory-disk" contentFit="cover" style={{ width: '100%', height: '100%' }} accessibilityLabel={`شعار ${store?.name ?? 'المحل'}`} /> : <Sym name="storefront" size={24} color={p.accent} />}</View>
    <View style={{ flex: 1, minWidth: 0 }}>
      <Text numberOfLines={1} style={{ color: p.text, fontSize: 18, fontWeight: '900', textAlign: 'right' }}>{store?.name ?? 'محلّي'}</Text>
      <Text style={{ color: !ownerDetailsReady ? p.goldFg : pausedNowColor(p, pausedNow), fontSize: 12, fontWeight: '800', textAlign: 'right' }}>{!store ? 'صاحب محل' : !ownerDetailsReady ? '⚠️ أكمل بيانات صاحب المحل لبدء استقبال الطلبات' : pausedNow ? `⏸️ موقّف الطلبات ${pauseEndLabel(store.paused_until, now)}` : '🟢 عم يستقبل طلبات'}</Text>
    </View>
    <Pressable onPress={onToggleTheme} accessibilityRole="button" accessibilityLabel="تبديل المظهر" style={{ width: 42, height: 42, borderRadius: 14, backgroundColor: p.raised, alignItems: 'center', justifyContent: 'center' }}><Sym name={theme === 'dark' ? 'light_mode' : 'dark_mode'} size={20} color={p.text} /></Pressable>
  </View>;

  let body: ReactNode;
  if (!data) {
    body = <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 30 }}>
      {failed ? <><Text style={{ color: p.text, fontSize: 16, fontWeight: '900', textAlign: 'center' }}>ما قدرنا نحمّل بيانات المحل</Text><Text style={{ color: p.muted, fontSize: 13, textAlign: 'center' }}>تأكد من الاتصال وحاول مرة ثانية.</Text><Btn p={p} label="إعادة المحاولة" onPress={() => void refresh()} /></> : <ActivityIndicator color={p.accent} />}
    </View>;
  } else if (!store) {
    body = <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 30 }}>
      <Text style={{ color: p.text, fontSize: 16, fontWeight: '900', textAlign: 'center' }}>ما في محل مرتبط بحسابك</Text>
      <Text style={{ color: p.muted, fontSize: 13, lineHeight: 21, textAlign: 'center' }}>إذا الإدارة فكّت ارتباطك بالمحل، تواصل معهم.</Text>
      <Btn p={p} label="تسجيل الخروج" tone="quiet" onPress={onSignOut} />
    </View>;
  } else {
    body = <ScrollView refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); void refresh().finally(() => setRefreshing(false)); }} tintColor={p.accent} />} contentContainerStyle={{ ...rtl, paddingHorizontal: 18, paddingBottom: 24, gap: 12 }}>
      {data.stores.length > 1 ? <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, flexDirection: 'row' }}>{data.stores.map((s) => <Chip key={s.id} p={p} label={s.name} on={s.id === store.id} onPress={() => setStoreId(s.id)} />)}</ScrollView> : null}
      <View style={{ padding: 10, borderRadius: 14, backgroundColor: canWrite ? p.raised : p.goldBg }}><Text style={{ color: canWrite ? p.muted : p.goldFg, fontSize: 12, textAlign: 'right' }}>{canWrite ? `آخر تحديث: ${dataUpdatedAt ? new Date(dataUpdatedAt).toLocaleTimeString('ar', { hour: 'numeric', minute: '2-digit' }) : 'الآن'}` : `${failed ? 'الاتصال غير متاح' : 'عم نتحقق من الاتصال'} · عم نعرض آخر بيانات محفوظة${dataUpdatedAt ? ` من ${new Date(dataUpdatedAt).toLocaleTimeString('ar', { hour: 'numeric', minute: '2-digit' })}` : ''}. الإجراءات متوقفة لحد ما نتأكد من السيرفر.`}</Text></View>
      {activeTab === 'orders' && newCount ? <View accessibilityRole="alert" style={{ padding: 12, borderRadius: 16, backgroundColor: p.accent }}><Text style={{ color: p.onAccent, fontSize: 14.5, fontWeight: '900', textAlign: 'center' }}>🔔 {newCount === 1 ? 'في طلب بانتظار ردّك' : `في ${newCount} طلبات بانتظار ردّك`}</Text></View> : null}
      {activeTab === 'orders' ? <OrdersTab p={p} orders={orders} now={now} busy={busy} paused={pausedNow} canWrite={canWrite} onSheet={setSheet}
        onReady={async (order) => { if (await ask('الطلب جاهز؟', `رح نبلّغ السائق والزبون إنو طلب #${order.order_id.slice(0, 6)} جاهز للاستلام.`, 'جاهز')) void run(`ready-${order.order_id}`, () => supabase!.rpc('store_mark_order_ready', { p_order_id: order.order_id }), 'الطلب جاهز وبلّغنا السائق والزبون'); }}
        />
        : activeTab === 'history' ? <HistoryTab p={p} userId={userId} />
        : activeTab === 'menu' ? <MenuTab p={p} items={items} now={now} busy={busy} canWrite={canWrite} fixedPriceRequired={isFixedMenuStore(store.kind)} onToggle={(item, available) => void run(`item-${item.id}`, () => supabase!.rpc('store_set_item_available', { p_item_id: item.id, p_available: available }), available ? `${item.name} رجع متوفر` : `${item.name} صار مخفي لحد ما ترجّعه`)}
          onSaveItem={async (initial, values, imageDraft, removeImage) => {
            let uploadedPath: string | null = null;
            const result = await run(initial ? `save-item-${initial.id}` : 'add-item', async () => {
              let imagePath = removeImage ? null : initial?.image_path ?? null;
              if (imageDraft) {
                const response = await fetch(imageDraft.uri);
                const body = await response.arrayBuffer();
                if (body.byteLength > 1_000_000) return { error: { message: 'Item photo too large' } };
                uploadedPath = `${store.id}/${Date.now()}-${Math.random().toString(36).slice(2, 10)}.jpg`;
                const { error: uploadError } = await supabase!.storage.from('store-item-images').upload(uploadedPath, body, { contentType: 'image/jpeg', cacheControl: '31536000', upsert: false });
                if (uploadError) { uploadedPath = null; return { error: uploadError }; }
                imagePath = uploadedPath;
              }
              const nextValues = { ...values, image_path: imagePath };
              const saved = initial
                ? await supabase!.from('store_items').update(nextValues).eq('id', initial.id).eq('store_id', store.id)
                : await supabase!.from('store_items').insert({ ...nextValues, store_id: store.id, sort_order: items.length });
              if (saved.error && uploadedPath) { await supabase!.storage.from('store-item-images').remove([uploadedPath]); uploadedPath = null; }
              if (!saved.error && initial?.image_path && initial.image_path !== imagePath) await supabase!.storage.from('store-item-images').remove([initial.image_path]);
              return saved;
            }, initial ? `تعدّل ${values.name}` : `انضاف ${values.name}`);
            return result;
          }}
          onDeleteItem={async (item) => {
            if (!(await ask('حذف الصنف؟', `رح ينحذف «${item.name}» من قائمة المحل، وأي عرض مرتبط فيه رح ينحذف كمان.`, 'حذف الصنف'))) return;
            void run(`delete-item-${item.id}`, async () => {
              const deleted = await supabase!.from('store_items').delete().eq('id', item.id).eq('store_id', store.id);
              if (!deleted.error && item.image_path) await supabase!.storage.from('store-item-images').remove([item.image_path]);
              return deleted;
            }, 'انحذف الصنف');
          }} />
          : <StoreTab p={p} store={store} now={now} busy={busy} canWrite={canWrite} paused={pausedNow} ownerName={ownerName} email={email} profileComplete={ownerDetailsReady} phone={ownerPhone} profileLoaded={profileLoaded} onSignOut={onSignOut} onRedeemStoreInvite={redeemStoreInvite}
            onSaveStoreDetails={(area, openHour, closeHour) => run('store-details', () => supabase!.rpc('store_update_details', { p_store_id: store.id, p_area: area, p_open_hour: openHour, p_close_hour: closeHour }), 'انحفظ موقع المحل وساعات العمل')}
            onSaveDetails={async (nameValue, phoneValue) => {
              const name = nameValue.trim();
              if (name !== ownerName.trim()) {
                const saved = await run('owner-name', () => supabase!.from('profiles').update({ display_name: name }).eq('id', userId));
                if (!saved) return false;
                setOwnerName(name);
                writePersisted(profileCacheKey, name);
              }
              if (phoneValue !== ownerPhone) {
                const saved = await run('phone', () => supabase!.rpc('store_set_owner_phone', { p_store_id: store.id, p_phone: phoneValue }));
                if (!saved) return false;
              }
              toast('انحفظت بيانات صاحب المحل');
              return true;
            }}
            onPause={(kind) => void run('pause', () => supabase!.rpc('store_set_paused', { p_store_id: store.id, p_until: pauseUntil(kind) }), 'وقّفنا استقبال الطلبات. الزباين بيشوفوا المحل معلّق')}
            onResume={() => void run('pause', () => supabase!.rpc('store_set_paused', { p_store_id: store.id, p_until: null }), 'رجع المحل يستقبل طلبات')} />}
    </ScrollView>;
  }

  const tabs: { key: 'orders' | 'menu' | 'history' | 'store'; label: string; icon: AndroidSymbol; badge?: number }[] = [
    { key: 'orders', label: 'الطلبات', icon: 'receipt_long', badge: newCount }, { key: 'menu', label: 'القائمة', icon: 'restaurant_menu' }, { key: 'history', label: 'السجل', icon: 'history' }, { key: 'store', label: 'المحل', icon: 'storefront' },
  ];
  return <SafeAreaView style={{ flex: 1, backgroundColor: p.bg }}>
    {header}
    <View style={{ flex: 1 }}>{body}</View>
    <View style={{ ...rtl, flexDirection: 'row', borderTopWidth: 1, borderTopColor: p.border, backgroundColor: p.surface, paddingTop: 6, paddingBottom: 6 }}>
      {tabs.map((t) => { const on = activeTab === t.key; return <Pressable key={t.key} disabled={!ownerDetailsReady && t.key !== 'store'} onPress={() => setTab(t.key)} accessibilityRole="tab" accessibilityState={{ selected: on, disabled: !ownerDetailsReady && t.key !== 'store' }} accessibilityLabel={t.badge ? `${t.label}، ${t.badge} جديد` : t.label} style={{ flex: 1, alignItems: 'center', gap: 2, minHeight: 54, justifyContent: 'center', opacity: !ownerDetailsReady && t.key !== 'store' ? 0.45 : 1 }}>
        <View><Sym name={t.icon} size={24} color={on ? p.accent : p.muted} />{t.badge ? <View style={{ position: 'absolute', top: -6, right: -10, minWidth: 18, height: 18, borderRadius: 9, backgroundColor: p.danger, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 }}><Text style={{ color: '#FFFFFF', fontSize: 11, fontWeight: '900' }}>{t.badge}</Text></View> : null}</View>
        <Text style={{ color: on ? p.accent : p.muted, fontSize: 11.5, fontWeight: '800' }}>{t.label}</Text>
      </Pressable>; })}
    </View>
    {liveSheet?.kind === 'accept' ? <AcceptSheet p={p} order={liveSheet.order} busy={busy === `resp-${liveSheet.order.order_id}`} onClose={() => setSheet(null)}
      onAccept={(minutes, price) => void run(`resp-${liveSheet.order.order_id}`, () => supabase!.rpc('store_respond_order', { p_order_id: liveSheet.order.order_id, p_accept: true, p_prep_minutes: minutes, p_price_minor: price }), `قبلنا الطلب · جاهز بعد ${minutes} دقيقة`).then((ok) => { if (ok) setSheet(null); })} /> : null}
    {liveSheet?.kind === 'add' ? <AddItemSheet p={p} order={liveSheet.order} busy={busy === `add-${liveSheet.order.order_id}`} onClose={() => setSheet(null)}
      onAdd={(text, price) => void run(`add-${liveSheet.order.order_id}`, () => supabase!.rpc('store_add_order_item', { p_order_id: liveSheet.order.order_id, p_text: text, p_price_minor: price }), 'انضاف للطلب وبلّغنا الزبون والسائق والإدارة').then((ok) => { if (ok) setSheet(null); })} /> : null}
    {liveSheet?.kind === 'reject' ? <RejectSheet p={p} order={liveSheet.order} busy={busy === `resp-${liveSheet.order.order_id}`} onClose={() => setSheet(null)}
      onReject={(reason) => void run(`resp-${liveSheet.order.order_id}`, () => supabase!.rpc('store_respond_order', { p_order_id: liveSheet.order.order_id, p_accept: false, p_reason: reason }), 'رفضنا الطلب وانلغى. بلّغنا الزبون والإدارة').then((ok) => { if (ok) setSheet(null); })} /> : null}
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
function HistoryTab({ p, userId }: { p: Palette; userId: string }) {
  const historyCacheKey = cacheKey(userId, 'store-owner-history');
  const [rows, setRows] = useState<OOrder[]>([]);
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [more, setMore] = useState(false);
  const [failed, setFailed] = useState(false);
  const serverRowsLoaded = useRef(false);
  const [serverHistoryCurrent, setServerHistoryCurrent] = useState(false);
  const load = useCallback(async (before: string | null) => {
    if (!supabase) return;
    setLoading(true); setFailed(false);
    const { data, error } = await supabase.rpc('store_order_history', { p_before: before, p_limit: 60 });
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
  }, [historyCacheKey]);
  useEffect(() => {
    let alive = true;
    serverRowsLoaded.current = false;
    setServerHistoryCurrent(false);
    setRows([]); setUpdatedAt(null); setLoading(true); setFailed(false);
    void readPersisted<OOrder[]>(historyCacheKey, OWNER_DATA_TTL_MS).then((entry) => {
      const cached = freshCacheEntry(entry);
      if (!alive || !cached || serverRowsLoaded.current) return;
      setRows(cached.value); setUpdatedAt(cached.at); setMore(cached.value.length >= 60);
    });
    void load(null);
    return () => { alive = false; };
  }, [historyCacheKey, load]);
  const now = new Date();
  const todayRows = rows.filter((o) => dayKey(o.created_at) === dayKey(now.toISOString()));
  const weekRows = rows.filter((o) => Date.parse(o.created_at) > now.getTime() - 7 * 86400000);
  const sum = (list: HistoryRow[]) => list.filter(isSale).reduce((t, o) => t + (o.price_minor ?? 0), 0);
  const count = (list: HistoryRow[]) => list.filter(isSale).length;
  const days: { key: string; title: string; list: HistoryRow[] }[] = [];
  for (const o of rows) { const k = dayKey(o.created_at); const last = days[days.length - 1]; if (last && last.key === k) last.list.push(o); else days.push({ key: k, title: dayTitle(o.created_at, now), list: [o] }); }
  const tile = (title: string, list: HistoryRow[]) => <View style={{ flex: 1, backgroundColor: p.surface, borderRadius: 18, borderWidth: 1, borderColor: p.border, padding: 13, gap: 3 }}>
    <Text style={{ color: p.muted, fontSize: 12, fontWeight: '800', textAlign: 'right' }}>{title}</Text>
    <Text style={{ color: p.text, fontSize: 18, fontWeight: '900', textAlign: 'right' }}>{money.format(sum(list))} ل.س</Text>
    <Text style={{ color: p.muted, fontSize: 12, textAlign: 'right' }}>{count(list)} طلب مكتمل للمحل</Text>
  </View>;
  return <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 30 }}>
    {updatedAt ? <Text style={{ color: p.muted, fontSize: 11.5, textAlign: 'right' }}>{serverHistoryCurrent ? 'آخر تحديث للسجل' : 'سجل محفوظ'} · {new Date(updatedAt).toLocaleTimeString('ar', { hour: 'numeric', minute: '2-digit' })}</Text> : null}
    <View style={{ flexDirection: 'row', gap: 10 }}>{tile('اليوم', todayRows)}{tile('آخر 7 أيام', weekRows)}</View>
    {failed ? <Pressable onPress={() => void load(null)} accessibilityRole="button" style={{ padding: 14, borderRadius: 16, backgroundColor: p.surface, borderWidth: 1, borderColor: p.border }}><Text style={{ color: p.text, textAlign: 'center', fontWeight: '800' }}>ما قدرنا نحمّل السجل. اضغط لإعادة المحاولة</Text></Pressable> : null}
    {!loading && !failed && !rows.length ? <Text style={{ color: p.muted, fontSize: 14, textAlign: 'center', marginTop: 10 }}>ما في طلبات منتهية لسا. بتظهر هون بعد ما تخلص.</Text> : null}
    {days.map((day) => <View key={day.key} style={{ gap: 8 }}>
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
    {more && !loading ? <Pressable onPress={() => void load(rows[rows.length - 1].created_at)} accessibilityRole="button" style={{ minHeight: 48, borderRadius: 15, borderWidth: 1, borderColor: p.border, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: p.text, fontWeight: '900' }}>أقدم</Text></Pressable> : null}
  </ScrollView>;
}

// ---------------------------------------------------------------- orders
function OrdersTab({ p, orders, now, busy, paused, canWrite, onSheet, onReady }: { p: Palette; orders: OOrder[]; now: Date; busy: string | null; paused: boolean; canWrite: boolean; onSheet: (s: Sheet) => void; onReady: (o: OOrder) => void }) {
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

function OrderCard({ p, order, group, now, busy, canWrite, onSheet, onReady }: { p: Palette; order: OOrder; group: 'new' | 'preparing' | 'ready' | 'done'; now: Date; busy: string | null; canWrite: boolean; onSheet: (s: Sheet) => void; onReady: (o: OOrder) => void }) {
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
    {group === 'preparing' ? <Btn p={p} label="الطلب جاهز" disabled={!canWrite} busy={busy === `ready-${order.order_id}`} onPress={() => onReady(order)} /> : null}
    </>}
  </View>;
}
function StatusBadge({ p, group, order, cancelled, rejected }: { p: Palette; group: string; order: OOrder; cancelled: boolean; rejected: boolean }) {
  const [text, bg, fg] = cancelled ? ['ملغي', p.dangerBg, p.danger] : rejected ? ['مرفوض', p.dangerBg, p.danger] : group === 'new' ? ['جديد', p.accent, p.onAccent] : group === 'preparing' ? [`عم يتجهّز${order.prep_minutes ? ` · ${order.prep_minutes} د` : ''}`, p.goldBg, p.goldFg] : group === 'ready' ? ['جاهز', p.okBg, p.okFg] : ['خلص', p.raised, p.muted];
  return <View style={{ paddingHorizontal: 11, height: 28, borderRadius: 14, backgroundColor: bg, justifyContent: 'center' }}><Text style={{ color: fg, fontSize: 12.5, fontWeight: '900' }}>{text}</Text></View>;
}

function AcceptSheet({ p, order, busy, onClose, onAccept }: { p: Palette; order: OOrder; busy: boolean; onClose: () => void; onAccept: (minutes: number, price: number) => void }) {
  const [minutes, setMinutes] = useState(20); const [text, setText] = useState('');
  const price = parseAmount(text);
  const footer = <>
    <View style={{ ...rtl, flexDirection: 'row', justifyContent: 'space-between' }}>
      <Text style={{ color: p.muted, fontSize: 13.5 }}>السعر <Text style={{ color: p.text, fontWeight: '800' }}>{price !== null ? `${money.format(price)} ل.س` : '—'}</Text></Text>
      <Text style={{ color: p.muted, fontSize: 13.5 }}>جاهز بعد <Text style={{ color: p.text, fontWeight: '800' }}>{minutes} دقيقة</Text></Text>
    </View>
    <Btn p={p} label="قبول الطلب" disabled={price === null || price < 1} busy={busy} onPress={() => { if (price !== null) onAccept(minutes, price); }} />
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
function AddItemSheet({ p, order, busy, onClose, onAdd }: { p: Palette; order: OOrder; busy: boolean; onClose: () => void; onAdd: (text: string, price: number) => void }) {
  const [text, setText] = useState(''); const [priceText, setPriceText] = useState('');
  const price = parseAmount(priceText); const clean = text.trim();
  return <Sheet_ p={p} title={`إضافة للطلب #${order.order_id.slice(0, 6)}`} onClose={onClose}>
    <Text style={{ color: p.muted, fontSize: 12.5, lineHeight: 20, textAlign: 'right' }}>مثلاً كولا أو بطاطا زيادة. بتنضاف لنص الطلب، وسعر الطلب بيزيد، والزبون والسائق والإدارة بيشوفوها فوراً. ما بتقدر تضيف بعد ما السائق يدفع.</Text>
    <TextInput value={text} onChangeText={(v) => setText(v.slice(0, 60))} placeholder="اسم الصنف" placeholderTextColor={p.muted} accessibilityLabel="اسم الصنف" style={{ color: p.text, backgroundColor: p.bg, borderColor: p.border, borderWidth: 1, borderRadius: 15, paddingHorizontal: 14, minHeight: 52, textAlign: 'right', writingDirection: 'rtl', fontSize: 15 }} />
    <TextInput value={priceText} onChangeText={(v) => setPriceText(v.replace(/[^0-9٠-٩]/g, '').slice(0, 8))} keyboardType="number-pad" placeholder="سعرو" placeholderTextColor={p.muted} accessibilityLabel="سعر الصنف" style={{ color: p.accent, backgroundColor: p.bg, borderColor: p.border, borderWidth: 1, borderRadius: 15, paddingHorizontal: 14, minHeight: 56, textAlign: 'left', writingDirection: 'ltr', fontSize: 22, fontWeight: '900' }} />
    {price !== null && price > 10000000 ? <Text style={{ color: p.danger, fontSize: 12.5, textAlign: 'right' }}>سعر الصنف كبير كتير. الحد الأقصى 10,000,000 ل.س.</Text> : null}
    {order.price_minor !== null && price !== null ? <Text style={{ color: p.muted, fontSize: 13, textAlign: 'right' }}>سعر الطلب بيصير {money.format(order.price_minor + price)} ل.س</Text> : null}
    <Btn p={p} label="إضافة للطلب" disabled={clean.length < 2 || price === null || price < 1 || price > 10000000} busy={busy} onPress={() => { if (price !== null) onAdd(clean, price); }} />
  </Sheet_>;
}
function RejectSheet({ p, order, busy, onClose, onReject }: { p: Palette; order: OOrder; busy: boolean; onClose: () => void; onReject: (reason: string) => void }) {
  const [reason, setReason] = useState(REJECT_REASONS[0]); const [custom, setCustom] = useState('');
  const text = (custom.trim() || reason).slice(0, 200);
  return <Sheet_ p={p} title={`رفض الطلب #${order.order_id.slice(0, 6)}`} onClose={onClose}>
    <Text style={{ color: p.danger, fontSize: 13, lineHeight: 21, textAlign: 'right', fontWeight: '800' }}>الرفض بيلغي الطلب كامل، والزبون والإدارة بيشوفوا السبب. شو السبب؟</Text>
    <View style={{ ...rtl, flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{REJECT_REASONS.map((r) => <Chip key={r} p={p} label={r} on={!custom.trim() && reason === r} onPress={() => { setReason(r); setCustom(''); }} />)}</View>
    <TextInput value={custom} onChangeText={(v) => setCustom(v.slice(0, 200))} placeholder="سبب ثاني (اختياري)" placeholderTextColor={p.muted} accessibilityLabel="سبب الرفض" style={{ color: p.text, backgroundColor: p.bg, borderColor: p.border, borderWidth: 1, borderRadius: 15, paddingHorizontal: 14, minHeight: 50, textAlign: 'right', writingDirection: 'rtl', fontSize: 15 }} />
    <Btn p={p} tone="danger" label="رفض الطلب" busy={busy} onPress={() => onReject(text)} />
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
function MenuTab({ p, items, now, busy, canWrite, fixedPriceRequired, onToggle, onSaveItem, onDeleteItem }: { p: Palette; items: OItem[]; now: Date; busy: string | null; canWrite: boolean; fixedPriceRequired: boolean; onToggle: (item: OItem, available: boolean) => void; onSaveItem: (initial: OItem | null, values: ItemDraft, imageDraft: ShrunkPhoto | null, removeImage: boolean) => Promise<boolean>; onDeleteItem: (item: OItem) => void }) {
  const [editing, setEditing] = useState<OItem | null | undefined>(undefined);
  const asStoreItems: (StoreItem & { raw: OItem })[] = items.map((i) => ({ id: i.id, category: i.category, name: i.name, unit: i.unit, description: i.description, emoji: i.emoji, imageUri: i.image_path ? storeItemImageUrl(i.image_path) : null, sortOrder: i.sort_order, soldOutUntil: i.sold_out_until, fixedPriceMinor: i.fixed_price_minor, raw: i }));
  const groups = groupItems(asStoreItems) as { category: string; items: (StoreItem & { raw: OItem })[] }[];
  return <>
    <View>
      <Pressable disabled={!canWrite || !!busy} onPress={() => setEditing(null)} accessibilityRole="button" accessibilityLabel="إضافة صنف جديد" accessibilityState={{ disabled: !canWrite || !!busy }} style={{ minHeight: 48, alignSelf: 'flex-start', paddingHorizontal: 16, borderRadius: 15, backgroundColor: p.accent, justifyContent: 'center', opacity: !canWrite || busy ? 0.5 : 1 }}><Text style={{ color: p.onAccent, fontSize: 14, fontWeight: '900' }}>＋ إضافة صنف</Text></Pressable>
    </View>
    {!items.length ? <View style={{ alignItems: 'center', gap: 8, paddingVertical: 36 }}><Text style={{ fontSize: 44 }}>🍽️</Text><Text style={{ color: p.text, fontSize: 16, fontWeight: '900' }}>القائمة فاضية</Text><Text style={{ color: p.muted, fontSize: 13, lineHeight: 21, textAlign: 'center' }}>اضغط «＋ صنف» لتضيف أول صنف لمتجرك.</Text></View> : null}
    {groups.map((group) => <View key={group.category} style={{ gap: 2 }}>
      <Text style={{ color: p.text, fontSize: 15.5, fontWeight: '900', textAlign: 'right', marginTop: 8, marginBottom: 4 }}>{group.category}</Text>
      <View style={{ backgroundColor: p.surface, borderRadius: 18, borderWidth: 1, borderColor: p.border, overflow: 'hidden' }}>
        {group.items.map((item, index) => { const out = isSoldOut(item, now);
          return <View key={item.id} style={{ ...rtl, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 10, paddingVertical: 11, borderTopWidth: index ? 1 : 0, borderTopColor: p.border }}>
            <View style={{ width: 46, height: 46, borderRadius: 14, backgroundColor: p.raised, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', opacity: out ? 0.45 : 1 }}><Text style={{ fontSize: 25 }}>{item.emoji}</Text>{item.imageUri ? <OwnerItemPhoto key={item.imageUri} uri={item.imageUri} /> : null}</View>
            <View style={{ flex: 1, minWidth: 0 }}><Text numberOfLines={1} style={{ color: out ? p.muted : p.text, fontSize: 14, fontWeight: '800', textAlign: 'right' }}>{item.name}</Text><Text numberOfLines={1} style={{ color: out ? p.danger : p.muted, fontSize: 11, fontWeight: out ? '800' : '400', textAlign: 'right' }}>{out ? 'مخفي' : item.fixedPriceMinor ? `${item.unit} · ${money.format(item.fixedPriceMinor)} ل.س` : item.unit}</Text></View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}>
              <View style={{ width: 52, height: 40, alignItems: 'center', justifyContent: 'center' }}><Switch value={!out} disabled={!canWrite || busy === `item-${item.id}`} onValueChange={(next) => onToggle(item.raw, next)} accessibilityLabel={`${item.name}: ${out ? 'مخفي' : 'متوفر'}`} trackColor={{ true: p.accent, false: p.border }} /></View>
              <Pressable disabled={!canWrite || !!busy} onPress={() => setEditing(item.raw)} accessibilityRole="button" accessibilityLabel={`تعديل ${item.name}`} style={{ width: 40, height: 40, borderRadius: 11, backgroundColor: p.raised, alignItems: 'center', justifyContent: 'center', opacity: !canWrite || busy ? 0.45 : 1 }}><Sym name="edit" size={17} color={p.accent} /></Pressable>
              <Pressable disabled={!canWrite || !!busy} onPress={() => onDeleteItem(item.raw)} accessibilityRole="button" accessibilityLabel={`حذف ${item.name}`} style={{ width: 40, height: 40, borderRadius: 11, backgroundColor: p.dangerBg, alignItems: 'center', justifyContent: 'center', opacity: !canWrite || busy ? 0.45 : 1 }}><Sym name="delete" size={17} color={p.danger} /></Pressable>
            </View>
          </View>; })}
      </View>
    </View>)}
    {editing !== undefined ? <OwnerItemSheet key={editing?.id ?? 'new-item'} p={p} busy={!!busy} fixedPriceRequired={fixedPriceRequired} initial={editing} categories={[...new Set(items.map((item) => item.category))]} onClose={() => setEditing(undefined)} onSave={(values, imageDraft, removeImage) => { void onSaveItem(editing, values, imageDraft, removeImage).then((saved) => { if (saved) setEditing(undefined); }); }} /> : null}
  </>;
}

const OWNER_ITEM_UNITS = ['كيلو', 'غرام', 'حبة', 'عبوة', 'كيس', 'ربطة', 'صحن', 'وجبة', 'سندويشة', 'لتر', 'قطعة', 'علبة', 'باكيت', 'قارورة', 'صندوق', 'زوج', 'دستة', 'كوب', 'نفر', 'فروج'];
function OwnerItemSheet({ p, busy, fixedPriceRequired, initial, categories, onSave, onClose }: { p: Palette; busy: boolean; fixedPriceRequired: boolean; initial: OItem | null; categories: string[]; onSave: (values: ItemDraft, imageDraft: ShrunkPhoto | null, removeImage: boolean) => void; onClose: () => void }) {
  const toast = useAppToast();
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
    <Btn p={p} label={initial ? 'حفظ التعديلات' : 'إضافة الصنف'} disabled={!valid} busy={busy || pickingImage} onPress={() => onSave({ category: category.trim(), name: name.trim(), unit: unit.trim(), description: description.trim() || null, emoji: emoji.trim() || '🛒', fixed_price_minor: priceText.trim() ? price : null }, imageDraft, removeImage)} />
  </Sheet_>;
}

// ---------------------------------------------------------------- the store
// The shop is pinned once. Every order from this shop reuses the pin: it sets the delivery fee for the customer and shows
// the driver where to go.
function StorePinCard({ p, storeId, canWrite, onSaved }: { p: Palette; storeId: string; canWrite: boolean; onSaved: () => void }) {
  const [pin, setPin] = useState<LatLng | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState('');
  useEffect(() => {
    if (!supabase) return;
    let active = true;
    void supabase.from('stores').select('latitude,longitude').eq('id', storeId).maybeSingle().then(({ data, error }) => {
      if (!active) return;
      setPin(!error && data ? toLatLng(data.latitude, data.longitude) : null);
      setLoaded(true);
    });
    return () => { active = false; };
  }, [storeId]);
  const save = async (point: LatLng) => {
    if (!supabase) return;
    const { error } = await supabase.rpc('store_set_location', { p_store_id: storeId, p_latitude: point.latitude, p_longitude: point.longitude });
    if (error) { setMessage(error.message.includes('outside the delivery area') ? 'الدبوس برا منطقة التوصيل (دمشق وريفها). حركه لمكان محلك.' : 'ما انحفظ الموقع. تأكد من الاتصال وجرب مرة ثانية.'); return; }
    setPin(point); setOpen(false); setMessage('انحفظ موقع المحل ✅'); onSaved();
  };
  return <View style={{ backgroundColor: loaded && !pin ? p.goldBg : p.surface, borderRadius: 22, borderWidth: 1, borderColor: loaded && !pin ? p.goldFg : p.border, padding: 16, gap: 10 }}>
    <Text style={{ color: loaded && !pin ? p.goldFg : p.text, fontSize: 15, fontWeight: '900', textAlign: 'right' }}>{pin ? '🗺️ موقع المحل على الخريطة' : '📍 حدد موقع المحل على الخريطة'}</Text>
    <Text style={{ color: p.muted, fontSize: 12.5, lineHeight: 20, textAlign: 'right' }}>{pin ? 'محفوظ. كل طلب بيستخدم هالموقع لحساب سعر التوصيل وتوصيل السائق لعندك.' : 'مرة وحدة بس. بدونه الإدارة لازم تسعّر كل طلب بإيدها وبيتأخر وصول الطلب للسائقين.'}</Text>
    {message ? <Text style={{ color: p.muted, fontSize: 12.5, fontWeight: '800', textAlign: 'right' }}>{message}</Text> : null}
    <Btn p={p} tone={pin ? 'quiet' : undefined} label={pin ? 'تغيير موقع المحل' : 'حدد موقع المحل'} disabled={!canWrite || !loaded} onPress={() => setOpen(true)} />
    <PinPicker visible={open} kind="store" title="وين محلك؟" hint="حرّك الخريطة حتى يصير الدبوس عند باب المحل بالضبط." initial={pin} colors={{ bg: p.bg, surface: p.surface, text: p.text, muted: p.muted, border: p.border, accent: p.accent, onAccent: p.onAccent }} onClose={() => setOpen(false)} onConfirm={save} />
  </View>;
}

function StoreTab({ p, store, now, busy, canWrite, paused, ownerName, email, profileComplete, phone, profileLoaded, onSaveDetails, onSaveStoreDetails, onPause, onResume, onSignOut, onRedeemStoreInvite }: { p: Palette; store: OStore; now: Date; busy: string | null; canWrite: boolean; paused: boolean; ownerName: string; email: string; profileComplete: boolean; phone: string; profileLoaded: boolean; onSaveDetails: (name: string, phone: string) => PromiseLike<boolean>; onSaveStoreDetails: (area: string, openHour: number, closeHour: number) => PromiseLike<boolean>; onPause: (kind: 'hour' | 'tomorrow') => void; onResume: () => void; onSignOut: () => void; onRedeemStoreInvite: (code: string) => Promise<boolean> }) {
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
      {!profileComplete ? null : paused ? <Btn p={p} label="رجّع استقبال الطلبات" disabled={!canWrite} busy={busy === 'pause'} onPress={onResume} />
        : <View style={{ flexDirection: 'row', gap: 10 }}><Btn p={p} flex tone="quiet" label="وقّف ساعة" disabled={!canWrite} busy={busy === 'pause'} onPress={() => void confirmPause('hour')} /><Btn p={p} flex tone="quiet" label="وقّف لبكرا الصبح" disabled={!canWrite} busy={busy === 'pause'} onPress={() => void confirmPause('tomorrow')} /></View>}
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
    <StorePinCard p={p} storeId={store.id} canWrite={canWrite} onSaved={() => undefined} />
    {showInviteForm ? <View style={{ backgroundColor: p.surface, borderRadius: 20, borderWidth: 1, borderColor: p.border, padding: 14, gap: 10 }}>
      <View style={{ ...rtl, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Pressable onPress={() => { setShowInviteForm(false); setInviteCode(''); }} accessibilityRole="button" accessibilityLabel="إغلاق ربط محل آخر" style={{ width: 36, height: 36, borderRadius: 12, backgroundColor: p.raised, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: p.muted, fontSize: 20, fontWeight: '900' }}>×</Text></Pressable>
        <Text style={{ color: p.text, fontSize: 15, fontWeight: '900', textAlign: 'right' }}>ربط محل آخر</Text>
      </View>
      <Text style={{ color: p.muted, fontSize: 12.5, lineHeight: 19, textAlign: 'right' }}>أدخل رمز الدعوة الذي أعطتك إياه الإدارة لربط المحل بنفس حسابك.</Text>
      <TextInput value={inviteCode} onChangeText={(value) => setInviteCode(value.replace(/[^0-9a-z]/gi, '').toUpperCase().slice(0, 12))} maxLength={12} autoCapitalize="characters" autoCorrect={false} placeholder="رمز الدعوة" placeholderTextColor={p.muted} accessibilityLabel="رمز دعوة المحل" style={{ color: p.text, backgroundColor: p.bg, borderColor: p.border, borderWidth: 1, borderRadius: 15, paddingHorizontal: 14, minHeight: 50, textAlign: 'center', writingDirection: 'ltr', letterSpacing: 2, fontSize: 17, fontWeight: '900' }} />
      <Btn p={p} label="ربط محل جديد" disabled={!canWrite || inviteCode.length < 6} busy={busy === 'store-invite'} onPress={() => void onRedeemStoreInvite(inviteCode).then((linked) => { if (linked) { setInviteCode(''); setShowInviteForm(false); } })} />
    </View> : <Btn p={p} tone="quiet" label="＋ ربط محل جديد" onPress={() => setShowInviteForm(true)} />}
    <View style={{ backgroundColor: p.surface, borderRadius: 20, borderWidth: 1, borderColor: profileComplete ? p.border : p.goldFg, padding: 14, gap: 10 }}>
      <View style={{ ...rtl, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <View style={{ flex: 1, gap: 3 }}><Text style={{ color: p.text, fontSize: 15, fontWeight: '900', textAlign: 'right' }}>بيانات صاحب المحل</Text>{!profileComplete ? <Text style={{ color: p.goldFg, fontSize: 11.5, textAlign: 'right' }}>الاسم والإيميل والجوال مطلوبين لاستقبال الطلبات</Text> : null}</View>
        <Pressable disabled={!profileLoaded || !canWrite} onPress={() => setEditingDetails(true)} accessibilityRole="button" accessibilityLabel="تعديل بيانات صاحب المحل" style={{ minHeight: 38, paddingHorizontal: 14, borderRadius: 12, borderWidth: 1, borderColor: p.accent, alignItems: 'center', justifyContent: 'center', opacity: profileLoaded && canWrite ? 1 : 0.5 }}><Text style={{ color: p.accent, fontSize: 13, fontWeight: '900' }}>تعديل ✎</Text></Pressable>
      </View>
      <View style={{ gap: 8 }}>
        {[[ 'الاسم', ownerName || 'غير مضاف' ], [ 'الإيميل', email || 'غير مضاف' ], [ 'رقم الجوال', phone || 'غير مضاف' ]].map(([label, value], index) => <View key={label} style={{ ...rtl, flexDirection: 'row', alignItems: 'center', gap: 10, paddingTop: index ? 8 : 2, borderTopWidth: index ? 1 : 0, borderTopColor: p.border }}>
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
      <Btn p={p} label="حفظ البيانات" disabled={nameText.trim().length < 2 || !email.trim() || !/^\d{10}$/.test(phoneText)} busy={busy === 'owner-name' || busy === 'phone'} onPress={() => void onSaveDetails(nameText, phoneText).then((saved) => { if (saved) setEditingDetails(false); })} />
    </Sheet_> : null}
    {editingStoreDetails ? <Sheet_ p={p} title="تعديل بيانات المحل" onClose={() => setEditingStoreDetails(false)}>
      <Text style={{ color: p.muted, fontSize: 12, textAlign: 'right' }}>عدّل المنطقة وساعات الدوام الظاهرة للزبائن.</Text>
      <Text style={{ color: p.muted, fontSize: 12, fontWeight: '800', textAlign: 'right' }}>موقع المحل / المنطقة</Text>
      <TextInput value={areaText} onChangeText={(value) => setAreaText(value.slice(0, 80))} maxLength={80} autoCapitalize="sentences" placeholder="مثال: شارع العام · ريف دمشق" placeholderTextColor={p.muted} accessibilityLabel="موقع المحل أو المنطقة" style={{ color: p.text, backgroundColor: p.bg, borderColor: p.border, borderWidth: 1, borderRadius: 15, paddingHorizontal: 14, minHeight: 52, textAlign: 'right', fontSize: 15, fontWeight: '700' }} />
      <OwnerHourStepper p={p} label="يفتح" value={openHour} onChange={setOpenHour} />
      <OwnerHourStepper p={p} label="يسكّر" value={closeHour} onChange={setCloseHour} />
      <Text style={{ color: p.muted, fontSize: 12, lineHeight: 18, textAlign: 'right' }}>الدوام بتوقيت دمشق. اختيار نفس ساعة الفتح والإغلاق يعني المحل مفتوح طول اليوم.</Text>
      <Btn p={p} label="حفظ بيانات المحل" disabled={!areaText.trim() || areaText.trim().length > 80} busy={busy === 'store-details'} onPress={() => void onSaveStoreDetails(areaText.trim(), openHour, closeHour).then((saved) => { if (saved) setEditingStoreDetails(false); })} />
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
