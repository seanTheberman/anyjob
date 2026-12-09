const fs=require('node:fs');
const assert=require('node:assert/strict');
const ts=require('typescript');
const termsModule={exports:{}};
new Function('exports','require','module',ts.transpileModule(fs.readFileSync('src/lib/legal/job-posting-terms.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText)(termsModule.exports,require,termsModule);
const terms=termsModule.exports;
const compiled=ts.transpileModule(fs.readFileSync('src/app/api/business/posts/route.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText;
async function scenario({allowed=true,unavailable=false,insertError=null,user=true,consent={terms_accepted:true,terms_version:terms.JOB_POSTING_TERMS_VERSION}}={}){
  let inserts=0,notifications=0,stored;
  const business={id:'business',owner_user_id:'owner',status:'approved',registration_number:'QA',document_url:'mock-document',country_code:'IE'};
  const admin={from:()=>{
    let writing=false;
    const q={};
    for(const method of ['select','eq','order','limit'])q[method]=()=>q;
    q.insert=values=>{stored=values;writing=true;inserts++;return q;};
    q.maybeSingle=async()=>({data:business,error:null});
    q.single=async()=>({data:writing?{id:'post'}:null,error:insertError});
    return q;
  }};
  const mocks={
    '@/lib/legal/job-posting-terms':terms,
    '@/lib/supabase/admin':{createAdminSupabaseClient:()=>admin},
    '@/lib/auth/fast-user':{getFastAuthUser:async()=>user?{id:'owner'}:null},
    '@/lib/auth/business-approval-policy':{permitsOwnerDocumentWaiver:()=>false},
    '@/lib/supabase/server':{createServerSupabaseClient:async()=>({})},
    '@/lib/shift-work':{SHIFT_NICHES:[{value:'cleaning'}],WORK_TYPES:[{value:'part_time_day_wage'}]},
    '@/lib/notifications/email-functions':{scheduleJobEvent:()=>{notifications++;}},
    '@/lib/plans/provider-plan-server':{getBusinessPostEntitlement:async()=>{
      if(unavailable)throw new Error('unavailable');
      return {allowed,plan:{id:'business-free'},usage:{total:2,limit:2},message:'Limit reached'};
    }},
  };
  const module={exports:{}};
  new Function('exports','require','module',compiled)(module.exports,name=>name in mocks?mocks[name]:require(name),module);
  const response=await module.exports.POST(new Request('http://localhost/api/business/posts',{method:'POST',body:JSON.stringify({...consent,workType:'part_time_day_wage',niche:'cleaning',industry:'Cleaning',roleTitle:'Cleaner',description:'QA-only mock request',address:'QA address',city:'Dublin',headcount:1,startDate:'2027-01-01',endDate:'2027-01-01',startTime:'09:00',endTime:'17:00'})}));
  return {status:response.status,body:await response.json(),inserts,notifications,stored};
}
async function main(){
  for(const consent of [{},{terms_accepted:false},{terms_accepted:'true'},{terms_accepted:true,terms_version:'old'},{terms_accepted:true}]) {
    const rejected=await scenario({consent});
    assert.equal(rejected.status,consent.terms_accepted===true?409:400);
    assert.equal(rejected.inserts,0);assert.equal(rejected.notifications,0);
  }
  let result=await scenario({allowed:false});
  assert.equal(result.status,402);assert.equal(result.inserts,0);assert.equal(result.notifications,0);assert.equal(result.body.upgradeRequired,true);
  result=await scenario({unavailable:true});assert.equal(result.status,503);assert.equal(result.inserts,0);
  result=await scenario({insertError:{message:'BUSINESS_POST_LIMIT_REACHED'}});assert.equal(result.status,402);assert.equal(result.notifications,0);
  result=await scenario();assert.equal(result.status,201);assert.equal(result.inserts,1);assert.equal(result.notifications,1);
  assert.equal(result.stored.terms_version,terms.JOB_POSTING_TERMS_VERSION);
  assert.equal(result.stored.terms_url,'/terms-of-use');
  assert.ok(Number.isFinite(Date.parse(result.stored.terms_accepted_at)));
  result=await scenario({user:false});assert.equal(result.status,401);assert.equal(result.inserts,0);
  console.log('PASS: posting API quota rejection before insertion, fail-closed lookup, concurrent database-limit response, approved post and anonymous denial');
}
main().catch(error=>{console.error(error);process.exitCode=1;});
