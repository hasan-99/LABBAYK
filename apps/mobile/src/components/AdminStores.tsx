import { createContext, useCallback, useContext, useEffect, useState, type ComponentType, type ReactNode } from 'react';
import { keyboardReveal, revealFocusedField } from '@/lib/keyboard-reveal';
import { confirmDialog } from '@/components/ConfirmDialog';
import { Image } from 'expo-image';
import { shrinkPhoto, type ShrunkPhoto } from '@/lib/image-compress';
import { launchPhotoPicker } from '@/lib/photo-picker';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, Switch, TextInput, View } from 'react-native';
import { Modal } from '@/components/TrackedModal';
import { SymbolView } from 'expo-symbols';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { sfName, type MappedSymbol } from '@/lib/sf-symbols';
import { AppText as Text } from '@/components/AppText';
import { useAppToast } from '@/components/Toast';
import { ANNOUNCEMENT_BODY_MAX, ANNOUNCEMENT_TITLE_MAX, loadOverview as loadAnnouncementOverview, refusalText as announcementRefusal, send as sendAnnouncement } from '@/components/AdminAnnouncement';
import { supabase } from '@/lib/supabase';
import { isSchemaError } from '@/lib/postgrest-errors';
import { OnScrollEnd } from '@/lib/scroll-end';
import { storeItemImageUrl } from '@/lib/stores-data';
import { permissionRefusal } from '@/lib/admin-access';
import { HOUR_OPTIONS, MAX_FIXED_PRICE, STORE_ICONS, STORE_KINDS, STORE_TONES, STORE_TONE_COLORS, amountLabel, formatHour, hoursLabel, isFixedMenuStore, isPaused, isSoldOut, kindLabel, localItemImage, parseAmount, pauseEndLabel, pauseUntil, untilLabel, type StoreIcon, type StoreKind, type StoreTone } from '@/lib/stores';
import { amountFieldText, oldPoundsText, poundsField } from '@/lib/money';

// Admin: manage partner stores, items and offers from the phone (the «المتاجر» admin tab). The list is for
// browsing only; showing, hiding and deleting a store happen on its page («معلومات / الأصناف / العروض»), where
// each part of the store's details opens in its own sheet. Everything writes straight to Supabase (RLS: admins only).
// A store has no owner account: the administrators run it (details, items and their photos, «خلص», pausing orders).

export type Palette = { bg: string; surface: string; raised: string; border: string; text: string; muted: string; accent: string; onAccent: string; danger: string; dangerBg: string; goldBg: string; goldFg: string; okBg: string; okFg: string; scrim: string; sheet: string };
export const palettes: Record<'dark' | 'light', Palette> = {
  dark: { bg: '#0B1411', surface: '#142119', raised: '#1B2C21', border: '#2C4034', text: '#F3F7F3', muted: '#A9B9B0', accent: '#B7FF30', onAccent: '#0B1411', danger: '#FF8A8A', dangerBg: '#2A1C1D', goldBg: '#3A2D18', goldFg: '#F0CC83', okBg: 'rgba(82,213,160,0.16)', okFg: '#52D5A0', scrim: 'rgba(5,12,8,0.66)', sheet: '#18241F' },
  light: { bg: '#F4F8F1', surface: '#FFFFFF', raised: '#EFF5E8', border: '#DCE4D8', text: '#20241F', muted: '#5D645B', accent: '#287A55', onAccent: '#FFFFFF', danger: '#B42318', dangerBg: '#FBE9E7', goldBg: '#FFF1D6', goldFg: '#8A5A00', okBg: '#E0F4EA', okFg: '#1B6B47', scrim: 'rgba(20,30,24,0.45)', sheet: '#FFFFFF' },
};

type AStore = { id: string; name: string; kind: StoreKind; area: string; open_hour: number; close_hour: number; tags: string[]; icon: StoreIcon; tone: StoreTone; logo_path: string | null; cover_path?: string | null; paused_until?: string | null; visible: boolean; sort_order: number };
export type AItem = { id: string; store_id: string; category: string; name: string; unit: string; description: string | null; emoji: string; sort_order: number; fixed_price_minor: number | null; offer_price_minor?: number | null; image_path?: string | null; sold_out_until?: string | null };
type AOffer = { id: string; store_id: string; item_id: string; need: number; reward: string; emoji: string; ends_at: string | null; active: boolean };
type Write = PromiseLike<{ error: { message: string } | null }>;
// switches being saved right now (a second tap on the same one waits for the first)
const pendingQuick = new Set<string>();
// «خلص» has no end date: the item stays off the menu until an administrator switches it back on
const soldOutForever = () => new Date(Date.now() + 100 * 365 * 86400000).toISOString();

const DURATIONS: { key: string; label: string; days: number | null }[] = [
  { key: 'none', label: 'بدون تاريخ', days: null }, { key: '3', label: '3 أيام', days: 3 }, { key: '7', label: 'أسبوع', days: 7 }, { key: '14', label: 'أسبوعين', days: 14 }, { key: '30', label: 'شهر', days: 30 },
];
const endsIn = (days: number | null) => (days ? new Date(Date.now() + days * 86400000).toISOString() : null);
const isEnded = (endsAt: string | null) => !!endsAt && Date.parse(endsAt) <= Date.parse(new Date().toISOString());
const ICON_SYMBOL: Record<StoreIcon, MappedSymbol> = { storefront: 'storefront', restaurant: 'restaurant', bakery_dining: 'bakery_dining', shopping_cart: 'shopping_cart', local_cafe: 'local_cafe', icecream: 'icecream' };

export function Sym({ name, size = 18, color }: { name: MappedSymbol; size?: number; color: string }) {
  return <SymbolView name={{ ios: sfName(name), android: name, web: name }} tintColor={color} size={size} />;
}
const ask = (title: string, message: string, label: string) => confirmDialog(title, message, label, { danger: true });
export const rtl = { direction: 'rtl' } as const;
const logoUrl = (path: string | null) => (path && supabase ? supabase.storage.from('store-logos').getPublicUrl(path).data.publicUrl : null);
const coverUrl = (path: string | null | undefined) => (path && supabase ? supabase.storage.from('store-covers').getPublicUrl(path).data.publicUrl : null);
type LogoChange = { draft: { uri: string; mimeType: string; extension: string } | null; remove: boolean };

// The overview (stores with their item counts, offers, phones) is one load; a store's items are loaded
// only when that store is opened, instead of every item of every store at once.
async function fetchAll() {
  if (!supabase) return null;
  const storeColumns = (columns: string) => supabase!.from('stores').select(columns).order('sort_order').order('created_at');
  const base = 'id,name,kind,area,open_hour,close_hour,tags,icon,tone,logo_path,visible,sort_order';
  const [s, o, ct] = await Promise.all([
    (async () => {
      // the item count comes counted by the server, not as the items themselves
      // The cover column comes with a newer database: without it the cover field is hidden.
      // So does the pause column: without it the pause card is hidden.
      const lists = [`${base},paused_until,cover_path,store_items(count)`, `${base},cover_path,store_items(count)`, `${base},store_items(count)`, base, base.replace('logo_path,', '')];
      let result = await storeColumns(lists[0]);
      // Only a missing column moves on to a shorter list. A lost connection is a failure, not an older database
      // (it used to hide the pause card and the «خلص» switches until the next load).
      for (let index = 1; index < lists.length && result.error && isSchemaError(result.error); index += 1) result = await storeColumns(lists[index]);
      return result;
    })(),
    supabase.from('store_offers').select('id,store_id,item_id,need,reward,emoji,ends_at,active').order('created_at', { ascending: false }),
    // Store phone numbers (administrators only); older databases lack the table, then the phone field is hidden.
    supabase.from('store_contacts').select('store_id,phone'),
  ]);
  if (s.error || o.error) return null;
  const rows = (s.data ?? []) as unknown as (AStore & { store_items?: { count: number }[] })[];
  const itemCounts: Record<string, number | null> = Object.fromEntries(rows.map((row) => [row.id, Array.isArray(row.store_items) ? row.store_items[0]?.count ?? 0 : null]));
  const stores = rows.map(({ store_items: _counted, ...store }) => store as AStore);
  const contacts: Record<string, string> = ct.error ? {} : Object.fromEntries((ct.data ?? []).map((r) => [r.store_id, r.phone]));
  const coversSupported = rows.some((row) => 'cover_path' in row) || (rows.length === 0 && !s.error);
  const pauseSupported = rows.some((row) => 'paused_until' in row);
  return { stores, itemCounts, offers: o.data as unknown as AOffer[], contacts, contactsSupported: !ct.error, coversSupported, pauseSupported };
}
let offerPriceSupported: boolean | null = null;
async function fetchStoreItems(storeId: string): Promise<AItem[] | null> {
  if (!supabase) return null;
  const columns = 'id,store_id,category,name,unit,description,emoji,sort_order,fixed_price_minor';
  const read = (list: string) => supabase!.from('store_items').select(list).eq('store_id', storeId).order('sort_order').order('created_at');
  // The photo and «خلص» columns come with a newer database: without them those two controls are hidden.
  // The offer price comes with a newer database again: without it the «سعر العرض» field is hidden.
  let result = offerPriceSupported === false ? await read(`${columns},image_path,sold_out_until`) : await read(`${columns},image_path,sold_out_until,offer_price_minor`);
  if (result.error && isSchemaError(result.error) && offerPriceSupported !== false) { offerPriceSupported = false; result = await read(`${columns},image_path,sold_out_until`); }
  else if (!result.error && offerPriceSupported === null) offerPriceSupported = true;
  if (result.error && isSchemaError(result.error)) result = await read(columns);
  return result.error ? null : (result.data as unknown as AItem[]);
}
/** Only the three numbers of the «المزيد» card: no items. */
async function fetchCounts() {
  if (!supabase) return null;
  const [s, o] = await Promise.all([
    supabase.from('stores').select('visible'),
    supabase.from('store_offers').select('active,ends_at').eq('active', true),
  ]);
  if (s.error || o.error) return null;
  return { stores: s.data.length, hidden: s.data.filter((row) => !row.visible).length, offers: o.data.filter((row) => !isEnded(row.ends_at)).length };
}

// ---------------------------------------------------------------------------------------------
// «المزيد» card: counts + the button that opens the stores page.
const ITEMS_STEP = 60;
export function AdminStoresCard({ theme, onOpen, refreshKey = 0 }: { theme: 'dark' | 'light'; onOpen: () => void; refreshKey?: number }) {
  const p = palettes[theme];
  const [counts, setCounts] = useState<{ stores: number; offers: number; hidden: number } | null>(null);
  useEffect(() => {
    let live = true;
    void fetchCounts().then((next) => { if (live && next) setCounts(next); });
    return () => { live = false; };
  }, [refreshKey]);
  const stat = (value: number | null, label: string) => <View style={{ flex: 1, alignItems: 'center', gap: 2, paddingVertical: 10, borderRadius: 14, backgroundColor: p.raised }}><Text style={{ color: p.text, fontSize: 22, fontWeight: '900' }}>{value ?? '—'}</Text><Text style={{ color: p.muted, fontSize: 11.5 }}>{label}</Text></View>;
  return <View style={{ ...rtl, gap: 12, padding: 14, borderRadius: 20, borderWidth: 1, borderColor: p.accent, backgroundColor: p.surface }}>
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <View style={{ width: 40, height: 40, borderRadius: 13, backgroundColor: p.raised, alignItems: 'center', justifyContent: 'center' }}><Sym name="storefront" color={p.accent} size={20} /></View>
      <View style={{ flex: 1 }}><Text style={{ color: p.text, fontSize: 15.5, fontWeight: '900' }}>المتاجر والعروض</Text><Text style={{ color: p.muted, fontSize: 12, marginTop: 2 }}>المحلات اللي بتظهر للزبائن وعروضها</Text></View><View style={{ paddingHorizontal: 9, paddingVertical: 3, borderRadius: 8, backgroundColor: '#1C2F3A' }}><Text style={{ color: '#80CAFF', fontSize: 11, fontWeight: '900' }}>جديد</Text></View>
    </View>
    <View style={{ flexDirection: 'row', gap: 8 }}>{stat(counts?.stores ?? null, 'محلات')}{stat(counts?.offers ?? null, 'عروض فعّالة')}{stat(counts?.hidden ?? null, 'مخفية')}</View>
    <Pressable onPress={onOpen} accessibilityRole="button" accessibilityLabel="إدارة المتاجر" style={{ minHeight: 50, borderRadius: 15, backgroundColor: p.accent, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: p.onAccent, fontSize: 15, fontWeight: '900' }}>إدارة المتاجر ‹</Text></Pressable>
  </View>;
}

// ---------------------------------------------------------------------------------------------
type ShellProps = { title: string; subtitle: string; /** lift the focused field above the keyboard */ keyboard?: boolean; headerActionLeft?: boolean; headerAction?: ReactNode; onBack?: () => void; actions?: ReactNode; onRefresh?: () => void; refreshing?: boolean; children: ReactNode };
type PageView = { kind: 'list' } | { kind: 'store'; id: string | null; tab: 'info' | 'items' | 'offers' };
type Sheet = { kind: 'item'; id: string | null } | { kind: 'offer'; id: string | null } | null;

