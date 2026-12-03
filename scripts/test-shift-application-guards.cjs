const fs=require('node:fs'),assert=require('node:assert/strict'),ts=require('typescript');
const {NextRequest}=require('next/server');
function load(file,mocks){const m={exports:{}};new Function('exports','require','module',ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(m.exports,n=>n in mocks?mocks[n]:require(n),m);return m.exports;}
async function apply({user=true,available=true,postStatus='approved',owner='owner',niche='cleaning',workerCountry='IE',market='IE',blocked=false,existing=null,lookupError=false,insertCode=null,endsAt='2099-01-01T00:00:00Z',entitled=true}={}){
  let inserts=[],events=[],entitlementCalls=0;
  const worker={status:available?'available':'unavailable',niches:['cleaning'],country_code:workerCountry};
  const post={id:'post',business_id:'business',owner_user_id:owner,business:{status:'approved'},status:postStatus,niche,country_code:'IE',work_type:'part_time_day_wage',ends_at:endsAt,business_preferred_hourly_rate:20};
  const db={from:table=>{let inserted;const q={select:()=>q,eq:()=>q,maybeSingle:async()=>table==='shift_worker_profiles'?{data:worker}:table==='business_work_posts'?{data:post}:{data:existing,error:lookupError?{message:'lookup failed'}:null},insert:data=>{inserted=data;inserts.push(data);return q;},single:async()=>({data:{id:'new-app',...inserted},error:insertCode?{code:insertCode}:null})};return q;}};
  const route=load('src/app/api/shifts/apply/route.ts',{
    '@/lib/supabase/server':{createServerSupabaseClient:async()=>({auth:{getUser:async()=>({data:{user:user?{id:'worker'}:null}})}})},
    '@/lib/supabase/admin':{createAdminSupabaseClient:()=>db},
    '@/lib/notifications/email-functions':{scheduleJobEvent:e=>events.push(e)},
    '@/lib/plans/provider-plan-server':{getProviderApplicationEntitlement:async()=>{entitlementCalls++;return{allowed:entitled,message:'Limit'};}},
    '@/lib/safety/blocks':{usersHaveBlockedEachOther:async()=>blocked},
    '@/lib/location/market-location':{viewerCountryCode:async()=>market},
  });
  const result=await route.POST(new NextRequest('http://localhost/api/shifts/apply',{method:'POST',body:JSON.stringify({postId:'post',message:'QA only'})}));
  return{status:result.status,body:await result.json(),inserts,events,entitlementCalls};
}
async function board(){
  const now=new Date(),future=new Date(now.getTime()+86400000).toISOString();let queriedStatuses;
  const job=(id,extra={})=>({id,owner_user_id:'owner',country_code:'IE',work_type:'part_time_day_wage',niche:'cleaning',business:{status:'approved'},ends_at:future,...extra});
  const jobs=[job('submitted'),job('approved'),job('blocked',{owner_user_id:'blocked-owner'}),job('own',{owner_user_id:'worker'}),job('expired',{ends_at:'2000-01-01'}),job('invalid-date',{ends_at:'invalid'})];
  const db={from:table=>{const q={select:()=>q,eq:()=>q,in:(key,values)=>{if(table==='business_work_posts'&&key==='status')queriedStatuses=values;return q;},order:()=>q,maybeSingle:async()=>({data:{status:'available',niches:['cleaning']}}),then:(resolve,reject)=>Promise.resolve({data:table==='business_work_posts'?jobs:[]}).then(resolve,reject)};return q;}};
  const route=load('src/app/api/shifts/route.ts',{
    '@/lib/supabase/server':{createServerSupabaseClient:async()=>db},'@/lib/supabase/admin':{createAdminSupabaseClient:()=>db},
    '@/lib/auth/fast-user':{getFastAuthUser:async()=>({id:'worker'})},'@/lib/location/market-location':{viewerCountryCode:async()=> 'IE'},
    '@/lib/safety/blocks':{blockedParticipantIds:async()=>new Set(['blocked-owner'])},
  });
  const response=await route.GET(new NextRequest('http://localhost/api/shifts'));assert.equal(response.status,200);
  assert.deepEqual(queriedStatuses,['submitted','approved']);assert.deepEqual((await response.json()).jobs.map(j=>j.id),['submitted','approved']);
}
(async()=>{
  for(const [options,status] of [[{user:false},401],[{available:false},403],[{postStatus:'cancelled'},409],[{owner:'worker'},403],[{blocked:true},403],[{niche:'different'},403],[{workerCountry:'GB'},403],[{market:'GB'},403],[{market:null},403],[{endsAt:'2000-01-01'},409],[{lookupError:true},503],[{entitled:false},402]]){
    const r=await apply(options);assert.equal(r.status,status,JSON.stringify(options));assert.equal(r.inserts.length,0);assert.equal(r.events.length,0);
  }
  for(const status of ['accepted','completed','rejected','withdrawn','cancelled']){const r=await apply({existing:{id:'existing',status}});assert.equal(r.status,409);assert.equal(r.inserts.length,0);}
  const duplicate=await apply({existing:{id:'existing',status:'applied'}});assert.equal(duplicate.status,200);assert.equal(duplicate.entitlementCalls,0);assert.equal(duplicate.events.length,0);
  const collision=await apply({insertCode:'23505'});assert.equal(collision.status,409);assert.equal(collision.events.length,0);
  const valid=await apply();assert.equal(valid.status,201);assert.equal(valid.inserts[0].provider_user_id,'worker');assert.equal(valid.events.length,1);
  await board();
  console.log('PASS: worker role/profile/country/niche/block/date gates, lookup failure closed, no decided-application reset, duplicate/retry behavior, one notification, approved/submitted board visibility and hidden expired/own/blocked jobs. Mock database only.');
})().catch(error=>{console.error(error);process.exitCode=1;});
