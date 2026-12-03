const { PGlite } = require('@electric-sql/pglite');
const fs = require('node:fs');
const assert = require('node:assert/strict');
(async () => {
  for (const migration of ['20260608_align_job_moderation_statuses.sql', '20261203190000_repair_inquiry_moderation_enum.sql']) {
    const db = new PGlite();
    try {
      await db.exec("create type inquiry_status as enum ('pending','submitted','cancelled'); create table service_inquiries(id int primary key,status inquiry_status,provider_decision_status text); create table business_work_posts(status text); insert into service_inquiries values(1,'pending','pending');");
      await assert.rejects(db.exec("update service_inquiries set status='rejected' where id=1"), error => error.code === '22P02');
      const sql = fs.readFileSync(`supabase/migrations/${migration}`, 'utf8');
      await db.exec(sql);
      await db.exec(sql);
      await db.exec("update service_inquiries set status='rejected', provider_decision_status='rejected' where id=1");
      assert.deepEqual((await db.query('select status,provider_decision_status from service_inquiries where id=1')).rows, [{status:'rejected',provider_decision_status:'rejected'}]);
      for (const status of ['approved','rejected','more_info_needed','pending_for_review']) {
        await db.query('update service_inquiries set status=$1 where id=1',[status]);
      }
    } finally { await db.close(); }
  }
  console.log('PASS: original missing-status failure reproduced; corrected historical migration and forward repair both valid/idempotent; moderation and private rejection statuses accepted. Isolated database only.');
})().catch(error => { console.error(error); process.exitCode = 1; });
