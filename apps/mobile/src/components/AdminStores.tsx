import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Modal, Platform, Pressable, SafeAreaView, ScrollView, Switch, TextInput, View } from 'react-native';
import { SymbolView, type AndroidSymbol } from 'expo-symbols';
import { AppText as Text } from '@/components/AppText';
import { useAppToast } from '@/components/Toast';
import { supabase } from '@/lib/supabase';
import { HOUR_OPTIONS, STORE_ICONS, STORE_KINDS, STORE_TONES, formatHour, hoursLabel, kindLabel, type StoreIcon, type StoreKind, type StoreTone } from '@/lib/stores';

// Admin: manage partner stores, their items and their offers from the phone.
// Everything goes straight through Supabase (RLS lets only admins write). Delete buttons are always
// visible and always ask for confirmation. Own palette + direction:'rtl' like the other new components.

type Palette = { bg: string; surface: string; raised: string; border: string; text: string; muted: string; accent: string; onAccent: string; danger: string; dangerBg: string };
const palettes: Record<'dark' | 'light', Palette> = {
  dark: { bg: '#0B1411', surface: '#142119', raised: '#1B2C21', border: '#2C4034', text: '#F3F7F3', muted: '#A9B9B0', accent: '#B7FF30', onAccent: '#0B1411', danger: '#FF8A8A', dangerBg: '#2A1C1D' },
  light: { bg: '#F4F8F1', surface: '#FFFFFF', raised: '#EFF5E8', border: '#DCE4D8', text: '#20241F', muted: '#5D645B', accent: '#287A55', onAccent: '#FFFFFF', danger: '#B42318', dangerBg: '#FBE9E7' },
};

type AStore = { id: string; name: string; kind: StoreKind; area: string; open_hour: number; close_hour: number; tags: string[]; icon: StoreIcon; tone: StoreTone; visible: boolean; sort_order: number };
type AItem = { id: string; store_id: string; category: string; name: string; unit: string; description: string | null; emoji: string; sort_order: number };
type AOffer = { id: string; store_id: string; item_id: string; need: number; reward: string; emoji: string; ends_at: string | null; active: boolean };

const DURATIONS: { key: string; label: string; days: number | null }[] = [
  { key: 'none', label: 'بدون تاريخ', days: null }, { key: '3', label: '3 أيام', days: 3 }, { key: '7', label: 'أسبوع', days: 7 }, { key: '14', label: 'أسبوعين', days: 14 }, { key: '30', label: 'شهر', days: 30 },
];

const endsIn = (days: number | null) => (days ? new Date(Date.now() + days * 86400000).toISOString() : null);

function Sym({ name, size = 18, color }: { name: AndroidSymbol; size?: number; color: string }) {
  return <SymbolView name={{ ios: 'circle', android: name, web: name }} tintColor={color} size={size} />;
}

function ask(title: string, message: string, label: string): Promise<boolean> {
  if (Platform.OS === 'web') return Promise.resolve(typeof window !== 'undefined' ? window.confirm(`${title}\n\n${message}`) : true);
  return new Promise((resolve) => Alert.alert(title, message, [{ text: 'رجوع', style: 'cancel', onPress: () => resolve(false) }, { text: label, style: 'destructive', onPress: () => resolve(true) }], { cancelable: true, onDismiss: () => resolve(false) }));
}

type View_ = { kind: 'list' } | { kind: 'store'; id: string } | { kind: 'storeForm'; id: string | null } | { kind: 'itemForm'; storeId: string; id: string | null } | { kind: 'offerForm'; storeId: string };

