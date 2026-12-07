import { useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Modal, Pressable, ScrollView, View, useWindowDimensions, type GestureResponderEvent } from 'react-native';
import { Image } from 'expo-image';
import { SymbolView, type AndroidSymbol, type SFSymbol } from 'expo-symbols';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppText as Text } from '@/components/AppText';
import { onboardingSlides, swipeTarget, type OnboardingArt, type OnboardingRole } from '@/lib/app-growth';

// The intro shown once per role on this device (and again from «كيفية استخدام التطبيق»).
// Mount it only while it should show: each mount starts from the first page.
// The root sets direction: 'rtl' so rows run right-to-left even before Android's forced RTL has
// taken effect (it needs one app restart after install), and text uses the natural Arabic alignment.

type Palette = { bg: string; surface: string; raised: string; border: string; text: string; muted: string; accent: string; glow: string };
const palettes: Record<'dark' | 'light', Palette> = {
  dark: { bg: '#0B1411', surface: '#142119', raised: '#17251C', border: '#2C4034', text: '#F3F7F3', muted: '#A9B9B0', accent: '#52D5A0', glow: 'rgba(183,255,48,0.16)' },
  light: { bg: '#F5F7F2', surface: '#FFFFFF', raised: '#EFF5E8', border: '#DCE4D8', text: '#20241F', muted: '#5D645B', accent: '#287A55', glow: 'rgba(122,170,20,0.16)' },
};
const LIME = '#B7FF30';
const INK = '#0B1411';

function Sym({ ios, android, size = 20, color }: { ios: string; android: AndroidSymbol; size?: number; color: string }) {
  return <SymbolView name={{ ios: ios as SFSymbol, android, web: android }} tintColor={color} size={size} />;
}

function useReduceMotion() {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    let active = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((value) => { if (active) setReduce(value); }).catch(() => undefined);
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduce);
    return () => { active = false; sub.remove(); };
  }, []);
  return reduce;
}

// ---------- Illustrations (built from app UI pieces and the existing brand artwork) ----------
function Chip({ label, p, strong = false }: { label: string; p: Palette; strong?: boolean }) {
  return <View style={{ alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, backgroundColor: strong ? LIME : p.raised, borderWidth: 1, borderColor: strong ? LIME : p.border }}>
    <Text style={{ color: strong ? INK : p.text, fontSize: 11.5, fontWeight: '800' }}>{label}</Text>
  </View>;
}

function MockCard({ p, children, width }: { p: Palette; children: React.ReactNode; width: number }) {
  return <View style={{ width, padding: 14, gap: 10, borderRadius: 22, backgroundColor: p.surface, borderWidth: 1, borderColor: p.border, shadowColor: '#000', shadowOpacity: 0.18, shadowRadius: 18, shadowOffset: { width: 0, height: 10 }, elevation: 6 }}>{children}</View>;
}

