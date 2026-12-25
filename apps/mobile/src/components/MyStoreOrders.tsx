import { useCallback, useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ActivityIndicator, AppState, Keyboard, KeyboardAvoidingView, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { Modal } from '@/components/TrackedModal';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppText as Text } from '@/components/AppText';
import { Label, SaveBtn, Sheet_, palettes, rtl, type Palette } from '@/components/AdminStores';
import { useAppToast } from '@/components/Toast';
import { asciiDigits } from '@/lib/driver-application';
import { isSchemaError } from '@/lib/postgrest-errors';
import { amountLabel, lineDetailLabel, orderTextTotal, parseOrderText } from '@/lib/stores';
import { amountFieldText, minorFromField, oldPoundsText, orderTextInPounds, poundsField } from '@/lib/money';
import { MoneyFieldHint } from '@/components/MoneyFieldHint';
import { supabase } from '@/lib/supabase';

// «طلبات المحل»: only for a shop the administrators switched «صاحب المحل بيقبل الطلبات» on for. An order priced by
// the administrators comes here first: the owner accepts it (price and preparation time) or refuses it with a
// reason, then marks it ready and hands it to the driver. Everything goes through the my_store_* functions; on a
// database without them, and for every other account, nothing is drawn and nothing is asked again.

export type ShopOrder = {
  id: string; request_text: string; is_urgent: boolean; status: string; store_status: 'new' | 'preparing' | 'ready' | 'picked' | 'rejected';
  prep_minutes: number | null; price_minor: number | null; sent_at: string | null; responded_at: string | null; ready_at: string | null;
  reject_reason: string | null; by_admin: boolean; driver_name: string | null; has_driver: boolean;
};
export type ShopFeed = { storeId: string; enabled: boolean; orders: ShopOrder[]; skewMs: number };

/** Notifications that are about the shop's own orders: tapping one opens «طلبات المحل». */
export const SHOP_OWNER_EVENTS: ReadonlySet<string> = new Set(['store_order_new', 'store_unanswered', 'store_order_cancelled', 'store_driver_coming', 'store_collected', 'store_accepted_for_you']);
export const PREP_CHOICES = [5, 10, 15, 20] as const;

const shopKey = (userId: string) => `labbayk-my-store-${userId}`; // written by «محلّي» when the account has a shop
const ENDED = new Set(['cancelled', 'delivered', 'settled', 'disputed']);
/** Where an order stands for the shop. */
export const shopStage = (order: Pick<ShopOrder, 'status' | 'store_status'>): 'new' | 'preparing' | 'ready' | 'done' => {
  if (order.status === 'cancelled' || order.store_status === 'picked' || order.store_status === 'rejected') return 'done';
  if (ENDED.has(order.status)) return 'done';
  return order.store_status;
};
const code = (id: string) => `#${id.slice(0, 6)}`;

