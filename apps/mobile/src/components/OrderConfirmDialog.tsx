import { useEffect, useState } from 'react';
import { ActivityIndicator, Animated, ScrollView, StyleSheet, View } from 'react-native';
import { Modal } from '@/components/TrackedModal';
import { SymbolView } from 'expo-symbols';
import { AppText as Text } from '@/components/AppText';
import { Pressable } from '@/components/PressableFeedback';
import { parseOrderText } from '@/lib/stores';
import { ConfettiBurst } from '@/components/Motion';

type Palette = { text: string; muted: string; surface: string; raised: string; border: string; primary: string; background: string; accent: string };
type Row = { main: string; sub: string };

/** The order as the customer wrote it, one row per line; shop items keep their quantity and price line. */
export function orderRows(request: string): Row[] {
  const { items, extra } = parseOrderText(request);
  const rows: Row[] = items.map((item) => ({
    main: item.qty ? `${item.qty} × ${item.name}` : item.name,
    sub: [item.detail, item.note ? `ملاحظة: ${item.note}` : ''].filter(Boolean).join(' · '),
  }));
  for (const line of extra.split('\n')) { const text = line.trim(); if (text) rows.push({ main: text, sub: '' }); }
  return rows;
}

const countLabel = (count: number) => count < 2 ? '' : count === 2 ? 'سطرين' : count <= 10 ? `${count} أسطر` : `${count} سطر`;
const photosLabel = (count: number) => count === 1 ? 'مع صورة' : count === 2 ? 'مع صورتين' : `مع ${count} صور`;

/**
 * Shown when the customer presses «إرسال الطلب»: the delivery address and the order, to check before it
 * is sent. After a successful send the same window turns into the «وصلنا طلبك» confirmation.
 */
