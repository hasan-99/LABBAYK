import { Platform, Share } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { supabase } from '@/lib/supabase';
import {
  PLAY_STORE_WEB_URL, SHARE_MESSAGE, onboardingStorageKey,
  type FeedbackCategory, type OnboardingRole,
} from '@/lib/app-growth';

type ClipboardModule = typeof import('expo-clipboard');
let clipboard: ClipboardModule | null = null;
// eslint-disable-next-line @typescript-eslint/no-require-imports -- same reason as above
try { clipboard = require('expo-clipboard') as ClipboardModule; } catch { clipboard = null; }

// ---------- Onboarding ----------
export async function isOnboardingDone(role: OnboardingRole): Promise<boolean> {
  try { return (await AsyncStorage.getItem(onboardingStorageKey(role))) === 'done'; } catch { return false; }
}
export async function markOnboardingDone(role: OnboardingRole): Promise<void> {
  try { await AsyncStorage.setItem(onboardingStorageKey(role), 'done'); } catch { /* storage full or unavailable: it shows once more next time */ }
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
