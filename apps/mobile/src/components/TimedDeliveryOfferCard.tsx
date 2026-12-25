import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Switch, View } from 'react-native';
import { AppText as Text } from '@/components/AppText';
import { Pressable } from '@/components/PressableFeedback';
import { clockLabel, readTimeOffer, readTopOrdered, type TimeOffer, type TopOrdered } from '@/lib/delivery-hours';
import { supabase } from '@/lib/supabase';
import { poundsText } from '@/lib/money';

type Palette = { text: string; muted: string; surface: string; raised: string; border: string; primary: string; background: string; accent: string };
type Draft = { enabled: boolean; from: number; to: number; fee: number };

const shift = (minute: number, by: number) => (minute + by + 1440) % 1440;
const money = poundsText; // stored amounts are hundredths of a pound: money.ts
const draftOf = (offer: TimeOffer): Draft => ({ enabled: offer.enabled, from: offer.fromMinute, to: offer.toMinute, fee: offer.feeMinor });
const same = (a: Draft, b: Draft) => a.enabled === b.enabled && a.from === b.from && a.to === b.to && a.fee === b.fee;

/**
 * The app owner's «عرض توصيل بوقت محدد» card: between two hours of the day, delivery costs one set price.
 * Shows nothing on a database without the feature. Changing anything asks once before it is saved.
 */
