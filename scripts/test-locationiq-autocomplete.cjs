const fs=require('node:fs'),assert=require('node:assert/strict'),ts=require('typescript');
const {PGlite}=require('@electric-sql/pglite');const {NextRequest}=require('next/server');
function load(mocks){const m={exports:{}};new Function('exports','require','module',ts.transpileModule(fs.readFileSync('src/app/api/location/autocomplete/route.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText)(m.exports,n=>n in mocks?mocks[n]:require(n),m);return m.exports;}
(async()=>{const db=new PGlite();const originalFetch=global.fetch,originalKey=process.env.LOCATIONIQ_API_KEY;
try{await db.exec('create schema private;create role anon;create role authenticated;create role service_role;');await db.exec(fs.readFileSync('supabase/migrations/20261213090000_locationiq_request_budget.sql','utf8'));
assert.equal((await db.query('select claim_locationiq_request() as allowed')).rows[0].allowed,true);
assert.equal((await db.query('select claim_locationiq_request() as allowed')).rows[0].allowed,false);
await db.exec("update private.locationiq_budget set last_request=now()-interval '2 seconds',day_count=4900");assert.equal((await db.query('select claim_locationiq_request() as allowed')).rows[0].allowed,false);
await db.exec("update private.locationiq_budget set day=current_date-1,minute=now()-interval '1 day',minute_count=55");assert.equal((await db.query('select claim_locationiq_request() as allowed')).rows[0].allowed,true);
assert.equal((await db.query("select has_function_privilege('anon','claim_locationiq_request()','EXECUTE') as allowed")).rows[0].allowed,false);
let allowed=true,calls=0;const route=load({'@/lib/supabase/admin':{createAdminSupabaseClient:()=>({rpc:async()=>({data:allowed})})}});
const get=(q,country='ie')=>route.GET(new NextRequest('https://local.invalid/api/location/autocomplete?'+new URLSearchParams({q,country})));
delete process.env.LOCATIONIQ_API_KEY;assert.equal((await get('Dublin')).status,503);assert.equal((await get('Du')).status,200);assert.equal((await get('Dublin','bad')).status,400);
process.env.LOCATIONIQ_API_KEY='test-only-key';global.fetch=async url=>{calls++;assert.equal(url.origin,'https://api.locationiq.com');assert.equal(url.searchParams.get('countrycodes'),'ie');return Response.json([{place_id:1,display_name:'Dublin, Ireland',address:{city:'Dublin',country_code:'ie'},licence:'not returned',lat:'53'}]);};
let response=await get('Dublin');assert.equal(response.status,200);const body=await response.json();assert.equal(body.suggestions[0].label,'Dublin, Ireland');assert.ok(!JSON.stringify(body).includes('test-only-key'));assert.ok(!('lat' in body.suggestions[0]));
allowed=false;assert.equal((await get('Dublin')).status,429);assert.equal(calls,1);allowed=true;global.fetch=async()=>{throw Error('offline')};assert.equal((await get('Dublin')).status,503);
console.log('PASS: shared quota, burst/day limits, UTC rollover, denied client RPC access, query validation, server-only key, sanitized suggestions and manual fallback.');
}finally{global.fetch=originalFetch;if(originalKey===undefined)delete process.env.LOCATIONIQ_API_KEY;else process.env.LOCATIONIQ_API_KEY=originalKey;await db.close();}})().catch(e=>{console.error(e);process.exitCode=1});
