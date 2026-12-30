const fs=require('node:fs'),assert=require('node:assert/strict'),ts=require('typescript');
const {NextRequest}=require('next/server');
const Stripe=require('stripe');
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
function load(file,mocks={}){const m={exports:{}};new Function('exports','require','module',ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(m.exports,n=>n in mocks?mocks[n]:require(n),m);return m.exports;}
const base={id:'cs_qa',mode:'payment',payment_status:'paid',amount_total:3000,currency:'eur',payment_intent:'pi_qa',metadata:{type:'bid_acceptance_fee',bid_id:id(11),inquiry_id:id(10),provider_id:id(2),buyer_id:id(1),seller_quote:'150',anyjob_fee:'30',client:'web'}};
async function scenario(options={}){
  const calls=[],events=[],receipts=[];
  const session={...base,...options.session,metadata:{...base.metadata,...options.metadata}};
  const bid={id:id(11),inquiry_id:id(10),provider_id:id(2),amount:150,inquiry:{id:id(10),user_id:id(1)},...options.bid};
  const selection={id:id(15),inquiry_id:id(10),bid_id:id(11),token:'qa-token',recipient_email:'qa@anyjob.test',...options.selection};
  const db={from:table=>{const q={select:()=>q,eq:()=>q,upsert:async(row,config)=>{receipts.push({row,config});return{error:options.receiptError};},maybeSingle:async()=>({data:table==='bids'?bid:selection,error:options.queryError})};return q;},rpc:async(name,args)=>{calls.push({name,args});return{data:options.noReceipt?null:{transactionId:id(20),changed:options.replay?false:true},error:options.rpcError};}};
  const helper=load('src/lib/payments/fulfill-booking.ts',{'server-only':{},'@/lib/booking-token':load('src/lib/booking-token.ts'),'@/lib/supabase/admin':{createAdminSupabaseClient:()=>db},'@/lib/payments/notification-outbox':{schedulePaymentNotifications:event=>events.push(event)}});
  let result,error;try{result=await helper.fulfillBookingCheckout(session);}catch(e){error=e;}
  return{result,error,calls,events,receipts,helper,session};
}
(async()=>{
  const modern={fee_version:"ie1",rate_bps:"1500",connection_cents:"1795",connection_waived:"false",anyjob_fee:"40.45"};
  const paid=await scenario({metadata:modern,session:{amount_total:4045}});
  assert.equal(paid.calls[0].name,"fulfill_booking_checkout_ie1");
  assert.equal(paid.calls[0].args.p_connection_cents,1795);
  const member=await scenario({metadata:{...modern,connection_cents:"0",connection_waived:"true",anyjob_fee:"22.50"},session:{amount_total:2250}});
  assert.equal(member.calls[0].args.p_waived,true);
  for(const [options,reason] of [
    [{metadata:modern},"verification_failed"],
    [{metadata:{...modern,connection_waived:"true"},session:{amount_total:4045}},"verification_failed"],
    [{session:{mode:'subscription'}},'not_paid'],[{session:{payment_status:'unpaid'}},'not_paid'],[{metadata:{type:'other'}},'not_paid'],
    [{metadata:{buyer_id:'malformed'}},'verification_failed'],[{metadata:{buyer_id:id(3)}},'verification_failed'],
    [{metadata:{provider_id:id(3)}},'verification_failed'],[{metadata:{inquiry_id:id(99)}},'verification_failed'],
    [{metadata:{seller_quote:'100'}},'verification_failed'],[{metadata:{anyjob_fee:'1'}},'verification_failed'],
    [{session:{amount_total:1}},'verification_failed'],[{session:{currency:'gbp'}},'verification_failed'],
    [{bid:{amount:'NaN'}},'verification_failed'],
  ]){const r=await scenario(options);assert.equal(r.error?.reason,reason);assert.equal(r.calls.length,0);assert.equal(r.events.length,0);}
  const fresh=await scenario();assert.equal(fresh.error,undefined);assert.equal(fresh.result.changed,true);assert.equal(fresh.calls[0].name,'fulfill_booking_checkout');
  assert.match(fresh.calls[0].args.p_visit_code,/^\d{4}$/);assert.equal(fresh.calls[0].args.p_amount_minor,3000);assert.equal(fresh.events.length,1);
  assert.equal((await scenario({replay:true})).events.length,1);
  const failed=await scenario({rpcError:{code:'P0001',message:'BOOKING_NO_LONGER_OPEN'}});assert.equal(failed.error.reason,'reconciliation_required');assert.equal(failed.events.length,0);
  assert.equal(failed.receipts[0].row.metadata.reconciliation_required,true);assert.equal(failed.receipts[0].config.ignoreDuplicates,true);
  const transient=await scenario({rpcError:{code:'57014',message:'timeout'}});assert.equal(transient.receipts.length,0);
  assert.ok((await scenario({queryError:{message:'unavailable'}})).error);assert.ok((await scenario({noReceipt:true})).error);
  const selected={type:'anyjob_select_quote_acceptance_fee',selection_id:id(15),token:'qa-token',buyer_email:'qa@anyjob.test'};
  assert.equal((await scenario({metadata:selected})).result.changed,true);
  for(const selection of [{token:'wrong'},{bid_id:id(99)},{recipient_email:'other@anyjob.test'}]){const r=await scenario({metadata:selected,selection});assert.equal(r.error.reason,'verification_failed');assert.equal(r.calls.length,0);}

  // Real SDK signature verification, with network/fulfillment replaced by mocks.
  const stripe=new Stripe('sk_test_not_a_real_key'),secret='whsec_local_qa',prior=process.env.STRIPE_BOOKING_WEBHOOK_SECRET;
  let fulfilled=0,fail=false;
  const attempts=[];
  const recovery = {createAdminSupabaseClient:()=>({from: table=>({
    upsert:async (row,options)=>{attempts.push({table,row,options});return {error:attempts.length>1?{}:null};}
  })})};
  const webhook=load('src/app/api/payments/booking-webhook/route.ts',{'@/lib/supabase/admin':recovery,'@/lib/payments/connection-pass':{fulfillPass:async()=>{fulfilled++;}},'@/lib/payments/webhook-secret':{getBookingWebhookSecret:async()=>process.env.STRIPE_BOOKING_WEBHOOK_SECRET||null},'@/lib/stripe/server':{getStripe:()=>stripe},'@/lib/payments/fulfill-shift':{fulfillShiftCheckout:async()=>{fulfilled++;if(fail)throw new Error('QA shift failure');}},'@/lib/payments/fulfill-booking':{BOOKING_CHECKOUT_TYPES:fresh.helper.BOOKING_CHECKOUT_TYPES,fulfillBookingCheckout:async()=>{fulfilled++;if(fail)throw new Error('QA failure');}}});
  const send=async(event,signature)=>{const payload=JSON.stringify(event);return webhook.POST(new NextRequest('http://localhost/api/payments/booking-webhook',{method:'POST',body:payload,headers:{'stripe-signature':signature||stripe.webhooks.generateTestHeaderString({payload,secret})}}));};
  const event={id:'evt_qa',object:'event',type:'checkout.session.completed',data:{object:base}};
  try{
    delete process.env.STRIPE_BOOKING_WEBHOOK_SECRET;assert.equal((await send(event)).status,503);
    process.env.STRIPE_BOOKING_WEBHOOK_SECRET=secret;assert.equal((await send(event,'invalid')).status,400);assert.equal(fulfilled,0);
    assert.equal((await send({...event,type:'unrelated'})).status,200);assert.equal(fulfilled,0);
    assert.equal((await send({...event,data:{object:{...base,payment_status:'unpaid'}}})).status,200);assert.equal(fulfilled,0);
    assert.equal((await send(event)).status,200);assert.equal(fulfilled,1);
    assert.equal((await send({...event,type:'checkout.session.async_payment_succeeded'})).status,200);assert.equal(fulfilled,2);
    assert.equal((await send({...event,data:{object:{...base,metadata:{type:"connection_pass"}}}})).status,200);
    assert.equal(fulfilled,3);
    assert.equal(attempts.length,0);
    fail=true;assert.equal((await send(event)).status,500);
    assert.deepEqual(attempts,[{table:'paid_webhook_failures',row:{session_id:base.id,event_id:event.id},options:{onConflict:'session_id',ignoreDuplicates:true}}]);
  }finally{if(prior===undefined)delete process.env.STRIPE_BOOKING_WEBHOOK_SECRET;else process.env.STRIPE_BOOKING_WEBHOOK_SECRET=prior;}
  let fulfilledRoute=0,currentSession={...base},user={id:id(1)},failRoute=false;
  const route=load('src/app/api/payments/bid-checkout/success/route.ts',{
    '@/lib/payments/fulfill-booking':{BookingVerificationError:fresh.helper.BookingVerificationError,fulfillBookingCheckout:async()=>{fulfilledRoute++;if(failRoute)throw new fresh.helper.BookingVerificationError('reconciliation_required');}},
    '@/lib/stripe/server':{getStripe:()=>({checkout:{sessions:{retrieve:async()=>currentSession}}})},
    '@/lib/supabase/server':{createServerSupabaseClient:async()=>({auth:{getUser:async()=>({data:{user}})}})},
  });
  const redirect=async(query='?session_id=cs_qa')=>(await route.GET(new NextRequest(`http://localhost/api/payments/bid-checkout/success${query}`))).headers.get('location');
  assert.match(await redirect(''),/missing_session/);assert.equal(fulfilledRoute,0);
  user=null;assert.match(await redirect('?session_id=cs_qa&client=mobile'),/auth_required/);assert.equal(fulfilledRoute,0);
  user={id:id(1)};assert.match(await redirect(),/payment=success/);
  currentSession={...base,metadata:{...base.metadata,client:'mobile'}};user=null;
  assert.equal(await redirect(),`anyjob://requests/${id(10)}?payment=success`);
  failRoute=true;assert.equal(await redirect(),`anyjob://requests/${id(10)}?payment=reconciliation_required`);
  console.log('PASS: booking session type/paid/metadata/amount/currency/selection verification; RPC/event boundary; real Stripe signature verification, unpaid ignored, failure retry; web ownership and trusted mobile return. No network/charge.');
})().catch(error=>{console.error(error);process.exitCode=1;});
