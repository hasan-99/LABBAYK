import { useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, StyleSheet, TextInput, View } from 'react-native';
import { SymbolView } from 'expo-symbols';
import { AppText as Text } from '@/components/AppText';
import { confirmDialog } from '@/components/ConfirmDialog';
import { Pressable } from '@/components/PressableFeedback';
import { isSchemaError } from '@/lib/postgrest-errors';
import { supabase } from '@/lib/supabase';

// The app owner's view of how far an app update has spread: how many phones run the newest update, how
// many have it downloaded and are waiting, where it failed and why, and one person's phones on request.
// The numbers come from what each phone reports about itself (ota-report.ts); the database lets only the
// owner read them. Its own page, opened from the owner's statistics page: three numbers first, the rest folded.

type Palette = Record<'text' | 'muted' | 'primary' | 'surface' | 'border' | 'accent' | 'danger' | 'raised', string>;
type Standing = 'latest' | 'pending' | 'downloading' | 'failed' | 'old' | 'unknown';
type Mode = 'classic' | 'testers' | 'smart';
type Stats = {
  settings?: { mode: Mode; reports: boolean; updated_at: string | null } | null;
  days: number; devices: number; users: number; users_all_latest: number; users_several_phones: number;
  standing: Partial<Record<Standing, number>>;
  silent: { users: number; android: number; ios: number } | null;
  latest: { platform: string; runtime: string; channel: string; update_id: string; created_at: string; phones: number; on_latest: number }[];
  by_platform: { platform: string; phones: number; latest: number; pending: number; failed: number; old: number }[];
  by_version: { app_version: string; runtime: string; phones: number; latest: number }[];
  installs: { activated: number; failed: number; download_seconds: number | null; wait_minutes: number | null };
  publish_to_active: { phones: number; average_minutes: number | null; median_minutes: number | null };
  failure_reasons: { stage: string; reason: string; phones: number }[];
  waiting_for: { reason: string; phones: number }[];
};
type Phone = {
  device: string; platform: string; os: string | null; model: string | null; app_version: string; runtime: string; channel: string;
  update_id: string | null; update_created_at: string | null; embedded: boolean; emergency: boolean; pending_id: string | null;
  standing: Standing; state: string; blocked_by: string | null; latest_id: string | null; latest_created_at: string | null;
  last_check_at: string | null; last_activated_at: string | null; failures: number; last_error: string | null;
  last_error_stage: string | null; last_error_at: string | null; first_seen_at: string; last_seen_at: string;
};
type Person = { user_id: string; name: string; phone: string | null; email: string | null; last_sign_in_at: string | null; roles: string[]; phones: Phone[] };

// The owner's switch between the updater as it always was and the new one. Each change is confirmed first.
const modes: { mode: Mode; label: string; about: string; ask: string }[] = [
  { mode: 'classic', label: 'الطريقة القديمة', about: 'التحديث بيشتغل متل ما كان قبل: بيتفعّل بعد ٥ دقايق برا التطبيق أو بعد تسكيرو وفتحو.', ask: 'كل الجوالات بترجع لطريقة التحديث القديمة خلال دقايق من فتح التطبيق.' },
  { mode: 'testers', label: 'الجديدة للأدمن بس', about: 'الطريقة الجديدة شغالة على جوالات الأدمن بس، للتجربة. الباقي عالقديمة.', ask: 'الطريقة الجديدة بتشتغل على جوالات الأدمن بس. باقي المستخدمين ما بيتغيّر عليهن شي.' },
  { mode: 'smart', label: 'الجديدة للكل', about: 'الطريقة الجديدة شغالة عند الكل: التحديث بيتفعّل بأول لحظة آمنة.', ask: 'الطريقة الجديدة بتشتغل عند كل المستخدمين خلال دقايق من فتح التطبيق. فيك ترجع للقديمة بأي وقت من هون.' },
];

