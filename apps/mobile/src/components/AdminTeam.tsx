import { useEffect, useState } from 'react';
import { ActivityIndicator, Linking, ScrollView, StyleSheet, Switch, TextInput, useWindowDimensions, View } from 'react-native';
import { Modal } from '@/components/TrackedModal';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppText as Text } from '@/components/AppText';
import { confirmDialog } from '@/components/ConfirmDialog';
import { Pressable } from '@/components/PressableFeedback';
import { ADMIN_PERMISSIONS, type AdminPermission } from '@/lib/admin-access';
import { agoLabel } from '@/lib/stores';
import { supabase } from '@/lib/supabase';
import { ltrPhone, whatsappUrl } from '@/lib/support-contact';

type Palette = { text: string; muted: string; surface: string; raised: string; border: string; primary: string; background: string };
type Admin = { id: string; name: string; phone: string; email: string; available: boolean; owner: boolean; since: string; /** null on a database without the permissions feature */ permissions: AdminPermission[] | null };
type Person = { id: string; name: string; phone: string; email: string; kind: 'driver' | 'shop' | null };
type Loaded = { kind: 'ready'; admins: Admin[] } | { kind: 'missing' } | { kind: 'failed' };
type Found = { kind: 'idle' } | { kind: 'loading' } | { kind: 'failed' } | { kind: 'ready'; people: Person[]; more: boolean };
type Outcome = { kind: 'done'; admins: Admin[] } | { kind: 'refused'; reason: string } | { kind: 'lost' };

const text = (value: unknown) => typeof value === 'string' ? value.trim() : '';
const digitsOf = (phone: string) => phone.replace(/\D/g, '');
const contactLine = (phone: string, email: string) => [phone ? ltrPhone(phone) : '', email ? `\u2066${email}\u2069` : ''].filter(Boolean).join(' · ');

function readAdmins(value: unknown): Admin[] | null {
  if (!Array.isArray(value)) return null;
  return value.flatMap((entry): Admin[] => {
    if (!entry || typeof entry !== 'object') return [];
    const row = entry as Record<string, unknown>;
    if (typeof row.user_id !== 'string' || !row.user_id) return [];
    return [{ id: row.user_id, name: text(row.name) || 'بدون اسم', phone: text(row.phone), email: text(row.email), available: row.available !== false, owner: row.owner === true, since: text(row.since), permissions: Array.isArray(row.permissions) ? ADMIN_PERMISSIONS.map((entry) => entry.key).filter((key) => (row.permissions as unknown[]).includes(key)) : null }];
  });
}

function readPeople(value: unknown): Found {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { kind: 'failed' };
  const source = value as Record<string, unknown>;
  if (!Array.isArray(source.people)) return { kind: 'failed' };
  const people = source.people.flatMap((entry): Person[] => {
    if (!entry || typeof entry !== 'object') return [];
    const row = entry as Record<string, unknown>;
    if (typeof row.user_id !== 'string' || !row.user_id) return [];
    return [{ id: row.user_id, name: text(row.name) || 'بدون اسم', phone: text(row.phone), email: text(row.email), kind: row.kind === 'driver' || row.kind === 'shop' ? row.kind : null }];
  });
  return { kind: 'ready', people, more: source.more === true };
}

// Whether the signed-in admin is the app owner. Asked once per account; anything but a clear «yes» is «no».
const ownerAnswers = new Map<string, Promise<boolean>>();
function askOwner(userId: string): Promise<boolean> {
  let answer = ownerAnswers.get(userId);
  if (!answer) {
    answer = (async () => {
      if (!supabase) return false;
      try {
        const { data, error } = await supabase.rpc('is_app_owner');
        // A lost connection is asked again next time; a database without the function stays «no».
        if (error && !error.code) ownerAnswers.delete(userId);
        return !error && data === true;
      } catch { ownerAnswers.delete(userId); return false; }
    })();
    ownerAnswers.set(userId, answer);
  }
  return answer;
}
export function useAppOwner(userId: string): boolean {
  const [owner, setOwner] = useState(false);
  useEffect(() => {
    let live = true;
    void askOwner(userId).then((yes) => { if (live) setOwner(yes); });
    return () => { live = false; };
  }, [userId]);
  return owner;
}

