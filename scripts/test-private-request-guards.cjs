const fs = require('node:fs');
const assert = require('node:assert/strict');
const ts = require('typescript');
const { NextRequest } = require('next/server');
function load(file, mocks) {
  const m = { exports: {} };
  new Function('exports', 'require', 'module', ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText)(m.exports, name => name in mocks ? mocks[name] : require(name), m);
  return m.exports;
}
async function scenario({ blocked = false, country = 'IE', providerId = 'seller', user = 'buyer', overrides = {}, questions = [] } = {}) {
  let inserts = 0, conversations = 0, notifications = 0;
  const admin = { from: table => {
    const q = { select: () => q, eq: () => q, order: async () => ({data:questions}), maybeSingle: async () => ({ data: table === 'sellers' ? { id: providerId, country_code: country } : {} }), insert: () => { inserts++; return q; }, single: async () => ({ data: { id: 'inquiry', user_id: user } }) };
    return q;
  } };
  const mocks = {
    "@/lib/questionnaire/questions": load("src/lib/questionnaire/questions.ts", {}),
    '@/lib/supabase/server': { createServerSupabaseClient: async () => ({ auth: { getUser: async () => ({ data: { user: user ? { id: user, email: 'qa@example.invalid' } : null } }) } }) },
    '@/lib/supabase/admin': { createAdminSupabaseClient: () => admin },
    '@/lib/safety/blocks': { usersHaveBlockedEachOther: async () => blocked },
    '@/lib/location/market-location': { addressForMarket: (location) => location, MarketLocationError: class extends Error {}, reviewMarketLocationForUser: () => ({ countryCode: 'IE', country: 'Ireland', city: 'Dublin', postalCode: 'QA' }), persistUserMarketLocation: async () => {} },
    '@/lib/notifications/email-functions': { scheduleJobEvent: () => { notifications++; } },
    '@/lib/private-requests': { createPrivateRequestConversation: async () => { conversations++; return { id: 'conversation' }; } },
  };
  const route = load('src/app/api/mobile/requests/route.ts', mocks);
  const response = await route.POST(new NextRequest('http://localhost/api/mobile/requests', { method: 'POST', body: JSON.stringify({ category: 'menage', subcategory: 'menage-regulier', serviceType: 'one_time', urgency: 'flexible', title: 'QA private mock', description: 'Only a mocked request, no network', preferredDate: '2026-12-10', address: 'QA', durationHours: 2, budgetRange: '50-100', requestVisibility: 'private', preferredProviderId: providerId, ...overrides }) }));
  return { status: response.status, inserts, conversations, notifications };
}
(async () => {
  for (const [options, status] of [[{ blocked: true }, 403], [{ country: 'IN' }, 403], [{ providerId: 'buyer' }, 403], [{ user: null }, 401]]) {
    const result = await scenario(options);
    assert.equal(result.status, status); assert.equal(result.inserts, 0); assert.equal(result.conversations, 0); assert.equal(result.notifications, 0);
  }
  assert.deepEqual(await scenario(), { status: 201, inserts: 1, conversations: 1, notifications: 1 });
  const physical=await scenario({overrides:{fulfillment_mode:'online'}});assert.equal(physical.status,400);assert.equal(physical.inserts,0);
  const missingAnswer=await scenario({overrides:{questionnaire_version:1},questions:[{id:'required',label:'Required detail',field_type:'number',required:true}]});assert.equal(missingAnswer.status,400);assert.equal(missingAnswer.inserts,0);
  const remote=await scenario({overrides:{category:'cours-particuliers',subcategory:'maths',fulfillment_mode:'online',address:'',questionnaire_version:1}});assert.equal(remote.status,201);assert.equal(remote.notifications,1);
  console.log('PASS: private requirements deny blocks, cross-country, self-request and anonymous access before insertion/message/email; allowed request queues one event. Mock dependencies only.');
})().catch(error => { console.error(error); process.exitCode = 1; });
