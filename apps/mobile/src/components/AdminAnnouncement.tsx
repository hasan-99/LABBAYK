import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, TextInput, View } from 'react-native';
import { SymbolView } from 'expo-symbols';
import { AppText as Text } from '@/components/AppText';
import { Pressable } from '@/components/PressableFeedback';
import { agoLabel } from '@/lib/stores';
import { supabase } from '@/lib/supabase';

type Palette = { text: string; muted: string; surface: string; raised: string; border: string; primary: string; background: string; accent: string };
type Audience = 'customers' | 'everyone';
type Sent = { id: number; title: string; body: string; audience: Audience; recipients: number; sentAt: string };
type Overview = { customers: number; everyone: number; recent: Sent[] };
type Loaded = { kind: 'ready'; overview: Overview } | { kind: 'missing' } | { kind: 'failed' };
type Outcome = { kind: 'sent'; recipients: number } | { kind: 'refused'; reason: string } | { kind: 'lost' };

export const ANNOUNCEMENT_TITLE_MAX = 60;
export const ANNOUNCEMENT_BODY_MAX = 200;

const grouped = (value: number) => String(value).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
const whole = (value: unknown) => { const n = Number(value); return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0; };

function whenLabel(iso: string): string {
  const days = Math.floor((Date.now() - Date.parse(iso)) / 86_400_000);
  if (!Number.isFinite(days) || days < 1) return agoLabel(iso);
  return days === 1 ? 'قبل يوم' : days === 2 ? 'قبل يومين' : days <= 10 ? `قبل ${days} أيام` : `قبل ${days} يوم`;
}

function readOverview(value: unknown): Overview | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const source = value as Record<string, unknown>;
  const recent = (Array.isArray(source.recent) ? source.recent : []).flatMap((entry): Sent[] => {
    if (!entry || typeof entry !== 'object') return [];
    const row = entry as Record<string, unknown>;
    if (typeof row.title !== 'string' || typeof row.body !== 'string' || typeof row.sent_at !== 'string') return [];
    return [{ id: whole(row.id), title: row.title, body: row.body, audience: row.audience === 'everyone' ? 'everyone' : 'customers', recipients: whole(row.recipients), sentAt: row.sent_at }];
  });
  return { customers: whole(source.customers), everyone: whole(source.everyone), recent };
}

// The try/catch blocks live out here so the component itself stays simple.
export async function loadOverview(): Promise<Loaded> {
  if (!supabase) return { kind: 'failed' };
  try {
    const { data, error } = await supabase.rpc('admin_announcement_overview');
    if (error) return { kind: error.code === 'PGRST202' || error.code === '42883' ? 'missing' : 'failed' };
    const overview = readOverview(data);
    return overview ? { kind: 'ready', overview } : { kind: 'failed' };
  } catch { return { kind: 'failed' }; }
}

export async function send(title: string, body: string, audience: Audience): Promise<Outcome> {
  if (!supabase) return { kind: 'lost' };
  try {
    const { data, error } = await supabase.rpc('admin_send_announcement', { p_title: title, p_body: body, p_audience: audience });
    // An answer from the database means nothing was sent; no answer at all leaves it unknown.
    if (error) return error.code ? { kind: 'refused', reason: error.message ?? '' } : { kind: 'lost' };
    const recipients = data && typeof data === 'object' && !Array.isArray(data) ? whole((data as Record<string, unknown>).recipients) : 0;
    return { kind: 'sent', recipients };
  } catch { return { kind: 'lost' }; }
}

export function refusalText(reason: string): string {
  if (reason.includes('Announcement already sent')) return 'نفس الإشعار انبعت من شوي (بآخر 10 دقايق)، فما بعتناه مرة تانية.';
  if (reason.includes('Administrator access required')) return 'هالحساب مو حساب إدارة. ما انبعت شي.';
  if (reason.includes('title must be')) return `العنوان لازم يكون بين حرفين و${ANNOUNCEMENT_TITLE_MAX} حرف. ما انبعت شي.`;
  if (reason.includes('text must be')) return `النص لازم يكون بين حرفين و${ANNOUNCEMENT_BODY_MAX} حرف. ما انبعت شي.`;
  return 'ما قدرنا نبعت الإشعار، وما انبعت شي. جرّب مرة ثانية.';
}

