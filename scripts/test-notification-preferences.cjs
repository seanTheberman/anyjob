const fs = require('node:fs');
const assert = require('node:assert/strict');
const ts = require('typescript');
const { NextRequest } = require('next/server');
function load(file, mocks) {
  const module = { exports: {} };
  new Function('exports', 'require', 'module', ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText)(module.exports, (name) => name in mocks ? mocks[name] : require(name), module);
  return module.exports;
}
const original = { message_emails: true, activity_digest_emails: true, marketing_emails: true, push_notifications: true, marketing_consent_at: '2026-01-01T00:00:00Z' };
async function preferences(body, options = {}) {
  const writes = [], filters = [];
  let current = options.absent ? null : { ...original, ...options.current };
  const admin = { from: () => {
    let update;
    const query = { select: () => query, eq: (key, value) => { filters.push([key, value]); return query; },
      maybeSingle: async () => ({ data: current, error: options.lookupError ? {} : null }),
      upsert: async (data, opts) => { assert.deepEqual(opts, { onConflict: 'user_id', ignoreDuplicates: true }); assert.equal(data.user_id, 'owner'); current = { ...original }; return { error: null }; },
      update: (data) => { update = data; writes.push(data); return query; },
      single: async () => ({ data: { ...current, ...update }, error: null }),
    }; return query;
  } };
  const route = load('src/app/api/notifications/preferences/route.ts', {
    '@/lib/auth/fast-user': { getFastAuthUser: async () => options.anonymous ? null : { id: 'owner' } },
    '@/lib/supabase/server': { createServerSupabaseClient: async () => ({}) },
    '@/lib/supabase/admin': { createAdminSupabaseClient: () => admin },
  });
  const response = body === undefined ? await route.GET() : await route.PATCH(new NextRequest('http://localhost/api/notifications/preferences', { method: 'PATCH', body: JSON.stringify(body) }));
  return { status: response.status, body: await response.json(), writes, filters };
}
async function publicSave({ current = original, lookupError = false, changedRow = true, token = '11111111-1111-4111-8111-111111111111', marketing = true } = {}) {
  const writes = [];
  const query = { select: () => query, eq: () => query,
    maybeSingle: async () => ({ data: writes.length ? changedRow ? { user_id: 'owner' } : null : current, error: lookupError ? {} : null }),
    update: (data) => { writes.push(data); return query; },
  };
  const action = load('src/app/email-preferences/actions.ts', {
    'next/navigation': { redirect: (url) => { throw Object.assign(new Error('redirect'), { url }); } },
    '@/lib/supabase/admin': { createAdminSupabaseClient: () => ({ from: () => query }) },
  });
  const form = new FormData(); form.set('token', token); if (marketing) form.set('marketing_emails', 'on');
  try { await action.updatePublicEmailPreferences(form); throw new Error('Missing redirect'); }
  catch (error) { if (!error.url) throw error; return { url: error.url, writes }; }
}
(async () => {
  assert.equal((await preferences(undefined, { anonymous: true })).status, 401);
  assert.equal((await preferences({ messageEmails: false }, { anonymous: true })).status, 401);
  for (const body of [null, [], {}, { user_id: 'other' }, { messageEmails: 'false' }]) assert.equal((await preferences(body)).status, 400);
  const partial = await preferences({ pushNotifications: false }); assert.equal(partial.status, 200); assert.deepEqual(partial.writes, [{ push_notifications: false }]);
  assert.ok(partial.filters.every(([key, value]) => key === 'user_id' && value === 'owner'));
  assert.deepEqual((await preferences({ marketingEmails: true })).writes, [{ marketing_emails: true }]);
  assert.deepEqual((await preferences({ marketingEmails: false })).writes, [{ marketing_emails: false, marketing_consent_at: null }]);
  const optedIn = await preferences({ marketingEmails: true }, { current: { marketing_emails: false, marketing_consent_at: null } });
  assert.ok(Number.isFinite(Date.parse(optedIn.writes[0].marketing_consent_at)));
  assert.equal((await preferences(undefined, { absent: true })).status, 200);
  assert.equal((await preferences({ messageEmails: false }, { lookupError: true })).status, 503);
  assert.equal((await publicSave()).writes[0].marketing_consent_at, original.marketing_consent_at);
  assert.equal((await publicSave({ marketing: false })).writes[0].marketing_consent_at, null);
  assert.match((await publicSave({ changedRow: false })).url, /error=save/);
  assert.match((await publicSave({ lookupError: true })).url, /error=save/);
  const invalid = await publicSave({ current: null }); assert.match(invalid.url, /error=invalid/); assert.equal(invalid.writes.length, 0);
  assert.match((await publicSave({ token: '-'.repeat(36) })).url, /error=invalid/);
  console.log('PASS: owner-only preferences, partial writes, consent timestamp preserved, opt-out clears consent, explicit opt-in timestamp, first-read race-safe creation, failure status, and public token/no-row error handling. Mocked database; no email preference changed live.');
})().catch((error) => { console.error(error); process.exitCode = 1; });
