import { useEffect, useState } from 'react';
import { Animated, Easing, View } from 'react-native';
import { Image } from 'expo-image';
import { SvgXml } from 'react-native-svg';
import { AppText as Text } from '@/components/AppText';
import { StreetScene, useLoop, useReduceMotion } from '@/components/DeliveryCountdown';
import { PALETTES, type ScenePalette, type TimeOfDay } from '@/lib/delivery-scene';

// The home page's living banner (shown while «الشكل الحيّ» is on): the same street as the order card's
// «مشوار لبّيك», with the brand's rider, in the colours of the hour, and a greeting for the customer.

export type HeroTime = 'dawn' | 'day' | 'dusk' | 'night';
/** Phone's local hour: morning 5:00-10:59, day 11:00-16:59, sunset 17:00-18:59, night otherwise. */
export function heroTime(hour: number): HeroTime {
  return hour >= 5 && hour < 11 ? 'dawn' : hour >= 11 && hour < 17 ? 'day' : hour >= 17 && hour < 19 ? 'dusk' : 'night';
}

const SCENES: Record<HeroTime, { tod: TimeOfDay; colors: ScenePalette; ink: string; shade: boolean }> = {
  dawn: { tod: 'dusk', colors: { sky: ['#F5B076', '#FFD49B', '#FFF0CC'], far: '#EDBE93', mid: '#CC9473', near: '#8F5E4A', street: '#3B2A26', win: '#63392B', winOff: '#7F5241', lamp: 0 }, ink: '#3A2408', shade: false },
  day: { tod: 'day', colors: { sky: ['#8BDD18', '#B7FF30', '#E6FFAE'], far: '#A2DD72', mid: '#63B24E', near: '#327D40', street: '#1D3A26', win: '#1F5A2C', winOff: '#3F8F4C', lamp: 0 }, ink: '#10240A', shade: false },
  dusk: { tod: 'dusk', colors: PALETTES.dusk, ink: '#FFFFFF', shade: true },
  night: { tod: 'night', colors: PALETTES.night, ink: '#FFFFFF', shade: true },
};

const LINES: Record<HeroTime, [string, string, string]> = {
  dawn: ['صباح الخير', 'شو ناقصك عالصبح؟', 'فطورك وخبزك السخن علينا.'],
  day: ['يعطيك العافية', 'كل شي ناقصك، بطلب واحد.', 'اطلب هلق واستلم بسرعة.'],
  dusk: ['مسا الخير', 'شو ناقص البيت قبل العشا؟', 'منجيبو قبل ما تحط السفرة.'],
  night: ['سهرة طيبة', 'تسالي السهرة علينا.', 'بزر، عصير، حلو… لباب البيت.'],
};

export const LIVING_HERO_HEIGHT = 224;
const RIDER_WIDTH = 150;
const RIDER_HEIGHT = (RIDER_WIDTH * 366) / 492;
const BEAM_XML = '<svg viewBox="0 0 100 40" preserveAspectRatio="none"><defs><linearGradient id="b" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#FFF0AA" stop-opacity="0.75"/><stop offset="1" stop-color="#FFF0AA" stop-opacity="0"/></linearGradient></defs><polygon points="0,23 100,0 100,40 0,33" fill="url(#b)"/></svg>';

function useHeroTime(): HeroTime {
  const [time, setTime] = useState<HeroTime>(() => heroTime(new Date().getHours()));
  useEffect(() => {
    const id = setInterval(() => setTime(heroTime(new Date().getHours())), 60 * 1000);
    return () => clearInterval(id);
  }, []);
  return time;
}

/** The first name only, so the greeting stays on one line. */
const firstName = (name: string | null | undefined) => (name ?? '').trim().split(/\s+/)[0]?.slice(0, 14) ?? '';