function Art({ art, p, size, float }: { art: OnboardingArt; p: Palette; size: number; float: Animated.Value }) {
  const lift = float.interpolate({ inputRange: [0, 1], outputRange: [0, -8] });
  const cardWidth = 300;
  const glow = <View pointerEvents="none" style={{ position: 'absolute', width: size, height: size, borderRadius: size / 2, backgroundColor: p.glow }} />;
  let content: React.ReactNode;
  if (art === 'welcome' || art === 'driver-welcome') {
    const customer = art === 'welcome';
    content = <View style={{ alignItems: 'center' }}>
      <View style={{ width: size * 0.86, height: size * 0.86 * (customer ? 1.13 : 0.62), borderRadius: 30, overflow: 'hidden', borderWidth: 3, borderColor: LIME, backgroundColor: '#FFFFFF' }}>
        <Image source={customer ? require('../../assets/images/onboarding-hero-rider.jpg') : require('../../assets/images/onboarding-rider.jpg')} style={{ width: '100%', height: '100%' }} contentFit={customer ? 'cover' : 'contain'} transition={160} accessibilityIgnoresInvertColors accessible={false} />
      </View>
      <View style={{ marginTop: -18, flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, backgroundColor: INK, borderWidth: 1.5, borderColor: LIME }}>
        <Sym ios="bolt.fill" android="bolt" size={15} color={LIME} />
        <Text style={{ color: '#F3F7F3', fontSize: 13, fontWeight: '900' }}>{customer ? 'اطلب، والباقي علينا.' : 'فريق توصيل لَبّيك'}</Text>
      </View>
    </View>;
  } else if (art === 'request') {
    content = <MockCard p={p} width={cardWidth}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9 }}>
        <View style={{ width: 36, height: 36, borderRadius: 12, backgroundColor: LIME, alignItems: 'center', justifyContent: 'center' }}><Sym ios="bag.fill" android="shopping_bag" size={19} color={INK} /></View>
        <Text style={{ color: p.text, fontSize: 14, fontWeight: '900', flex: 1 }}>شو بدك نجيبلك؟</Text>
      </View>
      <View style={{ padding: 11, borderRadius: 14, backgroundColor: p.raised, borderWidth: 1, borderColor: p.border, gap: 4 }}>
        <Text style={{ color: p.text, fontSize: 13, lineHeight: 21 }}>ربطة خبز، كيلو بندورة، وعلبة لبنة 🛒</Text>
        <Text style={{ color: p.muted, fontSize: 11.5 }}>السائق يشتري المطلوب من أقرب محل</Text>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        {[0, 1, 2].map((i) => <View key={i} style={{ width: 42, height: 42, borderRadius: 12, backgroundColor: p.raised, borderWidth: 1, borderColor: p.border, borderStyle: i === 2 ? 'dashed' : 'solid', alignItems: 'center', justifyContent: 'center' }}><Sym ios={i === 2 ? 'plus' : 'photo.fill'} android={i === 2 ? 'add_a_photo' : 'image'} size={18} color={i === 2 ? p.muted : p.accent} /></View>)}
        <View style={{ flex: 1 }} />
        <Chip label="مستعجل ⚡" p={p} strong />
      </View>
    </MockCard>;
  } else if (art === 'address') {
    content = <MockCard p={p} width={cardWidth}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <View style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: p.raised, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: p.border }}><Sym ios="mappin.and.ellipse" android="location_on" size={24} color={p.accent} /></View>
        <View style={{ flex: 1 }}>
          <Text style={{ color: p.muted, fontSize: 11 }}>التوصيل إلى</Text>
          <Text style={{ color: p.text, fontSize: 15, fontWeight: '900' }}>البيت · المزة</Text>
        </View>
        <Chip label="محفوظ" p={p} />
      </View>
      <View style={{ height: 1, backgroundColor: p.border }} />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Sym ios="phone.fill" android="call" size={16} color={p.muted} />
        <Text style={{ color: p.muted, fontSize: 12.5 }}>رقم التواصل مع السائق</Text>
      </View>
      <View style={{ minHeight: 44, borderRadius: 14, backgroundColor: LIME, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
        <Text style={{ color: INK, fontSize: 14, fontWeight: '900' }}>إرسال الطلب</Text>
        <Sym ios="paperplane.fill" android="send" size={16} color={INK} />
      </View>
    </MockCard>;
  } else if (art === 'track') {
    const steps = ['قبل السائق الطلب', 'عم نجهز طلبك', 'بالطريق لعندك', 'تم التوصيل'];
    content = <MockCard p={p} width={cardWidth}>
      {steps.map((step, i) => <View key={step} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <View style={{ alignItems: 'center' }}>
          <View style={{ width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: i < 2 ? LIME : i === 2 ? p.raised : p.raised, borderWidth: i === 2 ? 2 : 1, borderColor: i <= 2 ? LIME : p.border }}>
            {i < 2 ? <Sym ios="checkmark" android="check" size={15} color={INK} /> : i === 2 ? <Sym ios="scooter" android="two_wheeler" size={14} color={p.accent} /> : null}
          </View>
        </View>
        <Text style={{ flex: 1, color: i <= 2 ? p.text : p.muted, fontSize: 13.5, fontWeight: i === 2 ? '900' : '700' }}>{step}</Text>
        {i === 2 ? <Chip label="الآن" p={p} strong /> : null}
      </View>)}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, borderRadius: 14, backgroundColor: p.raised }}>
        <Sym ios="bell.badge.fill" android="notifications_active" size={17} color={p.accent} />
        <Text style={{ flex: 1, color: p.text, fontSize: 12 }}>طلبك بالطريق لعندك</Text>
      </View>
    </MockCard>;
  } else if (art === 'offers') {
    content = <MockCard p={p} width={cardWidth}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <View style={{ width: 40, height: 40, borderRadius: 13, backgroundColor: LIME, alignItems: 'center', justifyContent: 'center' }}><Sym ios="bolt.fill" android="bolt" size={21} color={INK} /></View>
        <View style={{ flex: 1 }}><Text style={{ color: p.text, fontSize: 14.5, fontWeight: '900' }}>عرض توصيل جديد</Text><Text style={{ color: p.muted, fontSize: 11.5 }}>المزة · دمشق</Text></View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 9, paddingVertical: 5, borderRadius: 999, borderWidth: 1, borderColor: p.border }}><Sym ios="timer" android="timer" size={13} color={p.muted} /><Text style={{ color: p.muted, fontSize: 11.5, fontWeight: '800' }}>وقت محدود</Text></View>
      </View>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <View style={{ flex: 1, minHeight: 42, borderRadius: 13, backgroundColor: LIME, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: INK, fontSize: 13.5, fontWeight: '900' }}>قبول</Text></View>
        <View style={{ flex: 1, minHeight: 42, borderRadius: 13, borderWidth: 1, borderColor: p.border, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: p.muted, fontSize: 13.5, fontWeight: '800' }}>اعتذار</Text></View>
      </View>
    </MockCard>;
  } else if (art === 'shopping') {
    content = <MockCard p={p} width={cardWidth}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <View style={{ width: 40, height: 40, borderRadius: 13, backgroundColor: p.raised, borderWidth: 1, borderColor: p.border, alignItems: 'center', justifyContent: 'center' }}><Sym ios="cart.fill" android="shopping_cart" size={20} color={p.accent} /></View>
        <Text style={{ flex: 1, color: p.text, fontSize: 14, fontWeight: '900' }}>عم تتسوّق الطلب</Text>
      </View>
      <View style={{ padding: 11, borderRadius: 14, backgroundColor: p.raised, borderWidth: 1, borderColor: p.border }}>
        <Text style={{ color: p.muted, fontSize: 11.5 }}>مبلغ المشتريات الفعلي</Text>
        <Text style={{ color: p.text, fontSize: 20, fontWeight: '900', marginTop: 2 }}>— ل.س</Text>
      </View>
      <View style={{ minHeight: 42, borderRadius: 13, backgroundColor: LIME, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7 }}><Sym ios="scooter" android="two_wheeler" size={17} color={INK} /><Text style={{ color: INK, fontSize: 13.5, fontWeight: '900' }}>ابدأ التوصيل</Text></View>
    </MockCard>;
  } else {
    content = <MockCard p={p} width={cardWidth}>
      <View style={{ alignItems: 'center', gap: 8, paddingVertical: 6 }}>
        <View style={{ width: 64, height: 64, borderRadius: 22, backgroundColor: LIME, alignItems: 'center', justifyContent: 'center' }}><Sym ios="camera.fill" android="photo_camera" size={30} color={INK} /></View>
        <Text style={{ color: p.text, fontSize: 14.5, fontWeight: '900', textAlign: 'center' }}>صورة إثبات التسليم</Text>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, borderRadius: 14, backgroundColor: p.raised }}>
        <Sym ios="checkmark.seal.fill" android="task_alt" size={18} color={p.accent} />
        <Text style={{ flex: 1, color: p.text, fontSize: 12.5 }}>تم التوصيل · انضاف لسجلّك</Text>
      </View>
    </MockCard>;
  }
  return <View style={{ width: '100%', alignItems: 'center', justifyContent: 'center', height: size + 24 }}>
    {glow}
    {/* The UI mock cards are drawn at a fixed size and scaled down on short screens. */}
    <Animated.View style={{ transform: [{ translateY: lift }, { scale: art === 'welcome' || art === 'driver-welcome' ? 1 : Math.min(1, size / 262) }] }}>{content}</Animated.View>
  </View>;
}