export function OrderConfirmDialog({ palette: c, light, freeDelivery, celebrate = false, phase, address, request, storeName, photos, busy, busyLabel, onConfirm, onBack, onChangeAddress, onFollow, onDone }: {
  palette: Palette; light: boolean; freeDelivery?: boolean; celebrate?: boolean; phase: 'ask' | 'done' | null; address: string; request: string; storeName: string | null; photos: number;
  busy: boolean; busyLabel: string; onConfirm: () => void; onBack: () => void; onChangeAddress: () => void; onFollow: () => void; onDone: () => void;
}) {
  const [pop] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (phase !== 'done') { pop.setValue(0); return; }
    Animated.spring(pop, { toValue: 1, friction: 5, tension: 90, useNativeDriver: true }).start();
  }, [phase, pop]);
  if (!phase) return null;
  const ok = light ? c.accent : c.primary;
  const okInk = light ? '#FFFFFF' : c.background;
  const chip = light ? { bg: '#E4F3D2', fg: '#2F5A12' } : { bg: '#2A4420', fg: '#B7FF30' };
  const rows = phase === 'ask' ? orderRows(request) : [];
  const lines = countLabel(rows.length);
  const close = phase === 'done' ? onDone : busy ? () => {} : onBack;
  return (
    <Modal visible transparent animationType="fade" statusBarTranslucent onRequestClose={close}>
      <Pressable style={styles.backdrop} onPress={close} accessibilityLabel={phase === 'done' ? 'تمام' : 'رجوع'}>
        <Pressable onPress={() => {}} style={[styles.dialog, { backgroundColor: c.surface, borderColor: c.border }]}>
          {phase === 'ask' ? <>
            <Text accessibilityRole="header" style={[styles.title, { color: c.text }]}>راجع طلبك قبل الإرسال</Text>
            <View style={[styles.addressRow, { backgroundColor: c.raised }]}>
              <View style={[styles.pin, { backgroundColor: chip.bg }]}><SymbolView name={{ ios: 'mappin', android: 'location_on', web: 'location_on' }} size={20} tintColor={chip.fg} /></View>
              <View style={styles.addressCopy}>
                <Text style={[styles.caption, { color: c.muted }]}>التوصيل على</Text>
                <Text style={[styles.address, { color: c.text }]}>{address}</Text>
              </View>
              <Pressable disabled={busy} onPress={onChangeAddress} hitSlop={6} accessibilityRole="button" accessibilityLabel="تغيير عنوان التوصيل" style={[styles.change, { borderColor: ok }, busy && styles.faded]}>
                <Text style={[styles.changeText, { color: ok }]}>تغيير</Text>
              </Pressable>
            </View>
            <View style={[styles.paper, { backgroundColor: c.background, borderColor: c.border }]}>
              <View style={styles.paperHead}>
                <Text numberOfLines={1} style={[styles.caption, styles.paperTitle, { color: c.muted }]}>{storeName ? `طلبك من ${storeName}` : 'طلبك'}</Text>
                {lines ? <View style={[styles.count, { backgroundColor: chip.bg }]}><Text style={[styles.countText, { color: chip.fg }]}>{lines}</Text></View> : null}
              </View>
              <ScrollView style={styles.lines} contentContainerStyle={styles.linesInner} persistentScrollbar showsVerticalScrollIndicator>
                {rows.map((row, index) => (
                  <View key={index} style={[styles.line, index > 0 && { borderTopWidth: StyleSheet.hairlineWidth * 2, borderTopColor: c.border }]}>
                    {rows.length > 1 ? <View style={[styles.number, { backgroundColor: chip.bg }]}><Text style={[styles.numberText, { color: chip.fg }]}>{index + 1}</Text></View> : null}
                    <View style={styles.lineCopy}>
                      <Text style={[styles.lineText, { color: c.text }]}>{row.main}</Text>
                      {row.sub ? <Text style={[styles.lineSub, { color: c.muted }]}>{row.sub}</Text> : null}
                    </View>
                  </View>
                ))}
              </ScrollView>
              {photos > 0 ? <Text style={[styles.photos, { color: c.muted, borderTopColor: c.border }]}>{photosLabel(photos)}</Text> : null}
            </View>
            {freeDelivery ? <Text style={[styles.doneSub, { color: c.primary, fontWeight: '900' }]}>🎁 توصيل هالطلب ببلاش من فريق لَبّيك</Text> : null}
            <Pressable disabled={busy} onPress={onConfirm} accessibilityRole="button" style={[styles.main, { backgroundColor: c.primary }]}>
              {busy ? <><ActivityIndicator color={c.background} /><Text style={[styles.mainText, { color: c.background }]}>{busyLabel}</Text></> : <Text style={[styles.mainText, { color: c.background }]}>تأكيد وإرسال</Text>}
            </Pressable>
            <Pressable disabled={busy} onPress={onBack} accessibilityRole="button" style={[styles.quiet, busy && styles.faded]}>
              <Text style={[styles.quietText, { color: c.muted }]}>رجوع</Text>
            </Pressable>
          </> : <>
            <View style={styles.doneHead}>
              <Animated.View style={[styles.badge, { backgroundColor: ok, transform: [{ scale: pop }] }]}><SymbolView name={{ ios: 'checkmark', android: 'check', web: 'check' }} size={38} tintColor={okInk} /></Animated.View>
              <Text accessibilityRole="header" style={[styles.doneTitle, { color: c.text }]}>وصلنا طلبك</Text>
              <Text style={[styles.doneSub, { color: c.muted }]}>{freeDelivery ? 'التوصيل علينا، بتدفع حق الأغراض بس.' : 'الإدارة رح تتابع طلبك وتبعتو لسائق.'}</Text>
            </View>
            <View style={[styles.addressRow, { backgroundColor: c.raised }]}>
              <View style={[styles.pin, { backgroundColor: chip.bg }]}><SymbolView name={{ ios: 'mappin', android: 'location_on', web: 'location_on' }} size={20} tintColor={chip.fg} /></View>
              <View style={styles.addressCopy}>
                <Text style={[styles.caption, { color: c.muted }]}>التوصيل على</Text>
                <Text style={[styles.address, { color: c.text }]}>{address}</Text>
              </View>
            </View>
            <Pressable onPress={onFollow} accessibilityRole="button" style={[styles.main, { backgroundColor: c.primary }]}>
              <Text style={[styles.mainText, { color: c.background }]}>تابع طلبي</Text>
            </Pressable>
            <Pressable onPress={onDone} accessibilityRole="button" style={styles.quiet}>
              <Text style={[styles.quietText, { color: c.muted }]}>تمام</Text>
            </Pressable>
          </>}
        </Pressable>
        {celebrate && phase === 'done' ? <ConfettiBurst /> : null}
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center', padding: 18 },
  dialog: { direction: 'rtl', width: '100%', maxWidth: 420, maxHeight: '92%', borderWidth: 1, borderRadius: 26, paddingHorizontal: 16, paddingTop: 18, paddingBottom: 10, gap: 12 },
  title: { fontSize: 20, fontWeight: '900', textAlign: 'right', writingDirection: 'rtl' },
  addressRow: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 10 },
  pin: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  addressCopy: { flex: 1, minWidth: 0 },
  caption: { fontSize: 12, fontWeight: '700', textAlign: 'right', writingDirection: 'rtl' },
  address: { fontSize: 15.5, fontWeight: '900', textAlign: 'right', writingDirection: 'rtl' },
  change: { minHeight: 36, paddingHorizontal: 14, borderRadius: 18, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  changeText: { fontSize: 13.5, fontWeight: '900' },
  faded: { opacity: 0.45 },
  paper: { flexShrink: 1, borderWidth: 1, borderRadius: 16, overflow: 'hidden' },
  paperHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingHorizontal: 14, paddingTop: 10, paddingBottom: 2 },
  paperTitle: { flex: 1, minWidth: 0 },
  count: { borderRadius: 10, paddingHorizontal: 9, paddingVertical: 1 },
  countText: { fontSize: 12, fontWeight: '800' },
  lines: { maxHeight: 190, flexGrow: 0 },
  linesInner: { paddingHorizontal: 14, paddingBottom: 6 },
  line: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingVertical: 8 },
  number: { width: 22, height: 22, borderRadius: 11, marginTop: 2, alignItems: 'center', justifyContent: 'center' },
  numberText: { fontSize: 12, fontWeight: '900' },
  lineCopy: { flex: 1, minWidth: 0 },
  lineText: { fontSize: 15, fontWeight: '700', lineHeight: 25, textAlign: 'right', writingDirection: 'rtl' },
  lineSub: { fontSize: 12.5, lineHeight: 20, textAlign: 'right', writingDirection: 'rtl' },
  photos: { fontSize: 12.5, fontWeight: '700', textAlign: 'right', writingDirection: 'rtl', paddingHorizontal: 14, paddingVertical: 8, borderTopWidth: StyleSheet.hairlineWidth * 2 },
  main: { minHeight: 52, borderRadius: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
  mainText: { fontSize: 16.5, fontWeight: '900' },
  quiet: { minHeight: 42, alignItems: 'center', justifyContent: 'center' },
  quietText: { fontSize: 15, fontWeight: '800' },
  doneHead: { alignItems: 'center', gap: 6, paddingTop: 8 },
  badge: { width: 78, height: 78, borderRadius: 39, alignItems: 'center', justifyContent: 'center', marginBottom: 6 },
  doneTitle: { fontSize: 23, fontWeight: '900', textAlign: 'center' },
  doneSub: { fontSize: 15, lineHeight: 24, textAlign: 'center' },
});
