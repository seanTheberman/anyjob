const fs=require('node:fs'),assert=require('node:assert/strict'),ts=require('typescript');
const {PGlite}=require('@electric-sql/pglite');
function load(file,mocks){const m={exports:{}};new Function('exports','require','module',ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText)(m.exports,n=>n in mocks?mocks[n]:require(n),m);return m.exports;}
(async()=>{
 const db=new PGlite();
 try {
  await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;
   create table payment_transactions(id uuid primary key default gen_random_uuid(),kind text,source_id text,user_id uuid,counterparty_user_id uuid,status text,metadata jsonb);
  `);
  const sql=fs.readFileSync('supabase/migrations/20261203233000_payment_notification_outbox.sql','utf8');await db.exec(sql);await db.exec(sql);
  await db.exec('grant usage on schema public to authenticated,service_role;grant all on payment_transactions to service_role;set role authenticated');
  await assert.rejects(()=>db.query('select * from claim_payment_notification_events()'),e=>e.code==='42501');
  await assert.rejects(()=>db.query('select * from payment_notification_events'),e=>e.code==='42501');
  await db.exec('reset role;set role service_role');
  const insert=async(kind,metadata)=>db.query("insert into payment_transactions(kind,source_id,status,metadata) values($1,'source','paid',$2) returning id",[kind,metadata]);
  await insert('booking_token',{booking_fulfilled:false,reconciliation_required:true});
  await insert('other',{booking_fulfilled:true});
  assert.equal((await db.query('select count(*)::int n from payment_notification_events')).rows[0].n,0);
  await db.exec('begin');await insert('booking_token',{booking_fulfilled:true,inquiry_id:'qa'});await db.exec('rollback');
  assert.equal((await db.query('select count(*)::int n from payment_notification_events')).rows[0].n,0);
  const receipt=(await insert('booking_token',{booking_fulfilled:true,inquiry_id:'qa'})).rows[0].id;
  const claim=(await db.query('select * from claim_payment_notification_events($1,1)',[receipt])).rows[0];assert.equal(claim.payload.action,'job_payment_accepted');assert.equal(claim.attempts,1);
  assert.equal((await db.query('select * from claim_payment_notification_events()')).rows.length,0,'Active lease cannot be claimed twice');
  await db.query("update payment_notification_events set available_at=now()-interval '1 second'");
  const recovered=(await db.query('select * from claim_payment_notification_events()')).rows[0];assert.notEqual(recovered.lease_token,claim.lease_token);assert.equal(recovered.attempts,2);
  assert.equal((await db.query("update payment_notification_events set status='delivered' where id=$1 and lease_token=$2 returning id",[claim.id,claim.lease_token])).rows.length,0,'Stale worker cannot acknowledge a new lease');
  await db.query("update payment_notification_events set status='delivered' where id=$1 and lease_token=$2",[recovered.id,recovered.lease_token]);
  assert.equal((await db.query('select * from claim_payment_notification_events()')).rows.length,0);
  await insert('shift_escrow',{shift_fulfilled:true,shift_application_id:'app',post_id:'post'});
  assert.equal((await db.query('select * from claim_payment_notification_events()')).rows[0].payload.action,'shift_payment_received');
 } finally {await db.close();}
 for(const mode of ['success','transport','body','throw','save']){
  const writes=[],filters=[];let callback;
  const api={rpc:async()=>({data:[{id:'event',lease_token:'lease',attempts:2,payload:{action:'qa'}}]}),from:()=>{const q={update:row=>{writes.push(row);return q;},eq:(...args)=>{filters.push(args);return q;},then:resolve=>resolve({error:mode==='save'?{}:null})};return q;}};
  const helper=load('src/lib/payments/notification-outbox.ts',{'server-only':{},'next/server':{after:fn=>callback=fn},'@/lib/supabase/admin':{createAdminSupabaseClient:()=>api},'@/lib/notifications/email-functions':{notifyJobEvent:async()=>{if(mode==='throw')throw Error('QA');return{ok:mode!=='transport',body:mode==='body'?{error:'failed'}:{}};}}});
  if(mode==='save')await assert.rejects(()=>helper.dispatchPaymentNotifications());
  else {const result=await helper.dispatchPaymentNotifications();assert.equal(result.pending,mode==='success'?0:1);assert.equal(writes[0].status,mode==='success'?'delivered':'pending');assert.ok(filters.some(([key,value])=>key==='lease_token'&&value==='lease'));}
  helper.schedulePaymentNotifications('receipt');assert.equal(typeof callback,'function');
 }
 console.log('PASS: transactional payment event creation/rollback, service-role access, lease exclusion/recovery/stale-worker guard, delivered exclusion, dispatch errors/backoff and deferred wakeup.');
})().catch(e=>{console.error(e);process.exitCode=1;});
