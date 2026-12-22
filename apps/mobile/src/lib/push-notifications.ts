import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as SecureStore from 'expo-secure-store';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { supabase } from './supabase';

const tokenStorageKey = (userId: string) => `labbayk-push-token:${userId}`;
export type PushFailureStage = 'notifications-module' | 'android-channel' | 'permission-check' | 'fcm-token' | 'supabase-registration' | 'local-storage';
async function readStoredPushToken(userId: string): Promise<string | null> {
  try {
    const token = await AsyncStorage.getItem(tokenStorageKey(userId));
    if (token) return token;
  } catch { /* Try secure storage when app storage is unavailable. */ }
  try { return await SecureStore.getItemAsync(tokenStorageKey(userId)); } catch { return null; }
}

async function storePushToken(userId: string, token: string): Promise<void> {
  const key = tokenStorageKey(userId);
  try {
    await SecureStore.setItemAsync(key, token);
  } catch {
    // Remove an old secure token when Keystore cannot replace it; otherwise reads can return
    // that stale value ahead of the new AsyncStorage fallback token.
    try { await SecureStore.deleteItemAsync(key); } catch { /* AsyncStorage remains the fallback source. */ }
  }
  try {
    await AsyncStorage.setItem(key, token);
  } catch {
    try { await AsyncStorage.removeItem(key); } catch { /* The server already has the token. */ }
  }
}

const statusCache = new Map<string, { status: PushRegistrationResult['status']; at: number }>();
const failureStages = new Map<string, PushFailureStage>();
const statusListeners = new Map<string, Set<(status: PushRegistrationResult['status'], failureStage?: PushFailureStage) => void>>();
const inFlightRegistrations = new Map<string, { askPermission: boolean; promise: Promise<PushRegistrationResult> }>();

function rememberPushStatus(userId: string, result: PushRegistrationResult) {
  statusCache.set(userId, { status: result.status, at: Date.now() });
  if (result.status === 'error' && result.failureStage) failureStages.set(userId, result.failureStage);
  else failureStages.delete(userId);
  statusListeners.get(userId)?.forEach((listener) => {
    try { listener(result.status, result.status === 'error' ? result.failureStage : undefined); } catch { /* A view closing during registration must not break the registration. */ }
  });
}

/**
 * Android notification channels. «urgent_ring» is for things somebody must answer (a store's new order, an unanswered
 * store, a driver + store both accepted): maximum importance, the long ring sound and a strong vibration.
 * «order_alerts» is the general channel, also at maximum importance. The sound file ships with the app build
 * (expo-notifications plugin), so a device on an older build keeps the default channel until it updates.
 */
export async function ensureAndroidAlertChannels(): Promise<void> {
  if (Platform.OS !== 'android') return;
  try {
    const Notifications = await import('expo-notifications');
    const create = async (id: string, options: Parameters<typeof Notifications.setNotificationChannelAsync>[1], fallback: Parameters<typeof Notifications.setNotificationChannelAsync>[1]) => {
      try { await Notifications.setNotificationChannelAsync(id, options); } catch { try { await Notifications.setNotificationChannelAsync(id, fallback); } catch { /* the system fallback channel is used */ } }
    };
    await create('order_alerts', { name: 'تنبيهات الطلبات', description: 'تحديثات الطلبات والتنبيهات المهمة', importance: Notifications.AndroidImportance.MAX, vibrationPattern: [0, 400, 200, 400, 200, 400], lightColor: '#B7FF30', lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC, enableVibrate: true, showBadge: true },
      { name: 'تنبيهات الطلبات', importance: Notifications.AndroidImportance.MAX });
    await create('urgent_ring', { name: 'تنبيهات عاجلة (رنين)', description: 'طلب أو عرض جديد، أو شي لازم تردّ عليه فوراً', importance: Notifications.AndroidImportance.MAX, sound: 'order_ring.wav', vibrationPattern: [0, 800, 400, 800, 400, 800, 400, 800], lightColor: '#B7FF30', lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC, enableVibrate: true, bypassDnd: true, audioAttributes: { usage: Notifications.AndroidAudioUsage.ALARM, contentType: Notifications.AndroidAudioContentType.SONIFICATION } },
      { name: 'تنبيهات عاجلة (رنين)', importance: Notifications.AndroidImportance.MAX, sound: 'order_ring.wav' });
  } catch { /* notifications are optional */ }
}

export function peekPushFailureStage(userId: string): PushFailureStage | null {
  return failureStages.get(userId) ?? null;
}

export function subscribePushStatus(userId: string, listener: (status: PushRegistrationResult['status'], failureStage?: PushFailureStage) => void): () => void {
  const listeners = statusListeners.get(userId) ?? new Set();
  listeners.add(listener);
  statusListeners.set(userId, listeners);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) statusListeners.delete(userId);
  };
}