export function AdminStoresPage({ theme, Shell, canEdit = true, canAnnounce = true, onBack, onDetail, onChanged }: { theme: 'dark' | 'light'; Shell: ComponentType<ShellProps>; /** false: no «tell the customers?» after an offer price (announcements need their own permission) */ canAnnounce?: boolean; /** false: the admin may only hide or pause a shop and mark an item «خلص»; nothing is added, changed or deleted */ canEdit?: boolean; onBack?: () => void; onDetail?: (open: boolean, close?: () => void) => void; onChanged?: () => void }) {
  const p = palettes[theme];
  const toast = useAppToast();
  const [data, setData] = useState<{ stores: AStore[]; itemCounts: Record<string, number | null>; offers: AOffer[]; contacts: Record<string, string>; contactsSupported: boolean; coversSupported: boolean; pauseSupported: boolean } | null>(null);
  // items of the stores opened so far (loaded when a store page opens)
  const [itemsByStore, setItemsByStore] = useState<Record<string, AItem[]>>({});
  const [itemsFailed, setItemsFailed] = useState<string | null>(null);
  // A store with hundreds of items: draw 60 rows, then 60 more each time the admin scrolls near the end.
  const [itemsShown, setItemsShown] = useState<{ id: string; count: number }>({ id: '', count: ITEMS_STEP });
  const [failed, setFailed] = useState(false);
  const [view, setView] = useState<PageView>({ kind: 'list' });
  const [sheet, setSheet] = useState<Sheet>(null);
  const [infoPart, setInfoPart] = useState<StorePart | null>(null);
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const openStoreId = view.kind === 'store' ? view.id : null;
  // A store page hides the admin tab bar (it has its own back button).
  useEffect(() => { onDetail?.(view.kind === 'store', () => setView({ kind: 'list' })); }, [view.kind, onDetail]);
  const loadItems = useCallback(async (storeId: string) => {
    const rows = await fetchStoreItems(storeId);
    if (rows) { setItemsByStore((current) => ({ ...current, [storeId]: rows })); setItemsFailed((current) => (current === storeId ? null : current)); }
    else setItemsFailed(storeId);
  }, []);
  const load = useCallback(async () => {
    const [all] = await Promise.all([fetchAll(), openStoreId ? loadItems(openStoreId) : undefined]);
    if (all) { setData(all); setFailed(false); } else setFailed(true);
  }, [loadItems, openStoreId]);
  useEffect(() => { void Promise.resolve().then(load); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // a store's items load when its page opens (and again on return, in the background)
  useEffect(() => { if (openStoreId) void Promise.resolve().then(() => loadItems(openStoreId)); }, [loadItems, openStoreId]);
  const refresh = async () => { setRefreshing(true); await load(); setRefreshing(false); };

  // A sheet covers the page, and the toast with it: a failed save is also written inside the open sheet.
  const [sheetError, setSheetError] = useState<{ key: string; text: string }>({ key: '', text: '' });
  const sheetKey = sheet ? `${sheet.kind}-${sheet.id ?? 'new'}` : infoPart ? `info-${infoPart}` : '';
  // After an offer price is saved: «tell the customers?». Only where the announcements feature exists.
  const [offerNotice, setOfferNotice] = useState<{ store: string; customers: number } | null>(null);
  const askOfferNotice = async (storeName: string) => {
    const loaded = await loadAnnouncementOverview();
    if (loaded.kind === 'ready' && loaded.overview.customers > 0) setOfferNotice({ store: storeName, customers: loaded.overview.customers });
  };
  const run = async (action: () => Write, ok: string, after?: () => void) => {
    if (busy) return false; setBusy(true); setSheetError({ key: '', text: '' });
    try {
      const { error } = await Promise.resolve(action()).then((result) => result, () => ({ error: { message: 'network' } }));
      if (error) { const text = permissionRefusal(error) || 'ما انحفظ. تأكد من الاتصال وصلاحية المدير.'; toast(text); setSheetError({ key: sheetKey, text }); return false; }
      toast(ok); onChanged?.(); await load(); after?.(); return true;
    } finally { setBusy(false); }
  };
  // A switch flips at once and goes back if saving fails. Nothing else on the page waits for it, and nothing is reloaded.
  const quick = async (key: string, apply: () => void, undo: () => void, action: () => Write, ok: string) => {
    if (pendingQuick.has(key)) return;
    pendingQuick.add(key); apply();
    const { error } = await Promise.resolve(action()).then((result) => result, () => ({ error: { message: 'network' } }));
    pendingQuick.delete(key);
    if (error) { undo(); toast(permissionRefusal(error) || 'ما انحفظ. تأكد من الاتصال وصلاحية المدير.'); return; }
    toast(ok); onChanged?.();
  };
  const patchStore = (id: string, patch: Partial<AStore>) => setData((current) => current && { ...current, stores: current.stores.map((row) => row.id === id ? { ...row, ...patch } : row) });
  const patchItem = (storeId: string, id: string, patch: Partial<AItem>) => setItemsByStore((current) => current[storeId] ? { ...current, [storeId]: current[storeId].map((row) => row.id === id ? { ...row, ...patch } : row) } : current);
  const del = async (title: string, message: string, action: () => Write, ok: string, after?: () => void) => { if (await ask(title, message, 'حذف')) await run(action, ok, after); };

  const backBtn = (onPress: () => void) => <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel="رجوع" style={{ width: 44, height: 44, borderRadius: 14, borderWidth: 1, borderColor: p.border, backgroundColor: p.surface, alignItems: 'center', justifyContent: 'center' }}><Sym name="arrow_forward" color={p.text} /></Pressable>;
  const addBtn = (label: string, onPress: () => void) => <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} hitSlop={4} style={{ width: 42, height: 42, borderRadius: 14, borderWidth: 1, borderColor: p.border, backgroundColor: p.surface, alignItems: 'center', justifyContent: 'center' }}><Sym name="add" color={p.text} /></Pressable>;
  const listHeader = onBack ? { headerActionLeft: true, headerAction: backBtn(onBack) } : canEdit ? { headerAction: addBtn('إضافة محل', () => setView({ kind: 'store', id: null, tab: 'info' })) } : {};
  const bigBtn = (label: string, onPress: () => void, disabled = false) => <Pressable disabled={disabled || busy} onPress={onPress} accessibilityRole="button" style={{ minHeight: 54, borderRadius: 18, backgroundColor: p.accent, alignItems: 'center', justifyContent: 'center', opacity: disabled || busy ? 0.45 : 1 }}>{busy ? <ActivityIndicator color={p.onAccent} /> : <Text style={{ color: p.onAccent, fontSize: 16, fontWeight: '900' }}>{label}</Text>}</Pressable>;
  const outlineAdd = (label: string, onPress: () => void) => <Pressable disabled={busy} onPress={onPress} accessibilityRole="button" style={({ pressed }) => ({ ...rtl, flexDirection: 'row', gap: 7, minHeight: 50, borderRadius: 16, borderWidth: 1, borderColor: p.border, backgroundColor: p.surface, alignItems: 'center', justifyContent: 'center', opacity: busy ? 0.5 : pressed ? 0.75 : 1 })}><Sym name="add" size={19} color={p.text} /><Text style={{ color: p.text, fontSize: 15, fontWeight: '900' }}>{label}</Text></Pressable>;
  const chip = (label: string, tone: 'ok' | 'gold' | 'mute') => <View style={{ paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10, backgroundColor: tone === 'ok' ? p.okBg : tone === 'gold' ? p.goldBg : p.raised }}><Text style={{ color: tone === 'ok' ? p.okFg : tone === 'gold' ? p.goldFg : p.muted, fontSize: 11.5, fontWeight: '800' }}>{label}</Text></View>;
  const box = { borderRadius: 19, borderWidth: 1, borderColor: p.border, backgroundColor: p.surface, overflow: 'hidden' } as const;
  const tile = (emoji: string, color?: string) => <View style={{ width: 46, height: 46, borderRadius: 14, backgroundColor: color ?? p.raised, alignItems: 'center', justifyContent: 'center' }}><Text style={{ fontSize: 23 }}>{emoji}</Text></View>;

  if (!data) {
    return <Shell title="المتاجر" subtitle="المحلات اللي بتظهر للزبائن" {...listHeader}>
      <View style={{ alignItems: 'center', padding: 30, gap: 12 }}>{failed ? <><Text style={{ color: p.muted, textAlign: 'center', lineHeight: 22 }}>ما قدرنا نحمّل المتاجر. إذا ما انطبقت هجرة المتاجر على قاعدة البيانات بعد، لازم تتطبّق أولاً.</Text><Pressable onPress={() => void load()} accessibilityRole="button" style={{ paddingHorizontal: 18, minHeight: 44, borderRadius: 14, borderWidth: 1, borderColor: p.border, backgroundColor: p.surface, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: p.text, fontWeight: '800' }}>إعادة المحاولة</Text></Pressable></> : <ActivityIndicator color={p.accent} />}</View>
    </Shell>;
  }
  const { stores, itemCounts, offers, contacts, contactsSupported, coversSupported, pauseSupported } = data;
  const activeCount = (storeId: string) => offers.filter((o) => o.store_id === storeId && o.active && !isEnded(o.ends_at)).length;

  // ---------- list ----------
  let content: ReactNode;
  if (view.kind === 'list') {
    content = <Shell title="المتاجر" subtitle={`${stores.filter((store) => store.visible).length} ظاهرين للزبائن من ${stores.length}`} {...listHeader} onRefresh={() => void refresh()} refreshing={refreshing}>
      {onBack && canEdit ? bigBtn('إضافة محل +', () => setView({ kind: 'store', id: null, tab: 'info' })) : null}
      {stores.length === 0 ? <Text style={{ color: p.muted, textAlign: 'center', marginTop: 16, lineHeight: 22 }}>ما في محلات بعد. أضف أول محل وبعدين أصنافه وعروضه، وبيظهر للزبائن لما تفعّله.</Text> : null}
      {stores.length ? <View style={box}>{stores.map((store, index) => {
        const tone = STORE_TONE_COLORS[store.tone];
        const count = itemsByStore[store.id]?.length ?? itemCounts[store.id];
        const offersNow = activeCount(store.id);
        const extra = [count === null || count === undefined ? '' : `${count}\u00A0صنف`, offersNow ? `${offersNow}\u00A0${offersNow === 1 ? 'عرض' : 'عروض'}` : ''].filter(Boolean).join(' · ');
        return <Pressable key={store.id} onPress={() => setView({ kind: 'store', id: store.id, tab: 'info' })} accessibilityRole="button" accessibilityLabel={`فتح ${store.name}`} style={({ pressed }) => ({ ...rtl, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 11, borderTopWidth: index ? 1 : 0, borderTopColor: p.border, opacity: pressed ? 0.75 : 1 })}>
          <View style={{ width: 44, height: 44, borderRadius: 13, backgroundColor: tone.bg, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>{store.logo_path ? <Image source={{ uri: logoUrl(store.logo_path) ?? '' }} cachePolicy="memory-disk" contentFit="cover" style={{ width: '100%', height: '100%' }} accessibilityLabel={`شعار ${store.name}`} /> : <Sym name={ICON_SYMBOL[store.icon]} size={22} color={tone.fg} />}</View>
          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
            <Text numberOfLines={1} style={{ color: p.text, fontSize: 15.5, fontWeight: '900', textAlign: 'right' }}>{store.name}</Text>
            <Text numberOfLines={2} style={{ color: p.muted, fontSize: 12, lineHeight: 18, textAlign: 'right' }}>{kindLabel(store.kind)} · {store.area}{extra ? ` · ${extra}` : ''}</Text>
          </View>
          {store.visible && isPaused({ pausedUntil: store.paused_until ?? null }) ? chip('موقّف مؤقتاً', 'gold') : chip(store.visible ? 'ظاهر' : 'مخفي', store.visible ? 'ok' : 'mute')}
          <Sym name="chevron_left" size={18} color={p.muted} />
        </Pressable>;
      })}</View> : null}
      {stores.length ? <Text style={{ color: p.muted, fontSize: 12.5, lineHeight: 19, textAlign: 'right', paddingHorizontal: 4 }}>{canEdit ? 'الإظهار والإخفاء والحذف جوّا صفحة المحل، حتى ما تنكبس بالغلط من القائمة.' : 'بتقدر تخفي المحل أو توقّفو وتعلّم الصنف «خلص». الإضافة والتعديل والحذف عند صاحب التطبيق.'}</Text> : null}
    </Shell>;
  } else {
    // ---------- store page ----------
    const store = view.id ? stores.find((s) => s.id === view.id) ?? null : null;
    const myItems = store ? itemsByStore[store.id] ?? [] : [];
    const itemsLoading = !!store && !itemsByStore[store.id];
    const myOffers = store ? offers.filter((o) => o.store_id === store.id) : [];
    const itemTotal = store ? itemsByStore[store.id]?.length ?? itemCounts[store.id] : null;
    const tabs: { key: 'info' | 'items' | 'offers'; label: string }[] = [{ key: 'info', label: 'معلومات' }, { key: 'items', label: itemTotal ? `الأصناف ${itemTotal}` : 'الأصناف' }, { key: 'offers', label: store && offers.some((o) => o.store_id === store.id) ? `العروض ${offers.filter((o) => o.store_id === store.id).length}` : 'العروض' }];
    const tab = store ? view.tab : 'info';
    const toList = () => setView({ kind: 'list' });
    const shownCount = store && itemsShown.id === store.id ? itemsShown.count : ITEMS_STEP;
    const groups: { category: string; rows: AItem[] }[] = [];
    for (const item of myItems.slice(0, shownCount)) { const g = groups.find((x) => x.category === item.category); if (g) g.rows.push(item); else groups.push({ category: item.category, rows: [item] }); }
    const hiddenItems = Math.max(0, myItems.length - shownCount);
    const showMoreItems = () => { if (store) setItemsShown({ id: store.id, count: shownCount + ITEMS_STEP }); };
    const setVisible = (v: boolean) => { if (store) void quick(`visible-${store.id}`, () => patchStore(store.id, { visible: v }), () => patchStore(store.id, { visible: store.visible }), () => supabase!.from('stores').update({ visible: v }).eq('id', store.id), v ? 'صار المحل ظاهر للزبائن.' : 'انخفى المحل عن الزبائن.'); };
    const setPaused = (until: string | null) => { if (store) void quick(`paused-${store.id}`, () => patchStore(store.id, { paused_until: until }), () => patchStore(store.id, { paused_until: store.paused_until ?? null }), () => supabase!.from('stores').update({ paused_until: until }).eq('id', store.id), until ? 'وقّفنا استقبال الطلبات. الزباين بيشوفوا المحل معلّق.' : 'رجع المحل يستقبل طلبات.'); };
    // Open orders would lose their shop (name, number) if it were deleted: hide it now, delete it when they are done.
    const deleteStore = async () => {
      if (!store || busy) return;
      const { count, error } = await supabase!.from('orders').select('id', { count: 'exact', head: true }).eq('store_id', store.id).not('status', 'in', '(cancelled,delivered,settled)');
      if (error) { toast('ما قدرنا نتأكد من طلبات المحل. تأكد من الاتصال وجرّب مرة ثانية.'); return; }
      if (count) { await confirmDialog('في طلبات مفتوحة من هالمحل', `${store.name} عليه ${count === 1 ? 'طلب واحد لسا ما خلص' : count === 2 ? 'طلبين لسا ما خلصوا' : `${count} طلبات لسا ما خلصت`}. أخفيه عن الزباين هلق، واحذفه بعد ما تخلص الطلبات.`, 'تمام'); return; }
      await del(`حذف ${store.name}؟`, 'رح تنحذف كل أصنافه وعروضه، وما فينا نرجّعهن.', () => supabase!.from('stores').delete().eq('id', store.id), 'انحذف المحل.', toList);
    };
    const confirmPause = async (kind: 'hour' | 'tomorrow') => { if (await confirmDialog('توقيف استقبال الطلبات؟', kind === 'hour' ? 'المحل رح يظهر معلّق عند الزباين لمدة ساعة.' : 'المحل رح يظهر معلّق عند الزباين لبكرا الصبح.', 'توقيف')) setPaused(pauseUntil(kind)); };
    // «خلص»: the item leaves the customers' menu until it is switched back on.
    const setItemAvailable = (item: AItem, available: boolean) => { const until = available ? null : soldOutForever(); void quick(`item-${item.id}`, () => patchItem(item.store_id, item.id, { sold_out_until: until }), () => patchItem(item.store_id, item.id, { sold_out_until: item.sold_out_until ?? null }), () => supabase!.from('store_items').update({ sold_out_until: until }).eq('id', item.id), available ? `رجع ${item.name} متوفر.` : `${item.name} خلص: انشال من قائمة الزباين لحتى ترجّعه.`); };
    const saveItem = (initial: AItem | null, v: ItemValues, photo: ItemPhotoChange) => void run(async () => {
      if (!store) return { error: { message: 'no store' } };
      // undefined = the photo is unchanged (also on a database without the photo column)
      let image_path: string | null | undefined = photo.remove ? null : undefined;
      let uploaded: string | null = null;
      if (photo.draft) {
        try {
          const body = await fetch(photo.draft.uri).then((response) => response.arrayBuffer());
          if (body.byteLength > 1_000_000) return { error: { message: 'item photo too large' } };
          uploaded = `${store.id}/${Date.now()}-${Math.random().toString(36).slice(2, 10)}.jpg`;
          const { error: uploadError } = await supabase!.storage.from('store-item-images').upload(uploaded, body, { contentType: 'image/jpeg', cacheControl: '31536000', upsert: false });
          if (uploadError) return { error: uploadError };
        } catch { return { error: { message: 'item photo upload failed' } }; }
        image_path = uploaded;
      }
      const values = { ...v, ...(image_path === undefined ? {} : { image_path }) };
      const saved = initial ? await supabase!.from('store_items').update(values).eq('id', initial.id) : await supabase!.from('store_items').insert({ ...values, store_id: store.id, sort_order: myItems.length });
      // The new file is not used when saving failed; the old one is not needed once it was replaced or removed.
      if (saved.error && uploaded) void supabase!.storage.from('store-item-images').remove([uploaded]);
      if (!saved.error && initial?.image_path && image_path !== undefined) void supabase!.storage.from('store-item-images').remove([initial.image_path]);
      return saved;
    }, 'انحفظ الصنف.', () => {
      setSheet(null);
      // A new or changed offer price on a shop customers can see: the admin may tell them about it.
      const offerNow = v.offer_price_minor ?? null;
      if (canAnnounce && store && store.visible && offerNow !== null && offerNow !== (initial?.offer_price_minor ?? null)) void askOfferNotice(store.name);
    });
    const saveStore = (v: StoreValues, logo: LogoChange, phone: string, cover: LogoChange, after?: () => void) => void run(async () => {
      // Uploads a picked image to its bucket; undefined = unchanged, null = removed.
      const upload = async (bucket: 'store-logos' | 'store-covers', change: LogoChange): Promise<string | null | undefined> => {
        if (!change.draft) return change.remove ? null : undefined;
        const body = await fetch(change.draft.uri).then((response) => response.arrayBuffer());
        const path = `${store?.id ?? 'new'}/${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}.${change.draft.extension}`;
        const { error: uploadError } = await supabase!.storage.from(bucket).upload(path, body, { contentType: change.draft.mimeType, cacheControl: '31536000', upsert: false });
        if (uploadError) throw uploadError;
        return path;
      };
      let logo_path: string | null | undefined;
      let cover_path: string | null | undefined;
      try { logo_path = await upload('store-logos', logo); } catch { return { error: { message: 'logo upload failed' } }; }
      try { cover_path = await upload('store-covers', cover); } catch {
        if (logo_path) void supabase!.storage.from('store-logos').remove([logo_path]);
        return { error: { message: 'cover upload failed' } };
      }
      const values = { ...v, ...(logo_path === undefined ? {} : { logo_path }), ...(cover_path === undefined ? {} : { cover_path }) };
      let contactStoreId = store?.id;
      let result: { error: { message: string } | null };
      if (store) result = await supabase!.from('stores').update(values).eq('id', store.id);
      else { const created = await supabase!.from('stores').insert({ ...values, visible: false, sort_order: stores.length }).select('id').single(); result = created; contactStoreId = created.data?.id; }
      if (!result.error && store?.logo_path && logo_path !== undefined) void supabase!.storage.from('store-logos').remove([store.logo_path]);
      if (!result.error && store?.cover_path && cover_path !== undefined) void supabase!.storage.from('store-covers').remove([store.cover_path]);
      // The new files are not used when saving failed.
      if (result.error) { if (logo_path) void supabase!.storage.from('store-logos').remove([logo_path]); if (cover_path) void supabase!.storage.from('store-covers').remove([cover_path]); }
      if (!result.error && contactsSupported && contactStoreId && phone !== (store ? contacts[store.id] ?? '' : '')) {
        const saved = phone ? await supabase!.from('store_contacts').upsert({ store_id: contactStoreId, phone, updated_at: new Date().toISOString() }) : await supabase!.from('store_contacts').delete().eq('store_id', contactStoreId);
        if (saved.error) return saved;
      }
      return result;
    }, store ? 'انحفظت التعديلات.' : 'انضاف المحل (مخفي حتى تفعّله).', after);
    const infoRow = (part: StorePart, title: string, hint: string, first: boolean) => <Pressable key={part} disabled={!canEdit} onPress={() => setInfoPart(part)} accessibilityRole={canEdit ? 'button' : 'text'} style={({ pressed }) => ({ ...rtl, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 12, borderTopWidth: first ? 0 : 1, borderTopColor: p.border, opacity: pressed ? 0.75 : 1 })}>
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}><Text style={{ color: p.text, fontSize: 14.5, fontWeight: '800', textAlign: 'right' }}>{title}</Text><Text numberOfLines={1} style={{ color: p.muted, fontSize: 12.5, textAlign: 'right' }}>{hint}</Text></View>
      {canEdit ? <Sym name="chevron_left" size={18} color={p.muted} /> : null}
    </Pressable>;
    const groupTitle = (title: string) => <Text style={{ color: p.text, fontSize: 15, fontWeight: '900', textAlign: 'right', marginTop: 4, paddingHorizontal: 2 }}>{title}</Text>;
    content = <Shell keyboard title={store?.name ?? 'محل جديد'} subtitle={store ? `${kindLabel(store.kind)} · ${store.area}` : 'اكتب معلومات المحل وبعدين أضف أصنافه'} onBack={toList} actions={store ? chip(store.visible ? 'ظاهر' : 'مخفي', store.visible ? 'ok' : 'mute') : undefined} onRefresh={() => void refresh()} refreshing={refreshing}>
      <View style={{ ...rtl, flexDirection: 'row', padding: 4, borderRadius: 18, borderWidth: 1, borderColor: p.border, backgroundColor: p.surface, opacity: store ? 1 : 0.5 }}>
        {tabs.map((t) => { const on = tab === t.key; return <Pressable key={t.key} disabled={!store} onPress={() => store && setView({ kind: 'store', id: store.id, tab: t.key })} accessibilityRole="button" accessibilityState={{ selected: on }} style={{ flex: 1, minHeight: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? p.accent : 'transparent' }}><Text style={{ color: on ? p.onAccent : p.muted, fontSize: 14, fontWeight: '900' }}>{t.label}</Text></Pressable>; })}
      </View>

      {store && tab === 'info' ? <>
        <View style={[box, { ...rtl, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 12 }]}>
          <View style={{ flex: 1, gap: 2 }}><Text style={{ color: p.text, fontSize: 14.5, fontWeight: '800', textAlign: 'right' }}>ظاهر للزبائن</Text><Text style={{ color: p.muted, fontSize: 12.5, textAlign: 'right' }}>{store.visible ? 'الزباين بيشوفوا المحل وبيطلبوا منه' : 'المحل مخفي عن الزباين'}</Text></View>
          <Switch value={store.visible} onValueChange={setVisible} trackColor={{ false: p.border, true: p.accent }} thumbColor="#FFFFFF" accessibilityLabel={`إظهار ${store.name} للزبائن`} />
        </View>
        {pauseSupported ? (() => { const paused = isPaused({ pausedUntil: store.paused_until ?? null }); return <View style={{ ...rtl, gap: 10, padding: 14, borderRadius: 19, borderWidth: 1, borderColor: paused ? p.goldFg : p.border, backgroundColor: paused ? p.goldBg : p.surface }}>
          <Text style={{ color: paused ? p.goldFg : p.text, fontSize: 14.5, fontWeight: '900', textAlign: 'right' }}>{paused ? `⏸️ استقبال الطلبات موقّف ${pauseEndLabel(store.paused_until ?? null)}` : '🟢 المحل عم يستقبل طلبات'}</Text>
          <Text style={{ color: p.muted, fontSize: 12.5, lineHeight: 20, textAlign: 'right' }}>{paused ? 'الزباين بيشوفوا المحل «معلّق» وما بيقدروا يطلبوا منه. الطلبات اللي وصلت قبل بتكمّل عادي.' : 'إذا المحل مسكّر اليوم أو مزدحم، وقّف الطلبات منه. بيظهر معلّق عند الزباين فوراً.'}</Text>
          {paused ? <Pressable disabled={busy} onPress={() => setPaused(null)} accessibilityRole="button" style={{ minHeight: 46, borderRadius: 14, backgroundColor: p.accent, alignItems: 'center', justifyContent: 'center', opacity: busy ? 0.5 : 1 }}><Text style={{ color: p.onAccent, fontSize: 14.5, fontWeight: '900' }}>رجّع استقبال الطلبات</Text></Pressable>
            : <View style={{ flexDirection: 'row', gap: 8 }}>{([['hour', 'وقّف ساعة'], ['tomorrow', 'وقّف لبكرا الصبح']] as const).map(([kind, label]) => <Pressable key={kind} disabled={busy} onPress={() => void confirmPause(kind)} accessibilityRole="button" style={{ flex: 1, minHeight: 46, borderRadius: 14, borderWidth: 1, borderColor: p.border, backgroundColor: p.raised, alignItems: 'center', justifyContent: 'center', opacity: busy ? 0.5 : 1 }}><Text style={{ color: p.text, fontSize: 14, fontWeight: '900' }}>{label}</Text></Pressable>)}</View>}
        </View>; })() : null}
        {groupTitle('المعلومات')}
        <View style={box}>
          {infoRow('basic', 'الاسم والنوع والمنطقة', `${kindLabel(store.kind)} · ${store.area}`, true)}
          {infoRow('hours', contactsSupported ? 'الدوام ورقم المحل' : 'الدوام', `${hoursLabel({ openHour: store.open_hour, closeHour: store.close_hour })}${contacts[store.id] ? ` · ${contacts[store.id]}` : ''}`, false)}
          {infoRow('look', coversSupported ? 'الغلاف والشعار والأيقونة' : 'الشعار والأيقونة وكلمات البحث', store.tags.length ? `${store.tags.length} كلمات` : 'بدون كلمات بحث', false)}
        </View>
        {canEdit ? <StoreOwnerCard key={store.id} p={p} storeId={store.id} /> : null}
        {canEdit ? <Pressable onPress={() => void deleteStore()} accessibilityRole="button" accessibilityLabel="حذف المحل" style={{ ...rtl, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 50, borderRadius: 16, borderWidth: 1, borderColor: p.danger, backgroundColor: p.dangerBg, marginTop: 8 }}><Sym name="delete" size={19} color={p.danger} /><Text style={{ color: p.danger, fontSize: 15, fontWeight: '900' }}>حذف المحل</Text></Pressable> : null}
        {infoPart && canEdit ? <Sheet_ p={p} title={infoPart === 'basic' ? 'الاسم والنوع والمنطقة' : infoPart === 'hours' ? (contactsSupported ? 'الدوام ورقم المحل' : 'الدوام') : coversSupported ? 'الغلاف والشعار والأيقونة' : 'الشعار والأيقونة وكلمات البحث'} onClose={() => setInfoPart(null)}>
          <StoreForm key={`${store.id}-${infoPart}`} p={p} part={infoPart} busy={busy} initial={store} phoneInitial={contacts[store.id] ?? ''} phoneSupported={contactsSupported} coversSupported={coversSupported} onSave={(v, logo, phone, cover) => saveStore(v, logo, phone, cover, () => setInfoPart(null))} />
        </Sheet_> : null}
      </> : null}
      {!store && tab === 'info' ? <StoreForm key="new" p={p} busy={busy} initial={null} phoneInitial="" phoneSupported={contactsSupported} coversSupported={coversSupported} onSave={(v, logo, phone, cover) => saveStore(v, logo, phone, cover, toList)} /> : null}

      {store && tab === 'items' ? <>
        {canEdit ? outlineAdd('إضافة صنف', () => setSheet({ kind: 'item', id: null })) : null}
        {itemsLoading ? (itemsFailed === store.id
          ? <Pressable onPress={() => void loadItems(store.id)} accessibilityRole="button" style={{ padding: 14, borderRadius: 16, borderWidth: 1, borderColor: p.border, backgroundColor: p.surface }}><Text style={{ color: p.text, textAlign: 'center', fontWeight: '800' }}>ما قدرنا نحمّل الأصناف. اضغط لإعادة المحاولة</Text></Pressable>
          : <View style={{ alignItems: 'center', padding: 20, gap: 8 }}><ActivityIndicator color={p.accent} /><Text style={{ color: p.muted, fontSize: 12.5 }}>عم نحمّل أصناف المحل…</Text></View>)
          : groups.length === 0 ? <Text style={{ color: p.muted, textAlign: 'center', lineHeight: 22 }}>{canEdit ? 'ما في أصناف. أضف أول صنف.' : 'ما في أصناف بهالمحل.'}</Text> : null}
        {groups.map((g) => <View key={g.category} style={{ gap: 8 }}>
          <Text style={{ color: p.text, fontSize: 14, fontWeight: '900', textAlign: 'right' }}>{g.category}</Text>
          <View style={box}>{g.rows.map((item, index) => { const out = isSoldOut({ soldOutUntil: item.sold_out_until ?? null }); const onOffer = !!item.fixed_price_minor && !!item.offer_price_minor && item.offer_price_minor < item.fixed_price_minor; return <View key={item.id} style={{ ...rtl, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 10, borderTopWidth: index ? 1 : 0, borderTopColor: p.border }}><Pressable disabled={!canEdit} onPress={() => setSheet({ kind: 'item', id: item.id })} accessibilityRole={canEdit ? 'button' : 'text'} accessibilityLabel={canEdit ? `تعديل ${item.name}` : item.name} style={({ pressed }) => ({ flex: 1, minWidth: 0, ...rtl, flexDirection: 'row', alignItems: 'center', gap: 10, opacity: pressed ? 0.75 : out ? 0.55 : 1 })}>
            {item.image_path || localItemImage(item.name, store.name) ? <Image source={item.image_path ? { uri: storeItemImageUrl(item.image_path) } : localItemImage(item.name, store.name)!} cachePolicy="memory-disk" contentFit="cover" style={{ width: 46, height: 46, borderRadius: 14, backgroundColor: p.raised }} accessibilityLabel={`صورة ${item.name}`} /> : tile(item.emoji)}
            <View style={{ flex: 1, minWidth: 0, gap: 3 }}><Text numberOfLines={1} style={{ color: p.text, fontSize: 15, fontWeight: '900', textAlign: 'right' }}>{item.name}</Text><Text numberOfLines={1} style={{ color: p.muted, fontSize: 12, textAlign: 'right' }}>{item.unit}{item.fixed_price_minor ? ` · ${amountLabel(item.fixed_price_minor)}` : ''}{item.description ? ` · ${item.description}` : ''}</Text>{out || onOffer || myOffers.some((o) => o.item_id === item.id) ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>{out ? chip('خلص · مخفي عن الزباين', 'mute') : null}{onOffer ? chip(`🏷️ سعر العرض ${amountLabel(item.offer_price_minor!)}`, 'gold') : null}{myOffers.some((o) => o.item_id === item.id) ? chip('🎁 عليه عرض', 'gold') : null}</View> : null}</View>
          </Pressable>
            {'sold_out_until' in item ? <Switch value={!out} onValueChange={(next) => setItemAvailable(item, next)} trackColor={{ false: p.border, true: p.accent }} thumbColor="#FFFFFF" accessibilityLabel={`${item.name}: ${out ? 'خلص' : 'متوفر'}`} /> : <Sym name="chevron_left" size={18} color={p.muted} />}
          </View>; })}</View>
        </View>)}
        {hiddenItems > 0 ? <Pressable onPress={showMoreItems} accessibilityRole="button" style={{ minHeight: 44, borderRadius: 14, borderWidth: 1, borderColor: p.border, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: p.text, fontSize: 13.5, fontWeight: '800' }}>عرض باقي الأصناف ({hiddenItems})</Text></Pressable> : null}
        <OnScrollEnd onEnd={showMoreItems} enabled={hiddenItems > 0} />
        <View style={{ ...rtl, flexDirection: 'row', gap: 8, padding: 12, borderRadius: 14, backgroundColor: p.raised, borderWidth: 1, borderColor: p.border }}><Sym name="info" size={16} color={p.muted} /><Text style={{ flex: 1, color: p.muted, fontSize: 12, lineHeight: 19 }}>{isFixedMenuStore(store.kind) ? 'أصناف المطعم والعصرونية ومحل العصائر لازم يكون لها سعر ثابت. الزبون يختار الصنف والكمية، والطلبات الخاصة بتوصل للسائق كنص. زر التشغيل جنب كل صنف: طفّيه لما يخلص الصنف.' : 'فينا نحدد سعر ثابت للأصناف اللي سعرها معروف. الأصناف بدون سعر بتضل بالوزن أو بالمبلغ، والسائق بيسجّل المبلغ اللي دفعه عند المحل. زر التشغيل جنب كل صنف: طفّيه لما يخلص الصنف.'}</Text></View>
      </> : null}

      {store && tab === 'offers' ? <>
        {!canEdit ? null : outlineAdd('عرض جديد', () => itemsLoading ? toast('لحظة، عم نحمّل أصناف المحل.') : myItems.length ? setSheet({ kind: 'offer', id: null }) : toast('أضف صنف أولاً حتى تربط العرض فيه.'))}
        {myOffers.length === 0 ? <Text style={{ color: p.muted, textAlign: 'center', lineHeight: 22 }}>{canEdit ? 'ما في عروض. العرض بيرتبط بصنف وكمية، والهدية بتنكتب بنص الطلب.' : 'ما في عروض بهالمحل.'}</Text> : null}
        {myOffers.length ? <View style={box}>{myOffers.map((offer, index) => { const item = myItems.find((i) => i.id === offer.item_id); const ended = isEnded(offer.ends_at); return <View key={offer.id} style={{ ...rtl, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 10, borderTopWidth: index ? 1 : 0, borderTopColor: p.border }}>
          <Pressable disabled={!canEdit} onPress={() => setSheet({ kind: 'offer', id: offer.id })} accessibilityRole={canEdit ? 'button' : 'text'} accessibilityLabel={canEdit ? 'تعديل العرض' : 'عرض'} style={({ pressed }) => ({ flex: 1, minWidth: 0, ...rtl, flexDirection: 'row', alignItems: 'center', gap: 10, opacity: pressed ? 0.75 : 1 })}>
            {tile(offer.emoji)}
            <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
              <Text style={{ color: p.text, fontSize: 14.5, fontWeight: '900', lineHeight: 22, textAlign: 'right' }}>اطلب {offer.need > 1 ? `${offer.need} × ` : ''}{item?.name ?? '—'} وخد {offer.reward}</Text>
              <Text style={{ color: ended ? p.danger : p.muted, fontSize: 12, textAlign: 'right' }}>{ended ? 'منتهي' : untilLabel(offer.ends_at)}</Text>
            </View>
          </Pressable>
          {ended ? chip('منتهي', 'mute') : !canEdit ? chip(offer.active ? 'فعّال' : 'موقوف', offer.active ? 'ok' : 'mute') : <Switch value={offer.active} disabled={busy} onValueChange={(v) => void run(() => supabase!.from('store_offers').update({ active: v }).eq('id', offer.id), v ? 'العرض فعّال.' : 'العرض موقوف.')} trackColor={{ false: p.border, true: p.accent }} thumbColor="#FFFFFF" accessibilityLabel={offer.active ? 'إيقاف العرض' : 'تفعيل العرض'} />}
        </View>; })}</View> : null}
      </> : null}

      {offerNotice ? <OfferNoticeSheet p={p} store={offerNotice.store} customers={offerNotice.customers} onClose={() => setOfferNotice(null)} onSent={(recipients) => { setOfferNotice(null); toast(`انبعت الإشعار لـ ${recipients.toLocaleString('en-US')} زبون.`); }} /> : null}
      {store && canEdit && sheet?.kind === 'item' ? <ItemSheet p={p} busy={busy} fixedPriceRequired={isFixedMenuStore(store.kind)} offerSupported={!itemsLoading && offerPriceSupported === true} photoSupported={!itemsLoading && (myItems.length === 0 ? pauseSupported : 'image_path' in myItems[0])} initial={sheet.id ? myItems.find((i) => i.id === sheet.id) ?? null : null} categories={[...new Set(myItems.map((i) => i.category))]} onClose={() => setSheet(null)}
        onDelete={sheet.id ? () => { const item = myItems.find((i) => i.id === sheet.id); if (item) void del(`حذف ${item.name}؟`, 'العروض المربوطة بهذا الصنف رح تنحذف كمان.', async () => { const deleted = await supabase!.from('store_items').delete().eq('id', item.id); if (!deleted.error && item.image_path) void supabase!.storage.from('store-item-images').remove([item.image_path]); return deleted; }, 'انحذف الصنف.', () => setSheet(null)); } : undefined}
        onSave={(v, photo) => saveItem(sheet.id ? myItems.find((i) => i.id === sheet.id) ?? null : null, v, photo)} /> : null}
      {store && canEdit && sheet?.kind === 'offer' ? <OfferSheet p={p} busy={busy} items={myItems} initial={sheet.id ? offers.find((o) => o.id === sheet.id) ?? null : null} onClose={() => setSheet(null)}
        onDelete={sheet.id ? () => { const id = sheet.id as string; void del('حذف العرض؟', 'ما فينا نرجّعه.', () => supabase!.from('store_offers').delete().eq('id', id), 'انحذف العرض.', () => setSheet(null)); } : undefined}
        onSave={(v) => void run(() => sheet.id ? supabase!.from('store_offers').update(v).eq('id', sheet.id) : supabase!.from('store_offers').insert({ ...v, store_id: store.id, active: true }), 'انحفظ العرض.', () => setSheet(null))} /> : null}
    </Shell>;
  }
  return <SheetError.Provider value={sheetError.key && sheetError.key === sheetKey ? sheetError.text : ''}>{content}</SheetError.Provider>;
}

// ---------------------------------------------------------------------------------------------
export function Label({ p, children }: { p: Palette; children: ReactNode }) { return <Text style={{ color: p.text, fontSize: 13.5, fontWeight: '900', textAlign: 'right' }}>{children}</Text>; }
export function Field({ p, label, value, onChange, max, placeholder }: { p: Palette; label: string; value: string; onChange: (v: string) => void; max: number; placeholder?: string }) {
  return <View style={{ gap: 7 }}><Label p={p}>{label}</Label>
    <TextInput value={value} onChangeText={(v) => onChange(v.slice(0, max))} maxLength={max} placeholder={placeholder} placeholderTextColor={p.muted} accessibilityLabel={label} style={{ color: p.text, backgroundColor: p.bg, borderColor: p.border, borderWidth: 1, borderRadius: 15, paddingHorizontal: 14, paddingVertical: 12, fontSize: 15, minHeight: 52, textAlign: 'right', writingDirection: 'rtl' }} /></View>;
}
function Chips<T extends string | number>({ p, label, options, value, onChange, scroll }: { p: Palette; label: string; options: { key: T; label: string }[]; value: T; onChange: (k: T) => void; scroll?: boolean }) {
  const list = options.map((o) => { const on = o.key === value; return <Pressable key={String(o.key)} onPress={() => onChange(o.key)} accessibilityRole="button" accessibilityState={{ selected: on }} style={{ paddingHorizontal: 15, minHeight: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? p.accent : p.bg, borderWidth: 1, borderColor: on ? p.accent : p.border }}><Text style={{ color: on ? p.onAccent : p.text, fontSize: 13.5, fontWeight: '800' }}>{o.label}</Text></Pressable>; });
  return <View style={{ gap: 7 }}><Label p={p}>{label}</Label>{scroll ? <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, flexDirection: 'row' }}>{list}</ScrollView> : <View style={{ ...rtl, flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{list}</View>}</View>;
}
export const SheetError = createContext('');
export function Sheet_({ p, title, onClose, children }: { p: Palette; title: string; onClose: () => void; children: ReactNode }) {
  const insets = useSafeAreaInsets();
  const error = useContext(SheetError);
  return <Modal transparent statusBarTranslucent navigationBarTranslucent animationType="slide" onRequestClose={onClose}>
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : Platform.OS === 'android' ? 'height' : undefined} style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: p.scrim }}>
      <Pressable onPress={onClose} accessibilityLabel="إغلاق" style={{ flex: 1 }} />
      <View style={{ ...rtl, maxHeight: '90%', backgroundColor: p.sheet, borderTopLeftRadius: 28, borderTopRightRadius: 28, borderWidth: 1, borderColor: p.border, paddingHorizontal: 16, paddingTop: 10, paddingBottom: 22 + insets.bottom }}>
        <View style={{ alignSelf: 'center', width: 44, height: 5, borderRadius: 3, backgroundColor: p.border, marginBottom: 12 }} />
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 14, paddingBottom: 8 }}><Text style={{ color: p.text, fontSize: 19, fontWeight: '900', textAlign: 'right' }}>{title}</Text>{error ? <View accessibilityLiveRegion="polite" style={{ padding: 11, borderRadius: 14, borderWidth: 1, borderColor: p.danger, backgroundColor: p.dangerBg }}><Text style={{ color: p.danger, fontSize: 13.5, fontWeight: '800', lineHeight: 21, textAlign: 'right' }}>{error}</Text></View> : null}{children}</ScrollView>
      </View>
    </KeyboardAvoidingView>
  </Modal>;
}
/** Shown after the admin saves an offer price: a ready notification for the customers, sent only on «ابعت». */
function OfferNoticeSheet({ p, store, customers, onClose, onSent }: { p: Palette; store: string; customers: number; onClose: () => void; onSent: (recipients: number) => void }) {
  const head = 'خصم جديد عند '; const tail = ' 🔥';
  const [title, setTitle] = useState(() => head + store.slice(0, ANNOUNCEMENT_TITLE_MAX - head.length - tail.length) + tail);
  const [body, setBody] = useState('تعال فوت وشوف السعر الجديد 👀');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const ready = title.trim().length >= 2 && body.trim().length >= 2;
  const submit = async () => {
    if (busy || !ready) return;
    setBusy(true); setProblem('');
    const outcome = await sendAnnouncement(title.trim(), body.trim(), 'customers');
    setBusy(false);
    if (outcome.kind === 'sent') onSent(outcome.recipients);
    else setProblem(outcome.kind === 'refused' ? announcementRefusal(outcome.reason) : 'ما وصلنا جواب من السيرفر. قبل ما تعيد، شوف «آخر الإشعارات» بصفحة الإشعارات: إذا طالع فيها، يعني انبعت.');
  };
  return <Sheet_ p={p} title="تخبّر الزباين عن العرض؟" onClose={busy ? () => {} : onClose}>
    <Text style={{ color: p.muted, fontSize: 13, lineHeight: 21, textAlign: 'right' }}>إشعار بيوصل لـ {customers.toLocaleString('en-US')} زبون. فيك تعدّل النص قبل الإرسال.</Text>
    <Field p={p} label="العنوان" value={title} onChange={setTitle} max={ANNOUNCEMENT_TITLE_MAX} />
    <Field p={p} label="النص" value={body} onChange={setBody} max={ANNOUNCEMENT_BODY_MAX} />
    {problem ? <View accessibilityLiveRegion="polite" style={{ padding: 11, borderRadius: 14, borderWidth: 1, borderColor: p.danger, backgroundColor: p.dangerBg }}><Text style={{ color: p.danger, fontSize: 13.5, fontWeight: '800', lineHeight: 21, textAlign: 'right' }}>{problem}</Text></View> : null}
    <SaveBtn p={p} label="ابعت الإشعار" disabled={!ready} busy={busy} onPress={() => void submit()} />
    <Pressable disabled={busy} onPress={onClose} accessibilityRole="button" style={{ minHeight: 46, alignItems: 'center', justifyContent: 'center', opacity: busy ? 0.5 : 1 }}><Text style={{ color: p.muted, fontSize: 14.5, fontWeight: '800' }}>مو هلق</Text></Pressable>
  </Sheet_>;
}
type OwnerLink = { user_id: string; name: string | null; phone: string | null };
const ownerPhoneLabel = (phone: string | null) => { const national = (phone ?? '').replace(/\D/g, '').replace(/^(00963|963|0)/, ''); return /^9\d{8}$/.test(national) ? `\u2066+963 ${national.slice(0, 3)} ${national.slice(3, 6)} ${national.slice(6)}\u2069` : phone ?? ''; };
const ownerLinkProblem = (message: string) => /No account with this phone/i.test(message) ? 'ما في حساب بهالرقم. خليه يسجّل بالتطبيق برقمو أول، وبعدين اربطو.'
  : /already manages this store/i.test(message) ? 'هالحساب مربوط بهالمحل من قبل.'
  : /already manages another store/i.test(message) ? 'هالحساب مربوط بمحل تاني. فك ربطو من هداك المحل أول.'
  : /not a customer account/i.test(message) ? 'هالحساب إدارة أو سائق، ما بينربط كصاحب محل.'
  : /more than one account/i.test(message) ? 'في أكتر من حساب بهالرقم. ما قدرنا نحدد أي واحد.'
  : /Invalid phone number/i.test(message) ? 'الرقم لازم يكون 9 أرقام وببلّش بـ 9.'
  : /Account not found/i.test(message) ? 'هالحساب ما عاد موجود.'
  : /already has an owner/i.test(message) ? 'هالمحل إلو صاحب مربوط. فك ربطو أول.'
  : 'ما انربط. تأكد من الاتصال وجرّب مرة ثانية.';
