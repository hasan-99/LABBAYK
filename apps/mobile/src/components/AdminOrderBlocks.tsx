import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, TextInput, View } from 'react-native';
import { AppText as Text } from '@/components/AppText';
import { confirmDialog } from '@/components/ConfirmDialog';
import { Pressable } from '@/components/PressableFeedback';
import { agoLabel } from '@/lib/stores';
import { supabase } from '@/lib/supabase';

type Palette = { text: string; muted: string; surface: string; raised: string; border: string; primary: string; background: string; accent: string };
type Blocked = { id: number; name: string; contact: string; blockedAt: string; accountDeleted: boolean };
type Person = { id: string; name: string; contact: string; blocked: boolean };
type Loaded = { kind: 'ready'; blocked: Blocked[] } | { kind: 'missing' } | { kind: 'failed' };
type Found = { kind: 'idle' } | { kind: 'loading' } | { kind: 'failed' } | { kind: 'ready'; people: Person[]; more: boolean };
type Outcome = { kind: 'done'; blocked: Blocked[] } | { kind: 'refused'; reason: string } | { kind: 'lost' };

// A Syrian number is shown the way people dial it (09…), kept left-to-right inside Arabic text.
function contactLabel(phone: unknown, email: unknown): string {
  const digits = typeof phone === 'string' ? phone.replace(/\D/g, '') : '';
  const number = !digits ? '' : digits.length === 12 && digits.startsWith('963') ? `0${digits.slice(3)}` : digits.length === 9 && digits.startsWith('9') ? `0${digits}` : `+${digits}`;
  const mail = typeof email === 'string' ? email.trim() : '';
  return [number, mail].filter(Boolean).map((part) => `\u2066${part}\u2069`).join(' · ');
}

function readBlocked(value: unknown): Blocked[] | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const list = (value as Record<string, unknown>).blocked;
  if (!Array.isArray(list)) return null;
  return list.flatMap((entry): Blocked[] => {
    if (!entry || typeof entry !== 'object') return [];
    const row = entry as Record<string, unknown>;
    const id = Number(row.id);
    if (!Number.isSafeInteger(id)) return [];
    return [{ id, name: typeof row.name === 'string' && row.name.trim() ? row.name.trim() : 'بدون اسم', contact: contactLabel(row.phone, row.email), blockedAt: typeof row.blocked_at === 'string' ? row.blocked_at : '', accountDeleted: row.account_deleted === true }];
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
    return [{ id: row.user_id, name: typeof row.name === 'string' && row.name.trim() ? row.name.trim() : 'بدون اسم', contact: contactLabel(row.phone, row.email), blocked: row.blocked === true }];
  });
  return { kind: 'ready', people, more: source.more === true };
}

// The try/catch blocks live out here so the component itself stays simple.
export async function loadOrderBlocks(): Promise<Loaded> {
  if (!supabase) return { kind: 'failed' };
  try {
    const { data, error } = await supabase.rpc('admin_order_blocks_overview');
    if (error) return { kind: error.code === 'PGRST202' || error.code === '42883' ? 'missing' : 'failed' };
    const blocked = readBlocked(data);
    return blocked ? { kind: 'ready', blocked } : { kind: 'failed' };
  } catch { return { kind: 'failed' }; }
}

export async function findAccountsToBlock(query: string): Promise<Found> {
  if (!supabase) return { kind: 'failed' };
  try {
    const { data, error } = await supabase.rpc('admin_find_accounts_to_block', { p_query: query });
    return error ? { kind: 'failed' } : readPeople(data);
  } catch { return { kind: 'failed' }; }
}

export async function setOrderBlock(change: { block: string } | { unblock: number }): Promise<Outcome> {
  if (!supabase) return { kind: 'lost' };
  try {
    const { data, error } = 'block' in change
      ? await supabase.rpc('admin_block_customer_orders', { p_user_id: change.block })
      : await supabase.rpc('admin_unblock_customer_orders', { p_block_id: change.unblock });
    if (error) return error.code ? { kind: 'refused', reason: error.message ?? '' } : { kind: 'lost' };
    const blocked = readBlocked(data);
    return blocked ? { kind: 'done', blocked } : { kind: 'lost' };
  } catch { return { kind: 'lost' }; }
}

function refusalText(reason: string): string {
  if (reason.includes('not a customer account')) return 'هالحساب مو حساب زبون (سائق أو إدارة أو صاحب محل)، وما انحظر.';
  if (reason.includes('Account not found')) return 'هالحساب ما عاد موجود. ابحث مرة ثانية.';
  if (reason.includes('Administrator access required')) return 'هالحساب مو حساب إدارة. ما تغيّر شي.';
  return 'ما قدرنا نحفظ التغيير، وما تغيّر شي. جرّب مرة ثانية.';
}

