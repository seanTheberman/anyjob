const fs=require('node:fs'),assert=require('node:assert/strict'),ts=require('typescript');
const {NextRequest}=require('next/server');
const id='11111111-1111-4111-8111-111111111111';
async function run({status='pending',decision='pending',race=false,body={action:'reject'}}={}){
  const writes=[],events=[];
  const db={from(table){const state={filters:[]};const q={select:()=>q,eq(key,value){state.filters.push([key,value]);return q;},update(value){state.update=value;writes.push(state);return q;},maybeSingle:async()=>({data:table==='sellers'?{first_name:'QA'}:state.update?(race?null:{id,...state.update}):{id,user_id:'buyer',target_provider_id:'provider',request_visibility:'private',provider_decision_status:decision,status},error:null})};return q;}};
  const mocks={'@/lib/supabase/server':{createServerSupabaseClient:async()=>({auth:{getUser:async()=>({data:{user:{id:'provider'}},error:null})}})},'@/lib/supabase/admin':{createAdminSupabaseClient:()=>db},'@/lib/notifications/email-functions':{scheduleJobEvent:event=>events.push(event)}};
  const m={exports:{}};
  new Function('exports','require','module',ts.transpileModule(fs.readFileSync('src/app/api/provider/private-requests/[id]/route.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText)(m.exports,n=>n in mocks?mocks[n]:require(n),m);
  const response=await m.exports.PATCH(new NextRequest('http://localhost/api/provider/private-requests/'+id,{method:'PATCH',body:JSON.stringify(body)}),{params:Promise.resolve({id})});
  return {status:response.status,writes,events};
}
(async()=>{
  for(const status of ['cancelled','completed','converted','expired','rejected','bid_accepted','in_progress']){const result=await run({status});assert.equal(result.status,409);assert.equal(result.writes.length,0);assert.equal(result.events.length,0);}
  for(const body of [null,[],{}, {action:'accept'}])assert.equal((await run({body})).status,400);
  assert.equal((await run({decision:'accepted'})).status,409);
  for(const status of ['pending','submitted']){const result=await run({status});assert.equal(result.status,200);assert.equal(result.events.length,1);assert.ok(result.writes[0].filters.some(([key,value])=>key==='status'&&value===status));}
  const race=await run({race:true});assert.equal(race.status,409);assert.equal(race.events.length,0);
  const bid=fs.readFileSync('src/app/api/bids/route.ts','utf8');assert.match(bid,/\.eq\("provider_decision_status", "pending"\)\s*\.eq\("status", inquiry.status\)/);
  console.log('PASS: private rejection cannot overwrite cancelled/closed work, valid pending decisions retain status CAS, conflict emits no notification, malformed requests rejected; private quote acceptance also filters original status. Mocked database.');
})().catch(error=>{console.error(error);process.exitCode=1;});
