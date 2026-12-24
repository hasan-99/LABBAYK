import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { supabase } from '@/lib/supabase';

/** Delivery opening hours as the database reports them (public.get_delivery_status). */
export type DeliveryStatus = {
  open: boolean;
  /** Why it is closed: outside the daily hours, or closed by an administrator. */
  reason: 'hours' | 'manual' | null;
  /** Minutes from midnight (Damascus), or null when no hours are set. */
  openMinute: number | null;
  closeMinute: number | null;
  closedByAdmin: boolean;
  /** Open by an administrator's press outside the daily hours. */
  forcedOpen: boolean;
  /** Milliseconds from the moment this was read until the next opening / closing; null when unknown. */
  opensIn: number | null;
  closesIn: number | null;
  /** Whether the next opening / closing falls on the server's today or tomorrow (Damascus days). */
  opensDay: 'today' | 'tomorrow' | null;
  closesDay: 'today' | 'tomorrow' | null;
  /** The timed delivery offer, read in the same answer; null on a database without it. */
  timeOffer: TimeOffer | null;
  /** «الأكتر طلباً», read in the same answer; null on a database without it. */
  topOrdered: TopOrdered | null;
  /** «عروض اليوم»: the shops' offers as a row of cards on the home page. Off on a database without it. */
  homeDeals: boolean;
};

/** The items ordered most from the shops, today or over the last seven days. */
export type TopOrderedItem = { itemId: string; storeId: string; name: string; emoji: string; imagePath: string | null; orders: number };
export type TopOrdered = {
  /** Switched on by the owner. */
  enabled: boolean;
  /** Which orders were counted; null when there are too few to show anything. */
  period: 'today' | 'week' | null;
  items: TopOrderedItem[];
};

/** «Delivery for one price between two hours» as the database reports it. */
export type TimeOffer = {
  /** Switched on by the owner (it may still be outside its hours). */
  enabled: boolean;
  /** Running right now: the only state the customer is shown. */
  active: boolean;
  /** Minutes from midnight (Damascus). */
  fromMinute: number;
  toMinute: number;
  feeMinor: number;
  /** Milliseconds from the moment this was read until it starts or ends next; null while switched off. */
  changesIn: number | null;
};

const DAMASCUS_OFFSET = 3 * 60 * 60 * 1000;
const DAY = 24 * 60 * 60 * 1000;
const dayIndex = (time: number) => Math.floor((time + DAMASCUS_OFFSET) / DAY);
const minuteOrNull = (value: unknown) => {
  const n = typeof value === 'number' ? value : NaN;
  return Number.isInteger(n) && n >= 0 && n < 1440 ? n : null;
};
const timeOrNull = (value: unknown) => {
  const time = typeof value === 'string' ? Date.parse(value) : NaN;
  return Number.isFinite(time) ? time : null;
};

/** Reads the offer part of the answer; anything unexpected gives null (treated as "no offer"). */
export function readTimeOffer(value: unknown, now: number | null = null): TimeOffer | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  const fromMinute = minuteOrNull(row.from_minute);
  const toMinute = minuteOrNull(row.to_minute);
  const feeMinor = typeof row.fee_minor === 'number' && Number.isSafeInteger(row.fee_minor) && row.fee_minor >= 0 ? row.fee_minor : null;
  if (typeof row.active !== 'boolean' || fromMinute === null || toMinute === null || feeMinor === null) return null;
  const readAt = now ?? timeOrNull(row.now);
  const changesAt = timeOrNull(row.changes_at);
  return { enabled: row.enabled === true, active: row.active, fromMinute, toMinute, feeMinor, changesIn: readAt !== null && changesAt !== null ? Math.max(0, changesAt - readAt) : null };
}

/** Reads the «most ordered» part of the answer; anything unexpected gives null (treated as "nothing to show"). */
export function readTopOrdered(value: unknown): TopOrdered | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  const text = (v: unknown) => typeof v === 'string' && v ? v : null;
  const items = (Array.isArray(row.items) ? row.items : []).flatMap((entry): TopOrderedItem[] => {
    if (!entry || typeof entry !== 'object') return [];
    const e = entry as Record<string, unknown>;
    const itemId = text(e.item_id), storeId = text(e.store_id), name = text(e.name);
    const orders = typeof e.orders === 'number' && Number.isSafeInteger(e.orders) && e.orders > 0 ? e.orders : null;
    return itemId && storeId && name && orders ? [{ itemId, storeId, name, emoji: text(e.emoji) ?? '🛍️', imagePath: text(e.image_path), orders }] : [];
  });
  const period = row.period === 'today' || row.period === 'week' ? row.period : null;
  return { enabled: row.enabled === true, period: items.length ? period : null, items: period ? items : [] };
}

/** Reads the «عروض اليوم» switch; anything but a clear "on" is off, so the home page keeps the card it always had. */
export function readHomeDeals(value: unknown): boolean {
  return !!value && typeof value === 'object' && !Array.isArray(value) && (value as Record<string, unknown>).enabled === true;
}