export type PushRegistrationResult =
  | { status: 'enabled'; expoPushToken?: string }
  | { status: 'permission-denied' }
  | { status: 'development-build-required' }
  | { status: 'missing-project-id' }
  | { status: 'unsupported' }
  | { status: 'error'; failureStage?: PushFailureStage };

export async function hasRegisteredPushToken(userId: string): Promise<boolean> {
  try {
    if (Platform.OS === 'web') {
      if (!('serviceWorker' in navigator) || !('PushManager' in window)) return false;
      const registration = await navigator.serviceWorker.getRegistration('/');
      const subscription = await registration?.pushManager.getSubscription();
      if (!subscription || !supabase) return false;
      const { data, error } = await supabase.from('web_push_subscriptions').select('user_id')
        .eq('endpoint', subscription.endpoint).eq('user_id', userId).maybeSingle();
      return !error && !!data;
    }
    return !!await readStoredPushToken(userId);
  } catch {
    return false;
  }
}

export function enablePushNotifications(userId: string, askPermission = true): Promise<PushRegistrationResult> {
  const active = inFlightRegistrations.get(userId);
  if (active) {
    if (!askPermission || active.askPermission) return active.promise;
    return active.promise.then((result) => result.status === 'permission-denied'
      ? enablePushNotifications(userId, true)
      : result);
  }

  let promise: Promise<PushRegistrationResult>;
  promise = registerPushNotifications(userId, askPermission)
    .then((result) => {
      rememberPushStatus(userId, result);
      return result;
    })
    .finally(() => {
      if (inFlightRegistrations.get(userId)?.promise === promise) inFlightRegistrations.delete(userId);
    });
  inFlightRegistrations.set(userId, { askPermission, promise });
  return promise;
}

const WEB_PUSH_KEY = 'labbayk:web-push-public-key';
/** The server's web-push key. It never changes in normal use, so it is asked for once per device. */
async function webPushPublicKey(): Promise<string | null> {
  try { const saved = await AsyncStorage.getItem(WEB_PUSH_KEY); if (saved) return saved; } catch { /* ask the server */ }
  if (!supabase) return null;
  const { data, error } = await supabase.functions.invoke('push-notification', { body: { action: 'get-public-key' } });
  const key = data?.publicKey;
  if (error || typeof key !== 'string' || !key) return null;
  await AsyncStorage.setItem(WEB_PUSH_KEY, key).catch(() => undefined);
  return key;
}

/** On the web: 'default' = never asked, 'denied' = refused, 'unsupported' = this browser cannot (an iPhone page not added to the home screen). */
export function webNotificationPermission(): 'granted' | 'denied' | 'default' | 'unsupported' {
  if (Platform.OS !== 'web') return 'unsupported';
  if (typeof window === 'undefined' || !('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return 'unsupported';
  return Notification.permission;
}

async function registerPushNotifications(userId: string, askPermission: boolean): Promise<PushRegistrationResult> {
  if (Platform.OS !== 'web' && Constants.executionEnvironment === ExecutionEnvironment.StoreClient) {
    return { status: 'development-build-required' };
  }
  if (!supabase) return { status: 'error', failureStage: 'supabase-registration' };

  let failureStage: PushFailureStage = 'notifications-module';
  try {
    if (Platform.OS === 'web') {
      if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return { status: 'unsupported' };
      // Safari (iPhone) shows the permission question only straight from the tap, so nothing is awaited before it.
      let permission = Notification.permission;
      if (permission === 'default' && askPermission) permission = await Notification.requestPermission();
      if (permission !== 'granted') return { status: 'permission-denied' };
      const applicationServerKey = await webPushPublicKey();
      if (!applicationServerKey) return { status: 'error' };
      const registration = await navigator.serviceWorker.register('/sw.js');
      await navigator.serviceWorker.ready;
      let subscription: PushSubscription;
      try {
        subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: decodeBase64Url(applicationServerKey) });
      } catch {
        // A saved key that no longer matches the server's: forget it, the next try asks the server again.
        await AsyncStorage.removeItem(WEB_PUSH_KEY).catch(() => undefined);
        return { status: 'error' };
      }
      const json = subscription.toJSON();
      if (!json.endpoint || !json.keys?.p256dh || !json.keys.auth) return { status: 'error' };
      const { error } = await supabase.from('web_push_subscriptions').upsert({
        endpoint: json.endpoint,
        user_id: userId,
        p256dh: json.keys.p256dh,
        auth: json.keys.auth,
        updated_at: new Date().toISOString(),
      }, { onConflict: 'endpoint' });
      if (error) { await subscription.unsubscribe(); return { status: 'error' }; }
      return { status: 'enabled' };
    }
    const Notifications = await import('expo-notifications');
    const projectId = Constants.easConfig?.projectId ?? Constants.expoConfig?.extra?.eas?.projectId;
    if (!projectId) return { status: 'missing-project-id' };

    if (Platform.OS === 'android') {
      failureStage = 'android-channel';
      try {
        await Notifications.setNotificationChannelAsync('order_updates', {
          name: 'تحديثات الطلبات',
          description: 'تنبيهات عند تغيّر حالة طلبك',
          importance: Notifications.AndroidImportance.HIGH,
          vibrationPattern: [0, 250, 200, 250],
          lightColor: '#B7FF30',
        });
      } catch {
        // Some Android devices reject optional channel settings. Retry with only required fields;
        // even if the OEM still rejects channel creation, continue token registration and let
        // Android use the app's configured fallback channel.
        try {
          await Notifications.setNotificationChannelAsync('order_updates', {
            name: 'تحديثات الطلبات',
            importance: Notifications.AndroidImportance.HIGH,
          });
        } catch { /* Continue with the system fallback channel. */ }
      }
    }

    failureStage = 'permission-check';
    const current = await Notifications.getPermissionsAsync();
    const permission = current.granted || !askPermission ? current : await Notifications.requestPermissionsAsync();
    if (!permission.granted) return { status: 'permission-denied' };

    failureStage = 'fcm-token';
    const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId });
    failureStage = 'supabase-registration';
    const { error } = await supabase.rpc('register_push_token', {
      p_expo_push_token: token,
      p_platform: Platform.OS === 'ios' ? 'ios' : 'android',
    });
    if (error) return { status: 'error', failureStage };

    failureStage = 'local-storage';
    await storePushToken(userId, token);
    return { status: 'enabled', expoPushToken: token };
  } catch {
    return { status: 'error', failureStage };
  }
}

