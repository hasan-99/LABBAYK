import { useEffect, useState } from 'react';
import { AppText as Text } from '@/components/AppText';

/** The greeting that fits the hour on the customer's phone. */
const greetingAt = (hour: number) => hour >= 5 && hour < 12 ? ['يسعد صباحك', ''] : hour >= 12 && hour < 17 ? ['شو ناوي تتغدا اليوم', '؟'] : ['جاهز نوصّلك تسالي للسهرة', '؟'];

/** The first name only, so the greeting stays on one line. */
const firstName = (name: string | null | undefined) => (name ?? '').trim().split(/\s+/)[0]?.slice(0, 14) ?? '';

/** One line above the home picture: «يسعد صباحك يا حسن 👋». */
export function HomeGreeting({ name, color }: { name?: string | null; color: string }) {
  const [[hello, mark], setHello] = useState(() => greetingAt(new Date().getHours()));
  useEffect(() => {
    const id = setInterval(() => setHello((now) => { const next = greetingAt(new Date().getHours()); return next[0] === now[0] ? now : next; }), 60 * 1000);
    return () => clearInterval(id);
  }, []);
  const who = firstName(name);
  return <Text numberOfLines={2} style={{ color, fontSize: 17, fontWeight: '900', textAlign: 'right', writingDirection: 'rtl', paddingHorizontal: 4, marginTop: 16, marginBottom: -11 }}>{who ? `${hello} يا ${who}` : hello}{mark} 👋</Text>;
}
