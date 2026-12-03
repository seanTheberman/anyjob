const fs=require('node:fs');
const assert=require('node:assert/strict');
const ts=require('typescript');
const callbacks=[];const requests=[];
const m={exports:{}};
const mocks={'server-only':{},'next/server':{after:fn=>callbacks.push(fn)},'@/lib/notifications/event-catalog':{notificationFunctionByAction:{qa_event:'platform-notifications'}}};
new Function('exports','require','module','fetch','process',ts.transpileModule(fs.readFileSync('src/lib/notifications/email-functions.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText)(m.exports,n=>mocks[n],m,async(url,options)=>{requests.push({url,options});return {ok:true,json:async()=>({queued:true})};},{env:{NEXT_PUBLIC_SUPABASE_URL:'https://example.invalid',SUPABASE_SERVICE_ROLE_KEY:'mock-only'}});
async function main(){
  const routes=['upload','dashboard/requests/[id]','mobile/verification','payments/buyer-plan-checkout/success','payments/business-plan-checkout/success','admin/payments/[id]','admin/manual-jobs'];
  for(const route of routes){
    const source=fs.readFileSync(`src/app/api/${route}/route.ts`,'utf8');
    assert.ok(source.includes('scheduleJobEvent({'),`${route} must schedule its follow-up`);
    assert.doesNotMatch(source,/void\s+notifyJobEvent/);
  }
  m.exports.scheduleJobEvent({action:'qa_event',eventId:'qa-id'});
  assert.equal(requests.length,0,'Scheduling must not block the route response on a network request');assert.equal(callbacks.length,1);
  await callbacks[0]();assert.equal(requests.length,1);assert.equal(requests[0].url,'https://example.invalid/functions/v1/platform-notifications');
  assert.deepEqual(JSON.parse(requests[0].options.body),{tenantSlug:'default',action:'qa_event',eventId:'qa-id'});
  console.log('PASS: notification registered with Next after, payload retained, dispatch deferred until after response');
}
main().catch(error=>{console.error(error);process.exitCode=1;});