export function TimedDeliveryOfferCard({ palette: c, light }: { palette: Palette; light: boolean }) {
  const [saved, setSaved] = useState<TimeOffer | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  useEffect(() => {
    if (!supabase) return;
    let live = true;
    void Promise.resolve(supabase.rpc('get_delivery_status')).then(({ data, error }) => {
      const offer = error || !data || typeof data !== 'object' || Array.isArray(data) ? null : readTimeOffer((data as Record<string, unknown>).time_offer);
      if (live && offer) { setSaved(offer); setDraft(draftOf(offer)); }
    }, () => {});
    return () => { live = false; };
  }, []);
  if (!saved || !draft) return null;

  const good = light ? { bg: '#E4F3D2', fg: '#2F5A12' } : { bg: '#2A4420', fg: '#B7FF30' };
  const dirty = !same(draft, draftOf(saved));
  const change = (next: Partial<Draft>) => { setDraft({ ...draft, ...next }); setAsking(false); setMessage(''); };
  const hours = `من ${clockLabel(draft.from)} لـ ${clockLabel(draft.to)}`;
  const save = async () => {
    if (!supabase || busy) return;
    if (draft.from === draft.to) { setMessage('وقت البداية والنهاية ما بيصير يكونوا نفس الساعة.'); setAsking(false); return; }
    setBusy(true); setMessage('');
    let next: TimeOffer | null = null;
    try {
      const { data, error } = await supabase.rpc('set_delivery_time_offer', { p_enabled: draft.enabled, p_from_minute: draft.from, p_to_minute: draft.to, p_fee_minor: draft.fee });
      next = error ? null : readTimeOffer(data);
    } catch { next = null; }
    setBusy(false); setAsking(false);
    if (!next) { setMessage('ما انحفظ التغيير. تأكد من الاتصال وجرّب مرة ثانية.'); return; }
    setSaved(next); setDraft(draftOf(next));
    setMessage(next.enabled ? `انحفظ. العرض شغّال ${hours}.` : 'انحفظ. العرض موقّف وما بيطلع شي للزباين.');
  };
  const stepper = (label: string, value: string, down: () => void, up: () => void, extra?: { label: string; on: boolean; press: () => void }) => (
    <View style={[styles.row, { borderColor: c.border, backgroundColor: c.background }]}>
      <Text style={[styles.rowLabel, { color: c.muted }]}>{label}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={`${label}: أقل`} disabled={busy} onPress={down} style={[styles.step, { backgroundColor: c.raised }]}><Text style={[styles.stepText, { color: c.text }]}>−</Text></Pressable>
      <Text style={[styles.rowValue, { color: c.text }]}>{value}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={`${label}: أكتر`} disabled={busy} onPress={up} style={[styles.step, { backgroundColor: c.raised }]}><Text style={[styles.stepText, { color: c.text }]}>+</Text></Pressable>
      {extra ? <Pressable accessibilityRole="button" accessibilityLabel={`${label}: ${extra.label}`} disabled={busy} onPress={extra.press} style={[styles.half, { borderColor: c.border }, extra.on && { backgroundColor: good.bg, borderColor: good.bg }]}><Text style={[styles.halfText, { color: extra.on ? good.fg : c.muted }]}>{extra.label}</Text></Pressable> : null}
    </View>
  );
  const half = (key: 'from' | 'to') => ({ label: 'ونص', on: draft[key] % 60 !== 0, press: () => change({ [key]: shift(draft[key], draft[key] % 60 === 0 ? 30 : -30) }) });

  return (
    <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]}>
      <View style={styles.head}>
        <Text style={styles.emoji}>🛵</Text>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={[styles.title, { color: c.text }]}>عرض توصيل بوقت محدد</Text>
          <Text style={[styles.hint, { color: c.muted }]}>{saved.active ? 'شغّال هلق عند الزباين' : saved.enabled ? 'مفعّل · برّا وقت العرض هلق' : 'موقّف'}</Text>
        </View>
        <Switch value={draft.enabled} disabled={busy} onValueChange={(enabled) => change({ enabled })} accessibilityLabel="تشغيل عرض التوصيل بوقت محدد" trackColor={{ false: c.border, true: c.primary }} thumbColor="#FFFFFF" />
      </View>
      {stepper('من', clockLabel(draft.from), () => change({ from: shift(draft.from, -60) }), () => change({ from: shift(draft.from, 60) }), half('from'))}
      {stepper('لـ', clockLabel(draft.to), () => change({ to: shift(draft.to, -60) }), () => change({ to: shift(draft.to, 60) }), half('to'))}
      {stepper('السعر', `${money(draft.fee)} ل.س`, () => change({ fee: Math.max(0, draft.fee - 1000) }), () => change({ fee: Math.min(100000000, draft.fee + 1000) }))}
      <Text style={[styles.note, { color: c.muted }]}>كل يوم {hours} بيطلع للزبون بالرئيسية «التوصيل هلق بـ {money(draft.fee)} ل.س». الطلب يلي بينبعت بوقت العرض بياخد السعر حتى لو تسعّر بعدو، وخانة الأجرة عند التسعير بتجي معبّاية فيه. التوصيل الهدية بيضل ببلاش.</Text>
      {message ? <Text accessibilityLiveRegion="polite" style={[styles.note, { color: c.text, fontWeight: '800' }]}>{message}</Text> : null}
      {asking ? (
        <View style={[styles.ask, { backgroundColor: c.raised }]}>
          <Text style={[styles.askText, { color: c.text }]}>{draft.enabled ? `تشغيل العرض؟ كل يوم ${hours} التوصيل بـ ${money(draft.fee)} ل.س، وبيطلع لكل الزباين بالرئيسية.` : 'توقيف العرض؟ بيختفي من عند الزباين، والطلبات يلي انبعتت بوقتو بتضل على سعرو.'}</Text>
          <View style={styles.askButtons}>
            <Pressable accessibilityRole="button" disabled={busy} onPress={() => void save()} style={[styles.askButton, { backgroundColor: c.primary }]}>{busy ? <ActivityIndicator color={c.background} /> : <Text style={[styles.askButtonText, { color: c.background }]}>{draft.enabled ? 'إي، شغّل' : 'إي، وقّف'}</Text>}</Pressable>
            <Pressable accessibilityRole="button" disabled={busy} onPress={() => setAsking(false)} style={[styles.askButton, { borderWidth: 1.5, borderColor: c.border }]}><Text style={[styles.askButtonText, { color: c.text }]}>رجوع</Text></Pressable>
          </View>
        </View>
      ) : dirty ? (
        <Pressable accessibilityRole="button" disabled={busy} onPress={() => { setMessage(''); setAsking(true); }} style={[styles.big, { backgroundColor: c.primary }]}><Text style={[styles.bigText, { color: c.background }]}>حفظ</Text></Pressable>
      ) : null}
    </View>
  );
}

/**
 * The app owner's switch for «الأكتر طلباً» on the customers' home page, with what customers see right now.
 * Shows nothing on a database without the feature. Switching asks once before it is saved.
 */
