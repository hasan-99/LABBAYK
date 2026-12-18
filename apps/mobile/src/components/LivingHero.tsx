import { startTransition, useEffect, useState } from 'react';
import { Animated, Easing, View } from 'react-native';
import { Image } from 'expo-image';
import { AppText as Text } from '@/components/AppText';
import { useLoop } from '@/components/DeliveryCountdown';
import { useReduceMotion } from '@/components/Motion';
import { SKY_HEIGHT, TILE } from '@/lib/delivery-scene';
import { HERO_LINES, HERO_PALETTES, heroTime, type HeroTime } from '@/lib/hero-scene';

// The home page's living banner (shown while «الشكل الحيّ» is on): the street of the order card's
// «مشوار لبّيك» with the brand's rider, in the colours of the hour, and a greeting for the customer.
// The street is five ready-made pictures per time of day (assets/images/hero, drawn from the same
// shapes as the order card), so the banner costs a handful of views and opens with the page.

type Layers = { sky: number; far: number; mid: number; near: number; street: number };
const LAYERS: Record<HeroTime, Layers> = {
  dawn: { sky: require('../../assets/images/hero/dawn-sky.png'), far: require('../../assets/images/hero/dawn-far.png'), mid: require('../../assets/images/hero/dawn-mid.png'), near: require('../../assets/images/hero/dawn-near.png'), street: require('../../assets/images/hero/dawn-street.png') },
  day: { sky: require('../../assets/images/hero/day-sky.png'), far: require('../../assets/images/hero/day-far.png'), mid: require('../../assets/images/hero/day-mid.png'), near: require('../../assets/images/hero/day-near.png'), street: require('../../assets/images/hero/day-street.png') },
  dusk: { sky: require('../../assets/images/hero/dusk-sky.png'), far: require('../../assets/images/hero/dusk-far.png'), mid: require('../../assets/images/hero/dusk-mid.png'), near: require('../../assets/images/hero/dusk-near.png'), street: require('../../assets/images/hero/dusk-street.png') },
  night: { sky: require('../../assets/images/hero/night-sky.png'), far: require('../../assets/images/hero/night-far.png'), mid: require('../../assets/images/hero/night-mid.png'), near: require('../../assets/images/hero/night-near.png'), street: require('../../assets/images/hero/night-street.png') },
};
const CLOUDS: number = require('../../assets/images/hero/clouds.png');
const BEAM: number = require('../../assets/images/hero/beam.png');
const LOOK: Record<HeroTime, { ink: string; shade: boolean; orb: { top: number; left: number; size: number; color: string }; stars: number; clouds: number }> = {
  dawn: { ink: '#3A2408', shade: false, orb: { top: 54, left: 40, size: 42, color: '#FFD27A' }, stars: 0, clouds: 0.3 },
  day: { ink: '#10240A', shade: false, orb: { top: 14, left: 30, size: 30, color: '#FFE98A' }, stars: 0, clouds: 0.6 },
  dusk: { ink: '#FFFFFF', shade: true, orb: { top: 54, left: 40, size: 42, color: '#FFD27A' }, stars: 0.35, clouds: 0.22 },
  night: { ink: '#FFFFFF', shade: true, orb: { top: 16, left: 34, size: 22, color: '#F4F1DE' }, stars: 0.9, clouds: 0 },
};
const STARS = [[14, 22], [38, 12], [58, 30], [72, 10], [86, 26], [26, 40]];

/** One strip of the street, two tiles wide, sliding left for ever (the rider faces right). */
function Strip({ source, height, bottom = 0, top, duration, moving, z = 1, opacity = 1 }: { source: number; height: number; bottom?: number; top?: number; duration: number; moving: boolean; z?: number; opacity?: number }) {
  const loop = useLoop(duration, moving);
  return <Animated.View pointerEvents="none" style={{ position: 'absolute', left: 0, top, bottom: top === undefined ? bottom : undefined, width: TILE * 2, height, zIndex: z, opacity, transform: [{ translateX: loop.interpolate({ inputRange: [0, 1], outputRange: [0, -TILE] }) }] }}>
    <Image source={source} style={{ width: TILE * 2, height }} contentFit="fill" />
  </Animated.View>;
}

