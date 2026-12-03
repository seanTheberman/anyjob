const fs = require('node:fs');
const assert = require('node:assert/strict');
const ts = require('typescript');
const {PGlite} = require('@electric-sql/pglite');
function loadTs(file, mocks={}) {
  const module = {exports:{}};
  const compiled = ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText;
  new Function('exports','require','module',compiled)(module.exports,name=>name in mocks ? mocks[name] : require(name),module);
  return module.exports;
}
const config = loadTs('src/lib/plans/provider-plan-config.ts');
const server = loadTs('src/lib/plans/provider-plan-server.ts',{'server-only':{},'@/lib/supabase/admin':{},'./provider-plan-config':config});
const rules = structuredClone(config.DEFAULT_PROVIDER_PLAN_RULES);
function mockDb({planId,count,failTable,expiresAt=null}={}) {
  return {from(table) {
    const result= table==='admin_settings' ? {data:{value:JSON.stringify(rules)}} : table==='business_plan_subscriptions' ? {data:planId?{plan_id:planId}:null} : {count};
    const builder={};
    for (const method of ['select','eq','in','maybeSingle']) builder[method]=()=>builder;
    builder.gte=(key,value)=>{assert.equal(key,'created_at');assert.ok(Date.parse(value)<Date.now());return builder;};
    builder.or=value=>{assert.match(value,/current_period_end\.gt\./);if(expiresAt && expiresAt<Date.now()) result.data=null;return builder;};
    builder.then=(resolve,reject)=>Promise.resolve(table===failTable?{error:{message:'database unavailable'}}:result).then(resolve,reject);
    return builder;
  }};
}
async function main(){
  for(const [args,allowed,limit] of [
    [{count:1},true,2],[{count:2},false,2],[{count:30,planId:'business-pro'},true,-1],
    [{count:15,planId:'business-growth'},false,15],[{count:2,planId:'business-pro',expiresAt:1},false,2],
    [{count:2,planId:'missing-plan'},false,2],
  ]){
    const result=await server.getBusinessPostEntitlement(mockDb(args),'test-owner');
    assert.equal(result.allowed,allowed);assert.equal(result.usage.limit,limit);
  }
  for(const table of ['admin_settings','business_plan_subscriptions','business_work_posts']) {
    await assert.rejects(server.getBusinessPostEntitlement(mockDb({count:0,failTable:table}),'test-owner'));
  }
  const owner='00000000-0000-4000-8000-000000000001';
  const db=new PGlite();
  try{
    await db.exec(`create table admin_settings(key text primary key,value text);create table business_plan_subscriptions(user_id uuid primary key,plan_id text,status text,current_period_end timestamptz);create table business_work_posts(id uuid primary key default gen_random_uuid(),owner_user_id uuid,created_at timestamptz default now(),status text default 'submitted');`);
    await db.query('insert into admin_settings values ($1,$2)',['pricing_provider_plan_rules',JSON.stringify(rules)]);
    await db.exec(fs.readFileSync('supabase/migrations/20261203180000_enforce_business_post_allowance.sql','utf8'));
    const post=()=>db.query('insert into business_work_posts(owner_user_id) values ($1) returning id',[owner]);
    const first=await post(); await post();
    await assert.rejects(post(),e=>e.message==='BUSINESS_POST_LIMIT_REACHED');
    await db.query("update business_work_posts set status='cancelled',created_at=now()-interval '90 days' where id=$1",[first.rows[0].id]);
    await assert.rejects(post(),e=>e.message==='BUSINESS_POST_LIMIT_REACHED');
    await db.query('insert into business_plan_subscriptions values ($1,$2,$3,null)',[owner,'business-pro','active']);
    await post();await post();
    await db.query("update business_plan_subscriptions set current_period_end=now()-interval '1 day'");
    await assert.rejects(post(),e=>e.message==='BUSINESS_POST_LIMIT_REACHED');
    await db.query("update business_plan_subscriptions set current_period_end=null,status='cancelled'");
    await assert.rejects(post(),e=>e.message==='BUSINESS_POST_LIMIT_REACHED');
    rules.businessPlans[0].jobPostLimit=5;
    await db.query('update admin_settings set value=$1',[JSON.stringify(rules)]);
    await post();await assert.rejects(post(),e=>e.message==='BUSINESS_POST_LIMIT_REACHED');
    rules.businessPlans[0].jobPostLimit=0;
    await db.query('update admin_settings set value=$1',[JSON.stringify(rules)]);
    await assert.rejects(db.query('insert into business_work_posts(owner_user_id,created_at) values ($1,$2)',['00000000-0000-4000-8000-000000000002','2020-01-01']),e=>e.message==='BUSINESS_POST_LIMIT_REACHED');
    console.log('PASS: business quota read and SQL enforcement, free/paid/expired/cancelled/unlimited, admin edits, fail-closed reads, cancellation/backdate bypass');
  }finally{await db.close();}
}
main().catch(error=>{console.error(error.message);process.exitCode=1;});
