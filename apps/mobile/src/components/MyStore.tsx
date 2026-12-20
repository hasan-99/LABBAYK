import { useCallback, useEffect, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Image } from 'expo-image';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Switch, TextInput, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import { AppText as Text } from '@/components/AppText';
import { Field, HourSelect, ItemSheet, Label, SaveBtn, SheetError, Sheet_, Sym, normalizePhone, palettes, rtl, type AItem, type ItemPhotoChange, type ItemValues, type Palette } from '@/components/AdminStores';
import { useAppToast } from '@/components/Toast';
import { isSchemaError } from '@/lib/postgrest-errors';
import { storeItemImageUrl, storeLogoUrl } from '@/lib/stores-data';
import { amountLabel, hoursLabel, isFixedMenuStore, isSoldOut, kindLabel, localItemImage, type StoreKind } from '@/lib/stores';
import { supabase } from '@/lib/supabase';

// «محلّي»: the account an administrator linked to a shop edits that shop's catalogue here — its items (add, edit,
// hide, photo) and its hours, address and phone. It stays an ordinary customer account; orders come to it only when
// the administrators switched that on for the shop (see MyStoreOrders).
// Everything goes through the my_store* functions; on a database without them the card is simply not shown.

type MyShop = {
  store: { id: string; name: string; kind: StoreKind; area: string; open_hour: number; close_hour: number; visible: boolean; logo_path: string | null };
  phone: string | null;
  items: AItem[];
};
type Loaded = { kind: 'ready'; shop: MyShop | null } | { kind: 'off' } | { kind: 'failed' };

// The answer is kept for this run of the app: an account without a shop asks once, not on every visit to «حسابي».
const memory = new Map<string, { at: number; shop: MyShop | null }>();
const FRESH_MS = 5 * 60_000;
const ITEMS_STEP = 80;
const savedKey = (userId: string) => `labbayk-my-store-${userId}`;

async function fetchMyShop(userId: string): Promise<Loaded> {
  if (!supabase) return { kind: 'off' };
  const { data, error } = await Promise.resolve(supabase.rpc('my_store')).then((result) => result, () => ({ data: null, error: { message: 'network' } }));
  if (error) {
    if (!isSchemaError(error)) return { kind: 'failed' };
    // a database without the shop-owner functions: do not ask again on every visit
    memory.set(userId, { at: Date.now(), shop: null });
    return { kind: 'off' };
  }
  const shop = (data as MyShop | null) ?? null;
  memory.set(userId, { at: Date.now(), shop });
  // the shop's name alone: the card is drawn at once the next time the app opens
  void (shop ? AsyncStorage.setItem(savedKey(userId), shop.store.name) : AsyncStorage.removeItem(savedKey(userId))).catch(() => undefined);
  return { kind: 'ready', shop };
}

