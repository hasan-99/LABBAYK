import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { SymbolView } from 'expo-symbols';
import { AppText as Text } from '@/components/AppText';
import { Pressable } from '@/components/PressableFeedback';
import { clockLabel, readDeliveryStatus, type DeliveryStatus } from '@/lib/delivery-hours';
import { lastSeen, rememberSeen } from '@/lib/last-seen';
import { supabase } from '@/lib/supabase';

type Palette = { text: string; muted: string; surface: string; raised: string; border: string; primary: string; background: string; accent: string };
type Draft = { open: number; close: number };

const DEFAULT_HOURS: Draft = { open: 9 * 60, close: 23 * 60 };
const dayWord = (day: 'today' | 'tomorrow' | null) => day === 'today' ? 'اليوم ' : day === 'tomorrow' ? 'بكرا ' : '';
const shift = (minute: number, by: number) => (minute + by + 1440) % 1440;

/** The new state after a change, or null when the change did not go through. */
async function answerOf(call: () => PromiseLike<{ data: unknown; error: unknown }>): Promise<DeliveryStatus | null> {
  try {
    const { data, error } = await call();
    return error ? null : readDeliveryStatus(data);
  } catch { return null; }
}

function reasonLine(status: DeliveryStatus): string {
  if (!status.open) {
    return status.reason === 'manual'
      ? 'إنت سكّرتو بإيدك. بيضل مسكّر لحتى ترجع تفتحو، حتى لو إجا وقت الفتح.'
      : status.openMinute !== null ? `مسكّر حسب الساعات. بيفتح لحالو ${dayWord(status.opensDay)}الساعة ${clockLabel(status.openMinute)}.` : 'مسكّر حسب الساعات.';
  }
  if (status.closeMinute === null) return 'ما في ساعات محددة، التوصيل مفتوح 24 ساعة.';
  return status.forcedOpen
    ? `إنت فتحتو بإيدك برّا الساعات. بيسكّر لحالو ${dayWord(status.closesDay)}الساعة ${clockLabel(status.closeMinute)}.`
    : `بيسكّر لحالو ${dayWord(status.closesDay)}الساعة ${clockLabel(status.closeMinute)}.`;
}

/**
 * What the «أوقات التوصيل» row of the admin's settings shows: open or closed now, and the hours in a few words.
 * Null while it loads and when the database does not have the feature yet (the row is then left out).
 */
export function useDeliveryHoursSummary(round: number): { open: boolean; hint: string } | null {
  const [status, setStatus] = useState<DeliveryStatus | null>(() => lastSeen<DeliveryStatus>('delivery-hours'));
  useEffect(() => {
    if (!supabase) return;
    let live = true;
    void supabase.rpc('get_delivery_status').then(({ data, error }) => {
      const next = error ? null : readDeliveryStatus(data);
      if (next) rememberSeen('delivery-hours', next);
      if (live && next) setStatus(next);
    }, () => undefined);
    return () => { live = false; };
  }, [round]);
  if (!status) return null;
  const hint = !status.open && status.reason === 'manual' ? 'مسكّر بإيدك لحتى ترجع تفتحو'
    : status.openMinute !== null && status.closeMinute !== null ? `من ${clockLabel(status.openMinute)} لـ ${clockLabel(status.closeMinute)}`
    : 'بدون ساعات · مفتوح 24 ساعة';
  return { open: status.open, hint };
}

/**
 * Administrator's «أوقات التوصيل» card: open / close delivery now, and the daily hours.
 * Shows nothing when the database does not have the feature yet (a spinner while loading, with `showLoading`).
 */