// ---------- Flow ----------
export function OnboardingFlow({ role, visible, theme, onDone }: { role: OnboardingRole; visible: boolean; theme: 'dark' | 'light'; onDone: () => void }) {
  const p = palettes[theme];
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const slides = useMemo(() => onboardingSlides(role), [role]);
  const [index, setIndex] = useState(0);
  const indexRef = useRef(0);
  const reduceMotion = useReduceMotion();
  const [shift] = useState(() => new Animated.Value(0));
  const [fade] = useState(() => new Animated.Value(1));
  const [float] = useState(() => new Animated.Value(0));
  const [dots] = useState(() => new Animated.Value(0));
  const animating = useRef(false);
  const compact = height < 700;
  const artSize = Math.max(140, Math.min(270, width * 0.68, height * 0.3));
  const last = index === slides.length - 1;

  useEffect(() => {
    if (!visible || reduceMotion) { float.setValue(0); return; }
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(float, { toValue: 1, duration: 1800, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      Animated.timing(float, { toValue: 0, duration: 1800, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [visible, reduceMotion, float]);

  const goTo = (target: number) => {
    const from = indexRef.current;
    // Only the short exit phase is locked; taps during the entrance are accepted right away.
    if (animating.current) return;
    if (target === from || target < 0 || target >= slides.length) {
      Animated.spring(shift, { toValue: 0, useNativeDriver: true, speed: 20, bounciness: 6 }).start();
      return;
    }
    const forward = target > from;
    animating.current = true;
    // Forward pages leave towards the right and the next one comes from the left (RTL reading order).
    const out = (forward ? 1 : -1) * width * 0.28;
    Animated.spring(dots, { toValue: target, useNativeDriver: false, speed: 18, bounciness: 5 }).start();
    if (reduceMotion) {
      indexRef.current = target; setIndex(target); shift.setValue(0); fade.setValue(1); animating.current = false;
      AccessibilityInfo.announceForAccessibility(`${target + 1} من ${slides.length}: ${slides[target].title}`);
      return;
    }
    Animated.parallel([
      Animated.timing(shift, { toValue: out, duration: 150, easing: Easing.in(Easing.quad), useNativeDriver: true }),
      Animated.timing(fade, { toValue: 0, duration: 150, useNativeDriver: true }),
    ]).start(() => {
      indexRef.current = target; setIndex(target);
      shift.setValue(-out);
      animating.current = false;
      Animated.parallel([
        Animated.spring(shift, { toValue: 0, useNativeDriver: true, speed: 16, bounciness: 4 }),
        Animated.timing(fade, { toValue: 1, duration: 220, useNativeDriver: true }),
      ]).start();
      AccessibilityInfo.announceForAccessibility(`${target + 1} من ${slides.length}: ${slides[target].title}`);
    });
  };
  // Horizontal swipe through plain responder props (no PanResponder object to keep in a ref).
  const touch = useRef<{ x: number; y: number; t: number } | null>(null);
  const swipeHandlers = {
    onTouchStart: (e: GestureResponderEvent) => { touch.current = { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY, t: e.nativeEvent.timestamp }; },
    onMoveShouldSetResponder: (e: GestureResponderEvent) => {
      const start = touch.current;
      if (!start) return false;
      const dx = e.nativeEvent.pageX - start.x;
      const dy = e.nativeEvent.pageY - start.y;
      return Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.4;
    },
    onResponderMove: (e: GestureResponderEvent) => {
      const start = touch.current;
      if (start && !animating.current) shift.setValue((e.nativeEvent.pageX - start.x) * 0.55);
    },
    onResponderRelease: (e: GestureResponderEvent) => {
      const start = touch.current;
      touch.current = null;
      if (!start) return;
      const dx = e.nativeEvent.pageX - start.x;
      const vx = dx / Math.max(1, e.nativeEvent.timestamp - start.t);
      goTo(swipeTarget(indexRef.current, slides.length, dx, vx, width));
    },
    onResponderTerminate: () => { touch.current = null; Animated.spring(shift, { toValue: 0, useNativeDriver: true }).start(); },
  };

  const slide = slides[index];
  const finish = () => onDone();
  return <Modal visible={visible} animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={finish}>
    <View style={{ flex: 1, direction: 'rtl', backgroundColor: p.bg, paddingTop: insets.top + 8, paddingBottom: Math.max(insets.bottom, 12) + 8 }}>
      <View style={{ width: '100%', maxWidth: 520, alignSelf: 'center', flex: 1, paddingHorizontal: 20 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 48 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <View style={{ width: 34, height: 34, borderRadius: 11, overflow: 'hidden', backgroundColor: '#FFFFFF' }}><Image source={require('../../assets/images/labbayk-delivery-logo.png')} style={{ width: '100%', height: '100%' }} contentFit="contain" accessible={false} /></View>
            <Text style={{ color: p.text, fontSize: 16, fontWeight: '900' }}>لَبّيك</Text>
          </View>
          {!last ? <Pressable onPress={finish} hitSlop={10} accessibilityRole="button" accessibilityLabel="تخطي الشرح" style={({ pressed }) => ({ minHeight: 40, paddingHorizontal: 14, borderRadius: 999, justifyContent: 'center', backgroundColor: pressed ? p.raised : 'transparent', borderWidth: 1, borderColor: p.border })}>
            <Text style={{ color: p.muted, fontSize: 13.5, fontWeight: '800' }}>تخطي</Text>
          </Pressable> : <View style={{ minHeight: 40 }} />}
        </View>

        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', paddingVertical: 8 }} showsVerticalScrollIndicator={false} bounces={false}>
        <Animated.View {...swipeHandlers} style={{ opacity: fade, transform: [{ translateX: shift }] }}>
          <Art art={slide.art} p={p} size={artSize} float={float} />
          <View style={{ marginTop: compact ? 14 : 26, gap: compact ? 7 : 10 }} accessible accessibilityLabel={`${slide.eyebrow}. ${slide.title}. ${slide.body} ${slide.points.join('، ')}`}>
            <View style={{ alignSelf: 'flex-start', paddingHorizontal: 11, paddingVertical: 5, borderRadius: 999, backgroundColor: theme === 'dark' ? 'rgba(183,255,48,0.13)' : '#EDF7D9', borderWidth: 1, borderColor: theme === 'dark' ? 'rgba(183,255,48,0.35)' : '#C9DFA0' }}>
              <Text style={{ color: theme === 'dark' ? LIME : '#405D1B', fontSize: 12, fontWeight: '900' }}>{slide.eyebrow}</Text>
            </View>
            <Text style={{ color: p.text, fontSize: compact ? 24 : 28, lineHeight: compact ? 34 : 40, fontWeight: '900' }}>{slide.title}</Text>
            <Text style={{ color: p.muted, fontSize: compact ? 14.5 : 15.5, lineHeight: compact ? 23 : 26 }}>{slide.body}</Text>
            <View style={{ gap: 7, marginTop: 2 }}>
              {slide.points.map((point) => <View key={point} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <View style={{ width: 20, height: 20, borderRadius: 10, backgroundColor: theme === 'dark' ? 'rgba(82,213,160,0.16)' : '#E3F3EA', alignItems: 'center', justifyContent: 'center' }}><Sym ios="checkmark" android="check" size={13} color={p.accent} /></View>
                <Text style={{ flex: 1, color: p.text, fontSize: 13.5, lineHeight: 21 }}>{point}</Text>
              </View>)}
            </View>
          </View>
        </Animated.View>
        </ScrollView>

        <View style={{ gap: 16, paddingTop: 12 }}>
          <View style={{ flexDirection: 'row', alignSelf: 'center', alignItems: 'center', gap: 7 }} accessibilityRole="progressbar" accessibilityLabel={`الصفحة ${index + 1} من ${slides.length}`}>
            {slides.map((item, i) => {
              const dotWidth = dots.interpolate({ inputRange: [i - 1, i, i + 1], outputRange: [8, 26, 8], extrapolate: 'clamp' });
              const dotColor = dots.interpolate({ inputRange: [i - 1, i, i + 1], outputRange: [p.border, LIME, p.border], extrapolate: 'clamp' });
              return <Pressable key={item.key} onPress={() => goTo(i)} hitSlop={8} accessibilityRole="button" accessibilityLabel={`الانتقال إلى الصفحة ${i + 1}`}>
                <Animated.View style={{ width: dotWidth, height: 8, borderRadius: 4, backgroundColor: dotColor }} />
              </Pressable>;
            })}
          </View>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Pressable onPress={() => (last ? finish() : goTo(index + 1))} accessibilityRole="button" accessibilityLabel={last ? 'يلا نبلّش' : 'التالي'} style={({ pressed }) => ({ flex: 1, minHeight: 56, borderRadius: 18, backgroundColor: LIME, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, transform: [{ scale: pressed ? 0.98 : 1 }], shadowColor: LIME, shadowOpacity: theme === 'dark' ? 0.3 : 0.2, shadowRadius: 14, shadowOffset: { width: 0, height: 6 }, elevation: 4 })}>
              <Text style={{ color: INK, fontSize: 16.5, fontWeight: '900' }}>{last ? 'يلا نبلّش' : 'التالي'}</Text>
              <Sym ios={last ? 'checkmark' : 'arrow.left'} android={last ? 'check' : 'arrow_back'} size={18} color={INK} />
            </Pressable>
            {index > 0 ? <Pressable onPress={() => goTo(index - 1)} accessibilityRole="button" accessibilityLabel="السابق" style={({ pressed }) => ({ width: 56, minHeight: 56, borderRadius: 18, borderWidth: 1, borderColor: p.border, backgroundColor: pressed ? p.raised : p.surface, alignItems: 'center', justifyContent: 'center' })}>
              <Sym ios="arrow.right" android="arrow_forward" size={20} color={p.text} />
            </Pressable> : null}
          </View>
        </View>
      </View>
    </View>
  </Modal>;
}