async function loadAdmins(): Promise<Loaded> {
  if (!supabase) return { kind: 'failed' };
  try {
    const { data, error } = await supabase.rpc('owner_list_admins');
    if (error) return { kind: error.code === 'PGRST202' || error.code === '42883' ? 'missing' : 'failed' };
    const admins = readAdmins(data);
    return admins ? { kind: 'ready', admins } : { kind: 'failed' };
  } catch { return { kind: 'failed' }; }
}

async function findAccounts(query: string): Promise<Found> {
  if (!supabase) return { kind: 'failed' };
  try {
    const { data, error } = await supabase.rpc('owner_find_accounts', { p_query: query });
    return error ? { kind: 'failed' } : readPeople(data);
  } catch { return { kind: 'failed' }; }
}

type Change = { add: string } | { remove: string } | { permit: string; permission: AdminPermission; allowed: boolean } | { duty: string; available: boolean };
async function changeTeam(change: Change): Promise<Outcome> {
  if (!supabase) return { kind: 'lost' };
  try {
    const { data, error } = 'add' in change
      ? await supabase.rpc('owner_add_admin', { p_user_id: change.add })
      : 'remove' in change ? await supabase.rpc('owner_remove_admin', { p_user_id: change.remove })
        : 'duty' in change ? await supabase.rpc('owner_set_admin_duty', { p_user_id: change.duty, p_available: change.available })
        : await supabase.rpc('owner_set_admin_permission', { p_user_id: change.permit, p_permission: change.permission, p_allowed: change.allowed });
    if (error) return error.code ? { kind: 'refused', reason: error.message ?? '' } : { kind: 'lost' };
    const admins = readAdmins(data);
    return admins ? { kind: 'done', admins } : { kind: 'lost' };
  } catch { return { kind: 'lost' }; }
}

/** Takes a driver off the team (the owner only). Returns '' when done, otherwise what to tell the owner. */
export async function removeDriverFromTeam(driverId: string): Promise<string> {
  if (!supabase) return 'ما في اتصال بالسيرفر.';
  try {
    const { error } = await supabase.rpc('owner_remove_driver', { p_user_id: driverId });
    if (!error) return '';
    const reason = error.message ?? '';
    if (reason.includes('active orders')) return 'هالسائق معو طلب شغّال هلق. حوّل الطلب لسائق تاني أو كمّلو أول، وبعدها شيلو.';
    if (reason.includes('Driver not found')) return 'هالحساب ما عاد سائق. حدّث الصفحة.';
    if (reason.includes('Owner access required')) return 'بس صاحب التطبيق بيقدر يشيل سائق.';
    return error.code ? 'ما قدرنا نشيل السائق، وما تغيّر شي. جرّب مرة ثانية.' : 'ما وصلنا جواب من السيرفر. حدّث الصفحة وشوف إذا تغيّر شي قبل ما تعيد.';
  } catch { return 'ما وصلنا جواب من السيرفر. حدّث الصفحة وشوف إذا تغيّر شي قبل ما تعيد.'; }
}

function refusalText(reason: string): string {
  if (reason.includes('already an admin')) return 'هالحساب أدمن من قبل.';
  if (reason.includes('is a driver')) return 'هالحساب سائق. شيلو من السائقين أول، وبعدها ضيفو أدمن.';
  if (reason.includes('is a shop owner')) return 'هالحساب صاحب محل. فك ربطو من المحل أول، وبعدها ضيفو أدمن.';
  if (reason.includes('Account not found')) return 'هالحساب ما عاد موجود. ابحث مرة ثانية.';
  if (reason.includes('Owner cannot be removed')) return 'حساب صاحب التطبيق ما بينشال.';
  if (reason.includes('Admin not found')) return 'هالحساب ما عاد أدمن. حدّث الصفحة.';
  if (reason.includes('Owner access required')) return 'هالصفحة لصاحب التطبيق بس. ما تغيّر شي.';
  if (reason.includes('owner_set_admin_duty')) return 'تغيير حالة الأدمن لسا مو مفعّل بالقاعدة. ما تغيّر شي.';
  if (reason.includes('Owner has every permission')) return 'صاحب التطبيق عندو كل الصلاحيات.';
  return 'ما قدرنا نحفظ التغيير، وما تغيّر شي. جرّب مرة ثانية.';
}

