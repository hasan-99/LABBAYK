import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Platform, Pressable, StyleSheet, useWindowDimensions, View, type ImageSourcePropType } from 'react-native';
import * as SplashScreen from 'expo-splash-screen';

// The opening animation: the Labbayk rider rushes in with speed lines, brakes in
// the middle, the green sun and the name appear, then he rides off and the app
// fades in. The native splash before it is plain white, so nothing jumps.

const DURATION = 3200;
const LOGO_WIDTH = 190;
const LOGO_HEIGHT = (LOGO_WIDTH * 695) / 760;
const DEEP = '#01271A';
const native = Platform.OS !== 'web';

// Pieces cut from assets/images/labbayk-delivery-logo.png (760×695), placed by
// their box in the full logo as fractions: left, top, width, height.
const pieces = {
  sun: { src: require('../../assets/images/splash/sun.png'), box: [0.2645, 0.0504, 0.5263, 0.4086] },
  speed: { src: require('../../assets/images/splash/speed.png'), box: [0.1, 0.2345, 0.3066, 0.2777] },
  rider: { src: require('../../assets/images/splash/rider.png'), box: [0.1276, 0.0921, 0.6474, 0.5266] },
  leaf: { src: require('../../assets/images/splash/leaf.png'), box: [0.7632, 0.4964, 0.1342, 0.0849] },
  word: { src: require('../../assets/images/splash/word.png'), box: [0.1197, 0.5698, 0.7645, 0.2878] },
  latin: { src: require('../../assets/images/splash/latin.png'), box: [0.1211, 0.8748, 0.7592, 0.0719] },
} satisfies Record<string, { src: ImageSourcePropType; box: number[] }>;
type Piece = keyof typeof pieces;

const rect = (box: number[]) => ({ position: 'absolute' as const, left: box[0] * LOGO_WIDTH, top: box[1] * LOGO_HEIGHT, width: box[2] * LOGO_WIDTH, height: box[3] * LOGO_HEIGHT });

const linear = (x: number) => x;
const brake = Easing.bezier(0.2, 0.7, 0.2, 1);
const pop = Easing.bezier(0.3, 1.6, 0.5, 1);
const springy = Easing.bezier(0.3, 1.8, 0.5, 1);
const soft = Easing.bezier(0.2, 0.8, 0.2, 1);
const out = Easing.out(Easing.quad);

// Keyframes (time 0..1 → value) with an easing inside each step, sampled into
// plain linear steps so the native driver can run them.
function track(stops: number[], values: number[], ease: (x: number) => number = linear) {
  const inputRange: number[] = [];
  const outputRange: number[] = [];
  const steps = ease === linear ? 1 : 6;
  for (let i = 0; i < stops.length - 1; i++) {
    const from = stops[i];
    const to = stops[i + 1];
    if (to <= from) continue;
    for (let k = 0; k < steps; k++) {
      const p = k / steps;
      inputRange.push(from + (to - from) * p);
      outputRange.push(values[i] + (values[i + 1] - values[i]) * ease(p));
    }
  }
  inputRange.push(stops[stops.length - 1]);
  outputRange.push(values[values.length - 1]);
  if (inputRange[0] > 0) { inputRange.unshift(0); outputRange.unshift(outputRange[0]); }
  if (inputRange[inputRange.length - 1] < 1) { inputRange.push(1); outputRange.push(outputRange[outputRange.length - 1]); }
  return { inputRange, outputRange, extrapolate: 'clamp' as const };
}

function degrees(stops: number[], values: number[], ease: (x: number) => number = linear) {
  const steps = track(stops, values, ease);
  return { ...steps, outputRange: steps.outputRange.map((v) => `${v}deg`) };
}

