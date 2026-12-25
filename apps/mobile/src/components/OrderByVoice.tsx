import { useState } from 'react';
import { Linking, View } from 'react-native';
import { AppText as Text } from '@/components/AppText';
import { Pressable } from '@/components/PressableFeedback';
import { ltrPhone, useSupportContact, whatsappUrl } from '@/lib/support-contact';

type Palette = { text: string; muted: string; surface: string; border: string };

/**
 * Under the order form on the customer's home page, for people who would rather talk than type: a voice
 * note on WhatsApp, or a phone call. Both reach the administration's numbers (public.app_settings).
 * WhatsApp opens with an empty message on purpose: a filled one puts the send arrow where its microphone is.
 * The block sets its own reading direction, so the first button is on the right on every phone.
 */
export function OrderByVoice({ palette }: { palette: Palette }) {
  const support = useSupportContact();
  // The number is shown when the phone could not open the link, so the person can still dial it.
  const [failedNumber, setFailedNumber] = useState<string | null>(null);
  if (!support.whatsapp && !support.phone) return null;
  const open = (url: string, number: string) => { setFailedNumber(null); Linking.openURL(url).catch(() => setFailedNumber(number)); };
  // The sign sits above its words: side by side they were cut short on narrow phones (320 to 360 wide).
  const button = { flex: 1, minWidth: 0, borderRadius: 16, borderWidth: 1, backgroundColor: palette.surface, alignItems: 'center', gap: 6, paddingVertical: 11, paddingHorizontal: 6 } as const;
  const badge = { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' } as const;
  const title = { color: palette.text, fontSize: 14.5, fontWeight: '900', textAlign: 'center' } as const;
  const detail = { color: palette.muted, fontSize: 11.5, textAlign: 'center', marginTop: 1 } as const;
  return <View style={{ direction: 'rtl', marginTop: 16, marginBottom: 18, gap: 10 }}>
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <View style={{ flex: 1, height: 1, backgroundColor: palette.border }} />
      <Text style={{ color: palette.muted, fontSize: 12.5, fontWeight: '800' }}>ما بدك تكتب؟ اطلب بصوتك</Text>
      <View style={{ flex: 1, height: 1, backgroundColor: palette.border }} />
    </View>
    <View style={{ flexDirection: 'row', gap: 9 }}>
      {support.whatsapp ? <Pressable onPress={() => open(whatsappUrl(support.whatsapp as string), support.whatsapp as string)} accessibilityRole="button" accessibilityLabel="ابعت طلبك تسجيل صوتي عالواتساب" style={[button, { borderColor: 'rgba(37,211,102,0.55)' }]}>
        <View style={[badge, { backgroundColor: '#25D366' }]}><Text style={{ fontSize: 19 }}>🎤</Text></View>
        <View style={{ alignSelf: 'stretch' }}><Text numberOfLines={1} style={title}>تسجيل صوتي</Text><Text numberOfLines={1} style={detail}>ابعتو عالواتساب</Text></View>
      </Pressable> : null}
      {support.phone ? <Pressable onPress={() => open(`tel:${support.phone}`, support.phone as string)} accessibilityRole="button" accessibilityLabel="اتصل فينا واحكيلنا طلبك" style={[button, { borderColor: palette.border }]}>
        <View style={[badge, { backgroundColor: '#B7FF30' }]}><Text style={{ fontSize: 19 }}>📞</Text></View>
        <View style={{ alignSelf: 'stretch' }}><Text numberOfLines={1} style={title}>اتصل فينا</Text><Text numberOfLines={1} style={detail}>واحكيلنا طلبك</Text></View>
      </Pressable> : null}
    </View>
    {failedNumber ? <Text accessibilityLiveRegion="polite" style={{ color: palette.muted, fontSize: 12.5, textAlign: 'center' }}>ما انفتح من هون. رقمنا: {ltrPhone(failedNumber)}</Text> : null}
  </View>;
}
