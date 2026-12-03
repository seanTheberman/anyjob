const fs=require('node:fs');
const assert=require('node:assert/strict');
const ts=require('typescript');
const {NextRequest}=require('next/server');
function load(file,mocks={}){const m={exports:{}};new Function('exports','require','module',ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(m.exports,n=>n in mocks?mocks[n]:require(n),m);return m.exports;}
async function scenario(action,{status='applied',paymentStatus='requires_payment',postStatus='submitted',user=true,owner='owner',country='IE',amount=100,secret=true,blocked=false,rpcCode=null}={}){
  const writes=[],events=[],checkouts=[];
  const post={id:'post',country_code:country,status:postStatus,role_title:'QA shift',business_preferred_hourly_rate:20,starts_at:'2026-12-10T09:00:00Z',ends_at:'2026-12-10T14:00:00Z'};
  const app={id:'application',owner_user_id:owner,provider_user_id:'provider',business_work_post_id:'post',business_id:'business',status,post};
  const payment={id:'payment',shift_application_id:'application',owner_user_id:owner,provider_user_id:'provider',status:paymentStatus,total_charged:amount,agreed_amount:amount,currency:'EUR'};
  const db={rpc:async(name,args)=>{assert.equal(name,'transition_shift_payment');assert.equal(args.p_owner_user_id,'owner');return{error:rpcCode?{code:rpcCode}:null,data:{application:app,payment,changed:status!=='accepted'}};},from:table=>{
    let update;
    const q={select:()=>q,eq:()=>q,update:data=>{update=data;writes.push({table,data});return q;},upsert:data=>{update=data;writes.push({table,data});return q;},
      single:async()=>({data:{...(table==='shift_applications'?app:payment),...update}}),maybeSingle:async()=>({data:table==='shift_applications'?app:payment}),then:(resolve,reject)=>Promise.resolve({data:{...post,...update}}).then(resolve,reject)};return q;
  }};
  const route=load('src/app/api/business/shift-applications/route.ts',{
    '@/lib/shift-payments':load('src/lib/shift-payments.ts'),
    '@/lib/auth/fast-user':{getFastAuthUser:async()=>user?{id:'owner',email:'qa@example.invalid'}:null},
    '@/lib/notifications/email-functions':{notifyJobEvent:async e=>{events.push(e);return{ok:true};},scheduleJobEvent:e=>events.push(e)},
    '@/lib/stripe/server':{getStripeSecretKey:()=>secret?'mock-secret':null,getStripe:()=>({checkout:{sessions:{create:async payload=>{checkouts.push(payload);return{id:'cs_mock',url:'https://checkout.example.invalid'};}}}})},
    '@/lib/supabase/admin':{createAdminSupabaseClient:()=>db},'@/lib/supabase/server':{createServerSupabaseClient:async()=>({})},
    '@/lib/location/market-location':{viewerCountryCode:async()=> 'IE'},
    '@/lib/safety/blocks':{usersHaveBlockedEachOther:async()=>blocked},
  });
  const response=await route.POST(new NextRequest('http://localhost/api/business/shift-applications',{method:'POST',body:JSON.stringify({action,applicationId:'application'})}));
  return{status:response.status,body:await response.json(),writes,events,checkouts};
}
(async()=>{
  const amounts=load('src/lib/shift-payments.ts');
  assert.equal(amounts.calculateShiftAgreedAmount({},{}),null);
  assert.equal(amounts.calculateShiftAgreedAmount({business_preferred_hourly_rate:20,starts_at:'invalid',ends_at:'invalid'},{}),null);
  assert.equal(amounts.calculateShiftAgreedAmount({business_preferred_hourly_rate:20,starts_at:'2026-12-10T09:00:00Z',ends_at:'2026-12-10T11:00:00Z'},{}),40);
  process.env.NODE_ENV='production';process.env.STRIPE_ENABLED='true';
  if(process.env.QA_EXPECT_UNSAFE==='1'){
    const unsafe=await scenario('mark-paid');assert.equal(unsafe.status,200);assert.ok(unsafe.writes.some(x=>x.table==='shift_escrow_payments'&&x.data.status==='held'));assert.equal(unsafe.checkouts.length,0);
    console.log('REPRODUCED (mock only): employer mark-paid sets escrow held and creates wallet credit without Stripe. No live payment data changed.');return;
  }
  for(const options of [{},{status:'accepted'},{status:'completed',paymentStatus:'released'}]){const r=await scenario('mark-paid',options);assert.equal(r.status,400);assert.equal(r.writes.length,0);}
  assert.equal((await scenario('accept',{user:false})).status,401);
  assert.equal((await scenario('accept',{owner:'other'})).status,404);
  assert.equal((await scenario('accept',{country:'GB'})).status,403);
  for(const status of ['accepted','completed','rejected','withdrawn']){const r=await scenario('reject',{status});assert.equal(r.status,409);assert.equal(r.writes.length,0);}
  for(const postStatus of ['cancelled','completed','rejected']){const r=await scenario('accept',{postStatus});assert.equal(r.status,409);assert.equal(r.writes.length,0);}
  const repeat=await scenario('accept',{status:'accepted',paymentStatus:'released'});assert.equal(repeat.status,200);assert.equal(repeat.body.payment.status,'released');assert.equal(repeat.writes.length,0);assert.equal(repeat.events.length,0);
  const block=await scenario('accept',{blocked:true});assert.equal(block.status,403);assert.equal(block.writes.length,0);
  const rejectedPay=await scenario('pay',{status:'rejected'});assert.equal(rejectedPay.status,409);assert.equal(rejectedPay.checkouts.length,0);
  for(const postStatus of ['cancelled','completed','rejected','draft']){const r=await scenario('pay',{status:'accepted',postStatus});assert.equal(r.status,409);assert.equal(r.checkouts.length,0);assert.equal(r.writes.length,0);}
  for(const amount of [0,-1,'bad']){const r=await scenario('pay',{status:'accepted',amount});assert.equal(r.status,400);assert.equal(r.checkouts.length,0);}
  const noSecret=await scenario('pay',{status:'accepted',secret:false});assert.equal(noSecret.status,503);assert.equal(noSecret.writes.length,0);
  assert.equal((await scenario('accept',{rpcCode:'PGRST202'})).status,503);
  assert.equal((await scenario('accept',{rpcCode:'P0001'})).status,409);
  process.env.NODE_ENV='development';process.env.PAYMENTS_DUMMY_MODE='true';
  const localMissing=await scenario('pay',{status:'accepted',secret:false});assert.equal(localMissing.status,503);assert.equal(localMissing.writes.length,0);
  process.env.NODE_ENV='production';
  const checkout=await scenario('pay',{status:'accepted'});assert.equal(checkout.status,200);assert.equal(checkout.checkouts.length,1);assert.equal(checkout.checkouts[0].line_items[0].price_data.unit_amount,10000);assert.equal(checkout.writes.length,0);
  const terminal=await scenario('complete',{status:'rejected',paymentStatus:'held'});assert.equal(terminal.status,409);assert.equal(terminal.writes.length,0);
  console.log('PASS: shift manual-payment bypass denied, ownership/country/block/state guards, repeat acceptance preserves escrow, invalid amounts and missing Stripe fail closed; valid checkout mocked only.');
})().catch(error=>{console.error(error);process.exitCode=1;});
