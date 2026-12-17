// Weak connection and "server is busy" (429 / 502 / 503 / 504) handling shared by the screens.
//
// - failureKind: tells "busy", "no answer" and "the server said no" apart, so the message shown is true.
// - withRetry: sends a call again after a short wait when it was refused as busy or got no answer.
//   Use it only for calls that are safe to send twice (reads, or writes the server de-duplicates).
// - useRetryWhile: a screen whose load failed asks again by itself (5 s, 15 s, 30 s, then every minute)
//   until it succeeds, instead of waiting for the person to pull to refresh.
import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';

import { isNetworkError } from '@/lib/postgrest-errors';

type Outcome = { error: unknown; status?: number };
export type FailureKind = 'busy' | 'offline' | 'other';

/** null = no failure. 'busy' = rate limit or gateway trouble, 'offline' = no answer reached us, 'other' = a real refusal. */
export function failureKind(outcome: Outcome): FailureKind | null {
  if (!outcome.error) return null;
  const status = outcome.status ?? -1;
  if (status === 429 || status === 502 || status === 503 || status === 504) return 'busy';
  if (status === 0 || isNetworkError(outcome.error)) return 'offline';
  return 'other';
}

const sleep = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); });

/**
 * Runs the call, and again (after 1 s, then 3 s) while it fails as busy or without an answer.
 * `unsure` is true when an earlier attempt may have reached the server although no answer came back
 * (anything except a plain 429, which is refused before the server does any work).
 * An attempt that already took long (a timeout) is not repeated: the person has waited enough.
 */
export async function withRetry<T extends Outcome>(run: () => PromiseLike<T>, waits: number[] = [1000, 3000]): Promise<{ result: T; unsure: boolean }> {
  let unsure = false;
  let startedAt = Date.now();
  let result = await run();
  for (const wait of waits) {
    const kind = failureKind(result);
    if (kind !== 'busy' && kind !== 'offline') break;
    if (result.status !== 429) unsure = true;
    if (Date.now() - startedAt > 8000) break;
    await sleep(wait);
    startedAt = Date.now();
    result = await run();
  }
  return { result, unsure };
}

const RETRY_WAITS = [5000, 15000, 30000];
const RETRY_STEADY = 60000;

/**
 * While `failed` is true, calls `retry` after about 5 s, 15 s, 30 s and then every minute. Nothing is sent
 * while the app is in the background; coming back to it retries at once. The waits start over only
 * after the screen has been healthy for a while, so a retry that flips the flag off and on again
 * (loading, then failed again) keeps backing off instead of hammering every 5 seconds.
 */
export function useRetryWhile(failed: boolean, retry: () => void): void {
  const retryRef = useRef(retry);
  useEffect(() => { retryRef.current = retry; }, [retry]);
  const attempt = useRef(0);
  useEffect(() => {
    if (!failed) {
      const settle = setTimeout(() => { attempt.current = 0; }, 20000);
      return () => clearTimeout(settle);
    }
    let timer: ReturnType<typeof setTimeout> | null = null;
    let stopped = false;
    const arm = () => {
      if (stopped) return;
      timer = setTimeout(() => {
        timer = null;
        if (stopped) return;
        // In the background: wait for the person to come back (the listener below fires then).
        if (AppState.currentState !== 'active') return;
        attempt.current += 1;
        retryRef.current();
        arm();
        // A little randomness, so phones that failed together do not all ask again in the same second.
      }, (RETRY_WAITS[attempt.current] ?? RETRY_STEADY) * (0.85 + Math.random() * 0.3));
    };
    arm();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active' || stopped || timer) return;
      retryRef.current();
      arm();
    });
    return () => { stopped = true; if (timer) clearTimeout(timer); subscription.remove(); };
  }, [failed]);
}
