const fs = require('node:fs');
const assert = require('node:assert/strict');
const ts = require('typescript');
const { NextRequest } = require('next/server');
function load(file, mocks) {
  const m = { exports: {} };
  new Function('exports', 'require', 'module', ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText)(m.exports, name => name in mocks ? mocks[name] : require(name), m);
  return m.exports;
}
async function scenario(options = {}) {
  const o = { user: 'buyer', status: 'pending', decision: 'accepted', target: 'seller', amount: 75, blocked: false, stripe: true, kyc: true, ...options };
  let sessionInput, key, accepted = 0;
  const inquiry = { user_id: 'buyer', status: o.status, request_visibility: o.visibility || 'private', provider_decision_status: o.decision, target_provider_id: o.target };
  const bid = { id: 'bid', provider_id: 'seller', inquiry_id: 'inquiry', status: o.bidStatus || 'pending', amount: o.amount, inquiry: o.array ? [inquiry] : inquiry };
  const q = { select: () => q, eq: () => q, single: async () => ({ data: bid }) };
  const mocks = {
    '@/lib/payments/fees': {checkoutAccount: async()=>null, feesFor: async()=>({rules:load('src/lib/booking-token.ts',{}).DEFAULT_FEES,expiresAt:o.member?'2099-01-01':null})},
    '@/lib/booking-token': load('src/lib/booking-token.ts', {}),
    '@/lib/supabase/server': { createServerSupabaseClient: async () => ({ auth: { getUser: async () => ({ data: { user: o.user ? { id: o.user, email: 'qa@example.invalid' } : null } }) }, from: () => q }) },
    '@/lib/supabase/admin': { createAdminSupabaseClient: () => ({}) },
    '@/lib/bids/accept-bid': { acceptBidAndUnlockChat: async () => { accepted++; } },
    '@/lib/kyc/buyer-kyc': { getBuyerKycStatus: async () => ({ isComplete: o.kyc, missing: ['identity'] }) },
    '@/lib/settings/marketplace-runtime-server': { getMarketplaceRuntimeSettings: async () => ({ buyerKycRequiredBeforeQuoteAcceptance: true }) },
    '@/lib/safety/blocks': { usersHaveBlockedEachOther: async () => o.blocked },
    '@/lib/stripe/server': { getStripeSecretKey: () => o.stripe ? 'sk_test_mock' : null, getStripe: () => ({ checkout: { sessions: { create: async (input, options) => { key = options.idempotencyKey;
      if (o.conflict) throw {type:'StripeIdempotencyError'};
      sessionInput = input; return { id: 'cs_test_mock', url: 'https://checkout.stripe.com/mock' }; } } } }) },
  };
  const route = load('src/app/api/payments/bid-checkout/route.ts', mocks);
  const response = await route.POST(new NextRequest('http://localhost:3001/api/payments/bid-checkout', { method: 'POST', body: JSON.stringify({ bid_id: 'bid', expectedFeeCents: o.expected, client: o.client || 'web' }) }));
  return { status: response.status, body: await response.json(), sessionInput, key, accepted };
}
(async () => {
  for (const [options, status] of [
    [{ expected: 2000 }, 409], [{ user: null }, 401], [{ user: 'outsider' }, 403], [{ decision: 'pending' }, 409],
    [{ decision: 'rejected' }, 409], [{ target: 'other-seller' }, 409], [{ status: 'cancelled' }, 409],
    [{ status: 'completed' }, 409], [{ status: 'bid_accepted' }, 409], [{ blocked: true }, 403],
    [{ visibility: 'public', status: 'pending' }, 409], [{ kyc: false }, 403], [{ amount: -5 }, 400],
    [{ amount: 'not-a-number' }, 400], [{ bidStatus: 'withdrawn' }, 409],
  ]) {
    const result = await scenario(options);
    assert.equal(result.status, status, JSON.stringify(options));
    assert.equal(result.sessionInput, undefined);
    assert.equal(result.accepted, 0);
  }
  const oldEnv = { NODE_ENV: process.env.NODE_ENV, PAYMENTS_DUMMY_MODE: process.env.PAYMENTS_DUMMY_MODE };
  try {
    process.env.NODE_ENV = 'production'; process.env.PAYMENTS_DUMMY_MODE = 'true';
    const noStripe = await scenario({ stripe: false });
    assert.equal(noStripe.status, 503); assert.equal(noStripe.accepted, 0);
  } finally {
    for (const [key, value] of Object.entries(oldEnv)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
  }
  assert.equal((await scenario({conflict:true})).status,409);
  const now=Date.now;
  try {
    Date.now=()=>1800000000000;
    const first=await scenario();
    assert.equal(first.key,'bid-checkout-bid-6000000');
    assert.equal((await scenario()).key,first.key);
    assert.equal((await scenario({client:'mobile'})).key,first.key);
  } finally { Date.now=now; }
  for (const client of ['web', 'mobile']) {
    const member = await scenario({ array: true, client, member:true, expected:1125 });
    assert.equal(member.sessionInput.line_items[0].price_data.unit_amount,1125);
    const result = await scenario({ array: true, client });
    assert.equal(result.status, 200); assert.equal(result.accepted, 0);
    assert.equal(result.sessionInput.line_items[0].price_data.unit_amount, 1920);
    assert.equal(result.sessionInput.metadata.buyer_id, 'buyer');
    assert.equal(result.sessionInput.metadata.provider_id, 'seller');
    assert.equal(result.sessionInput.metadata.client, client);
  }
  console.log('PASS: private seller acceptance, ownership, cancellation, KYC, blocks, production fail-closed and web/mobile Stripe session boundaries. All dependencies mocked; no charge or terms acceptance.');
})().catch(error => { console.error(error); process.exitCode = 1; });