const periods: [number, string][] = [[1, 'اليوم'], [7, 'آخر ٧ أيام'], [30, 'آخر ٣٠ يوم']];
const platformName = (platform: string) => platform === 'android' ? 'أندرويد' : platform === 'ios' ? 'آيفون' : platform;
const standingName: Record<Standing, string> = {
  latest: 'على آخر تحديث', pending: 'نزّل التحديث وناطر التفعيل', downloading: 'عم ينزّل التحديث',
  failed: 'فشل عنده التحديث', old: 'على تحديث أقدم', unknown: 'ما في تحديث منشور لنسخته',
};
const stageName = (stage: string) => stage === 'download' ? 'تنزيل' : stage === 'activate' ? 'تفعيل' : stage === 'reload' ? 'إعادة تشغيل' : 'فحص';
const waitingName = (reason: string) => ({
  busy: 'عم يشتغل (سلة، إرسال طلب، حفظ، تسجيل دخول)', 'window-open': 'صفحة أو نافذة مفتوحة، أو سلة فيها أصناف', typing: 'عم يكتب', typed: 'كتب شي وما حفظه',
  'in-use': 'عم يستخدم التطبيق', 'just-saved': 'لسّا حفظ شي', 'restart-limit': 'وصل حدّ إعادات التشغيل', 'failed-before': 'هالتحديث فشل عنده قبل',
  'not-yet': 'ما إجت لحظة مناسبة بعد',
} as Record<string, string>)[reason] ?? reason;
const shortId = (id: string | null | undefined) => id ? id.slice(0, 8) : '—';
const percent = (part: number, whole: number) => whole ? `${+(100 * part / whole).toFixed(1)}%` : '—';
const two = (n: number) => String(n).padStart(2, '0');
/** Damascus time, the way the rest of the owner's page shows it. */
const when = (iso: string | null | undefined) => {
  if (!iso) return '—';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '—';
  const d = new Date(ms + 3 * 3600000);
  return `${two(d.getUTCDate())}/${two(d.getUTCMonth() + 1)} ${two(d.getUTCHours())}:${two(d.getUTCMinutes())}`;
};
const ago = (iso: string | null | undefined) => {
  if (!iso) return '—';
  const minutes = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
  if (!Number.isFinite(minutes)) return '—';
  if (minutes < 1) return 'هلق';
  if (minutes < 60) return `من ${minutes} د`;
  if (minutes < 48 * 60) return `من ${Math.round(minutes / 60)} س`;
  return `من ${Math.round(minutes / 1440)} يوم`;
};
const span = (minutes: number | null | undefined) => {
  if (minutes === null || minutes === undefined || !Number.isFinite(minutes)) return '—';
  if (minutes < 1) return 'أقل من دقيقة';
  if (minutes < 90) return `${Math.round(minutes)} د`;
  if (minutes < 48 * 60) return `${(minutes / 60).toFixed(1)} س`;
  return `${(minutes / 1440).toFixed(1)} يوم`;
};

