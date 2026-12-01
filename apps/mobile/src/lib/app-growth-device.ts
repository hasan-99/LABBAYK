import { Linking, Platform, Share } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { supabase } from '@/lib/supabase';
import {
  PLAY_STORE_MARKET_URL, PLAY_STORE_WEB_URL, SHARE_MESSAGE, onboardingStorageKey, parseReviewPromptState, shouldAutoPromptReview,
  type FeedbackCategory, type OnboardingRole,
} from '@/lib/app-growth';

// Native modules are loaded defensively: a JS bundle running on an older binary without them
// must keep working (the feature simply falls back to opening the store page).
type StoreReviewModule = typeof import('expo-store-review');
type ClipboardModule = typeof import('expo-clipboard');
let storeReview: StoreReviewModule | null = null;
let clipboard: ClipboardModule | null = null;
// eslint-disable-next-line @typescript-eslint/no-require-imports -- a static import would throw on binaries without the module
try { storeReview = require('expo-store-review') as StoreReviewModule; } catch { storeReview = null; }
// eslint-disable-next-line @typescript-eslint/no-require-imports -- same reason as above
try { clipboard = require('expo-clipboard') as ClipboardModule; } catch { clipboard = null; }

// ---------- Onboarding ----------
export async function isOnboardingDone(role: OnboardingRole): Promise<boolean> {
  try { return (await AsyncStorage.getItem(onboardingStorageKey(role))) === 'done'; } catch { return false; }
}
/** True when an earlier version of the app already stored data on this device (theme, account role cache…). */
export async function hasEarlierAppData(): Promise<boolean> {
  try {
    const keys = await AsyncStorage.getAllKeys();
    return keys.some((key) => key === 'labbayk-theme' || key.startsWith('labbayk-role-') || key.startsWith('labbayk:announcement-seen:') || key.startsWith('labbayk:release-note:'));
  } catch { return false; }
}
export async function markOnboardingDone(role: OnboardingRole): Promise<void> {
  try { await AsyncStorage.setItem(onboardingStorageKey(role), 'done'); } catch { /* storage full or unavailable: it shows once more next time */ }
}

// ---------- Store page and review ----------
/** Opens the Google Play listing. Returns false only when no app or browser could open it. */
export async function openStoreListing(): Promise<boolean> {
  if (Platform.OS === 'android') {
    try { await Linking.openURL(PLAY_STORE_MARKET_URL); return true; } catch { /* Play Store app missing: use the web page */ }
  }
  try { await Linking.openURL(PLAY_STORE_WEB_URL); return true; } catch { return false; }
}

const reviewStateKey = 'labbayk:review-prompt';

/** Records the first time the app ran on this device; the automatic prompt waits a few days after it. */
export async function noteAppSeen(now = Date.now()): Promise<void> {
  try {
    const state = parseReviewPromptState(await AsyncStorage.getItem(reviewStateKey));
    if (state.firstSeenAt) return;
    await AsyncStorage.setItem(reviewStateKey, JSON.stringify({ ...state, firstSeenAt: now }));
  } catch { /* ignore */ }
}

let reviewInFlight = false;
/**
 * Asks Google Play for its in-app review card when the timing rules allow it. Google decides whether
 * the card actually appears (quota, closed testing, account), so this never shows any message itself.
 */
export async function maybeRequestInAppReview(completedOrders: number, now = Date.now()): Promise<void> {
  if (Platform.OS !== 'android' || !storeReview || reviewInFlight) return;
  reviewInFlight = true;
  try {
    const state = parseReviewPromptState(await AsyncStorage.getItem(reviewStateKey));
    if (!shouldAutoPromptReview(state, completedOrders, now)) return;
    if (!(await storeReview.isAvailableAsync())) return;
    // Count the attempt before asking so a crash or quota refusal never turns into repeated prompts.
    await AsyncStorage.setItem(reviewStateKey, JSON.stringify({ ...state, lastPromptAt: now, promptCount: state.promptCount + 1 }));
    await storeReview.requestReview();
  } catch { /* Play could not show the card; stay silent */ } finally { reviewInFlight = false; }
}

// ---------- Share ----------
export type ShareOutcome = 'shared' | 'dismissed' | 'error';
export async function shareApp(): Promise<ShareOutcome> {
  try {
    // Android's share sheet sends `message`; the receiving app (WhatsApp, Telegram…) lets the person edit it before sending.
    const result = await Share.share(Platform.OS === 'ios' ? { message: SHARE_MESSAGE } : { message: SHARE_MESSAGE, title: 'شارك تطبيق لَبّيك' }, { dialogTitle: 'شارك تطبيق لَبّيك', subject: 'تطبيق لَبّيك' });
    return result.action === Share.dismissedAction ? 'dismissed' : 'shared';
  } catch (error) {
    // Web: the person closing the browser share sheet is reported as an AbortError, not a failure.
    if ((error as { name?: string } | null)?.name === 'AbortError') return 'dismissed';
    return 'error';
  }
}

export async function copyStoreLink(): Promise<boolean> {
  try {
    if (clipboard) return await clipboard.setStringAsync(PLAY_STORE_WEB_URL);
    if (Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.clipboard) { await navigator.clipboard.writeText(PLAY_STORE_WEB_URL); return true; }
  } catch { /* fall through */ }
  return false;
}

// ---------- Feedback ----------
export function appVersionLabel(): string {
  const version = Constants.expoConfig?.version ?? 'unknown';
  return version.slice(0, 40);
}

export async function submitAppFeedback(input: { clientKey: string; category: FeedbackCategory; message: string }): Promise<{ ok: true } | { ok: false; error: { message?: string; code?: string } }> {
  if (!supabase) return { ok: false, error: { message: 'not configured' } };
  const platform = Platform.OS === 'android' || Platform.OS === 'ios' || Platform.OS === 'web' ? Platform.OS : undefined;
  try {
    const { error } = await supabase.rpc('submit_app_feedback', { p_client_key: input.clientKey, p_category: input.category, p_message: input.message.trim(), p_app_version: appVersionLabel(), p_platform: platform });
    if (error) return { ok: false, error: { message: error.message, code: error.code } };
    return { ok: true };
  } catch (error) {
    return { ok: false, error: { message: error instanceof Error ? error.message : 'network' } };
  }
}
