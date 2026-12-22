import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { AppText as Text } from '@/components/AppText';
import { lastSeen, rememberSeen } from '@/lib/last-seen';
import { supabase } from '@/lib/supabase';

type Palette = { text: string; muted: string; surface: string; border: string; primary: string };
type Span = { open: number; start: number; done: number; store: number };
type Counts = { today: Span; week: Span; all: Span };

const rows: { key: keyof Span; label: string }[] = [
  { key: 'open', label: 'فتحوا الصفحة' },
  { key: 'start', label: 'كبسوا «تحميل مباشر»' },
  { key: 'done', label: 'خلص التنزيل عندهم' },
  { key: 'store', label: 'كبسوا «غوغل بلاي»' },
];
const spans: { key: keyof Counts; label: string }[] = [
  { key: 'today', label: 'اليوم' },
  { key: 'week', label: '7 أيام' },
  { key: 'all', label: 'الكل' },
];

const grouped = (value: number) => String(value).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

function readSpan(value: unknown): Span {
  const source = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  const count = (key: string) => { const n = Number(source[key]); return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0; };
  return { open: count('open'), start: count('start'), done: count('done'), store: count('store') };
}

export type DownloadCounts = Counts;

/**
 * Download-page numbers (QR scans and download presses). The database answers only the app owner's
 * admin account; for everyone else, or on any failure, this stays null and nothing is shown.
 */
export function useDownloadCounts(round: number): Counts | null {
  const [counts, setCounts] = useState<Counts | null>(() => lastSeen<Counts>('download-counts'));
  useEffect(() => {
    if (!supabase) return;
    let live = true;
    void supabase.rpc('get_download_page_counts').then(({ data, error }) => {
      if (error || !data || typeof data !== 'object' || Array.isArray(data)) return;
      const next = { today: readSpan(data.today), week: readSpan(data.week), all: readSpan(data.all) };
      rememberSeen('download-counts', next);
      if (live) setCounts(next);
    }, () => undefined);
    return () => { live = false; };
  }, [round]);
  return counts;
}

/** One line for the row on «حسابي والإعدادات». */
export const downloadCountsHint = (counts: Counts) => `اليوم: ${grouped(counts.today.open)} فتحوا الصفحة · ${grouped(counts.today.done)} خلص التنزيل عندهم`;

/** The table itself, on its own page. */
export function DownloadCountsTable({ palette: c, counts }: { palette: Palette; counts: Counts }) {
  // Of everyone who opened the page: how many finished the direct download, and how many pressed Google Play.
  const share = (part: number) => counts.all.open > 0 ? Math.round((part / counts.all.open) * 100) : 0;
  return (
    <View style={styles.wrap}>
      <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]}>
        <View style={styles.row}>
          <View style={styles.label} />
          {spans.map((span) => <Text key={span.key} style={[styles.head, { color: c.muted }]}>{span.label}</Text>)}
        </View>
        {rows.map((row) => (
          <View key={row.key} style={[styles.row, styles.line, { borderTopColor: c.border }]}>
            <Text style={[styles.label, styles.labelText, { color: c.text }]}>{row.label}</Text>
            {spans.map((span) => (
              <Text key={span.key} style={[styles.number, { color: span.key === 'today' ? c.primary : c.text }]}>{grouped(counts[span.key][row.key])}</Text>
            ))}
          </View>
        ))}
      </View>
      {counts.all.open > 0 ? (
        <View style={[styles.card, styles.notes, { backgroundColor: c.surface, borderColor: c.border }]}>
          <Text style={[styles.noteTitle, { color: c.text }]}>من كل 100 فتحوا الصفحة</Text>
          <Text style={[styles.note, { color: c.muted }]}>{share(counts.all.done)} خلص التنزيل المباشر عندهم · {share(counts.all.store)} كبسوا «غوغل بلاي»</Text>
        </View>
      ) : null}
      <Text style={[styles.note, { color: c.muted, paddingHorizontal: 2 }]}>الأرقام بتعدّ كل مرة، حتى لو من نفس الجوال. اسحب لتحت لتحدّثها.</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 10 },
  notes: { paddingVertical: 12, gap: 4 },
  noteTitle: { fontSize: 14.5, fontWeight: '900', textAlign: 'right', writingDirection: 'rtl' },
  note: { fontSize: 13, fontWeight: '700', lineHeight: 20, textAlign: 'right', writingDirection: 'rtl' },
  card: { direction: 'rtl', borderWidth: 1, borderRadius: 18, paddingHorizontal: 14, paddingVertical: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 40 },
  line: { borderTopWidth: 1 },
  label: { flex: 1, minWidth: 0 },
  labelText: { fontSize: 14, fontWeight: '700', textAlign: 'right', writingDirection: 'rtl' },
  head: { width: 58, fontSize: 12.5, fontWeight: '700', textAlign: 'center' },
  number: { width: 58, fontSize: 15, fontWeight: '900', textAlign: 'center', fontVariant: ['tabular-nums'] },
});
