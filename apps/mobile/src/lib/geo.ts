// Small location helpers shared by the customer, driver, store-owner and admin screens.
// Distances are straight-line (haversine), the same formula the database uses to price store orders.

export type LatLng = { latitude: number; longitude: number };

/** Coordinates as they come back from the database (either field can be missing on older rows). */
export function toLatLng(latitude: number | null | undefined, longitude: number | null | undefined): LatLng | null {
  if (typeof latitude !== 'number' || typeof longitude !== 'number') return null;
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null;
  return { latitude, longitude };
}

export function distanceMeters(a: LatLng, b: LatLng): number {
  const rad = Math.PI / 180;
  const dLat = (b.latitude - a.latitude) * rad;
  const dLon = (b.longitude - a.longitude) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin(dLon / 2) ** 2;
  return Math.round(2 * 6371000 * Math.asin(Math.min(1, Math.sqrt(h))));
}

/** "850 م" under a kilometre, "3٫2 كم" above. */
export function formatDistance(meters: number): string {
  if (meters < 1000) return `${Math.max(50, Math.round(meters / 50) * 50)} م`;
  return `${(meters / 1000).toFixed(1).replace('.', '٫')} كم`;
}

/** Rough ride time at city speed; only used for the "driver is close" card, never for anything the customer pays. */
export function etaMinutes(meters: number): number {
  const cityKmH = 18;
  return Math.max(1, Math.round((meters / 1000 / cityKmH) * 60));
}

/** Opens the place in Google Maps (or whatever maps app the phone offers). */
export function mapsUrl(point: LatLng, label?: string): string {
  const q = `${point.latitude},${point.longitude}`;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(label ? `${q}(${label})` : q)}`;
}

/** Turn-by-turn route from where the phone is now to the place. */
export function mapsDirectionsUrl(point: LatLng): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${point.latitude},${point.longitude}&travelmode=driving`;
}

/** Damascus city centre, used only to open the map picker somewhere sensible before the phone location is known. */
export const DAMASCUS: LatLng = { latitude: 33.5138, longitude: 36.2765 };

// The delivery fee a store order gets without an administrator (same rule as the database function).
export const NEAR_LIMIT_M = 3000;
export const FAR_LIMIT_M = 5000;
export const NEAR_FEE = 15000;
export const MID_FEE = 20000;
export function autoDeliveryFee(meters: number): number | null {
  if (meters < NEAR_LIMIT_M) return NEAR_FEE;
  if (meters <= FAR_LIMIT_M) return MID_FEE;
  return null;
}

// Delivery works in Damascus and Rif Dimashq only. A pin outside this box is refused (the database enforces the same box),
// which catches the obvious mistakes: a pin dropped in another city, at (0,0) or in the sea.
export const SERVICE_AREA = { minLat: 32.9, maxLat: 34.2, minLon: 35.7, maxLon: 37.4 } as const;
export function inServiceArea(point: LatLng): boolean {
  return point.latitude >= SERVICE_AREA.minLat && point.latitude <= SERVICE_AREA.maxLat
    && point.longitude >= SERVICE_AREA.minLon && point.longitude <= SERVICE_AREA.maxLon;
}