export function AnimatedSplash({ onDone }: { onDone: () => void }) {
  const { width } = useWindowDimensions();
  const [t] = useState(() => new Animated.Value(0));
  const [buzz] = useState(() => new Animated.Value(0));
  const loaded = useRef(new Set<Piece>());
  const ready = useRef<() => void>(() => undefined);
  const finished = useRef(false);
  const doneRef = useRef(onDone);
  useEffect(() => { doneRef.current = onDone; }, [onDone]);

  useEffect(() => {
    let alive = true;
    const finish = () => {
      if (finished.current) return;
      finished.current = true;
      doneRef.current();
    };
    const images = new Promise<void>((resolve) => {
      ready.current = resolve;
      if (loaded.current.size === Object.keys(pieces).length) resolve();
    });
    const wait = new Promise<void>((resolve) => setTimeout(resolve, 900));
    const engine = Animated.loop(Animated.sequence([
      Animated.timing(buzz, { toValue: 1, duration: 110, easing: linear, useNativeDriver: native }),
      Animated.timing(buzz, { toValue: 0, duration: 110, easing: linear, useNativeDriver: native }),
    ]));
    void (async () => {
      const reduce = await AccessibilityInfo.isReduceMotionEnabled().catch(() => false);
      await Promise.race([images, wait]);
      if (!alive) return;
      SplashScreen.hide();
      if (reduce) { finish(); return; }
      engine.start();
      // Only a run that reached the end finishes here; a tap stops it and plays the rest quickly.
      Animated.timing(t, { toValue: 1, duration: DURATION, easing: linear, useNativeDriver: native }).start(({ finished: ended }) => { if (ended) finish(); });
    })();
    return () => { alive = false; engine.stop(); t.stopAnimation(); };
  }, [t, buzz]);

  const imageLoaded = (piece: Piece) => {
    loaded.current.add(piece);
    if (loaded.current.size === Object.keys(pieces).length) ready.current();
  };

  // Tapping skips: the rest of the timeline plays out in a quarter second.
  const skip = () => {
    if (finished.current) return;
    t.stopAnimation();
    Animated.timing(t, { toValue: 1, duration: 250, easing: linear, useNativeDriver: native }).start(() => {
      if (finished.current) return;
      finished.current = true;
      doneRef.current();
    });
  };

  // Far enough that the rider starts and ends fully off screen (width can read 0 on web's first render).
  const far = Math.max(width, 420) / 2 + LOGO_WIDTH * 0.65;
  const L = LOGO_WIDTH;
  const mover = {
    transform: [
      { translateX: t.interpolate(track([0, 0.06, 0.24, 0.31, 0.37, 0.7, 0.78, 0.9, 1], [-far, -far, 0.03 * L, -0.012 * L, 0, 0, -0.04 * L, far, far], brake)) },
      { rotate: t.interpolate(degrees([0, 0.06, 0.24, 0.31, 0.37, 0.7, 0.78, 0.9, 1], [0, 0, 2.5, -1, 0, 0, -3, -2, -2], brake)) },
      { skewX: t.interpolate(degrees([0, 0.06, 0.24, 0.31, 0.37, 0.7, 0.78, 0.9, 1], [-14, -14, 7, -2, 0, 0, 0, -14, -14], brake)) },
    ],
  };
  const speed = {
    opacity: t.interpolate(track([0, 0.06, 0.34, 0.78, 0.9], [0.9, 0.9, 1, 1, 0])),
    transform: [{ scaleX: t.interpolate(track([0, 0.06, 0.26, 0.34, 0.7, 0.78, 0.9, 1], [2.4, 2.4, 0.85, 1, 1, 0.8, 2.8, 2.8], out)) }],
    transformOrigin: 'right',
  };
  const streaks = { opacity: t.interpolate(track([0, 0.04, 0.08, 0.22, 0.8, 0.84, 0.9, 0.96, 1], [0, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0])) };
  const rider = { transform: [{ translateY: buzz.interpolate({ inputRange: [0, 1], outputRange: [0, -1] }) }] };
  const sun = { transform: [{ scale: t.interpolate(track([0, 0.1, 0.24, 0.8, 0.9, 1], [0, 0, 1, 1, 0, 0], pop)) }], transformOrigin: '48.5% 72.6%' };
  const wordBox = rect(pieces.word.box);
  const word = { transform: [{ translateY: t.interpolate(track([0, 0.3, 0.46, 1], [0.08 * wordBox.height, 0.08 * wordBox.height, 0, 0], soft)) }] };
  const wordCover = { transform: [{ scaleX: t.interpolate(track([0, 0.3, 0.46, 1], [1, 1, 0, 0], soft)) }], transformOrigin: 'left' };
  const leaf = {
    transform: [
      { scale: t.interpolate(track([0, 0.42, 0.52, 1], [0, 0, 1, 1], springy)) },
      { rotate: t.interpolate(degrees([0, 0.42, 0.52, 1], [-40, -40, 0, 0], springy)) },
    ],
    transformOrigin: '20% 90%',
  };
  const latinBox = rect(pieces.latin.box);
  const latin = {
    opacity: t.interpolate(track([0, 0.44, 0.56, 1], [0, 0, 1, 1], out)),
    transform: [{ translateY: t.interpolate(track([0, 0.44, 0.56, 1], [0.4 * latinBox.height, 0.4 * latinBox.height, 0, 0], out)) }],
  };
  const dustSize = 0.07 * L;
  const dust = (start: number, peak: number, end: number, dx: number, dy: number, grow: number) => ({
    opacity: t.interpolate(track([0, start, peak, end, 1], [0, 0, 0.95, 0, 0], out)),
    transform: [
      { translateX: t.interpolate(track([0, peak, end, 1], [0, 0, dx * dustSize, dx * dustSize], out)) },
      { translateY: t.interpolate(track([0, peak, end, 1], [0, 0, dy * dustSize, dy * dustSize], out)) },
      { scale: t.interpolate(track([0, peak, end, 1], [1, 1, grow, grow], out)) },
    ],
  });
  const fade = { opacity: t.interpolate(track([0, 0.9, 1], [1, 1, 0])) };
  const img = (piece: Piece, style?: object) => (
    <Animated.Image source={pieces[piece].src} onLoad={() => imageLoaded(piece)} resizeMode="stretch" style={[rect(pieces[piece].box), style]} />
  );

  return (
    <Animated.View style={[StyleSheet.absoluteFill, s.root, fade]} accessibilityLabel="لَبّيك" accessibilityRole="image">
      <Pressable style={StyleSheet.absoluteFill} onPress={skip} accessibilityLabel="تخطي">
        <View style={s.center} pointerEvents="none"><View style={s.logo}>
          {img('sun', sun)}
          <Animated.View style={[s.dust, { left: 0.36 * L, top: 0.53 * LOGO_HEIGHT, width: dustSize, height: dustSize }, dust(0.22, 0.26, 0.42, -1.6, -0.6, 2.6)]} />
          <Animated.View style={[s.dust, { left: 0.4 * L, top: 0.54 * LOGO_HEIGHT, width: dustSize, height: dustSize }, dust(0.23, 0.27, 0.44, -0.6, -1.2, 2)]} />
          {img('word', word)}
          <Animated.View style={[s.cover, { left: wordBox.left - 2, top: wordBox.top - 2, width: wordBox.width + 4, height: wordBox.height * 1.1 + 4 }, wordCover]} />
          {img('leaf', leaf)}
          {img('latin', latin)}
          <Animated.View style={[StyleSheet.absoluteFill, mover]}>
            <Animated.View style={[StyleSheet.absoluteFill, streaks]}>
              <View style={[s.streak, { left: -0.6 * L, width: 0.55 * L, top: 0.2 * LOGO_HEIGHT }]} />
              <View style={[s.streak, { left: -0.9 * L, width: 0.7 * L, top: 0.33 * LOGO_HEIGHT }]} />
              <View style={[s.streak, { left: -0.7 * L, width: 0.5 * L, top: 0.46 * LOGO_HEIGHT }]} />
            </Animated.View>
            {img('speed', speed)}
            <Animated.View style={[StyleSheet.absoluteFill, rider]}>{img('rider')}</Animated.View>
          </Animated.View>
        </View></View>
      </Pressable>
    </Animated.View>
  );
}

const s = StyleSheet.create({
  root: { backgroundColor: '#FFFFFF', zIndex: 1000, elevation: 1000, overflow: 'hidden' },
  center: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  logo: { width: LOGO_WIDTH, height: LOGO_HEIGHT },
  streak: { position: 'absolute', height: 3, borderRadius: 3, backgroundColor: DEEP },
  dust: { position: 'absolute', borderRadius: 999, backgroundColor: '#E2E6DC' },
  cover: { position: 'absolute', backgroundColor: '#FFFFFF' },
});

export const animatedSplashEnabled = native || process.env.EXPO_PUBLIC_SPLASH_PREVIEW === '1';

// Called once at startup by the root layout: keeps the white native splash up
// until the animation's first frame is ready (the animation hides it).
export function holdNativeSplash() {
  if (!native) return;
  void SplashScreen.preventAutoHideAsync().catch(() => undefined);
  // Safety net: if the animation never gets to hide it, the native splash still goes.
  setTimeout(() => SplashScreen.hide(), 5000);
}

/** For a start without the animation (a new app version took over while the app was open). */
export function releaseNativeSplash() {
  if (!native) return;
  try { SplashScreen.hide(); } catch { /* the safety net above still hides it */ }
}