/** The «محلّي» card at the top of «حسابي». Draws nothing for an account that is not linked to a shop. */
export function MyStoreCard({ userId, cardStyle, buttonStyle, buttonTextStyle, textColor, mutedColor, raisedColor, onOpen, ordersCount = 0, onOpenOrders, onShopFound }: { ordersCount?: number; onOpenOrders?: () => void; onShopFound?: () => void; userId: string; cardStyle: StyleProp<ViewStyle>; buttonStyle: StyleProp<ViewStyle>; buttonTextStyle: StyleProp<TextStyle>; textColor: string; mutedColor: string; raisedColor: string; onOpen: () => void }) {
  const [name, setName] = useState<string | null>(() => memory.get(userId)?.shop?.store.name ?? null);
  const foundRef = useRef(onShopFound);
  useEffect(() => { foundRef.current = onShopFound; }, [onShopFound]);
  useEffect(() => {
    let active = true;
    const known = memory.get(userId);
    if (known && Date.now() - known.at < FRESH_MS) return;
    void (async () => {
      if (!known) {
        const saved = await AsyncStorage.getItem(savedKey(userId)).catch(() => null);
        if (active && saved) setName(saved);
      }
      const loaded = await fetchMyShop(userId);
      if (!active) return;
      if (loaded.kind === 'ready') { setName(loaded.shop?.store.name ?? null); if (loaded.shop) foundRef.current?.(); }
      else if (loaded.kind === 'off') setName(null);
    })();
    return () => { active = false; };
  }, [userId]);
  if (!name) return null;
  return <View style={[cardStyle, { gap: 10 }]}>
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 11 }}>
      <View style={{ width: 46, height: 46, borderRadius: 14, backgroundColor: raisedColor, alignItems: 'center', justifyContent: 'center' }}><Sym name="storefront" size={23} color={textColor} /></View>
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}><Text style={{ color: mutedColor, fontSize: 12.5, fontWeight: '800', textAlign: 'right' }}>محلّي</Text><Text numberOfLines={1} style={{ color: textColor, fontSize: 16.5, fontWeight: '900', textAlign: 'right' }}>{name}</Text></View>
    </View>
    <Text style={{ color: mutedColor, fontSize: 12.5, lineHeight: 20, textAlign: 'right' }}>عدّل أصنافك، ساعات العمل، والعنوان ورقم المحل.</Text>
    <Pressable onPress={onOpen} accessibilityRole="button" style={[buttonStyle, { marginTop: 0 }]}><Text style={buttonTextStyle}>إدارة محلّي</Text></Pressable>
    {onOpenOrders ? <Pressable onPress={onOpenOrders} accessibilityRole="button" style={({ pressed }) => ({ minHeight: 50, borderRadius: 16, borderWidth: 1, borderColor: mutedColor, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.75 : 1 })}><Text style={{ color: textColor, fontSize: 15, fontWeight: '900' }}>طلبات المحل{ordersCount ? ` (${ordersCount})` : ''}</Text></Pressable> : null}
  </View>;
}

type ShopSheet = { kind: 'info' } | { kind: 'item'; id: string | null } | null;

