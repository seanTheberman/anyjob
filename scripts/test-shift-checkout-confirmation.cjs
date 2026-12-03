const fs=require('node:fs'),assert=require('node:assert/strict'),ts=require('typescript');
const {NextRequest}=require('next/server');
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
function load(file,mocks){const m={exports:{}};new Function('exports','require','module',ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(m.exports,n=>n in mocks?mocks[n]:require(n),m);return m.exports;}
async function scenario(options={}){
  const events=[],receipts=[],transitions=[];
  const metadata={type:'shift_escrow_payment',payment_id:id(1),shift_application_id:id(2),owner_user_id:id(3),provider_user_id:id(4),business_id:id(5),business_work_post_id:id(6),...options.metadata};
  const session={id:'cs_mock',mode:'payment',payment_status:'paid',amount_total:10000,currency:'eur',payment_intent:'pi_mock',metadata,...options.session};
  const payment={id:id(1),shift_application_id:id(2),owner_user_id:id(3),provider_user_id:id(4),business_id:id(5),business_work_post_id:id(6),total_charged:100,currency:'EUR',...options.payment};
  const db={rpc:async(name,args)=>{assert.equal(name,'fulfill_shift_checkout');transitions.push(args);return{data:{changed:!options.replay,transactionId:id(7)},error:options.rpcError};},from:table=>{const q={select:()=>q,eq:()=>q,maybeSingle:async()=>({data:payment,error:options.queryError}),upsert:async(row,config)=>{receipts.push({row,config});return{error:options.receiptError};}};return q;}};
  const helper=load('src/lib/payments/fulfill-shift.ts',{'server-only':{},'@/lib/supabase/admin':{createAdminSupabaseClient:()=>db},'@/lib/payments/notification-outbox':{schedulePaymentNotifications:x=>events.push(x)}});
  const route=load('src/app/api/payments/shift-escrow-checkout/success/route.ts',{
    '@/lib/stripe/server':{getStripe:()=>({checkout:{sessions:{retrieve:async()=>session}}})},
    '@/lib/payments/fulfill-shift':helper,
    '@/lib/supabase/server':{createServerSupabaseClient:async()=>({auth:{getUser:async()=>({data:{user:options.user===false?null:{id:options.userId||id(3)}}})}})},
  });
  let result;
  if(options.webhook){try{await helper.fulfillShiftCheckout(session);result='success';}catch(e){result=e.reason||'failed';}}
  else {const response=await route.GET(new NextRequest(`http://localhost/api/payments/shift-escrow-checkout/success${options.missing?'':'?session_id=cs_mock'}`));result=new URL(response.headers.get('location')).searchParams.get('payment');}
  return{result,events,receipts,transitions};
}
(async()=>{
  for(const [options,result] of [
    [{missing:true},'missing_session'],[{session:{payment_status:'unpaid'}},'not_paid'],[{session:{mode:'subscription'}},'not_paid'],
    [{user:false},'auth_required'],[{userId:id(99)},'auth_required'],
    [{session:{amount_total:1}},'verification_failed'],[{session:{currency:'gbp'}},'verification_failed'],
    [{metadata:{provider_user_id:id(99)}},'verification_failed'],[{metadata:{business_id:'bad'}},'verification_failed'],
    [{metadata:{business_work_post_id:id(99)}},'verification_failed'],[{payment:{total_charged:'bad'}},'verification_failed'],
    [{payment:{owner_user_id:id(99)}},'verification_failed'],[{payment:{shift_application_id:id(99)}},'verification_failed'],
    [{queryError:{code:'timeout'}},'failed'],
  ]){const r=await scenario(options);assert.equal(r.result,result,JSON.stringify(options));assert.equal(r.transitions.length,0);assert.equal(r.events.length,0);}
  const fresh=await scenario();assert.equal(fresh.result,'success');assert.equal(fresh.transitions.length,1);assert.equal(fresh.events.length,1);
  assert.equal(fresh.transitions[0].p_amount_minor,10000);assert.equal(fresh.transitions[0].p_intent_id,'pi_mock');
  const expanded=await scenario({session:{payment_intent:{id:'pi_mock'}}});assert.equal(expanded.transitions[0].p_intent_id,'pi_mock');
  const replay=await scenario({replay:true});assert.equal(replay.result,'success');assert.equal(replay.events.length,1,'Replay wakes durable notification queue');
  const conflict=await scenario({rpcError:{code:'P0001',message:'SHIFT_RECONCILIATION_REQUIRED'}});assert.equal(conflict.result,'reconciliation_required');assert.equal(conflict.events.length,0);
  assert.equal(conflict.receipts[0].row.metadata.reconciliation_required,true);assert.equal(conflict.receipts[0].config.ignoreDuplicates,true);
  assert.equal((await scenario({rpcError:{code:'57014'}})).result,'failed');
  assert.equal((await scenario({webhook:true,user:false})).result,'success','Verified webhook fulfillment does not depend on browser login');
  console.log('PASS: shift session ownership/type/metadata/amount/currency checks, atomic RPC, replay notification recovery, conflict receipt preservation, transient retry and browser-independent fulfillment. No charge/network.');
})().catch(error=>{console.error(error);process.exitCode=1;});
