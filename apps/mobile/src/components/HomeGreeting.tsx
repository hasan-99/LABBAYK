import { useEffect, useState } from 'react';
import { Animated, Easing, View } from 'react-native';
import { AppText as Text } from '@/components/AppText';
import { useReduceMotion } from '@/components/Motion';

/** The greeting that fits the hour on the customer's phone. */
const greetingAt = (hour: number) => hour >= 5 && hour < 12 ? ['يسعد صباحك', ''] : hour >= 12 && hour < 17 ? ['شو ناوي تتغدا اليوم', '؟'] : ['جاهز نوصّلك تسالي للسهرة', '؟'];

/** The first name only, so the greeting stays on one line. */
const firstName = (name: string | null | undefined) => (name ?? '').trim().split(/\s+/)[0]?.slice(0, 14) ?? '';

/** The hand at the end of the greeting: it waves for a second and a half, rests about three seconds, and waves again. */
function WavingHand() {
  const reduce = useReduceMotion();
  const [t] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (reduce) return;
    t.setValue(0);
    const animation = Animated.loop(Animated.sequence([
      Animated.timing(t, { toValue: 1, duration: 1500, easing: Easing.linear, useNativeDriver: true }),
      Animated.delay(2700),
    ]));
    animation.start();
    return () => animation.stop();
  }, [reduce, t]);
  const rotate = t.interpolate({ inputRange: [0, 0.15, 0.3, 0.45, 0.6, 0.75, 1], outputRange: ['0deg', '16deg', '-8deg', '16deg', '-6deg', '10deg', '0deg'] });
  return <Animated.Text accessible={false} importantForAccessibility="no" style={{ fontSize: 17, transformOrigin: '70% 75%', transform: [{ rotate }] }}>👋</Animated.Text>;
}

/** One line above the home picture: «يسعد صباحك يا حسن 👋», with the hand waving. */
export function HomeGreeting({ name, color }: { name?: string | null; color: string }) {
  const [[hello, mark], setHello] = useState(() => greetingAt(new Date().getHours()));
  useEffect(() => {
    const id = setInterval(() => setHello((now) => { const next = greetingAt(new Date().getHours()); return next[0] === now[0] ? now : next; }), 60 * 1000);
    return () => clearInterval(id);
  }, []);
  const who = firstName(name);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 5, paddingHorizontal: 4, marginTop: 16, marginBottom: -11 }}>
      <Text numberOfLines={2} style={{ color, fontSize: 17, fontWeight: '900', textAlign: 'right', writingDirection: 'rtl', flexShrink: 1 }}>{who ? `${hello} يا ${who}` : hello}{mark}</Text>
      <WavingHand />
    </View>
  );
}