/** The shop's orders for the signed-in owner. Asks nothing for an account that has no shop. */
export function useMyStoreOrders(userId: string, onNewOrder?: () => void) {
  // A new order that waits for the shop's answer opens by itself (like a new offer does for a driver).
  const seenNew = useRef(new Set<string>());
  const onNew = useRef(onNewOrder);
  useEffect(() => { onNew.current = onNewOrder; }, [onNewOrder]);
  const [feed, setFeed] = useState<ShopFeed | null>(null);
  const [owner, setOwner] = useState(false);
  const off = useRef(false);
  const loading = useRef(false);
  const loadedAt = useRef(0);

  const load = useCallback(async (): Promise<boolean> => {
    if (!supabase || off.current) return false;
    if (loading.current) return true;
    loading.current = true;
    loadedAt.current = Date.now();
    const { data, error } = await Promise.resolve(supabase.rpc('my_store_orders')).then((result) => result, () => ({ data: null, error: { message: 'network' } }));
    loading.current = false;
    if (error) { if (isSchemaError(error)) { off.current = true; setFeed(null); } return false; }
    const raw = data as { store_id: string; enabled: boolean; now: string; orders: ShopOrder[] } | null;
    if (!raw) { setFeed(null); setOwner(false); return true; }
    const serverNow = Date.parse(raw.now);
    setOwner(true);
    const list = Array.isArray(raw.orders) ? raw.orders : [];
    setFeed({ storeId: raw.store_id, enabled: !!raw.enabled, orders: list, skewMs: Number.isFinite(serverNow) ? serverNow - Date.now() : 0 });
    if (raw.enabled) {
      const fresh = list.filter((order) => shopStage(order) === 'new' && !seenNew.current.has(order.id));
      fresh.forEach((order) => seenNew.current.add(order.id));
      if (fresh.length) onNew.current?.();
    }
    return true;
  }, []);

  // An account known to have a shop asks at once. Every other account asks once, a moment after the app opened: a
  // shop linked to it since then is found without a visit to «حسابي» (the answer for everyone else is one empty row).
  useEffect(() => {
    let active = true;
    const later = setTimeout(() => { if (active && !loadedAt.current) void load(); }, 3000);
    void AsyncStorage.getItem(shopKey(userId)).catch(() => null).then((saved) => { if (active && saved) { setOwner(true); void load(); } });
    return () => { active = false; clearTimeout(later); };
  }, [userId, load]);

  const waiting = feed?.enabled ? feed.orders.filter((order) => shopStage(order) === 'new').length : 0;
  const working = feed?.enabled ? feed.orders.filter((order) => { const stage = shopStage(order); return stage === 'preparing' || stage === 'ready'; }).length : 0;
  const busyNow = waiting + working > 0;
  const enabled = !!feed?.enabled;
  // A safety net beside the notifications: often while an order is open, rarely otherwise, never in the background.
  useEffect(() => {
    if (!owner || !enabled) return;
    const timer = setInterval(() => { if (AppState.currentState === 'active') void load(); }, busyNow ? 20_000 : 120_000);
    return () => clearInterval(timer);
  }, [owner, enabled, busyNow, load]);
  // Back in the app: the owner's list is read again at once; any other account asks at most every ten minutes.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => { if (state === 'active' && Date.now() - loadedAt.current > (owner && enabled ? 5_000 : 10 * 60_000)) void load(); });
    return () => subscription.remove();
  }, [owner, enabled, load]);

  /** A notification about a shop order arrived, or the account was just found to have a shop. */
  const poke = useCallback(() => { setOwner(true); void load(); }, [load]);
  return { feed, owner, enabled, waiting, working, load, poke };
}
export type MyStoreOrdersState = ReturnType<typeof useMyStoreOrders>;

/** A bar for the owner on top of the customer screens while an order waits for an answer or is being prepared. */
export function MyStoreOrdersBar({ state, theme, onOpen }: { state: MyStoreOrdersState; theme: 'dark' | 'light'; onOpen: () => void }) {
  const p = palettes[theme];
  if (!state.enabled || state.waiting + state.working === 0) return null;
  const hot = state.waiting > 0;
  return <Pressable onPress={onOpen} accessibilityRole="button" accessibilityLabel={hot ? 'طلب جديد لمحلّك، افتح طلبات المحل' : 'طلبات المحل'} style={({ pressed }) => ({ ...rtl, flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: 14, marginTop: 6, marginBottom: 2, paddingHorizontal: 14, minHeight: 52, borderRadius: 16, borderWidth: 1, borderColor: hot ? p.goldFg : p.border, backgroundColor: hot ? p.goldBg : p.surface, opacity: pressed ? 0.8 : 1 })}>
    <Text style={{ fontSize: 19 }}>{hot ? '🔔' : '🧑‍🍳'}</Text>
    <Text numberOfLines={1} style={{ flex: 1, color: hot ? p.goldFg : p.text, fontSize: 14.5, fontWeight: '900', textAlign: 'right' }}>{hot ? (state.waiting === 1 ? 'طلب جديد ناطر ردّك' : `${state.waiting} طلبات ناطرة ردّك`) : (state.working === 1 ? 'طلب قيد التحضير بمحلّك' : `${state.working} طلبات قيد التحضير بمحلّك`)}</Text>
    <View style={{ paddingHorizontal: 13, minHeight: 34, borderRadius: 11, backgroundColor: hot ? p.goldFg : p.raised, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: hot ? p.goldBg : p.text, fontSize: 13, fontWeight: '900' }}>افتح</Text></View>
  </Pressable>;
}

const REJECT_REASONS = ['الصنف مو متوفر هلق', 'المحل مسكّر', 'ضغط شغل، ما منلحق'];
const errorText = (message: string) => /not waiting for the store/i.test(message) ? 'الطلب ما عاد ناطر ردّك (انقبل أو تلغى).'
  : /not being prepared/i.test(message) ? 'الطلب ما عاد قيد التحضير.'
  : /No driver has this order/i.test(message) ? 'لسا ما في سائق قبل الطلب.'
  : /Invalid price/i.test(message) ? 'السعر مو صحيح.'
  : 'ما زبطت. تأكد من الاتصال وجرّب مرة تانية.';

