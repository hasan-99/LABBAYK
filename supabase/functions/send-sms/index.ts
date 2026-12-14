// Supabase Auth "Send SMS" hook: Supabase calls this with the phone number and the sign-in code,
// and we send the code through RaselSMS (Twilio and the other built-in providers do not reach Syria).
//
// Secrets (Supabase dashboard → Edge Functions → Secrets):
//   RASELSMS_API_KEY       the API key from RaselSMS (dashboard → settings → API key)
//   SEND_SMS_HOOK_SECRET   the secret Supabase shows when the Send SMS hook is created (v1,whsec_…)
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { Webhook } from "npm:standardwebhooks@1.0.0";

const RASELSMS_URL = "https://raselsms.com/api/v2/messages/send";

type HookPayload = { user?: { phone?: string }; sms?: { otp?: string } };

// Supabase reads { error: { http_code, message } } and shows the message to the app.
const fail = (status: number, message: string) => new Response(JSON.stringify({ error: { http_code: status, message } }), {
  status,
  headers: { "Content-Type": "application/json" },
});
const masked = (phone: string) => phone.replace(/\d(?=\d{3})/g, "•");

Deno.serve(async (request) => {
  if (request.method !== "POST") return fail(405, "Method not allowed");
  const apiKey = Deno.env.get("RASELSMS_API_KEY");
  const hookSecret = Deno.env.get("SEND_SMS_HOOK_SECRET");
  if (!apiKey || !hookSecret) {
    console.error("send-sms: RASELSMS_API_KEY or SEND_SMS_HOOK_SECRET is not set");
    return fail(500, "SMS sending is not configured");
  }

  // Only Supabase Auth may ask for a message: check the hook signature.
  const body = await request.text();
  let payload: HookPayload;
  try {
    payload = new Webhook(hookSecret.replace(/^v1,whsec_/, "")).verify(body, Object.fromEntries(request.headers)) as HookPayload;
  } catch {
    return fail(401, "Invalid hook signature");
  }

  const phone = (payload.user?.phone ?? "").replace(/\D/g, "");
  const otp = payload.sms?.otp ?? "";
  if (!phone || !otp) return fail(400, "Missing phone or code");

  try {
    const response = await fetch(RASELSMS_URL, {
      method: "POST",
      headers: {
        "X-API-Key": apiKey,
        "Content-Type": "application/json",
        // The same hook delivery retried never sends a second message.
        "Idempotency-Key": request.headers.get("webhook-id") ?? crypto.randomUUID(),
      },
      body: JSON.stringify({
        to: `+${phone}`,
        channel: "auto",
        messageType: "free_text",
        // One wording for both uses: signing in with the number and confirming a number added to an account.
        content: { text: `رمز التأكيد من لَبّيك: ${otp}\nلا تعطِ هذا الرمز لأحد.` },
      }),
      signal: AbortSignal.timeout(15000),
    });
    const text = await response.text();
    let result: Record<string, unknown> | null = null;
    try { result = JSON.parse(text); } catch { /* not JSON */ }
    const refused = result?.success === false || ["failed", "error", "rejected"].includes(String(result?.status ?? "").toLowerCase());
    if (!response.ok || refused) {
      // The provider's answer (never the code) goes to the function logs, to see why it refused.
      console.error("send-sms: RaselSMS refused", response.status, masked(phone), text.slice(0, 500));
      return fail(502, "Could not send the SMS code");
    }
    console.log("send-sms: sent", masked(phone));
    return new Response(JSON.stringify({}), { status: 200, headers: { "Content-Type": "application/json" } });
  } catch (error) {
    console.error("send-sms: RaselSMS unreachable", masked(phone), String(error));
    return fail(504, "SMS provider did not answer");
  }
});
