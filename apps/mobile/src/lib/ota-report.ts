import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { Platform } from 'react-native';
import * as Updates from 'expo-updates';
import type { EngineEvent, UpdateRef } from '@/lib/ota-engine';
import { noteUpdateMode } from '@/lib/ota-mode';
import { isSchemaError } from '@/lib/postgrest-errors';
import { supabase } from '@/lib/supabase';

// Tells the backend which app version this phone runs, so the app owner can see how far an update has
// spread (the owner's statistics page). Written to be cheap and harmless:
// - one small request when something changed (a version was downloaded, taken, or failed), and
//   otherwise at most one a day;
// - only while signed in, never retried in a loop, and silent when it fails;
// - it never delays or blocks the update itself;
// - no location, no contacts, nothing typed: the version, the phone model and the last update error.

const deviceKey = 'labbayk:ota-device-id';
const sentKey = 'labbayk:ota-report-sent';
/** With nothing new to say, one report a day keeps the phone counted as in use. */
const HEARTBEAT = 20 * 60 * 60_000;
/** A changed state that is not urgent waits at least this long after the previous report. */
const MIN_GAP = 5 * 60_000;
/** A database without the report function: do not ask again for a while. */
const MISSING_FOR = 12 * 60 * 60_000;

export type ReportState = {
  phase: string; failures: number; blockedBy: string | null;
  lastError: { stage: string; error: string; at: number } | null;
  pending: UpdateRef | null; seen: UpdateRef | null;
  lastAttemptAt: number | null; lastCheckOkAt: number | null;
};
type SentNote = { signature: string; at: number };
type QueuedEvent = { type: string; id: string | null; at: number; via?: string; waited_ms?: number | null; download_ms?: number | null; reason?: string };

let deviceId: string | null = null;
let sent: SentNote | null = null;
let sentLoaded = false;
let sending = false;
let missingUntil = 0;
let timer: ReturnType<typeof setTimeout> | null = null;
let readState: (() => ReportState) | null = null;
let latestListener: ((latest: UpdateRef) => void) | null = null;
const queue: QueuedEvent[] = [];

const uuid = () => 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
  const r = Math.floor(Math.random() * 16);
  return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
});
const isUuid = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
const iso = (ms: number | null | undefined) => typeof ms === 'number' && Number.isFinite(ms) && ms > 0 ? new Date(ms).toISOString() : null;

async function device(): Promise<string> {
  if (deviceId) return deviceId;
  let stored: string | null = null;
  try { stored = await AsyncStorage.getItem(deviceKey); } catch { stored = null; }
  if (!isUuid(stored)) {
    stored = uuid();
    try { await AsyncStorage.setItem(deviceKey, stored); } catch { /* a new id next time: one extra row at worst */ }
  }
  deviceId = stored;
  return stored;
}

function phoneModel(): string | null {
  const c = Platform.constants as Record<string, unknown> | undefined;
  if (!c) return null;
  const parts = Platform.OS === 'android' ? [c.Manufacturer ?? c.Brand, c.Model] : [c.systemName, c.interfaceIdiom];
  return parts.filter((part) => typeof part === 'string' && part).join(' ').slice(0, 80) || null;
}
function osVersion(): string | null {
  const c = Platform.constants as Record<string, unknown> | undefined;
  const value = Platform.OS === 'android' ? c?.Release ?? Platform.Version : c?.osVersion ?? Platform.Version;
  return value === undefined || value === null ? null : String(value).slice(0, 30);
}

function describe(state: ReportState) {
  const runningId = Updates.updateId;
  const pendingId = state.pending?.id ?? null;
  const status = pendingId && pendingId !== runningId ? 'pending'
    : state.phase === 'downloading' ? 'downloading'
    : state.failures > 0 && state.lastError ? 'failed'
    : 'current';
  return {
    platform: Platform.OS,
    os: osVersion(),
    model: phoneModel(),
    app_version: (Constants.expoConfig?.version ?? '').slice(0, 20) || null,
    runtime: Updates.runtimeVersion,
    channel: Updates.channel || null,
    update_id: runningId,
    update_created_at: iso(Updates.createdAt?.getTime()),
    embedded: Updates.isEmbeddedLaunch,
    emergency: Updates.isEmergencyLaunch,
    pending_id: pendingId,
    seen_id: state.seen?.id ?? null,
    seen_created_at: iso(state.seen?.createdAt),
    state: status,
    blocked_by: status === 'pending' ? state.blockedBy : null,
    last_check_at: iso(state.lastCheckOkAt),
    failures: state.failures,
    error: state.lastError ? state.lastError.error.slice(0, 200) : null,
    error_stage: state.lastError?.stage ?? null,
    error_at: iso(state.lastError?.at),
  };
}

