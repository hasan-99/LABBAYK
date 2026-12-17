// One request at app open instead of five: roles, driver review status, display name, unread
// notification count and the pending announcement all come back from the `app_boot` function.
// Every screen that needs one of them at start shares the same request (and its answer for a few
// seconds). On a database that does not have the function yet, callers get `missing` and fall
// back to the separate reads they used before.
import { isSchemaError } from '@/lib/postgrest-errors';
import { supabase } from '@/lib/supabase';

export const offersPageAnnouncementTitle = 'صفحة العروض الجديدة';

export type AppBoot = {
  roles: string[];
  reviewStatus: string | null;
  displayName: string | null;
  unread: number;
  announcement: { id: number; title: string; body: string } | null;
};
// `missing` = the database has no such function (use the old reads). A plain failure (no
// network, server error) is `ok: false, missing: false`: keep what is on screen.
export type AppBootResult = { ok: true; boot: AppBoot } | { ok: false; missing: boolean };

const SHARE_MS = 5000;
const MISSING_RETRY_MS = 10 * 60 * 1000;
let current: { userId: string; at: number; settled: boolean; promise: Promise<AppBootResult> } | null = null;
let missingAt = 0;

function parse(data: unknown): AppBoot | null {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  const row = data as Record<string, unknown>;
  if (!Array.isArray(row.roles)) return null;
  const announcement = row.announcement && typeof row.announcement === 'object' ? row.announcement as Record<string, unknown> : null;
  return {
    roles: row.roles.filter((role): role is string => typeof role === 'string'),
    reviewStatus: typeof row.review_status === 'string' ? row.review_status : null,
    displayName: typeof row.display_name === 'string' ? row.display_name : null,
    unread: typeof row.unread_notifications === 'number' ? row.unread_notifications : 0,
    announcement: announcement && typeof announcement.id === 'number'
      ? { id: announcement.id, title: String(announcement.title ?? ''), body: String(announcement.body ?? '') }
      : null,
  };
}

async function request(): Promise<AppBootResult> {
  if (!supabase) return { ok: false, missing: false };
  if (Date.now() - missingAt < MISSING_RETRY_MS) return { ok: false, missing: true };
  try {
    const { data, error } = await supabase.rpc('app_boot', { p_announcement_title: offersPageAnnouncementTitle });
    if (error) {
      const missing = isSchemaError(error);
      if (missing) missingAt = Date.now();
      return { ok: false, missing };
    }
    const boot = parse(data);
    return boot ? { ok: true, boot } : { ok: false, missing: false };
  } catch {
    return { ok: false, missing: false };
  }
}

/** The request already on its way (or answered within the last few seconds) for this user, if any. */
export function sharedAppBoot(userId: string): Promise<AppBootResult> | null {
  if (!current || current.userId !== userId) return null;
  if (current.settled && Date.now() - current.at > SHARE_MS) return null;
  return current.promise;
}

/** Joins the request already on its way, or starts one. `fresh` always asks the server again. */
export function loadAppBoot(userId: string, fresh = false): Promise<AppBootResult> {
  const shared = fresh ? null : sharedAppBoot(userId);
  if (shared) return shared;
  const entry = { userId, at: Date.now(), settled: false, promise: request() };
  current = entry;
  void entry.promise.then((result) => {
    entry.settled = true; entry.at = Date.now();
    // A failed answer is not kept: the next caller asks again.
    if (!result.ok && current === entry) current = null;
  });
  return entry.promise;
}
