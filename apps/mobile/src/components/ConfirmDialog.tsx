import { useEffect, useState } from 'react';
import { Alert, Platform, View } from 'react-native';
import { Modal } from '@/components/TrackedModal';
import { Pressable } from '@/components/PressableFeedback';
import { AppText as Text } from '@/components/AppText';

// One confirmation dialog in LABBAYK's own look, used instead of the system Alert (which is grey and ignores the app's design).
// confirmDialog() answers a promise, so call sites read `if (await confirmDialog(...))`. <ConfirmHost /> is mounted once in the root layout.

type Theme = 'dark' | 'light';
type Request = { title: string; message: string; confirmLabel: string; cancelLabel: string; danger: boolean; theme: Theme; resolve: (ok: boolean) => void };
export type ConfirmOptions = { cancelLabel?: string; danger?: boolean; theme?: Theme };

const palettes = {
  dark: { text: '#FFFFFF', muted: '#A9B9B0', raised: '#25382E', border: '#30443A', sheet: '#18241F', scrim: 'rgba(5,12,8,0.7)' },
  light: { text: '#20241F', muted: '#5D645B', raised: '#EFF5E8', border: '#DCE4D8', sheet: '#FFFFFF', scrim: 'rgba(20,30,24,0.45)' },
};
const LIME = '#B7FF30'; const INK = '#0B1411'; const DANGER = '#FF6B6B';

let listener: ((request: Request | null) => void) | null = null;
let queue: Request[] = [];
let current: Request | null = null;
const show = (request: Request | null) => { current = request; listener?.(request); };
const next = () => show(queue.shift() ?? null);
// The app's current theme, so dialogs opened without an explicit theme match the screen behind them.
let appTheme: Theme = 'dark';
export function setConfirmTheme(theme: Theme) { appTheme = theme; }

export function confirmDialog(title: string, message: string, confirmLabel: string, options: ConfirmOptions = {}): Promise<boolean> {
  // On iPhone a dialog of ours cannot open over another open sheet (deleting an item from its sheet): nothing shows and
  // the screen stops answering. The system alert opens over anything.
  if (Platform.OS === 'ios') {
    return new Promise((resolve) => {
      Alert.alert(title, message, [
        { text: options.cancelLabel ?? 'رجوع', style: 'cancel', onPress: () => resolve(false) },
        { text: confirmLabel, style: options.danger ? 'destructive' : 'default', onPress: () => resolve(true) },
      ], { cancelable: false });
    });
  }
  return new Promise((resolve) => {
    const request: Request = { title, message, confirmLabel, cancelLabel: options.cancelLabel ?? 'رجوع', danger: options.danger ?? false, theme: options.theme ?? appTheme, resolve };
    if (current) queue.push(request); else show(request);
  });
}

export function ConfirmHost() {
  const [request, setRequest] = useState<Request | null>(current);
  useEffect(() => { listener = setRequest; return () => { if (listener === setRequest) listener = null; }; }, []);
  if (!request) return null;
  const p = palettes[request.theme];
  const answer = (ok: boolean) => { request.resolve(ok); next(); };
  return <Modal transparent animationType="fade" statusBarTranslucent onRequestClose={() => answer(false)}>
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: p.scrim }}>
      <Pressable accessibilityLabel="إغلاق" onPress={() => answer(false)} style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0 }} />
      <View accessibilityViewIsModal style={{ direction: 'rtl', width: '100%', maxWidth: 420, padding: 20, borderRadius: 24, borderWidth: 1, borderColor: p.border, backgroundColor: p.sheet, gap: 8 }}>
        <Text accessibilityRole="header" style={{ color: p.text, fontSize: 18, fontWeight: '900', textAlign: 'right' }}>{request.title}</Text>
        <Text style={{ color: p.muted, fontSize: 13.5, lineHeight: 22, textAlign: 'right' }}>{request.message}</Text>
        <View style={{ flexDirection: 'row', gap: 10, marginTop: 10 }}>
          <Pressable onPress={() => answer(true)} accessibilityRole="button" style={{ flex: 1.8, height: 48, borderRadius: 14, paddingHorizontal: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: request.danger ? DANGER : LIME }}><Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} style={{ color: INK, fontSize: 15, fontWeight: '900', textAlign: 'center' }}>{request.confirmLabel}</Text></Pressable>
          <Pressable onPress={() => answer(false)} accessibilityRole="button" style={{ flex: 1, height: 48, borderRadius: 14, paddingHorizontal: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: p.raised }}><Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} style={{ color: p.text, fontSize: 14.5, fontWeight: '800', textAlign: 'center' }}>{request.cancelLabel}</Text></Pressable>
        </View>
      </View>
    </View>
  </Modal>;
}