async function send() {
  timer = null;
  if (sending || !supabase || !readState || Date.now() < missingUntil) return;
  sending = true;
  try {
    const { data: auth } = await supabase.auth.getSession();
    if (!auth.session) return; // signed out: said after the next sign-in
    if (!sentLoaded) {
      sentLoaded = true;
      try { const raw = await AsyncStorage.getItem(sentKey); sent = raw ? JSON.parse(raw) as SentNote : null; } catch { sent = null; }
    }
    const body = describe(readState());
    const signature = [auth.session.user.id, body.update_id, body.pending_id, body.state, body.seen_id, body.error_stage, (body.error ?? '').slice(0, 40), body.blocked_by].join('|');
    const since = sent ? Date.now() - sent.at : Infinity;
    const changed = !sent || sent.signature !== signature;
    if (!queue.length && !(changed && since >= MIN_GAP) && since < HEARTBEAT) return;
    const events = queue.splice(0, queue.length);
    const { data, error } = await supabase.rpc('report_app_update', { p_device_id: await device(), p_report: { ...body, events: events.map((event) => ({ ...event, at: iso(event.at) })) } });
    if (error) {
      if (isSchemaError(error)) missingUntil = Date.now() + MISSING_FOR;
      else queue.unshift(...events.slice(-5)); // kept for the next natural occasion, not retried now
      return;
    }
    sent = { signature, at: Date.now() };
    void AsyncStorage.setItem(sentKey, JSON.stringify(sent)).catch(() => undefined);
    noteUpdateMode(data); // the answer also says which updater the owner chose
    const latest = data && typeof data === 'object' && !Array.isArray(data) ? data as Record<string, unknown> : null;
    if (latest && isUuid(latest.latest_id)) {
      const createdAt = typeof latest.latest_created_at === 'string' ? Date.parse(latest.latest_created_at) : NaN;
      latestListener?.({ id: latest.latest_id.toLowerCase(), createdAt: Number.isFinite(createdAt) ? createdAt : null });
    }
  } catch {
    /* no connection: the next occasion tells the same story */
  } finally {
    sending = false;
  }
}

const plan = (ms: number) => {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => { void send(); }, ms);
};

/** Wires the reporter to the updater. `onLatest` hears which version the backend knows as the newest for this phone. */
export function startUpdateReports(state: () => ReportState, onLatest: (latest: UpdateRef) => void) {
  readState = state;
  latestListener = onLatest;
  plan(12_000);
  const subscription = supabase?.auth.onAuthStateChange((event) => { if (event === 'SIGNED_IN') plan(8_000); });
  return () => { subscription?.data.subscription.unsubscribe(); if (timer) clearTimeout(timer); timer = null; readState = null; latestListener = null; };
}

/** Something happened in the updater. Only what the owner's page shows is kept; the rest just refreshes the state. */
export function noteUpdateEvent(event: EngineEvent) {
  if (!readState) return;
  const at = Date.now();
  if (event.type === 'activated') queue.push({ type: 'activated', id: event.id, at, via: event.via, waited_ms: event.waitedMs, download_ms: event.downloadMs });
  else if (event.type === 'downloaded') queue.push({ type: 'downloaded', id: event.id, at, download_ms: event.ms || null });
  else if (event.type === 'activation-failed') queue.push({ type: 'activation-failed', id: event.id, at, reason: event.reason });
  else if (event.type === 'download-failed' && event.failures === 3) queue.push({ type: 'download-failed', id: readState().seen?.id ?? null, at, reason: event.error });
  else if (event.type === 'up-to-date' || event.type === 'download-started' || event.type === 'activating') { if (!timer) plan(30_000); return; }
  if (queue.length > 8) queue.splice(0, queue.length - 8);
  // A finished download usually turns into "taken" within moments, and that report says both. Only a version
  // that is still waiting a few minutes later is worth a report of its own.
  plan(event.type === 'downloaded' ? 3 * 60_000 : event.type === 'download-failed' ? 15_000 : 4_000);
}

/** The app came back to the screen: a natural occasion for the daily report. */
export function reportOnReturn() { if (readState && !timer) plan(20_000); }