export function DeliveryHoursCard({ palette: c, light, round, showLoading, readOnly }: { palette: Palette; light: boolean; round: number; showLoading?: boolean; /** shows the state and the hours without the buttons that change them */ readOnly?: boolean }) {
  const [status, setStatus] = useState<DeliveryStatus | null>(null);
  const [busy, setBusy] = useState<'switch' | 'hours' | null>(null);
  const [askClose, setAskClose] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [message, setMessage] = useState('');
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    if (!supabase) return;
    let live = true;
    void supabase.rpc('get_delivery_status').then(({ data, error }) => {
      const next = error ? null : readDeliveryStatus(data);
      if (next) rememberSeen('delivery-hours', next);
      if (live && next) setStatus(next);
      if (live) setLoaded(true);
    }, () => { if (live) setLoaded(true); });
    return () => { live = false; };
  }, [round]);
  if (!status) return showLoading && !loaded ? <ActivityIndicator color={c.primary} style={{ margin: 24 }} /> : null;

  const stop = light ? { bg: '#FBE5E3', fg: '#B3261E' } : { bg: '#40201E', fg: '#FF8A80' };
  const good = light ? { bg: '#E4F3D2', fg: '#2F5A12' } : { bg: '#2A4420', fg: '#B7FF30' };
  const run = async (kind: 'switch' | 'hours', call: () => PromiseLike<{ data: unknown; error: unknown }>) => {
    if (busy) return false;
    setBusy(kind); setMessage('');
    const next = await answerOf(call);
    setBusy(null);
    if (!next) { setMessage('ما قدرنا نحفظ التغيير. تأكد من الاتصال وجرّب مرة ثانية.'); return false; }
    rememberSeen('delivery-hours', next);
    setStatus(next);
    return true;
  };
  const setOpen = async (open: boolean) => {
    if (!supabase) return;
    const client = supabase;
    setAskClose(false);
    await run('switch', () => client.rpc('set_delivery_open', { p_open: open }));
  };
  const saveHours = async (hours: Draft | null) => {
    if (!supabase) return;
    const client = supabase;
    if (hours && hours.open === hours.close) { setMessage('وقت الفتح والتسكير ما بيصير يكونوا نفس الساعة.'); return; }
    // The database takes two numbers, or two nulls for "no hours" (open around the clock).
    const args = hours ? { p_open_minute: hours.open, p_close_minute: hours.close } : { p_open_minute: null as unknown as number, p_close_minute: null as unknown as number };
    if (await run('hours', () => client.rpc('set_delivery_hours', args))) setDraft(null);
  };
  const stepper = (label: string, key: keyof Draft) => draft && (
    <View style={[styles.editRow, { borderColor: c.border, backgroundColor: c.background }]}>
      <Text style={[styles.editLabel, { color: c.muted }]}>{label}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={`${label}: ساعة أبكر`} disabled={!!busy} onPress={() => setDraft({ ...draft, [key]: shift(draft[key], -60) })} style={[styles.step, { backgroundColor: c.raised }]}><Text style={[styles.stepText, { color: c.text }]}>−</Text></Pressable>
      <Text style={[styles.editValue, { color: c.text }]}>{clockLabel(draft[key])}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={`${label}: ساعة أبعد`} disabled={!!busy} onPress={() => setDraft({ ...draft, [key]: shift(draft[key], 60) })} style={[styles.step, { backgroundColor: c.raised }]}><Text style={[styles.stepText, { color: c.text }]}>+</Text></Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel={`${label}: نص ساعة`} disabled={!!busy} onPress={() => setDraft({ ...draft, [key]: shift(draft[key], draft[key] % 60 === 0 ? 30 : -30) })} style={[styles.half, { borderColor: c.border }, draft[key] % 60 !== 0 && { backgroundColor: good.bg, borderColor: good.bg }]}><Text style={[styles.halfText, { color: draft[key] % 60 !== 0 ? good.fg : c.muted }]}>ونص</Text></Pressable>
    </View>
  );
  const hasHours = status.openMinute !== null && status.closeMinute !== null;

  return (
    <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]}>
      <View style={styles.head}>
        <View style={[styles.icon, { backgroundColor: c.raised }]}><SymbolView name={{ ios: 'clock', android: 'schedule', web: 'schedule' }} size={21} tintColor={light ? c.accent : c.primary} /></View>
        <Text style={[styles.title, { color: c.text }]}>أوقات التوصيل</Text>
        <View style={[styles.pill, { backgroundColor: status.open ? good.bg : stop.bg }]}><Text style={[styles.pillText, { color: status.open ? good.fg : stop.fg }]}>{status.open ? 'مفتوح هلق' : 'مسكّر هلق'}</Text></View>
      </View>
      <Text style={[styles.why, { color: c.muted }]}>{reasonLine(status)}</Text>

      {readOnly ? null : askClose ? (
        <View style={[styles.ask, { backgroundColor: stop.bg }]}>
          <Text style={[styles.askText, { color: stop.fg }]}>متأكد؟ الزباين ما رح يقدروا يبعتوا طلبات لحتى ترجع تفتحو.</Text>
          <View style={styles.askButtons}>
            <Pressable accessibilityRole="button" disabled={!!busy} onPress={() => void setOpen(false)} style={[styles.askButton, { backgroundColor: stop.fg }]}><Text style={[styles.askButtonText, { color: stop.bg }]}>إي، سكّر</Text></Pressable>
            <Pressable accessibilityRole="button" disabled={!!busy} onPress={() => setAskClose(false)} style={[styles.askButton, { borderWidth: 1.5, borderColor: stop.fg }]}><Text style={[styles.askButtonText, { color: stop.fg }]}>إلغاء</Text></Pressable>
          </View>
        </View>
      ) : status.open ? (
        <Pressable accessibilityRole="button" disabled={!!busy} onPress={() => setAskClose(true)} style={[styles.big, { backgroundColor: stop.bg, borderWidth: 1.5, borderColor: stop.fg }]}>
          {busy === 'switch' ? <ActivityIndicator color={stop.fg} /> : <Text style={[styles.bigText, { color: stop.fg }]}>سكّر التوصيل هلق</Text>}
        </Pressable>
      ) : (
        <Pressable accessibilityRole="button" disabled={!!busy} onPress={() => void setOpen(true)} style={[styles.big, { backgroundColor: c.primary }]}>
          {busy === 'switch' ? <ActivityIndicator color={c.background} /> : <Text style={[styles.bigText, { color: c.background }]}>افتح التوصيل هلق</Text>}
        </Pressable>
      )}

      <View style={[styles.hours, { borderTopColor: c.border }]}>
        <Text style={[styles.label, { color: c.text }]}>ساعات التوصيل <Text style={{ color: c.muted, fontWeight: '700' }}>(نفسها كل يوم)</Text></Text>
        {draft ? <>
          {stepper('بيفتح', 'open')}
          {stepper('بيسكّر', 'close')}
          <View style={styles.askButtons}>
            <Pressable accessibilityRole="button" disabled={!!busy} onPress={() => void saveHours(draft)} style={[styles.askButton, { backgroundColor: c.primary }]}>
              {busy === 'hours' ? <ActivityIndicator color={c.background} /> : <Text style={[styles.askButtonText, { color: c.background }]}>حفظ الساعات</Text>}
            </Pressable>
            <Pressable accessibilityRole="button" disabled={!!busy} onPress={() => { setDraft(null); setMessage(''); }} style={[styles.askButton, { borderWidth: 1.5, borderColor: c.border }]}><Text style={[styles.askButtonText, { color: c.text }]}>إلغاء</Text></Pressable>
          </View>
          {hasHours ? <Pressable accessibilityRole="button" disabled={!!busy} onPress={() => void saveHours(null)} style={styles.clear}><Text style={[styles.clearText, { color: c.muted }]}>بدون ساعات (مفتوح 24 ساعة)</Text></Pressable> : null}
        </> : <>
          {hasHours ? (
            <View style={styles.times}>
              <View style={[styles.time, { backgroundColor: c.background, borderColor: c.border }]}><Text style={[styles.timeLabel, { color: c.muted }]}>بيفتح</Text><Text style={[styles.timeValue, { color: c.text }]}>{clockLabel(status.openMinute ?? 0)}</Text></View>
              <View style={[styles.time, { backgroundColor: c.background, borderColor: c.border }]}><Text style={[styles.timeLabel, { color: c.muted }]}>بيسكّر</Text><Text style={[styles.timeValue, { color: c.text }]}>{clockLabel(status.closeMinute ?? 0)}</Text></View>
            </View>
          ) : <Text style={[styles.why, { color: c.muted }]}>ما في ساعات محددة لسا.</Text>}
          {readOnly ? null : <Pressable accessibilityRole="button" disabled={!!busy} onPress={() => { setMessage(''); setDraft(hasHours ? { open: status.openMinute ?? DEFAULT_HOURS.open, close: status.closeMinute ?? DEFAULT_HOURS.close } : DEFAULT_HOURS); }} style={[styles.edit, { borderColor: c.border }]}>
            <Text style={[styles.editText, { color: c.text }]}>{hasHours ? 'تعديل الساعات' : 'تحديد الساعات'}</Text>
          </Pressable>}
        </>}
      </View>
      {readOnly ? <Text style={[styles.why, { color: c.muted }]}>للعرض بس. فتح وتسكير التوصيل وتعديل الساعات عند صاحب التطبيق.</Text> : null}
      {message ? <Text accessibilityRole="alert" style={[styles.error, { color: stop.fg }]}>{message}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { direction: 'rtl', borderWidth: 1, borderRadius: 18, padding: 14, gap: 12 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  icon: { width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  title: { flex: 1, minWidth: 0, fontSize: 17, fontWeight: '900', textAlign: 'right', writingDirection: 'rtl' },
  pill: { borderRadius: 12, paddingHorizontal: 12, paddingVertical: 4 },
  pillText: { fontSize: 13, fontWeight: '900' },
  why: { fontSize: 14, fontWeight: '700', lineHeight: 22, textAlign: 'right', writingDirection: 'rtl' },
  big: { minHeight: 52, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  bigText: { fontSize: 16, fontWeight: '900' },
  ask: { borderRadius: 16, padding: 12, gap: 10 },
  askText: { fontSize: 14.5, fontWeight: '800', lineHeight: 23, textAlign: 'right', writingDirection: 'rtl' },
  askButtons: { flexDirection: 'row', gap: 10 },
  askButton: { flex: 1, minHeight: 46, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  askButtonText: { fontSize: 15, fontWeight: '900' },
  hours: { borderTopWidth: 1, paddingTop: 12, gap: 10 },
  label: { fontSize: 14, fontWeight: '900', textAlign: 'right', writingDirection: 'rtl' },
  times: { flexDirection: 'row', gap: 10 },
  time: { flex: 1, minWidth: 0, borderWidth: 1, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 8 },
  timeLabel: { fontSize: 12, fontWeight: '700', textAlign: 'right', writingDirection: 'rtl' },
  timeValue: { fontSize: 17, fontWeight: '900', textAlign: 'right', writingDirection: 'rtl', fontVariant: ['tabular-nums'] },
  edit: { minHeight: 46, borderRadius: 14, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  editText: { fontSize: 15, fontWeight: '900' },
  editRow: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderRadius: 14, paddingHorizontal: 10, paddingVertical: 8 },
  editLabel: { width: 48, fontSize: 13, fontWeight: '800', textAlign: 'right', writingDirection: 'rtl' },
  editValue: { flex: 1, minWidth: 0, fontSize: 16, fontWeight: '900', textAlign: 'center', fontVariant: ['tabular-nums'] },
  step: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  stepText: { fontSize: 22, fontWeight: '900', lineHeight: 26 },
  half: { minHeight: 40, paddingHorizontal: 10, borderRadius: 12, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  halfText: { fontSize: 13, fontWeight: '900' },
  clear: { minHeight: 40, alignItems: 'center', justifyContent: 'center' },
  clearText: { fontSize: 14, fontWeight: '800', textDecorationLine: 'underline' },
  error: { fontSize: 13.5, fontWeight: '800', textAlign: 'right', writingDirection: 'rtl' },
});