const many = (qty: string) => Number(qty) > 1;
function Items({ p, body }: { p: Palette; body: string }) {
  const { items, extra } = parseOrderText(body);
  if (!items.length) return <Text selectable style={{ color: p.text, fontSize: 15.5, fontWeight: '800', lineHeight: 25, textAlign: 'right' }}>{orderTextInPounds(body).trim()}</Text>;
  return <View>
    {items.map((item, index) => <View key={index} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingVertical: 7, borderTopWidth: index ? 1 : 0, borderTopColor: p.border }}>
      {/* The count is the first thing the shop reads: a big number of its own, lit up when it is more than one. */}
      <View accessibilityLabel={item.qty ? `العدد ${item.qty}` : undefined} style={{ minWidth: 46, height: 46, borderRadius: 13, paddingHorizontal: 6, backgroundColor: many(item.qty) ? p.accent : p.raised, borderWidth: 1, borderColor: many(item.qty) ? p.accent : p.border, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: many(item.qty) ? p.onAccent : p.text, fontSize: 24, lineHeight: 30, fontWeight: '900', fontVariant: ['tabular-nums'] }}>{item.qty ? item.qty : '•'}</Text></View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text selectable style={{ color: p.text, fontSize: 15.5, fontWeight: '900', lineHeight: 23, textAlign: 'right' }}>{item.name}</Text>
        {item.detail ? <Text style={{ color: p.muted, fontSize: 12.5, lineHeight: 19, textAlign: 'right' }}>{lineDetailLabel(item.detail, item.qty)}</Text> : null}
        {item.note ? <Text selectable style={{ color: p.goldFg, fontSize: 13, fontWeight: '800', lineHeight: 20, textAlign: 'right' }}>📝 {item.note}</Text> : null}
      </View>
    </View>)}
    {extra ? <View style={{ marginTop: 6, padding: 10, borderRadius: 12, backgroundColor: p.raised }}><Text style={{ color: p.muted, fontSize: 11.5, fontWeight: '800', textAlign: 'right' }}>ملاحظة الزبون</Text><Text selectable style={{ color: p.text, fontSize: 14, lineHeight: 22, textAlign: 'right' }}>{extra}</Text></View> : null}
  </View>;
}

const menuPrice = (body: string): number | null => { const total = orderTextTotal(parseOrderText(body).items); return total && total.complete ? total.total : null; };
const minutesSince = (iso: string | null, now: number) => (iso ? Math.max(0, Math.floor((now - Date.parse(iso)) / 60_000)) : 0);