/**
 * Administrator's «إشعار للزباين» form: a title and a text, sent as a notification to every
 * customer (or to everyone), with a confirmation step and the list of what was sent lately.
 */
export function AdminAnnouncement({ palette: c, light }: { palette: Palette; light: boolean }) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [round, setRound] = useState(0);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [audience, setAudience] = useState<Audience>('customers');
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ good: boolean; text: string } | null>(null);
  useEffect(() => {
    let live = true;
    void loadOverview().then((next) => { if (live) setLoaded((before) => next.kind === 'ready' || before?.kind !== 'ready' ? next : before); });
    return () => { live = false; };
  }, [round]);

  const stop = light ? { bg: '#FBE5E3', fg: '#B3261E' } : { bg: '#40201E', fg: '#FF8A80' };
  const good = light ? { bg: '#E4F3D2', fg: '#2F5A12' } : { bg: '#2A4420', fg: '#B7FF30' };
  const warn = light ? { bg: '#FFF1D6', fg: '#7A4B00' } : { bg: '#3F3216', fg: '#FFD27A' };

  if (!loaded) return <View style={styles.center}><ActivityIndicator color={c.primary} /></View>;
  if (loaded.kind !== 'ready') {
    return (
      <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]}>
        <Text style={[styles.title, { color: c.text }]}>{loaded.kind === 'missing' ? 'الميزة لسا مو مفعّلة' : 'ما قدرنا نفتح الصفحة'}</Text>
        <Text style={[styles.hint, { color: c.muted }]}>{loaded.kind === 'missing' ? 'لازم ينطبّق ملف قاعدة البيانات تبع الإشعارات أول، وبعدها بتشتغل من هون.' : 'تأكد من الاتصال وجرّب مرة ثانية.'}</Text>
        <Pressable accessibilityRole="button" onPress={() => { setLoaded(null); setRound((n) => n + 1); }} style={[styles.outline, { borderColor: c.border }]}><Text style={[styles.outlineText, { color: c.text }]}>جرّب مرة ثانية</Text></Pressable>
      </View>
    );
  }

  const { overview } = loaded;
  const cleanTitle = title.trim();
  const cleanBody = body.trim();
  const ready = cleanTitle.length >= 2 && cleanBody.length >= 2;
  const count = audience === 'customers' ? overview.customers : overview.everyone;
  const whoLabel = (who: Audience) => who === 'customers' ? 'الزباين' : 'الكل';
  const locked = asking || busy;
  const confirm = async () => {
    if (busy || !ready) return;
    setBusy(true); setNote(null);
    const outcome = await send(cleanTitle, cleanBody, audience);
    setBusy(false); setAsking(false);
    if (outcome.kind === 'sent') {
      setTitle(''); setBody(''); setAudience('customers');
      setNote({ good: true, text: `انبعت الإشعار لـ ${grouped(outcome.recipients)} حساب.` });
    } else if (outcome.kind === 'refused') {
      setNote({ good: false, text: refusalText(outcome.reason) });
    } else {
      setNote({ good: false, text: 'ما وصلنا جواب من السيرفر. قبل ما تعيد، شوف «آخر الإشعارات» تحت: إذا طالع فيها، يعني انبعت.' });
    }
    setRound((n) => n + 1);
  };
  const field = { color: c.text, backgroundColor: c.background, borderColor: c.border };
  const choice = (who: Audience, label: string, detail: string) => {
    const on = audience === who;
    return (
      <Pressable accessibilityRole="radio" accessibilityState={{ selected: on, disabled: locked }} accessibilityLabel={label} disabled={locked} onPress={() => setAudience(who)} style={[styles.choice, { borderColor: on ? (light ? c.accent : c.primary) : c.border, backgroundColor: on ? c.raised : c.background }]}>
        <View style={[styles.radio, { borderColor: on ? (light ? c.accent : c.primary) : c.muted }]}>{on ? <View style={[styles.radioDot, { backgroundColor: light ? c.accent : c.primary }]} /> : null}</View>
        <View style={styles.choiceText}>
          <Text style={[styles.choiceLabel, { color: c.text }]}>{label}</Text>
          <Text style={[styles.choiceDetail, { color: c.muted }]}>{detail}</Text>
        </View>
      </Pressable>
    );
  };

  return (
    <View style={styles.page}>
      <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]}>
        <View style={styles.labelRow}>
          <Text style={[styles.label, { color: c.text }]}>العنوان</Text>
          <Text style={[styles.counter, { color: c.muted }]}>{title.length}/{ANNOUNCEMENT_TITLE_MAX}</Text>
        </View>
        <TextInput value={title} onChangeText={(text) => { setTitle(text.replace(/\n/g, ' ').slice(0, ANNOUNCEMENT_TITLE_MAX)); setNote(null); }} editable={!locked} maxLength={ANNOUNCEMENT_TITLE_MAX} placeholder="مثال: تسالي السهرة وصلت 😎" placeholderTextColor={c.muted} accessibilityLabel="عنوان الإشعار" returnKeyType="next" style={[styles.input, field]} />
        <View style={styles.labelRow}>
          <Text style={[styles.label, { color: c.text }]}>النص</Text>
          <Text style={[styles.counter, { color: c.muted }]}>{body.length}/{ANNOUNCEMENT_BODY_MAX}</Text>
        </View>
        <TextInput value={body} onChangeText={(text) => { setBody(text.slice(0, ANNOUNCEMENT_BODY_MAX)); setNote(null); }} editable={!locked} multiline maxLength={ANNOUNCEMENT_BODY_MAX} textAlignVertical="top" placeholder="اكتب نص الإشعار هون" placeholderTextColor={c.muted} accessibilityLabel="نص الإشعار" style={[styles.input, styles.area, field]} />

        <Text style={[styles.label, { color: c.text }]}>لمين ينبعت؟</Text>
        <View accessibilityRole="radiogroup" style={styles.choices}>
          {choice('customers', `الزباين (${grouped(overview.customers)})`, 'كل حسابات الزباين، بدون السائقين والإدارة')}
          {choice('everyone', `الكل (${grouped(overview.everyone)})`, 'الزباين والسائقين والإدارة')}
        </View>
      </View>

      {ready ? (
        <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]}>
          <Text style={[styles.label, { color: c.muted }]}>هيك بيطلع عالجوال</Text>
          <View style={[styles.preview, { backgroundColor: c.background, borderColor: c.border }]}>
            <View style={[styles.previewIcon, { backgroundColor: c.raised }]}><SymbolView name={{ ios: 'bell.fill', android: 'notifications', web: 'notifications' }} size={18} tintColor={light ? c.accent : c.primary} /></View>
            <View style={styles.choiceText}>
              <Text style={[styles.previewApp, { color: c.muted }]}>لَبّيك · هلأ</Text>
              <Text style={[styles.previewTitle, { color: c.text }]}>{cleanTitle}</Text>
              <Text style={[styles.previewBody, { color: c.text }]}>{cleanBody}</Text>
            </View>
          </View>
        </View>
      ) : null}

      {note ? <Text accessibilityRole="alert" style={[styles.note, { backgroundColor: note.good ? good.bg : stop.bg, color: note.good ? good.fg : stop.fg }]}>{note.text}</Text> : null}

      {asking ? (
        <View style={[styles.ask, { backgroundColor: warn.bg }]}>
          <Text style={[styles.askText, { color: warn.fg }]}>رح ينبعت هلق لـ {grouped(count)} حساب ({whoLabel(audience)}). بعد الإرسال ما في تراجع.</Text>
          <View style={styles.askButtons}>
            <Pressable accessibilityRole="button" disabled={busy} onPress={() => void confirm()} style={[styles.askButton, { backgroundColor: warn.fg }]}>
              {busy ? <ActivityIndicator color={warn.bg} /> : <Text style={[styles.askButtonText, { color: warn.bg }]}>إي، ابعت</Text>}
            </Pressable>
            <Pressable accessibilityRole="button" disabled={busy} onPress={() => setAsking(false)} style={[styles.askButton, { borderWidth: 1.5, borderColor: warn.fg }]}><Text style={[styles.askButtonText, { color: warn.fg }]}>إلغاء</Text></Pressable>
          </View>
        </View>
      ) : (
        <Pressable accessibilityRole="button" accessibilityState={{ disabled: !ready }} disabled={!ready} onPress={() => { setNote(null); setAsking(true); }} style={[styles.big, { backgroundColor: ready ? c.primary : c.raised }]}>
          <Text style={[styles.bigText, { color: ready ? c.background : c.muted }]}>إرسال الإشعار</Text>
        </Pressable>
      )}
      <Text style={[styles.hint, { color: c.muted }]}>بيوصل كإشعار عالجوال للي مفعّل الإشعارات، وبيضل بقائمة الإشعارات جوّا التطبيق.</Text>

      <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]}>
        <Text style={[styles.title, { color: c.text }]}>آخر الإشعارات</Text>
        {overview.recent.length ? overview.recent.map((sent, index) => (
          <View key={sent.id} style={[styles.sent, index > 0 && { borderTopWidth: 1, borderTopColor: c.border }]}>
            <Text style={[styles.sentTitle, { color: c.text }]}>{sent.title}</Text>
            <Text style={[styles.sentBody, { color: c.muted }]}>{sent.body}</Text>
            <Text style={[styles.sentMeta, { color: c.muted }]}>{whenLabel(sent.sentAt)} · {whoLabel(sent.audience)} · {grouped(sent.recipients)} حساب</Text>
          </View>
        )) : <Text style={[styles.hint, { color: c.muted }]}>ما انبعت ولا إشعار من هون لسا.</Text>}
      </View>
    </View>
  );
}

