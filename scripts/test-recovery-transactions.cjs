// In-memory PostgreSQL fixtures only. No environment, transport or external databases.
const {PGlite}=require('@electric-sql/pglite');
const fs=require('node:fs'), assert=require('node:assert/strict');
const id=n=>'11111111-1111-4111-8111-'+String(n).padStart(12,'0');
const admin=id(1), provider=id(2), buyer=id(3), other=id(4);
(async()=>{
 const db=new PGlite();
 const exec=s=>db.exec(s), query=(s,p=[])=>db.query(s,p);
 async function first(s,p){return Object.values((await query(s,p)).rows[0])[0]}
 const apply=name=>exec(fs.readFileSync('supabase/migrations/'+name+'.sql','utf8'));
 try{
 await exec(`
   create role authenticated; create role anon; create role service_role bypassrls;
   create table payment_transactions(id uuid primary key default gen_random_uuid(),kind text,source_id text,user_id uuid,
     counterparty_user_id uuid,status text,metadata jsonb,amount numeric,refunded_amount numeric,stripe_checkout_session_id text unique);
   create table eloo_notifications(id uuid primary key);
   create table user_market_locations(user_id uuid primary key,country_code text not null,country_name text not null,region text,
     city text,postal_code text,coarse_latitude numeric,coarse_longitude numeric,accuracy_meters int,ip_country_code text,
     gps_country_code text,verification_source text not null,verified_at timestamptz,updated_at timestamptz);
   create table business_profiles(owner_user_id uuid primary key);
   create table email_outbox(status text, attempts int, created_at timestamptz default now(), updated_at timestamptz default now(), send_after timestamptz default now());
   create table sellers(id uuid primary key,status text,approved_at timestamptz,rejection_reason text,insurance_status text,
     background_check_status text,email_verified bool,phone_verified bool,updated_at timestamptz,selfie_video_url text,insurance_document_url text);
   create table eloo_profiles(id uuid primary key,role text,kyc_status text,is_verified bool,updated_at timestamptz);
   create table user_profiles(id uuid primary key,role text,is_active bool,updated_at timestamptz);
   create table admin_user_flags(user_id uuid primary key,status text,risk_override text,note text,updated_by uuid,updated_at timestamptz);
   create table user_images(id uuid primary key default gen_random_uuid(),user_id uuid,title text,description text,image_type text);
   create table buyers(id uuid primary key);
   create table shift_worker_profiles(user_id uuid primary key,provider_profile_id uuid,work_mode text check(work_mode='shift'));
   create table user_notification_preferences(user_id uuid primary key,marketing_emails bool,marketing_consent_at timestamptz);
   create table service_inquiries(id uuid primary key default gen_random_uuid(), user_id uuid,request_visibility text,target_provider_id uuid,status text);
   create table eloo_conversations(id uuid default gen_random_uuid(),client_id uuid,provider_id uuid,inquiry_id uuid,bid_id uuid,is_active bool,last_message_at timestamptz);
   create table eloo_messages(conversation_id uuid,sender_id uuid,content text,attachments text[]);
   insert into eloo_profiles(id,role) values('${admin}','admin'),('${provider}','client'),('${buyer}','client');
   insert into user_profiles select id,role,true,now() from eloo_profiles;
   ${['sellers','buyers','eloo_profiles','business_profiles'].map(t=>'alter table '+t+
     ' add column country text,add column country_code text,add column region text,add column city text,add column postal_code text,add column location_verified_at timestamptz;').join('\n')}
   alter table shift_worker_profiles add column country_code text;
   grant all on all tables in schema public to service_role;
 `);
 await apply('20261203233000_payment_notification_outbox');
 await apply('20261209090000_sitewide_notification_dispatch');
 for(const name of ['20261230100000_atomic_request_submission','20261230101000_atomic_provider_review',
   '20261230102000_notification_and_payment_recovery','20261230103000_registration_completion'])await apply(name);
 await exec('set role authenticated');
 for(const fn of ['market_recovery_ready()','queue_due_payment_notifications(null)','payment_review_summary()',
    'apply_provider_review(null,null,null,null)','complete_market_registration(null,null,null,null,null)',
    'submit_market_request(null,null,null,null,null,null)','outbox_review_summary()'])
     await assert.rejects(query('select * from '+fn),e=>e.code==='42501');
 await exec('reset role;set role service_role');
 assert.equal(await first('select market_recovery_ready()'),false);
 await exec(`reset role;
   create schema auth;
   create table auth.users(id uuid primary key, email text,email_confirmed_at timestamptz,deleted_at timestamptz);
   create table bids(id uuid primary key);
   create table admin_select_quote_acceptances(id uuid primary key);`);
 await apply('20261222180000_ireland_booking_fees');
 await exec('set role service_role');
 assert.equal(await first('select market_recovery_ready()'),true);
 const register=(uid,mode,source='gps')=>first('select complete_market_registration($1,$2,$3,$4,false)',[
    {user_id:uid,country_code:'IE',country_name:'Ireland',verification_source:source},
    mode?{id:uid,country_code:'IE',status:'pending',selfie_video_url:'fixture',insurance_document_url:'fixture'}:{id:uid,country_code:'IE'},
    mode?{id:uid,role:'provider',is_verified:false,kyc_status:'submitted'}:null,
    mode?{user_id:uid,provider_profile_id:uid,work_mode:mode}:null]);
 await assert.rejects(register(provider,'invalid'));
 await assert.rejects(register(provider,'shift',null),e=>e.code==='23502');
 assert.equal(await first('select count(*)::int from shift_worker_profiles'),0);
 assert.equal(await first('select count(*)::int from user_market_locations'),0);
 assert.equal(await first('select count(*)::int from sellers'),0);
 assert.equal(await first('select role from eloo_profiles where id=$1',[provider]),'client');
 assert.equal(await register(provider,'shift'),true);
 assert.equal(await register(buyer,null),true);
 assert.equal(await first('select country_code from user_market_locations where user_id=$1',[buyer]),'IE');
 await assert.rejects(register(buyer,null),e=>e.code==='23505');
 await assert.rejects(register(admin,'shift'),/ACCOUNT_UNAVAILABLE/);
 const decide=(actor,ids,action)=>first('select apply_provider_review($1,$2,$3,$4)',[actor,ids,action,'fixture']);
 await assert.rejects(decide(buyer,[provider],'approve'),/ADMIN_REQUIRED/);
 await assert.rejects(decide(admin,[provider],'approve'),/EVIDENCE_CHANGED/);
 await exec(`insert into user_images(user_id,title,image_type) values('${provider}','ID front','id_document'),('${provider}','ID back','id_document')`);
 await assert.rejects(decide(admin,[provider,other],'approve'));
 assert.equal(await first('select status from sellers'),'pending');
 assert.equal(await first('select count(*)::int from notification_dispatch_events'),0);
 assert.equal((await decide(admin,[provider],'approve')).length,1);
 assert.equal((await decide(admin,[provider],'approve')).length,0,'unchanged review must not notify twice');
 assert.equal(await first('select is_verified from eloo_profiles where id=$1',[provider]),true);
 await decide(admin,[provider],'reject');
 assert.equal(await first('select status from sellers'),'rejected');
 await decide(admin,[provider],'suspend');
 assert.equal(await first('select is_active from user_profiles where id=$1',[provider]),false);
 assert.equal(await first('select status from admin_user_flags'),'blocked');
 await exec("delete from user_images where title='ID back'");
 const [docs]=await decide(admin,[provider],'request_docs');
 assert.deepEqual(await first("select payload->'missingKyc' from notification_dispatch_events where id=$1",[docs]),['front and back ID documents']);
 assert.equal(await first('select kyc_status from eloo_profiles where id=$1',[provider]),'submitted');
 const submit=()=>first('select submit_market_request($1,$2,$3,false,$4,null)',[
   {user_id:buyer,request_visibility:'private',target_provider_id:provider,status:'pending'},'private-fixture','hash','fake private request']);
 const original=await submit(),repeat=await submit();
 assert.equal(repeat.inquiry.id,original.inquiry.id);
 for(const t of ['service_inquiries','eloo_conversations','eloo_messages'])assert.equal(await first('select count(*)::int from '+t),1);
 await exec(`insert into payment_transactions(kind,status,metadata,amount,stripe_checkout_session_id)
 values('booking_token','paid','{"booking_fulfilled":true}',1,'demo'),
 ('booking_token','paid','{"reconciliation_required":true}',1,'review');
 insert into paid_webhook_failures(session_id,event_id) values('missing','fake'),('demo','existing');`);
 const summary=()=>first('select payment_review_summary()');
 assert.deepEqual(await summary(),{pending:1,review:1,unmatched:1,unaccepted:0,dead:0});
 await exec("begin");await query("select * from queue_due_payment_notifications()");await exec("rollback");
 assert.equal((await summary()).pending,1);
 const work=await first("select * from queue_due_payment_notifications()");
 assert.equal((await query('select * from queue_due_payment_notifications()')).rows.length,0);
 assert.equal((await query('select * from claim_payment_notification_events()')).rows.length,0);
 assert.equal((await summary()).unaccepted,1);
 const claim=()=>query('select lease_token from claim_notification_dispatch($1,1)',[work]);
 const finish=(lease,error)=>first("select finish_notification_dispatch($1,$2,$3)",[work,lease,error]);
 const due=()=>query("update notification_dispatch_events set available_at=now() where id=$1",[work]);
 const lease=(await claim()).rows[0].lease_token;
 assert.equal((await claim()).rows.length,0);
 await due(); // claim timed out before acknowledgement
 const recovered=(await claim()).rows[0].lease_token;
 assert.notEqual(recovered,lease);
 assert.equal(await finish(lease,null),false);
 assert.equal(await finish(recovered,'simulated outage'),true);
 assert.equal((await claim()).rows.length,0,'backoff active');
 for(let n=3;n<=12;n++){
    await due();
    assert.equal(await finish((await claim()).rows[0].lease_token,'simulated outage'),true);
 }
 await due();
 assert.equal((await claim()).rows.length,0,'dead letters require operator review');
 assert.equal((await summary()).dead,1);
 await query("update notification_dispatch_events set status='pending', attempts=0 where id=$1 and status='dead_letter'",[work]);
 assert.equal(await finish((await claim()).rows[0].lease_token,null),true);
 assert.equal((await summary()).dead,0);
 assert.equal((await summary()).unaccepted,0);
 await exec(`insert into payment_transactions(kind,status,metadata,stripe_checkout_session_id) values('other','paid','{}','missing');
 insert into email_outbox(status,attempts,send_after) values('failed',5,now()),('pending',0,now()),('failed',2,'infinity');`);
 assert.equal((await summary()).unmatched,0);
 assert.deepEqual(await first('select outbox_review_summary()'),{due:1,sending:0,exhausted:1,uncertain:1,push:{accepted:0,rejected:0}});
 console.log('PASS atomic private requests, role gates, signup rollback/retry, KYC decisions, handoff and reconciliation');
 }finally{await db.close()}
})().catch(e=>{console.error(e.message,e.where||'');process.exitCode=1});