/** The whole «طلبات المحل» page; it covers the customer screens and closes with «رجوع». */
export function MyStoreOrdersPage({ state, theme, onClose, bottomInset = 0 }: { state: MyStoreOrdersState; theme: 'dark' | 'light'; onClose: () => void; bottomInset?: number }) {
  const p = palettes[theme];
  const toast = useAppToast();
  const { feed, load } = state;
  const [first, setFirst] = useState(!feed);
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  // The new-order sheet: the order the owner tapped, else the first new order he has not put aside yet.
  const [picked, setPicked] = useState<string | null>(null);
  const [aside, setAside] = useState<string[]>([]);
  const [sheetError, setSheetError] = useState('');
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => { void load().then(() => setFirst(false)); }, [load]);
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 15_000); return () => clearInterval(timer); }, []);
  const refresh = async () => { setRefreshing(true); const ok = await load(); setRefreshing(false); if (!ok) toast('ما قدرنا نحدّث. تأكد من الاتصال.'); };
  const serverNow = now + (feed?.skewMs ?? 0);

  const call = async (orderId: string, fn: 'my_store_respond_order' | 'my_store_mark_order_ready' | 'my_store_hand_order', args: Record<string, unknown>, done: string): Promise<boolean> => {
    if (busy || !supabase) return false;
    setBusy(orderId); setSheetError('');
    const { error } = await Promise.resolve(supabase.rpc(fn as never, { p_order_id: orderId, ...args } as never)).then((result) => result as { error: { message: string } | null }, () => ({ error: { message: 'network' } }));
    if (error) { const text = errorText(error.message); setSheetError(text); toast(text); void load(); setBusy(null); return false; }
    await load();
    setBusy(null);
    toast(done);
    return true;
  };
  const box = { borderRadius: 19, borderWidth: 1, borderColor: p.border, backgroundColor: p.surface, padding: 14, gap: 11 } as const;
  const chip = (text: string, bg: string, fg: string) => <View style={{ paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10, backgroundColor: bg }}><Text style={{ color: fg, fontSize: 11.5, fontWeight: '900' }}>{text}</Text></View>;
  const head = (order: ShopOrder, tag: ReactNode) => <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}><Text style={{ color: p.text, fontSize: 16.5, fontWeight: '900' }}>طلب {code(order.id)}</Text>{order.is_urgent ? chip('مستعجل', p.dangerBg, p.danger) : null}</View>
    {tag}
  </View>;
  const bigButton = (label: string, onPress: () => void, orderId: string, tone: 'accent' | 'plain' = 'accent') => <Pressable disabled={!!busy} onPress={onPress} accessibilityRole="button" style={({ pressed }) => ({ minHeight: 54, borderRadius: 17, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12, backgroundColor: tone === 'accent' ? p.accent : p.raised, borderWidth: tone === 'accent' ? 0 : 1, borderColor: p.border, opacity: busy ? 0.5 : pressed ? 0.8 : 1 })}>{busy === orderId ? <ActivityIndicator color={tone === 'accent' ? p.onAccent : p.text} /> : <Text style={{ color: tone === 'accent' ? p.onAccent : p.text, fontSize: 16, fontWeight: '900', textAlign: 'center' }}>{label}</Text>}</Pressable>;
  const moneyRow = (label: string, amount: number | null) => <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, paddingHorizontal: 12, minHeight: 46, borderRadius: 14, backgroundColor: p.raised }}>
    <Text style={{ color: p.muted, fontSize: 13.5, fontWeight: '800' }}>{label}</Text>
    <Text style={{ color: p.text, fontSize: 16.5, fontWeight: '900' }}>{amount ? amountLabel(amount) : '—'}</Text>
  </View>;

  const orders = feed?.enabled ? feed.orders : [];
  const fresh = orders.filter((order) => shopStage(order) === 'new');
  const preparing = orders.filter((order) => shopStage(order) === 'preparing');
  const ready = orders.filter((order) => shopStage(order) === 'ready');
  const done = orders.filter((order) => shopStage(order) === 'done');
  const section = (title: string) => <Text style={{ color: p.muted, fontSize: 13, fontWeight: '900', textAlign: 'right', marginTop: 4 }}>{title}</Text>;
  const driverLine = (order: ShopOrder) => <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
    <Text style={{ fontSize: 16 }}>{order.has_driver ? '🛵' : '🔎'}</Text>
    <Text style={{ flex: 1, color: order.has_driver ? p.okFg : p.muted, fontSize: 13.5, fontWeight: '800', textAlign: 'right' }}>{order.has_driver ? `السائق ${order.driver_name ?? ''} جاي لعندك`.replace(/\s+/g, ' ') : 'عم ندوّر على سائق…'}</Text>
  </View>;

  let body;
  if (!feed) {
    body = <View style={{ alignItems: 'center', padding: 30, gap: 14 }}>{first ? <ActivityIndicator color={p.accent} /> : <Text style={{ color: p.muted, textAlign: 'center', lineHeight: 23 }}>ما قدرنا نحمّل طلبات المحل. اسحب لتحت لتحدّث.</Text>}</View>;
  } else if (!feed.enabled) {
    body = <Text style={{ color: p.muted, textAlign: 'center', lineHeight: 23, padding: 30 }}>استقبال الطلبات مو مفعّل لمحلّك هلق. احكي مع الإدارة.</Text>;
  } else {
    body = <>
      {orders.length === 0 || fresh.length + preparing.length + ready.length === 0 ? <View style={[box, { alignItems: 'center', paddingVertical: 26 }]}><Text style={{ fontSize: 30 }}>🛎️</Text><Text style={{ color: p.text, fontSize: 15.5, fontWeight: '900', textAlign: 'center' }}>ما في طلبات هلق</Text><Text style={{ color: p.muted, fontSize: 13, lineHeight: 21, textAlign: 'center' }}>بس يجي طلب جديد بيرن جوالك وبيطلع هون.</Text></View> : null}

      {fresh.length ? section(`طلبات جديدة (${fresh.length})`) : null}
      {fresh.map((order) => <View key={order.id} style={[box, { borderColor: p.goldFg, borderWidth: 1.5 }]}>
        {head(order, chip(`ناطر من ${minutesSince(order.sent_at, serverNow)} د`, p.goldBg, p.goldFg))}
        <Items p={p} body={order.request_text} />
        {bigButton('ردّ عالطلب', () => { setSheetError(''); setPicked(order.id); }, order.id)}
      </View>)}

      {preparing.length ? section(`قيد التحضير (${preparing.length})`) : null}
      {preparing.map((order) => {
        const left = order.responded_at && order.prep_minutes ? Math.ceil((Date.parse(order.responded_at) + order.prep_minutes * 60_000 - serverNow) / 60_000) : null;
        return <View key={order.id} style={box}>
          {head(order, left === null ? null : left > 0 ? chip(`باقي ${left} د`, p.okBg, p.okFg) : chip('خلص الوقت', p.dangerBg, p.danger))}
          {order.by_admin ? <Text style={{ color: p.goldFg, backgroundColor: p.goldBg, fontSize: 13, fontWeight: '800', lineHeight: 20, textAlign: 'right', padding: 10, borderRadius: 12, overflow: 'hidden' }}>الإدارة قبلت هالطلب عنك. جهّزو واكبس «الطلب جاهز».</Text> : null}
          <Items p={p} body={order.request_text} />
          {moneyRow('بتقبض من السائق', order.price_minor)}
          {driverLine(order)}
          {bigButton('الطلب جاهز', () => void call(order.id, 'my_store_mark_order_ready', {}, 'تمام، خبّرنا السائق إنو الطلب جاهز.'), order.id)}
        </View>;
      })}

      {ready.length ? section(`جاهزة للتسليم (${ready.length})`) : null}
      {ready.map((order) => <View key={order.id} style={box}>
        {head(order, chip('جاهز', p.okBg, p.okFg))}
        <Items p={p} body={order.request_text} />
        {driverLine(order)}
        {order.has_driver
          ? bigButton(`سلّمتو للسائق وقبضت ${amountLabel(order.price_minor ?? 0)}`, () => void call(order.id, 'my_store_hand_order', {}, 'تم التسليم. يعطيك العافية.'), order.id)
          : moneyRow('بتقبض من السائق', order.price_minor)}
      </View>)}

      {done.length ? section('آخر 24 ساعة') : null}
      {done.length ? <View style={[box, { padding: 0, gap: 0, overflow: 'hidden' }]}>{done.map((order, index) => {
        const cancelled = order.status === 'cancelled';
        const rejected = order.store_status === 'rejected';
        return <View key={order.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 11, borderTopWidth: index ? 1 : 0, borderTopColor: p.border }}>
          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
            <Text style={{ color: p.text, fontSize: 14.5, fontWeight: '900', textAlign: 'right' }}>طلب {code(order.id)}</Text>
            <Text numberOfLines={2} style={{ color: p.muted, fontSize: 12.5, lineHeight: 19, textAlign: 'right' }}>{rejected ? `رفضتو: ${order.reject_reason ?? ''}` : cancelled ? 'تلغى الطلب' : `تسلّم للسائق · ${amountLabel(order.price_minor ?? 0)}`}</Text>
          </View>
          {rejected ? chip('مرفوض', p.dangerBg, p.danger) : cancelled ? chip('ملغى', p.raised, p.muted) : chip('تم', p.okBg, p.okFg)}
        </View>;
      })}</View> : null}
    </>;
  }

  const sheetOrder = fresh.find((order) => order.id === picked) ?? fresh.find((order) => !aside.includes(order.id)) ?? null;
  const closeSheet = () => { setPicked(null); setAside(fresh.map((order) => order.id)); };
  // The bottom bar stays visible under the page (bottomInset is its height).
  return <View style={[StyleSheet.absoluteFill, rtl, { bottom: bottomInset, zIndex: 61, elevation: 61, backgroundColor: p.bg }]} accessibilityViewIsModal={bottomInset === 0}>
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, paddingHorizontal: 18, paddingTop: 12, paddingBottom: 10 }}>
      <Text accessibilityRole="header" style={{ color: p.text, fontSize: 25, fontWeight: '900', textAlign: 'right' }}>طلبات المحل</Text>
      <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="رجوع" style={({ pressed }) => ({ minHeight: 42, paddingHorizontal: 16, borderRadius: 14, borderWidth: 1, borderColor: p.border, backgroundColor: p.surface, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.75 : 1 })}><Text style={{ color: p.text, fontSize: 14, fontWeight: '800' }}>رجوع</Text></Pressable>
    </View>
    <ScrollView contentContainerStyle={{ width: '100%', maxWidth: 520, alignSelf: 'center', gap: 12, paddingHorizontal: 18, paddingTop: 4, paddingBottom: 40 }} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} tintColor={p.accent} colors={[p.accent]} />}>
      {body}
    </ScrollView>
    {sheetOrder ? <NewOrderSheet key={sheetOrder.id} p={p} order={sheetOrder} waited={minutesSince(sheetOrder.sent_at, serverNow)} busy={busy === sheetOrder.id} error={sheetError} onClose={closeSheet}
      onAccept={(minutes, amount) => void call(sheetOrder.id, 'my_store_respond_order', { p_accept: true, p_prep_minutes: minutes, p_price_minor: amount }, sheetOrder.has_driver ? 'قبلت الطلب. السائق جاي لعندك.' : 'قبلت الطلب. عم ندوّر على سائق.')}
      onReject={(reason) => void call(sheetOrder.id, 'my_store_respond_order', { p_accept: false, p_reason: reason }, 'رفضت الطلب. خبّرنا الإدارة والزبون.')} /> : null}
  </View>;
}

