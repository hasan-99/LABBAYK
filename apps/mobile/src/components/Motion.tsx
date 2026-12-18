// «الشكل الحيّ»: the small movements of the customer app's new look. Every piece here is used only
// while the look is on (see lib/app-look); with it off the app renders exactly what it rendered before.
// All movements run on the native driver and stay still when the phone asks for reduced motion.
import { useEffect, useRef, useState, useSyncExternalStore, type ComponentProps, type ComponentRef, type ReactNode } from 'react';
import { AccessibilityInfo, Animated, Easing, Pressable as NativePressable, View, type GestureResponderEvent, type StyleProp, type ViewStyle } from 'react-native';
import { Image } from 'expo-image';
import { AppText as Text } from '@/components/AppText';
import { Pressable } from '@/components/PressableFeedback';

const AnimatedPressable = Animated.createAnimatedComponent(NativePressable);

// The phone's «reduce motion» setting, asked once for the whole app instead of once per moving piece.
let reduceMotion = false;
let reduceWatched = false;
const reduceListeners = new Set<() => void>();
const setReduce = (next: boolean) => { if (next === reduceMotion) return; reduceMotion = next; for (const listener of [...reduceListeners]) listener(); };
const subscribeReduce = (listener: () => void) => {
  if (!reduceWatched) {
    reduceWatched = true;
    void AccessibilityInfo.isReduceMotionEnabled().then(setReduce).catch(() => undefined);
    AccessibilityInfo.addEventListener('reduceMotionChanged', setReduce);
  }
  reduceListeners.add(listener);
  return () => { reduceListeners.delete(listener); };
};
const readReduce = () => reduceMotion;
export function useReduceMotion() { return useSyncExternalStore(subscribeReduce, readReduce, readReduce); }

/** A button that sinks a little under the finger and springs back. With `on` false it is the app's usual button. */
export function Springy({ on, style, children, onPressIn, onPressOut, ...props }: Omit<ComponentProps<typeof NativePressable>, 'style' | 'children'> & { on: boolean; style?: StyleProp<ViewStyle>; children?: ReactNode }) {
  const [scale] = useState(() => new Animated.Value(1));
  if (!on) return <Pressable style={style} onPressIn={onPressIn} onPressOut={onPressOut} {...props}>{children}</Pressable>;
  const to = (value: number) => Animated.spring(scale, { toValue: value, friction: value === 1 ? 4 : 7, tension: 220, useNativeDriver: true }).start();
  return <AnimatedPressable {...props} onPressIn={(event: GestureResponderEvent) => { to(0.93); onPressIn?.(event); }} onPressOut={(event: GestureResponderEvent) => { to(1); onPressOut?.(event); }} style={[style, { transform: [{ scale }] }]}>{children}</AnimatedPressable>;
}

/** Children arrive with a short rise and fade (rows of a store's menu, one after the other). */
export function Rise({ index = 0, children }: { index?: number; children: ReactNode }) {
  const reduce = useReduceMotion();
  const [t] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const animation = Animated.timing(t, { toValue: 1, duration: reduce ? 1 : 200, delay: reduce ? 0 : index * 28, easing: Easing.out(Easing.cubic), useNativeDriver: true });
    animation.start();
    return () => animation.stop();
  }, [index, reduce, t]);
  return <Animated.View style={{ opacity: t, transform: [{ translateY: t.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) }] }}>{children}</Animated.View>;
}

/** Children pop in when they first appear (the basket bar after the first item). */
export function PopIn({ on, children }: { on: boolean; children: ReactNode }) {
  const reduce = useReduceMotion();
  const [t] = useState(() => new Animated.Value(on ? 0 : 1));
  useEffect(() => {
    if (!on) { t.setValue(1); return; }
    const animation = reduce ? Animated.timing(t, { toValue: 1, duration: 1, useNativeDriver: true }) : Animated.spring(t, { toValue: 1, friction: 6, tension: 120, useNativeDriver: true });
    animation.start();
    return () => animation.stop();
  }, [on, reduce, t]);
  if (!on) return <>{children}</>;
  return <Animated.View style={{ opacity: t.interpolate({ inputRange: [0, 0.4, 1], outputRange: [0, 1, 1] }), transform: [{ translateY: t.interpolate({ inputRange: [0, 1], outputRange: [36, 0] }) }, { scale: t.interpolate({ inputRange: [0, 1], outputRange: [0.8, 1] }) }] }}>{children}</Animated.View>;
}

/** The bell rings (a short wiggle) each time the unread count goes up. */
export function Wiggle({ on, count, children }: { on: boolean; count: number; children: ReactNode }) {
  const reduce = useReduceMotion();
  const [t] = useState(() => new Animated.Value(0));
  const before = useRef(count);
  useEffect(() => {
    const rose = count > before.current;
    before.current = count;
    if (!on || reduce || !rose) return;
    t.setValue(0);
    const animation = Animated.timing(t, { toValue: 1, duration: 900, easing: Easing.linear, useNativeDriver: true });
    animation.start();
    return () => animation.stop();
  }, [count, on, reduce, t]);
  if (!on) return <>{children}</>;
  return <Animated.View style={{ transform: [{ rotate: t.interpolate({ inputRange: [0, 0.12, 0.28, 0.44, 0.6, 0.76, 1], outputRange: ['0deg', '-18deg', '15deg', '-11deg', '8deg', '-4deg', '0deg'] }) }] }}>{children}</Animated.View>;
}