/**
 * Administrator's «حظر زبون من الطلب»: find a customer by name, mobile number or e-mail and stop the
 * account from sending new orders, and the list of blocked customers with «فك الحظر».
 */
export function AdminOrderBlocks({ palette: c, light, onSearchFocus, onSearchBlur }: { palette: Palette; light: boolean; /** the search field got the keyboard: the page leaves room for the results under it */ onSearchFocus?: () => void; onSearchBlur?: () => void }) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [round, setRound] = useState(0);
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<Found>({ kind: 'idle' });
  const [busy, setBusy] = useState('');
  const [note, setNote] = useState<{ good: boolean; text: string } | null>(null);
  useEffect(() => {
    let live = true;
    void loadOrderBlocks().then((next) => { if (live) setLoaded((before) => next.kind === 'ready' || before?.kind !== 'ready' ? next : before); });
    return () => { live = false; };
  }, [round]);
  // The search waits a moment after the last letter, and an older answer never replaces a newer one.
  const term = query.trim();
  const searching = term.length >= 2;
  useEffect(() => {
    if (!searching) return;
    let live = true;
    const timer = setTimeout(() => { void findAccountsToBlock(term).then((next) => { if (live) setFound(next); }); }, 350);
    return () => { live = false; clearTimeout(timer); };
  }, [searching, term, round]);

  const stop = light ? { bg: '#FBE5E3', fg: '#B3261E' } : { bg: '#40201E', fg: '#FF8A80' };
  const good = light ? { bg: '#E4F3D2', fg: '#2F5A12' } : { bg: '#2A4420', fg: '#B7FF30' };

  if (!loaded) return <View style={styles.center}><ActivityIndicator color={c.primary} /></View>;
  if (loaded.kind !== 'ready') {
    return (
      <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]}>
        <Text style={[styles.title, { color: c.text }]}>{loaded.kind === 'missing' ? 'الميزة لسا مو مفعّلة' : 'ما قدرنا نفتح الصفحة'}</Text>
        <Text style={[styles.hint, { color: c.muted }]}>{loaded.kind === 'missing' ? 'لازم ينطبّق ملف قاعدة البيانات تبع حظر الزباين أول، وبعدها بتشتغل من هون.' : 'تأكد من الاتصال وجرّب مرة ثانية.'}</Text>
        <Pressable accessibilityRole="button" onPress={() => { setLoaded(null); setRound((n) => n + 1); }} style={[styles.outline, { borderColor: c.border }]}><Text style={[styles.outlineText, { color: c.text }]}>جرّب مرة ثانية</Text></Pressable>
      </View>
    );
  }

  const locked = busy !== '';
  const type = (text: string) => { setQuery(text.slice(0, 80)); setFound(text.trim().length >= 2 ? { kind: 'loading' } : { kind: 'idle' }); setNote(null); };
  const apply = async (key: string, change: { block: string } | { unblock: number }, doneText: string) => {
    setBusy(key); setNote(null);
    const outcome = await setOrderBlock(change);
    setBusy('');
    if (outcome.kind === 'done') {
      setLoaded({ kind: 'ready', blocked: outcome.blocked });
      setFound((before) => before.kind === 'ready' ? { ...before, people: before.people.map((person) => 'block' in change && person.id === change.block ? { ...person, blocked: true } : person) } : before);
      // Unblocking changes which of the search results are blocked: ask again.
      if ('unblock' in change) setRound((n) => n + 1);
      setNote({ good: true, text: doneText });
      return;
    }
    setNote({ good: false, text: outcome.kind === 'refused' ? refusalText(outcome.reason) : 'ما وصلنا جواب من السيرفر. حدّث الصفحة وشوف إذا تغيّر شي قبل ما تعيد.' });
    if (outcome.kind === 'lost') setRound((n) => n + 1);
  };
  const block = async (person: Person) => {
    if (!(await confirmDialog(`حظر ${person.name} من الطلب؟`, `ما رح يقدر يبعت طلبات جديدة لحتى تفك الحظر${person.contact ? ` (${person.contact})` : ''}. بيضل يفتح التطبيق ويشوف طلباتو، وطلباتو المفتوحة هلق بتكمّل عادي.`, 'إي، احظرو', { danger: true }))) return;
    await apply(`b-${person.id}`, { block: person.id }, `انحظر ${person.name} من الطلب. بتلاقيه بقائمة المحظورين تحت.`);
  };
  const unblock = async (row: Blocked) => {
    if (!(await confirmDialog(`فك الحظر عن ${row.name}؟`, 'رح يرجع يقدر يبعت طلبات متل قبل.', 'إي، فك الحظر'))) return;
    await apply(`u-${row.id}`, { unblock: row.id }, `انفك الحظر عن ${row.name}، وصار يقدر يطلب.`);
  };
  const field = { backgroundColor: c.background, borderColor: c.border, color: c.text };

  return (
    <View style={styles.page}>
      <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]}>
        <Text style={[styles.title, { color: c.text }]}>حظر زبون من الطلب</Text>
        <Text style={[styles.hint, { color: c.muted }]}>الزبون المحظور بيضل يفتح التطبيق ويشوف طلباتو، بس ما بيقدر يبعت طلب جديد. الحظر بيمسك رقمو وإيميلو، فلو عمل حساب جديد بنفس الرقم أو الإيميل بيضل محظور.</Text>
        <TextInput value={query} onChangeText={type} editable={!locked} maxLength={80} autoCorrect={false} autoCapitalize="none" placeholder="ابحث بالاسم أو الرقم أو الإيميل" placeholderTextColor={c.muted} accessibilityLabel="ابحث عن زبون لتحظرو" returnKeyType="search" onFocus={onSearchFocus} onBlur={onSearchBlur} style={[styles.input, field]} />
        {found.kind === 'idle' ? <Text style={[styles.hint, { color: c.muted }]}>اكتب حرفين أو أكتر من اسم الزبون أو رقمو أو إيميلو.</Text> : null}
        {found.kind === 'loading' ? <View style={styles.wait}><ActivityIndicator color={c.primary} /></View> : null}
        {found.kind === 'failed' ? <Text accessibilityRole="alert" style={[styles.hint, { color: stop.fg }]}>ما قدرنا نبحث. تأكد من الاتصال واكتب مرة ثانية.</Text> : null}
        {found.kind === 'ready' && !found.people.length ? <Text style={[styles.hint, { color: c.muted }]}>ما في زبون بهالاسم أو الرقم أو الإيميل.</Text> : null}
        {found.kind === 'ready' ? found.people.map((person) => (
          <View key={person.id} style={[styles.person, { borderColor: c.border, backgroundColor: c.background }]}>
            <View style={styles.personText}>
              <Text numberOfLines={1} style={[styles.name, { color: c.text }]}>{person.name}</Text>
              {person.contact ? <Text numberOfLines={1} style={[styles.detail, { color: c.muted }]}>{person.contact}</Text> : null}
            </View>
            {person.blocked
              ? <View style={[styles.chip, { backgroundColor: stop.bg }]}><Text style={[styles.chipText, { color: stop.fg }]}>محظور</Text></View>
              : <Pressable accessibilityRole="button" accessibilityLabel={`حظر ${person.name}`} disabled={locked} onPress={() => void block(person)} style={[styles.action, { borderColor: stop.fg, opacity: locked ? 0.55 : 1 }]}>{busy === `b-${person.id}` ? <ActivityIndicator size="small" color={stop.fg} /> : <Text style={[styles.actionText, { color: stop.fg }]}>حظر</Text>}</Pressable>}
          </View>
        )) : null}
        {found.kind === 'ready' && found.more ? <Text style={[styles.hint, { color: c.muted }]}>في نتائج أكتر. اكتب أكتر من الاسم أو الرقم لتلاقيه.</Text> : null}
      </View>

      {note ? <Text accessibilityRole="alert" style={[styles.note, { backgroundColor: note.good ? good.bg : stop.bg, color: note.good ? good.fg : stop.fg }]}>{note.text}</Text> : null}

      <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]}>
        <Text style={[styles.title, { color: c.text }]}>المحظورين{loaded.blocked.length ? ` (${loaded.blocked.length})` : ''}</Text>
        {!loaded.blocked.length ? <Text style={[styles.hint, { color: c.muted }]}>ما في حدا محظور هلق.</Text> : null}
        {loaded.blocked.map((row) => (
          <View key={row.id} style={[styles.person, { borderColor: c.border, backgroundColor: c.background }]}>
            <View style={styles.personText}>
              <Text numberOfLines={1} style={[styles.name, { color: c.text }]}>{row.name}</Text>
              {row.contact ? <Text numberOfLines={1} style={[styles.detail, { color: c.muted }]}>{row.contact}</Text> : null}
              <Text numberOfLines={1} style={[styles.detail, { color: c.muted }]}>{row.accountDeleted ? 'الحساب انحذف، والحظر باقي عالرقم والإيميل' : 'محظور'}{row.blockedAt ? ` · ${agoLabel(row.blockedAt)}` : ''}</Text>
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel={`فك الحظر عن ${row.name}`} disabled={locked} onPress={() => void unblock(row)} style={[styles.action, { borderColor: c.border, opacity: locked ? 0.55 : 1 }]}>{busy === `u-${row.id}` ? <ActivityIndicator size="small" color={c.text} /> : <Text style={[styles.actionText, { color: c.text }]}>فك الحظر</Text>}</Pressable>
          </View>
        ))}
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
});
