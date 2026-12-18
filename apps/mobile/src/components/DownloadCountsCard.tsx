import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { AppText as Text } from '@/components/AppText';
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

/**
 * Download-page numbers (QR scans and download presses). The database answers only the app
 * owner's admin account; for everyone else, or on any failure, this shows nothing at all.
 */
export function DownloadCountsCard({ palette: c, round }: { palette: Palette; round: number }) {
  const [counts, setCounts] = useState<Counts | null>(null);
  useEffect(() => {
    if (!supabase) return;
    let live = true;
    void supabase.rpc('get_download_page_counts').then(({ data, error }) => {
      if (!live || error || !data || typeof data !== 'object' || Array.isArray(data)) return;
      setCounts({ today: readSpan(data.today), week: readSpan(data.week), all: readSpan(data.all) });
    }, () => undefined);
    return () => { live = false; };
  }, [round]);
  if (!counts) return null;
  return (
    <View style={styles.wrap}>
      <Text style={[styles.title, { color: c.text }]}>تنزيل التطبيق من الباركود</Text>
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
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 8 },
  title: { fontSize: 15, fontWeight: '900', textAlign: 'right', writingDirection: 'rtl', paddingHorizontal: 2, marginTop: 4 },
  card: { direction: 'rtl', borderWidth: 1, borderRadius: 18, paddingHorizontal: 14, paddingVertical: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 40 },
  line: { borderTopWidth: 1 },
  label: { flex: 1, minWidth: 0 },
  labelText: { fontSize: 14, fontWeight: '700', textAlign: 'right', writingDirection: 'rtl' },
  head: { width: 58, fontSize: 12.5, fontWeight: '700', textAlign: 'center' },
  number: { width: 58, fontSize: 15, fontWeight: '900', textAlign: 'center', fontVariant: ['tabular-nums'] },
});
