const fs = require('node:fs');
const assert = require('node:assert/strict');
const ts = require('typescript');
const next = require('next/server');
const buyer = '11111111-1111-4111-8111-111111111111';
const seller = '22222222-2222-4222-8222-222222222222';
const item = '33333333-3333-4333-8333-333333333333';
const valid = { service_inquiry_id: item, review_type: 'buyer_to_seller', rating: 5, title: 'QA isolated', comment: 'Not a live review' };
async function run(body = valid, options = {}) {
  const pending = [], effects = [], queries = [], writes = [];
  const userId = options.userId || buyer;
  const db = { from(table) {
    const state = { table, filters: [] }; queries.push(state);
    const result = () => {
      if (table === 'service_inquiries') return { data: { id: item, user_id: buyer, status: options.status || 'completed' }, error: null };
      if (table === 'bids') return { data: options.noBid ? [] : [{ provider_id: options.self ? buyer : seller, status: 'accepted' }], error: null };
      if (table === 'shift_applications') return { data: { id: item, owner_user_id: buyer, provider_user_id: options.self ? buyer : seller, status: options.status || 'completed', business_work_post_id: item }, error: null };
      if (table === 'eloo_reviews') {
        if (state.insert) return { data: options.race ? null : { id: item, ...state.insert }, error: options.race ? { code: '23505', message: 'duplicate' } : null };
        if (state.single) return { data: options.duplicate ? { id: item } : null, error: null };
        return { data: options.list || [], error: null };
      }
      return { data: state.single ? { id: userId, first_name: 'QA' } : [], error: null };
    };
    const q = { select(columns) { state.columns = columns; return q; }, eq(key, value) { state.filters.push([key, value]); return q; }, in() { return q; }, or() { return q; }, limit() { return q; }, order() { return q; },
      insert(value) { state.insert = value; writes.push(value); return q; },
      single() { state.single = true; return Promise.resolve(result()); }, maybeSingle() { state.single = true; return Promise.resolve(result()); },
      then(resolve, reject) { return Promise.resolve(result()).then(resolve, reject); } };
    return q;
  } };
  const auth = { auth: { getUser: async () => ({ data: { user: options.anonymous ? null : { id: userId } }, error: null }), getClaims: async () => ({ data: { claims: { sub: options.anonymous ? null : userId } } }) } };
  const mocks = {
    'next/server': { ...next, after: fn => pending.push(fn) },
    '@/lib/supabase/server': { createServerSupabaseClient: async () => auth },
    '@/lib/supabase/admin': { createAdminSupabaseClient: () => db },
    '@/lib/reviews/sync-review-ratings': { syncReviewRatings: async input => { effects.push({ kind: 'sync', input }); return { ok: true }; } },
    '@/lib/notifications/email-functions': { scheduleJobEvent: async input => { pending.push(async () => effects.push({ kind: 'email', input })); return 'persisted-event'; } },
  };
  const module = { exports: {} };
  new Function('exports', 'require', 'module', ts.transpileModule(fs.readFileSync('src/app/api/reviews/route.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText)(module.exports, name => name in mocks ? mocks[name] : require(name), module);
  const request = options.get ? new next.NextRequest(`http://localhost/api/reviews${options.get}`) : new next.NextRequest('http://localhost/api/reviews', { method: 'POST', body: options.malformed ? '{' : JSON.stringify(body) });
  const response = await module.exports[options.get ? 'GET' : 'POST'](request);
  assert.equal(effects.length, 0, 'Follow-ups must wait for after');
  for (const task of pending) await task();
  return { status: response.status, body: await response.json(), headers: response.headers, pending, effects, writes, queries };
}
(async () => {
  assert.equal((await run(valid, { anonymous: true })).status, 401);
  for (const body of [null, [], {}, ...[true, '5', 1.5, 0, 6].map(rating => ({ ...valid, rating })), { ...valid, communication_rating: true }, { ...valid, would_hire_again: 'yes' }, { ...valid, service_inquiry_id: 'bad' }, { ...valid, title: 'x'.repeat(121) }, { ...valid, comment: 'x'.repeat(5001) }]) {
    const result = await run(body); assert.equal(result.status, 400); assert.equal(result.writes.length, 0);
  }
  assert.equal((await run(valid, { malformed: true })).status, 400);
  for (const shift of [false, true]) {
    const body = shift ? { ...valid, service_inquiry_id: undefined, shift_application_id: item } : valid;
    for (const [options, status] of [[{ status: 'pending' }, 400], [{ userId: item }, 403], [{ self: true }, 400], [{ duplicate: true }, 409], [{ race: true }, 409]]) {
      const result = await run(body, options); assert.equal(result.status, status); assert.equal(result.pending.length, 0);
    }
    for (const [review_type, userId, path] of [['buyer_to_seller', buyer, '/pro/reviews'], ['seller_to_buyer', seller, '/dashboard/reviews']]) {
      const result = await run({ ...body, review_type }, { userId }); assert.equal(result.status, 201); assert.equal(result.writes.length, 1); assert.equal(result.pending.length, 2);
      assert.equal(result.effects.find(e => e.kind === 'email').input.reviewPath, path);
      assert.equal(result.writes[0].reviewee_id, userId === buyer ? seller : buyer);
    }
  }
  assert.equal((await run(valid, { noBid: true })).status, 400);
  assert.equal((await run(valid, { status: 'converted' })).status, 201, 'Legacy completed alias retained');
  const list = await run(valid, { get: '?received=true', list: [{ id: item, reviewer_id: seller, reviewee_id: buyer, comment: 'QA' }] });
  assert.equal(list.status, 200); assert.equal(list.headers.get('cache-control'), 'private, no-store');
  assert.ok(list.queries.filter(q => ['buyers', 'sellers', 'eloo_profiles', 'business_profiles'].includes(q.table)).every(q => !q.columns.includes('email')));
  assert.equal((await run(valid, { get: '?service_inquiry_id=bad' })).status, 400);
  assert.equal(fs.existsSync('src/app/api/test-login/route.ts'), false, 'Public credential-based test login must not ship');
  console.log('PASS: review input/auth/completion/participant/self guards, both directions on jobs and shifts, duplicate races, deferred rating/email effects, role-correct links, no contact fields or stale cache; test-login route removed. Mocked database, no live reviews.');
})().catch(error => { console.error(error); process.exitCode = 1; });