/** The whole «محلّي» page; it covers the customer screens and closes with «رجوع». */
export function MyStorePage({ userId, theme, onClose, onChanged }: { userId: string; theme: 'dark' | 'light'; onClose: () => void; onChanged?: (storeId: string) => void }) {
  const p = palettes[theme];
  const toast = useAppToast();
  const [shop, setShop] = useState<MyShop | null>(() => memory.get(userId)?.shop ?? null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed' | 'gone'>(() => (memory.get(userId)?.shop ? 'ready' : 'loading'));
  const [sheet, setSheet] = useState<ShopSheet>(null);
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [sheetError, setSheetError] = useState('');
  const [shown, setShown] = useState(ITEMS_STEP);
  const [pending, setPending] = useState<Record<string, boolean>>({});

  const load = useCallback(async () => {
    const loaded = await fetchMyShop(userId);
    if (loaded.kind === 'ready') { setShop(loaded.shop); setStatus(loaded.shop ? 'ready' : 'gone'); return true; }
    // what is on screen stays; an empty page says it could not load
    setStatus((current) => (current === 'ready' ? current : loaded.kind === 'off' ? 'gone' : 'failed'));
    return false;
  }, [userId]);
  useEffect(() => { void Promise.resolve().then(load); }, [load]);
  const refresh = async () => { setRefreshing(true); const ok = await load(); setRefreshing(false); if (!ok) toast('ما قدرنا نحدّث. تأكد من الاتصال.'); };
  const openSheet = (next: ShopSheet) => { setSheetError(''); setSheet(next); };
  const failSave = (text: string) => { setSheetError(text); toast(text); };
  const store = shop?.store ?? null;
  const live = store?.visible ? '، وصار ظاهر للزباين.' : '.';

  const setHidden = async (item: AItem, hidden: boolean) => {
    if (!supabase || pending[item.id]) return;
    const patch = (until: string | null) => setShop((current) => current && { ...current, items: current.items.map((row) => (row.id === item.id ? { ...row, sold_out_until: until } : row)) });
    setPending((current) => ({ ...current, [item.id]: true }));
    patch(hidden ? new Date(Date.now() + 100 * 365 * 86400000).toISOString() : null);
    const { error } = await Promise.resolve(supabase.rpc('my_store_set_item_hidden', { p_item_id: item.id, p_hidden: hidden })).then((result) => result, () => ({ error: { message: 'network' } }));
    setPending((current) => ({ ...current, [item.id]: false }));
    if (error) { patch(item.sold_out_until ?? null); toast('ما انحفظ. تأكد من الاتصال وجرّب مرة ثانية.'); return; }
    toast(hidden ? `«${item.name}» انخفى عن الزباين.` : `«${item.name}» رجع ظاهر للزباين.`);
    onChanged?.(item.store_id);
  };

  const saveItem = async (initial: AItem | null, values: ItemValues, photo: ItemPhotoChange) => {
    if (busy || !supabase || !store) return;
    const db = supabase;
    setBusy(true); setSheetError('');
    // The photo first (into the shop's own folder), then the item with its path.
    let uploaded: string | null = null;
    if (photo.draft) {
      const body = await fetch(photo.draft.uri).then((response) => response.arrayBuffer()).catch(() => null);
      const path = `${store.id}/${Date.now()}-${Math.random().toString(36).slice(2, 10)}.jpg`;
      const sent = body && body.byteLength <= 1_000_000
        ? await Promise.resolve(db.storage.from('store-item-images').upload(path, body, { contentType: 'image/jpeg', cacheControl: '31536000', upsert: false })).then((result) => !result.error, () => false)
        : false;
      if (!sent) { setBusy(false); failSave('ما انرفعت الصورة. تأكد من الاتصال وجرّب مرة ثانية.'); return; }
      uploaded = path;
    }
    const setImage = !!uploaded || photo.remove;
    const { error } = await Promise.resolve(db.rpc('my_store_save_item', { p_item_id: initial?.id ?? null, p_name: values.name, p_category: values.category, p_unit: values.unit, p_price_minor: values.fixed_price_minor, p_image_path: uploaded, p_set_image: setImage })).then((result) => result, () => ({ error: { message: 'network' } }));
    if (error) {
      // the new file is not used when saving failed
      if (uploaded) void db.storage.from('store-item-images').remove([uploaded]);
      setBusy(false); failSave('ما انحفظ الصنف. تأكد من الاتصال وجرّب مرة ثانية.'); return;
    }
    if (initial?.image_path && setImage) void db.storage.from('store-item-images').remove([initial.image_path]);
    await load();
    setBusy(false); setSheet(null);
    toast(initial ? `انحفظ التعديل${live}` : `انضاف الصنف${live}`);
    onChanged?.(store.id);
  };

  const saveInfo = async (openHour: number, closeHour: number, area: string, phone: string) => {
    if (busy || !supabase || !store) return;
    setBusy(true); setSheetError('');
    const { error } = await Promise.resolve(supabase.rpc('my_store_update_info', { p_open_hour: openHour, p_close_hour: closeHour, p_area: area, p_phone: phone })).then((result) => result, () => ({ error: { message: 'network' } }));
    if (error) { setBusy(false); failSave('ما انحفظ. تأكد من الاتصال وجرّب مرة ثانية.'); return; }
    await load();
    setBusy(false); setSheet(null);
    toast(`انحفظت معلومات المحل${live}`);
    onChanged?.(store.id);
  };

  const box = { borderRadius: 19, borderWidth: 1, borderColor: p.border, backgroundColor: p.surface } as const;
  const header = <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, paddingHorizontal: 18, paddingTop: 12, paddingBottom: 10 }}>
    <Text accessibilityRole="header" style={{ color: p.text, fontSize: 25, fontWeight: '900', textAlign: 'right' }}>محلّي</Text>
    <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="العودة إلى حسابي" style={({ pressed }) => ({ minHeight: 42, paddingHorizontal: 16, borderRadius: 14, borderWidth: 1, borderColor: p.border, backgroundColor: p.surface, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.75 : 1 })}><Text style={{ color: p.text, fontSize: 14, fontWeight: '800' }}>رجوع</Text></Pressable>
  </View>;

  let body;
  if (!shop || !store) {
    body = <View style={{ alignItems: 'center', padding: 30, gap: 14 }}>
      {status === 'loading' ? <ActivityIndicator color={p.accent} /> : <>
        <Text style={{ color: p.muted, textAlign: 'center', lineHeight: 23 }}>{status === 'gone' ? 'هالحساب مو مربوط بمحل هلق. إذا في غلط، احكي مع الإدارة.' : 'ما قدرنا نحمّل محلّك. تأكد من الاتصال.'}</Text>
        {status === 'failed' ? <Pressable onPress={() => { setStatus('loading'); void load(); }} accessibilityRole="button" style={{ paddingHorizontal: 18, minHeight: 44, borderRadius: 14, borderWidth: 1, borderColor: p.border, backgroundColor: p.surface, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: p.text, fontWeight: '800' }}>إعادة المحاولة</Text></Pressable> : null}
      </>}
    </View>;
  } else {
    const items = shop.items;
    const visibleRows = items.slice(0, shown);
    const groups: { category: string; rows: AItem[] }[] = [];
    for (const item of visibleRows) { const group = groups.find((g) => g.category === item.category); if (group) group.rows.push(item); else groups.push({ category: item.category, rows: [item] }); }
    const rest = items.length - visibleRows.length;
    const infoRow = (label: string, value: string, first: boolean, ltr = false) => <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingVertical: 10, borderTopWidth: first ? 0 : 1, borderTopColor: p.border }}>
      <Text style={{ color: p.muted, fontSize: 13.5 }}>{label}</Text>
      <Text numberOfLines={2} style={{ flex: 1, color: p.text, fontSize: 14.5, fontWeight: '800', textAlign: 'left', writingDirection: ltr ? 'ltr' : 'rtl' }}>{value}</Text>
    </View>;
    const logo = store.logo_path ? storeLogoUrl(store.logo_path) : '';
    body = <>
      <View style={[box, { flexDirection: 'row', alignItems: 'center', gap: 11, padding: 13 }]}>
        {logo ? <Image source={{ uri: logo }} cachePolicy="memory-disk" contentFit="cover" style={{ width: 50, height: 50, borderRadius: 15, backgroundColor: p.raised }} accessibilityLabel={`شعار ${store.name}`} /> : <View style={{ width: 50, height: 50, borderRadius: 15, backgroundColor: p.raised, alignItems: 'center', justifyContent: 'center' }}><Sym name="storefront" size={24} color={p.text} /></View>}
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}><Text numberOfLines={1} style={{ color: p.text, fontSize: 16.5, fontWeight: '900', textAlign: 'right' }}>{store.name}</Text><Text numberOfLines={1} style={{ color: p.muted, fontSize: 12.5, textAlign: 'right' }}>{kindLabel(store.kind)}</Text></View>
        <View style={{ paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10, backgroundColor: store.visible ? p.okBg : p.raised }}><Text style={{ color: store.visible ? p.okFg : p.muted, fontSize: 11.5, fontWeight: '800' }}>{store.visible ? 'ظاهر للزباين' : 'مخفي عن الزباين'}</Text></View>
      </View>

      <View style={[box, { paddingHorizontal: 14, paddingTop: 12, paddingBottom: 4 }]}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 4 }}>
          <Text style={{ color: p.text, fontSize: 15.5, fontWeight: '900', textAlign: 'right' }}>معلومات المحل</Text>
          <Pressable onPress={() => openSheet({ kind: 'info' })} accessibilityRole="button" accessibilityLabel="تعديل معلومات المحل" style={({ pressed }) => ({ minHeight: 38, paddingHorizontal: 15, borderRadius: 12, borderWidth: 1, borderColor: p.border, backgroundColor: p.raised, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.75 : 1 })}><Text style={{ color: p.text, fontSize: 13.5, fontWeight: '800' }}>تعديل</Text></Pressable>
        </View>
        {infoRow('ساعات العمل', hoursLabel({ openHour: store.open_hour, closeHour: store.close_hour }), true)}
        {infoRow('العنوان', store.area, false)}
        {infoRow('رقم المحل', shop.phone || 'ما في رقم', false, !!shop.phone)}
      </View>

      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginTop: 4 }}>
        <Text style={{ color: p.text, fontSize: 15.5, fontWeight: '900', textAlign: 'right' }}>الأصناف ({items.length})</Text>
        <Pressable onPress={() => openSheet({ kind: 'item', id: null })} accessibilityRole="button" style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 40, paddingHorizontal: 14, borderRadius: 13, backgroundColor: p.accent, opacity: pressed ? 0.8 : 1 })}><Sym name="add" size={17} color={p.onAccent} /><Text style={{ color: p.onAccent, fontSize: 13.5, fontWeight: '900' }}>صنف جديد</Text></Pressable>
      </View>
      {items.length === 0 ? <Text style={{ color: p.muted, textAlign: 'center', lineHeight: 22, paddingVertical: 12 }}>ما في أصناف. ضيف أول صنف.</Text> : null}
      {groups.map((group) => <View key={group.category} style={{ gap: 8 }}>
        <Text style={{ color: p.muted, fontSize: 13, fontWeight: '900', textAlign: 'right' }}>{group.category}</Text>
        <View style={[box, { overflow: 'hidden' }]}>{group.rows.map((item, index) => {
          const hidden = isSoldOut({ soldOutUntil: item.sold_out_until ?? null });
          return <View key={item.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 12, paddingVertical: 10, borderTopWidth: index ? 1 : 0, borderTopColor: p.border }}>
            <Pressable onPress={() => openSheet({ kind: 'item', id: item.id })} accessibilityRole="button" accessibilityLabel={`تعديل ${item.name}`} style={({ pressed }) => ({ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 10, opacity: pressed ? 0.75 : hidden ? 0.55 : 1 })}>
              {item.image_path || localItemImage(item.name, store.name) ? <Image source={item.image_path ? { uri: storeItemImageUrl(item.image_path) } : localItemImage(item.name, store.name)!} cachePolicy="memory-disk" contentFit="cover" style={{ width: 46, height: 46, borderRadius: 14, backgroundColor: p.raised }} accessibilityLabel={`صورة ${item.name}`} /> : <View style={{ width: 46, height: 46, borderRadius: 14, backgroundColor: p.raised, alignItems: 'center', justifyContent: 'center' }}><Text style={{ fontSize: 23 }}>{item.emoji}</Text></View>}
              <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                <Text numberOfLines={1} style={{ color: p.text, fontSize: 15, fontWeight: '900', textAlign: 'right' }}>{item.name}</Text>
                <Text numberOfLines={1} style={{ color: p.muted, fontSize: 12, textAlign: 'right' }}>{item.unit}{item.fixed_price_minor ? ` · ${amountLabel(item.fixed_price_minor)}` : ''}{hidden ? ' · مخفي' : ''}</Text>
              </View>
              <Sym name="edit" size={17} color={p.muted} />
            </Pressable>
            <Switch value={!hidden} disabled={!!pending[item.id]} onValueChange={(next) => void setHidden(item, !next)} trackColor={{ false: p.border, true: p.accent }} thumbColor="#FFFFFF" accessibilityLabel={`${item.name}: ${hidden ? 'مخفي' : 'ظاهر'}`} />
          </View>;
        })}</View>
      </View>)}
      {rest > 0 ? <Pressable onPress={() => setShown((count) => count + ITEMS_STEP)} accessibilityRole="button" style={{ minHeight: 44, borderRadius: 14, borderWidth: 1, borderColor: p.border, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: p.text, fontSize: 13.5, fontWeight: '800' }}>عرض باقي الأصناف ({rest})</Text></Pressable> : null}
    </>;
  }

  const editing = sheet?.kind === 'item' && sheet.id && shop ? shop.items.find((item) => item.id === sheet.id) ?? null : null;
  return <View style={[StyleSheet.absoluteFill, rtl, { zIndex: 60, elevation: 60, backgroundColor: p.bg }]} accessibilityViewIsModal>
    {header}
    <ScrollView contentContainerStyle={{ width: '100%', maxWidth: 520, alignSelf: 'center', gap: 12, paddingHorizontal: 18, paddingTop: 4, paddingBottom: 36 }} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} tintColor={p.accent} colors={[p.accent]} />}>
      {body}
    </ScrollView>
    <SheetError.Provider value={sheetError}>
      {store && shop && sheet?.kind === 'info' ? <InfoSheet p={p} busy={busy} openHour={store.open_hour} closeHour={store.close_hour} area={store.area} phone={shop.phone ?? ''} onClose={() => setSheet(null)} onSave={(openHour, closeHour, area, phone) => void saveInfo(openHour, closeHour, area, phone)} /> : null}
      {store && shop && sheet?.kind === 'item' ? <ItemSheet key={sheet.id ?? 'new'} owner p={p} busy={busy} fixedPriceRequired={isFixedMenuStore(store.kind)} photoSupported offerSupported={false} initial={editing} categories={[...new Set(shop.items.map((item) => item.category))]} onClose={() => setSheet(null)} onSave={(values, photo) => void saveItem(editing, values, photo)} /> : null}
    </SheetError.Provider>
  </View>;
}