export function AdminStoresCard({ theme }: { theme: 'dark' | 'light' }) {
  const p = palettes[theme];
  const [open, setOpen] = useState(false);
  return <>
    <Pressable onPress={() => setOpen(true)} accessibilityRole="button" accessibilityLabel="إدارة المتاجر والعروض" style={{ direction: 'rtl', flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 20, borderWidth: 1, borderColor: p.border, backgroundColor: p.surface }}>
      <View style={{ width: 40, height: 40, borderRadius: 13, backgroundColor: p.raised, alignItems: 'center', justifyContent: 'center' }}><Sym name="storefront" color={p.accent} size={20} /></View>
      <View style={{ flex: 1 }}><Text style={{ color: p.text, fontSize: 15.5, fontWeight: '900' }}>المتاجر الشريكة</Text><Text style={{ color: p.muted, fontSize: 12, marginTop: 2 }}>أضف محلات وأصنافها وعروضها بنفسك</Text></View>
      <Sym name="chevron_left" color={p.muted} />
    </Pressable>
    {open ? <StoresAdminModal theme={theme} onClose={() => setOpen(false)} /> : null}
  </>;
}

function StoresAdminModal({ theme, onClose }: { theme: 'dark' | 'light'; onClose: () => void }) {
  const p = palettes[theme];
  const toast = useAppToast();
  const [stores, setStores] = useState<AStore[] | null>(null);
  const [items, setItems] = useState<AItem[]>([]);
  const [offers, setOffers] = useState<AOffer[]>([]);
  const [failed, setFailed] = useState(false);
  const [view, setView] = useState<View_>({ kind: 'list' });
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!supabase) return;
    const [s, i, o] = await Promise.all([
      supabase.from('stores').select('id,name,kind,area,open_hour,close_hour,tags,icon,tone,visible,sort_order').order('sort_order').order('created_at'),
      supabase.from('store_items').select('id,store_id,category,name,unit,description,emoji,sort_order').order('sort_order').order('created_at'),
      supabase.from('store_offers').select('id,store_id,item_id,need,reward,emoji,ends_at,active').order('created_at', { ascending: false }),
    ]);
    if (s.error || i.error || o.error) { setFailed(true); return; }
    setFailed(false); setStores(s.data as unknown as AStore[]); setItems(i.data as unknown as AItem[]); setOffers(o.data as unknown as AOffer[]);
  }, []);
  useEffect(() => { void load(); }, [load]);

  // One write helper: runs the query, reports, reloads.
  const run = async (action: () => PromiseLike<{ error: { message: string } | null }>, ok: string, after?: View_) => {
    if (busy) return false; setBusy(true);
    try {
      const { error } = await action();
      if (error) { toast('ما انحفظ. تأكد من الاتصال وصلاحية المدير.'); return false; }
      toast(ok); await load(); if (after) setView(after); return true;
    } finally { setBusy(false); }
  };
  const confirmDelete = async (title: string, message: string, action: () => PromiseLike<{ error: { message: string } | null }>, ok: string, after?: View_) => {
    if (await ask(title, message, 'حذف')) await run(action, ok, after);
  };

  const header = (title: string, back?: () => void) => <View style={{ direction: 'rtl', flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14 }}>
    <Pressable onPress={back ?? onClose} accessibilityRole="button" accessibilityLabel={back ? 'رجوع' : 'إغلاق'} style={{ width: 40, height: 40, borderRadius: 13, backgroundColor: p.raised, alignItems: 'center', justifyContent: 'center' }}><Sym name={back ? 'arrow_forward' : 'close'} color={p.text} /></Pressable>
    <Text style={{ flex: 1, color: p.text, fontSize: 18, fontWeight: '900' }}>{title}</Text>
  </View>;
  const primary = (label: string, onPress: () => void, disabled = false) => <Pressable disabled={disabled || busy} onPress={onPress} accessibilityRole="button" style={{ minHeight: 50, borderRadius: 15, backgroundColor: p.accent, alignItems: 'center', justifyContent: 'center', opacity: disabled || busy ? 0.45 : 1 }}>{busy ? <ActivityIndicator color={p.onAccent} /> : <Text style={{ color: p.onAccent, fontSize: 15, fontWeight: '900' }}>{label}</Text>}</Pressable>;
  const deleteBtn = (label: string, onPress: () => void) => <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={{ direction: 'rtl', flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, minHeight: 38, borderRadius: 12, backgroundColor: p.dangerBg, borderWidth: 1, borderColor: p.danger }}><Sym name="delete" size={16} color={p.danger} /><Text style={{ color: p.danger, fontSize: 12.5, fontWeight: '900' }}>{label}</Text></Pressable>;
  const smallBtn = (label: string, icon: AndroidSymbol, onPress: () => void) => <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={{ direction: 'rtl', flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, minHeight: 38, borderRadius: 12, backgroundColor: p.raised, borderWidth: 1, borderColor: p.border }}><Sym name={icon} size={16} color={p.text} /><Text style={{ color: p.text, fontSize: 12.5, fontWeight: '900' }}>{label}</Text></Pressable>;
  const card = { borderRadius: 18, borderWidth: 1, borderColor: p.border, backgroundColor: p.surface, padding: 14, gap: 10 } as const;

  let body;
  if (!stores) {
    body = <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 }}>{failed ? <><Text style={{ color: p.muted }}>ما قدرنا نحمّل المتاجر.</Text>{smallBtn('إعادة المحاولة', 'refresh', () => void load())}</> : <ActivityIndicator color={p.accent} />}</View>;
  } else if (view.kind === 'list') {
    body = <>{header('المتاجر الشريكة')}
      <ScrollView contentContainerStyle={{ padding: 14, gap: 12, paddingBottom: 40 }}>
        {primary('+ إضافة محل جديد', () => setView({ kind: 'storeForm', id: null }))}
        {stores.length === 0 ? <Text style={{ color: p.muted, textAlign: 'center', marginTop: 20, lineHeight: 22 }}>ما في محلات بعد. أضف أول محل وبعدين أصنافه وعروضه، وبيظهر للزبائن لما تفعّله.</Text> : null}
        {stores.map((store) => <View key={store.id} style={card}>
          <Pressable onPress={() => setView({ kind: 'store', id: store.id })} accessibilityRole="button" style={{ direction: 'rtl', flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <View style={{ flex: 1 }}><Text style={{ color: p.text, fontSize: 15.5, fontWeight: '900' }}>{store.name}</Text><Text style={{ color: p.muted, fontSize: 12, marginTop: 2 }}>{kindLabel(store.kind)} · {store.area} · {items.filter((i) => i.store_id === store.id).length} صنف · {offers.filter((o) => o.store_id === store.id).length} عرض</Text></View>
            <Sym name="chevron_left" color={p.muted} />
          </Pressable>
          <View style={{ direction: 'rtl', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Text style={{ color: store.visible ? p.accent : p.muted, fontSize: 13, fontWeight: '800' }}>{store.visible ? 'ظاهر للزبائن' : 'مخفي'}</Text>
            <Switch value={store.visible} disabled={busy} onValueChange={(v) => void run(() => supabase!.from('stores').update({ visible: v }).eq('id', store.id), v ? 'صار المحل ظاهر للزبائن.' : 'انخفى المحل عن الزبائن.')} trackColor={{ false: p.border, true: p.accent }} thumbColor="#FFFFFF" accessibilityLabel={`إظهار ${store.name}`} />
          </View>
        </View>)}
      </ScrollView></>;
  } else if (view.kind === 'store') {
    const store = stores.find((s) => s.id === view.id);
    if (!store) { body = null; } else {
      const myItems = items.filter((i) => i.store_id === store.id);
      const myOffers = offers.filter((o) => o.store_id === store.id);
      body = <>{header(store.name, () => setView({ kind: 'list' }))}
        <ScrollView contentContainerStyle={{ padding: 14, gap: 14, paddingBottom: 40 }}>
          <View style={card}>
            <Text style={{ color: p.muted, fontSize: 12.5 }}>{kindLabel(store.kind)} · {store.area} · {hoursLabel({ openHour: store.open_hour, closeHour: store.close_hour })}</Text>
            <View style={{ direction: 'rtl', flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
              {smallBtn('تعديل المحل', 'edit', () => setView({ kind: 'storeForm', id: store.id }))}
              {deleteBtn('حذف المحل', () => void confirmDelete(`حذف ${store.name}؟`, 'رح تنحذف كل أصنافه وعروضه، وما فينا نرجّعهن.', () => supabase!.from('stores').delete().eq('id', store.id), 'انحذف المحل.', { kind: 'list' }))}
            </View>
          </View>
          <View style={card}>
            <View style={{ direction: 'rtl', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}><Text style={{ color: p.text, fontSize: 15, fontWeight: '900' }}>الأصناف ({myItems.length})</Text>{smallBtn('+ صنف', 'add', () => setView({ kind: 'itemForm', storeId: store.id, id: null }))}</View>
            {myItems.length === 0 ? <Text style={{ color: p.muted, fontSize: 12.5 }}>ما في أصناف. أضف أول صنف.</Text> : null}
            {myItems.map((item) => <View key={item.id} style={{ direction: 'rtl', flexDirection: 'row', alignItems: 'center', gap: 8, paddingTop: 10, borderTopWidth: 1, borderTopColor: p.border }}>
              <Text style={{ fontSize: 22 }}>{item.emoji}</Text>
              <View style={{ flex: 1, minWidth: 0 }}><Text style={{ color: p.text, fontSize: 14, fontWeight: '800' }}>{item.name}</Text><Text style={{ color: p.muted, fontSize: 11.5 }}>{item.category} · {item.unit}</Text></View>
              {smallBtn('تعديل', 'edit', () => setView({ kind: 'itemForm', storeId: store.id, id: item.id }))}
              {deleteBtn('حذف', () => void confirmDelete(`حذف ${item.name}؟`, 'العروض المربوطة بهذا الصنف رح تنحذف كمان.', () => supabase!.from('store_items').delete().eq('id', item.id), 'انحذف الصنف.'))}
            </View>)}
          </View>
          <View style={card}>
            <View style={{ direction: 'rtl', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}><Text style={{ color: p.text, fontSize: 15, fontWeight: '900' }}>العروض ({myOffers.length})</Text>{smallBtn('+ عرض', 'add', () => myItems.length ? setView({ kind: 'offerForm', storeId: store.id }) : toast('أضف صنف أولاً حتى تربط العرض فيه.'))}</View>
            {myOffers.length === 0 ? <Text style={{ color: p.muted, fontSize: 12.5 }}>ما في عروض. العرض بيرتبط بصنف وكمية، والهدية بتنكتب بالطلب.</Text> : null}
            {myOffers.map((offer) => { const item = myItems.find((i) => i.id === offer.item_id); const ended = !!offer.ends_at && Date.parse(offer.ends_at) <= Date.parse(new Date().toISOString()); return <View key={offer.id} style={{ gap: 8, paddingTop: 10, borderTopWidth: 1, borderTopColor: p.border }}>
              <Text style={{ color: p.text, fontSize: 14, fontWeight: '800', textAlign: 'right' }}>{offer.emoji} اطلب {offer.need} × {item?.name ?? '—'} وخد {offer.reward}</Text>
              <View style={{ direction: 'rtl', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <Text style={{ color: ended ? p.danger : p.muted, fontSize: 11.5, flex: 1 }}>{ended ? 'منتهي' : offer.ends_at ? `ينتهي ${new Date(offer.ends_at).toLocaleDateString('ar')}` : 'بدون تاريخ انتهاء'}</Text>
                <Switch value={offer.active} disabled={busy} onValueChange={(v) => void run(() => supabase!.from('store_offers').update({ active: v }).eq('id', offer.id), v ? 'العرض فعّال.' : 'العرض موقوف.')} trackColor={{ false: p.border, true: p.accent }} thumbColor="#FFFFFF" accessibilityLabel="تفعيل العرض" />
                {deleteBtn('حذف', () => void confirmDelete('حذف العرض؟', 'ما فينا نرجّعه.', () => supabase!.from('store_offers').delete().eq('id', offer.id), 'انحذف العرض.'))}
              </View>
            </View>; })}
          </View>
        </ScrollView></>;
    }
  } else if (view.kind === 'storeForm') {
    body = <StoreForm key={view.id ?? 'new'} p={p} header={header} primary={primary} initial={view.id ? stores.find((s) => s.id === view.id) ?? null : null} onBack={() => setView(view.id ? { kind: 'store', id: view.id } : { kind: 'list' })}
      onSave={(v) => void run(() => view.id ? supabase!.from('stores').update(v).eq('id', view.id) : supabase!.from('stores').insert({ ...v, visible: false, sort_order: stores.length }), view.id ? 'انحفظ المحل.' : 'انضاف المحل (مخفي حتى تفعّله).', view.id ? { kind: 'store', id: view.id } : { kind: 'list' })} />;
  } else if (view.kind === 'itemForm') {
    const storeId = view.storeId;
    body = <ItemForm key={view.id ?? 'new'} p={p} header={header} primary={primary} initial={view.id ? items.find((i) => i.id === view.id) ?? null : null} categories={[...new Set(items.filter((i) => i.store_id === storeId).map((i) => i.category))]} onBack={() => setView({ kind: 'store', id: storeId })}
      onSave={(v) => void run(() => view.id ? supabase!.from('store_items').update(v).eq('id', view.id) : supabase!.from('store_items').insert({ ...v, store_id: storeId, sort_order: items.filter((i) => i.store_id === storeId).length }), 'انحفظ الصنف.', { kind: 'store', id: storeId })} />;
  } else {
    const storeId = view.storeId;
    body = <OfferForm p={p} header={header} primary={primary} items={items.filter((i) => i.store_id === storeId)} onBack={() => setView({ kind: 'store', id: storeId })}
      onSave={(v) => void run(() => supabase!.from('store_offers').insert({ ...v, store_id: storeId }), 'انضاف العرض.', { kind: 'store', id: storeId })} />;
  }

  return <Modal visible animationType="slide" onRequestClose={() => view.kind === 'list' ? onClose() : setView({ kind: 'list' })}>
    <SafeAreaView style={{ flex: 1, backgroundColor: p.bg, direction: 'rtl' }}>{body}</SafeAreaView>
  </Modal>;
}

type Hdr = (title: string, back?: () => void) => React.ReactElement;
type Prim = (label: string, onPress: () => void, disabled?: boolean) => React.ReactElement;
type FormProps<T, V> = { p: Palette; header: Hdr; primary: Prim; initial?: T | null; onBack: () => void; onSave: (v: V) => void };

function Field({ p, label, value, onChange, max, placeholder, multiline }: { p: Palette; label: string; value: string; onChange: (v: string) => void; max: number; placeholder?: string; multiline?: boolean }) {
  return <View style={{ gap: 6 }}><Text style={{ color: p.text, fontSize: 13, fontWeight: '800' }}>{label}</Text>
    <TextInput value={value} onChangeText={(v) => onChange(v.slice(0, max))} maxLength={max} placeholder={placeholder} placeholderTextColor={p.muted} multiline={multiline} accessibilityLabel={label} style={{ color: p.text, backgroundColor: p.surface, borderColor: p.border, borderWidth: 1, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 11, fontSize: 14.5, minHeight: 48, textAlign: 'right', writingDirection: 'rtl' }} /></View>;
}
function Chips<T extends string | number>({ p, label, options, value, onChange }: { p: Palette; label: string; options: { key: T; label: string }[]; value: T; onChange: (k: T) => void }) {
  return <View style={{ gap: 6 }}><Text style={{ color: p.text, fontSize: 13, fontWeight: '800' }}>{label}</Text>
    <View style={{ direction: 'rtl', flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{options.map((o) => { const on = o.key === value; return <Pressable key={String(o.key)} onPress={() => onChange(o.key)} accessibilityRole="button" accessibilityState={{ selected: on }} style={{ paddingHorizontal: 13, minHeight: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? p.accent : p.surface, borderWidth: 1, borderColor: on ? p.accent : p.border }}><Text style={{ color: on ? p.onAccent : p.text, fontSize: 13, fontWeight: '800' }}>{o.label}</Text></Pressable>; })}</View></View>;
}

type StoreValues = { name: string; kind: StoreKind; area: string; open_hour: number; close_hour: number; tags: string[]; icon: StoreIcon; tone: StoreTone };
function StoreForm({ p, header, primary, initial, onBack, onSave }: FormProps<AStore, StoreValues>) {
  const [name, setName] = useState(initial?.name ?? '');
  const [kind, setKind] = useState<StoreKind>(initial?.kind ?? 'bazouriya');
  const [area, setArea] = useState(initial?.area ?? '');
  const [open, setOpen] = useState(initial?.open_hour ?? 9);
  const [close, setClose] = useState(initial?.close_hour ?? 22);
  const [tags, setTags] = useState((initial?.tags ?? []).join('، '));
  const [icon, setIcon] = useState<StoreIcon>(initial?.icon ?? 'storefront');
  const [tone, setTone] = useState<StoreTone>(initial?.tone ?? 'lime');
  const tagList = tags.split(/[،,]/).map((t) => t.trim()).filter(Boolean).slice(0, 8);
  const valid = name.trim().length > 0 && area.trim().length > 0 && tagList.every((t) => t.length <= 24);
  return <>{header(initial ? 'تعديل المحل' : 'محل جديد', onBack)}
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 14, gap: 14, paddingBottom: 40 }}>
      <Field p={p} label="اسم المحل" value={name} onChange={setName} max={60} placeholder="مثال: بزورية الرفاعي" />
      <Chips p={p} label="النوع" options={STORE_KINDS.map((k) => ({ key: k.key, label: k.label }))} value={kind} onChange={setKind} />
      <Field p={p} label="المنطقة" value={area} onChange={setArea} max={80} placeholder="مثال: الميدان" />
      <Chips p={p} label="يفتح الساعة" options={HOUR_OPTIONS.map((h) => ({ key: h.hour, label: h.label }))} value={open} onChange={setOpen} />
      <Chips p={p} label="يسكر الساعة (نفس وقت الفتح = طول اليوم)" options={HOUR_OPTIONS.map((h) => ({ key: h.hour, label: h.label }))} value={close} onChange={setClose} />
      <Text style={{ color: p.muted, fontSize: 12 }}>الدوام: {open === close ? 'طول اليوم' : `${formatHour(open)} - ${formatHour(close)}`} (بتوقيت دمشق)</Text>
      <Field p={p} label="وسوم للبحث (افصل بفاصلة)" value={tags} onChange={setTags} max={200} placeholder="خضار، فواكه، توصيل" />
      <Chips p={p} label="الأيقونة" options={STORE_ICONS.map((i) => ({ key: i.key, label: i.label }))} value={icon} onChange={setIcon} />
      <Chips p={p} label="اللون" options={STORE_TONES.map((t) => ({ key: t, label: { lime: 'ليموني', dark: 'داكن', mint: 'نعناعي', sun: 'ذهبي' }[t] }))} value={tone} onChange={setTone} />
      {primary('حفظ', () => onSave({ name: name.trim(), kind, area: area.trim(), open_hour: open, close_hour: close, tags: tagList, icon, tone }), !valid)}
    </ScrollView></>;
}

type ItemValues = { category: string; name: string; unit: string; description: string | null; emoji: string };
function ItemForm({ p, header, primary, initial, categories, onBack, onSave }: FormProps<AItem, ItemValues> & { categories: string[] }) {
  const [category, setCategory] = useState(initial?.category ?? categories[0] ?? '');
  const [name, setName] = useState(initial?.name ?? '');
  const [unit, setUnit] = useState(initial?.unit ?? 'كيلو');
  const [description, setDescription] = useState(initial?.description ?? '');
  const [emoji, setEmoji] = useState(initial?.emoji ?? '🛒');
  const valid = category.trim() && name.trim() && unit.trim() && emoji.trim();
  return <>{header(initial ? 'تعديل الصنف' : 'صنف جديد', onBack)}
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 14, gap: 14, paddingBottom: 40 }}>
      <Field p={p} label="اسم الصنف" value={name} onChange={setName} max={60} placeholder="مثال: بندورة" />
      <Field p={p} label="القسم" value={category} onChange={setCategory} max={40} placeholder="مثال: خضار" />
      {categories.length ? <Chips p={p} label="أقسام موجودة" options={categories.map((c) => ({ key: c, label: c }))} value={category} onChange={setCategory} /> : null}
      <Field p={p} label="الوحدة" value={unit} onChange={setUnit} max={20} placeholder="كيلو / حبة / ربطة" />
      <Field p={p} label="وصف قصير (اختياري)" value={description} onChange={setDescription} max={80} />
      <Field p={p} label="إيموجي" value={emoji} onChange={setEmoji} max={8} />
      {primary('حفظ', () => onSave({ category: category.trim(), name: name.trim(), unit: unit.trim(), description: description.trim() || null, emoji: emoji.trim() }), !valid)}
    </ScrollView></>;
}

type OfferValues = { item_id: string; need: number; reward: string; emoji: string; ends_at: string | null; active: boolean };
function OfferForm({ p, header, primary, items, onBack, onSave }: Omit<FormProps<never, OfferValues>, 'initial'> & { items: AItem[] }) {
  const [itemId, setItemId] = useState(items[0]?.id ?? '');
  const [need, setNeed] = useState(2);
  const [reward, setReward] = useState('');
  const [emoji, setEmoji] = useState('🎁');
  const [duration, setDuration] = useState('none');
  const item = items.find((i) => i.id === itemId);
  return <>{header('عرض جديد', onBack)}
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 14, gap: 14, paddingBottom: 40 }}>
      <Chips p={p} label="الصنف المربوط بالعرض" options={items.map((i) => ({ key: i.id, label: `${i.emoji} ${i.name}` }))} value={itemId} onChange={setItemId} />
      <Chips p={p} label="الكمية المطلوبة" options={Array.from({ length: 10 }, (_, n) => ({ key: n + 1, label: String(n + 1) }))} value={need} onChange={setNeed} />
      <Field p={p} label="الهدية" value={reward} onChange={setReward} max={60} placeholder="مثال: ربطة بقدونس مجاناً" />
      <Field p={p} label="إيموجي الهدية" value={emoji} onChange={setEmoji} max={8} />
      <Chips p={p} label="مدة العرض" options={DURATIONS.map((d) => ({ key: d.key, label: d.label }))} value={duration} onChange={setDuration} />
      <Text style={{ color: p.muted, fontSize: 12.5, lineHeight: 19 }}>الزبون بيشوف: «اطلب {need > 1 ? `${need} × ` : ''}{item?.name ?? '…'} وخد {reward || '…'}». الهدية بتنكتب بنص الطلب وعلى حساب المحل.</Text>
      {primary('حفظ العرض', () => { const days = DURATIONS.find((d) => d.key === duration)?.days ?? null; onSave({ item_id: itemId, need, reward: reward.trim(), emoji: emoji.trim() || '🎁', ends_at: endsIn(days), active: true }); }, !itemId || !reward.trim())}
    </ScrollView></>;
}