/** The lime pill behind the chosen tab: it pops in instead of just appearing. */
export function TabPill({ selected, color }: { selected: boolean; color: string }) {
  const reduce = useReduceMotion();
  const [t] = useState(() => new Animated.Value(selected ? 1 : 0));
  useEffect(() => {
    const animation = !selected || reduce ? Animated.timing(t, { toValue: selected ? 1 : 0, duration: reduce ? 1 : 140, useNativeDriver: true }) : Animated.spring(t, { toValue: 1, friction: 6, tension: 170, useNativeDriver: true });
    animation.start();
    return () => animation.stop();
  }, [reduce, selected, t]);
  return <Animated.View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: 14, backgroundColor: color, opacity: t.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, 1, 1] }), transform: [{ scaleX: t.interpolate({ inputRange: [0, 1], outputRange: [0.55, 1] }) }, { scaleY: t.interpolate({ inputRange: [0, 1], outputRange: [0.75, 1] }) }] }} />;
}

/** A tab's icon hops once when its tab is chosen. */
export function TabHop({ selected, children }: { selected: boolean; children: ReactNode }) {
  const reduce = useReduceMotion();
  const [t] = useState(() => new Animated.Value(0));
  const before = useRef(selected);
  useEffect(() => {
    const chosen = selected && !before.current;
    before.current = selected;
    if (!chosen || reduce) return;
    t.setValue(0);
    const animation = Animated.timing(t, { toValue: 1, duration: 420, easing: Easing.out(Easing.quad), useNativeDriver: true });
    animation.start();
    return () => animation.stop();
  }, [reduce, selected, t]);
  return <Animated.View style={{ transform: [{ translateY: t.interpolate({ inputRange: [0, 0.35, 0.7, 1], outputRange: [0, -6, 1, 0] }) }, { scale: t.interpolate({ inputRange: [0, 0.35, 1], outputRange: [1, 1.18, 1] }) }] }}>{children}</Animated.View>;
}

/** A left-right shake for a field that was left empty. Returns the offset to put in a transform and the trigger. */
export function useShake(): [Animated.AnimatedInterpolation<number>, () => void] {
  const [t] = useState(() => new Animated.Value(0));
  const [x] = useState(() => t.interpolate({ inputRange: [0, 0.15, 0.35, 0.55, 0.75, 1], outputRange: [0, -9, 8, -6, 4, 0] }));
  const shake = () => { t.setValue(0); Animated.timing(t, { toValue: 1, duration: 420, easing: Easing.linear, useNativeDriver: true }).start(); };
  return [x, shake];
}

const CONFETTI_COLORS = ['#B7FF30', '#52D5A0', '#FFD166', '#FF8A7A', '#7CC8FF', '#FFFFFF'];
/** A burst of paper confetti over the «وصلنا طلبك» window. Ignores touches. */
export function ConfettiBurst() {
  const reduce = useReduceMotion();
  const [t] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (reduce) return;
    const animation = Animated.timing(t, { toValue: 1, duration: 1900, easing: Easing.out(Easing.quad), useNativeDriver: true });
    animation.start();
    return () => animation.stop();
  }, [reduce, t]);
  if (reduce) return null;
  const rnd = (n: number) => { const x = Math.sin(n * 12.9898 + 4.1) * 43758.5453; return x - Math.floor(x); };
  return <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' }}>
    {Array.from({ length: 28 }, (_, i) => {
      const angle = -Math.PI / 2 + (rnd(i) - 0.5) * Math.PI * 1.5; const reach = 90 + rnd(i + 31) * 150;
      const dx = Math.cos(angle) * reach; const up = Math.sin(angle) * reach - 60; const size = 7 + rnd(i + 60) * 6;
      return <Animated.View key={i} style={{ position: 'absolute', width: size, height: size * (i % 3 === 0 ? 1 : 0.5), borderRadius: i % 3 === 0 ? size / 2 : 2, backgroundColor: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
        opacity: t.interpolate({ inputRange: [0, 0.06, 0.75, 1], outputRange: [0, 1, 1, 0] }),
        transform: [{ translateX: t.interpolate({ inputRange: [0, 1], outputRange: [0, dx * 1.2] }) }, { translateY: t.interpolate({ inputRange: [0, 0.35, 1], outputRange: [-40, up, up + 260] }) }, { rotate: t.interpolate({ inputRange: [0, 1], outputRange: ['0deg', `${(rnd(i + 9) - 0.5) * 900}deg`] }) }] }} />;
    })}
  </View>;
}