function InfoSheet({ p, busy, openHour, closeHour, area, phone, onSave, onClose }: { p: Palette; busy: boolean; openHour: number; closeHour: number; area: string; phone: string; onSave: (openHour: number, closeHour: number, area: string, phone: string) => void; onClose: () => void }) {
  const [open, setOpen] = useState(openHour);
  const [close, setClose] = useState(closeHour);
  const [areaText, setAreaText] = useState(area);
  const [phoneText, setPhoneText] = useState(phone);
  const cleanPhone = normalizePhone(phoneText);
  const phoneInvalid = !!cleanPhone && !/^\+?[0-9]{7,15}$/.test(cleanPhone);
  const valid = !!areaText.trim() && !phoneInvalid;
  return <Sheet_ p={p} title="معلومات المحل" onClose={onClose}>
    <View style={{ flexDirection: 'row', gap: 10 }}><HourSelect p={p} label="يفتح" value={open} onChange={setOpen} /><HourSelect p={p} label="يسكّر" value={close} onChange={setClose} /></View>
    <Field p={p} label="عنوان المحل" value={areaText} onChange={setAreaText} max={80} placeholder="مثال: كناكر · الشارع العام" />
    <View style={{ gap: 7 }}><Label p={p}>رقم المحل</Label>
      <TextInput value={phoneText} onChangeText={(value) => setPhoneText(normalizePhone(value).replace(/[^0-9+]/g, '').slice(0, 16))} keyboardType="phone-pad" maxLength={16} placeholder="0944123456" placeholderTextColor={p.muted} accessibilityLabel="رقم المحل" style={{ color: p.text, backgroundColor: p.bg, borderColor: phoneInvalid ? p.danger : p.border, borderWidth: 1, borderRadius: 15, paddingHorizontal: 14, paddingVertical: 12, fontSize: 15, minHeight: 52, textAlign: 'left', writingDirection: 'ltr' }} />
      {phoneInvalid ? <Text style={{ color: p.danger, fontSize: 12, textAlign: 'right' }}>اكتب رقم صحيح (من 7 لـ 15 رقم).</Text> : <Text style={{ color: p.muted, fontSize: 12, lineHeight: 19, textAlign: 'right' }}>رقم المحل بيشوفو الأدمن والسائق يلي معو طلب من محلّك بس.</Text>}
    </View>
    <SaveBtn p={p} label="حفظ" disabled={!valid} busy={busy} onPress={() => onSave(open, close, areaText.trim(), cleanPhone)} />
  </Sheet_>;
}
