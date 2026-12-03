const fs=require('node:fs');
const assert=require('node:assert/strict');
const ts=require('typescript');
const {NextRequest}=require('next/server');
function load(file,mocks){
  const m={exports:{}};
  new Function('exports','require','module',ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText)(m.exports,n=>n in mocks?mocks[n]:require(n),m);
  return m.exports;
}
const config=load('src/lib/plans/provider-plan-config.ts',{});
async function scenario({authenticated=true,business=true,stripe=true,planId='business-growth'}={}){
  let sessionInput;
  const q={select:()=>q,eq:()=>q,maybeSingle:async()=>({data:business?{id:'test-business'}:null})};
  const mocks={
    '@/lib/plans/provider-plan-config':config,
    '@/lib/plans/provider-plan-server':{getProviderPlanRules:async()=>config.DEFAULT_PROVIDER_PLAN_RULES},
    '@/lib/supabase/server':{createServerSupabaseClient:async()=>({auth:{getUser:async()=>({data:{user:authenticated?{id:'qa-owner',email:'qa@example.invalid'}:null},error:null})}})},
    '@/lib/supabase/admin':{createAdminSupabaseClient:()=>({from:()=>q})},
    '@/lib/stripe/server':{getStripeSecretKey:()=>stripe?'sk_test_mock':null,getStripe:()=>({checkout:{sessions:{create:async input=>{sessionInput=input;return {url:'https://checkout.stripe.com/mock',id:'cs_test_mock'};}}}})},
  };
  const route=load('src/app/api/payments/business-plan-checkout/route.ts',mocks);
  const response=await route.POST(new NextRequest('http://localhost:3001/api/payments/business-plan-checkout',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({planId})}));
  return {status:response.status,body:await response.json(),sessionInput};
}
async function main(){
  for(const [input,status] of [[{authenticated:false},401],[{business:false},403],[{planId:'missing'},400],[{stripe:false},503]]){
    const result=await scenario(input);assert.equal(result.status,status);assert.equal(result.sessionInput,undefined);
  }
  const free=await scenario({planId:'business-free'});assert.equal(free.body.free,true);assert.equal(free.sessionInput,undefined);
  const paid=await scenario();assert.equal(paid.status,200);assert.equal(paid.sessionInput.mode,'subscription');
  assert.equal(paid.sessionInput.line_items[0].price_data.unit_amount,1900);
  assert.equal(paid.sessionInput.line_items[0].price_data.currency,'eur');
  assert.equal(paid.sessionInput.metadata.user_id,'qa-owner');
  assert.equal(paid.sessionInput.metadata.business_id,'test-business');
  assert.equal(paid.sessionInput.success_url,'http://localhost:3001/api/payments/business-plan-checkout/success?session_id={CHECKOUT_SESSION_ID}');
  console.log('PASS: business checkout auth/ownership gate, invalid plan, free plan, missing Stripe, server-derived price and subscription metadata (mock Stripe only)');
}
main().catch(error=>{console.error(error);process.exitCode=1;});