function Street({ time, moving }: { time: HeroTime; moving: boolean }) {
  const layers = LAYERS[time]; const look = LOOK[time]; const palette = HERO_PALETTES[time];
  const lane = useLoop(500, moving);
  return <>
    <Image source={layers.sky} pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} contentFit="fill" />
    {look.stars ? STARS.map(([x, y], index) => <View key={index} pointerEvents="none" style={{ position: 'absolute', left: `${x}%`, top: `${y}%`, width: 2, height: 2, borderRadius: 1, backgroundColor: '#FFFFFF', opacity: look.stars }} />) : null}
    <View pointerEvents="none" style={{ position: 'absolute', top: look.orb.top, left: look.orb.left, width: look.orb.size, height: look.orb.size, borderRadius: look.orb.size / 2, backgroundColor: look.orb.color, shadowColor: look.orb.color, shadowOpacity: 0.8, shadowRadius: 16, shadowOffset: { width: 0, height: 0 } }} />
    {look.clouds ? <Strip source={CLOUDS} height={SKY_HEIGHT.clouds} top={8} duration={120000} moving={moving} opacity={look.clouds} /> : null}
    <Strip source={layers.far} height={SKY_HEIGHT.far} bottom={30} duration={110000} moving={moving} />
    <Strip source={layers.mid} height={SKY_HEIGHT.mid} bottom={30} duration={54000} moving={moving} />
    <Strip source={layers.near} height={SKY_HEIGHT.near} bottom={24} duration={26000} moving={moving} />
    <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 26, zIndex: 2, backgroundColor: palette.street, borderTopWidth: 3, borderTopColor: 'rgba(255,255,255,0.08)', overflow: 'hidden' }}>
      <Animated.View style={{ flexDirection: 'row', gap: 22, marginTop: 9, width: 640, transform: [{ translateX: lane.interpolate({ inputRange: [0, 1], outputRange: [0, -40] }) }] }}>{Array.from({ length: 16 }, (_, i) => <View key={i} style={{ width: 18, height: 2.5, backgroundColor: 'rgba(255,255,255,0.75)' }} />)}</Animated.View>
    </View>
    <Strip source={layers.street} height={SKY_HEIGHT.street} bottom={14} duration={10000} moving={moving} z={3} />
  </>;
}

export const LIVING_HERO_HEIGHT = 224;
const RIDER_WIDTH = 150;
const RIDER_HEIGHT = (RIDER_WIDTH * 366) / 492;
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
  const scene = LOOK[time];
  const [hello, title, sub] = HERO_LINES[time];
  const who = firstName(name);
  const greeting = who ? `${hello} يا ${who}` : hello;

  // The street (pictures and their loops) is put in right after the page is on screen, as work React can
  // pause for a tap, and fades in: opening the home page never waits for it.
  const [street, setStreet] = useState(false);
  const [streetIn] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const timer = setTimeout(() => startTransition(() => setStreet(true)), 90);
    return () => clearTimeout(timer);
  }, []);
  useEffect(() => {
    if (!street) return;
    const animation = Animated.timing(streetIn, { toValue: 1, duration: reduce ? 1 : 300, easing: Easing.out(Easing.quad), useNativeDriver: true });
    animation.start();
    return () => animation.stop();
  }, [reduce, street, streetIn]);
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
    <View accessible accessibilityRole="image" accessibilityLabel={`${greeting}. ${title} ${sub}`} style={{ height: LIVING_HERO_HEIGHT, direction: 'ltr', backgroundColor: HERO_PALETTES[time].sky[1] }}>
      {street ? <Animated.View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, opacity: streetIn }}><Street time={time} moving={moving} /></Animated.View> : null}
      {street && (time === 'night' || time === 'dusk') ? <Image source={BEAM} pointerEvents="none" contentFit="fill" style={{ position: 'absolute', left: 14 + RIDER_WIDTH - 22, bottom: 30, width: 150, height: 54, zIndex: 4, opacity: time === 'night' ? 0.9 : 0.4 }} /> : null}
      {moving && street ? [0, 1, 2].map((index) => (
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
