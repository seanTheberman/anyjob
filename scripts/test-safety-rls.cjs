// Isolated PostgreSQL harness; does not connect to Supabase or send notifications.
// npm install --prefix tmp/qa-postgres --no-save --package-lock=false @electric-sql/pglite
const { PGlite } = require('@electric-sql/pglite');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const a = '00000000-0000-4000-8000-000000000001';
const b = '00000000-0000-4000-8000-000000000002';
const outsider = '00000000-0000-4000-8000-000000000003';
const conversation = '00000000-0000-4000-8000-000000000010';
const ticket = '00000000-0000-4000-8000-000000000020';

async function main() {
  const db = new PGlite();
  try {
    await db.exec(`
      create role authenticated;
      create schema auth;
      create function auth.uid() returns uuid language sql stable as
        $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
      grant usage on schema public, auth to authenticated;
      create table user_blocks (blocker_id uuid, blocked_user_id uuid);
      alter table user_blocks enable row level security;
      create policy own_blocks on user_blocks for all to authenticated
        using (blocker_id = auth.uid()) with check (blocker_id = auth.uid());
      create table eloo_conversations (id uuid primary key, client_id uuid, provider_id uuid);
      create table eloo_messages (id uuid default gen_random_uuid(), conversation_id uuid references eloo_conversations, sender_id uuid, content text);
      create policy participants on eloo_conversations for all to authenticated
        using (auth.uid() in (client_id, provider_id)) with check (auth.uid() in (client_id, provider_id));
      create policy participants on eloo_messages for all to authenticated
        using (exists(select 1 from eloo_conversations c where c.id = conversation_id and auth.uid() in(c.client_id,c.provider_id)))
        with check (sender_id = auth.uid() and exists(select 1 from eloo_conversations c where c.id = conversation_id and auth.uid() in(c.client_id,c.provider_id)));
      create table support_tickets(id uuid primary key, user_id uuid);
      create table support_ticket_messages(id uuid default gen_random_uuid(), ticket_id uuid, internal_note boolean, body text);
      alter table support_tickets enable row level security;
      alter table support_ticket_messages enable row level security;
      create policy own_tickets on support_tickets for select to authenticated using (user_id = auth.uid());
      grant select, insert, update, delete on all tables in schema public to authenticated;
      insert into eloo_conversations values ('${conversation}','${a}','${b}');
      insert into eloo_messages(conversation_id,sender_id,content) values ('${conversation}','${a}','Public conversation');
      insert into support_tickets values ('${ticket}','${a}');
      insert into support_ticket_messages(ticket_id,internal_note,body) values
        ('${ticket}',false,'Public reply'),('${ticket}',true,'Private note');
    `);
    for (const migration of ['20261203160000_protect_internal_support_notes.sql', '20261203170000_enforce_chat_blocks_in_database.sql']) {
      await db.exec(fs.readFileSync(`supabase/migrations/${migration}`, 'utf8'));
    }
    const asUser = async user => {
      await db.exec('reset role');
      await db.query("select set_config('request.jwt.claim.sub', $1, false)", [user]);
      await db.exec('set role authenticated');
    };
    const messages = async () => (await db.query('select * from eloo_messages')).rows;
    for (const user of [a, b]) {
      await asUser(user);
      assert.equal((await messages()).length, 1, 'Participants retain reads before blocking');
    }
    await asUser(a);
    assert.deepEqual((await db.query('select body from support_ticket_messages')).rows, [{body:'Public reply'}]);
    await db.query('insert into user_blocks values ($1,$2)', [a,b]);
    for (const user of [a,b,outsider]) {
      await asUser(user);
      assert.equal((await messages()).length, 0, 'Blocked/outsider message reads denied');
      assert.equal((await db.query('select * from eloo_conversations')).rows.length, 0);
      await assert.rejects(db.query('insert into eloo_messages(conversation_id,sender_id,content) values ($1,$2,$3)', [conversation,user,'Must be denied']), e => e.code === '42501');
      assert.equal((await db.query("update eloo_messages set content='Must not change' returning id")).rows.length, 0);
      assert.equal((await db.query('delete from eloo_messages returning id')).rows.length, 0);
    }
    await asUser(b);
    assert.equal((await db.query('select * from support_ticket_messages')).rows.length, 0, 'Other user cannot read support');
    await asUser(a);
    await db.query('delete from user_blocks where blocker_id=$1 and blocked_user_id=$2', [a,b]);
    await asUser(b);
    await db.query('insert into eloo_messages(conversation_id,sender_id,content) values ($1,$2,$3)', [conversation,b,'After unblock']);
    assert.equal((await messages()).length, 2, 'Unblock restores reads and sends');
    // Reverse direction must not depend on visibility of the other user block row.
    await db.query('insert into user_blocks values ($1,$2)', [b,a]);
    await asUser(a);
    assert.equal((await messages()).length, 0, 'Reverse block hides messages');
    await assert.rejects(db.query('insert into eloo_messages(conversation_id,sender_id,content) values ($1,$2,$3)', [conversation,a,'Reverse must deny']), e => e.code === '42501');
    await db.exec('reset role');
    assert.equal((await db.query('select * from support_ticket_messages')).rows.length, 2, 'Administrator retains internal notes');
    console.log('PASS: isolated PostgreSQL RLS, both block directions, outsider denial, inserts/updates/deletes, unblock, public support and admin notes');
  } finally {
    await db.close();
  }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
