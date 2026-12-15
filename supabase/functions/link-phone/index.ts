import { createClient } from "npm:@supabase/supabase-js@2.119.0";

const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
};
const reply = (status: string, challenge?: string) =>
  new Response(JSON.stringify({ status, challenge }), { headers });

function generateCode() {
  // Rejection sampling keeps the six-digit codes uniform.
  let n;
  do {
    n = crypto.getRandomValues(new Uint32Array(1))[0];
  } while (n >= 4294000000);
  return String(n % 1000000).padStart(6, "0");
}

async function signature(secret: string, input: string) {
  const bytes = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    bytes.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const result = await crypto.subtle.sign(
    "HMAC",
    key,
    bytes.encode("phone-link:v1:" + input),
  );
  return Array.from(
    new Uint8Array(result),
    (b) => b.toString(16).padStart(2, "0"),
  ).join("");
}

async function deliver(phone: string, otp: string) {
  const sender = Deno.env.get("MSGPLUS_SENDER")?.trim();
  const template_id = Number(Deno.env.get("MSGPLUS_TEMPLATE_ID"));
  const apiKey = Deno.env.get("MSGPLUS_API_KEY");
  const variable = Deno.env.get("MSGPLUS_CODE_VAR")?.trim() || "P1";
  if (!sender || !template_id || !apiKey) return false;
  const response = await fetch("https://sms.msgplus.tech/api/v1/send", {
    method: "POST",
    signal: AbortSignal.timeout(15000),
    headers: {
      Authorization: "Bearer " + apiKey,
      "X-Timestamp": String(Math.floor(Date.now() / 1000)),
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({
      ...(/^\d+$/.test(sender)
        ? { sender_id: Number(sender) }
        : { sender_name: sender }),
      template_id,
      numbers: [phone],
      vars: { [variable]: otp },
    }),
  });
  return response.ok && (await response.json()).success === true;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers });
  if (req.method !== "POST") {
    return new Response(null, { status: 405, headers });
  }
  const token = req.headers.get("Authorization")?.match(/^Bearer (\S+)$/i)?.[1];
  if (!token) return reply("unauthorized");
  try {
    const secret = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, secret, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: { user }, error } = await admin.auth.getUser(token);
    if (error || !user || user.is_anonymous) return reply("unauthorized");
    const body = await req.json();
    if (typeof body.phone !== "string" || !/^\+?9639\d{8}$/.test(body.phone)) {
      return reply("invalid");
    }
    const target = body.phone.replace(/^\+/, "");
    const sending = body.action === "send";
    if (
      !sending && (body.action !== "verify" || typeof body.code !== "string" ||
        !/^\d{6}$/.test(body.code) || typeof body.challenge !== "string" ||
        !/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(body.challenge))
    ) return reply("invalid");
    const challenge = sending ? crypto.randomUUID() : body.challenge;
    const code = sending ? generateCode() : body.code;
    const proof = await signature(
      secret,
      [user.id, target, challenge, code].join(":"),
    );
    async function step(op: string) {
      const result = await admin.rpc("phone_link_step", {
        op,
        uid: user!.id,
        target,
        challenge,
        proof,
      });
      if (result.error) throw new Error("phone link step failed");
      return result.data;
    }
    const status = await step(body.action);
    if (sending) {
      if (status !== "ok") return reply(status);
      if (!await deliver(target, code).catch(() => false)) {
        return reply(await step("cancel"));
      }
      return reply("sent", challenge);
    }
    if (status !== "verified") return reply(status);
    const updated = await admin.auth.admin.updateUserById(user.id, {
      phone: target,
      phone_confirm: true,
    });
    if (updated.error) {
      if (
        updated.error.code === "phone_exists" ||
        await step("verify") === "taken"
      ) return reply("taken");
      return reply("failed");
    }
    if (
      updated.data.user.phone !== target ||
      !updated.data.user.phone_confirmed_at
    ) return reply("failed");
    await step("finish").catch(() =>
      console.warn("Phone challenge cleanup deferred")
    );
    return reply("linked");
  } catch {
    return reply("failed");
  }
});
