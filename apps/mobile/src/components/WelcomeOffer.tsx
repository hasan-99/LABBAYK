import { useEffect, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Platform, View } from 'react-native';
import { Modal } from '@/components/TrackedModal';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Image } from 'expo-image';
import { AppText as Text } from '@/components/AppText';
import { Pressable } from '@/components/PressableFeedback';

const LIME = '#B7FF30';
const INK = '#0B1411';
const CARD = '#10241A';

/** The welcome offer as the signed-in customer sees it: how many free deliveries are left. */
export type WelcomeOffer = { enabled: boolean; total: number; remaining: number; orderIds: string[]; startedAt?: string; giftId?: string };

/** A delivery fee that is covered in full. Both delivery gifts cover the fee: points stop at 40%. */
export const isFreeDelivery = (feeMinor: number | null | undefined, discountMinor: number | null | undefined) =>
  (feeMinor ?? 0) > 0 && (discountMinor ?? 0) >= (feeMinor ?? 0);

/** «توصيلة وحدة» / «توصيلتين» / «3 توصيلات». */
export const deliveriesLabel = (count: number) => count === 1 ? 'توصيلة وحدة' : count === 2 ? 'توصيلتين' : `${count} توصيلات`;

/** «طلب» / «طلبين» / «3 طلبات». */
export const ordersLabel = (count: number) => count === 1 ? 'طلب' : count === 2 ? 'طلبين' : `${count} طلبات`;

const seenKey = (userId: string, startedAt?: string) => `labbayk:welcome-offer-seen:v2:${userId}:${startedAt ?? "unknown"}`;

/** Whether this customer already saw the welcome pop-up on this device. */
export async function wasWelcomeOfferSeen(userId: string, startedAt?: string) {
  try {
    if (Platform.OS === 'web') return globalThis.localStorage?.getItem(seenKey(userId, startedAt)) === '1';
    return (await AsyncStorage.getItem(seenKey(userId, startedAt))) === '1';
  } catch {
    return false;
  }
}

export function markWelcomeOfferSeen(userId: string, startedAt?: string) {
  try {
    if (Platform.OS === 'web') globalThis.localStorage?.setItem(seenKey(userId, startedAt), '1');
    else void AsyncStorage.setItem(seenKey(userId, startedAt), '1').catch(() => {});
  } catch {
    // Not being able to remember only means the pop-up may show once more.
  }
}

function useReduceMotion() {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    let live = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((value) => { if (live) setReduce(value); }).catch(() => {});
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduce);
    return () => { live = false; subscription.remove(); };
  }, []);
  return reduce;
}

/** One ticket of the row under the headline: lime while it can still be used, faded once used. */
function Ticket({ index, used }: { index: number; used: boolean }) {
  return <View accessibilityElementsHidden importantForAccessibility="no" style={{ flex: 1, maxWidth: 74, minHeight: 62, borderRadius: 14, borderWidth: 1.5, borderStyle: 'dashed', borderColor: used ? 'rgba(183,255,48,0.28)' : LIME, backgroundColor: used ? 'transparent' : 'rgba(183,255,48,0.12)', alignItems: 'center', justifyContent: 'center', gap: 1, opacity: used ? 0.55 : 1 }}>
    <Text style={{ color: LIME, fontSize: 20, fontWeight: '900' }}>{used ? '✓' : index}</Text>
    <Text style={{ color: used ? '#A9B9B0' : '#FFFFFF', fontSize: 10.5, fontWeight: '800' }}>{used ? 'انستعملت' : 'ببلاش'}</Text>
  </View>;
}