export function TopOrderedSwitchCard({ palette: c }: { palette: Palette }) {
  const [saved, setSaved] = useState<TopOrdered | null>(null);
  const [asking, setAsking] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  useEffect(() => {
    if (!supabase) return;
    let live = true;
    void Promise.resolve(supabase.rpc('get_delivery_status')).then(({ data, error }) => {
      const top = error || !data || typeof data !== 'object' || Array.isArray(data) ? null : readTopOrdered((data as Record<string, unknown>).top_ordered);
      if (live && top) setSaved(top);
    }, () => {});
    return () => { live = false; };
  }, []);
  if (!saved) return null;
  const save = async (enabled: boolean) => {
    if (!supabase || busy) return;
    setBusy(true); setMessage('');
    let next: TopOrdered | null = null;
    try {
      const { data, error } = await supabase.rpc('set_top_ordered', { p_enabled: enabled });
      next = error ? null : readTopOrdered(data);
    } catch { next = null; }
    setBusy(false); setAsking(null);
    if (!next) { setMessage('ما انحفظ التغيير. تأكد من الاتصال وجرّب مرة ثانية.'); return; }
    setSaved(next);
    setMessage(next.enabled ? 'انحفظ. «الأكتر طلباً» شغّالة.' : 'انحفظ. «الأكتر طلباً» موقّفة وما بتطلع للزباين.');
  };
  const now = !saved.enabled ? '' : saved.period
    ? `الزبون بيشوف هلق (${saved.period === 'today' ? 'طلبات اليوم' : 'آخر 7 أيام'}): ${saved.items.map((item) => `${item.name} ${item.orders}`).join(' · ')}`
    : 'ما في طلبات كفاية لتطلع للزبون هلق.';
  return (
    <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]}>
      <View style={styles.head}>
        <Text style={styles.emoji}>🔥</Text>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={[styles.title, { color: c.text }]}>الأكتر طلباً بالرئيسية</Text>
          <Text style={[styles.hint, { color: c.muted }]}>{saved.enabled ? 'شغّالة' : 'موقّفة'}</Text>
        </View>
        <Switch value={asking ?? saved.enabled} disabled={busy} onValueChange={(enabled) => { setMessage(''); setAsking(enabled === saved.enabled ? null : enabled); }} accessibilityLabel="تشغيل الأكتر طلباً بالرئيسية" trackColor={{ false: c.border, true: c.primary }} thumbColor="#FFFFFF" />
      </View>
      {now ? <Text style={[styles.note, { color: c.text, fontWeight: '800' }]}>{now}</Text> : null}
      <Text style={[styles.note, { color: c.muted }]}>بيطلع للزبون تحت «اطلب من المحلات» أكتر صنفين أو تلاتة انطلبو من المحلات بالترتيب، بلا عدد الطلبات (العدد بتشوفو إنت بس هون). بيعدّ طلبات اليوم، وإذا كانت قليلة بيعدّ آخر 7 أيام. الصنف لازم ينطلب 3 مرات على الأقل، وإذا ما في طلبات كفاية ما بيطلع شي.</Text>
      {message ? <Text accessibilityLiveRegion="polite" style={[styles.note, { color: c.text, fontWeight: '800' }]}>{message}</Text> : null}
      {asking !== null ? (
        <View style={[styles.ask, { backgroundColor: c.raised }]}>
          <Text style={[styles.askText, { color: c.text }]}>{asking ? 'تشغيل «الأكتر طلباً»؟ بتطلع لكل الزباين بالرئيسية، بلا عدد الطلبات.' : 'توقيف «الأكتر طلباً»؟ بتختفي من عند الزباين.'}</Text>
          <View style={styles.askButtons}>
            <Pressable accessibilityRole="button" disabled={busy} onPress={() => void save(asking)} style={[styles.askButton, { backgroundColor: c.primary }]}>{busy ? <ActivityIndicator color={c.background} /> : <Text style={[styles.askButtonText, { color: c.background }]}>{asking ? 'إي، شغّل' : 'إي، وقّف'}</Text>}</Pressable>
            <Pressable accessibilityRole="button" disabled={busy} onPress={() => setAsking(null)} style={[styles.askButton, { borderWidth: 1.5, borderColor: c.border }]}><Text style={[styles.askButtonText, { color: c.text }]}>رجوع</Text></Pressable>
          </View>
        </View>
      ) : null}
    </View>
  );
}

/**
 * The app owner's switch for «عروض اليوم»: the shops' offers on the customers' home page as a row of cards
 * instead of the one card that turns. Shows nothing on a database without the feature. Switching asks once.
 */