/**
 * A new order for the shop, as a sheet from the bottom (like a new offer for a driver): what was ordered, an empty
 * «سعر الطلبية» field, the preparation time, then accept or refuse. The refusal reasons are a second face of the same
 * sheet, never a second window.
 */
function NewOrderSheet({ p, order, waited, busy, error, onAccept, onReject, onClose }: { p: Palette; order: ShopOrder; waited: number; busy: boolean; error: string; onAccept: (prepMinutes: number, priceMinor: number) => void; onReject: (reason: string) => void; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const scroll = useRef<ComponentRef<typeof ScrollView> | null>(null);
  const priceY = useRef(0);
  const typing = useRef<'price' | 'reason' | null>(null);
  const [text, setText] = useState('');
  const [prep, setPrep] = useState(10);
  const [refusing, setRefusing] = useState(false);
  const [picked, setPicked] = useState('');
  const [reasonText, setReasonText] = useState('');
  const amount = minorFromField(text) ?? 0; // typed in pounds, kept in hundredths
  const valid = amount > 0 && amount <= 100_000_000;
  const reason = (reasonText.trim() || picked).slice(0, 300);
  // The field being typed in stays above the keyboard: the price row goes to the top of what is left of the sheet.
  const reveal = useCallback(() => {
    if (typing.current === 'price') scroll.current?.scrollTo({ y: Math.max(0, priceY.current - 8), animated: true });
    else if (typing.current === 'reason') scroll.current?.scrollToEnd({ animated: true });
  }, []);
  // While the keyboard is up the sheet keeps only what the typing needs: «رفض الطلب» steps aside, and a tap
  // outside the sheet closes the keyboard, not the order.
  const [keyboardUp, setKeyboardUp] = useState(false);
  useEffect(() => {
    const shown = Keyboard.addListener('keyboardDidShow', () => { setKeyboardUp(true); setTimeout(reveal, 60); });
    const hidden = Keyboard.addListener('keyboardDidHide', () => setKeyboardUp(false));
    return () => { shown.remove(); hidden.remove(); };
  }, [reveal]);
  const focus = (field: 'price' | 'reason') => { typing.current = field; setTimeout(reveal, 300); };
  const close = busy ? () => {} : onClose;
  const tag = (label: string, bg: string, fg: string) => <View style={{ paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10, backgroundColor: bg }}><Text style={{ color: fg, fontSize: 12, fontWeight: '900' }}>{label}</Text></View>;

  return <Modal transparent statusBarTranslucent navigationBarTranslucent animationType="slide" onRequestClose={refusing && !busy ? () => setRefusing(false) : close}>
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : Platform.OS === 'android' ? 'height' : undefined} style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: p.scrim }}>
      <Pressable onPress={keyboardUp ? () => Keyboard.dismiss() : close} accessibilityLabel="إغلاق" style={{ flex: 1 }} />
      <View style={{ ...rtl, maxHeight: '92%', backgroundColor: p.sheet, borderTopLeftRadius: 28, borderTopRightRadius: 28, borderWidth: 1, borderColor: p.border, paddingHorizontal: 16, paddingTop: 10, paddingBottom: 16 + insets.bottom, gap: 12 }}>
        <View style={{ alignSelf: 'center', width: 44, height: 5, borderRadius: 3, backgroundColor: p.border }} />
        <ScrollView ref={scroll} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 12, paddingBottom: 4 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <Text accessibilityRole="header" style={{ color: p.text, fontSize: 21, fontWeight: '900' }}>{refusing ? 'ليش رفضت الطلب؟' : '🔔 طلب جديد'}</Text>
            {refusing ? null : tag(`ناطر من ${waited} د`, p.goldBg, p.goldFg)}
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}><Text style={{ color: p.muted, fontSize: 13.5, fontWeight: '800' }}>طلب {code(order.id)}</Text>{order.is_urgent ? tag('مستعجل', p.dangerBg, p.danger) : null}</View>
          {error ? <View accessibilityLiveRegion="polite" style={{ padding: 11, borderRadius: 14, borderWidth: 1, borderColor: p.danger, backgroundColor: p.dangerBg }}><Text style={{ color: p.danger, fontSize: 13.5, fontWeight: '800', lineHeight: 21, textAlign: 'right' }}>{error}</Text></View> : null}
          {refusing ? <>
            <View style={{ gap: 8 }}>{REJECT_REASONS.map((item) => { const on = !reasonText.trim() && picked === item; return <Pressable key={item} onPress={() => { setPicked(item); setReasonText(''); }} accessibilityRole="button" accessibilityState={{ selected: on }} style={{ minHeight: 48, borderRadius: 14, paddingHorizontal: 14, justifyContent: 'center', backgroundColor: on ? p.dangerBg : p.bg, borderWidth: 1, borderColor: on ? p.danger : p.border }}><Text style={{ color: on ? p.danger : p.text, fontSize: 14.5, fontWeight: '800', textAlign: 'right' }}>{item}</Text></Pressable>; })}</View>
            <View style={{ gap: 7 }}><Label p={p}>أو اكتب السبب</Label>
              <TextInput value={reasonText} onChangeText={(value) => setReasonText(value.slice(0, 300))} onFocus={() => focus('reason')} maxLength={300} placeholder="سبب تاني…" placeholderTextColor={p.muted} accessibilityLabel="سبب الرفض" style={{ color: p.text, backgroundColor: p.bg, borderColor: p.border, borderWidth: 1, borderRadius: 15, paddingHorizontal: 14, paddingVertical: 12, fontSize: 15, minHeight: 52, textAlign: 'right', writingDirection: 'rtl' }} />
            </View>
            <Text style={{ color: p.muted, fontSize: 12.5, lineHeight: 20, textAlign: 'right' }}>السبب بيوصل للإدارة وللزبون.</Text>
          </> : <>
            <View style={{ borderRadius: 16, borderWidth: 1, borderColor: p.border, backgroundColor: p.bg, paddingHorizontal: 12, paddingVertical: 5 }}><Items p={p} body={order.request_text} /></View>
            {/* The price is the one thing the shop types: one big number in the middle of its own card. */}
            <View onLayout={(event) => { priceY.current = event.nativeEvent.layout.y; }} style={{ alignItems: 'center', gap: 2, paddingHorizontal: 14, paddingTop: 12, paddingBottom: 12, borderRadius: 20, borderWidth: 1.5, borderColor: valid ? p.accent : p.border, backgroundColor: p.bg }}>
              <Text style={{ color: p.muted, fontSize: 13.5, fontWeight: '800' }}>سعر الطلبية</Text>
              <TextInput value={text ? Number(text).toLocaleString('en-US') : ''} onChangeText={(value) => setText(asciiDigits(value).replace(/\D/g, '').replace(/^0+/, '').slice(0, 7))} onFocus={() => focus('price')} keyboardType="number-pad" inputMode="numeric" maxLength={9} placeholder="0" placeholderTextColor={p.border} accessibilityLabel="سعر الطلبية" style={{ alignSelf: 'stretch', minWidth: 0, color: p.text, fontSize: 44, lineHeight: 54, fontWeight: '900', paddingVertical: 2, textAlign: 'center', writingDirection: 'ltr', fontVariant: ['tabular-nums'], outlineWidth: 0 }} />
              <Text style={{ color: p.muted, fontSize: 14, fontWeight: '800' }}>ليرة جديدة</Text>
              <MoneyFieldHint text={text} color={p.muted} align="center" />
            </View>
            <View style={{ gap: 9, padding: 14, borderRadius: 20, borderWidth: 1, borderColor: p.border, backgroundColor: p.bg }}>
              <Text style={{ color: p.muted, fontSize: 13.5, fontWeight: '800', textAlign: 'right' }}>⏱ بيجهز خلال</Text>
              <View style={{ flexDirection: 'row', gap: 8 }}>{PREP_CHOICES.map((minutes) => { const on = minutes === prep; return <Pressable key={minutes} onPress={() => setPrep(minutes)} accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={`${minutes} دقيقة`} style={{ flex: 1, minHeight: 54, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? p.accent : p.sheet, borderWidth: 1, borderColor: on ? p.accent : p.border }}><Text style={{ color: on ? p.onAccent : p.text, fontSize: 19, lineHeight: 23, fontWeight: '900', fontVariant: ['tabular-nums'] }}>{minutes}</Text><Text style={{ color: on ? p.onAccent : p.muted, fontSize: 11, fontWeight: '800' }}>دقيقة</Text></Pressable>; })}</View>
            </View>
          </>}
        </ScrollView>
        {refusing ? <>
          <Pressable disabled={reason.length < 3 || busy} onPress={() => onReject(reason)} accessibilityRole="button" style={{ minHeight: 54, borderRadius: 18, backgroundColor: p.danger, alignItems: 'center', justifyContent: 'center', opacity: reason.length < 3 || busy ? 0.45 : 1 }}>{busy ? <ActivityIndicator color={p.bg} /> : <Text style={{ color: p.bg, fontSize: 16, fontWeight: '900' }}>ارفض الطلب</Text>}</Pressable>
          <Pressable disabled={busy} onPress={() => setRefusing(false)} accessibilityRole="button" style={{ minHeight: 44, alignItems: 'center', justifyContent: 'center', opacity: busy ? 0.5 : 1 }}><Text style={{ color: p.muted, fontSize: 14.5, fontWeight: '800' }}>رجوع للطلب</Text></Pressable>
        </> : <>
          {/* The button repeats what is about to be sent, so the shop reads the price and the time once more before pressing. */}
          <Pressable disabled={!valid || busy} onPress={() => onAccept(prep, amount)} accessibilityRole="button" style={{ minHeight: 56, borderRadius: 18, paddingHorizontal: 10, backgroundColor: p.accent, alignItems: 'center', justifyContent: 'center', opacity: !valid || busy ? 0.45 : 1 }}>{busy ? <ActivityIndicator color={p.onAccent} /> : <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={{ color: p.onAccent, fontSize: 16, fontWeight: '900', fontVariant: ['tabular-nums'] }}>{valid ? `قبول · ${amountLabel(amount)} · جاهز خلال ${prep} د` : text ? 'السعر أكبر من المسموح' : 'اكتب سعر الطلبية لتقبل'}</Text>}</Pressable>
          {keyboardUp ? null : <Pressable disabled={busy} onPress={() => setRefusing(true)} accessibilityRole="button" style={({ pressed }) => ({ minHeight: 44, borderRadius: 14, borderWidth: 1, borderColor: p.danger, alignItems: 'center', justifyContent: 'center', opacity: busy ? 0.5 : pressed ? 0.75 : 1 })}><Text style={{ color: p.danger, fontSize: 14.5, fontWeight: '900' }}>رفض الطلب</Text></Pressable>}
        </>}
      </View>
    </KeyboardAvoidingView>
  </Modal>;
}

