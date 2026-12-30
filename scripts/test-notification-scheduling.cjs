const fs=require('node:fs'),assert=require('node:assert/strict'),ts=require('typescript');
function setup(mode='ok'){
 const callbacks=[],requests=[],events=[],acks=[];
 const api={from:table=>{assert.equal(table,'notification_dispatch_events');return{update:patch=>{
    const filters={};
    const q={eq:(k,v)=>{filters[k]=v;return q},select:()=>q,maybeSingle:async()=>{
      acks.push({patch,filters});return {data:mode==='lost'?null:{id:'receipt'}};
    }};
    return q;
  },insert:row=>({select:()=>({single:async()=>{if(mode==='enqueue')return{error:{}};events.push({id:'event',lease_token:'lease',...row});return{data:{id:'event'}};}})})};},rpc:async(name,args)=>{
  if(name==='claim_notification_dispatch'){if(mode==='claim')throw Error('Worker unavailable');return{data:events};}
  acks.push(args);return mode==='ack'?{error:{}}:{data:true};
 }};
 const mocks={'@/lib/notifications/expo-push':{checkExpoReceipts:async()=>mode==='missing'?null:{accepted:1,rejected:1}},'server-only':{},'next/server':{after:fn=>callbacks.push(fn)},'@/lib/supabase/admin':{createAdminSupabaseClient:()=>api},'@/lib/notifications/event-catalog':{notificationFunctionByAction:{qa_event:'platform-notifications',process_pending_email_outbox:'activity-notifications'}}};
 const m={exports:{}};new Function('exports','require','module','fetch','process',ts.transpileModule(fs.readFileSync('src/lib/notifications/email-functions.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(m.exports,n=>mocks[n],m,async(url,options)=>{requests.push({url,options});if(mode==='network')throw Error('Offline');return{ok:true,json:async()=>mode==='body'?{error:'Storage failed'}:{queued:true}};},{env:{NEXT_PUBLIC_SUPABASE_URL:'https://example.invalid',SUPABASE_SERVICE_ROLE_KEY:'mock-only'}});
 return{...m.exports,callbacks,requests,events,acks};
}
(async()=>{
 for(const mode of ['ok','missing','lost']){
   const h=setup(mode);
   h.events.push({action:'expo_receipts',id:'receipt',lease_token:'lease',payload:{tickets:['a','b']}});
   if(mode==='lost')await assert.rejects(h.dispatchNotificationEvents(),/lease lost/);
   else if(mode==='missing'){
     assert.equal((await h.dispatchNotificationEvents()).pending,1);
     assert.equal(h.acks[0].p_lease,'lease');
   } else {
     assert.equal((await h.dispatchNotificationEvents()).accepted,1);
     assert.deepEqual(h.acks[0].patch.payload,{accepted:1,rejected:1});
     assert.deepEqual(h.acks[0].filters,{id:'receipt',status:'processing',lease_token:'lease'});
   }
   assert.equal(h.requests.length,0);
 }
 const scheduled=setup();await scheduled.scheduleJobEvent({action:'qa_event',eventId:'qa'});
 assert.equal(scheduled.events.length,1,'Persist before returning');assert.equal(scheduled.requests.length,0,'No handler network before response');assert.equal(scheduled.callbacks.length,1);
 await scheduled.callbacks[0]();assert.equal(scheduled.requests.length,1);assert.deepEqual(JSON.parse(scheduled.requests[0].options.body),scheduled.events[0].payload);assert.ok(scheduled.events[0].payload.changedAt);assert.equal(scheduled.acks[0].p_lease,'lease');assert.equal(scheduled.acks[0].p_error,null);
 for(const mode of ['network','body','claim','ack']){const h=setup(mode);const accepted=await h.notifyJobEvent({action:'qa_event'});assert.equal(accepted.ok,true,mode+': persistence stays acknowledged');assert.equal(accepted.body.queued,true);if(['network','body'].includes(mode))assert.ok(h.acks[0].p_error);}
 const failed=setup('enqueue');assert.equal((await failed.notifyJobEvent({action:'qa_event'})).ok,false);await assert.rejects(()=>failed.scheduleJobEvent({action:'qa_event'}));assert.equal(failed.callbacks.length,0);
 const worker=setup();await worker.notifyJobEvent({action:'process_pending_email_outbox'});assert.equal(worker.events.length,0);assert.equal(worker.requests.length,1);assert.equal((await worker.notifyJobEvent({action:'unknown'})).ok,false);
 console.log('PASS: persist-before-response, deferred fast path, stable retry payload, lease acknowledgement, durable acceptance on transport/claim/save failure, enqueue failure and nonrecursive workers.');
})().catch(error=>{console.error(error);process.exitCode=1;});