export function HomeDealsSwitchCard({ palette: c }: { palette: Palette }) {
  const [saved, setSaved] = useState<boolean | null>(null);
  const [asking, setAsking] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  // the part is an object with a yes/no in it; a database without the feature sends no such part
  const read = (value: unknown) => value && typeof value === 'object' && !Array.isArray(value) && typeof (value as Record<string, unknown>).enabled === 'boolean' ? (value as { enabled: boolean }).enabled : null;
  useEffect(() => {
    if (!supabase) return;
    let live = true;
    void Promise.resolve(supabase.rpc('get_delivery_status')).then(({ data, error }) => {
      const on = error || !data || typeof data !== 'object' || Array.isArray(data) ? null : read((data as Record<string, unknown>).home_deals);
      if (live && on !== null) setSaved(on);
    }, () => {});
    return () => { live = false; };
  }, []);
  if (saved === null) return null;
  const save = async (enabled: boolean) => {
    if (!supabase || busy) return;
    setBusy(true); setMessage('');
    let next: boolean | null = null;
    try {
      const { data, error } = await supabase.rpc('set_home_deals', { p_enabled: enabled });
      next = error ? null : read(data);
    } catch { next = null; }
    setBusy(false); setAsking(null);
    if (next === null) { setMessage('ما انحفظ التغيير. تأكد من الاتصال وجرّب مرة ثانية.'); return; }
    setSaved(next);
    setMessage(next ? 'انحفظ. «عروض اليوم» شغّالة.' : 'انحفظ. «عروض اليوم» موقّفة والعروض رجعت للكرت القديم.');
  };
  return (
    <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]}>
      <View style={styles.head}>
        <Text style={styles.emoji}>🔥</Text>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={[styles.title, { color: c.text }]}>عروض اليوم بالرئيسية</Text>
          <Text style={[styles.hint, { color: c.muted }]}>{saved ? 'شغّالة' : 'موقّفة'}</Text>
        </View>
        <Switch value={asking ?? saved} disabled={busy} onValueChange={(enabled) => { setMessage(''); setAsking(enabled === saved ? null : enabled); }} accessibilityLabel="تشغيل عروض اليوم بالرئيسية" trackColor={{ false: c.border, true: c.primary }} thumbColor="#FFFFFF" />
      </View>
      <Text style={[styles.note, { color: c.muted }]}>وهي شغّالة: عروض المحلات (خصم السعر والهدايا) بتطلع للزبون بالرئيسية كروت جنب بعض بالصورة ونسبة الخصم والسعر، وبتتحرك لحالها كل 3 ثواني، وعرض التوصيل بيطلع شريط تحتها. وهي موقّفة: بتضل متل ما كانت، كرت واحد بيقلّب. إذا ما في ولا عرض ما بيطلع شي.</Text>
      {message ? <Text accessibilityLiveRegion="polite" style={[styles.note, { color: c.text, fontWeight: '800' }]}>{message}</Text> : null}
      {asking !== null ? (
        <View style={[styles.ask, { backgroundColor: c.raised }]}>
          <Text style={[styles.askText, { color: c.text }]}>{asking ? 'تشغيل «عروض اليوم»؟ العروض بتطلع لكل الزباين بالرئيسية بالشكل الجديد.' : 'توقيف «عروض اليوم»؟ العروض بترجع للكرت القديم عند كل الزباين.'}</Text>
          <View style={styles.askButtons}>
            <Pressable accessibilityRole="button" disabled={busy} onPress={() => void save(asking)} style={[styles.askButton, { backgroundColor: c.primary }]}>{busy ? <ActivityIndicator color={c.background} /> : <Text style={[styles.askButtonText, { color: c.background }]}>{asking ? 'إي، شغّل' : 'إي، وقّف'}</Text>}</Pressable>
            <Pressable accessibilityRole="button" disabled={busy} onPress={() => setAsking(null)} style={[styles.askButton, { borderWidth: 1.5, borderColor: c.border }]}><Text style={[styles.askButtonText, { color: c.text }]}>رجوع</Text></Pressable>
          </View>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { direction: 'rtl', borderWidth: 1, borderRadius: 18, padding: 14, gap: 10 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  emoji: { fontSize: 24 },
  title: { fontSize: 16, fontWeight: '900', textAlign: 'right', writingDirection: 'rtl' },
  hint: { fontSize: 12.5, fontWeight: '700', textAlign: 'right', writingDirection: 'rtl', marginTop: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderRadius: 14, paddingHorizontal: 10, paddingVertical: 8 },
  rowLabel: { width: 44, fontSize: 13, fontWeight: '800', textAlign: 'right', writingDirection: 'rtl' },
  rowValue: { flex: 1, minWidth: 0, fontSize: 15.5, fontWeight: '900', textAlign: 'center', fontVariant: ['tabular-nums'] },
  step: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  stepText: { fontSize: 22, fontWeight: '900', lineHeight: 26 },
  half: { minHeight: 40, paddingHorizontal: 10, borderRadius: 12, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  halfText: { fontSize: 13, fontWeight: '900' },
  note: { fontSize: 12.5, lineHeight: 20, textAlign: 'right', writingDirection: 'rtl', paddingHorizontal: 2 },
  ask: { borderRadius: 16, padding: 12, gap: 10 },
  askText: { fontSize: 14, fontWeight: '800', lineHeight: 22, textAlign: 'right', writingDirection: 'rtl' },
  askButtons: { flexDirection: 'row', gap: 10 },
  askButton: { flex: 1, minHeight: 46, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  askButtonText: { fontSize: 15, fontWeight: '900' },
  big: { minHeight: 50, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  bigText: { fontSize: 15.5, fontWeight: '900' },
});
