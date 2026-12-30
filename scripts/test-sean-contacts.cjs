// Exercise both job APIs without application credentials, a network or payments.
const assert = require("node:assert/strict");
const ts = require("typescript");
const fs = require("node:fs");
const { NextRequest } = require("next/server");
const job = {
  id: "job",
  user_id: "buyer",
  country_code: "IE",
  category_slug: "demenagement",
  status: "submitted",
  job_description: "Move sofa",
  request_visibility: "public",
  email: "private@example.com",
  phone: "0001234567",
  address: "12 Private Place",
  city: "Dublin",
  postal_code: "D01TEST",
  latitude: 52.55555,
  longitude: -6.11111,
  session_id: "secret",
  future_sensitive_field: "hidden",
};
const bid = {
  id: "bid",
  provider_id: "seller",
  amount: 100,
  inquiry_id: job.id,
  status: "pending",
  visit_verification_code: "secret-pin",
};
const db = {
  service_inquiries: [job],
  bids: [bid],
  sellers: [{ id: "seller", country_code: "IE" }],
  inquiry_service_answers: [
    { inquiry_id: "job", answers: [{ questionId: "floor", label: "Delivery floor", answer: "2B" }] },
  ],
};
let viewer = "seller";
const client = {
  auth: { getUser: async () => ({ data: { user: viewer ? { id: viewer } : null } }) },
  from(table) {
    let rows = db[table] || [];
    const q = {
      select: () => q,
      order: () => q,
      limit: () => q,
      in: () => q,
      eq: (k, v) => {
        rows = rows.filter((row) => row[k] === v);
        return q;
      },
      neq: (k, v) => {
        rows = rows.filter((row) => row[k] !== v);
        return q;
      },
      maybeSingle: async () => ({ data: rows[0] }),
      then: (res, rej) => Promise.resolve({ data: rows }).then(res, rej),
    };
    return q;
  },
};
const dependencies = {
  "@/lib/supabase/server": { createServerSupabaseClient: async () => client },
  "@/lib/supabase/admin": { createAdminSupabaseClient: () => client },
  "@/lib/anyjob-select": { isAnyJobSelectInquiry: () => false },
  "@/lib/badges/buyer-trust": {
    getBuyerTrustForUsers: async () => new Map([["buyer", { kycVerified: true }]]),
  },
  "@/lib/provider-stats": { getProviderStatsMap: async () => new Map() },
  "@/lib/location/market-location": { viewerCountryCode: async () => "IE" },
  "@/lib/analytics/listing-impressions": { recordListingImpressions: async () => {} },
  "@/lib/booking-token": { calculateBookingTokenBreakdown: () => ({ buyerTotal: 100 }) },
  "@/lib/payments/fees": { feesFor: async () => ({}), paidFees: async () => new Map() },
};
function route(file) {
  const exports = {};
  new Function(
    "exports",
    "require",
    ts.transpileModule(fs.readFileSync(file, "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText,
  )(exports, (k) => dependencies[k] ?? require(k));
  return exports.GET;
}
const list = route("src/app/api/jobs/route.ts");
const detail = route("src/app/api/jobs/[id]/route.ts");
const req = new NextRequest("http://localhost/api/jobs/job");
async function get(id, status = 200) {
  viewer = id;
  const res = await detail(req, { params: Promise.resolve({ id: job.id }) });
  const json = await res.json();
  assert.equal(res.status, status, JSON.stringify(json));
  return json.job;
}
(async () => {
  const result = await (await list(req)).json();
  assert.equal(result.jobs.length, 1);
  assert.equal(result.jobs[0].address, "Dublin, D01 area");
  for (const key of [
    "email",
    "phone",
    "session_id",
    "latitude",
    "longitude",
    "user_id",
    "future_sensitive_field",
  ])
    assert.ok(!(key in result.jobs[0]), key);
  for (const id of [null, "other", "seller"]) {
    const data = await get(id);
    assert.equal(data.location.exactAddressVisible, false);
    assert.deepEqual(data.serviceAnswers, []);
    assert.doesNotMatch(
      JSON.stringify(data),
      /private@example|0001234567|12 Private Place|secret-pin|D01TEST/,
    );
  }
  bid.status = "accepted";
  const provider = await get("seller");
  assert.equal(provider.client.email, job.email);
  assert.equal(provider.client.phone, job.phone);
  assert.equal(provider.location.address, job.address);
  assert.equal(provider.serviceAnswers[0].answer, "2B");
  assert.equal(provider.my_bid.visit_verification_code, "secret-pin");
  assert.equal((await get("buyer")).offers[0].visitVerificationCode, "secret-pin");
  for (const id of ["other", null])
    assert.doesNotMatch(
      JSON.stringify(await get(id)),
      /private@example|0001234567|12 Private Place|secret-pin|D01TEST/,
    );
  for (const status of [
    "pending",
    "pending_for_review",
    "needs_more_info",
    "more_info_needed",
    "rejected",
    "draft",
  ]) {
    job.status = status;
    await get(null, 404);
    await get("other", 404);
    await get("buyer");
  }
  job.request_visibility = "private";
  job.target_provider_id = "seller";
  await get("seller");
  await get("other", 404);
  console.log(
    "PASS: job list allowlist, review visibility, accepted-only contact/answers, private requests and visit codes",
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
