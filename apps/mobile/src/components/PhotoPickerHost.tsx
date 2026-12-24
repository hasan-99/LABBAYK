import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Modal } from '@/components/TrackedModal';
import { SymbolView, type AndroidSymbol, type SFSymbol } from 'expo-symbols';
import { AppText as Text } from '@/components/AppText';
import { registerPhotoPickerPresenter, settlePhotoSource, type PhotoSource } from '@/lib/photo-picker';

/** Branded source chooser shared by customer, store-owner, and admin photo uploads. */
export function PhotoPickerHost({ theme }: { theme: 'dark' | 'light' }) {
  const [visible, setVisible] = useState(false);
  const p = theme === 'dark'
    ? { sheet: '#18241F', surface: '#121D16', raised: '#25382E', border: '#30443A', text: '#FFFFFF', muted: '#A9B9B0', accent: '#B7FF30', ink: '#0B1411', scrim: 'rgba(5,12,8,0.72)' }
    : { sheet: '#FFFFFF', surface: '#F8FBF5', raised: '#EFF5E8', border: '#DCE4D8', text: '#20241F', muted: '#5D645B', accent: '#287A55', ink: '#FFFFFF', scrim: 'rgba(20,30,24,0.48)' };

  useEffect(() => registerPhotoPickerPresenter(() => setVisible(true)), []);

  const finish = (source: PhotoSource | null) => {
    setVisible(false);
    settlePhotoSource(source);
  };
  const option = (source: PhotoSource, title: string, detail: string, ios: SFSymbol, android: AndroidSymbol) => (
    <Pressable key={source} onPress={() => finish(source)} accessibilityRole="button" accessibilityLabel={title}
      style={{ minHeight: 70, paddingHorizontal: 13, borderRadius: 16, borderWidth: 1, borderColor: p.border, backgroundColor: p.surface, flexDirection: 'row-reverse', alignItems: 'center', gap: 12 }}>
      <View style={{ width: 42, height: 42, borderRadius: 14, backgroundColor: p.raised, alignItems: 'center', justifyContent: 'center' }}>
        <SymbolView name={{ ios, android, web: android }} tintColor={p.accent} size={21} />
      </View>
      <View style={{ flex: 1, alignItems: 'flex-start', gap: 3 }}>
        <Text style={{ color: p.text, fontSize: 14.5, fontWeight: '900', textAlign: 'right' }}>{title}</Text>
        <Text style={{ color: p.muted, fontSize: 11.5, textAlign: 'right' }}>{detail}</Text>
      </View>
      <SymbolView name={{ ios: 'chevron.left', android: 'chevron_left', web: 'chevron_left' }} tintColor={p.muted} size={17} />
    </Pressable>
  );

  return <Modal visible={visible} transparent animationType="slide" statusBarTranslucent navigationBarTranslucent onRequestClose={() => finish(null)}>
    <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: p.scrim }}>
      <Pressable onPress={() => finish(null)} accessibilityRole="button" accessibilityLabel="إغلاق" style={StyleSheet.absoluteFill} />
      <View accessibilityViewIsModal style={{ backgroundColor: p.sheet, borderTopLeftRadius: 28, borderTopRightRadius: 28, borderWidth: 1, borderColor: p.border, paddingHorizontal: 18, paddingTop: 12, paddingBottom: 26, gap: 10 }}>
        <View style={{ width: 44, height: 5, borderRadius: 3, backgroundColor: p.border, alignSelf: 'center', marginBottom: 4 }} />
        <View style={{ flexDirection: 'row-reverse', alignItems: 'center', gap: 11, marginBottom: 2 }}>
          <View style={{ width: 42, height: 42, borderRadius: 14, backgroundColor: p.accent, alignItems: 'center', justifyContent: 'center' }}>
            <SymbolView name={{ ios: 'camera.fill', android: 'photo_camera', web: 'photo_camera' }} tintColor={p.ink} size={21} />
          </View>
          <View style={{ flex: 1, alignItems: 'flex-start', gap: 2 }}>
            <Text accessibilityRole="header" style={{ color: p.text, fontSize: 19, fontWeight: '900', textAlign: 'right' }}>إضافة صورة</Text>
            <Text style={{ color: p.muted, fontSize: 12.5, textAlign: 'right' }}>كيف بتحب تضيف الصورة؟</Text>
          </View>
        </View>
        {option('library', 'اختيار من المعرض', 'اختار صورة محفوظة على جهازك', 'photo.on.rectangle', 'photo_library')}
        {option('camera', 'التقاط صورة بالكاميرا', 'صوّر صورة جديدة مباشرة', 'camera.fill', 'photo_camera')}
        <Pressable onPress={() => finish(null)} accessibilityRole="button" style={{ minHeight: 46, borderRadius: 14, alignItems: 'center', justifyContent: 'center', marginTop: 1 }}>
          <Text style={{ color: p.muted, fontSize: 13.5, fontWeight: '800' }}>إلغاء</Text>
        </Pressable>
      </View>
    </View>
  </Modal>;
}
