import { useEffect, useRef, useState } from 'react';
import { Linking, View } from 'react-native';
import { AppText as Text } from '@/components/AppText';
import { Pressable } from '@/components/PressableFeedback';
import { loadSupportContact, ltrPhone, whatsappUrl } from '@/lib/support-contact';

type Palette = { text: string; muted: string; surface: string; border: string };

/**
 * Under the order form on the customer's home page, for people who would rather talk than type: a voice
 * note on WhatsApp, or a phone call. Both reach the administration's numbers (public.app_settings).
 * WhatsApp opens with an empty message on purpose: a filled one puts the send arrow where its microphone is.
 * The block sets its own reading direction, so the first button is on the right on every phone.
 */
export function OrderByVoice({ palette }: { palette: Palette }) {
  // The number is shown when the phone could not open the link, so the person can still dial it.
  const [failedNumber, setFailedNumber] = useState<string | null>(null);
  const busy = useRef(false);
  // The numbers are asked for a few seconds after the page shows, away from the busy moment the app opens,
  // so a tap finds them ready. A tap before that asks for them itself and waits a second at most.
  useEffect(() => {
    const timer = setTimeout(() => void loadSupportContact(), 4000);
    return () => clearTimeout(timer);
  }, []);
  const open = async (kind: 'whatsapp' | 'phone') => {
    if (busy.current) return;
    busy.current = true;
    setFailedNumber(null);
    const contact = await loadSupportContact();
    const number = kind === 'whatsapp' ? contact.whatsapp ?? contact.phone : contact.phone ?? contact.whatsapp;
    try {
      if (number) await Linking.openURL(kind === 'whatsapp' ? whatsappUrl(number) : `tel:${number}`);
    } catch {
      setFailedNumber(number);
    } finally {
      busy.current = false;
    }
  };
  // One short word or two each, so the pair stays small under the send button and fits a narrow phone
  // (320 wide) with room to spare: «تسجيل واتساب» was cut short there.
  const button = { flex: 1, minWidth: 0, height: 44, borderRadius: 14, borderWidth: 1, backgroundColor: palette.surface, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 2, paddingHorizontal: 6 } as const;
  // The words sit in the exact middle of the button: the round badge leads, and an empty box of the same
  // width closes the row, so the words between them are centred on the button itself.
  const badge = { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center' } as const;
  const title = { color: palette.text, fontSize: 13.5, fontWeight: '900', textAlign: 'center', flex: 1, minWidth: 0 } as const;
  return <View style={{ direction: 'rtl', marginTop: 14, marginBottom: 18, gap: 8 }}>
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <View style={{ flex: 1, height: 1, backgroundColor: palette.border }} />
      <Text style={{ color: palette.muted, fontSize: 12.5, fontWeight: '800' }}>ما بدك تكتب؟ ابعت تسجيل أو اتصل</Text>
      <View style={{ flex: 1, height: 1, backgroundColor: palette.border }} />
    </View>
    <View style={{ flexDirection: 'row', gap: 9 }}>
      <Pressable onPress={() => void open('whatsapp')} accessibilityRole="button" accessibilityLabel="ابعت طلبك تسجيل صوتي عالواتساب" style={[button, { borderColor: 'rgba(37,211,102,0.55)' }]}>
        <View style={[badge, { backgroundColor: '#25D366' }]}><Text style={{ fontSize: 13 }}>🎤</Text></View>
        <Text numberOfLines={1} style={title}>واتساب</Text>
        <View style={{ width: 24 }} />
      </Pressable>
      <Pressable onPress={() => void open('phone')} accessibilityRole="button" accessibilityLabel="اتصل فينا واحكيلنا طلبك" style={[button, { borderColor: palette.border }]}>
        <View style={[badge, { backgroundColor: '#B7FF30' }]}><Text style={{ fontSize: 13 }}>📞</Text></View>
        <Text numberOfLines={1} style={title}>اتصل فينا</Text>
        <View style={{ width: 24 }} />
      </Pressable>
    </View>
    {failedNumber ? <Text accessibilityLiveRegion="polite" style={{ color: palette.muted, fontSize: 12.5, textAlign: 'center' }}>ما انفتح من هون. رقمنا: {ltrPhone(failedNumber)}</Text> : null}
  </View>;
}
