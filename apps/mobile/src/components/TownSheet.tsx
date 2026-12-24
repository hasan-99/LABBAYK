import { useEffect, useState } from 'react';
import { Animated, Easing, Platform, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { Modal } from '@/components/TrackedModal';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppText as Text } from '@/components/AppText';
import { Pressable } from '@/components/PressableFeedback';

type Palette = { text: string; muted: string; surface: string; raised: string; border: string; primary: string; background: string; accent: string };
export type Town = { name: string; off?: boolean };

const ROW = 52;

/** «اختار البلدة»: the delivery towns in a sheet that rises from the bottom. One tap picks a town and closes it. */
export function TownSheet({ visible, palette: c, light, towns, selected, onPick, onClose }: {
  visible: boolean; palette: Palette; light: boolean; towns: Town[]; selected: string; onPick: (name: string) => void; onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const [rise] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (!visible) { rise.setValue(0); return; }
    Animated.timing(rise, { toValue: 1, duration: 170, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [visible, rise]);
  if (!visible) return null;
  const ok = light ? c.accent : c.primary;
  // Room under the last town so it is never cut off. On Android the sheet can sit behind the phone's
  // three-button bar without the app being told its height, so keep at least that bar's height free.
  const bottom = Math.max(insets.bottom, Platform.OS === 'android' ? 48 : 12) + 20;
  // On a short screen the list scrolls inside the sheet instead of running off the top.
  const listMax = Math.max(ROW * 3, height - insets.top - bottom - 150);
  return (
    <Modal visible transparent animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="إغلاق">
        <Animated.View style={{ transform: [{ translateY: rise.interpolate({ inputRange: [0, 1], outputRange: [60, 0] }) }] }}>
          <Pressable onPress={() => {}} style={[styles.sheet, { backgroundColor: c.surface, borderColor: c.border, paddingBottom: bottom }]}>
            <View style={[styles.grip, { backgroundColor: c.border }]} />
            <Text accessibilityRole="header" style={[styles.title, { color: c.text }]}>اختار البلدة</Text>
            <ScrollView style={{ flexGrow: 0, maxHeight: listMax }} contentContainerStyle={styles.list} showsVerticalScrollIndicator={false} accessibilityRole="radiogroup">
              {towns.map((town) => {
                const on = town.name === selected;
                return (
                  <Pressable key={town.name} disabled={town.off} onPress={() => onPick(town.name)} accessibilityRole="radio" accessibilityState={{ selected: on, disabled: !!town.off }}
                    accessibilityLabel={town.off ? `${town.name}، مو متاحة هلق` : town.name}
                    style={[styles.row, { backgroundColor: on ? (light ? '#EFF7E4' : '#22331F') : 'transparent', opacity: town.off ? 0.55 : 1 }]}>
                    <View style={[styles.radio, { borderColor: on ? ok : c.muted }]}>{on ? <View style={[styles.dot, { backgroundColor: ok }]} /> : null}</View>
                    <Text numberOfLines={1} style={[styles.name, { color: town.off ? c.muted : c.text, fontWeight: on ? '900' : '700' }]}>{town.name}</Text>
                    {town.off ? <View style={[styles.soon, { borderColor: c.border }]}><Text style={[styles.soonText, { color: c.muted }]}>مو متاحة هلق</Text></View> : null}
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

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' },
  sheet: { width: '100%', maxWidth: 520, alignSelf: 'center', borderTopLeftRadius: 26, borderTopRightRadius: 26, borderWidth: 1, borderBottomWidth: 0, paddingHorizontal: 14, paddingTop: 10 },
  grip: { alignSelf: 'center', width: 42, height: 5, borderRadius: 3, marginBottom: 12 },
  title: { fontSize: 19, fontWeight: '900', textAlign: 'right', writingDirection: 'rtl', marginBottom: 8, paddingHorizontal: 4 },
  list: { gap: 2, paddingBottom: 4 },
  row: { minHeight: ROW, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 12, borderRadius: 14, direction: 'rtl' },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 11, height: 11, borderRadius: 6 },
  name: { flex: 1, fontSize: 15.5, textAlign: 'right', writingDirection: 'rtl' },
  soon: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 9, paddingVertical: 3 },
  soonText: { fontSize: 11, fontWeight: '700' },
});