/** The administrators accept a waiting order for the shop, after reaching its owner: his price and his time. */
export function AcceptForStoreSheet({ theme, shopName, requestText, busy, onAccept, onClose }: { theme: 'dark' | 'light'; shopName: string; requestText: string; busy: boolean; onAccept: (prepMinutes: number, priceMinor: number) => void; onClose: () => void }) {
  const p = palettes[theme];
  const [prep, setPrep] = useState(10);
  const [text, setText] = useState(() => poundsField(menuPrice(requestText)));
  const amount = minorFromField(text) ?? 0; // typed in pounds, kept in hundredths
  const valid = amount > 0 && amount <= 100_000_000;
  return <Sheet_ p={p} title={`اقبل عن ${shopName}`} onClose={onClose}>
    <Text style={{ color: p.muted, fontSize: 13, lineHeight: 21, textAlign: 'right' }}>بعد ما تحكي مع صاحب المحل: حط السعر والوقت يلي قلّك عليهن. الطلب بيروح للسائقين، وصاحب المحل لازم يكبس «الطلب جاهز» بس يجهّزو.</Text>
    <View style={{ gap: 7 }}><Label p={p}>سعر الطلب عند المحل (بالليرة الجديدة)</Label>
      <TextInput value={text} onChangeText={(value) => setText(amountFieldText(value))} keyboardType="number-pad" inputMode="numeric" maxLength={10} placeholder="مثال: 430" placeholderTextColor={p.muted} accessibilityLabel="سعر الطلب عند المحل" style={{ color: p.text, backgroundColor: p.bg, borderColor: p.border, borderWidth: 1, borderRadius: 15, paddingHorizontal: 14, paddingVertical: 12, fontSize: 20, fontWeight: '900', minHeight: 56, textAlign: 'right' }} />
      {valid ? <Text style={{ color: p.muted, fontSize: 12.5, lineHeight: 19, textAlign: 'right' }}>{amountLabel(amount)} · يعني {oldPoundsText(amount)} ليرة قديمة</Text> : null}
    </View>
    <View style={{ gap: 7 }}><Label p={p}>جاهز خلال</Label>
      <View style={{ flexDirection: 'row', gap: 8 }}>{PREP_CHOICES.map((minutes) => { const on = minutes === prep; return <Pressable key={minutes} onPress={() => setPrep(minutes)} accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={`${minutes} دقيقة`} style={{ flex: 1, minHeight: 46, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? p.accent : p.bg, borderWidth: 1, borderColor: on ? p.accent : p.border }}><Text style={{ color: on ? p.onAccent : p.text, fontSize: 15, fontWeight: '900' }}>{minutes} د</Text></Pressable>; })}</View>
    </View>
    <SaveBtn p={p} label="اقبل الطلب عن المحل" disabled={!valid} busy={busy} onPress={() => onAccept(prep, amount)} />
  </Sheet_>;
}