/**
 * The owner's «الأدمنية» page: who is an admin and whether each is available for work, adding an admin from
 * the existing accounts, and a bottom sheet per admin with the contact details and «شيل من الإدارة».
 */
export function AdminTeamPage({ palette: c, light, onSearchFocus, onSearchBlur }: { palette: Palette; light: boolean; /** the search field got the keyboard: the page leaves room for the results under it */ onSearchFocus?: () => void; onSearchBlur?: () => void }) {
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [round, setRound] = useState(0);
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<Found>({ kind: 'idle' });
  const [busy, setBusy] = useState('');
  const [note, setNote] = useState<{ good: boolean; text: string } | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [sheetNote, setSheetNote] = useState<{ good: boolean; text: string } | null>(null);
  const [dutyNote, setDutyNote] = useState<{ good: boolean; text: string } | null>(null);
  useEffect(() => {
    let live = true;
    void loadAdmins().then((next) => { if (live) setLoaded((before) => next.kind === 'ready' || before?.kind !== 'ready' ? next : before); });
    return () => { live = false; };
  }, [round]);
  const term = query.trim();
  const searching = term.length >= 2;
  useEffect(() => {
    if (!searching) return;
    let live = true;
    const timer = setTimeout(() => { void findAccounts(term).then((next) => { if (live) setFound(next); }); }, 350);
    return () => { live = false; clearTimeout(timer); };
  }, [searching, term, round]);

  const stop = light ? { bg: '#FBE5E3', fg: '#B3261E' } : { bg: '#40201E', fg: '#FF8A80' };
  const good = light ? { bg: '#E4F3D2', fg: '#2F5A12' } : { bg: '#2A4420', fg: '#B7FF30' };
  const off = light ? { bg: '#FBEFD9', fg: '#A86400' } : { bg: '#3D2F14', fg: '#FFB44A' };

  if (!loaded) return <View style={styles.center}><ActivityIndicator color={c.primary} /></View>;
  if (loaded.kind !== 'ready') {
    return (
      <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]}>
        <Text style={[styles.title, { color: c.text }]}>{loaded.kind === 'missing' ? 'الميزة لسا مو مفعّلة' : 'ما قدرنا نفتح الصفحة'}</Text>
        <Text style={[styles.hint, { color: c.muted }]}>{loaded.kind === 'missing' ? 'لازم ينطبّق ملف قاعدة البيانات تبع إدارة الأدمنية أول، وبعدها بتشتغل من هون.' : 'تأكد من الاتصال وجرّب مرة ثانية.'}</Text>
        <Pressable accessibilityRole="button" onPress={() => { setLoaded(null); setRound((n) => n + 1); }} style={[styles.outline, { borderColor: c.border }]}><Text style={[styles.outlineText, { color: c.text }]}>جرّب مرة ثانية</Text></Pressable>
      </View>
    );
  }

  const locked = busy !== '';
  const type = (value: string) => { setQuery(value.slice(0, 80)); setFound(value.trim().length >= 2 ? { kind: 'loading' } : { kind: 'idle' }); setNote(null); };
  const apply = async (key: string, change: Change, doneText: string) => {
    setBusy(key); setNote(null);
    const outcome = await changeTeam(change);
    setBusy('');
    if (outcome.kind === 'done') {
      setLoaded({ kind: 'ready', admins: outcome.admins });
      // A permission is switched inside the open sheet: it stays open, and says so there.
      if ('permit' in change) { setSheetNote({ good: true, text: doneText }); return; }
      if ('duty' in change) { setDutyNote({ good: true, text: doneText }); return; }
      setOpenId(null);
      if ('add' in change) { setQuery(''); setFound({ kind: 'idle' }); } else setRound((n) => n + 1);
      setNote({ good: true, text: doneText });
      return;
    }
    const problem = outcome.kind === 'refused' ? refusalText(outcome.reason) : 'ما وصلنا جواب من السيرفر. حدّث الصفحة وشوف إذا تغيّر شي قبل ما تعيد.';
    if ('permit' in change) { setSheetNote({ good: false, text: problem }); if (outcome.kind === 'lost') setRound((n) => n + 1); return; }
    if ('duty' in change) { setDutyNote({ good: false, text: problem }); if (outcome.kind === 'lost') setRound((n) => n + 1); return; }
    setNote({ good: false, text: problem });
    setOpenId(null);
    if (outcome.kind === 'lost') setRound((n) => n + 1);
  };
  const add = async (person: Person) => {
    const contact = contactLine(person.phone, person.email);
    if (!(await confirmDialog(`تضيف ${person.name} أدمن؟`, `رح يفتح عندو تطبيق الإدارة كامل: بيشوف الطلبات وبيسعّرها وبيدير السائقين والمحلات${contact ? ` (${contact})` : ''}. بتقدر تشيلو من هون أي وقت.`, 'إي، ضيفو أدمن', { danger: true }))) return;
    await apply(`a-${person.id}`, { add: person.id }, `صار ${person.name} أدمن. لازم يسكّر التطبيق ويفتحو ليطلعلو تطبيق الإدارة.`);
  };
  const remove = async (admin: Admin) => {
    if (!(await confirmDialog(`تشيل ${admin.name} من الإدارة؟`, 'رح يرجع حساب زبون عادي، وما عاد يشوف طلبات الإدارة ولا يوصلو إشعاراتها. بتقدر ترجعو أدمن بعدين.', 'إي، شيلو', { danger: true }))) return;
    await apply(`r-${admin.id}`, { remove: admin.id }, `انشال ${admin.name} من الإدارة وصار زبون عادي.`);
  };
  const permit = async (admin: Admin, entry: (typeof ADMIN_PERMISSIONS)[number], allowed: boolean) => {
    setSheetNote(null);
    const agreed = allowed
      ? await confirmDialog(`تعطي ${admin.name} صلاحية «${entry.title}»؟`, `${entry.hint}. بتقدر تسحبها من هون أي وقت.`, 'إي، عطيه الصلاحية', { danger: true })
      : await confirmDialog(`تسحب صلاحية «${entry.title}» من ${admin.name}؟`, 'ما عاد يقدر يعمل هالشغلة. بتقدر ترجّعها بعدين.', 'إي، اسحبها', { danger: true });
    if (!agreed) return;
    await apply(`p-${admin.id}-${entry.key}`, { permit: admin.id, permission: entry.key, allowed }, allowed ? `صار عند ${admin.name} صلاحية «${entry.title}».` : `انسحبت صلاحية «${entry.title}» من ${admin.name}.`);
  };
  const setDuty = async (admin: Admin, available: boolean) => {
    setDutyNote(null);
    const agreed = available
      ? await confirmDialog(`ترجّع ${admin.name} متاح للشغل؟`, 'رح ترجع توصلو إشعارات الطلبات والرنين.', 'إي، خلّيه متاح')
      : await confirmDialog(`تخلّي ${admin.name} مو متاح للشغل؟`, 'ما رح توصلو إشعارات الطلبات ولا الرنين لحتى يرجع متاح. هو بيقدر يرجّع حالو متاح من صفحة حسابو.', 'إي، خلّيه مو متاح', { danger: true });
    if (!agreed) return;
    await apply(`d-${admin.id}`, { duty: admin.id, available }, available ? `${admin.name} صار متاح للشغل.` : `${admin.name} صار مو متاح للشغل.`);
  };
  const openAdmin = (id: string) => { setSheetNote(null); setDutyNote(null); setOpenId(id); };
  const field = { backgroundColor: c.background, borderColor: c.border, color: c.text };
  const open = loaded.admins.find((admin) => admin.id === openId) ?? null;
  const openDigits = open ? digitsOf(open.phone) : '';
  // The name is never cut: a long one wraps onto a second line.
  const infoRow = (label: string, value: string, ltr = false, last = false) => (
    <View style={[styles.infoRow, { borderBottomColor: c.border, borderBottomWidth: last ? 0 : 1 }]}>
      <Text style={{ color: c.muted, fontSize: 13, fontWeight: '700' }}>{label}</Text>
      <Text selectable numberOfLines={ltr ? 1 : undefined} style={{ flexShrink: 1, color: c.text, fontSize: 15, fontWeight: '800', textAlign: 'left', writingDirection: ltr ? 'ltr' : 'rtl' }}>{value}</Text>
    </View>
  );

  return (
    <View style={styles.page}>
      <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]}>
        <Text style={[styles.title, { color: c.text }]}>الأدمنية ({loaded.admins.length})</Text>
        <Text style={[styles.hint, { color: c.muted }]}>اكبس عأي واحد لتشوف معلوماتو وتتصل فيه. هالصفحة بتطلع عندك إنت بس.</Text>
        {loaded.admins.map((admin) => (
          <Pressable key={admin.id} accessibilityRole="button" accessibilityLabel={`${admin.name}. شوف المعلومات`} onPress={() => openAdmin(admin.id)} style={[styles.person, { borderColor: c.border, backgroundColor: c.background }]}>
            <View style={styles.personText}>
              <Text style={[styles.name, { color: c.text }]}>{admin.name}{admin.owner ? ' · صاحب التطبيق' : ''}</Text>
              {contactLine(admin.phone, admin.email) ? <Text numberOfLines={1} style={[styles.detail, { color: c.muted }]}>{contactLine(admin.phone, admin.email)}</Text> : null}
            </View>
            <View style={[styles.chip, { backgroundColor: admin.available ? good.bg : off.bg }]}><Text style={[styles.chipText, { color: admin.available ? good.fg : off.fg }]}>{admin.available ? 'متاح' : 'مو متاح'}</Text></View>
          </Pressable>
        ))}
      </View>

      {note ? <Text accessibilityRole="alert" style={[styles.note, { backgroundColor: note.good ? good.bg : stop.bg, color: note.good ? good.fg : stop.fg }]}>{note.text}</Text> : null}

      <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]}>
        <Text style={[styles.title, { color: c.text }]}>إضافة أدمن</Text>
        <Text style={[styles.hint, { color: c.muted }]}>لازم يكون عندو حساب بالتطبيق أول. ابحث عنو واكبس «ضيفو».</Text>
        <TextInput value={query} onChangeText={type} editable={!locked} maxLength={80} autoCorrect={false} autoCapitalize="none" placeholder="ابحث بالاسم أو الرقم أو الإيميل" placeholderTextColor={c.muted} accessibilityLabel="ابحث عن حساب لتضيفو أدمن" returnKeyType="search" onFocus={onSearchFocus} onBlur={onSearchBlur} style={[styles.input, field]} />
        {found.kind === 'loading' ? <View style={styles.wait}><ActivityIndicator color={c.primary} /></View> : null}
        {found.kind === 'failed' ? <Text accessibilityRole="alert" style={[styles.hint, { color: stop.fg }]}>ما قدرنا نبحث. تأكد من الاتصال واكتب مرة ثانية.</Text> : null}
        {found.kind === 'ready' && !found.people.length ? <Text style={[styles.hint, { color: c.muted }]}>ما في حساب بهالاسم أو الرقم أو الإيميل.</Text> : null}
        {found.kind === 'ready' ? found.people.map((person) => (
          <View key={person.id} style={[styles.person, { borderColor: c.border, backgroundColor: c.background }]}>
            <View style={styles.personText}>
              <Text style={[styles.name, { color: c.text }]}>{person.name}</Text>
              {contactLine(person.phone, person.email) ? <Text numberOfLines={1} style={[styles.detail, { color: c.muted }]}>{contactLine(person.phone, person.email)}</Text> : null}
            </View>
            {person.kind
              ? <View style={[styles.chip, { backgroundColor: c.raised }]}><Text style={[styles.chipText, { color: c.muted }]}>{person.kind === 'driver' ? 'سائق' : 'صاحب محل'}</Text></View>
              : <Pressable accessibilityRole="button" accessibilityLabel={`ضيف ${person.name} أدمن`} disabled={locked} onPress={() => void add(person)} style={[styles.action, { borderColor: c.primary, opacity: locked ? 0.55 : 1 }]}>{busy === `a-${person.id}` ? <ActivityIndicator size="small" color={c.text} /> : <Text style={[styles.actionText, { color: c.text }]}>ضيفو</Text>}</Pressable>}
          </View>
        )) : null}
        {found.kind === 'ready' && found.more ? <Text style={[styles.hint, { color: c.muted }]}>في نتائج أكتر. اكتب أكتر من الاسم أو الرقم لتلاقيه.</Text> : null}
        {found.kind === 'ready' && found.people.some((person) => person.kind) ? <Text style={[styles.hint, { color: c.muted }]}>السائق وصاحب المحل ما بينضافوا أدمن وهني هيك: شيل السائق من السائقين أو فك ربط صاحب المحل أول.</Text> : null}
      </View>

      {open ? (
        <Modal visible transparent statusBarTranslucent navigationBarTranslucent animationType="slide" onRequestClose={() => { if (!locked) setOpenId(null); }}>
          <View style={{ flex: 1, justifyContent: 'flex-end' }}>
            <Pressable style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.55)' }} onPress={() => { if (!locked) setOpenId(null); }} accessibilityRole="button" accessibilityLabel="إغلاق" />
            <View style={{ direction: 'rtl', width: '100%', maxWidth: 560, maxHeight: Math.round(windowHeight * 0.88), alignSelf: 'center', backgroundColor: c.surface, borderTopLeftRadius: 26, borderTopRightRadius: 26, borderTopWidth: 1, borderColor: c.border, paddingTop: 16 }}>
              <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 24 + insets.bottom, gap: 12 }}>
              <View style={{ alignSelf: 'center', width: 42, height: 4, borderRadius: 2, backgroundColor: c.border }} />
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={{ color: c.text, fontSize: 19, fontWeight: '900', textAlign: 'right', writingDirection: 'rtl' }}>{open.name}</Text>
                  <Text style={{ color: c.muted, fontSize: 12.5, textAlign: 'right', writingDirection: 'rtl', marginTop: 2 }}>{open.owner ? 'صاحب التطبيق' : 'أدمن'}{open.since ? ` · ${agoLabel(open.since)}` : ''}</Text>
                </View>
                <Pressable onPress={() => setOpenId(null)} disabled={locked} hitSlop={8} accessibilityRole="button" accessibilityLabel="إغلاق" style={{ width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: c.raised }}><Text style={{ color: c.muted, fontSize: 16, fontWeight: '900' }}>✕</Text></Pressable>
              </View>
              <View style={{ borderRadius: 16, borderWidth: 1, borderColor: c.border, backgroundColor: c.raised, paddingHorizontal: 14 }}>
                {infoRow('الاسم', open.name)}
                {infoRow('رقم الموبايل', open.phone ? ltrPhone(open.phone) : 'ما في رقم (دخل بالإيميل)', !!open.phone)}
                {infoRow('الإيميل', open.email || 'ما في إيميل (دخل بالرقم)', !!open.email)}
                {open.owner ? infoRow('الحالة', open.available ? 'متاح للشغل' : 'مو متاح للشغل', false, true) : (
                  <View style={[styles.infoRow, { borderBottomWidth: 0 }]}>
                    <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                      <Text style={{ color: c.muted, fontSize: 13, fontWeight: '700', textAlign: 'right', writingDirection: 'rtl' }}>الحالة</Text>
                      <Text style={{ color: open.available ? good.fg : c.text, fontSize: 15, fontWeight: '800', textAlign: 'right', writingDirection: 'rtl' }}>{open.available ? 'متاح للشغل' : 'مو متاح للشغل'}</Text>
                    </View>
                    {busy === `d-${open.id}` ? <ActivityIndicator size="small" color={c.primary} /> : <View style={{ direction: 'ltr' }}><Switch value={open.available} disabled={locked} onValueChange={(next) => void setDuty(open, next)} trackColor={{ false: c.border, true: good.fg }} thumbColor="#FFFFFF" accessibilityLabel={`حالة ${open.name}: ${open.available ? 'متاح للشغل' : 'مو متاح للشغل'}`} /></View>}
                  </View>
                )}
              </View>
              {dutyNote ? <Text accessibilityRole="alert" style={[styles.note, { backgroundColor: dutyNote.good ? good.bg : stop.bg, color: dutyNote.good ? good.fg : stop.fg }]}>{dutyNote.text}</Text> : null}
              {openDigits ? (
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <Pressable onPress={() => void Linking.openURL(`tel:+${openDigits}`).catch(() => undefined)} accessibilityRole="link" style={{ flex: 1, minHeight: 44, borderRadius: 13, borderWidth: 1, borderColor: c.border, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: c.text, fontSize: 13.5, fontWeight: '800' }}>اتصال</Text></Pressable>
                  <Pressable onPress={() => void Linking.openURL(whatsappUrl(openDigits)).catch(() => undefined)} accessibilityRole="link" style={{ flex: 1, minHeight: 44, borderRadius: 13, backgroundColor: '#25D366', alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: '#06210F', fontSize: 13.5, fontWeight: '900' }}>واتساب</Text></Pressable>
                </View>
              ) : null}
              {!open.owner && open.permissions ? (
                <View style={{ gap: 8 }}>
                  <Text style={[styles.title, { color: c.text }]}>الصلاحيات</Text>
                  <Text style={[styles.hint, { color: c.muted }]}>الطلبات والتسعير والملاحظات والبلاغات وحظر زبون عندو دايماً. الباقي بتفعّلو إنت من هون.</Text>
                  <View style={{ borderRadius: 16, borderWidth: 1, borderColor: c.border, backgroundColor: c.raised, paddingHorizontal: 14 }}>
                    {ADMIN_PERMISSIONS.map((entry, index) => {
                      const on = open.permissions?.includes(entry.key) ?? false;
                      const saving = busy === `p-${open.id}-${entry.key}`;
                      return (
                        <View key={entry.key} style={[styles.permission, { borderBottomColor: c.border, borderBottomWidth: index === ADMIN_PERMISSIONS.length - 1 ? 0 : 1 }]}>
                          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                            <Text style={{ color: c.text, fontSize: 14.5, fontWeight: '900', textAlign: 'right', writingDirection: 'rtl' }}>{entry.title}</Text>
                            <Text style={{ color: c.muted, fontSize: 12.5, fontWeight: '700', lineHeight: 19, textAlign: 'right', writingDirection: 'rtl' }}>{entry.hint}</Text>
                          </View>
                          {saving ? <ActivityIndicator size="small" color={c.primary} /> : <View style={{ direction: 'ltr' }}><Switch value={on} disabled={locked} onValueChange={(next) => void permit(open, entry, next)} trackColor={{ false: c.border, true: good.fg }} thumbColor="#FFFFFF" accessibilityLabel={`صلاحية ${entry.title}: ${on ? 'مفعّلة' : 'مو مفعّلة'}`} /></View>}
                        </View>
                      );
                    })}
                  </View>
                  {sheetNote ? <Text accessibilityRole="alert" style={[styles.note, { backgroundColor: sheetNote.good ? good.bg : stop.bg, color: sheetNote.good ? good.fg : stop.fg }]}>{sheetNote.text}</Text> : null}
                </View>
              ) : null}
              {open.owner ? <Text style={[styles.hint, { color: c.muted }]}>هاد حسابك. حساب صاحب التطبيق ما بينشال من الإدارة، وعندو كل الصلاحيات.</Text> : (
                <Pressable disabled={locked} onPress={() => void remove(open)} accessibilityRole="button" accessibilityState={{ busy: busy === `r-${open.id}` }} style={{ minHeight: 50, borderRadius: 15, borderWidth: 1.5, borderColor: stop.fg, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8, opacity: locked ? 0.55 : 1 }}>
                  {busy === `r-${open.id}` ? <ActivityIndicator size="small" color={stop.fg} /> : null}
                  <Text style={{ color: stop.fg, fontSize: 15, fontWeight: '900' }}>شيل من الإدارة</Text>
                </Pressable>
              )}
              </ScrollView>
            </View>
          </View>
        </Modal>
      ) : null}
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
  input: { borderWidth: 1, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12, minHeight: 52, fontSize: 15.5, fontWeight: '700', ...rtl },
  wait: { minHeight: 52, alignItems: 'center', justifyContent: 'center' },
  person: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 10, minHeight: 56 },
  personText: { flex: 1, minWidth: 0, gap: 2 },
  name: { fontSize: 15, fontWeight: '900', ...rtl },
  detail: { fontSize: 12.5, fontWeight: '700', ...rtl },
  chip: { minHeight: 28, borderRadius: 10, paddingHorizontal: 10, alignItems: 'center', justifyContent: 'center' },
  chipText: { fontSize: 12.5, fontWeight: '900' },
  action: { minHeight: 40, minWidth: 72, paddingHorizontal: 14, borderRadius: 12, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  actionText: { fontSize: 14, fontWeight: '900' },
  note: { borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12, fontSize: 14, fontWeight: '800', lineHeight: 22, overflow: 'hidden', ...rtl },
  outline: { minHeight: 46, borderRadius: 14, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  outlineText: { fontSize: 15, fontWeight: '900' },
  infoRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingVertical: 12 },
  permission: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 11, minHeight: 58 },
});
