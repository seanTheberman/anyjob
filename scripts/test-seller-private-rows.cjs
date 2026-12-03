const fs=require('node:fs');
const assert=require('node:assert/strict');
const {PGlite}=require('@electric-sql/pglite');
(async()=>{
  const db=new PGlite();
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role bypassrls;
      create schema auth;
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      grant usage on schema auth, public to anon, authenticated, service_role;
      create table public.sellers(id uuid primary key,email text,address text,status text,first_name text);
      alter table public.sellers enable row level security;
      grant select,update on public.sellers to anon,authenticated,service_role;
      create policy "Sellers can view their own data" on public.sellers for select using(auth.uid()=id);
      create policy "Sellers can update their own data" on public.sellers for update using(auth.uid()=id);
      create policy "Public can view approved sellers" on public.sellers for select using(status='approved');
      create policy "Legacy permissive listing" on public.sellers for select using(true);
      insert into public.sellers values
        ('11111111-1111-4111-8111-111111111111','private@example.invalid','Private test address','approved','QA'),
        ('22222222-2222-4222-8222-222222222222','other@example.invalid','Another private address','pending','Other');
      set role anon;
    `);
    assert.equal((await db.query('select email from public.sellers')).rows.length,2,'Reproduce legacy raw private-row exposure');
    await db.exec('reset role');
    const migration=fs.readFileSync('supabase/migrations/20261203210000_restrict_private_seller_rows.sql','utf8');
    await db.exec(migration);await db.exec(migration);
    await db.exec('set role anon');assert.equal((await db.query('select * from public.sellers')).rows.length,0);
    await db.exec("reset role;set role authenticated;set request.jwt.claim.sub='11111111-1111-4111-8111-111111111111'");
    assert.deepEqual((await db.query('select email from public.sellers')).rows,[{email:'private@example.invalid'}]);
    assert.equal((await db.query("update public.sellers set first_name='Updated' where id='11111111-1111-4111-8111-111111111111' returning id")).rows.length,1);
    assert.equal((await db.query("update public.sellers set first_name='Wrong' where id='22222222-2222-4222-8222-222222222222' returning id")).rows.length,0);
    await db.exec("reset role;set role authenticated;set request.jwt.claim.sub='33333333-3333-4333-8333-333333333333'");
    assert.equal((await db.query('select * from public.sellers')).rows.length,0);
    await db.exec('reset role;set role service_role');assert.equal((await db.query('select * from public.sellers')).rows.length,2);
    console.log('PASS: raw seller contact/address reads denied to anonymous and other users despite legacy permissive policy; owner read/update and service role marketplace/admin reads preserved; migration idempotent. Isolated PostgreSQL only.');
  }finally{await db.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
