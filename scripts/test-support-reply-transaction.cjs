const { PGlite } = require('@electric-sql/pglite');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const user = randomUUID(), outsider = randomUUID(), ticket = randomUUID();
(async () => {
  const db = new PGlite();
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth; create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      insert into auth.users values('${user}'),('${outsider}');`);
    for (const file of ['20260711_create_support_ticket_priority_system.sql','20261203160000_protect_internal_support_notes.sql','20261203200000_atomic_support_requester_reply.sql']) {
      await db.exec(fs.readFileSync(`supabase/migrations/${file}`, 'utf8'));
    }
    await db.exec(`grant usage on schema public to anon,authenticated,service_role;
      grant select,insert,update on all tables in schema public to service_role;
      insert into support_tickets(id,user_id,requester_email,title,description,status,resolved_at,last_admin_response_at)
      values('${ticket}','${user}','qa@example.invalid','QA','Only a local test','closed',now(),'2026-01-01');`);
    for (const role of ['anon','authenticated']) {
      await db.exec(`set role ${role}`);
      await assert.rejects(db.query('select reply_to_support_ticket($1,$2,$3,$4)',[ticket,user,'No direct access',randomUUID()]), error => error.code === '42501');
      await db.exec('reset role');
    }
    const call = async (actor,body,id=randomUUID()) => (await db.query('select reply_to_support_ticket($1,$2,$3,$4) as result',[ticket,actor,body,id])).rows[0].result;
    for (const status of ['open','in_progress','waiting_user','resolved','closed']) {
      await db.query('update support_tickets set status=$1,resolved_at=now() where id=$2',[status,ticket]);
      await db.exec('set role service_role');
      const id = randomUUID();
      const result = await call(user,'QA reply '+status,id);
      const expected = ['closed','resolved','waiting_user'].includes(status) ? 'open' : status;
      assert.equal(result.status,expected); assert.equal(result.previousStatus,status); assert.equal(result.inserted,true);
      const repeat = await call(user,'QA reply '+status,id);
      assert.equal(repeat.inserted,false); assert.equal(repeat.reply.id,id);
      await assert.rejects(call(user,'Changed body',id), error => error.code === '23505');
      const row = (await db.query('select * from support_tickets where id=$1',[ticket])).rows[0];
      assert.equal(row.status,expected); assert.equal(row.resolved_at,null);
      assert.equal(new Date(row.last_admin_response_at).toISOString(),'2026-01-01T00:00:00.000Z');
      await db.exec('reset role');
    }
    await db.exec('set role service_role');
    await assert.rejects(call(outsider,'Not my ticket'), error => error.code === 'P0002');
    await assert.rejects(call(user,'  '), error => error.code === '22023');
    await db.exec('reset role');
    assert.equal((await db.query('select count(*)::int as count from support_ticket_messages')).rows[0].count,5);
    await db.exec(`create function reject_ticket_update() returns trigger language plpgsql as $$ begin raise exception 'simulated write failure'; end; $$;
      create trigger fail_update before update on support_tickets for each row execute function reject_ticket_update();
      set role service_role;`);
    await assert.rejects(call(user,'Must roll back'));
    assert.equal((await db.query('select count(*)::int as count from support_ticket_messages')).rows[0].count,5,'Message insert rolls back when ticket update fails');
    console.log('PASS: support reply atomicity, ownership, service-role-only execution, closed/resolved/waiting reopen, admin SLA preservation, duplicate retries and rollback. Isolated PostgreSQL.');
  } finally { await db.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