// An account the search found: linked says whether it already owns this shop ('here') or another one ('other').
type OwnerCandidate = { user_id: string; name: string; contact: string; linked: 'here' | 'other' | null };
type OwnerSearch = { kind: 'idle' } | { kind: 'loading' } | { kind: 'failed' } | { kind: 'ready'; people: OwnerCandidate[]; more: boolean };
const readOwnerCandidates = (data: unknown): { people: OwnerCandidate[]; more: boolean } | null => {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  const { people, more } = data as { people?: unknown; more?: unknown };
  if (!Array.isArray(people)) return null;
  return { more: more === true, people: people.flatMap((entry): OwnerCandidate[] => {
    if (!entry || typeof entry !== 'object') return [];
    const row = entry as Record<string, unknown>;
    if (typeof row.user_id !== 'string' || !row.user_id) return [];
    const phone = typeof row.phone === 'string' && row.phone ? ownerPhoneLabel(row.phone) : '';
    const email = typeof row.email === 'string' && row.email.trim() ? `\u2066${row.email.trim()}\u2069` : '';
    return [{ user_id: row.user_id, name: typeof row.name === 'string' ? row.name.trim() : '', contact: [phone, email].filter(Boolean).join(' · '), linked: row.linked === 'here' || row.linked === 'other' ? row.linked : null }];
  }) };
};
const readOwners = (data: unknown): OwnerLink[] => (Array.isArray(data) ? data : data ? [data] : []).flatMap((entry): OwnerLink[] => {
  if (!entry || typeof entry !== 'object') return [];
  const row = entry as Record<string, unknown>;
  if (typeof row.user_id !== 'string' || !row.user_id) return [];
  return [{ user_id: row.user_id, name: typeof row.name === 'string' && row.name.trim() ? row.name.trim() : null, phone: typeof row.phone === 'string' ? row.phone : null }];
});
type OwnersLoading = { kind: 'loading' };
type OwnersOff = { kind: 'off' };
type OwnersFailed = { kind: 'failed' };
/** `several` is false on a database that still keeps one owner per shop. */
type OwnersReady = { kind: 'ready'; owners: OwnerLink[]; several: boolean };
const ownerCall = <T,>(call: PromiseLike<{ data: T; error: { message?: string; code?: string } | null }>) => Promise.resolve(call).then((result) => result, () => ({ data: null, error: { message: 'network' } as { message?: string; code?: string } }));
/** «صاحب المحل» on the shop's page: the admin links the accounts registered with a mobile number, one per row.
 *  Each of them may then edit this shop's items, hours, address and phone from «محلّي» in its own account page. */
