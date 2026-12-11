import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.119.0";
import { roadDistance, validPoint, type Point, type RoadResult } from "./route.ts";

// Prices a partner-store order by the ROAD distance between the shop pin and the customer's home pin
// (OpenRouteService, free tier). Two calls, both from the signed-in customer's app:
//   { order_id }                  -> prices that order (only its own customer may ask; a second call changes nothing)
//   { store_id, address_id }      -> preview: the distance the customer's cart screen shows before sending
// If the routing service cannot answer, the straight-line distance x 1.3 is used instead, so an order is never stuck.
// Secret: ORS_API_KEY (supabase secrets set ORS_API_KEY=...). Without it every answer is the estimate.

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "X-Frame-Options": "DENY",
};
const json = (body: Record<string, unknown>, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" },
});

function configuredKey(value: string | undefined, legacyName: string) {
  if (value) {
    try {
      const keys = JSON.parse(value) as Record<string, string>;
      if (keys.default) return keys.default;
    } catch { /* fall through to the legacy name */ }
  }
  return Deno.env.get(legacyName);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// A shop-to-home route does not change from one order to the next, so a warm instance remembers it for an hour.
const cache = new Map<string, { at: number; result: RoadResult }>();
const CACHE_MS = 60 * 60 * 1000;
async function distanceFor(a: Point, b: Point): Promise<RoadResult> {
  const key = [a.latitude, a.longitude, b.latitude, b.longitude].map((n) => n.toFixed(5)).join(",");
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.result;
  const result = await roadDistance(a, b, Deno.env.get("ORS_API_KEY"), (url, init) => fetch(url, init));
  if (result.source === "road") {
    if (cache.size > 500) cache.clear();
    cache.set(key, { at: Date.now(), result });
  }
  return result;
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const authorization = request.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) return json({ error: "Authentication required" }, 401);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const publishableKey = configuredKey(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS"), "SUPABASE_ANON_KEY");
  const secretKey = configuredKey(Deno.env.get("SUPABASE_SECRET_KEYS"), "SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !publishableKey || !secretKey) return json({ error: "Pricing service is not configured" }, 503);

  const userClient = createClient(supabaseUrl, publishableKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const admin = createClient(supabaseUrl, secretKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: authData, error: authError } = await userClient.auth.getUser(authorization.slice("Bearer ".length));
  if (authError || !authData.user) return json({ error: "Your session is no longer valid. Sign in again." }, 401);
  const userId = authData.user.id;

  let body: Record<string, unknown>;
  try {
    const text = await request.text();
    if (text.length > 2000) return json({ error: "Request is too large" }, 413);
    body = JSON.parse(text) as Record<string, unknown>;
  } catch {
    return json({ error: "Invalid request" }, 400);
  }

  // ---- preview for the cart screen
  if (typeof body.store_id === "string" && typeof body.address_id === "string") {
    if (!UUID.test(body.store_id) || !UUID.test(body.address_id)) return json({ error: "Invalid request" }, 400);
    const [store, address] = await Promise.all([
      admin.from("stores").select("latitude,longitude").eq("id", body.store_id).eq("visible", true).maybeSingle(),
      admin.from("addresses").select("latitude,longitude").eq("id", body.address_id).eq("user_id", userId).maybeSingle(),
    ]);
    const from = store.data ? validPoint(store.data.latitude, store.data.longitude) : null;
    const to = address.data ? validPoint(address.data.latitude, address.data.longitude) : null;
    if (!from || !to) return json({ meters: null, source: null });
    const result = await distanceFor(from, to);
    return json({ meters: result.meters, source: result.source });
  }

  // ---- price an order
  if (typeof body.order_id !== "string" || !UUID.test(body.order_id)) return json({ error: "Invalid request" }, 400);
  const { data: order, error: orderError } = await admin.from("orders")
    .select("id,customer_id,store_id,status,driver_id,delivery_quote_set_at,delivery_distance_source,pickup_latitude,pickup_longitude,dropoff_latitude,dropoff_longitude")
    .eq("id", body.order_id).maybeSingle();
  if (orderError) return json({ error: "Could not read the order" }, 502);
  if (!order || order.customer_id !== userId) return json({ error: "Order not found" }, 404);
  // Nothing to do for an ordinary order, one already priced/answered, or one that is no longer waiting.
  if (!order.store_id || order.status !== "requested" || order.driver_id || order.delivery_quote_set_at || order.delivery_distance_source) {
    return json({ status: "skipped" });
  }
  let from = validPoint(order.pickup_latitude, order.pickup_longitude);
  if (!from) {
    const store = await admin.from("stores").select("latitude,longitude").eq("id", order.store_id).maybeSingle();
    from = store.data ? validPoint(store.data.latitude, store.data.longitude) : null;
  }
  const to = validPoint(order.dropoff_latitude, order.dropoff_longitude);
  // Without both pins the order simply goes to the administrators, as before.
  if (!from || !to) return json({ status: "no_location" });

  const result = await distanceFor(from, to);
  const { error: priceError } = await admin.rpc("service_price_store_order", { p_order_id: order.id, p_meters: result.meters, p_source: result.source });
  // The sweep in the database prices it within a minute if this write failed.
  if (priceError) return json({ error: "Could not price the order", status: "retry_later" }, 502);
  return json({ status: "priced", meters: result.meters, source: result.source });
});
