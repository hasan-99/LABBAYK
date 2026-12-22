import { StyleSheet, View } from 'react-native';
import { AppText as Text } from '@/components/AppText';
import { activityDay, activityTime } from '@/lib/admin-activity';
import { type Seen } from '@/lib/last-seen';
import { ltrPhone } from '@/lib/support-contact';
import { supabase } from '@/lib/supabase';

type Palette = { text: string; muted: string; surface: string; raised: string; border: string; accent: string };
export type FeatureVoter = { id: string; name: string; phone: string; email: string; liked: boolean; at: string };
export type FeatureVoteList = { liked: number; disliked: number; votes: FeatureVoter[] };

const text = (value: unknown) => typeof value === 'string' ? value.trim() : '';
const count = (value: unknown) => { const n = Number(value); return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0; };

/**
 * Who voted on «جبلي من الشام», newest first, with the two totals. The database answers the app owner
 * only; on any failure this stays null and the page says it could not load.
 */
export const shamTripVoteListSeen: Seen<FeatureVoteList> = {
  key: 'sham-trip-vote-list',
  load: async () => {
    if (!supabase) return null;
    const { data, error } = await supabase.rpc('owner_feature_vote_list', { p_feature: 'sham_trip' });
    if (error || !data || typeof data !== 'object' || Array.isArray(data)) return null;
    const rows = Array.isArray(data.votes) ? data.votes : [];
    const votes = rows.flatMap((row): FeatureVoter[] => {
      if (!row || typeof row !== 'object' || Array.isArray(row) || typeof row.user_id !== 'string') return [];
      return [{ id: row.user_id, name: text(row.name) || 'بدون اسم', phone: text(row.phone), email: text(row.email), liked: row.liked === true, at: text(row.at) }];
    });
    return { liked: count(data.liked), disliked: count(data.disliked), votes };
  },
};

/** The owner's «رأي الزباين» page: the two totals, then everyone who voted with what they chose and when. */
export function FeatureVotesList({ palette: c, light, list }: { palette: Palette; light: boolean; /** null: the answer did not come */ list: FeatureVoteList | null }) {
  const no = light ? '#C62828' : '#FF5247';
  if (!list) return <View style={[styles.card, styles.note, { backgroundColor: c.surface, borderColor: c.border }]}>
    <Text style={[styles.noteTitle, { color: c.text }]}>ما قدرنا نجيب الآراء</Text>
    <Text style={[styles.noteHint, { color: c.muted }]}>اسحب الصفحة لتحت لتجرّب مرة ثانية.</Text>
  </View>;
  const total = list.liked + list.disliked;
  const contact = (voter: FeatureVoter) => [voter.phone ? ltrPhone(voter.phone) : '', voter.email ? `\u2066${voter.email}\u2069` : ''].filter(Boolean).join(' · ');
  return <View style={styles.page}>
    <View style={[styles.card, styles.totals, { backgroundColor: c.surface, borderColor: c.border }]}>
      <View style={styles.sides}>
        <View style={styles.side}>
          <Text style={[styles.number, { color: c.accent }]}>{list.liked}</Text>
          <Text style={[styles.sideLabel, { color: c.text }]}>👍 عجبتهم</Text>
        </View>
        <View style={[styles.split, { backgroundColor: c.border }]} />
        <View style={styles.side}>
          <Text style={[styles.number, { color: no }]}>{list.disliked}</Text>
          <Text style={[styles.sideLabel, { color: c.text }]}>👎 ما عجبتهم</Text>
        </View>
      </View>
      {total > 0 ? <View style={[styles.bar, { backgroundColor: no }]}><View style={{ flex: list.liked, backgroundColor: c.accent }} /><View style={{ flex: list.disliked }} /></View> : null}
      <Text style={[styles.under, { color: c.muted }]}>{total > 0 ? `${total} صوّتو · كل زبون مرة وحدة، وآخر رأي إلو هو المحسوب` : 'لسا ما حدا صوّت'}</Text>
    </View>
    {list.votes.length ? <>
      <Text style={[styles.heading, { color: c.text }]}>مين صوّت</Text>
      <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]}>
        {list.votes.map((voter, index) => <View key={voter.id} style={[styles.line, index ? { borderTopWidth: 1, borderTopColor: c.border } : null]}>
          <View style={[styles.icon, { backgroundColor: c.raised }]}><Text style={{ fontSize: 16 }}>{voter.liked ? '👍' : '👎'}</Text></View>
          <View style={styles.lineText}>
            <Text numberOfLines={1} style={[styles.who, { color: c.text }]}>{voter.name}</Text>
            {contact(voter) ? <Text numberOfLines={1} style={[styles.detail, { color: c.muted }]}>{contact(voter)}</Text> : null}
            <Text style={[styles.choice, { color: voter.liked ? c.accent : no }]}>{voter.liked ? 'عجبتو الفكرة' : 'ما عجبتو الفكرة'}</Text>
          </View>
          <View style={styles.when}>
            <Text style={[styles.time, { color: c.muted }]}>{activityDay(voter.at)}</Text>
            <Text style={[styles.time, { color: c.muted }]}>{activityTime(voter.at)}</Text>
          </View>
        </View>)}
      </View>
      {total > list.votes.length ? <Text style={[styles.under, { color: c.muted }]}>{`بيطلع آخر ${list.votes.length} رأي`}</Text> : null}
    </> : null}
  </View>;
}

const rtl = { textAlign: 'right', writingDirection: 'rtl' } as const;
const styles = StyleSheet.create({
  page: { direction: 'rtl', gap: 12 },
  card: { direction: 'rtl', borderWidth: 1, borderRadius: 18, overflow: 'hidden' },
  note: { padding: 18, gap: 6, alignItems: 'center' },
  noteTitle: { fontSize: 16, fontWeight: '900', textAlign: 'center' },
  noteHint: { fontSize: 13.5, fontWeight: '700', textAlign: 'center', lineHeight: 21 },
  totals: { padding: 16, gap: 14 },
  sides: { flexDirection: 'row', alignItems: 'center' },
  side: { flex: 1, alignItems: 'center', gap: 2 },
  split: { width: 1, alignSelf: 'stretch' },
  number: { fontSize: 38, lineHeight: 46, fontWeight: '900', fontVariant: ['tabular-nums'] },
  sideLabel: { fontSize: 14.5, fontWeight: '800' },
  bar: { height: 10, borderRadius: 5, flexDirection: 'row', overflow: 'hidden' },
  under: { fontSize: 12.5, fontWeight: '700', lineHeight: 19, textAlign: 'center' },
  heading: { fontSize: 15, fontWeight: '900', paddingHorizontal: 4, marginTop: 4, ...rtl },
  line: { flexDirection: 'row', alignItems: 'flex-start', gap: 11, paddingHorizontal: 13, paddingVertical: 12 },
  icon: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  lineText: { flex: 1, minWidth: 0, gap: 2 },
  who: { fontSize: 15, fontWeight: '900', ...rtl },
  detail: { fontSize: 12.5, fontWeight: '700', ...rtl },
  choice: { fontSize: 13, fontWeight: '800', ...rtl },
  when: { alignItems: 'flex-end', paddingTop: 2 },
  time: { fontSize: 12, fontWeight: '700', fontVariant: ['tabular-nums'] },
});