const rtl = { textAlign: 'right', writingDirection: 'rtl' } as const;
const styles = StyleSheet.create({
  page: { direction: 'rtl', gap: 12 },
  center: { minHeight: 160, alignItems: 'center', justifyContent: 'center' },
  card: { direction: 'rtl', borderWidth: 1, borderRadius: 18, padding: 14, gap: 10 },
  title: { fontSize: 16, fontWeight: '900', ...rtl },
  hint: { fontSize: 13.5, fontWeight: '700', lineHeight: 21, ...rtl },
  labelRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  label: { fontSize: 14, fontWeight: '900', ...rtl },
  counter: { fontSize: 12, fontWeight: '700', fontVariant: ['tabular-nums'] },
  input: { borderWidth: 1, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12, minHeight: 52, fontSize: 15.5, fontWeight: '700', ...rtl },
  area: { minHeight: 108, lineHeight: 23 },
  choices: { gap: 8 },
  choice: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1.5, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 10, minHeight: 58 },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  radioDot: { width: 10, height: 10, borderRadius: 5 },
  choiceText: { flex: 1, minWidth: 0, gap: 2 },
  choiceLabel: { fontSize: 15, fontWeight: '900', ...rtl },
  choiceDetail: { fontSize: 12.5, fontWeight: '700', ...rtl },
  preview: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, borderWidth: 1, borderRadius: 16, padding: 12 },
  previewIcon: { width: 34, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  previewApp: { fontSize: 12, fontWeight: '700', ...rtl },
  previewTitle: { fontSize: 15, fontWeight: '900', ...rtl },
  previewBody: { fontSize: 14, fontWeight: '600', lineHeight: 22, ...rtl },
  note: { borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12, fontSize: 14, fontWeight: '800', lineHeight: 22, overflow: 'hidden', ...rtl },
  ask: { borderRadius: 16, padding: 12, gap: 10 },
  askText: { fontSize: 14.5, fontWeight: '800', lineHeight: 23, ...rtl },
  askButtons: { flexDirection: 'row', gap: 10 },
  askButton: { flex: 1, minHeight: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  askButtonText: { fontSize: 15, fontWeight: '900' },
  big: { minHeight: 54, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  bigText: { fontSize: 16, fontWeight: '900' },
  outline: { minHeight: 46, borderRadius: 14, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  outlineText: { fontSize: 15, fontWeight: '900' },
  sent: { gap: 3, paddingTop: 10 },
  sentTitle: { fontSize: 14.5, fontWeight: '900', ...rtl },
  sentBody: { fontSize: 13.5, fontWeight: '600', lineHeight: 21, ...rtl },
  sentMeta: { fontSize: 12, fontWeight: '700', ...rtl },
});