export function OwnerUpdateStats({ palette: c, round }: { palette: Palette; /** changes when the page is pulled to refresh */ round: number }) {
  const [days, setDays] = useState(7);
  const [loaded, setLoaded] = useState<{ key: string; stats: Stats | null | 'missing' }>();
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<{ query: string; people: Person[] | null }>();
  const [open, setOpen] = useState<string | null>(null);
  const [again, setAgain] = useState(0);
  const [switching, setSwitching] = useState<Mode | null>(null);
  const [switchError, setSwitchError] = useState('');
  const [modeOpen, setModeOpen] = useState(false);
  const [fold, setFold] = useState<string | null>(null);
  const key = `${days}/${round}/${again}`;

  const choose = async (next: typeof modes[number]) => {
    const client = supabase;
    if (!client || switching) return;
    if (!await confirmDialog(`${next.label}؟`, next.ask, 'نعم، غيّر')) return;
    setSwitching(next.mode); setSwitchError('');
    try {
      const { error } = await client.rpc('owner_set_app_update_mode', { p_mode: next.mode });
      if (error) setSwitchError('ما تغيّرت الطريقة. تأكد من الاتصال وجرّب مرة تانية.');
      else setAgain((n) => n + 1);
    } catch {
      setSwitchError('ما تغيّرت الطريقة. تأكد من الاتصال وجرّب مرة تانية.');
    } finally {
      setSwitching(null);
    }
  };

  useEffect(() => {
    const client = supabase;
    if (!client) return;
    let active = true;
    void (async () => {
      const { data, error } = await client.rpc('owner_app_update_stats', { p_days: days });
      if (active) setLoaded({ key, stats: error ? (isSchemaError(error) ? 'missing' : null) : data as Stats });
    })().catch(() => { if (active) setLoaded({ key, stats: null }); });
    return () => { active = false; };
  }, [key, days]);

  const wanted = query.trim();
  useEffect(() => {
    const client = supabase;
    if (!client || wanted.length < 2) return;
    let active = true;
    const timer = setTimeout(() => {
      void (async () => {
        const { data, error } = await client.rpc('owner_app_update_search', { p_query: wanted });
        if (active) setFound({ query: wanted, people: error ? null : data as Person[] });
      })().catch(() => { if (active) setFound({ query: wanted, people: null }); });
    }, 450);
    return () => { active = false; clearTimeout(timer); };
  }, [wanted, round]);

  const stats = loaded?.stats;
  // A database that does not have the feature yet: the section is simply not there.
  if (stats === 'missing') return null;

  const card = [s.card, { backgroundColor: c.surface, borderColor: c.border }];
  const line = <View style={{ height: 1, backgroundColor: c.border }} />;
  const text = (value: ReactNode, size = 14, color = c.text, bold = true) =>
    <Text style={{ color, fontSize: size, fontWeight: bold ? '800' : '500', textAlign: 'right', flexShrink: 1 }}>{value}</Text>;
  const pair = (label: string, value: string, color = c.text, id?: string) =>
    <View style={s.row} key={id ?? label}>{text(label, 14, c.text, false)}{text(value, 15, color)}</View>;
  const note = (value: string) => text(value, 12, c.muted, false);
  const bar = (part: number, whole: number) => <View style={[s.track, { backgroundColor: c.border }]}>
    <View style={{ width: `${whole ? Math.min(100, 100 * part / whole) : 0}%`, height: 8, borderRadius: 8, backgroundColor: c.primary }} />
  </View>;
  const count = (standing: Standing) => stats && stats !== null ? stats.standing[standing] ?? 0 : 0;
  const fresh = loaded?.key === key;

  const phoneCard = (phone: Phone) => {
    const tone = phone.standing === 'latest' ? c.primary : phone.standing === 'failed' ? c.danger : phone.standing === 'old' ? c.accent : c.text;
    return <View key={phone.device} style={[s.phone, { borderColor: c.border, backgroundColor: c.raised }]}>
      <View style={s.row}>{text(`${platformName(phone.platform)}${phone.model ? ` · ${phone.model}` : ''}`, 14)}{text(standingName[phone.standing], 12, tone)}</View>
      {pair('نسخة التطبيق الأساسية', phone.app_version || '—')}
      {pair('نسخة التشغيل (runtime)', phone.runtime || '—')}
      {pair('نظام الجهاز', `${platformName(phone.platform)}${phone.os ? ` ${phone.os}` : ''}`)}
      {pair('التحديث الحالي', phone.embedded ? 'النسخة الأصلية (بدون تحديث)' : shortId(phone.update_id))}
      {pair('تاريخ التحديث الحالي', when(phone.update_created_at))}
      {phone.latest_id ? pair('آخر تحديث منشور', `${shortId(phone.latest_id)} · ${when(phone.latest_created_at)}`) : null}
      {phone.pending_id ? pair('منزَّل وناطر التفعيل', `${shortId(phone.pending_id)}${phone.blocked_by ? ` · ${waitingName(phone.blocked_by.split(':')[0])}` : ''}`, c.accent) : null}
      {pair('آخر فحص ناجح', phone.last_check_at ? `${when(phone.last_check_at)} · ${ago(phone.last_check_at)}` : '—')}
      {pair('آخر تفعيل ناجح', when(phone.last_activated_at))}
      {pair('آخر اتصال', `${when(phone.last_seen_at)} · ${ago(phone.last_seen_at)}`)}
      {phone.emergency ? text('اشتغل بوضع الطوارئ: آخر تحديث ما قدر يشتغل فرجع للنسخة السليمة.', 12, c.danger, false) : null}
      {phone.last_error ? <View style={{ gap: 2 }}>
        {text(`آخر خطأ (${stageName(phone.last_error_stage ?? 'check')}) · ${when(phone.last_error_at)}${phone.failures ? ` · ${phone.failures} محاولات فاشلة ورا بعض` : ''}`, 12, c.danger)}
        <Text selectable style={{ color: c.muted, fontSize: 12, textAlign: 'left', writingDirection: 'ltr' }}>{phone.last_error}</Text>
      </View> : pair('آخر خطأ', 'لا يوجد')}
    </View>;
  };

  const settings = stats && stats !== null ? stats.settings ?? null : null;
  const got = count('latest');
  const failed = count('failed');
  const devices = stats && stats !== null ? stats.devices : 0;
  // Everything that is neither on the newest update nor failed: still on an older one, including phones on their way.
  const behind = Math.max(0, devices - got - failed);
  const onTheWay = count('pending') + count('downloading');
  const newest = stats && stats !== null ? stats.latest.reduce<string | null>((latest, release) => !latest || release.created_at > latest ? release.created_at : latest, null) : null;
  const chevron = (shown: boolean) => <SymbolView name={shown ? { ios: 'chevron.down', android: 'expand_more', web: 'expand_more' } : { ios: 'chevron.left', android: 'chevron_left', web: 'chevron_left' }} tintColor={c.muted} size={20} />;

  // The technical detail, folded: one row each, opened in place.
  const folds: [string, string, ReactNode][] = [];
  if (stats && stats !== null) {
    folds.push(['all', 'كل الأرقام', <>
      <View style={s.row}>
        <View style={s.big}>{text(stats.devices, 26)}{note('جهاز نشط')}</View>
        <View style={s.big}>{text(stats.users, 26)}{note('مستخدم نشط')}</View>
      </View>
      {line}
      {pair('على آخر تحديث', `${got}  ·  ${percent(got, stats.devices)}`, c.primary)}
      {pair('نزّلوه وناطرين التفعيل', String(count('pending')), c.accent)}
      {count('downloading') ? pair('عم ينزّلوه هلق', String(count('downloading'))) : null}
      {pair('على تحديث أقدم (مؤكَّد)', `${count('old')}  ·  ${percent(count('old'), stats.devices)}`)}
      {pair('فشل عندهم التحديث', String(failed), failed ? c.danger : c.text)}
      {count('unknown') ? pair('ما في تحديث منشور لنسختهم', String(count('unknown'))) : null}
      {line}
      {pair('ما بلّغوا بعد', stats.silent ? `${stats.silent.users} مستخدم` : 'غير معروف')}
      {stats.silent && stats.silent.users > 0 ? note(`أندرويد ${stats.silent.android} · آيفون ${stats.silent.ios}`) : null}
      {note('«ما بلّغوا»: فتحوا التطبيق بهالفترة بس تطبيقهم ما بعت حالته بعد (غالباً لسّا على نسخة قبل هالنظام). ما منحسبهم لا مع المحدَّثين ولا مع القدام.')}
      {line}
      {pair('مستخدمين كل أجهزتهم محدّثة', `${stats.users_all_latest} من ${stats.users}`)}
      {pair('مستخدمين عندهم أكتر من جهاز', String(stats.users_several_phones))}
    </>]);
    folds.push(['times', 'الأوقات ونسبة النجاح', <>
      {pair('نسبة نجاح التفعيل', percent(stats.installs.activated, stats.installs.activated + stats.installs.failed), c.primary)}
      {pair('تفعّل عند', `${stats.installs.activated} جهاز`)}
      {pair('فشل عند', `${stats.installs.failed} جهاز`, stats.installs.failed ? c.danger : c.text)}
      {line}
      {pair('متوسط الوقت من النشر للتفعيل', span(stats.publish_to_active.average_minutes))}
      {pair('الوسيط (نص الأجهزة أسرع منه)', span(stats.publish_to_active.median_minutes))}
      {pair('متوسط مدة التنزيل', stats.installs.download_seconds === null ? '—' : `${stats.installs.download_seconds} ث`)}
      {pair('متوسط الانتظار بعد التنزيل', span(stats.installs.wait_minutes))}
      {note('محسوبة من الأجهزة يلي بلّغت عن آخر تحديث فقط.')}
    </>]);
    folds.push(['spread', 'التوزيع: أندرويد وآيفون', <>
      {stats.latest.length === 0 ? note('لسّا ما وصل خبر من أي جهاز عن تحديث منشور.') : stats.latest.map((release) =>
        <View key={`${release.platform}/${release.runtime}/${release.channel}`} style={{ gap: 6 }}>
          <View style={s.row}>{text(`${platformName(release.platform)} · نسخة ${release.runtime}${release.channel && release.channel !== 'production' ? ` · ${release.channel}` : ''}`)}{text(when(release.created_at), 13, c.muted)}</View>
          {bar(release.on_latest, release.phones)}
          <View style={s.row}>{text(`${release.on_latest} من ${release.phones} جهاز`, 13, c.text, false)}{text(percent(release.on_latest, release.phones), 16, c.primary)}</View>
          {note(`رقم التحديث: ${shortId(release.update_id)}`)}
        </View>)}
      {stats.by_platform.length ? <>{line}{text('حسب نوع الجوال', 14)}
        {stats.by_platform.map((row) => pair(platformName(row.platform), `${row.latest} محدّث من ${row.phones}`, c.text, `p-${row.platform}`))}</> : null}
      {stats.by_version.length ? <>{line}{text('حسب نسخة التطبيق', 14)}
        {stats.by_version.map((row) => pair(`نسخة ${row.app_version || '—'}${row.runtime && row.runtime !== row.app_version ? ` (تشغيل ${row.runtime})` : ''}`, `${row.latest} محدّث من ${row.phones}`, c.text, `v-${row.app_version}-${row.runtime}`))}</> : null}
    </>]);
    folds.push(['fail', 'أسباب الفشل', <>
      {stats.failure_reasons.length + stats.waiting_for.length === 0 ? note('ما في فشل ولا انتظار مسجّل بهالفترة.') : null}
      {stats.failure_reasons.map((row, i) => <View key={`f${i}`} style={{ gap: 2 }}>
        <View style={s.row}>{text(`بمرحلة ال${stageName(row.stage)}`, 13)}{text(`${row.phones} جهاز`, 13, c.danger)}</View>
        <Text selectable style={{ color: c.muted, fontSize: 12, textAlign: 'left', writingDirection: 'ltr' }}>{row.reason}</Text>
      </View>)}
      {stats.failure_reasons.length && stats.waiting_for.length ? line : null}
      {stats.waiting_for.length ? text('ليش ناطرين التفعيل', 14) : null}
      {stats.waiting_for.map((row) => pair(waitingName(row.reason), `${row.phones} جهاز`, c.text, `w-${row.reason}`))}
    </>]);
  }
  folds.push(['search', 'بحث عن مستخدم', <>
    <TextInput value={query} onChangeText={(value) => { setQuery(value); setOpen(null); }} placeholder="الاسم أو رقم الموبايل أو الإيميل" placeholderTextColor={c.muted}
      accessibilityLabel="ابحث عن مستخدم" autoCorrect={false} autoCapitalize="none" returnKeyType="search" maxLength={80}
      style={[s.field, { color: c.text, borderColor: c.border, backgroundColor: c.raised }]} />
    {wanted.length < 2 ? note('اكتب حرفين أو أكتر لتشوف أجهزة المستخدم وحالة التحديث عنده.')
      : found?.query !== wanted ? <ActivityIndicator color={c.primary} />
      : found.people === null ? text('تعذّر البحث. جرّب مرة تانية.', 13, c.danger)
      : found.people.length === 0 ? note('ما في مستخدم بهالاسم أو الرقم.')
      : found.people.map((person) => {
        const best = person.phones[0];
        const shown = open === person.user_id;
        return <View key={person.user_id} style={{ gap: 8 }}>
          {line}
          <Pressable onPress={() => setOpen(shown ? null : person.user_id)} accessibilityRole="button" accessibilityState={{ expanded: shown }} style={{ gap: 3, minHeight: 44, justifyContent: 'center' }}>
            <View style={s.row}>{text(person.name || 'بدون اسم', 15)}{text(best ? standingName[best.standing] : 'ما بلّغ بعد', 12, !best ? c.muted : best.standing === 'latest' ? c.primary : best.standing === 'failed' ? c.danger : c.accent)}</View>
            <View style={s.row}>
              <Text style={{ color: c.muted, fontSize: 12, writingDirection: 'ltr' }}>{person.phone ? `+${person.phone}` : person.email ?? ''}</Text>
              {text(person.phones.length > 1 ? `${person.phones.length} أجهزة ${shown ? '▲' : '▼'}` : shown ? '▲' : '▼', 12, c.muted)}
            </View>
          </Pressable>
          {shown ? person.phones.length
            ? person.phones.map(phoneCard)
            : note(`ما في جهاز مسجَّل لهالمستخدم: تطبيقه ما بعت حالته بعد، فما منعرف إذا محدّث أو لأ. آخر تسجيل دخول: ${when(person.last_sign_in_at)}.`) : null}
        </View>;
      })}
  </>]);

  return <>
    <View style={[s.row, { backgroundColor: c.surface, padding: 4, borderRadius: 16 }]}>
      {periods.map(([value, label]) => <Pressable key={value} onPress={() => setDays(value)} accessibilityRole="button" accessibilityState={{ selected: days === value }}
        style={[s.tab, { backgroundColor: days === value ? c.primary : 'transparent' }]}>{text(label, 13, days === value ? c.surface : c.text)}</Pressable>)}
    </View>
    {stats === undefined ? <ActivityIndicator color={c.primary} /> : stats === null
      ? <View style={card}>{text('تعذّر تحميل إحصائيات التحديثات. اسحب الصفحة لتحت للمحاولة مجدداً.')}</View>
      : <View style={[card, { opacity: fresh ? 1 : 0.55 }]}>
        <View style={s.row}>{text('آخر تحديث انتشر', 14, c.muted)}{text(newest ? when(newest) : '—', 14)}</View>
        <View style={s.row}>
          <View style={s.big}>{text(got, 30)}{note('وصلهن')}</View>
          <View style={s.big}>{text(behind, 30)}{note('لسّا عالقديم')}</View>
          <View style={s.big}>{text(failed, 30, failed ? c.danger : c.text)}{note('فشل')}</View>
        </View>
        {bar(got, devices)}
        {stats.latest.length === 0
          ? note('لسّا ما وصل خبر من أي جهاز عن تحديث منشور. أول جهاز بيفحص بعد النشر بيعرّفنا عليه لحاله.')
          : note(`من ${devices} جهاز فتحوا التطبيق ${days === 1 ? 'اليوم' : days === 7 ? 'بآخر ٧ أيام' : 'بآخر ٣٠ يوم'}. الجهاز بياخد التحديث لما صاحبه يفتح التطبيق.`)}
        {onTheWay > 0 ? note(`من اللي عالقديم، ${onTheWay} بالطريق: نزّلوا التحديث أو عم ينزّلوه.`) : null}
        {stats.silent && stats.silent.users > 0 ? note(`${stats.silent.users} مستخدم ما بلّغوا بعد: فتحوا التطبيق وتطبيقهم لسّا أقدم من نظام العدّ.`) : null}
      </View>}

    {settings ? <View style={card}>
      <Pressable onPress={() => setModeOpen((shown) => !shown)} accessibilityRole="button" accessibilityState={{ expanded: modeOpen }} accessibilityLabel="طريقة التحديث" style={[s.row, { minHeight: 40 }]}>
        {text('طريقة التحديث', 14, c.muted)}
        <View style={[s.row, { gap: 4 }]}>{text(modes.find((item) => item.mode === settings.mode)?.label ?? '—', 15)}{chevron(modeOpen)}</View>
      </Pressable>
      {modeOpen ? <>
        <View style={{ gap: 8 }}>
          {modes.map((item) => {
            const on = settings.mode === item.mode;
            return <Pressable key={item.mode} disabled={on || switching !== null} onPress={() => { void choose(item); }} accessibilityRole="radio" accessibilityState={{ selected: on, disabled: on || switching !== null }} accessibilityLabel={item.label}
              style={{ minHeight: 48, borderRadius: 14, borderWidth: 1.5, borderColor: on ? c.primary : c.border, backgroundColor: on ? c.raised : 'transparent', paddingHorizontal: 14, paddingVertical: 10, gap: 2, opacity: switching !== null && !on ? 0.6 : 1 }}>
              <View style={s.row}>{text(item.label, 15, on ? c.primary : c.text)}{switching === item.mode ? <ActivityIndicator color={c.primary} /> : on ? text('شغالة هلق', 12, c.primary) : null}</View>
              {on ? note(item.about) : null}
            </Pressable>;
          })}
        </View>
        {note('التغيير بيوصل للجوالات لحالو خلال دقايق من فتح التطبيق، بدون نشر تحديث.')}
      </> : null}
      {switchError ? text(switchError, 13, c.danger, false) : null}
    </View> : null}

    <View style={[card, { gap: 0, paddingVertical: 2 }]}>
      {folds.map(([id, title, body], i) => <View key={id} style={{ borderTopWidth: i ? 1 : 0, borderTopColor: c.border }}>
        <Pressable onPress={() => setFold(fold === id ? null : id)} accessibilityRole="button" accessibilityState={{ expanded: fold === id }} accessibilityLabel={title} style={[s.row, { minHeight: 52 }]}>
          {text(title, 15)}{chevron(fold === id)}
        </Pressable>
        {fold === id ? <View style={{ gap: 10, paddingBottom: 14 }}>{body}</View> : null}
      </View>)}
    </View>
    {note('الأرقام من يلي بيبعته كل جهاز عن حاله (عند تغيّر الحالة ومرة باليوم). بتوقيت دمشق.')}
  </>;
}

const s = StyleSheet.create({
  // The page reads right to left: the first item of a line sits on the right.
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  card: { padding: 14, borderRadius: 20, borderWidth: 1, gap: 10 },
  tab: { flex: 1, borderRadius: 12, alignItems: 'center', justifyContent: 'center', minHeight: 42 },
  track: { height: 8, borderRadius: 8, overflow: 'hidden', flexDirection: 'row' },
  big: { flex: 1, alignItems: 'center', gap: 2 },
  field: { textAlign: 'right', paddingHorizontal: 12, paddingVertical: 11, borderWidth: 1, borderRadius: 12, fontSize: 15 },
  phone: { borderWidth: 1, borderRadius: 14, padding: 12, gap: 8 },
});
