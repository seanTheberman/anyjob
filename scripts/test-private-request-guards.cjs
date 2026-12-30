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
  let inserts = 0, conversations = 0, notifications = 0, inserted;
  const admin = { rpc:async(name,{p_job,p_message,p_provider})=>{
    assert.equal(name,'submit_market_request');assert.equal(p_message,'private');assert.ok(p_provider);
    inserted=p_job;inserts++;conversations++;return {data:{inquiry:{id:'inquiry'},conversation:{id:'conversation'},dispatchId:'alert'}};
  }, from: table => {
    const q = { select: () => q, eq: () => q, order: async () => ({data:questions}), maybeSingle: async () => ({ data: table === 'sellers' ? { id: providerId, country_code: country } : {} }), insert: row => { inserts++; inserted=row; return q; }, single: async () => ({ data: { id: 'inquiry', user_id: user } }) };
    return q;
  } };
  const questionsModel = load("src/lib/questionnaire/questions.ts", {});
  const seed = require('../src/lib/questionnaire/service-catalogue.json');
  const model = load('src/lib/service-catalogue/model.ts', {'../questionnaire/catalogue':{CATEGORIES:seed.categories,SUBCATEGORIES:seed.subcategories},'../questionnaire/questions':questionsModel});
  const mocks = {
    '@/lib/safety/job-publication':load('src/lib/safety/job-publication.ts',{}),
    '@/lib/settings/marketplace-runtime-server':{getMarketplaceRuntimeSettings:async()=>({providerJobAlertsEnabled:true})},
    '@/lib/service-catalogue/server':{readServiceCatalogue:async()=>model.bundledCatalogue},
    '@/lib/service-catalogue/model':model,
    "@/lib/questionnaire/questions": load("src/lib/questionnaire/questions.ts", {}),
    '@/lib/supabase/server': { createServerSupabaseClient: async () => ({ auth: { getUser: async () => ({ data: { user: user ? { id: user, email: 'qa@example.invalid' } : null } }) } }) },
    '@/lib/supabase/admin': { createAdminSupabaseClient: () => admin },
    '@/lib/safety/blocks': { usersHaveBlockedEachOther: async () => blocked },
    '@/lib/location/market-location': { addressForMarket: (location) => location, MarketLocationError: class extends Error {}, reviewMarketLocationForUser: () => ({ countryCode: 'IE', country: 'Ireland', city: 'Dublin', postalCode: 'QA' }), persistUserMarketLocation: async () => {} },
    '@/lib/notifications/email-functions': { wakeNotification: () => { notifications++; } },
    '@/lib/private-requests': { privateRequestMessage:()=> 'private', createPrivateRequestConversation: async () => { conversations++; return { id: 'conversation' }; } },
  };
  const route = load('src/app/api/mobile/requests/route.ts', mocks);
  const response = await route.POST(new NextRequest('http://localhost/api/mobile/requests', { method: 'POST', body: JSON.stringify({ category: 'menage', subcategory: 'menage-regulier', serviceType: 'one_time', urgency: 'flexible', title: 'QA private mock', description: 'Only a mocked request, no network', preferredDate: '2026-12-10', address: 'QA', durationHours: 2, budgetRange: '50-100', requestVisibility: 'private', preferredProviderId: providerId, ...overrides }) }));
  return { status: response.status, inserts, conversations, notifications, ...(overrides.subcategory_slugs ? {inserted} : {}) };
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
  const selected=['menage-regulier','nettoyage-vitres'];
  const multi=await scenario({overrides:{subcategory_slugs:selected,questionnaire_version:1}});
  assert.equal(multi.status,201);assert.deepEqual(multi.inserted.subcategory_slugs,selected);assert.equal(multi.inserted.subcategory_slug,selected[0]);assert.match(multi.inserted.job_description,/Regular cleaning, Window cleaning/);
  for(const subcategory_slugs of [[],['maths'],['menage-regulier','maths'],['unknown'],'menage-regulier',[null],Array(65).fill('menage-regulier')]) {
    const invalid=await scenario({overrides:{subcategory_slugs}});assert.equal(invalid.status,400);assert.equal(invalid.inserts,0);
  }
  const combinedQuestions=[{id:'window',category_slug:'menage',subcategory_slug:'nettoyage-vitres',label:'Window count',field_type:'number',required:true}];
  const required=await scenario({overrides:{subcategory_slugs:selected},questions:combinedQuestions});assert.equal(required.status,400);assert.equal(required.inserts,0);
  const answered=await scenario({overrides:{subcategory_slugs:selected,service_answers:{window:'4'}},questions:combinedQuestions});assert.equal(answered.status,201);assert.match(answered.inserted.service_answers[0].label,/Window cleaning/);
  const mixed=await scenario({overrides:{category:'informatique',subcategory_slugs:['depannage-pc','installation-wifi'],fulfillment_mode:'online'}});assert.equal(mixed.status,400);
  const beauty=await scenario({overrides:{category:'beauty',subcategory_slugs:['makeup','manicure'],fulfillment_mode:'in_person',questionnaire_version:1}});assert.equal(beauty.status,201);assert.deepEqual(beauty.inserted.subcategory_slugs,['makeup','manicure']);
  console.log('PASS: private requirements deny blocks, cross-country, self-request and anonymous access before insertion/message/email; allowed request queues one event. Mock dependencies only.');
})().catch(error => { console.error(error); process.exitCode = 1; });
