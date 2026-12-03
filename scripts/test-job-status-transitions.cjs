const fs = require('node:fs');
const assert = require('node:assert/strict');
const ts = require('typescript');
const { NextRequest } = require('next/server');
const id = '11111111-1111-4111-8111-111111111111';
async function run(body, options = {}) {
  const events = [], writes = [];
  const inquiry = { id, user_id: 'buyer', status: options.current || 'pending', updated_at: '2026-12-01' };
  const db = { from(table) {
    const state = { filters: [] };
    const result = () => {
      if (state.update) return { data: options.race ? null : { ...inquiry, ...state.update }, error: options.writeError ? { message: 'QA failure' } : null };
      if (table === 'service_inquiries') return { data: options.missing ? null : inquiry, error: null };
      if (table === 'bids') return { data: options.noBid ? null : { id: 'bid', provider_id: 'provider', status: 'accepted' }, error: null };
      return { data: { role: options.admin ? 'admin' : 'client' }, error: null };
    };
    const q = { select: () => q, eq(key, value) { state.filters.push([key, value]); return q; },
      update(value) { state.update = value; writes.push(state); return q; }, maybeSingle: async () => result() };
    return q;
  } };
  const mocks = {
    '@/lib/supabase/server': { createServerSupabaseClient: async () => ({ auth: { getUser: async () => ({ data: { user: options.anonymous ? null : { id: options.outsider ? 'outsider' : 'buyer' } }, error: null }) } }) },
    '@/lib/supabase/admin': { createAdminSupabaseClient: () => db },
    '@/lib/notifications/email-functions': { scheduleJobEvent: input => events.push(input) },
  };
  const module = { exports: {} };
  new Function('exports', 'require', 'module', ts.transpileModule(fs.readFileSync('src/app/api/dashboard/requests/[id]/route.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText)(module.exports, name => name in mocks ? mocks[name] : require(name), module);
  const response = await module.exports.PATCH(new NextRequest('http://localhost/api/dashboard/requests/' + id, { method: 'PATCH', body: options.malformed ? '{' : JSON.stringify(body) }), { params: Promise.resolve({ id: options.id || id }) });
  return { status: response.status, body: await response.json(), events, writes };
}
(async () => {
  for (const [body, options, status] of [[{status:'cancelled'},{anonymous:true},401],[null,{},400],[[],{},400],[{}, {},400],[{status:'cancelled'},{id:'bad'},400],[{status:'cancelled'},{missing:true},404],[{status:'cancelled'},{outsider:true},403],[{status:'completed'},{current:'in_progress',noBid:true},409]]) {
    const result = await run(body, options); assert.equal(result.status, status); assert.equal(result.writes.length, 0); assert.equal(result.events.length, 0);
  }
  assert.equal((await run({}, {malformed:true})).status,400);
  for (const current of ['draft','pending','pending_for_review','submitted','approved','more_info_needed']) {
    const result = await run({status:'cancelled'}, {current}); assert.equal(result.status,200); assert.equal(result.events.length,1); assert.ok(result.writes[0].filters.some(([key,value])=>key==='status'&&value===current));
  }
  for (const current of ['bid_accepted','confirmed','in_progress','completed','converted','expired','rejected']) {
    const result = await run({status:'cancelled'}, {current}); assert.equal(result.status,409); assert.equal(result.writes.length,0);
  }
  for (const [current,next] of [['bid_accepted','in_progress'],['confirmed','in_progress'],['in_progress','completed']]) {
    assert.equal((await run({status:next}, {current})).status,200);
    const race=await run({status:next},{current,race:true}); assert.equal(race.status,409);assert.equal(race.events.length,0);
  }
  for (const current of ['cancelled','in_progress','completed']) {
    const repeated=await run({status:current},{current});assert.equal(repeated.status,200);assert.equal(repeated.writes.length,0);assert.equal(repeated.events.length,0);assert.equal(repeated.body.inquiry.updated_at,'2026-12-01');
  }
  for (const next of ['in_progress','completed']) assert.equal((await run({status:next},{current:'cancelled'})).status,409);
  assert.equal((await run({status:'completed'},{current:'in_progress',outsider:true,admin:true})).status,200);
  const failed=await run({status:'completed'},{current:'in_progress',writeError:true});assert.equal(failed.status,500);assert.equal(failed.events.length,0);
  console.log('PASS: job update auth/ownership/admin, valid start/complete/cancel states, terminal/paid cancellation denied, malformed input, compare-and-set conflicts, idempotent retries and no notifications on failures. Mock database only.');
})().catch(error=>{console.error(error);process.exitCode=1;});
