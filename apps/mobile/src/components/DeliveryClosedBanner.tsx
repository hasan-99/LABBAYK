import { StyleSheet, View } from 'react-native';
import { SymbolView } from 'expo-symbols';
import { AppText as Text } from '@/components/AppText';

/** The customer's home while delivery is closed: «التوصيل مسكّر هلق» and when it opens again. */
export function DeliveryClosedBanner({ light, title, detail }: { light: boolean; title: string; detail: string }) {
  const tone = light ? { bg: '#FFF1D6', line: '#E9B95A', ink: '#6B4300', icon: '#FFF1D6' } : { bg: '#3A2E12', line: '#8A6A1E', ink: '#FFD98A', icon: '#3A2E12' };
  return (
    <View accessibilityRole="alert" style={[styles.banner, { backgroundColor: tone.bg, borderColor: tone.line }]}>
      <View style={[styles.icon, { backgroundColor: tone.line }]}>
        <SymbolView name={{ ios: 'moon.fill', android: 'bedtime', web: 'bedtime' }} size={20} tintColor={tone.icon} />
      </View>
      <View style={styles.copy}>
        <Text style={[styles.title, { color: tone.ink }]}>{title}</Text>
        <Text style={[styles.detail, { color: tone.ink }]}>{detail}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: { direction: 'rtl', flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderRadius: 18, paddingHorizontal: 14, paddingVertical: 12, marginBottom: 12 },
  icon: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  copy: { flex: 1, minWidth: 0 },
  title: { fontSize: 16.5, fontWeight: '900', textAlign: 'right', writingDirection: 'rtl' },
  detail: { fontSize: 14, fontWeight: '700', lineHeight: 22, textAlign: 'right', writingDirection: 'rtl' },
});
