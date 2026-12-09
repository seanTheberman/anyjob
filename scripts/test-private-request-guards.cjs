const fs = require('node:fs');
const assert = require('node:assert/strict');
const ts = require('typescript');
const termsModule={exports:{}};
new Function('exports','require','module',ts.transpileModule(fs.readFileSync('src/lib/legal/job-posting-terms.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText)(termsModule.exports,require,termsModule);
const terms=termsModule.exports;
const { NextRequest } = require('next/server');
function load(file, mocks) {
  const m = { exports: {} };
  new Function('exports', 'require', 'module', ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText)(m.exports, name => name in mocks ? mocks[name] : require(name), m);
  return m.exports;
}
async function scenario({ blocked = false, country = 'IE', providerId = 'seller', user = 'buyer', consent = { terms_accepted: true, terms_version: terms.JOB_POSTING_TERMS_VERSION } } = {}) {
  let inserts = 0, conversations = 0, notifications = 0;
  const admin = { from: table => {
    const q = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: table === 'sellers' ? { id: providerId, country_code: country } : {} }), insert: (values) => { assert.equal(values.terms_version,terms.JOB_POSTING_TERMS_VERSION); assert.equal(values.terms_url,'/terms-of-use'); assert.ok(Number.isFinite(Date.parse(values.terms_accepted_at))); inserts++; return q; }, single: async () => ({ data: { id: 'inquiry', user_id: user } }) };
    return q;
  } };
  const mocks = {
    '@/lib/legal/job-posting-terms':terms,
    '@/lib/supabase/server': { createServerSupabaseClient: async () => ({ auth: { getUser: async () => ({ data: { user: user ? { id: user, email: 'qa@example.invalid' } : null } }) } }) },
    '@/lib/supabase/admin': { createAdminSupabaseClient: () => admin },
    '@/lib/safety/blocks': { usersHaveBlockedEachOther: async () => blocked },
    '@/lib/location/market-location': { MarketLocationError: class extends Error {}, reviewMarketLocationForUser: () => ({ countryCode: 'IE', country: 'Ireland', city: 'Dublin', postalCode: 'QA' }), persistUserMarketLocation: async () => {} },
    '@/lib/notifications/email-functions': { scheduleJobEvent: () => { notifications++; } },
    '@/lib/private-requests': { createPrivateRequestConversation: async () => { conversations++; return { id: 'conversation' }; } },
  };
  const route = load('src/app/api/mobile/requests/route.ts', mocks);
  const response = await route.POST(new NextRequest('http://localhost/api/mobile/requests', { method: 'POST', body: JSON.stringify({ ...consent, category: 'menage', subcategory: 'menage-regulier', serviceType: 'one_time', urgency: 'flexible', title: 'QA private mock', description: 'Only a mocked request, no network', preferredDate: '2026-12-10', address: 'QA', durationHours: 2, budgetRange: '50-100', requestVisibility: 'private', preferredProviderId: providerId }) }));
  return { status: response.status, inserts, conversations, notifications };
}
(async () => {
  for (const consent of [{}, {terms_accepted:false}, {terms_accepted:'true'}, {terms_accepted:true,terms_version:'old'}, {terms_accepted:true}]) {
    const rejected=await scenario({consent});
    assert.equal(rejected.status,consent.terms_accepted===true?409:400);
    assert.equal(rejected.inserts,0);assert.equal(rejected.conversations,0);assert.equal(rejected.notifications,0);
  }
  for (const [options, status] of [[{ blocked: true }, 403], [{ country: 'IN' }, 403], [{ providerId: 'buyer' }, 403], [{ user: null }, 401]]) {
    const result = await scenario(options);
    assert.equal(result.status, status); assert.equal(result.inserts, 0); assert.equal(result.conversations, 0); assert.equal(result.notifications, 0);
  }
  assert.deepEqual(await scenario(), { status: 201, inserts: 1, conversations: 1, notifications: 1 });
  console.log('PASS: private requirements deny blocks, cross-country, self-request and anonymous access before insertion/message/email; allowed request queues one event. Mock dependencies only.');
})().catch(error => { console.error(error); process.exitCode = 1; });
