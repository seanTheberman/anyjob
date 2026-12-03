const fs = require('node:fs');
const assert = require('node:assert/strict');
const ts = require('typescript');
function load(file,mocks) {
  const m={exports:{}};
  new Function('exports','require','module',ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText)(m.exports,n=>n in mocks?mocks[n]:require(n),m);
  return m.exports;
}
const support=load('src/lib/support/tickets.ts',{});
async function scenario({user=true,ticket=true,code=null,inserted=true,previousStatus='closed',type='provider',messageId}={}) {
  let args,events=[];
  const q={select:()=>q,eq:()=>q,maybeSingle:async()=>({data:ticket?{id:'ticket',requester_type:type,title:'QA',status:previousStatus}:null})};
  const mocks={
    '@/lib/support/tickets':support,
    '@/lib/auth/fast-user':{getFastAuthUser:async()=>user?{id:'requester',email:'qa@example.invalid'}:null},
    '@/lib/supabase/server':{createServerSupabaseClient:async()=>({})},
    '@/lib/supabase/admin':{createAdminSupabaseClient:()=>({from:()=>q,rpc:async(name,input)=>{assert.equal(name,'reply_to_support_ticket');args=input;return {error:code?{code,message:'mock'}:null,data:{reply:{id:'reply'},status:'open',previousStatus,inserted}};}})},
    '@/lib/notifications/email-functions':{scheduleJobEvent:payload=>events.push(payload)},
  };
  const route=load('src/app/api/support/tickets/route.ts',mocks);
  const response=await route.PATCH(new Request('http://localhost/api/support/tickets',{method:'PATCH',body:JSON.stringify({ticketId:'ticket',message:'QA reply',messageId})}));
  return {status:response.status,body:await response.json(),events,args};
}
(async()=>{
  for(const [options,status] of [[{user:false},401],[{ticket:false},404],[{messageId:'invalid'},400],[{code:'PGRST202'},503],[{code:'23505'},409],[{code:'P0002'},404],[{code:'other'},500]]) {
    const result=await scenario(options);assert.equal(result.status,status);assert.equal(result.events.length,0);
  }
  for(const type of ['user','business','provider','contractor']) {
    const result=await scenario({type});assert.equal(result.status,200);assert.equal(result.body.status,'open');assert.equal(result.args.p_requester_id,'requester');
    assert.equal(result.events[0].action,'support_ticket_reopened');
    assert.equal(result.events[0].actionPath,['provider','contractor'].includes(type)?'/pro/help':'/dashboard/help');
  }
  assert.equal((await scenario({inserted:false})).events.length,0);
  assert.equal((await scenario({previousStatus:'waiting_user'})).events[0].action,'support_user_replied');
  console.log('PASS: support reply auth, RPC arguments, missing migration/failure codes, status response, role-correct links and no duplicate notification on retry. Mock route only.');
})().catch(error=>{console.error(error);process.exitCode=1;});
