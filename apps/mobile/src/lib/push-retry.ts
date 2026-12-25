/**
 * Tries the notification registration again by itself while it keeps failing. A failure is nearly always a
 * weak connection, so the phone waits a little longer after each miss instead of asking the person to press
 * a retry button. It never asks for the permission and stops on anything that waiting cannot fix
 * (a refused permission, a phone that cannot receive notifications).
 */

/** Waits before each new try. After the last one the loop rests until the app is opened again. */
export const PUSH_RETRY_WAITS_MS = [20_000, 40_000, 80_000, 160_000, 300_000, 300_000, 300_000, 300_000];

type Timer = ReturnType<typeof setTimeout>;

export function createPushRetryLoop({ tryAgain, waits = PUSH_RETRY_WAITS_MS, setTimer = setTimeout, clearTimer = clearTimeout }: {
  /** Runs one registration attempt. Its result comes back through `onStatus`. */
  tryAgain: () => void;
  waits?: readonly number[];
  setTimer?: (run: () => void, ms: number) => Timer;
  clearTimer?: (timer: Timer) => void;
}) {
  let attempt = 0;
  let timer: Timer | null = null;
  let stopped = false;

  const schedule = () => {
    if (stopped || timer !== null || attempt >= waits.length) return;
    timer = setTimer(() => { timer = null; attempt += 1; tryAgain(); }, waits[attempt]);
  };
  const cancel = () => { if (timer !== null) { clearTimer(timer); timer = null; } };

  return {
    /** Every registration result goes through here. */
    onStatus(status: string | null) {
      if (status === 'error') { schedule(); return; }
      cancel();
      if (status === 'enabled') attempt = 0;
    },
    /** The app came back to the front: a phone that ran out of tries gets a fresh round, starting now. */
    onAppOpened(status: string | null) {
      if (stopped || status !== 'error') return;
      cancel(); attempt = 0; tryAgain();
    },
    stop() { stopped = true; cancel(); },
  };
}
