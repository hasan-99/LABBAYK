import { useEffect, useState } from 'react';
import { ActivityIndicator, Animated, Easing, Platform, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { Modal } from '@/components/TrackedModal';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppText as Text } from '@/components/AppText';
import { Pressable } from '@/components/PressableFeedback';
import { ACTIVITY_KINDS, activityDay, activityTime, describeActivity, loadActivity, type ActivityAdmin, type ActivityKind, type ActivityLoad, type ActivityRow } from '@/lib/admin-activity';

type Palette = { text: string; muted: string; surface: string; raised: string; border: string; primary: string; background: string; accent: string };
type Choice = { key: string; title: string };
type Shown = { key: string; load: ActivityLoad };

const ROW = 52;

/** One filter's choices in a sheet that rises from the bottom. One tap picks and closes. */
function PickSheet({ title, choices, selected, palette: c, light, onPick, onClose }: { title: string; choices: Choice[]; selected: string; palette: Palette; light: boolean; onPick: (key: string) => void; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const [rise] = useState(() => new Animated.Value(0));
  useEffect(() => {
    Animated.timing(rise, { toValue: 1, duration: 170, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [rise]);
  const ok = light ? c.accent : c.primary;
  // Android's three-button bar can cover the sheet's foot without the app knowing its height.
  const bottom = Math.max(insets.bottom, Platform.OS === 'android' ? 48 : 12) + 20;
  const listMax = Math.max(ROW * 3, height - insets.top - bottom - 150);
  return (
    <Modal visible transparent animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="إغلاق">
        <Animated.View style={{ transform: [{ translateY: rise.interpolate({ inputRange: [0, 1], outputRange: [60, 0] }) }] }}>
          <Pressable onPress={() => {}} style={[styles.sheet, { backgroundColor: c.surface, borderColor: c.border, paddingBottom: bottom }]}>
            <View style={[styles.grip, { backgroundColor: c.border }]} />
            <Text accessibilityRole="header" style={[styles.sheetTitle, { color: c.text }]}>{title}</Text>
            <ScrollView style={{ flexGrow: 0, maxHeight: listMax }} contentContainerStyle={{ gap: 2, paddingBottom: 4 }} showsVerticalScrollIndicator={false} accessibilityRole="radiogroup">
              {choices.map((choice) => {
                const on = choice.key === selected;
                return (
                  <Pressable key={choice.key} onPress={() => onPick(choice.key)} accessibilityRole="radio" accessibilityState={{ selected: on }} accessibilityLabel={choice.title}
                    style={[styles.choice, { backgroundColor: on ? (light ? '#EFF7E4' : '#22331F') : 'transparent' }]}>
                    <View style={[styles.radio, { borderColor: on ? ok : c.muted }]}>{on ? <View style={[styles.dot, { backgroundColor: ok }]} /> : null}</View>
                    <Text numberOfLines={1} style={[styles.choiceText, { color: c.text, fontWeight: on ? '900' : '700' }]}>{choice.title}</Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </Pressable>
        </Animated.View>
      </Pressable>
    </Modal>
  );
}

function FilterButton({ label, value, active, palette: c, onPress }: { label: string; value: string; active: boolean; palette: Palette; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`${label}: ${value}`} style={[styles.filter, { backgroundColor: c.surface, borderColor: active ? c.primary : c.border }]}>
      <View style={styles.filterText}>
        <Text numberOfLines={1} style={[styles.filterLabel, { color: c.muted }]}>{label}</Text>
        <Text numberOfLines={1} style={[styles.filterValue, { color: c.text }]}>{value}</Text>
      </View>
      <Text style={{ color: c.muted, fontSize: 13 }}>▾</Text>
    </Pressable>
  );
}

function ActivityLineRow({ row, first, palette: c }: { row: ActivityRow; first: boolean; palette: Palette }) {
  const line = describeActivity(row);
  return (
    <View style={[styles.line, first ? null : { borderTopWidth: 1, borderTopColor: c.border }]}>
      <View style={[styles.icon, { backgroundColor: c.raised }]}><Text style={{ fontSize: 16 }}>{line.icon}</Text></View>
      <View style={styles.lineText}>
        <Text numberOfLines={1} style={[styles.who, { color: c.text }]}>{row.actor}{row.actorOwner ? ' · صاحب التطبيق' : ''}</Text>
        <Text style={[styles.what, { color: c.text }]}>{line.what}</Text>
        {line.more ? <Text style={[styles.more, { color: c.muted }]}>{line.more}</Text> : null}
      </View>
      <Text style={[styles.time, { color: c.muted }]}>{activityTime(row.at)}</Text>
    </View>
  );
}

/**
 * The owner's «سجل الأدمنية» page: who did what and when, newest first, grouped by day.
 * Two filters (which admin, which kind of work), each opening a bottom sheet, and «الأقدم» for older lines.
 */
export function AdminActivityPage({ palette: c, light, round }: { palette: Palette; light: boolean; /** bumped by pull-to-refresh */ round: number }) {
  const [admin, setAdmin] = useState<string | null>(null);
  const [kind, setKind] = useState<ActivityKind | null>(null);
  const [shown, setShown] = useState<Shown | null>(null);
  const [admins, setAdmins] = useState<ActivityAdmin[]>([]);
  const [sheet, setSheet] = useState<'admin' | 'kind' | null>(null);
  const [older, setOlder] = useState<'idle' | 'loading' | 'failed'>('idle');
  const key = `${admin ?? ''}|${kind ?? ''}|${round}`;
  useEffect(() => {
    let live = true;
    void loadActivity({ admin, kind }).then((load) => {
      if (!live) return;
      setShown({ key, load });
      setOlder('idle');
      if (load.kind === 'ready' && load.page.admins.length) setAdmins(load.page.admins);
    });
    return () => { live = false; };
  }, [admin, kind, key]);

  const loadOlder = async () => {
    if (!shown || shown.load.kind !== 'ready' || older === 'loading') return;
    const from = shown;
    const page = shown.load.page;
    const last = page.rows[page.rows.length - 1];
    if (!last) return;
    setOlder('loading');
    const next = await loadActivity({ admin, kind, before: last.id });
    if (next.kind !== 'ready') { setOlder('failed'); return; }
    setOlder('idle');
    // The filter may have changed while this was on its way: then the answer belongs to a list that is gone.
    setShown((current) => current === from ? { key: from.key, load: { kind: 'ready', page: { rows: [...page.rows, ...next.page.rows], more: next.page.more, admins: page.admins } } } : current);
  };

  const adminChoices: Choice[] = [{ key: '', title: 'كل الأدمنية' }, ...admins.map((entry) => ({ key: entry.id, title: entry.owner ? `${entry.name} · صاحب التطبيق` : entry.name }))];
  const kindChoices: Choice[] = [{ key: '', title: 'كل الشغل' }, ...ACTIVITY_KINDS];
  const adminTitle = adminChoices.find((choice) => choice.key === (admin ?? ''))?.title ?? 'كل الأدمنية';
  const kindTitle = kindChoices.find((choice) => choice.key === (kind ?? ''))?.title ?? 'كل الشغل';

  if (!shown) return <View style={styles.center}><ActivityIndicator color={c.primary} /></View>;
  if (shown.load.kind !== 'ready') {
    const missing = shown.load.kind === 'missing';
    return (
      <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.border, padding: 14, gap: 8 }]}>
        <Text style={[styles.title, { color: c.text }]}>{missing ? 'الميزة لسا مو مفعّلة' : 'ما قدرنا نفتح السجل'}</Text>
        <Text style={[styles.hint, { color: c.muted }]}>{missing ? 'لازم ينطبّق ملف قاعدة البيانات تبع سجل الأدمنية أول، وبعدها بيشتغل من هون.' : 'تأكد من الاتصال واسحب الصفحة لتحت لتجرّب مرة ثانية.'}</Text>
      </View>
    );
  }

  const page = shown.load.page;
  const waiting = shown.key !== key;
  const days: { day: string; rows: ActivityRow[] }[] = [];
  const now = new Date();
  for (const row of page.rows) {
    const day = activityDay(row.at, now);
    const group = days[days.length - 1];
    if (group && group.day === day) group.rows.push(row); else days.push({ day, rows: [row] });
  }

  return (
    <View style={styles.page}>
      <View style={styles.filters}>
        <FilterButton label="الأدمن" value={adminTitle} active={!!admin} palette={c} onPress={() => setSheet('admin')} />
        <FilterButton label="نوع الشغل" value={kindTitle} active={!!kind} palette={c} onPress={() => setSheet('kind')} />
      </View>
      {waiting ? <View style={styles.center}><ActivityIndicator color={c.primary} /></View> : null}
      {!waiting && !page.rows.length ? (
        <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.border, padding: 18 }]}>
          <Text style={[styles.hint, { color: c.muted, textAlign: 'center' }]}>{admin || kind ? 'ما في شي بهالاختيار.' : 'لسا ما في شي بالسجل.'}</Text>
        </View>
      ) : null}
      {!waiting ? days.map((group) => (
        <View key={group.day + group.rows[0].id} style={{ gap: 6 }}>
          <Text style={[styles.day, { color: c.muted }]}>{group.day}</Text>
          <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]}>
            {group.rows.map((row, index) => <ActivityLineRow key={row.id} row={row} first={index === 0} palette={c} />)}
          </View>
        </View>
      )) : null}
      {!waiting && page.more ? (
        <Pressable onPress={() => void loadOlder()} disabled={older === 'loading'} accessibilityRole="button" style={[styles.older, { borderColor: c.border }]}>
          {older === 'loading' ? <ActivityIndicator color={c.primary} /> : <Text style={[styles.olderText, { color: c.text }]}>{older === 'failed' ? 'ما زبطت. جرّب مرة ثانية' : 'الأقدم'}</Text>}
        </Pressable>
      ) : null}
      {sheet === 'admin' ? <PickSheet title="شغل مين؟" choices={adminChoices} selected={admin ?? ''} palette={c} light={light} onClose={() => setSheet(null)} onPick={(picked) => { setAdmin(picked || null); setSheet(null); }} /> : null}
      {sheet === 'kind' ? <PickSheet title="أي نوع شغل؟" choices={kindChoices} selected={kind ?? ''} palette={c} light={light} onClose={() => setSheet(null)} onPick={(picked) => { setKind((picked || null) as ActivityKind | null); setSheet(null); }} /> : null}
    </View>
  );
}

