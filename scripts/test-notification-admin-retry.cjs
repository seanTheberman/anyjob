const fs=require('fs'),ts=require('typescript'),assert=require('node:assert/strict');
const id='11111111-1111-4111-8111-111111111111';
function setup(state='dead_letter',denied=false,db){
 const row={id,status:state,payload:{dedupeKey:'keep-me'}},queries=[],logs=[];let updates=0;
 const q={update:values=>{q.values=values;return q;},eq:(key,value)=>{queries.push([key,value]);return q;},select:()=>q,maybeSingle:async()=>{const match=queries.every(([k,v])=>row[k]===v);if(match){Object.assign(row,q.values);updates++;}return{data:match?{id}:null};}};
 const mocks={'server-only':{},'crypto':require('crypto'),'next/cache':{revalidatePath:()=>{}},'next/navigation':{},'@/lib/auth/admin':{requireAdmin:async()=>{if(denied)throw Error('Forbidden');return{id:'admin'};}},'@/lib/auth/admin-api':{logAdminAction:async action=>logs.push(action)},'@/lib/notifications/email-functions':{},'@/lib/notifications/expo-push':{},'@/lib/supabase/admin':{createAdminSupabaseClient:()=>db||({from:table=>{assert.equal(table,'notification_dispatch_events');return q;}})}};
 const m={exports:{}};new Function('exports','require','module',ts.transpileModule(fs.readFileSync('src/app/admin/_lib/admin-notifications.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(m.exports,n=>mocks[n],m);
 return{...m.exports,row,queries,logs,get updates(){return updates;}};
}
(async()=>{
 const unknown={error:{},count:0,data:null};
 const q={select:()=>q,eq:()=>q,gte:()=>q,order:()=>q,limit:()=>q,in:()=>q,maybeSingle:()=>q,then:resolve=>resolve(unknown)};
 const health=await setup(undefined,false,{from:()=>q,rpc:async()=>unknown}).getEmailDeliveryHealth();
 for(const key of ['pending','failed','sentLastSevenDays','dispatchPending','dispatchFailed','outbox'])assert.equal(health[key],null);
 const form=new FormData();form.set('dispatch_id',id);
 const denied=setup('dead_letter',true);await assert.rejects(()=>denied.retryFailedNotification(form),/Forbidden/);assert.equal(denied.queries.length,0);
 const invalid=setup();const bad=new FormData();bad.set('dispatch_id','anything');await assert.rejects(()=>invalid.retryFailedNotification(bad));assert.equal(invalid.queries.length,0);
 for(const status of ['pending','processing','accepted']){const h=setup(status);await h.retryFailedNotification(form);assert.equal(h.updates,0);assert.equal(h.logs.length,0);}
 const h=setup();await h.retryFailedNotification(form);assert.equal(h.row.status,'pending');assert.equal(h.row.attempts,0);assert.deepEqual(h.row.payload,{dedupeKey:'keep-me'});assert.equal(h.logs.length,1);await h.retryFailedNotification(form);assert.equal(h.updates,1,'Double-click cannot requeue an active event');
 console.log('PASS: admin-only retries, identifier validation, dead-letter-only transition, preserved payload/dedupe, audit log and double-submit exclusion.');
})().catch(e=>{console.error(e);process.exitCode=1;});
