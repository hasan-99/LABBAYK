// Pure helpers for price-store-order (no Deno or network imports, so they can be tested with plain Node).

export type Point = { latitude: number; longitude: number };
export type RoadResult = { meters: number; source: "road" | "estimate" };

export function validPoint(latitude: unknown, longitude: unknown): Point | null {
  if (typeof latitude !== "number" || typeof longitude !== "number") return null;
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null;
  return { latitude, longitude };
}

// Same formula as private.haversine_m in the database.
export function straightMeters(a: Point, b: Point): number {
  const rad = Math.PI / 180;
  const dLat = (b.latitude - a.latitude) * rad;
  const dLon = (b.longitude - a.longitude) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin(dLon / 2) ** 2;
  return Math.round(2 * 6371000 * Math.asin(Math.min(1, Math.sqrt(h))));
}

// Roads are longer than the crow flies; used only when the routing service cannot answer.
export const ESTIMATE_FACTOR = 1.3;
export function estimateMeters(a: Point, b: Point): number {
  return Math.ceil(straightMeters(a, b) * ESTIMATE_FACTOR);
}

/** Driving distance in metres out of an OpenRouteService directions answer, or null if it does not look right. */
export function parseOrsDistance(body: unknown): number | null {
  const routes = (body as { routes?: unknown } | null)?.routes;
  if (!Array.isArray(routes) || !routes.length) return null;
  const distance = (routes[0] as { summary?: { distance?: unknown } })?.summary?.distance;
  if (typeof distance !== "number" || !Number.isFinite(distance) || distance < 0 || distance > 2_000_000) return null;
  return Math.round(distance);
}

type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal: AbortSignal }) => Promise<{ ok: boolean; json: () => Promise<unknown> }>;

/**
 * Road distance from OpenRouteService; on any problem (no key, timeout, 429, 5xx, no route, odd answer) the straight-line
 * estimate is returned instead, so the caller always gets a number.
 */
export async function roadDistance(a: Point, b: Point, apiKey: string | undefined, fetcher: FetchLike, timeoutMs = 5000): Promise<RoadResult> {
  const fallback: RoadResult = { meters: estimateMeters(a, b), source: "estimate" };
  if (!apiKey) return fallback;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetcher("https://api.openrouteservice.org/v2/directions/driving-car", {
      method: "POST",
      headers: { Authorization: apiKey, "Content-Type": "application/json", Accept: "application/json" },
      // radiuses -1: snap to the nearest road however far it is (a pin is rarely exactly on the road)
      body: JSON.stringify({ coordinates: [[a.longitude, a.latitude], [b.longitude, b.latitude]], radiuses: [-1, -1], instructions: false, geometry: false }),
      signal: controller.signal,
    });
    if (!response.ok) return fallback;
    const meters = parseOrsDistance(await response.json());
    return meters === null ? fallback : { meters, source: "road" };
  } catch {
    return fallback;
  } finally {
    clearTimeout(timer);
  }
}
