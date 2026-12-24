import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import * as Updates from 'expo-updates';
import { AppText as Text } from '@/components/AppText';
import { saveResumePoint } from '@/lib/resume-point';
import { hasHardUpdateHold } from '@/lib/update-holds';
import { updateNow, type UpdateNowStep } from '@/lib/update-now';

// «حدّث الآن» in the account pages: the person asks for the newest version themselves and a small line
// under the row says what is happening. Rendered only in an installed build (see `appUpdatesEnabled`).

const two = (n: number) => String(n).padStart(2, '0');
/** Damascus time of the version that is running, the way the rest of the app writes dates. */
function runningSince(): string | null {
  const at = Updates.createdAt instanceof Date ? Updates.createdAt.getTime() : NaN;
  if (!Number.isFinite(at)) return null;
  const d = new Date(at + 3 * 3600000);
  return `${two(d.getUTCDate())}/${two(d.getUTCMonth() + 1)} · ${two(d.getUTCHours())}:${two(d.getUTCMinutes())}`;
}

export type UpdateNowState = { step: UpdateNowStep; working: boolean; hint: string; text: string; bad: boolean; run: () => void };

export function useUpdateNow(): UpdateNowState {
  const { isUpdatePending, downloadProgress } = Updates.useUpdates();
  const [step, setStep] = useState<UpdateNowStep>('idle');
  const pending = useRef(false);
  const running = useRef(false);
  const alive = useRef(true);
  useEffect(() => { pending.current = isUpdatePending; }, [isUpdatePending]);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  // «إنت على آخر نسخة» goes away by itself; a failure stays until the next press.
  useEffect(() => {
    if (step !== 'latest' && step !== 'busy') return;
    const id = setTimeout(() => setStep('idle'), 7000);
    return () => clearTimeout(id);
  }, [step]);
  const run = () => {
    if (running.current) return;
    running.current = true;
    void updateNow({
      check: () => Updates.checkForUpdateAsync(),
      fetch: () => Updates.fetchUpdateAsync(),
      reload: () => Updates.reloadAsync(),
      busy: hasHardUpdateHold,
      pending: () => pending.current,
      tell: (next) => { if (alive.current) setStep(next); },
      wait: (ms) => new Promise((resolve) => { setTimeout(resolve, ms); }),
      beforeRestart: saveResumePoint,
    }).finally(() => { running.current = false; });
  };
  const since = runningSince();
  const part = typeof downloadProgress === 'number' && downloadProgress > 0 && downloadProgress < 1 ? ` ${Math.round(downloadProgress * 100)}%` : '';
  const text = step === 'checking' ? 'عم نشوف إذا في تحديث…'
    : step === 'downloading' ? `عم ينزل التحديث…${part}`
    : step === 'restarting' ? 'التحديث جاهز، التطبيق عم يعيد التشغيل…'
    : step === 'latest' ? 'إنت على آخر نسخة ✓'
    : step === 'busy' ? 'في شي عم ينحفظ أو ينبعت هلق. جرّب بعد ما يخلص.'
    : step === 'failed' ? 'ما قدرنا نحدّث هلق. تأكد من النت وجرّب بعد شوي.'
    : '';
  return {
    step, text, run,
    working: step === 'checking' || step === 'downloading' || step === 'restarting',
    bad: step === 'failed' || step === 'busy',
    hint: since ? `آخر تحديث عندك: ${since}` : 'بيشوف إذا في نسخة أحدث وبينزّلها',
  };
}

/** The label on the row's end: lime while it can be pressed, quiet while it works. */
export function UpdateNowLabel({ state, colors }: { state: UpdateNowState; colors: { accent: string; onAccent: string; raised: string; muted: string } }) {
  return <View style={{ minHeight: 34, paddingHorizontal: 12, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: state.working ? colors.raised : colors.accent }}>
    <Text style={{ color: state.working ? colors.muted : colors.onAccent, fontSize: 12, fontWeight: '900' }}>{state.working ? 'عم يحدّث…' : state.step === 'failed' ? 'جرّب مرة تانية' : 'حدّث الآن'}</Text>
  </View>;
}

/** One small line under the row; nothing while there is nothing to say. */
export function UpdateNowStrip({ state, colors }: { state: UpdateNowState; colors: { text: string; raised: string; accent: string; danger: string } }) {
  if (state.step === 'idle') return null;
  return <View accessibilityLiveRegion="polite" style={{ direction: 'rtl', flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 6, backgroundColor: colors.raised }}>
    {state.working ? <ActivityIndicator size="small" color={colors.accent} /> : null}
    <Text style={{ flex: 1, minWidth: 0, color: state.bad ? colors.danger : colors.text, fontSize: 12, fontWeight: '800', lineHeight: 18 }}>{state.text}</Text>
  </View>;
}
