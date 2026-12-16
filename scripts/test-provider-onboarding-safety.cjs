const fs = require('node:fs');
const assert = require('node:assert/strict');
const ts = require('typescript');
const { NextRequest } = require('next/server');
function load(file, mocks) {
  const module = { exports: {} };
  new Function('exports', 'require', 'module', ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText)(module.exports, (name) => name in mocks ? mocks[name] : require(name), module);
  return module.exports;
}
async function bootstrap({ user = true, existing = true, lookupError = false } = {}) {
  const writes = [];
  const admin = { from: (table) => ({
    select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: existing ? { id: 'owner' } : null, error: lookupError ? {} : null }) }) }),
    upsert: async (data, options) => { writes.push({ table, data, options }); return { error: null }; },
  }) };
  const route = load('src/app/api/auth/provider-profile/route.ts', {
    '@/lib/supabase/admin': { createAdminSupabaseClient: () => admin },
    '@/lib/supabase/server': { createServerSupabaseClient: async () => ({ auth: { getUser: async () => ({ data: { user: user ? { id: 'owner', email: 'owner@example.invalid', user_metadata: {} } : null }, error: null }) } }) },
  });
  const response = await route.POST(new Request('http://localhost/api/auth/provider-profile', { method: 'POST', body: JSON.stringify({ email: 'spoof@example.invalid', firstName: 17, lastName: null }) }));
  return { status: response.status, writes };
}
async function registration(kind, { identities = [{ id: 'identity' }], role = 'provider', lookupError = false, sellerInsertError = false, useExistingAccount = false, signedIn = true, accountEmail = 'qa@example.invalid' } = {}) {
  const writes = [], effects = [];
  const admin = { from: (table) => {
    const query = {
      select: () => query, eq: () => query,
      maybeSingle: async () => ({ data: { role }, error: lookupError ? {} : null }),
      insert: async (data) => { writes.push({ table, data }); return { error: sellerInsertError ? { message: 'duplicate' } : null }; },
      upsert: async (data) => { writes.push({ table, data }); return { error: null }; },
    }; return query;
  } };
  const userDb = { auth: { getUser: async () => ({data:{user:signedIn ? {id:'owner', email:accountEmail, identities, email_confirmed_at:'2026-12-13'} : null}}), signUp: async () => { effects.push('signup'); return ({ data: { user: { id: 'owner', email: 'qa@example.invalid', identities }, session: null }, error: null });} },
    from: () => { const q = { select: () => q, eq: () => q, single: async () => ({ data: null, error: null }),
      insert: () => { throw new Error('Authority fields must not use the user client'); },
      upsert: () => { throw new Error('Authority fields must not use the user client'); } }; return q; },
  };
  class MarketLocationError extends Error {}
  const route = load(`src/app/api/auth/register-${kind}/route.ts`, {
    '@/lib/supabase/admin': { createAdminSupabaseClient: () => admin },
    '@/lib/supabase/server': { createServerSupabaseClient: async () => userDb },
    '@/lib/custom-auth/users': { upsertCustomAuthUser: async () => effects.push('custom-auth') },
    '@/lib/notifications/email-functions': { invokeEmailFunction: async () => { effects.push('email'); return { ok: true }; } },
    '@/lib/location/market-location': { addressForMarket: (location) => location, MarketLocationError, verifyMarketLocationToken: () => ({ city: 'Mumbai', country: 'India', countryCode: 'IN', postalCode: '400001', region: 'Maharashtra' }), persistUserMarketLocation: async () => effects.push('location') },
  });
  const response = await route.POST(new NextRequest(`http://localhost/api/auth/register-${kind}`, { method: 'POST', body: JSON.stringify({
    useExistingAccount, firstName: 'QA', lastName: 'Account', email: 'qa@example.invalid', password: useExistingAccount ? undefined : 'test-only-unused', phone: 'test', address: 'QA address',
    birthDate: '1990-01-01', serviceCategory: 'cleaning', termsAccepted: true,
    idDocumentUrl: 'https://example.invalid/test-id', selfieVideoUrl: 'https://example.invalid/test-video', insurance: 'provided',
  }) }));
  return { status: response.status, writes, effects };
}
(async () => {
  assert.equal((await bootstrap({ user: false })).status, 401);
  const existing = await bootstrap(); assert.equal(existing.status, 200); assert.equal(existing.writes.length, 0);
  const failed = await bootstrap({ lookupError: true }); assert.equal(failed.status, 503); assert.equal(failed.writes.length, 0);
  const fresh = await bootstrap({ existing: false }); assert.equal(fresh.status, 200);
  for (const write of fresh.writes) { assert.equal(write.data.email, 'owner@example.invalid'); assert.equal(write.options.ignoreDuplicates, true); }
  for (const kind of ['buyer', 'seller']) {
    const duplicate = await registration(kind, { identities: [] }); assert.equal(duplicate.status, 409); assert.equal(duplicate.writes.length, 0); assert.deepEqual(duplicate.effects, ['signup']);
    const missing = await registration(kind, { identities: null }); assert.equal(missing.status, 409); assert.equal(missing.writes.length, 0);
  }
  const protectedAdmin = await registration('seller', { role: 'admin' }); assert.equal(protectedAdmin.status, 409); assert.equal(protectedAdmin.writes.length, 0);
  const lookupFailed = await registration('seller', { lookupError: true }); assert.equal(lookupFailed.status, 503); assert.equal(lookupFailed.writes.length, 0);
  const duplicateSeller = await registration('seller', { sellerInsertError: true }); assert.equal(duplicateSeller.status, 500); assert.equal(duplicateSeller.writes.length, 1); assert.deepEqual(duplicateSeller.effects, ['signup']);
  const seller = await registration('seller'); assert.equal(seller.status, 201);
  const profile = seller.writes.find((row) => row.table === 'eloo_profiles').data;
  assert.equal(profile.kyc_status, 'submitted'); assert.equal(profile.is_verified, false); assert.equal(profile.country_code, 'IN');
  assert.equal(seller.writes.find((row) => row.table === 'sellers').data[0].status, 'pending');
  for (const options of [{signedIn:false},{accountEmail:'spoof@example.invalid'}]) {
    const rejected=await registration('seller',{useExistingAccount:true,...options});
    assert.equal(rejected.status,401);assert.equal(rejected.writes.length,0);assert.equal(rejected.effects.length,0);
  }
  const oauthAdmin=await registration('seller',{useExistingAccount:true,role:'admin'});assert.equal(oauthAdmin.status,409);assert.equal(oauthAdmin.writes.length,0);
  const oauth=await registration('seller',{useExistingAccount:true,role:'client'});assert.equal(oauth.status,201);
  assert.equal(oauth.effects.includes('signup'),false);assert.equal(oauth.effects.includes('custom-auth'),false);assert.equal(oauth.effects.includes('email'),false);
  const oauthSeller=oauth.writes.find(row=>row.table==='sellers').data[0];assert.equal(oauthSeller.status,'pending');assert.equal(oauthSeller.email_verified,true);
  console.log('PASS: repeat provider bootstrap preserves existing state, lookup failure stops writes, auth email cannot be spoofed, duplicate races use ignoreDuplicates; signup obfuscation/admin replacement denied; new pending provider uses server-validated location/KYC writes. All mocked; no account created.');
})().catch((error) => { console.error(error); process.exitCode = 1; });
