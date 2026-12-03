const fs=require('node:fs'),assert=require('node:assert/strict');
const {PGlite}=require('@electric-sql/pglite');
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
(async()=>{
  const db=new PGlite();
  try{
    await db.exec(`
      create role anon;create role authenticated;create role service_role bypassrls;
      create schema auth;
      create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
      create table service_inquiries(id uuid primary key,user_id uuid,status text not null,request_visibility text,provider_decision_status text,target_provider_id uuid,matched_provider_ids uuid[],country_code text,admin_posted boolean default false,anyjob_select boolean default false,select_quote_payment_status text default 'unpaid',job_description text,updated_at timestamptz);
      create table bids(id uuid primary key,inquiry_id uuid,provider_id uuid,amount numeric,status text not null,accepted_at timestamptz,rejected_at timestamptz,updated_at timestamptz,visit_verification_code text,visit_verification_code_created_at timestamptz,message text,estimated_duration_hours numeric,available_date date);
      grant usage on schema public,auth to authenticated,anon,service_role;grant all on all tables in schema public to authenticated,anon,service_role;
      alter table bids enable row level security;alter table service_inquiries enable row level security;
      create policy read_inquiry on service_inquiries for select using(true);
      create policy insert_inquiry on service_inquiries for insert with check(true);
      create policy update_inquiry on service_inquiries for update using(user_id=auth.uid());
      create policy read_bid on bids for select using(provider_id=auth.uid() or inquiry_id in(select id from service_inquiries where user_id=auth.uid()));
      create policy insert_bid on bids for insert with check(provider_id=auth.uid());
      create policy update_bid on bids for update using(provider_id=auth.uid() or inquiry_id in(select id from service_inquiries where user_id=auth.uid()));
      insert into service_inquiries(id,user_id,status,request_visibility,provider_decision_status) values('${id(10)}','${id(1)}','approved','public','not_required');
      insert into bids(id,inquiry_id,provider_id,amount,status) values('${id(11)}','${id(10)}','${id(2)}',150,'pending');
      set role authenticated;set request.jwt.claim.sub='${id(2)}';update bids set status='accepted' where id='${id(11)}';
    `);
    assert.equal((await db.query('select status from bids')).rows[0].status,'accepted','Reproduce old owner RLS payment bypass');
    await db.exec("reset role;update bids set status='pending'");
    const migration=fs.readFileSync('supabase/migrations/20261203232000_protect_booking_authority.sql','utf8');await db.exec(migration);await db.exec(migration);
    const denied=async sql=>assert.rejects(()=>db.exec(sql),e=>e.code==='42501');
    await db.exec(`set role authenticated;set request.jwt.claim.sub='${id(2)}'`);
    for(const field of ["status='accepted'","accepted_at=now()","visit_verification_code='1111'",`provider_id='${id(3)}'`,`inquiry_id='${id(99)}'`])await denied(`update bids set ${field} where id='${id(11)}'`);
    await denied(`insert into bids(id,inquiry_id,provider_id,amount,status) values('${id(90)}','${id(10)}','${id(2)}',100,'accepted')`);
    await db.exec(`update bids set amount=175,message='Updated pending quote' where id='${id(11)}'`);
    await assert.rejects(()=>db.exec(`update bids set amount='NaN' where id='${id(11)}'`),e=>e.code==='22023');
    await db.exec(`set request.jwt.claim.sub='${id(1)}'`);
    await denied(`update bids set status='accepted' where id='${id(11)}'`);
    await denied(`update bids set amount=1 where id='${id(11)}'`);
    for(const field of ["status='completed'","status='bid_accepted'","provider_decision_status='accepted'","admin_posted=true","select_quote_payment_status='paid'","country_code='GB'",`matched_provider_ids=array['${id(2)}'::uuid]`])await denied(`update service_inquiries set ${field} where id='${id(10)}'`);
    await denied(`insert into service_inquiries(id,user_id,status) values('${id(92)}','${id(1)}','approved')`);
    await denied(`insert into service_inquiries(id,user_id,status) values('${id(92)}','${id(2)}','pending')`);
    await db.exec(`insert into service_inquiries(id,user_id,status) values('${id(92)}','${id(1)}','pending');update service_inquiries set job_description='Changed description' where id='${id(92)}';update bids set status='rejected',rejected_at=now() where id='${id(11)}'`);
    await db.exec(`set request.jwt.claim.sub='${id(2)}'`);await denied(`update bids set status='pending' where id='${id(11)}'`);
    await db.exec(`insert into bids(id,inquiry_id,provider_id,amount,status) values('${id(12)}','${id(10)}','${id(2)}',100,'pending');update bids set status='withdrawn' where id='${id(12)}';reset role;set role service_role;update bids set status='accepted',accepted_at=now(),visit_verification_code='1234' where id='${id(11)}';update service_inquiries set status='bid_accepted' where id='${id(10)}'`);
    assert.equal((await db.query('select status from bids where id=$1',[id(11)])).rows[0].status,'accepted');
    console.log('PASS: reproduced owner-RLS fake acceptance, then denied paid/ownership/OTP/moderation mutations and fabricated inserts; pending provider edits/withdrawal, buyer rejection/draft insert, trusted server fulfillment preserved. Isolated PostgreSQL.');
  }finally{await db.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
