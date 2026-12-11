const fs = require('node:fs');
const assert = require('node:assert/strict');
const { PGlite } = require('@electric-sql/pglite');
(async () => {
  const db = new PGlite();
  try {
    await db.exec(`create schema auth; create schema private;
      create function auth.role() returns text language sql as $$select current_setting('request.jwt.claim.role',true)$$;
      create table eloo_profiles(id uuid, role text); create table user_profiles(id uuid, role text);
      create table user_market_locations(user_id uuid,country_code text,country_name text,region text,city text,postal_code text,coarse_latitude numeric,coarse_longitude numeric,accuracy_meters int,verified_at timestamptz);
      create table service_inquiries(user_id uuid,admin_posted bool,anyjob_select bool,admin_posted_by uuid,country_code text,country text,city text,region text,postal_code text,coarse_location_label text,coarse_latitude numeric,coarse_longitude numeric,location_accuracy_meters int,location_verified_at timestamptz);
      insert into eloo_profiles values ('11111111-1111-4111-8111-111111111111','admin'),('22222222-2222-4222-8222-222222222222','client');`);
    await db.exec(fs.readFileSync('supabase/migrations/20261211090000_admin_select_job_location.sql','utf8'));
    await db.exec('create trigger market before insert on service_inquiries for each row execute function private.apply_inquiry_market_location()');
    const admin='11111111-1111-4111-8111-111111111111', buyer='22222222-2222-4222-8222-222222222222';
    const insert=(user=admin,by=admin,city='Cork',country='IE')=>`insert into service_inquiries(user_id,admin_posted,anyjob_select,admin_posted_by,city,country_code) values ('${user}',true,true,'${by}','${city}','${country}')`;
    await db.exec("set request.jwt.claim.role='authenticated'");
    await assert.rejects(db.exec(insert()),/Verified marketplace location/);
    await db.exec("set request.jwt.claim.role='service_role'");
    await assert.rejects(db.exec(insert(buyer,buyer)),/Admin authority/);
    await assert.rejects(db.exec(insert(admin,buyer)),/Admin authority/);
    await assert.rejects(db.exec(insert(admin,admin,'')),/job city/);
    await assert.rejects(db.exec(insert(admin,admin,'Paris','FR')),/job city/);
    await db.exec(insert());
    let row=(await db.query('select * from service_inquiries')).rows[0];
    assert.equal(row.city,'Cork'); assert.equal(row.country_code,'IE'); assert.equal(row.location_verified_at,null);
    await db.exec(`insert into user_market_locations(user_id,country_code,country_name,city) values ('${admin}','GB','United Kingdom','London'),('${buyer}','IE','Ireland','Dublin');`);
    await db.exec(insert());
    assert.deepEqual((await db.query('select city from service_inquiries')).rows.map(r=>r.city),['Cork','Cork']);
    await db.exec("set request.jwt.claim.role='authenticated'");
    await db.exec(insert(buyer,buyer));
    assert.equal((await db.query(`select city from service_inquiries where user_id='${buyer}'`)).rows[0].city,'Dublin');
    console.log('PASS: service-role plus admin authority required, missing/unsupported job location rejected, explicit job city preserved, no fabricated GPS, customer verified location unchanged.');
  } finally { await db.close(); }
})().catch(e=>{console.error(e);process.exitCode=1});
