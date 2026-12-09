const assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript');
const {configureBookingWebhook}=require('./configure-booking-webhook.cjs');
const URL='https://www.anyjob.ie/api/payments/booking-webhook';
const events=['checkout.session.completed','checkout.session.async_payment_succeeded'];
async function scenario(existing=null, listed=[], saved=true, endpointChanges={}) {
  const calls=[];
  const endpoint={id:'we_fixture',url:URL,status:'enabled',enabled_events:events,secret:'whsec_fixture',livemode:false,...endpointChanges};
  const stripe={webhookEndpoints:{retrieve:async()=>endpoint,list:async function*(){yield*listed;},create:async(body,options)=>{calls.push({body,options});return endpoint;}}};
  const admin={rpc:async(name,args)=>name==='get_booking_webhook_config'?{data:existing}:{data:saved,error:saved?null:{message:'unavailable'}}};
  let result,error;try{result=await configureBookingWebhook(stripe,admin);}catch(e){error=e;}
  return {calls,result,error};
}
(async()=>{
  const fresh=await scenario();assert.equal(fresh.calls.length,1);assert.deepEqual(fresh.calls[0].body.enabled_events,events);assert.equal(fresh.calls[0].body.url,URL);assert.ok(!('secret' in fresh.result));
  const existing=await scenario({endpointId:'we_fixture'});assert.equal(existing.calls.length,0);assert.equal(existing.result.existing,true);
  assert.ok((await scenario({endpointId:'we_fixture'},[],true,{status:'disabled'})).error);
  const duplicate=await scenario(null,[{url:URL}]);assert.ok(duplicate.error);assert.equal(duplicate.calls.length,0);
  assert.ok((await scenario(null,[],false)).error);
  assert.ok((await scenario(null,[],true,{secret:null})).error);
  const source=ts.transpileModule(fs.readFileSync('src/lib/payments/webhook-secret.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText;
  let reads=0,dbResult={data:{secret:'whsec_vault'},error:null};const module={exports:{}};const env={};
  new Function('exports','require','module','process',source)(module.exports,n=>n==='server-only'?{}:{createAdminSupabaseClient:()=>({rpc:async()=>{reads++;return dbResult;}})},module,{env});
  env.STRIPE_BOOKING_WEBHOOK_SECRET='whsec_env';assert.equal(await module.exports.getBookingWebhookSecret(),'whsec_env');assert.equal(reads,0);
  delete env.STRIPE_BOOKING_WEBHOOK_SECRET;assert.equal(await module.exports.getBookingWebhookSecret(),'whsec_vault');
  dbResult={data:null,error:null};assert.equal(await module.exports.getBookingWebhookSecret(),null);
  dbResult={data:null,error:{message:'unavailable'}};await assert.rejects(()=>module.exports.getBookingWebhookSecret());
  console.log('PASS: webhook provision scope, idempotence, duplicate protection, persistence failure, secret-free results, and fail-closed Vault lookup. No network or charges.');
})().catch(e=>{console.error(e);process.exitCode=1;});