const rtl = { textAlign: 'right', writingDirection: 'rtl' } as const;
const styles = StyleSheet.create({
  page: { direction: 'rtl', gap: 12 },
  center: { minHeight: 160, alignItems: 'center', justifyContent: 'center' },
  card: { direction: 'rtl', borderWidth: 1, borderRadius: 18, overflow: 'hidden' },
  title: { fontSize: 16, fontWeight: '900', ...rtl },
  hint: { fontSize: 13.5, fontWeight: '700', lineHeight: 21, ...rtl },
  filters: { flexDirection: 'row', gap: 10 },
  filter: { flex: 1, minWidth: 0, minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1.5, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 8 },
  filterText: { flex: 1, minWidth: 0 },
  filterLabel: { fontSize: 11.5, fontWeight: '700', ...rtl },
  filterValue: { fontSize: 14.5, fontWeight: '900', ...rtl },
  day: { fontSize: 12.5, fontWeight: '800', paddingHorizontal: 4, ...rtl },
  line: { flexDirection: 'row', alignItems: 'flex-start', gap: 11, paddingHorizontal: 13, paddingVertical: 12 },
  icon: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  lineText: { flex: 1, minWidth: 0, gap: 1 },
  who: { fontSize: 13.5, fontWeight: '900', ...rtl },
  what: { fontSize: 14.5, fontWeight: '700', lineHeight: 21, ...rtl },
  more: { fontSize: 12.5, fontWeight: '700', lineHeight: 19, ...rtl },
  time: { fontSize: 12, fontWeight: '700', paddingTop: 2, fontVariant: ['tabular-nums'] },
  older: { minHeight: 48, borderWidth: 1.5, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  olderText: { fontSize: 14.5, fontWeight: '900' },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' },
  sheet: { width: '100%', maxWidth: 520, alignSelf: 'center', borderTopLeftRadius: 26, borderTopRightRadius: 26, borderWidth: 1, borderBottomWidth: 0, paddingHorizontal: 14, paddingTop: 10 },
  grip: { alignSelf: 'center', width: 42, height: 5, borderRadius: 3, marginBottom: 12 },
  sheetTitle: { fontSize: 19, fontWeight: '900', marginBottom: 8, paddingHorizontal: 4, ...rtl },
  choice: { minHeight: ROW, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 12, borderRadius: 14, direction: 'rtl' },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 11, height: 11, borderRadius: 6 },
  choiceText: { flex: 1, fontSize: 15.5, ...rtl },
});
