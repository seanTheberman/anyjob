const fs=require('node:fs'),assert=require('node:assert/strict'),ts=require('typescript');
const {NextRequest}=require('next/server');
function load(file,mocks={}){const m={exports:{}};new Function('exports','require','module',ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText)(m.exports,n=>n in mocks?mocks[n]:require(n),m);return m.exports;}
async function scenario(o={}){
  let created=0,persisted=0,lastInput,key;
  const bid={id:'bid',inquiry_id:'inquiry',provider_id:'provider',amount:150,status:o.bidStatus||'pending',inquiry:{id:'inquiry',user_id:'buyer',status:o.status||'approved',request_visibility:'public',email:'qa@anyjob.test',anyjob_select:true,...o.inquiry}};
  const selection={id:'durable-selection',token:'token',recipient_email:'qa@anyjob.test',status:'selected',bid};
  const db={from:table=>{const q={select:()=>q,eq:()=>q,maybeSingle:async()=>({data:table==='bids'?bid:o.missing&&!persisted?null:selection,error:o.lookupError}),upsert:async()=>{persisted++;return{error:o.persistError};}};return q;}};
  const route=load('src/app/api/payments/anyjob-select-quote-checkout/route.ts',{
    '@/lib/anyjob-select':{isAnyJobSelectInquiry:x=>x.anyjob_select,verifyAnyJobSelectToken:()=>o.invalidToken?null:{bidId:'bid',inquiryId:'inquiry',recipientEmail:o.recipient||'qa@anyjob.test'}},
    '@/lib/payments/fees':{selectFees:async email=>{assert.equal(email,'qa@anyjob.test');return {rules:load('src/lib/booking-token.ts').DEFAULT_FEES,expiresAt:null};}},
    '@/lib/booking-token':load('src/lib/booking-token.ts'),
    '@/lib/supabase/admin':{createAdminSupabaseClient:()=>db},
    '@/lib/safety/blocks':{usersHaveBlockedEachOther:async()=>o.blocked||false},
    '@/lib/stripe/server':{getStripeSecretKey:()=>o.noStripe?null:'sk_test_mock',getStripe:()=>({checkout:{sessions:{create:async (input,options)=>{key=options.idempotencyKey;created++;lastInput=input;return{url:'https://checkout.stripe.com/qa'};}}}})},
  });
  const r=await route.GET(new NextRequest('http://localhost/api/payments/anyjob-select-quote-checkout?token=token'));
  return{location:r.headers.get('location'),created,persisted,lastInput,key};
}
(async()=>{
  const saved={ANYJOB_SELECT_STRIPE_ENABLED:process.env.ANYJOB_SELECT_STRIPE_ENABLED,NODE_ENV:process.env.NODE_ENV,PAYMENTS_DUMMY_MODE:process.env.PAYMENTS_DUMMY_MODE,ANYJOB_SELECT_TOKEN_SECRET:process.env.ANYJOB_SELECT_TOKEN_SECRET,SUPABASE_SERVICE_ROLE_KEY:process.env.SUPABASE_SERVICE_ROLE_KEY,NEXTAUTH_SECRET:process.env.NEXTAUTH_SECRET};
  try{
    process.env.ANYJOB_SELECT_STRIPE_ENABLED='true';process.env.NODE_ENV='development';process.env.PAYMENTS_DUMMY_MODE='true';
    for(const [o,status] of [[{noStripe:true},'payment_unavailable'],[{status:'cancelled'},'unavailable'],[{bidStatus:'accepted'},'unavailable'],[{blocked:true},'unavailable'],[{inquiry:{request_visibility:'private',provider_decision_status:null,target_provider_id:'provider'}},'unavailable'],[{lookupError:{message:'table missing'}},'failed'],[{missing:true,invalidToken:true},'unavailable'],[{missing:true,recipient:'other@anyjob.test'},'unavailable'],[{missing:true,persistError:{message:'write failed'}},'failed']]){
      const r=await scenario(o);assert.equal(new URL(r.location).searchParams.get('status'),status);assert.equal(r.created,0);
    }
    process.env.ANYJOB_SELECT_STRIPE_ENABLED='false';
    const disabled=await scenario();assert.equal(new URL(disabled.location).searchParams.get('status'),'payment_unavailable');assert.equal(new URL(disabled.location).searchParams.get('token'),'token');assert.equal(disabled.created,0);
    process.env.ANYJOB_SELECT_STRIPE_ENABLED='true';
    const r=await scenario({missing:true});assert.match(r.key,/^anyjob-select-quote-checkout-durable-selection-[0-9]+$/);assert.equal(r.created,1);assert.equal(r.persisted,1);assert.equal(r.lastInput.metadata.selection_id,'durable-selection');assert.equal(r.lastInput.line_items[0].price_data.unit_amount,4045);assert.match(r.lastInput.line_items[0].price_data.product_data.description,/€150.00 separately in cash/);
    for(const k of ['ANYJOB_SELECT_TOKEN_SECRET','SUPABASE_SERVICE_ROLE_KEY','NEXTAUTH_SECRET'])delete process.env[k];
    const tokens=load('src/lib/anyjob-select.ts');
    assert.throws(()=>tokens.createAnyJobSelectToken({bidId:'bid',inquiryId:'inquiry',recipientEmail:'qa@anyjob.test'}),/not configured/);
    process.env.ANYJOB_SELECT_TOKEN_SECRET='local-secret';
    const token=tokens.createAnyJobSelectToken({bidId:'bid',inquiryId:'inquiry',recipientEmail:'qa@anyjob.test'});
    assert.equal(tokens.verifyAnyJobSelectToken(token).bidId,'bid');assert.equal(tokens.verifyAnyJobSelectToken(token+'.extra'),null);assert.equal(tokens.verifyAnyJobSelectToken(token+'x'),null);
    console.log('PASS: Select fails closed without Stripe/table/durable receipt, legacy signed link persisted before checkout, closed/private/block guards, signing config and signature tampering. Mocked only, no charge.');
  }finally{for(const [k,v] of Object.entries(saved)){if(v===undefined)delete process.env[k];else process.env[k]=v;}}
})().catch(error=>{console.error(error);process.exitCode=1;});
