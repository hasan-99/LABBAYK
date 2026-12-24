import AsyncStorage from '@react-native-async-storage/async-storage';

// When a new app version takes over by itself the screens start again. So that this looks like a blink
// and not like being thrown back to the first page, the tab the person was on is written down right
// before the restart and opened again right after it. Only the tab: nothing typed, no open order.

export const resumePointKey = 'labbayk:ota-resume';
/** A note older than this is from some other day's restart: ignored. */
const FRESH_FOR = 90_000;

export type ResumeRole = 'customer' | 'driver' | 'admin';
let here: { role: ResumeRole; tab: string } | null = null;
let resumed: { role: ResumeRole; tab: string } | null = null;
let screenChangedAt = 0;

/** Each role's screen says which of its tabs is showing. */
export function noteScreen(role: ResumeRole, tab: string) {
  if (here && here.role === role && here.tab === tab) return;
  here = { role, tab };
  screenChangedAt = Date.now();
}
/** When the person last moved to another tab (0: not yet). Whatever was typed before that was left behind. */
export const lastScreenChangeAt = () => screenChangedAt;

export async function saveResumePoint() {
  if (!here) return;
  try { await AsyncStorage.setItem(resumePointKey, JSON.stringify({ at: Date.now(), ...here })); } catch { /* the app simply opens on its first tab */ }
}

/** Called once at start with what storage held under `resumePointKey`. */
export function loadResumePoint(raw: string | null | undefined) {
  if (!raw) return;
  void AsyncStorage.removeItem(resumePointKey).catch(() => undefined);
  try {
    const note = JSON.parse(raw) as { at?: unknown; role?: unknown; tab?: unknown };
    if (typeof note.at !== 'number' || Date.now() - note.at > FRESH_FOR || Date.now() < note.at) return;
    if ((note.role === 'customer' || note.role === 'driver' || note.role === 'admin') && typeof note.tab === 'string') resumed = { role: note.role, tab: note.tab };
  } catch { /* not ours */ }
}

/** The tab to open on: the one from before the restart when it is one of `allowed`, otherwise `fallback`. */
export function resumeTab<T extends string>(role: ResumeRole, allowed: readonly T[], fallback: T): T {
  if (!resumed || resumed.role !== role) return fallback;
  const tab = resumed.tab;
  resumed = null;
  return (allowed as readonly string[]).includes(tab) ? tab as T : fallback;
}
