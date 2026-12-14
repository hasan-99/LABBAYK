// Supabase Auth "Send SMS" hook: Supabase calls this with the phone number and the sign-in code,
// and we send the code through MsgPlus over Syriatel (Twilio and the other built-in providers do
// not reach Syria). MsgPlus sends approved templates only: the code goes in as a template variable.
//
// Secrets (Supabase dashboard → Edge Functions → Secrets):
//   MSGPLUS_API_KEY        the API key from the MsgPlus dashboard (profile → API key)
//   MSGPLUS_SENDER         the approved sender: its number (sender id) or its exact name
//   MSGPLUS_TEMPLATE_ID    the number of the approved code template
//   MSGPLUS_CODE_VAR       optional: the template variable that holds the code, e.g. P1 (default)
//   SEND_SMS_HOOK_SECRET   the secret Supabase shows when the Send SMS hook is created (v1,whsec_…)
// The MsgPlus dashboard (or GET /api/v1/senders and /api/v1/templates) shows the sender, the
// template number and its variables.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { Webhook } from "npm:standardwebhooks@1.0.0";

const MSGPLUS_URL = "https://sms.msgplus.tech/api/v1/send";

type HookPayload = { user?: { phone?: string; new_phone?: string }; sms?: { otp?: string; phone?: string } };

// Supabase reads { error: { http_code, message } } and shows the message to the app.
const fail = (status: number, message: string) => new Response(JSON.stringify({ error: { http_code: status, message } }), {
  status,
  headers: { "Content-Type": "application/json" },
});
const masked = (phone: string) => phone.replace(/\d(?=\d{3})/g, "•");

Deno.serve(async (request) => {
  if (request.method !== "POST") return fail(405, "Method not allowed");
  const apiKey = Deno.env.get("MSGPLUS_API_KEY");
  const sender = (Deno.env.get("MSGPLUS_SENDER") ?? "").trim();
  const templateId = Number(Deno.env.get("MSGPLUS_TEMPLATE_ID"));
  const codeVar = (Deno.env.get("MSGPLUS_CODE_VAR") ?? "").trim() || "P1";
  const hookSecret = Deno.env.get("SEND_SMS_HOOK_SECRET");
  if (!apiKey || !sender || !Number.isInteger(templateId) || templateId <= 0 || !hookSecret) {
    console.error("send-sms: set MSGPLUS_API_KEY, MSGPLUS_SENDER, MSGPLUS_TEMPLATE_ID and SEND_SMS_HOOK_SECRET");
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

  // Auth supplies the destination in sms.phone. Older hooks may only include user fields.
  // A pending change can coexist with a login, so never guess between two numbers.
  const current = payload.user?.phone;
  const pending = payload.user?.new_phone;
  const destination = payload.sms?.phone ?? (current && pending && current !== pending ? undefined : pending || current);
  const phone = typeof destination === "string" ? destination.replace(/^\+/, "") : "";
  const otp = payload.sms?.otp ?? "";
  if (!phone || !otp) return fail(400, "Missing phone or code");
  // Syrian mobiles only: nobody can make us pay for messages abroad by calling the API directly.
  if (!/^9639\d{8}$/.test(phone)) {
    console.warn("send-sms: refused a non-Syrian number", masked(phone));
    return fail(400, "Only Syrian mobile numbers are supported");
  }

  try {
    const response = await fetch(MSGPLUS_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        // MsgPlus refuses requests more than 5 minutes from its clock (replay protection).
        "X-Timestamp": String(Math.floor(Date.now() / 1000)),
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        // A sender number goes as sender_id, a name as sender_name.
        ...(/^\d+$/.test(sender) ? { sender_id: Number(sender) } : { sender_name: sender }),
        template_id: templateId,
        numbers: [phone],
        vars: { [codeVar]: otp },
      }),
      signal: AbortSignal.timeout(15000),
    });
    const text = await response.text();
    let result: Record<string, unknown> | null = null;
    try { result = JSON.parse(text); } catch { /* not JSON */ }
    if (!response.ok || result?.success !== true) {
      // The provider's answer (it never holds the code) goes to the function logs, to see why it refused.
      console.error("send-sms: MsgPlus refused", response.status, masked(phone), text.slice(0, 500));
      // Their per-minute limit reads in the app as «wait a minute»; anything else as a failed send.
      return fail(response.status === 429 ? 429 : 502, "Could not send the SMS code");
    }
    console.log("send-sms: sent", masked(phone), "sms_log_id", result?.sms_log_id ?? "?");
    return new Response(JSON.stringify({}), { status: 200, headers: { "Content-Type": "application/json" } });
  } catch (error) {
    console.error("send-sms: MsgPlus unreachable", masked(phone), String(error));
    return fail(504, "SMS provider did not answer");
  }
});