/** The welcome pop-up: the first orders are delivered for free. Opens once, and again from the home strip. */
export function WelcomeOfferModal({ offer, visible, onStart, onClose }: { offer: WelcomeOffer | null; visible: boolean; onStart: () => void; onClose: () => void }) {
  const reduce = useReduceMotion();
  const [pop] = useState(() => new Animated.Value(0));
  const shown = visible && !!offer && offer.enabled && offer.remaining > 0;
  useEffect(() => {
    if (!shown) return;
    pop.setValue(reduce ? 1 : 0);
    if (!reduce) Animated.timing(pop, { toValue: 1, duration: 380, easing: Easing.out(Easing.back(1.4)), useNativeDriver: true }).start();
  }, [shown, reduce, pop]);
  if (!shown || !offer) return null;
  const { total, remaining } = offer;
  const fresh = remaining >= total;
  const headline = offer.giftId ? 'توصيلة وحدة ببلاش!' : remaining === 1 ? 'توصيلة ببلاش!' : remaining === 2 ? 'توصيلتين ببلاش!' : 'توصيلات ببلاش!';
  return <Modal visible transparent statusBarTranslucent navigationBarTranslucent animationType="fade" onRequestClose={onClose}>
    <View style={{ flex: 1, backgroundColor: 'rgba(4,10,7,0.82)', alignItems: 'center', justifyContent: 'center', padding: 22 }}>
      <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="إغلاق العرض" style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }} />
      <Animated.View accessibilityViewIsModal style={{ width: '100%', maxWidth: 350, opacity: pop, transform: [{ scale: pop.interpolate({ inputRange: [0, 1], outputRange: [0.86, 1] }) }] }}>
        <View style={{ marginTop: 56, backgroundColor: CARD, borderRadius: 30, borderWidth: 1.5, borderColor: 'rgba(183,255,48,0.5)', paddingHorizontal: 20, paddingTop: 68, paddingBottom: 18, alignItems: 'center', shadowColor: LIME, shadowOpacity: 0.35, shadowRadius: 30, shadowOffset: { width: 0, height: 0 }, elevation: 14 }}>
          <Text style={{ color: '#A9B9B0', fontSize: 12.5, fontWeight: '800', textAlign: 'center' }}>{offer.giftId ? 'وصلك عرض من فريق لَبّيك 🎁' : 'هدية الترحيب من لَبّيك'}</Text>
          <Text accessibilityLabel={`${deliveriesLabel(remaining)} ببلاش`} style={{ color: LIME, fontSize: 84, lineHeight: 92, fontWeight: '900', textAlign: 'center', marginTop: 2 }}>{remaining}</Text>
          <Text accessibilityElementsHidden importantForAccessibility="no" style={{ color: '#FFFFFF', fontSize: 26, lineHeight: 34, fontWeight: '900', textAlign: 'center' }}>{headline}</Text>
          <Text style={{ color: '#D5E0D9', fontSize: 14, lineHeight: 23, textAlign: 'center', marginTop: 8 }}>{offer.giftId ? 'أول طلب بتبعتو من هلّق، توصيله علينا.' : fresh ? `أول ${ordersLabel(total)} إلك، التوصيل علينا.` : `باقيلك ${deliveriesLabel(remaining)} من هدية أول ${ordersLabel(total)}.`}{'\n'}بتدفع حق الأغراض بس.</Text>
          <View style={{ direction: 'rtl', flexDirection: 'row', justifyContent: 'center', gap: 8, alignSelf: 'stretch', marginTop: 16 }}>
            {Array.from({ length: total }, (_, index) => <Ticket key={index} index={index + 1} used={index < total - remaining} />)}
          </View>
          <Pressable onPress={onStart} accessibilityRole="button" accessibilityLabel="يلا نطلب" style={{ alignSelf: 'stretch', minHeight: 54, borderRadius: 18, backgroundColor: LIME, alignItems: 'center', justifyContent: 'center', marginTop: 18 }}>
            <Text style={{ color: INK, fontSize: 17, fontWeight: '900' }}>يلا نطلب</Text>
          </Pressable>
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="بعدين" hitSlop={8} style={{ minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 18, marginTop: 4 }}>
            <Text style={{ color: '#A9B9B0', fontSize: 14, fontWeight: '800' }}>بعدين</Text>
          </Pressable>
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="إغلاق" hitSlop={10} style={{ position: 'absolute', top: 12, left: 12, width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.08)' }}>
            <Text style={{ color: '#FFFFFF', fontSize: 18, lineHeight: 22, fontWeight: '800' }}>×</Text>
          </Pressable>
        </View>
        <View pointerEvents="none" style={{ position: 'absolute', top: 0, alignSelf: 'center', width: 116, height: 116, borderRadius: 58, borderWidth: 4, borderColor: LIME, backgroundColor: LIME, overflow: 'hidden' }}>
          <Image source={require('../../assets/images/onboarding-hero-rider.jpg')} style={{ width: '100%', height: '100%' }} contentFit="cover" accessibilityLabel="سائق لَبّيك" />
        </View>
      </Animated.View>
    </View>
  </Modal>;
}

/** The reminder on the home page while free deliveries are left. Tapping it opens the pop-up again. */
export function WelcomeOfferStrip({ offer, light, onPress }: { offer: WelcomeOffer | null; light: boolean; onPress: () => void }) {
  if (!offer || !offer.enabled || offer.remaining <= 0) return null;
  const ink = light ? '#2F4A0B' : LIME;
  return <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`باقيلك ${deliveriesLabel(offer.remaining)} ببلاش`} accessibilityHint="يفتح تفاصيل هدية التوصيل" style={{ direction: 'rtl', flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 54, paddingHorizontal: 12, paddingVertical: 9, marginBottom: 10, borderRadius: 18, borderWidth: 1.5, borderStyle: 'dashed', borderColor: light ? '#6E9A1F' : LIME, backgroundColor: light ? 'rgba(183,255,48,0.3)' : 'rgba(183,255,48,0.09)' }}>
    <View style={{ width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: LIME }}><Text style={{ color: INK, fontSize: 18, fontWeight: '900' }}>{offer.remaining}</Text></View>
    <View style={{ flex: 1, minWidth: 0 }}>
      <Text style={{ color: ink, fontSize: 14.5, fontWeight: '900', textAlign: 'right', writingDirection: 'rtl' }}>باقيلك {deliveriesLabel(offer.remaining)} ببلاش</Text>
      <Text style={{ color: light ? '#3F5A2A' : '#A9B9B0', fontSize: 12, textAlign: 'right', writingDirection: 'rtl', marginTop: 1 }}>{offer.giftId ? 'هدية من فريق لَبّيك لطلبك الجاي' : <>هدية أول {ordersLabel(offer.total)} · بتدفع حق الأغراض بس</>}</Text>
    </View>
    <Text accessibilityElementsHidden importantForAccessibility="no" style={{ color: ink, fontSize: 18, fontWeight: '900', writingDirection: 'ltr' }}>‹</Text>
  </Pressable>;
}