// ------------------------------------------------------------------ an item flies to the basket
type FlightRequest = { x: number; y: number; emoji: string; uri: string | null };
type Flight = { id: number; x0: number; y0: number; dx: number; dy: number; emoji: string; uri: string | null };
type Measurable = { measureInWindow: (done: (x: number, y: number, width: number, height: number) => void) => void };
const flightListeners = new Set<(request: FlightRequest) => void>();
const landingListeners = new Set<() => void>();
let basketAnchor: Measurable | null = null;
let flightSeq = 0;
const nextFlightId = () => { flightSeq += 1; return flightSeq; };

/** The basket bar tells where it is, so items can fly to it. */
export function setBasketAnchor(node: unknown) { basketAnchor = (node as Measurable | null) ?? null; }
/** Called when an item reaches the basket (the bar answers with a small bump). */
export function onBasketLanding(listener: () => void) { landingListeners.add(listener); return () => { landingListeners.delete(listener); }; }
/** Sends a copy of an item's picture from where it is on screen to the basket. Does nothing without a FlyLayer. */
export function flyToBasket(source: unknown, emoji: string, uri: string | null = null) {
  const node = source as Measurable | null;
  if (!node?.measureInWindow || flightListeners.size === 0) return;
  try { node.measureInWindow((x, y, width, height) => { if (!(width > 0)) return; for (const listener of [...flightListeners]) listener({ x: x + width / 2, y: y + height / 2, emoji, uri }); }); } catch { /* a missed flight changes nothing */ }
}

const DOT = 46;
function FlyingItem({ flight, onDone }: { flight: Flight; onDone: (id: number) => void }) {
  const [t] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const animation = Animated.timing(t, { toValue: 1, duration: 480, easing: Easing.inOut(Easing.quad), useNativeDriver: true });
    animation.start(() => onDone(flight.id));
    return () => animation.stop();
  }, [flight.id, onDone, t]);
  // an arc: straight across, with a hop up first (sampled so the curve stays smooth)
  const steps = [0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875, 1];
  const lift = Math.min(90, 40 + Math.abs(flight.dy) * 0.15);
  return <Animated.View pointerEvents="none" style={{ position: 'absolute', left: flight.x0 - DOT / 2, top: flight.y0 - DOT / 2, width: DOT, height: DOT, borderRadius: 14, backgroundColor: '#25382E', borderWidth: 2, borderColor: '#B7FF30', alignItems: 'center', justifyContent: 'center', overflow: 'hidden',
    opacity: t.interpolate({ inputRange: [0, 0.85, 1], outputRange: [1, 1, 0] }),
    transform: [{ translateX: t.interpolate({ inputRange: [0, 1], outputRange: [0, flight.dx] }) }, { translateY: t.interpolate({ inputRange: steps, outputRange: steps.map((s) => flight.dy * s * s - lift * 4 * s * (1 - s)) }) }, { scale: t.interpolate({ inputRange: [0, 0.15, 1], outputRange: [1, 1.15, 0.45] }) }] }}>
    <Text style={{ fontSize: 24 }}>{flight.emoji}</Text>
    {flight.uri ? <Image source={{ uri: flight.uri }} cachePolicy="memory-disk" contentFit="cover" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} /> : null}
  </Animated.View>;
}

/** Draws the flying items over the customer's screen. Place once, filling the screen; it ignores touches. */
export function FlyLayer() {
  const reduce = useReduceMotion();
  const layer = useRef<ComponentRef<typeof View> | null>(null);
  const [flights, setFlights] = useState<Flight[]>([]);
  useEffect(() => {
    if (reduce) return;
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const listener = (request: FlightRequest) => {
      // a moment later: after the first item the basket bar has only just been drawn
      const timer = setTimeout(() => {
        timers.delete(timer);
        const node = layer.current as unknown as Measurable | null;
        if (!node?.measureInWindow) return;
        node.measureInWindow((lx, ly, lw, lh) => {
          if (!(lw > 0)) return;
          const start = (tx: number, ty: number) => setFlights((current) => [...current.slice(-3), { id: nextFlightId(), x0: request.x - lx, y0: request.y - ly, dx: tx - request.x, dy: ty - request.y, emoji: request.emoji, uri: request.uri }]);
          const fallback = () => start(lx + lw / 2, ly + lh - 110);
          const anchor = basketAnchor;
          if (!anchor?.measureInWindow) { fallback(); return; }
          try { anchor.measureInWindow((bx, by, bw, bh) => { if (bw > 0) start(bx + bw / 2, by + bh / 2); else fallback(); }); } catch { fallback(); }
        });
      }, 70);
      timers.add(timer);
    };
    flightListeners.add(listener);
    return () => { flightListeners.delete(listener); for (const timer of timers) clearTimeout(timer); };
  }, [reduce]);
  const [done] = useState(() => (id: number) => { setFlights((current) => current.filter((flight) => flight.id !== id)); for (const listener of [...landingListeners]) listener(); });
  return <View ref={layer} collapsable={false} pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 60 }}>
    {flights.map((flight) => <FlyingItem key={flight.id} flight={flight} onDone={done} />)}
  </View>;
}
