import { useEffect, useState } from 'react';
import { Animated, Easing, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { Modal } from '@/components/TrackedModal';
import { SymbolView } from 'expo-symbols';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppText as Text } from '@/components/AppText';
import { Pressable } from '@/components/PressableFeedback';

type Palette = { text: string; muted: string; surface: string; raised: string; border: string; primary: string; background: string; accent: string };
export type SheetAddress = { id: string; label: string; city: string; neighborhood: string; landmark: string | null };

export const MAX_ADDRESSES = 5;

const symbolFor = (label: string) => /بيت|منزل|دار/.test(label) ? ({ ios: 'house.fill', android: 'home', web: 'home' } as const)
  : /شغل|عمل|مكتب|محل|دوام/.test(label) ? ({ ios: 'briefcase.fill', android: 'work', web: 'work' } as const)
  : ({ ios: 'mappin', android: 'location_on', web: 'location_on' } as const);

/** «وين نوصّل الطلب؟»: the customer's saved addresses, one tap to deliver to another one. */
export function AddressSheet({ visible, palette: c, light, addresses, selectedId, onPick, onEdit, onAdd, onClose }: {
  visible: boolean; palette: Palette; light: boolean; addresses: SheetAddress[]; selectedId: string;
  onPick: (id: string) => void; onEdit: (id: string) => void; onAdd: () => void; onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const [rise] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (!visible) { rise.setValue(0); return; }
    Animated.timing(rise, { toValue: 1, duration: 170, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [visible, rise]);
  if (!visible) return null;
  const ok = light ? c.accent : c.primary;
  const okInk = light ? '#FFFFFF' : c.background;
  const chip = light ? { bg: '#E4F3D2', fg: '#2F5A12' } : { bg: '#2A4420', fg: '#B7FF30' };
  const full = addresses.length >= MAX_ADDRESSES;
  return (
    <Modal visible transparent animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="إغلاق">
        <Animated.View style={{ transform: [{ translateY: rise.interpolate({ inputRange: [0, 1], outputRange: [60, 0] }) }] }}>
          <Pressable onPress={() => {}} style={[styles.sheet, { backgroundColor: c.surface, borderColor: c.border, paddingBottom: Math.max(insets.bottom, Platform.OS === 'android' ? 48 : 12) + 12 }]}>
            <View style={[styles.grip, { backgroundColor: c.border }]} />
            <Text accessibilityRole="header" style={[styles.title, { color: c.text }]}>وين نوصّل الطلب؟</Text>
            <ScrollView style={styles.list} contentContainerStyle={styles.listInner} showsVerticalScrollIndicator={false}>
              {addresses.map((address) => {
                const selected = address.id === selectedId;
                const line = [address.city, address.neighborhood, address.landmark].filter(Boolean).join(' · ');
                return (
                  <View key={address.id} style={styles.row}>
                    <Pressable onPress={() => onPick(address.id)} accessibilityRole="radio" accessibilityState={{ selected }} accessibilityLabel={`${address.label}، ${line}`}
                      style={[styles.card, { backgroundColor: selected ? (light ? '#EFF7E4' : '#22331F') : c.raised, borderColor: selected ? ok : c.border }]}>
                      <View style={[styles.icon, { backgroundColor: chip.bg }]}><SymbolView name={symbolFor(address.label)} size={19} tintColor={chip.fg} /></View>
                      <View style={styles.copy}>
                        <Text numberOfLines={1} style={[styles.name, { color: c.text }]}>{address.label}</Text>
                        <Text numberOfLines={1} style={[styles.line, { color: c.muted }]}>{line}</Text>
                      </View>
                      <View style={[styles.radio, { borderColor: selected ? ok : c.muted, backgroundColor: selected ? ok : 'transparent' }]}>
                        {selected ? <SymbolView name={{ ios: 'checkmark', android: 'check', web: 'check' }} size={15} tintColor={okInk} /> : null}
                      </View>
                    </Pressable>
                    <Pressable onPress={() => onEdit(address.id)} accessibilityRole="button" accessibilityLabel={`تعديل ${address.label}`} style={[styles.edit, { backgroundColor: c.raised, borderColor: c.border }]}>
                      <SymbolView name={{ ios: 'pencil', android: 'edit', web: 'edit' }} size={18} tintColor={c.text} />
                    </Pressable>
                  </View>
                );
              })}
            </ScrollView>
            {full ? <Text style={[styles.limit, { color: c.muted }]}>وصلت للحد: {MAX_ADDRESSES} عناوين. احذف عنوان لتضيف غيرو.</Text>
              : <Pressable onPress={onAdd} accessibilityRole="button" style={[styles.add, { borderColor: c.border }]}>
                <SymbolView name={{ ios: 'plus', android: 'add', web: 'add' }} size={20} tintColor={c.text} />
                <Text style={[styles.addText, { color: c.text }]}>إضافة عنوان جديد</Text>
              </Pressable>}
          </Pressable>
        </Animated.View>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' },
  sheet: { width: '100%', maxWidth: 520, alignSelf: 'center', borderTopLeftRadius: 26, borderTopRightRadius: 26, borderWidth: 1, borderBottomWidth: 0, paddingHorizontal: 16, paddingTop: 10 },
  grip: { alignSelf: 'center', width: 42, height: 5, borderRadius: 3, marginBottom: 12 },
  title: { fontSize: 19, fontWeight: '900', textAlign: 'right', writingDirection: 'rtl', marginBottom: 12 },
  list: { flexGrow: 0, maxHeight: 380 },
  listInner: { gap: 9 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, direction: 'rtl' },
  card: { flex: 1, minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 9, borderRadius: 16, borderWidth: 1 },
  icon: { width: 38, height: 38, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  copy: { flex: 1, minWidth: 0 },
  name: { fontSize: 15, fontWeight: '900', textAlign: 'right', writingDirection: 'rtl' },
  line: { fontSize: 12, marginTop: 2, textAlign: 'right', writingDirection: 'rtl' },
  radio: { width: 24, height: 24, borderRadius: 12, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  edit: { width: 44, height: 44, borderRadius: 13, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  add: { minHeight: 52, marginTop: 12, borderRadius: 16, borderWidth: 1.5, borderStyle: 'dashed', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  addText: { fontSize: 15, fontWeight: '800' },
  limit: { marginTop: 12, fontSize: 12.5, textAlign: 'center', writingDirection: 'rtl', lineHeight: 20 },
});
