// The home page's living banner: which of its four times of day it is, the colours of each and the words.
// The street pictures in assets/images/hero are drawn from these colours with delivery-scene's layers.
import { PALETTES, type ScenePalette } from './delivery-scene';

export type HeroTime = 'dawn' | 'day' | 'dusk' | 'night';
export const HERO_TIMES: HeroTime[] = ['dawn', 'day', 'dusk', 'night'];

/** Phone's local hour: morning 5:00-10:59, day 11:00-16:59, sunset 17:00-18:59, night otherwise. */
export function heroTime(hour: number): HeroTime {
  return hour >= 5 && hour < 11 ? 'dawn' : hour >= 11 && hour < 17 ? 'day' : hour >= 17 && hour < 19 ? 'dusk' : 'night';
}

export const HERO_PALETTES: Record<HeroTime, ScenePalette> = {
  dawn: { sky: ['#F5B076', '#FFD49B', '#FFF0CC'], far: '#EDBE93', mid: '#CC9473', near: '#8F5E4A', street: '#3B2A26', win: '#63392B', winOff: '#7F5241', lamp: 0 },
  day: { sky: ['#8BDD18', '#B7FF30', '#E6FFAE'], far: '#A2DD72', mid: '#63B24E', near: '#327D40', street: '#1D3A26', win: '#1F5A2C', winOff: '#3F8F4C', lamp: 0 },
  dusk: PALETTES.dusk,
  night: PALETTES.night,
};

/** Greeting, headline and one more line for each time of day. */
export const HERO_LINES: Record<HeroTime, [string, string, string]> = {
  dawn: ['صباح الخير', 'شو ناقصك عالصبح؟', 'فطورك وخبزك السخن علينا.'],
  day: ['يعطيك العافية', 'كل شي ناقصك، بطلب واحد.', 'اطلب هلق واستلم بسرعة.'],
  dusk: ['مسا الخير', 'شو ناقص البيت قبل العشا؟', 'منجيبو قبل ما تحط السفرة.'],
  night: ['سهرة طيبة', 'تسالي السهرة علينا.', 'بزر، عصير، حلو… لباب البيت.'],
};