/** Reads the database answer; anything unexpected gives null (treated as "no restriction"). */
export function readDeliveryStatus(value: unknown): DeliveryStatus | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  if (typeof row.open !== 'boolean') return null;
  const now = timeOrNull(row.now);
  const opensAt = timeOrNull(row.opens_at);
  const closesAt = timeOrNull(row.closes_at);
  const dayOf = (time: number | null) => now === null || time === null ? null : dayIndex(time) === dayIndex(now) ? 'today' as const : 'tomorrow' as const;
  return {
    open: row.open,
    reason: row.open ? null : row.reason === 'manual' ? 'manual' : 'hours',
    openMinute: minuteOrNull(row.open_minute),
    closeMinute: minuteOrNull(row.close_minute),
    closedByAdmin: row.closed_by_admin === true,
    forcedOpen: row.forced_open === true,
    opensIn: now !== null && opensAt !== null ? Math.max(0, opensAt - now) : null,
    closesIn: now !== null && closesAt !== null ? Math.max(0, closesAt - now) : null,
    opensDay: dayOf(opensAt),
    closesDay: dayOf(closesAt),
    timeOffer: readTimeOffer(row.time_offer, now),
    topOrdered: readTopOrdered(row.top_ordered),
    homeDeals: readHomeDeals(row.home_deals),
  };
}

/** 540 → «9:00 الصبح», 1380 → «11:00 بالليل». */
export function clockLabel(minute: number): string {
  const hour = Math.floor(minute / 60);
  const period = hour < 4 ? 'بالليل' : hour < 12 ? 'الصبح' : hour < 16 ? 'الظهر' : hour < 19 ? 'المسا' : 'بالليل';
  const shown = hour % 12 === 0 ? 12 : hour % 12;
  return `${shown}:${String(minute % 60).padStart(2, '0')} ${period}`;
}

const dayWord = (day: 'today' | 'tomorrow' | null) => day === 'today' ? 'اليوم ' : day === 'tomorrow' ? 'بكرا ' : '';

/** What the customer reads while delivery is closed. */
export function closedCopy(status: DeliveryStatus): { title: string; detail: string; button: string } {
  if (status.reason === 'hours' && status.openMinute !== null) {
    const at = clockLabel(status.openMinute);
    return { title: 'التوصيل مسكّر هلق', detail: `منفتح ${dayWord(status.opensDay)}الساعة ${at}`, button: `التوصيل مسكّر · منفتح ${at}` };
  }
  return { title: 'التوصيل مسكّر هلق', detail: 'منرجع نفتح بأقرب وقت', button: 'التوصيل مسكّر هلق' };
}

/** «التوصيل شغّال لحد الساعة 11:00 بالليل», or '' when there is no closing time. */
export function openUntilLine(status: DeliveryStatus): string {
  return status.open && status.closeMinute !== null && status.closesIn !== null ? `التوصيل شغّال لحد الساعة ${clockLabel(status.closeMinute)}` : '';
}

const read = async (): Promise<DeliveryStatus | null> => {
  if (!supabase) return null;
  try {
    const { data, error } = await supabase.rpc('get_delivery_status');
    return error ? null : readDeliveryStatus(data);
  } catch { return null; }
};

/**
 * The delivery opening state for the customer's home. Read once on open, again when the app comes
 * back to the front (at most once a minute), and by itself at the next opening / closing time.
 * While closed by an administrator there is no known opening time, so it asks every two minutes.
 * Null (not read yet, a database without the feature, or a failure) means "show nothing".
 */
export function useDeliveryStatus(enabled: boolean): { status: DeliveryStatus | null; refresh: () => void } {
  const [status, setStatus] = useState<DeliveryStatus | null>(null);
  const [round, setRound] = useState(0);
  const readAt = useRef(0);
  const refresh = useCallback(() => setRound((value) => value + 1), []);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    readAt.current = Date.now();
    // A failed read keeps what is shown, as a new object so the timer below is set again.
    void read().then((next) => { if (live) setStatus((current) => next ?? (current ? { ...current } : current)); });
    return () => { live = false; };
  }, [enabled, round]);
  useEffect(() => {
    if (!enabled) return;
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active' && Date.now() - readAt.current > 60 * 1000) refresh();
    });
    return () => subscription.remove();
  }, [enabled, refresh]);
  useEffect(() => {
    if (!enabled || !status) return;
    const change = status.open ? status.closesIn : status.opensIn;
    // No known moment of change while closed by hand: ask again every two minutes.
    const hours = change === null ? (status.open ? null : 2 * 60 * 1000) : Math.min(change + 2000, 6 * 60 * 60 * 1000);
    // The timed delivery offer starts and ends at its own hours: ask again then too.
    const offer = status.timeOffer?.changesIn ?? null;
    const offerWait = offer === null ? null : Math.min(offer + 2000, 6 * 60 * 60 * 1000);
    const wait = hours === null ? offerWait : offerWait === null ? hours : Math.min(hours, offerWait);
    if (wait === null) return;
    const timer = setTimeout(refresh, Math.max(wait, 5000));
    return () => clearTimeout(timer);
  }, [enabled, refresh, status]);
  return { status, refresh };
}