export async function unregisterPushNotifications(userId: string): Promise<void> {
  if (Platform.OS === 'web') {
    if (!('serviceWorker' in navigator)) return;
    const registration = await navigator.serviceWorker.getRegistration('/');
    const subscription = await registration?.pushManager.getSubscription();
    const endpoint = subscription?.endpoint;
    let deleteError: Error | null = null;
    if (endpoint && supabase) {
      const { error } = await supabase.from('web_push_subscriptions').delete().eq('user_id', userId).eq('endpoint', endpoint);
      if (error) deleteError = error;
    }
    await subscription?.unsubscribe();
    if (deleteError) throw deleteError;
    return;
  }
  const token = await readStoredPushToken(userId);
  if (token && supabase) {
    const { error } = await supabase.from('push_tokens').delete()
      .eq('user_id', userId)
      .eq('expo_push_token', token);
    if (error) throw error;
  }
  try { await SecureStore.deleteItemAsync(tokenStorageKey(userId)); } catch { /* Continue clearing fallback storage. */ }
  try { await AsyncStorage.removeItem(tokenStorageKey(userId)); } catch { /* Ignore if there was no fallback token. */ }
}

function decodeBase64Url(value: string): ArrayBuffer {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - value.length % 4) % 4);
  const raw = atob(base64);
  const bytes = new Uint8Array(raw.length);
  for (let index = 0; index < raw.length; index += 1) bytes[index] = raw.charCodeAt(index);
  return bytes.buffer as ArrayBuffer;
}

const refreshedKey = (userId: string) => `labbayk-push-refreshed:${userId}`;
/**
 * Re-sends this device's push token at most once a day (it used to go out on every launch: one Expo
 * request plus one Supabase call while the app was starting on a weak connection).
 */
export async function refreshPushRegistrationIfDue(userId: string, maxAgeMs = 24 * 60 * 60 * 1000): Promise<void> {
  // On the web only a device that already allowed notifications is renewed; asking needs a tap.
  if (Platform.OS === 'web' && webNotificationPermission() !== 'granted') return;
  try {
    const last = Number(await AsyncStorage.getItem(refreshedKey(userId)));
    if (Number.isFinite(last) && last > 0 && Date.now() - last < maxAgeMs) return;
  } catch { /* storage unavailable: refresh as before */ }
  const result = await enablePushNotifications(userId, false);
  if (result.status === 'enabled') await AsyncStorage.setItem(refreshedKey(userId), String(Date.now())).catch(() => undefined);
}

/** Last known registration result per account, so several screens can show it without repeating the check. */
export function peekPushStatus(userId: string): PushRegistrationResult['status'] | null {
  return statusCache.get(userId)?.status ?? null;
}
/** Checks (and, when the permission is already granted, refreshes) this device's push registration. */
export async function checkPushStatus(userId: string, askPermission = false): Promise<PushRegistrationResult['status']> {
  const cached = statusCache.get(userId);
  if (!askPermission && cached && Date.now() - cached.at < 5 * 60 * 1000) return cached.status;
  return (await enablePushNotifications(userId, askPermission)).status;
}
