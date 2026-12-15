// From repo root, use Node 24 with @electric-sql/pglite@0.6.3 installed alongside this script.
// Runs the real SQL and handler against an in-memory database. Auth and SMS are simulated.
import { PGlite } from "@electric-sql/pglite";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
const db = new PGlite();
await db.exec(
  "create schema auth;create schema private;create role anon;create role authenticated;create role service_role;create table auth.users(id uuid primary key, phone text unique);",
);
await db.exec(
  readFileSync(
    "supabase/migrations/20261215060000_phone_link_challenges.sql",
    "utf8",
  ),
);
const users = Array.from({ length: 8 }, () => crypto.randomUUID());
for (const id of users) {
  await db.query("insert into auth.users(id) values($1)", [id]);
}
let handle, otp;
const client = {
  auth: {
    getUser: async (id) => ({
      data: { user: users.includes(id) ? { id } : null },
    }),
    admin: {
      updateUserById: async (id, { phone }) => {
        try {
          await db.query("update auth.users set phone=$1 where id=$2", [
            phone,
            id,
          ]);
          return { data: { user: { phone, phone_confirmed_at: true } } };
        } catch {
          return { error: { code: "phone_exists" } };
        }
      },
    },
  },
  rpc: async (_, p) => ({
    data:
      (await db.query("select public.phone_link_step($1,$2,$3,$4,$5) as r", [
        p.op,
        p.uid,
        p.target,
        p.challenge,
        p.proof,
      ])).rows[0].r,
  }),
};
new Function(
  "Deno",
  "createClient",
  "fetch",
  stripTypeScriptTypes(
    readFileSync("supabase/functions/link-phone/index.ts", "utf8").replace(
      /^import .*$/gm,
      "",
    ),
  ),
)(
  { serve: (f) => handle = f, env: { get: () => "1" } },
  () => client,
  async (_, p) => {
    otp = JSON.parse(p.body).vars["1"];
    return Response.json({ success: true });
  },
);
const call = async (i, phone, challenge, code) =>
  (await handle(
    new Request("https://example.org", {
      method: "POST",
      headers: { authorization: "Bearer " + users[i] },
      body: JSON.stringify({
        phone,
        action: challenge ? "verify" : "send",
        challenge,
        code,
      }),
    }),
  )).json();
const p = "963900000000";
assert.equal((await call(9, p)).status, "unauthorized");
const send = async (i, phone = p) => {
  let res = await call(i, phone);
  assert.equal(res.status, "sent");
  return [res.challenge, otp];
};
const a = await send(0), b = await send(1);
assert.equal((await call(0, p)).status, "limited");
assert.equal((await call(1, p, ...a)).status, "invalid");
assert.equal((await call(1, p, ...b)).status, "linked");
assert.equal((await call(0, p, ...a)).status, "taken");
assert.equal((await call(1, p, ...b)).status, "taken");
const q = "963900000001", c = await send(2, q);
for (let i = 1; i <= 5; i++) {
  assert.equal(
    (await call(2, q, c[0], c[1] === "111111" ? "222222" : "111111")).status,
    i === 5 ? "locked" : "invalid",
  );
}
assert.equal((await call(2, q, ...c)).status, "locked");
const d = await send(3, q);
await db.exec(
  "update private.phone_link_challenges set issued=now()-interval '6 min'",
);
assert.equal((await call(3, q, ...d)).status, "expired");
const e = await send(4, q), f = await send(5, q);
assert.deepEqual(
  (await Promise.all([call(4, q, ...e), call(5, q, ...f)])).map((x) => x.status)
    .sort(),
  ["linked", "taken"],
);
await db.close();
console.log("passed");