function StoreOwnerCard({ p, storeId }: { p: Palette; storeId: string }) {
  const toast = useAppToast();
  const [state, setState] = useState<OwnersLoading | OwnersOff | OwnersFailed | OwnersReady>({ kind: 'loading' });
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState<'link' | string | null>(null);
  const [problem, setProblem] = useState('');
  // «صاحب المحل بيقبل الطلبات»: null on a database without that flow (the switch is then not shown)
  const [accepts, setAccepts] = useState<boolean | null>(null);
  // Finding the owner's account by name or number. On a database without the search, the number field is used.
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<OwnerSearch>({ kind: 'idle' });
  const [searchOff, setSearchOff] = useState(false);
  const term = query.trim();
  const searching = !searchOff && term.length >= 2;
  // The search waits a moment after the last letter, and an older answer never replaces a newer one.
  useEffect(() => {
    if (!searching || !supabase) return;
    let live = true;
    const client = supabase;
    const timer = setTimeout(() => {
      void ownerCall(client.rpc('admin_find_store_owner_accounts', { p_store_id: storeId, p_query: term })).then(({ data, error }) => {
        if (!live) return;
        if (error && isSchemaError(error)) { setSearchOff(true); setFound({ kind: 'idle' }); setPhone(normalizePhone(term).replace(/[^0-9+]/g, '').slice(0, 14)); return; }
        const list = error ? null : readOwnerCandidates(data);
        setFound(list ? { kind: 'ready', ...list } : { kind: 'failed' });
      });
    }, 350);
    return () => { live = false; clearTimeout(timer); };
  }, [searching, term, storeId]);
  const load = useCallback(async () => {
    if (!supabase) return;
    void Promise.resolve(supabase.from('stores').select('owner_accepts_orders').eq('id', storeId).maybeSingle()).then(({ data, error }) => setAccepts(error || !data ? null : !!data.owner_accepts_orders), () => undefined);
    const list = await ownerCall(supabase.rpc('admin_store_managers', { p_store_id: storeId }));
    if (!list.error) { setState({ kind: 'ready', owners: readOwners(list.data), several: true }); return; }
    if (!isSchemaError(list.error)) { setState({ kind: 'failed' }); return; }
    // a database with one owner per shop, or without the shop-owner feature at all (then the card is not shown)
    const one = await ownerCall(supabase.rpc('admin_store_manager', { p_store_id: storeId }));
    if (one.error) setState(isSchemaError(one.error) ? { kind: 'off' } : { kind: 'failed' });
    else setState({ kind: 'ready', owners: readOwners(one.data), several: false });
  }, [storeId]);
  useEffect(() => { void Promise.resolve().then(load); }, [load]);
  if (state.kind === 'off' || state.kind === 'loading') return null;
  const national = normalizePhone(phone).replace(/^\+?963/, '').replace(/^0/, '');
  const link = async () => {
    if (busy || !supabase || state.kind !== 'ready') return;
    if (!/^9\d{8}$/.test(national)) { setProblem('الرقم لازم يكون 9 أرقام وببلّش بـ 9.'); return; }
    const before = new Set(state.owners.map((owner) => owner.user_id));
    setBusy('link'); setProblem('');
    const { data, error } = await ownerCall(supabase.rpc(state.several ? 'admin_add_store_manager' : 'admin_set_store_manager', { p_store_id: storeId, p_phone: `+963${national}` }));
    setBusy(null);
    if (error) { setProblem(ownerLinkProblem(error.message ?? '')); return; }
    const owners = readOwners(data);
    const added = owners.find((owner) => !before.has(owner.user_id));
    setPhone(''); setState({ kind: 'ready', owners, several: state.several });
    toast(added?.name ? `انربط ${added.name} كصاحب محل.` : 'انربط صاحب المحل.');
  };
  const typeQuery = (text: string) => { setQuery(text.slice(0, 80)); setFound(text.trim().length >= 2 ? { kind: 'loading' } : { kind: 'idle' }); setProblem(''); };
  const linkAccount = async (person: OwnerCandidate) => {
    if (busy || !supabase || state.kind !== 'ready' || person.linked) return;
    if (!await confirmDialog(`تربط ${person.name || 'هالحساب'} كصاحب لهالمحل؟`, `${person.contact ? `${person.contact}\n` : ''}بيشوف كرت «محلّي» بحسابو، وبيقدر يعدّل أصناف ومعلومات هالمحل بس.`, 'اربط')) return;
    setBusy(`add-${person.user_id}`); setProblem('');
    const { data, error } = await ownerCall(supabase.rpc('admin_add_store_manager_account', { p_store_id: storeId, p_user_id: person.user_id }));
    setBusy(null);
    if (error) { setProblem(ownerLinkProblem(error.message ?? '')); return; }
    setQuery(''); setFound({ kind: 'idle' }); setState({ kind: 'ready', owners: readOwners(data), several: state.several });
    toast(person.name ? `انربط ${person.name} كصاحب محل.` : 'انربط صاحب المحل.');
  };
  const unlink = async (owner: OwnerLink) => {
    if (busy || !supabase || state.kind !== 'ready') return;
    if (!await ask(`فك ربط ${owner.name || 'صاحب المحل'}؟`, 'بيرجع حساب عادي، وما عاد يقدر يعدّل أصناف ومعلومات هالمحل.', 'فك الربط')) return;
    setBusy(owner.user_id); setProblem('');
    const { data, error } = state.several
      ? await ownerCall(supabase.rpc('admin_remove_store_manager', { p_store_id: storeId, p_user_id: owner.user_id }))
      : await ownerCall(supabase.rpc('admin_clear_store_manager', { p_store_id: storeId }));
    setBusy(null);
    if (error) { setProblem('ما انفك الربط. تأكد من الاتصال وجرّب مرة ثانية.'); return; }
    setState({ kind: 'ready', owners: state.several ? readOwners(data) : [], several: state.several }); toast('انفك الربط. رجع حساب عادي.');
  };
  const setAcceptsOrders = async (on: boolean) => {
    if (busy || !supabase || accepts === null) return;
    const sure = on
      ? await confirmDialog('صاحب المحل يقبل الطلبات؟', 'كل طلب من هالمحل بتسعّرو، بيروح أول شي لصاحب المحل ليقبلو أو يرفضو، وبعدها للسائقين.', 'تفعيل')
      : await confirmDialog('توقيف قبول صاحب المحل؟', 'طلبات هالمحل بترجع متل باقي المحلات: بتسعّرها وبتروح للسائقين فوراً.', 'توقيف', { danger: true });
    if (!sure) return;
    setBusy('accepts'); setProblem('');
    const { error } = await ownerCall(supabase.rpc('admin_set_store_owner_accepts', { p_store_id: storeId, p_on: on }));
    setBusy(null);
    if (error) { setProblem(/no owner/i.test(error.message ?? '') ? 'اربط صاحب محل أول شي.' : 'ما انحفظ. تأكد من الاتصال وجرّب مرة ثانية.'); return; }
    setAccepts(on);
    toast(on ? 'تفعّل: طلبات هالمحل بتروح لصاحب المحل أول.' : 'توقّف: طلبات هالمحل بتروح للسائقين فوراً.');
  };
  const cardStyle = { ...rtl, gap: 10, padding: 14, borderRadius: 19, borderWidth: 1, borderColor: p.border, backgroundColor: p.surface } as const;
  const title = <Text style={{ color: p.text, fontSize: 15, fontWeight: '900', textAlign: 'right' }}>صاحب المحل</Text>;
  const note = problem ? <View accessibilityLiveRegion="polite" style={{ padding: 11, borderRadius: 14, borderWidth: 1, borderColor: p.danger, backgroundColor: p.dangerBg }}><Text style={{ color: p.danger, fontSize: 13.5, fontWeight: '800', lineHeight: 21, textAlign: 'right' }}>{problem}</Text></View> : null;
  if (state.kind === 'failed') return <View style={cardStyle}>{title}<Pressable onPress={() => void load()} accessibilityRole="button" style={{ minHeight: 44, borderRadius: 14, borderWidth: 1, borderColor: p.border, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: p.text, fontSize: 13.5, fontWeight: '800' }}>ما قدرنا نحمّل صاحب المحل. اضغط لإعادة المحاولة</Text></Pressable></View>;
  const { owners } = state;
  const canAdd = state.several || !owners.length;
  return <View style={cardStyle}>
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>{title}{owners.length ? <View style={{ paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10, backgroundColor: p.okBg }}><Text style={{ color: p.okFg, fontSize: 11.5, fontWeight: '800' }}>{owners.length === 1 ? 'مربوط' : `${owners.length} مربوطين`}</Text></View> : null}</View>
    {owners.map((owner, index) => <View key={owner.user_id} style={[{ flexDirection: 'row', alignItems: 'center', gap: 10 }, index > 0 && { borderTopWidth: 1, borderTopColor: p.border, paddingTop: 10 }]}>
      <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: p.raised, alignItems: 'center', justifyContent: 'center' }}><Sym name="person" size={22} color={p.muted} /></View>
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}><Text numberOfLines={1} style={{ color: p.text, fontSize: 15, fontWeight: '900', textAlign: 'right' }}>{owner.name || 'بدون اسم'}</Text><Text style={{ color: p.muted, fontSize: 13, textAlign: 'right', writingDirection: 'ltr' }}>{ownerPhoneLabel(owner.phone)}</Text></View>
      <Pressable disabled={busy !== null} onPress={() => void unlink(owner)} accessibilityRole="button" accessibilityLabel={`فك ربط ${owner.name || 'صاحب المحل'}`} style={{ minHeight: 42, minWidth: 92, paddingHorizontal: 12, borderRadius: 13, borderWidth: 1, borderColor: p.danger, backgroundColor: p.dangerBg, alignItems: 'center', justifyContent: 'center', opacity: busy !== null && busy !== owner.user_id ? 0.5 : 1 }}>{busy === owner.user_id ? <ActivityIndicator color={p.danger} /> : <Text style={{ color: p.danger, fontSize: 13.5, fontWeight: '900' }}>فك الربط</Text>}</Pressable>
    </View>)}
    {owners.length ? <Text style={{ color: p.muted, fontSize: 12.5, lineHeight: 20, textAlign: 'right' }}>{owners.length === 1 ? 'صار يشوف كرت «محلّي» بحسابو، وبيقدر يعدّل أصناف ومعلومات هالمحل بس.' : 'كل واحد منهن بيشوف كرت «محلّي» بحسابو، وبيقدر يعدّل أصناف ومعلومات هالمحل بس.'}</Text> : null}
    {owners.length && accepts !== null ? <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 15, borderWidth: 1, borderColor: accepts ? p.okFg : p.border, backgroundColor: accepts ? p.okBg : p.raised }}>
      <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
        <Text style={{ color: p.text, fontSize: 14.5, fontWeight: '900', textAlign: 'right' }}>صاحب المحل بيقبل الطلبات</Text>
        <Text style={{ color: p.muted, fontSize: 12.5, lineHeight: 19, textAlign: 'right' }}>{accepts ? 'مفعّل: الطلب بعد التسعير بيروح لصاحب المحل، بيقبلو أو بيرفضو، وبعدها للسائقين.' : 'موقّف: الطلب بعد التسعير بيروح للسائقين فوراً متل باقي المحلات.'}</Text>
      </View>
      {busy === 'accepts' ? <ActivityIndicator color={p.accent} /> : <Switch value={accepts} disabled={busy !== null} onValueChange={(next) => void setAcceptsOrders(next)} trackColor={{ false: p.border, true: p.accent }} thumbColor="#FFFFFF" accessibilityLabel="صاحب المحل بيقبل الطلبات" />}
    </View> : null}
    {canAdd && !searchOff ? <>
      {owners.length ? <View style={{ height: 1, backgroundColor: p.border }} /> : null}
      <Text style={{ color: p.muted, fontSize: 12.5, lineHeight: 20, textAlign: 'right' }}>{owners.length ? 'لتضيف صاحب محل تاني، ابحث عن حسابو بالاسم أو الرقم.' : 'ابحث عن حساب صاحب المحل بالاسم أو الرقم. لازم يكون مسجّل بالتطبيق.'}</Text>
      <TextInput value={query} onChangeText={typeQuery} editable={busy === null} maxLength={80} autoCorrect={false} autoCapitalize="none" returnKeyType="search" placeholder="ابحث بالاسم أو الرقم" placeholderTextColor={p.muted} accessibilityLabel="ابحث عن حساب صاحب المحل" onFocus={() => revealFocusedField(260)} onBlur={() => { keyboardReveal.extra = 0; }} style={{ color: p.text, backgroundColor: p.bg, borderColor: p.border, borderWidth: 1, borderRadius: 15, paddingHorizontal: 14, paddingVertical: 12, fontSize: 15, minHeight: 52, textAlign: 'right' }} />
      {searching && found.kind === 'loading' ? <View style={{ minHeight: 44, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator color={p.accent} /></View> : null}
      {searching && found.kind === 'failed' ? <Text style={{ color: p.danger, fontSize: 13, fontWeight: '800', lineHeight: 20, textAlign: 'right' }}>ما قدرنا نبحث. تأكد من الاتصال واكتب مرة ثانية.</Text> : null}
      {searching && found.kind === 'ready' && !found.people.length ? <Text style={{ color: p.muted, fontSize: 13, lineHeight: 20, textAlign: 'right' }}>ما في حساب بهالاسم أو الرقم. خليه يسجّل بالتطبيق أول، وبعدين اربطو.</Text> : null}
      {searching && found.kind === 'ready' ? found.people.map((person) => {
        const adding = busy === `add-${person.user_id}`;
        return <View key={person.user_id} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10, borderRadius: 15, borderWidth: 1, borderColor: p.border, backgroundColor: p.raised }}>
          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
            <Text numberOfLines={1} style={{ color: p.text, fontSize: 14.5, fontWeight: '900', textAlign: 'right' }}>{person.name || 'بدون اسم'}</Text>
            {person.contact ? <Text numberOfLines={1} style={{ color: p.muted, fontSize: 12.5, textAlign: 'right' }}>{person.contact}</Text> : null}
          </View>
          {person.linked ? <View style={{ minHeight: 40, paddingHorizontal: 12, borderRadius: 12, backgroundColor: person.linked === 'here' ? p.okBg : p.surface, borderWidth: person.linked === 'here' ? 0 : 1, borderColor: p.border, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: person.linked === 'here' ? p.okFg : p.muted, fontSize: 12.5, fontWeight: '800' }}>{person.linked === 'here' ? 'مربوط' : 'مربوط بمحل تاني'}</Text></View>
            : <Pressable disabled={busy !== null} onPress={() => void linkAccount(person)} accessibilityRole="button" accessibilityLabel={`اربط ${person.name || 'هالحساب'}`} style={{ minHeight: 42, minWidth: 76, paddingHorizontal: 14, borderRadius: 13, backgroundColor: p.accent, alignItems: 'center', justifyContent: 'center', opacity: busy !== null && !adding ? 0.5 : 1 }}>{adding ? <ActivityIndicator color={p.onAccent} /> : <Text style={{ color: p.onAccent, fontSize: 13.5, fontWeight: '900' }}>اربط</Text>}</Pressable>}
        </View>;
      }) : null}
      {searching && found.kind === 'ready' && found.more ? <Text style={{ color: p.muted, fontSize: 12.5, lineHeight: 19, textAlign: 'right' }}>في نتائج أكتر. اكتب الاسم أو الرقم أدق.</Text> : null}
    </> : null}
    {canAdd && searchOff ? <>
      {owners.length ? <View style={{ height: 1, backgroundColor: p.border }} /> : null}
      <Text style={{ color: p.muted, fontSize: 12.5, lineHeight: 20, textAlign: 'right' }}>{owners.length ? 'لتضيف صاحب محل تاني، اكتب رقم موبايلو. لازم يكون مسجّل بالتطبيق بنفس الرقم.' : 'اكتب رقم موبايلو. لازم يكون مسجّل بالتطبيق بنفس الرقم.'}</Text>
      <View style={{ direction: 'ltr', flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <View style={{ minHeight: 52, paddingHorizontal: 13, borderRadius: 15, borderWidth: 1, borderColor: p.border, backgroundColor: p.raised, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: p.text, fontSize: 15, fontWeight: '800' }}>+963</Text></View>
        <TextInput value={phone} onChangeText={(value) => { setPhone(normalizePhone(value).replace(/[^0-9+]/g, '').slice(0, 14)); setProblem(''); }} editable={busy === null} keyboardType="phone-pad" maxLength={14} placeholder="944000222" placeholderTextColor={p.muted} accessibilityLabel="رقم موبايل صاحب المحل" onFocus={() => revealFocusedField(96)} onBlur={() => { keyboardReveal.extra = 0; }} style={{ flex: 1, color: p.text, backgroundColor: p.bg, borderColor: p.border, borderWidth: 1, borderRadius: 15, paddingHorizontal: 14, paddingVertical: 12, fontSize: 15, minHeight: 52, textAlign: 'left', writingDirection: 'ltr' }} />
      </View>
    </> : null}
    {note}
    {canAdd && searchOff ? <SaveBtn p={p} label={owners.length ? 'إضافة صاحب محل' : 'اربط صاحب المحل'} disabled={!phone.trim() || (busy !== null && busy !== 'link')} busy={busy === 'link'} onPress={() => void link()} /> : null}
  </View>;
}
function DeleteBtn({ p, label, onPress, disabled }: { p: Palette; label: string; onPress: () => void; disabled: boolean }) {
  return <Pressable disabled={disabled} onPress={onPress} accessibilityRole="button" style={{ ...rtl, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 48, borderRadius: 16, borderWidth: 1, borderColor: p.danger, backgroundColor: p.dangerBg, opacity: disabled ? 0.5 : 1 }}><Sym name="delete" size={18} color={p.danger} /><Text style={{ color: p.danger, fontSize: 14.5, fontWeight: '900' }}>{label}</Text></Pressable>;
}
export function SaveBtn({ p, label, onPress, disabled, busy }: { p: Palette; label: string; onPress: () => void; disabled: boolean; busy: boolean }) {
  return <Pressable disabled={disabled || busy} onPress={onPress} accessibilityRole="button" style={{ minHeight: 54, borderRadius: 18, backgroundColor: p.accent, alignItems: 'center', justifyContent: 'center', opacity: disabled || busy ? 0.45 : 1 }}>{busy ? <ActivityIndicator color={p.onAccent} /> : <Text style={{ color: p.onAccent, fontSize: 16, fontWeight: '900' }}>{label}</Text>}</Pressable>;
}

export function HourSelect({ p, label, value, onChange }: { p: Palette; label: string; value: number; onChange: (h: number) => void }) {
  const [open, setOpen] = useState(false);
  return <View style={{ flex: 1, gap: 7 }}><Label p={p}>{label}</Label>
    <Pressable onPress={() => setOpen(true)} accessibilityRole="button" accessibilityLabel={`${label}: ${formatHour(value)}`} style={{ ...rtl, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 52, paddingHorizontal: 14, borderRadius: 15, borderWidth: 1, borderColor: p.border, backgroundColor: p.bg }}>
      <Text style={{ color: p.text, fontSize: 15, fontWeight: '800' }}>{formatHour(value)}</Text><Sym name="arrow_drop_down" size={22} color={p.muted} />
    </Pressable>
    {open ? <Sheet_ p={p} title={label} onClose={() => setOpen(false)}><View style={{ ...rtl, flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{HOUR_OPTIONS.map((h) => { const on = h.hour === value; return <Pressable key={h.hour} onPress={() => { onChange(h.hour); setOpen(false); }} accessibilityRole="button" accessibilityState={{ selected: on }} style={{ minWidth: 70, paddingHorizontal: 14, minHeight: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? p.accent : p.bg, borderWidth: 1, borderColor: on ? p.accent : p.border }}><Text style={{ color: on ? p.onAccent : p.text, fontSize: 14, fontWeight: '800' }}>{h.label}</Text></Pressable>; })}</View></Sheet_> : null}
  </View>;
}

type StorePart = 'basic' | 'hours' | 'look';
type StoreValues = { name: string; kind: StoreKind; area: string; open_hour: number; close_hour: number; tags: string[]; icon: StoreIcon; tone: StoreTone };
export const normalizePhone = (text: string) => text.replace(/[٠-٩۰-۹]/g, (d) => String('٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹'.indexOf(d) % 10)).replace(/[\s\-()]/g, '').replace(/^00/, '+');
// The whole form for a new store; an existing store edits one part at a time (part) in a sheet.
function StoreForm({ p, busy, initial, phoneInitial, phoneSupported, coversSupported, onSave, part }: { p: Palette; busy: boolean; initial: AStore | null; phoneInitial: string; phoneSupported: boolean; coversSupported: boolean; onSave: (v: StoreValues, logo: LogoChange, phone: string, cover: LogoChange) => void; part?: StorePart }) {
  const show = (key: StorePart) => !part || part === key;
  const [name, setName] = useState(initial?.name ?? '');
  const [kind, setKind] = useState<StoreKind>(initial?.kind ?? 'bazouriya');
  const [area, setArea] = useState(initial?.area ?? '');
  const [phoneText, setPhoneText] = useState(phoneInitial);
  const phone = normalizePhone(phoneText); const phoneOk = !phone || /^\+?[0-9]{7,15}$/.test(phone);
  const [open, setOpen] = useState(initial?.open_hour ?? 9);
  const [close, setClose] = useState(initial?.close_hour ?? 22);
  const [tags, setTags] = useState<string[]>(initial?.tags ?? []);
  const [tagText, setTagText] = useState('');
  const [icon, setIcon] = useState<StoreIcon>(initial?.icon ?? 'storefront');
  const [tone, setTone] = useState<StoreTone>(initial?.tone ?? 'lime');
  const [logoDraft, setLogoDraft] = useState<LogoChange['draft']>(null);
  const [logoRemoved, setLogoRemoved] = useState(false);
  const [logoError, setLogoError] = useState('');
  const pickLogo = async () => {
    setLogoError('');
    const result = await launchPhotoPicker({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.8, exif: false });
    if (!result) return;
    if (result.canceled || !result.assets[0]) return;
    const picked = result.assets[0];
    const shrunk = await shrinkPhoto(picked, 512, 0.82);
    const mimeType = (shrunk?.mimeType ?? picked.mimeType ?? 'image/jpeg').toLowerCase();
    const extension = ({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' } as Record<string, string>)[mimeType];
    if (!extension) { setLogoError('اختار صورة JPEG أو PNG أو WebP.'); return; }
    if (!shrunk && picked.fileSize && picked.fileSize > 2 * 1024 * 1024) { setLogoError('حجم الصورة أكبر من 2 ميغابايت.'); return; }
    setLogoDraft({ uri: shrunk?.uri ?? picked.uri, mimeType, extension }); setLogoRemoved(false);
  };
  const shownLogo = logoDraft ? logoDraft.uri : !logoRemoved ? logoUrl(initial?.logo_path ?? null) : null;
  // The wide cover photo: picked and cropped wide, then made smaller before it is uploaded.
  const [coverDraft, setCoverDraft] = useState<LogoChange['draft']>(null);
  const [coverRemoved, setCoverRemoved] = useState(false);
  const [coverError, setCoverError] = useState('');
  const pickCover = async () => {
    setCoverError('');
    const result = await launchPhotoPicker({ mediaTypes: ['images'], allowsEditing: true, aspect: [12, 5], quality: 0.8, exif: false });
    if (!result) return;
    if (result.canceled || !result.assets[0]) return;
    const picked = result.assets[0];
    const shrunk = await shrinkPhoto(picked, 1200, 0.8);
    const mimeType = (shrunk?.mimeType ?? picked.mimeType ?? 'image/jpeg').toLowerCase();
    const extension = ({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' } as Record<string, string>)[mimeType];
    if (!extension) { setCoverError('اختار صورة JPEG أو PNG أو WebP.'); return; }
    if (!shrunk && picked.fileSize && picked.fileSize > 3 * 1024 * 1024) { setCoverError('حجم الصورة أكبر من 3 ميغابايت.'); return; }
    setCoverDraft({ uri: shrunk?.uri ?? picked.uri, mimeType, extension }); setCoverRemoved(false);
  };
  const shownCover = coverDraft ? coverDraft.uri : !coverRemoved ? coverUrl(initial?.cover_path) : null;
  const addTag = () => { const t = tagText.trim().slice(0, 24); if (t && tags.length < 8 && !tags.includes(t)) setTags([...tags, t]); setTagText(''); };
  const valid = name.trim().length > 0 && area.trim().length > 0 && phoneOk;
  return <View style={part ? { ...rtl, gap: 16 } : { ...rtl, gap: 16, padding: 14, borderRadius: 19, borderWidth: 1, borderColor: p.border, backgroundColor: p.surface }}>
    {show('basic') ? <>
    <Field p={p} label="اسم المحل" value={name} onChange={setName} max={60} placeholder="مثال: بزورية الرفاعي" />
    <Chips p={p} label="نوع المحل" options={STORE_KINDS.map((k) => ({ key: k.key, label: k.label }))} value={kind} onChange={setKind} />
    <Field p={p} label="المنطقة" value={area} onChange={setArea} max={80} placeholder="مثال: الميدان · دمشق" />
    </> : null}
    {show('hours') ? <>
    {phoneSupported ? <View style={{ gap: 6 }}><Field p={p} label="رقم المحل (للإدارة فقط)" value={phoneText} onChange={setPhoneText} max={20} placeholder="مثال: 0944123456" />
      <Text style={{ color: phoneOk ? p.muted : p.danger, fontSize: 12, textAlign: 'right', lineHeight: 18 }}>{phoneOk ? 'ما بيظهر للزباين ولا للسائقين. بنستعملو لزر «اتصل بالمحل» لما المحل ما يرد.' : 'رقم غير صحيح. اكتب أرقام بس (7 لـ 15 رقم).'}</Text></View> : null}
    <View style={{ ...rtl, flexDirection: 'row', gap: 12 }}><HourSelect p={p} label="يفتح" value={open} onChange={setOpen} /><HourSelect p={p} label="يسكّر" value={close} onChange={setClose} /></View>
    <Text style={{ color: p.muted, fontSize: 12, textAlign: 'right' }}>الدوام: {hoursLabel({ openHour: open, closeHour: close })} · بتوقيت دمشق. نفس وقت الفتح والإغلاق = طول اليوم.</Text>
    </> : null}
    {show('look') ? <>
    <View style={{ gap: 7 }}><Label p={p}>كلمات للبحث</Label>
      <View style={{ ...rtl, flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{tags.map((t) => <Pressable key={t} onPress={() => setTags(tags.filter((x) => x !== t))} accessibilityRole="button" accessibilityLabel={`حذف الكلمة ${t}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, minHeight: 38, borderRadius: 19, backgroundColor: p.raised, borderWidth: 1, borderColor: p.border }}><Text style={{ color: p.text, fontSize: 13, fontWeight: '800' }}>{t}</Text><Text style={{ color: p.muted, fontSize: 12, fontWeight: '900' }}>✕</Text></Pressable>)}</View>
      <TextInput value={tagText} onChangeText={(v) => setTagText(v.slice(0, 24))} onSubmitEditing={addTag} onBlur={addTag} returnKeyType="done" placeholder="اكتب كلمة واضغط تم (مثال: خضار)" placeholderTextColor={p.muted} accessibilityLabel="كلمة بحث" style={{ color: p.text, backgroundColor: p.bg, borderColor: p.border, borderWidth: 1, borderRadius: 15, paddingHorizontal: 14, paddingVertical: 12, fontSize: 15, minHeight: 52, textAlign: 'right', writingDirection: 'rtl' }} /></View>
    {coversSupported ? <View style={{ gap: 7 }}><Label p={p}>صورة الغلاف (اختياري)</Label>
      <Pressable onPress={() => void pickCover()} accessibilityRole="button" accessibilityLabel={shownCover ? 'تغيير صورة الغلاف' : 'رفع صورة الغلاف'} style={{ aspectRatio: 12 / 5, borderRadius: 16, overflow: 'hidden', borderWidth: 1, borderStyle: shownCover ? 'solid' : 'dashed', borderColor: p.border, backgroundColor: p.bg, alignItems: 'center', justifyContent: 'center' }}>
        {shownCover ? <Image source={{ uri: shownCover }} contentFit="cover" style={{ width: '100%', height: '100%' }} accessibilityLabel="معاينة الغلاف" /> : <View style={{ alignItems: 'center', gap: 6 }}><View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: p.raised, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: p.accent, fontSize: 24, fontWeight: '900' }}>+</Text></View><Text style={{ color: p.muted, fontSize: 13, fontWeight: '700' }}>ما في غلاف لهلق</Text></View>}
      </Pressable>
      <View style={{ ...rtl, flexDirection: 'row', gap: 8 }}>
        <Pressable onPress={() => void pickCover()} accessibilityRole="button" style={{ flex: 1, minHeight: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: shownCover ? p.raised : p.accent, borderWidth: 1, borderColor: shownCover ? p.border : p.accent }}><Text style={{ color: shownCover ? p.text : p.onAccent, fontSize: 13.5, fontWeight: '900' }}>{shownCover ? 'تغيير الغلاف' : 'رفع صورة الغلاف'}</Text></Pressable>
        {shownCover ? <Pressable onPress={() => { setCoverDraft(null); setCoverRemoved(true); }} accessibilityRole="button" accessibilityLabel="إزالة الغلاف" style={{ flex: 1, minHeight: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: p.danger, backgroundColor: p.dangerBg }}><Text style={{ color: p.danger, fontSize: 13.5, fontWeight: '900' }}>إزالة الغلاف</Text></Pressable> : null}
      </View>
      <Text style={{ color: coverError ? p.danger : p.muted, fontSize: 12, textAlign: 'right', lineHeight: 18 }}>{coverError || 'صورة بالعرض، متل صورة المحل من برّا أو أطيب صحن عندو. أحسن مقاس 1200×500. بتطلع ببطاقة المحل وبراس صفحتو.'}</Text></View> : null}
    <View style={{ gap: 7 }}><Label p={p}>شعار المحل (اختياري)</Label>
      <View style={{ ...rtl, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ width: 72, height: 72, borderRadius: 36, overflow: 'hidden', borderWidth: 1, borderColor: p.border, backgroundColor: p.bg, alignItems: 'center', justifyContent: 'center' }}>{shownLogo ? <Image source={{ uri: shownLogo }} contentFit="cover" style={{ width: '100%', height: '100%' }} accessibilityLabel="معاينة الشعار" /> : <Sym name={ICON_SYMBOL[icon]} size={30} color={p.muted} />}</View>
        <View style={{ flex: 1, gap: 8 }}>
          <Pressable onPress={() => void pickLogo()} accessibilityRole="button" style={{ minHeight: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: p.raised, borderWidth: 1, borderColor: p.border }}><Text style={{ color: p.text, fontSize: 13.5, fontWeight: '900' }}>{shownLogo ? 'تغيير الصورة' : 'رفع صورة'}</Text></Pressable>
          {shownLogo ? <Pressable onPress={() => { setLogoDraft(null); setLogoRemoved(true); }} accessibilityRole="button" accessibilityLabel="إزالة الشعار" style={{ minHeight: 40, borderRadius: 14, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: p.danger, backgroundColor: p.dangerBg }}><Text style={{ color: p.danger, fontSize: 13, fontWeight: '900' }}>إزالة الصورة</Text></Pressable> : null}
        </View>
      </View>
      <Text style={{ color: p.muted, fontSize: 12, textAlign: 'right', lineHeight: 18 }}>{logoError || 'إذا ما رفعت صورة، بيظهر المحل بالأيقونة اللي بتختارها تحت.'}</Text></View>
    <View style={{ gap: 7 }}><Label p={p}>الأيقونة واللون</Label>
      <View style={{ ...rtl, flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{STORE_ICONS.map((i) => { const on = icon === i.key; return <Pressable key={i.key} onPress={() => setIcon(i.key)} accessibilityRole="button" accessibilityLabel={i.label} accessibilityState={{ selected: on }} style={{ width: 48, height: 48, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? p.accent : p.bg, borderWidth: 1, borderColor: on ? p.accent : p.border }}><Sym name={ICON_SYMBOL[i.key]} size={22} color={on ? p.onAccent : p.text} /></Pressable>; })}</View>
      <View style={{ ...rtl, flexDirection: 'row', justifyContent: 'space-between', gap: 8, marginTop: 4 }}>{STORE_TONES.map((t) => { const on = tone === t; const c = STORE_TONE_COLORS[t]; return <Pressable key={t} onPress={() => setTone(t)} accessibilityRole="button" accessibilityLabel={`لون ${t}`} accessibilityState={{ selected: on }} style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: c.bg, borderWidth: on ? 3 : 1, borderColor: on ? p.text : p.border }} />; })}</View></View>
    </> : null}
    <SaveBtn p={p} label={initial ? 'حفظ التعديلات' : 'إضافة المحل'} disabled={!valid} busy={busy} onPress={() => onSave({ name: name.trim(), kind, area: area.trim(), open_hour: open, close_hour: close, tags, icon, tone }, { draft: logoDraft, remove: logoRemoved }, phone, { draft: coverDraft, remove: coverRemoved })} />
  </View>;
}

export type ItemValues = { category: string; name: string; unit: string; description: string | null; emoji: string; fixed_price_minor: number | null; offer_price_minor?: number | null };
export type ItemPhotoChange = { draft: ShrunkPhoto | null; remove: boolean };
const ITEM_UNITS = ['كيلو', 'غرام', 'حبة', 'عبوة', 'كيس', 'ربطة', 'صحن', 'وجبة', 'سندويشة', 'لتر', 'قطعة', 'علبة', 'باكيت', 'قارورة', 'صندوق', 'زوج', 'دستة', 'كوب', 'نفر', 'فروج'];
const UNIT_GROUPS: { title: string; units: string[] }[] = [
  { title: 'الوزن والسوائل', units: ['كيلو', 'غرام', 'لتر', 'كوب', 'قارورة'] },
  { title: 'العدد والتغليف', units: ['حبة', 'قطعة', 'زوج', 'دستة', 'عبوة', 'علبة', 'كيس', 'باكيت', 'صندوق', 'ربطة'] },
  { title: 'الوجبات الجاهزة', units: ['صحن', 'وجبة', 'سندويشة', 'نفر', 'فروج'] },
];
const CATEGORY_GROUPS: { title: string; match: RegExp }[] = [
  { title: 'مكسرات وتسالي', match: /مكسرات|بزر|تسالي|فواكه مجففة|تمور|ملبس|ضيافة/i },
  { title: 'بهارات وأعشاب', match: /بهارات|خلطات|زعتر|أعشاب|زهورات/i },
  { title: 'حبوب وبقوليات', match: /رز|برغل|حبوب|بقوليات|طحين|سميد|بذور/i },
  { title: 'مشروبات', match: /قهوة|بن|شاي|متة|مشروبات/i },
  { title: 'مونة ومستلزمات', match: /مونة|مرطبانات|عسل|دبس|طحينة|حلويات|خبز|ناشفة|زيوت|خلّ|خل |صلصات/i },
];
/** owner: the shop owner's form (name, category, unit, price, photo); the description and the emoji stay as the administrators set them. */
export function ItemSheet({ p, busy, fixedPriceRequired, photoSupported, offerSupported, initial, categories, onSave, onClose, onDelete, owner }: { owner?: boolean; p: Palette; busy: boolean; fixedPriceRequired: boolean; photoSupported: boolean; offerSupported: boolean; initial: AItem | null; categories: string[]; onSave: (v: ItemValues, photo: ItemPhotoChange) => void; onClose: () => void; onDelete?: () => void }) {
  const toast = useAppToast();
  // The item photo: picked square, made smaller, uploaded on save.
  const [photoDraft, setPhotoDraft] = useState<ShrunkPhoto | null>(null);
  const [photoRemoved, setPhotoRemoved] = useState(false);
  const [pickingPhoto, setPickingPhoto] = useState(false);
  const [photoError, setPhotoError] = useState('');
  const pickPhoto = async () => {
    setPickingPhoto(true);
    try {
      const picked = await launchPhotoPicker({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.75, exif: false });
      if (!picked || picked.canceled || !picked.assets[0]) return;
      const shrunk = await shrinkPhoto(picked.assets[0], 720, 0.58);
      if (!shrunk) { toast('ما قدرنا نضغط الصورة. جرّب صورة ثانية.'); setPhotoError('ما قدرنا نضغط الصورة. جرّب صورة ثانية.'); return; }
      setPhotoDraft(shrunk); setPhotoRemoved(false); setPhotoError('');
    } catch { toast('ما قدرنا نفتح الصور. حاول مرة ثانية.'); setPhotoError('ما قدرنا نفتح الصور. حاول مرة ثانية.'); }
    finally { setPickingPhoto(false); }
  };
  const shownPhoto = photoDraft ? photoDraft.uri : initial?.image_path && !photoRemoved ? storeItemImageUrl(initial.image_path) : null;
  const [category, setCategory] = useState(initial?.category ?? categories[0] ?? '');
  const [customUnit, setCustomUnit] = useState(!!initial?.unit && !ITEM_UNITS.includes(initial.unit));
  const [categoryQuery, setCategoryQuery] = useState('');
  const [showMoreUnits, setShowMoreUnits] = useState(false);
  const [name, setName] = useState(initial?.name ?? '');
  const [unit, setUnit] = useState(initial?.unit ?? (fixedPriceRequired ? 'وجبة' : 'كيلو'));
  const [description, setDescription] = useState(initial?.description ?? '');
  const [emoji, setEmoji] = useState(initial?.emoji ?? '🛒');
  const [fixedPriceText, setFixedPriceText] = useState(initial?.fixed_price_minor ? poundsField(initial.fixed_price_minor) : ''); // typed in pounds, kept in hundredths
  const fixedPrice = fixedPriceText.trim() ? parseAmount(fixedPriceText, MAX_FIXED_PRICE) : null;
  const fixedPriceInvalid = !!fixedPriceText.trim() && fixedPrice === null;
  // The offer price: what customers pay while it is set; the usual price shows crossed out beside it.
  const [offerPriceText, setOfferPriceText] = useState(initial?.offer_price_minor ? poundsField(initial.offer_price_minor) : '');
  const offerPrice = offerPriceText.trim() ? parseAmount(offerPriceText, MAX_FIXED_PRICE) : null;
  const offerPriceInvalid = offerSupported && fixedPrice !== null && !!offerPriceText.trim() && (offerPrice === null || offerPrice >= fixedPrice);
  const valid = !!(category.trim() && name.trim() && unit.trim() && emoji.trim()) && !fixedPriceInvalid && (!fixedPriceRequired || fixedPrice !== null) && !offerPriceInvalid;
  const filteredCategories = categories.filter((item) => item.includes(categoryQuery.trim()));
  const groupedCategories = CATEGORY_GROUPS.map((group) => ({ title: group.title, items: filteredCategories.filter((item) => group.match.test(item)) })).filter((group) => group.items.length > 0);
  const otherCategories = filteredCategories.filter((item) => !CATEGORY_GROUPS.some((group) => group.match.test(item)));
  const quickUnits = fixedPriceRequired ? ['وجبة', 'سندويشة', 'صحن', 'قطعة'] : ['كيلو', 'غرام', 'حبة', 'عبوة'];
  const shownQuickUnits = [...new Set([...quickUnits, ...(!customUnit && unit && !quickUnits.includes(unit) ? [unit] : [])])];
  return <Sheet_ p={p} title={initial ? 'تعديل الصنف' : 'صنف جديد'} onClose={onClose}>
    <Field p={p} label="اسم الصنف" value={name} onChange={setName} max={60} placeholder="مثال: بندورة" />
    {photoSupported ? <View style={{ gap: 7 }}><Label p={p}>صورة الصنف (اختيارية)</Label>
      <View style={{ ...rtl, flexDirection: 'row', alignItems: 'center', gap: 12, padding: 10, borderRadius: 16, borderWidth: 1, borderColor: p.border, backgroundColor: p.bg }}>
        <View style={{ width: 82, height: 82, borderRadius: 15, backgroundColor: p.raised, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>{shownPhoto ? <Image key={shownPhoto} source={{ uri: shownPhoto }} contentFit="cover" cachePolicy="memory-disk" style={{ width: '100%', height: '100%' }} accessibilityLabel="صورة الصنف" /> : <Text style={{ fontSize: 31 }}>{emoji || '🛒'}</Text>}</View>
        <View style={{ flex: 1, gap: 8 }}>
          <Pressable disabled={busy || pickingPhoto} onPress={() => void pickPhoto()} accessibilityRole="button" style={{ minHeight: 44, borderRadius: 13, borderWidth: 1, borderColor: p.border, backgroundColor: p.surface, alignItems: 'center', justifyContent: 'center', opacity: busy || pickingPhoto ? 0.5 : 1 }}>{pickingPhoto ? <ActivityIndicator color={p.text} /> : <Text style={{ color: p.text, fontSize: 13.5, fontWeight: '900' }}>{shownPhoto ? 'تغيير الصورة' : '＋ اختيار صورة'}</Text>}</Pressable>
          {shownPhoto ? <Pressable disabled={busy || pickingPhoto} onPress={() => { setPhotoDraft(null); setPhotoRemoved(!!initial?.image_path); }} accessibilityRole="button" style={{ minHeight: 32, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: p.danger, fontSize: 12, fontWeight: '800' }}>إزالة الصورة</Text></Pressable> : <Text style={{ color: p.muted, fontSize: 11, lineHeight: 16, textAlign: 'right' }}>بنصغّر الصورة قبل رفعها. بلا صورة بيظهر الإيموجي.</Text>}
        </View>
      </View>
      {photoError ? <Text style={{ color: p.danger, fontSize: 12.5, fontWeight: '800', textAlign: 'right' }}>{photoError}</Text> : null}
    </View> : null}
    <View style={{ gap: 8 }}><Label p={p}>القسم</Label>
      <View style={{ ...rtl, flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 38, paddingHorizontal: 10, borderRadius: 12, backgroundColor: p.raised }}><Text style={{ color: p.muted, fontSize: 12 }}>القسم المختار</Text><Text numberOfLines={1} style={{ color: p.accent, fontSize: 13, fontWeight: '900', flex: 1, textAlign: 'right' }}>{category || '—'}</Text></View>
      <TextInput value={categoryQuery} onChangeText={(value) => { const next = value.slice(0, 40); setCategoryQuery(next); if (!categories.length) setCategory(next.trim()); }} maxLength={40} placeholder="ابحث عن قسم أو اكتب قسماً جديداً" placeholderTextColor={p.muted} accessibilityLabel="ابحث عن قسم أو اكتب قسماً جديداً" style={{ color: p.text, backgroundColor: p.bg, borderColor: p.border, borderWidth: 1, borderRadius: 15, paddingHorizontal: 14, paddingVertical: 11, fontSize: 15, minHeight: 48, textAlign: 'right', writingDirection: 'rtl' }} />
      {categories.length ? <View style={{ gap: 10, marginTop: 2 }}>
        {groupedCategories.map((group) => <View key={group.title} style={{ gap: 7 }}><Text style={{ color: p.muted, fontSize: 12, fontWeight: '900', textAlign: 'right' }}>{group.title}</Text><View style={{ ...rtl, flexDirection: 'row', flexWrap: 'wrap', gap: 7 }}>{group.items.map((item) => { const selected = category === item; return <Pressable key={item} onPress={() => { setCategory(item); setCategoryQuery(''); }} accessibilityRole="button" accessibilityState={{ selected }} style={{ ...rtl, flexDirection: 'row', alignItems: 'center', gap: 7, minHeight: 42, maxWidth: '100%', paddingHorizontal: 11, borderRadius: 14, backgroundColor: selected ? p.raised : p.bg, borderWidth: 1, borderColor: selected ? p.accent : p.border }}><Text numberOfLines={2} style={{ color: selected ? p.accent : p.text, fontSize: 12.5, fontWeight: '800', textAlign: 'right', flexShrink: 1 }}>{item}</Text>{selected ? <Text style={{ color: p.accent, fontSize: 13, fontWeight: '900' }}>✓</Text> : null}</Pressable>; })}</View></View>)}
        {otherCategories.length ? <View style={{ gap: 7 }}><Text style={{ color: p.muted, fontSize: 12, fontWeight: '900', textAlign: 'right' }}>أقسام أخرى</Text><View style={{ ...rtl, flexDirection: 'row', flexWrap: 'wrap', gap: 7 }}>{otherCategories.map((item) => { const selected = category === item; return <Pressable key={item} onPress={() => { setCategory(item); setCategoryQuery(''); }} accessibilityRole="button" accessibilityState={{ selected }} style={{ ...rtl, flexDirection: 'row', alignItems: 'center', gap: 7, minHeight: 42, maxWidth: '100%', paddingHorizontal: 11, borderRadius: 14, backgroundColor: selected ? p.raised : p.bg, borderWidth: 1, borderColor: selected ? p.accent : p.border }}><Text numberOfLines={2} style={{ color: selected ? p.accent : p.text, fontSize: 12.5, fontWeight: '800', textAlign: 'right', flexShrink: 1 }}>{item}</Text>{selected ? <Text style={{ color: p.accent, fontSize: 13, fontWeight: '900' }}>✓</Text> : null}</Pressable>; })}</View></View> : null}
        {categoryQuery.trim() && !categories.includes(categoryQuery.trim()) ? <Pressable onPress={() => { setCategory(categoryQuery.trim()); setCategoryQuery(''); }} accessibilityRole="button" style={{ ...rtl, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', minHeight: 42, borderRadius: 13, borderWidth: 1, borderColor: p.accent, backgroundColor: p.raised, paddingHorizontal: 12 }}><Text style={{ color: p.accent, fontSize: 13, fontWeight: '900', textAlign: 'right' }}>＋ استخدام القسم الجديد: {categoryQuery.trim()}</Text></Pressable> : null}
        {categoryQuery.trim() && filteredCategories.length === 0 && categories.includes(categoryQuery.trim()) === false ? <Text style={{ color: p.muted, fontSize: 12, textAlign: 'right' }}>اضغط الزر لإضافة هذا القسم.</Text> : null}
      </View> : <Text style={{ color: p.muted, fontSize: 12, textAlign: 'right' }}>اكتب اسم القسم الجديد.</Text>}
    </View>
    <View style={{ gap: 8 }}><Label p={p}>وحدة البيع</Label><Text style={{ color: p.muted, fontSize: 12, textAlign: 'right' }}>اختر الطريقة اللي رح يطلب فيها الزبون الصنف.</Text>
      <View style={{ ...rtl, flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{shownQuickUnits.map((option) => { const selected = !customUnit && unit === option; return <Pressable key={option} onPress={() => { setUnit(option); setCustomUnit(false); }} accessibilityRole="button" accessibilityState={{ selected }} style={{ minHeight: 42, paddingHorizontal: 13, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: selected ? p.accent : p.bg, borderWidth: 1, borderColor: selected ? p.accent : p.border }}><Text style={{ color: selected ? p.onAccent : p.text, fontSize: 13, fontWeight: '800' }}>{option}</Text></Pressable>; })}<Pressable onPress={() => { if (!customUnit) setUnit(''); setCustomUnit(true); }} accessibilityRole="button" accessibilityState={{ selected: customUnit }} style={{ minHeight: 42, paddingHorizontal: 13, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: customUnit ? p.accent : p.bg, borderWidth: 1, borderColor: customUnit ? p.accent : p.border }}><Text style={{ color: customUnit ? p.onAccent : p.text, fontSize: 13, fontWeight: '800' }}>أخرى</Text></Pressable></View>
      <Pressable onPress={() => setShowMoreUnits((shown) => !shown)} accessibilityRole="button" accessibilityState={{ expanded: showMoreUnits }} style={{ alignSelf: 'flex-start', minHeight: 36, justifyContent: 'center', paddingHorizontal: 8 }}><Text style={{ color: p.accent, fontSize: 12.5, fontWeight: '900' }}>{showMoreUnits ? 'إخفاء الوحدات الإضافية ↑' : 'وحدات أكثر ↓'}</Text></Pressable>
      {showMoreUnits ? <View style={{ gap: 10 }}>{UNIT_GROUPS.map((group) => { const options = group.units.filter((option) => !quickUnits.includes(option) && !shownQuickUnits.includes(option)); return options.length ? <View key={group.title} style={{ gap: 6 }}><Text style={{ color: p.muted, fontSize: 12, fontWeight: '900', textAlign: 'right' }}>{group.title}</Text><View style={{ ...rtl, flexDirection: 'row', flexWrap: 'wrap', gap: 7 }}>{options.map((option) => { const selected = !customUnit && unit === option; return <Pressable key={option} onPress={() => { setUnit(option); setCustomUnit(false); }} accessibilityRole="button" accessibilityState={{ selected }} style={{ minHeight: 40, paddingHorizontal: 12, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: selected ? p.accent : p.bg, borderWidth: 1, borderColor: selected ? p.accent : p.border }}><Text style={{ color: selected ? p.onAccent : p.text, fontSize: 12.5, fontWeight: '800' }}>{option}</Text></Pressable>; })}</View></View> : null; })}</View> : null}
      {customUnit ? <TextInput value={unit} onChangeText={(value) => setUnit(value.slice(0, 20))} maxLength={20} placeholder="اكتب وحدة مخصصة" placeholderTextColor={p.muted} accessibilityLabel="وحدة مخصصة" style={{ color: p.text, backgroundColor: p.bg, borderColor: p.border, borderWidth: 1, borderRadius: 15, paddingHorizontal: 14, paddingVertical: 11, fontSize: 15, minHeight: 48, textAlign: 'right', writingDirection: 'rtl' }} /> : null}
    </View>
    <View style={{ gap: 7 }}><Label p={p}>{fixedPriceRequired ? 'السعر الثابت بالليرة الجديدة (مطلوب)' : 'السعر الثابت بالليرة الجديدة (اختياري)'}</Label><TextInput value={fixedPriceText} onChangeText={(value) => setFixedPriceText(amountFieldText(value))} keyboardType="number-pad" placeholder={fixedPriceRequired ? 'سعر الوجبة بالليرة الجديدة' : 'اتركه فارغاً للأصناف بالوزن أو المبلغ'} placeholderTextColor={p.muted} accessibilityLabel="السعر الثابت للصنف بالليرة الجديدة" style={{ color: p.text, backgroundColor: p.bg, borderColor: fixedPriceInvalid ? p.danger : p.border, borderWidth: 1, borderRadius: 15, paddingHorizontal: 14, paddingVertical: 12, fontSize: 15, minHeight: 52, textAlign: 'right', writingDirection: 'rtl' }} />{fixedPriceInvalid ? <Text style={{ color: p.danger, fontSize: 12, textAlign: 'right' }}>أدخل سعراً صحيحاً بالليرة الجديدة، لحد {amountLabel(MAX_FIXED_PRICE)}.</Text> : fixedPrice !== null ? <Text style={{ color: p.muted, fontSize: 12, lineHeight: 19, textAlign: 'right' }}>{amountLabel(fixedPrice)} / {unit || 'الوحدة'} · يعني {oldPoundsText(fixedPrice)} ليرة قديمة</Text> : fixedPriceRequired ? <Text style={{ color: p.muted, fontSize: 12, textAlign: 'right' }}>لا يمكن حفظ هالصنف بلا سعر ثابت.</Text> : null}</View>
    {offerSupported && fixedPrice !== null ? <View style={{ gap: 7 }}><Label p={p}>سعر العرض بالليرة الجديدة (اختياري)</Label><TextInput value={offerPriceText} onChangeText={(value) => setOfferPriceText(amountFieldText(value))} keyboardType="number-pad" placeholder="اتركه فارغاً إذا ما في عرض" placeholderTextColor={p.muted} accessibilityLabel="سعر العرض للصنف بالليرة الجديدة" style={{ color: p.text, backgroundColor: p.bg, borderColor: offerPriceInvalid ? p.danger : p.border, borderWidth: 1, borderRadius: 15, paddingHorizontal: 14, paddingVertical: 12, fontSize: 15, minHeight: 52, textAlign: 'right', writingDirection: 'rtl' }} />{offerPriceInvalid ? <Text style={{ color: p.danger, fontSize: 12, textAlign: 'right' }}>سعر العرض لازم يكون أقل من السعر الثابت ({amountLabel(fixedPrice)}).</Text> : offerPrice !== null ? <Text style={{ color: p.muted, fontSize: 12, textAlign: 'right' }}>الزبون بيدفع {amountLabel(offerPrice)} وبيشوف {amountLabel(fixedPrice)} مشطوبة. فضّي الحقل ليرجع السعر العادي.</Text> : null}</View> : null}
    {owner ? null : <Field p={p} label="وصف قصير (اختياري)" value={description} onChange={setDescription} max={80} />}
    {owner ? null : <Field p={p} label="إيموجي" value={emoji} onChange={setEmoji} max={8} />}
    <SaveBtn p={p} label="حفظ" disabled={!valid} busy={busy} onPress={() => onSave({ category: category.trim(), name: name.trim(), unit: unit.trim(), description: description.trim() || null, emoji: emoji.trim(), fixed_price_minor: fixedPrice, ...(offerSupported ? { offer_price_minor: fixedPrice !== null ? offerPrice : null } : {}) }, { draft: photoDraft, remove: photoRemoved })} />
    {onDelete ? <DeleteBtn p={p} label="حذف الصنف" onPress={onDelete} disabled={busy} /> : null}
  </Sheet_>;
}

type OfferValues = { item_id: string; need: number; reward: string; emoji: string; ends_at?: string | null };
function OfferSheet({ p, busy, items, initial, onSave, onClose, onDelete }: { p: Palette; busy: boolean; items: AItem[]; initial: AOffer | null; onSave: (v: OfferValues) => void; onClose: () => void; onDelete?: () => void }) {
  const [itemId, setItemId] = useState(initial?.item_id ?? items[0]?.id ?? '');
  const [need, setNeed] = useState(initial?.need ?? 2);
  const [reward, setReward] = useState(initial?.reward ?? '');
  const [emoji, setEmoji] = useState(initial?.emoji ?? '🎁');
  const keepable = !!initial?.ends_at;
  const [duration, setDuration] = useState(initial ? (keepable ? 'keep' : 'none') : 'none');
  const item = items.find((i) => i.id === itemId);
  const options = [...(keepable ? [{ key: 'keep', label: 'بدون تغيير' }] : []), ...DURATIONS.map((d) => ({ key: d.key, label: d.label }))];
  return <Sheet_ p={p} title={initial ? 'تعديل العرض' : 'عرض جديد'} onClose={onClose}>
    <Chips p={p} label="الصنف المربوط بالعرض" options={items.map((i) => ({ key: i.id, label: `${i.emoji} ${i.name}` }))} value={itemId} onChange={setItemId} />
    <Chips p={p} label="الكمية المطلوبة" options={Array.from({ length: 10 }, (_, n) => ({ key: n + 1, label: String(n + 1) }))} value={need} onChange={setNeed} />
    <Field p={p} label="الهدية" value={reward} onChange={setReward} max={60} placeholder="مثال: ربطة بقدونس مجاناً" />
    <Field p={p} label="إيموجي الهدية" value={emoji} onChange={setEmoji} max={8} />
    <Chips p={p} label="مدة العرض" options={options} value={duration} onChange={setDuration} />
    <Text style={{ color: p.muted, fontSize: 12.5, lineHeight: 19, textAlign: 'right' }}>الزبون بيشوف: «اطلب {need > 1 ? `${need} × ` : ''}{item?.name ?? '…'} وخد {reward || '…'}». الهدية بتنكتب بنص الطلب وعلى حساب المحل.</Text>
    <SaveBtn p={p} label="حفظ العرض" disabled={!itemId || !reward.trim()} busy={busy} onPress={() => { const base = { item_id: itemId, need, reward: reward.trim(), emoji: emoji.trim() || '🎁' }; onSave(duration === 'keep' ? base : { ...base, ends_at: endsIn(DURATIONS.find((d) => d.key === duration)?.days ?? null) }); }} />
    {onDelete ? <DeleteBtn p={p} label="حذف العرض" onPress={onDelete} disabled={busy} /> : null}
  </Sheet_>;
}