export function LivingHero({ name, time: fixedTime }: { name?: string | null; time?: HeroTime }) {
  const clock = useHeroTime();
  const time = fixedTime ?? clock;
  const reduce = useReduceMotion();
  const moving = !reduce;
  const scene = SCENES[time];
  const [hello, title, sub] = LINES[time];
  const who = firstName(name);
  const greeting = who ? `${hello} يا ${who}` : hello;

  const bob = useLoop(420, moving, true);
  const wind = useLoop(800, moving);
  const [arrive] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (reduce) { arrive.setValue(1); return; }
    const animation = Animated.timing(arrive, { toValue: 1, duration: 1100, delay: 150, easing: Easing.out(Easing.cubic), useNativeDriver: true });
    animation.start();
    return () => animation.stop();
  }, [arrive, reduce]);
  // The words change with the hour: they fade in again instead of jumping.
  const [words] = useState(() => new Animated.Value(1));
  useEffect(() => {
    if (reduce) return;
    words.setValue(0);
    const animation = Animated.timing(words, { toValue: 1, duration: 450, easing: Easing.out(Easing.cubic), useNativeDriver: true });
    animation.start();
    return () => animation.stop();
  }, [reduce, time, words]);

  const shadow = scene.shade ? { textShadowColor: 'rgba(0,0,0,0.5)', textShadowRadius: 10, textShadowOffset: { width: 0, height: 2 } } : null;
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={`${greeting}. ${title} ${sub}`} style={{ height: LIVING_HERO_HEIGHT, direction: 'ltr', backgroundColor: scene.colors.sky[0] }}>
      <StreetScene tod={scene.tod} colors={scene.colors} moving={moving} reverse />
      {time === 'night' || time === 'dusk' ? <View pointerEvents="none" style={{ position: 'absolute', left: 14 + RIDER_WIDTH - 22, bottom: 30, width: 150, height: 54, zIndex: 4, opacity: time === 'night' ? 0.9 : 0.4 }}><SvgXml xml={BEAM_XML} width={150} height={54} /></View> : null}
      {moving ? [0, 1, 2].map((index) => (
        <Animated.View key={index} pointerEvents="none" style={{ position: 'absolute', left: 0, bottom: 34 + index * 20, width: 30 - index * 5, height: 3, borderRadius: 2, zIndex: 5, backgroundColor: 'rgba(255,255,255,0.85)',
          opacity: wind.interpolate({ inputRange: [0, 0.3, 1], outputRange: [0, 0.9, 0] }), transform: [{ translateX: wind.interpolate({ inputRange: [0, 1], outputRange: [34 - index * 6, -14] }) }] }} />
      )) : null}
      <Animated.View pointerEvents="none" style={{ position: 'absolute', left: 14, bottom: 5, width: RIDER_WIDTH, height: RIDER_HEIGHT, zIndex: 6,
        transform: [{ translateX: arrive.interpolate({ inputRange: [0, 1], outputRange: [-(RIDER_WIDTH + 40), 0] }) }, { translateY: bob.interpolate({ inputRange: [0, 1], outputRange: [0, -3] }) }, { rotate: bob.interpolate({ inputRange: [0, 1], outputRange: ['-0.6deg', '0.8deg'] }) }] }}>
        <Image source={require('../../assets/images/splash/rider.png')} style={{ width: RIDER_WIDTH, height: RIDER_HEIGHT }} contentFit="contain" />
      </Animated.View>
      <Animated.View pointerEvents="none" style={{ position: 'absolute', top: 16, right: 16, width: '54%', zIndex: 8, direction: 'rtl', opacity: words, transform: [{ translateY: words.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) }] }}>
        <Text numberOfLines={1} style={[{ color: scene.ink, fontSize: 12.5, fontWeight: '800', textAlign: 'right', writingDirection: 'rtl', opacity: 0.92 }, shadow]}>{greeting}</Text>
        <Text numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.85} style={[{ color: scene.ink, fontSize: 21, lineHeight: 28, fontWeight: '900', textAlign: 'right', writingDirection: 'rtl', marginTop: 3 }, shadow]}>{title}</Text>
        <Text numberOfLines={2} style={[{ color: scene.ink, fontSize: 12.5, lineHeight: 19, fontWeight: '700', textAlign: 'right', writingDirection: 'rtl', marginTop: 4, opacity: 0.95 }, shadow]}>{sub}</Text>
      </Animated.View>
    </View>
  );
}
