// What must not be interrupted by a new app version taking over.
//
// A new version restarts the app's screens. That is harmless on a quiet screen and harmful in the
// middle of something, so everything that counts as "in the middle of something" is recorded here and
// the updater (app-updates.ts) asks before it restarts. This file imports nothing from the app, so the
// database client, the upload helper and any screen can use it without import loops.
//
// Two kinds:
// - hard: work that would be lost or sent twice (a request being saved, an order being sent, signing in,
//   the camera, an upload). Never waived.
// - soft: an open window or sheet, an inner page, a filled basket (it is kept on the phone and comes
//   back). Waived only after the person was away for a long time, when nobody expects the screen to be
//   as it was left.

type Kind = 'hard' | 'soft';
const holds = new Map<string, Kind>();
const listeners = new Set<() => void>();
let lastChange = 0;

const changed = () => { lastChange = Date.now(); listeners.forEach((listener) => { try { listener(); } catch { /* a listener never breaks a hold */ } }); };

/** While any hold is on, a downloaded version waits. Turning the same key on twice is one hold. */
export function setUpdateHold(key: string, on: boolean, kind: Kind = 'hard') {
  if (on) {
    if (holds.get(key) === kind) return;
    holds.set(key, kind);
  } else if (!holds.delete(key)) return;
  changed();
}

/** Called when the last hold is released (and on every other change), so the updater can look again. */
export function onUpdateHoldsChanged(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export const hasHardUpdateHold = () => { for (const kind of holds.values()) if (kind === 'hard') return true; return false; };
export const hasSoftUpdateHold = () => { for (const kind of holds.values()) if (kind === 'soft') return true; return false; };
/** Names only, for the update report (never what the person typed or did). */
export const updateHoldNames = () => [...holds.keys()].map((key) => key.replace(/[:#].*$/, '')).filter((name, index, all) => all.indexOf(name) === index).slice(0, 6);
export const lastUpdateHoldChange = () => lastChange;

// ---------- requests that change something ----------

let saving = 0;
let lastSavedAt = 0;
let serial = 0;

/** When the last request that changes something finished (0: none yet). */
export const lastSaveFinishedAt = () => lastSavedAt;

/** Marks one piece of saving work; call the returned function when it has finished, however it ended. */
export function beginSaving(): () => void {
  const key = `saving#${++serial}`;
  saving += 1;
  setUpdateHold(key, true);
  let done = false;
  return () => {
    if (done) return;
    done = true;
    saving -= 1;
    lastSavedAt = Date.now();
    setUpdateHold(key, false);
  };
}
export const savingNow = () => saving > 0;

const methodOf = (input: RequestInfo | URL, init?: RequestInit) => (init?.method ?? (typeof Request !== 'undefined' && input instanceof Request ? input.method : 'GET')).toUpperCase();
const urlOf = (input: RequestInfo | URL) => typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
/** The update report itself, and pure reads that happen to use POST, do not count as saving. */
const quietCalls = /\/rest\/v1\/rpc\/(report_app_update|get_delivery_status|app_boot)(\?|$)/;

/**
 * Wraps the database client's fetch: every request that is not a plain read holds the new version back
 * until its answer has arrived. This covers sending an order, a driver accepting or closing one, an
 * admin's action, a shop saving an item, signing in and refreshing the session, without each screen
 * having to remember to say so.
 */
export function holdUpdatesWhileSaving(baseFetch: typeof fetch): typeof fetch {
  return async (input, init) => {
    const method = methodOf(input, init);
    if (method === 'GET' || method === 'HEAD' || quietCalls.test(urlOf(input))) return baseFetch(input, init);
    const finished = beginSaving();
    try { return await baseFetch(input, init); } finally { finished(); }
  };
}
