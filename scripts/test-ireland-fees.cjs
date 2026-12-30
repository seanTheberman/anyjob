const fs = require("node:fs");
const assert = require("node:assert/strict");
const ts = require("typescript");
const { NextRequest } = require("next/server");

const mocks = { "server-only": {} };
function load(file) {
  const output = ts.transpileModule(fs.readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  new Function("exports", "require", output)(exports, (name) => {
    if (name in mocks) return mocks[name];
    if (name.startsWith("@/")) return load("src/" + name.slice(2) + ".ts");
    if (name.startsWith("."))
      return load(require("node:path").resolve(require("node:path").dirname(file), name + ".ts"));
    return require(name);
  });
  return exports;
}
const path = "src/lib/booking-token.ts";
assert.equal(fs.readFileSync(path, "utf8"), fs.readFileSync("anyjob-mobile/" + path, "utf8"));
const {
  DEFAULT_FEES,
  FEE_KEY,
  calculateBookingTokenBreakdown: quote,
  parseFees,
  feeDraft,
  feesFromDraft,
} = load(path);
const plain = { rules: DEFAULT_FEES, expiresAt: null };
const member = { ...plain, expiresAt: "2099-12-31" };
for (const [price, fee] of [
  [1, 2.95],
  [29.99, 2.95],
  [30, 5.95],
  [59.99, 5.95],
  [60, 7.95],
  [89.99, 7.95],
  [90, 12.95],
  [119.99, 12.95],
  [120, 15.95],
  [149.99, 15.95],
  [150, 17.95],
  [179.99, 17.95],
  [180, 19.95],
  [9999, 19.95],
]) {
  const b = quote(price, plain);
  assert.equal(b.connectionFee, fee);
  assert.equal(b.onsiteDue, price);
  assert.equal(quote(price, member).connectionFee, 0);
  assert.equal(quote(price, member).bookingToken, b.platformFee);
}
assert.equal(quote(100, plain).bookingToken, 27.95);
assert.equal(quote(100, member).buyerTotal, 115);
assert.equal(quote(100, { ...member, country: "GB" }).bookingToken, 20);
assert.equal(quote(100, { ...member, expiresAt: "2000-01-01" }).bookingToken, 27.95);
assert.equal(quote(10.1, plain).platformFee, 1.52);
assert.equal(quote(0, plain).bookingToken, 0);
assert.deepEqual(feesFromDraft(feeDraft(DEFAULT_FEES)), DEFAULT_FEES);
assert.throws(() => feesFromDraft({ ...feeDraft(DEFAULT_FEES), annual: "39.995" }));
for (const change of [
  { rateBps: 10001 },
  { rateBps: -1 },
  { annualCents: 0 },
  { bands: [] },
  { bands: [{ from: 0, fee: -1 }] },
  {
    bands: [
      { from: 0, fee: 1 },
      { from: 0, fee: 5 },
    ],
  },
])
  assert.throws(() => parseFees(JSON.stringify({ ...DEFAULT_FEES, ...change })));

let signedIn = true,
  admin = false,
  saved,
  sessionInput,
  active = false;
const receipts = new Map();
const db = {
  from(table) {
    if (table === "admin_settings")
      return {
        upsert: async (rows) => {
          saved = rows[0].value;
          return {};
        },
      };
    assert.equal(table, "payment_transactions");
    const q = {
      select: () => q,
      eq: () => q,
      gt: () => q,
      order: () => q,
      limit: async () => ({ data: active ? [{ metadata: { expires_at: member.expiresAt } }] : [] }),
      upsert: async (row, opts) => {
        assert.equal(opts.ignoreDuplicates, true);
        if (!receipts.has(row.stripe_checkout_session_id)) receipts.set(row.stripe_checkout_session_id, row);
        return {};
      },
    };
    return q;
  },
  rpc: async (name) => {
    assert.equal(name, "booking_fee_account_v1");
    return { data: null };
  },
};
mocks["@/lib/auth/admin-api"] = {
  getAdminApiUser: async () => (admin ? { id: "admin" } : null),
  adminForbidden: () => new Response(null, { status: 403 }),
  logAdminAction: async () => {},
};
mocks["@/lib/supabase/admin"] = { createAdminSupabaseClient: () => db };
mocks["@/lib/cms/read-settings"] = { readSettings: async () => new Map([[FEE_KEY, saved]]) };
mocks["@/lib/supabase/server"] = {
  createServerSupabaseClient: async () => ({
    auth: { getUser: async () => ({ data: { user: signedIn ? { id: "buyer" } : null } }) },
  }),
};
mocks["@/lib/stripe/server"] = {
  getStripe: () => ({
    checkout: {
      sessions: {
        create: async (input) => {
          sessionInput = input;
          return { url: "https://example.invalid" };
        },
      },
    },
  }),
};
const save = load("src/app/api/admin/settings/route.ts").POST;
const buy = load("src/app/api/payments/connection-pass/route.ts").POST;
const { fulfillPass } = load("src/lib/payments/connection-pass.ts");
const { feesFor, originalFee } = load("src/lib/payments/fees.ts");
const post = (obj) => new NextRequest("http://localhost", { method: "POST", body: JSON.stringify(obj) });
const edit = (rules) => save(post({ settings: [{ key: FEE_KEY, value: JSON.stringify(rules) }] }));
(async () => {
  const edited = {
    rateBps: 1250,
    annualCents: 4500,
    bands: [
      { from: 0, fee: 300 },
      { from: 10000, fee: 800 },
    ],
  };
  assert.equal((await edit(edited)).status, 403);
  admin = true;
  assert.equal((await edit({ ...edited, annualCents: -1 })).status, 400);
  assert.equal((await edit(edited)).status, 200);
  assert.equal(quote(100, await feesFor("buyer")).bookingToken, 20.5);
  assert.equal(originalFee(100, 27.95).buyerTotal, 127.95);
  const purchase = (annualCents = 4500) => buy(post({ client: "mobile", annualCents }));
  signedIn = false;
  assert.equal((await purchase()).status, 401);
  signedIn = true;
  assert.equal((await purchase(3999)).status, 409);
  assert.equal((await purchase()).status, 200);
  assert.equal(sessionInput.line_items[0].price_data.unit_amount, 4500);
  const session = {
    ...sessionInput,
    created: Date.parse("2028-02-29T09:00:00Z") / 1000,
    payment_status: "paid",
    amount_total: 4500,
    currency: "eur",
    id: "cs_pass",
  };
  for (const patch of [
    { amount_total: 50 },
    { payment_status: "unpaid" },
    { currency: "usd" },
    { client_reference_id: "someone" },
  ]) {
    await assert.rejects(() => fulfillPass({ ...session, ...patch }));
  }
  assert.equal(receipts.size, 0);
  await fulfillPass(session);
  const row = receipts.get("cs_pass");
  assert.equal(row.metadata.expires_at, "2029-02-28T09:00:00.000Z");
  assert.equal(row.amount, 45);
  active = true;
  assert.equal((await purchase()).status, 409);
  assert.equal(quote(100, await feesFor("buyer")).bookingToken, 12.5);
  row.status = "refunded";
  await fulfillPass(session);
  assert.equal(receipts.size, 1);
  assert.equal(receipts.get("cs_pass").status, "refunded");
  console.log("PASS Ireland ranges, mobile parity, edits, pass checkout, verification, expiry and replay.");
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
