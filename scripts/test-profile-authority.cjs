const fs = require('node:fs');
const assert = require('node:assert/strict');
const { PGlite } = require('@electric-sql/pglite');

(async () => {
  const db = new PGlite();
  const owner = '11111111-1111-4111-8111-111111111111';
  const second = '22222222-2222-4222-8222-222222222222';
  async function denied(sql) {
    await assert.rejects(db.exec(sql), (error) => error.code === '42501');
  }
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth;
      create table auth.users(id uuid primary key, email text, raw_user_meta_data jsonb default '{}');
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      grant usage on schema public,auth to anon,authenticated,service_role;
    `);
    await db.exec(fs.readFileSync('supabase/migrations/20260315_create_auth_tables.sql', 'utf8'));
    await db.exec(fs.readFileSync('supabase/migrations/20260316_create_eloo_profiles.sql', 'utf8'));
    await db.exec(`
      alter table public.buyers add column kyc_status text default 'not_started';
      alter table public.sellers add column country_code text default 'IE';
      alter table public.eloo_profiles add column country_code text default 'IE';
      alter table public.eloo_profiles add column country text default 'Ireland';
      alter table public.eloo_profiles add column region text;
      alter table public.eloo_profiles add column location_verified_at timestamptz;
      alter table public.eloo_profiles add column kyc_status text default 'not_started';
      grant select,insert,update on all tables in schema public to authenticated,service_role;
      insert into auth.users values ('${owner}','qa-one@example.invalid','{"role":"admin"}');
    `);
    assert.equal((await db.query(`select role from public.user_profiles where id='${owner}'`)).rows[0].role, 'admin');
    assert.equal((await db.query(`select role from public.eloo_profiles where id='${owner}'`)).rows[0].role, 'admin');
    // Reproduce owner privilege escalation only in this isolated database, then restore the fixture.
    await db.exec(`update public.user_profiles set role='buyer'; update public.eloo_profiles set role='client';
      set role authenticated; set request.jwt.claim.sub='${owner}';
      update public.eloo_profiles set role='admin' where id='${owner}'; reset role;`);
    assert.equal((await db.query(`select role from public.eloo_profiles where id='${owner}'`)).rows[0].role, 'admin');
    await db.exec(`update public.eloo_profiles set role='client';
      insert into public.buyers(id,email,first_name,last_name) values('${owner}','qa-one@example.invalid','QA','Buyer');
      insert into public.sellers(id,email,first_name,last_name,phone,address,city,postal_code,birth_date,service_category)
      values('${owner}','qa-one@example.invalid','QA','Provider','test','test','Dublin','D02','1990-01-01','cleaning');`);
    const migration = fs.readFileSync('supabase/migrations/20261203230000_protect_profile_authority.sql', 'utf8');
    await db.exec(migration); await db.exec(migration);
    await db.exec(`insert into auth.users values('${second}','qa-two@example.invalid','{"role":"admin"}');`);
    assert.equal((await db.query(`select role from public.user_profiles where id='${second}'`)).rows[0].role, 'buyer');
    assert.equal((await db.query(`select role from public.eloo_profiles where id='${second}'`)).rows[0].role, 'client');
    await db.exec(`set role authenticated; set request.jwt.claim.sub='${owner}';`);
    for (const [table, updates] of [
      ['user_profiles', ["role='admin'", "is_active=false"]],
      ['eloo_profiles', ["role='admin'", "is_verified=true", "kyc_status='approved'", "stripe_account_id='attacker-account'"]],
      ['sellers', ["status='approved'", "rating=5", "total_jobs=999", "background_check_status='approved'", "country_code='GB'", "email='fake@example.invalid'"]],
      ['buyers', ["kyc_status='approved'", "email_verified=true"]],
    ]) {
      for (const update of updates) await denied(`update public.${table} set ${update} where id='${owner}'`);
    }
    await db.exec(`update public.sellers set first_name='Updated',description='QA bio',hourly_rate=20 where id='${owner}';
      update public.buyers set phone='test updated',address='QA street' where id='${owner}';
      update public.eloo_profiles set first_name='Updated',bio='QA bio' where id='${owner}';
      update public.user_profiles set full_name='QA User' where id='${owner}';`);
    assert.equal((await db.query(`select first_name from public.sellers where id='${owner}'`)).rows[0].first_name, 'Updated');
    await db.exec(`update public.eloo_profiles set country_code='IN',country='India',region='Maharashtra',location_verified_at=now(),kyc_status='submitted' where id='${owner}'`);
    assert.deepEqual((await db.query(`select country_code,country,region,location_verified_at,kyc_status from public.eloo_profiles where id='${owner}'`)).rows[0],
      {country_code:'IE',country:'Ireland',region:null,location_verified_at:null,kyc_status:'submitted'});
    await db.exec(`reset role; delete from public.eloo_profiles where id='${second}';
      set role authenticated; set request.jwt.claim.sub='${second}';`);
    for (const columns of ["role,is_verified", "role,stripe_account_id"]) {
      const values = columns.includes('is_verified') ? "'client',true" : "'client','fake-account'";
      await denied(`insert into public.eloo_profiles(id,email,${columns}) values('${second}','qa-two@example.invalid',${values})`);
    }
    await denied(`insert into public.eloo_profiles(id,email,role) values('${second}','qa-two@example.invalid','admin')`);
    await db.exec(`insert into public.eloo_profiles(id,email,role) values('${second}','qa-two@example.invalid','client');
      reset role; set role service_role;
      update public.eloo_profiles set role='admin',is_verified=true where id='${owner}';
      update public.sellers set status='approved' where id='${owner}';`);
    assert.equal((await db.query(`select role from public.eloo_profiles where id='${owner}'`)).rows[0].role, 'admin');
    console.log('PASS: isolated reproduction of metadata/owner role escalation; repaired signup cannot grant admin, direct role/KYC/status/reputation/Stripe/location edits denied, safe profile edits and trusted admin writes retained; migration idempotent. No live privileges changed.');
  } finally { await db.close(); }
})().catch((error) => { console.error(error); process.exitCode = 1; });
