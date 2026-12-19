const fs=require('node:fs');
const assert=require('node:assert/strict');
const ts=require('typescript');
function load(file,mocks={}) {
  const m={exports:{}};
  new Function('exports','require','module',ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(m.exports,n=>n in mocks?mocks[n]:require(n),m);
  return m.exports;
}
const id='22222222-2222-4222-8222-222222222222';
let seller={id,email:'private@example.invalid',phone:'+10000000000',first_name:'QA',last_name:'Provider',country:'Ireland',country_code:'IE',status:'approved',hourly_rate:50,service_category:'Cleaning'};
let buyer=null,blocked=false,market='IE',genericReads=0,reviews=[];
const db={from:table=>{
  const filters={};
  const result=single=>{
    if(table==='sellers') {const match=seller&&Object.entries(filters).every(([key,value])=>seller[key]===value);return {data:single?(match?seller:null):(match?[seller]:[])};}
    if(table==='buyers') return {data:buyer};
    if(table==='eloo_reviews') return {data:reviews.filter(row=>Object.entries(filters).every(([key,value])=>row[key]===value))};
    if(table==='eloo_profiles') {genericReads++;return {data:{id,first_name:'QA',last_name:'User',rating:0,review_count:0}};}
    return {data:single?null:[]};
  };
  const q={select:()=>q,eq:(key,value)=>{filters[key]=value;return q;},in:()=>q,order:()=>q,limit:()=>q,not:(column)=>{assert.notEqual(column,'booking_id','Job and shift reviews must not require a legacy booking');return q;},neq:()=>q,
    single:async()=>result(true),maybeSingle:async()=>result(true),then:(resolve,reject)=>Promise.resolve(result(false)).then(resolve,reject)};
  return q;
}};
const countries={countryCodeFromName:name=>name==='Ireland'?'IE':name==='UK'?'GB':null,viewerCountryCode:async()=>market};
const providers=load('src/lib/real-providers.ts',{
  '@/lib/service-catalogue/server':{readServiceCatalogue:async()=>({categories:[]})},
  '@/lib/service-catalogue/provider-category':load('src/lib/service-catalogue/provider-category.ts'),
  'next/navigation':{notFound:()=>{throw new Error('not found');}},
  '@/lib/supabase/admin':{createAdminSupabaseClient:()=>db},
  '@/lib/provider-stats':{getProviderStatsMap:async()=>new Map([[id,{rating:0,reviewCount:0,completedJobs:0}]])},
  '@/lib/location/market-location':countries,
});
const route=load('src/app/api/profile/[id]/route.ts',{
  'next/cache':{unstable_cache:fn=>fn},'@supabase/supabase-js':{createClient:()=>db},
  '@/lib/real-providers':providers,'@/lib/location/market-location':countries,
  '@/lib/supabase/server':{createServerSupabaseClient:async()=>db},
  '@/lib/auth/fast-user':{getFastAuthUser:async()=>({id:'viewer'})},
  '@/lib/location/service-areas':{getSellerServiceAreas:async()=>new Map(),serviceAreaMatches:()=>true,serviceAreasForDisplay:x=>x,viewerServiceLocation:async()=>({})},
  '@/lib/safety/blocks':{usersHaveBlockedEachOther:async()=>blocked,blockedParticipantIds:async()=>new Set()},
  '@/lib/analytics/listing-impressions':{recordListingImpressions:async()=>{}},
});
const get=role=>route.GET(new Request(`http://localhost/api/profile/${id}${role?'?role=provider':''}`),{params:Promise.resolve({id})});
(async()=>{
  const result=await get(true);assert.equal(result.status,200);const data=await result.json();
  assert.equal(data.provider.hourlyRate,'From €50 / hour');
  assert.equal(data.provider.name,'QA Provider');assert.equal(data.provider.email,undefined);assert.equal(data.provider.phone,undefined);
  assert.equal(data.provider.reviewCount,0);assert.equal(data.provider.rating,0);
  reviews=[{id:'qa-job-review',reviewee_id:id,rating:5,is_public:true,booking_id:null,service_inquiry_id:'qa-job',comment:'Isolated QA job review',created_at:'2026-12-03',reviewer:{first_name:'QA',last_name:'Buyer'}},{id:'qa-shift-review',reviewee_id:id,rating:4,is_public:true,booking_id:null,shift_application_id:'qa-shift',comment:'Isolated QA shift review',created_at:'2026-12-03',reviewer:{first_name:'QA',last_name:'Business'}},{id:'private-review',reviewee_id:id,rating:1,is_public:false,comment:'Private'}];
  const withReviews=await (await get(true)).json();
  assert.equal(withReviews.provider.writtenReviews.length,2);
  assert.ok(withReviews.provider.writtenReviews.some(review=>review.id==='qa-job-review'));
  assert.ok(withReviews.provider.writtenReviews.some(review=>review.id==='qa-shift-review'));
  reviews=[];
  blocked=true;assert.equal((await get(true)).status,404);blocked=false;
  market='GB';const before=genericReads;
  assert.equal((await get(true)).status,404);assert.equal((await get(false)).status,404);assert.equal(genericReads,before,'Cross-market seller must not fall through to generic profile');
  market='IE';seller.status='pending';assert.equal((await get(true)).status,404);assert.equal((await get(false)).status,404);
  seller=null;buyer={id,first_name:'QA',last_name:'Buyer',rating:0,review_count:0};
  const buyerResult=await get(false);assert.equal(buyerResult.status,200);assert.equal((await buyerResult.json()).first_name,'QA');
  assert.equal((await get(true)).status,404,'Explicit provider requests must not return a buyer payload');
  console.log('PASS: public provider payload omits email/phone, real zero stats preserved, block/country/approval gates cannot fall through, buyer and provider payloads remain distinct. Mock database only.');
})().catch(error=>{console.error(error);process.exitCode=1;});
