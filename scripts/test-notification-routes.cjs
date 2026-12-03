const fs = require('node:fs');
const assert = require('node:assert/strict');
const ts = require('typescript');
const { NextRequest } = require('next/server');
const id = '11111111-1111-4111-8111-111111111111';
async function run(body, { anonymous = false, listError = false, countError = false, found = true, updateError = false } = {}) {
  const queries = [];
  const db = { from: () => {
    const state = { filters: [], count: false, update: false }; queries.push(state);
    const result = () => state.update
      ? { data: found ? { id } : null, error: updateError ? { message: 'failed' } : null }
      : state.count ? { count: 1, error: countError ? {} : null }
      : { data: [{ id, title: 'QA', message: null, type: null, action_url: '/dashboard/mail', is_read: null, created_at: null }], error: listError ? {} : null };
    const q = { select: (_, options) => { state.count = Boolean(options?.head); return q; },
      eq: (key, value) => { state.filters.push([key, value]); return q; },
      or: (value) => { state.or = value; return q; }, order: () => q,
      limit: (value) => { state.limit = value; return q; }, update: () => { state.update = true; return q; },
      maybeSingle: async () => result(), then: (resolve, reject) => Promise.resolve(result()).then(resolve, reject),
    }; return q;
  } };
  const mocks = {
    '@/lib/auth/fast-user': { getFastAuthUser: async () => anonymous ? null : { id: 'owner' } },
    '@/lib/supabase/server': { createServerSupabaseClient: async () => db },
    '@/lib/supabase/admin': { createAdminSupabaseClient: () => db },
  };
  const module = { exports: {} };
  new Function('exports', 'require', 'module', ts.transpileModule(fs.readFileSync('src/app/api/notifications/route.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText)(module.exports, (name) => name in mocks ? mocks[name] : require(name), module);
  const response = body === undefined ? await module.exports.GET(new NextRequest('http://localhost/api/notifications?limit=2.5'))
    : await module.exports.PATCH(new NextRequest('http://localhost/api/notifications', { method: 'PATCH', body: JSON.stringify(body) }));
  return { status: response.status, body: await response.json(), queries };
}
(async () => {
  for (const body of [undefined, { id }]) assert.equal((await run(body, { anonymous: true })).status, 401);
  assert.equal((await run(undefined, { listError: true })).status, 503);
  assert.equal((await run(undefined, { countError: true })).status, 503);
  const list = await run(); assert.equal(list.status, 200); assert.equal(list.queries[0].limit, 2); assert.equal(list.body.notifications[0].isRead, false);
  assert.equal(list.queries[1].or, 'is_read.eq.false,is_read.is.null');
  for (const body of [null, [], {}, { id: 'bad' }]) assert.equal((await run(body)).status, 400);
  assert.equal((await run({ id }, { found: false })).status, 404);
  assert.equal((await run({ id }, { updateError: true })).status, 500);
  for (const body of [{ id }, { markAll: true }]) {
    const result = await run(body); assert.equal(result.status, 200);
    assert.ok(result.queries.every((query) => query.filters.some(([key, value]) => key === 'user_id' && value === 'owner')));
    if (body.markAll) assert.equal(result.queries[0].or, 'is_read.eq.false,is_read.is.null');
  }
  console.log('PASS: notification list/count failures return 503 instead of false empty success; owner filters, bounded integer limit, nullable unread handling, id validation and missing/non-owner notification 404. Mocked database only.');
})().catch((error) => { console.error(error); process.exitCode = 1; });
