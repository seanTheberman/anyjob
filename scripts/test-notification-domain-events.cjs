const fs=require('node:fs'),assert=require('node:assert/strict'),{PGlite}=require('@electric-sql/pglite');
const rules=JSON.parse(fs.readFileSync('src/lib/notifications/domain-events.json','utf8'));
const user='11111111-1111-4111-8111-111111111111',other='22222222-2222-4222-8222-222222222222',admin='33333333-3333-4333-8333-333333333333';
const quote=x=>'"'+x.replaceAll('"','""')+'"';const qualified=t=>t.split('.').map(quote).join('.');
(async()=>{const db=new PGlite();try{
 await db.exec(`create role anon; create role authenticated; create role service_role bypassrls; create schema auth;
 create table auth.users(id uuid primary key,email text,last_sign_in_at jsonb,email_confirmed_at jsonb);
 create table eloo_profiles(id uuid primary key,email text,role text,first_name jsonb,last_name jsonb,phone jsonb,avatar_url jsonb,bio jsonb);
 create table eloo_notifications(id uuid primary key default gen_random_uuid(),user_id uuid,title text,message text,type text,action_url text,data jsonb default '{}');
 insert into auth.users(id,email) values('${user}','user@example.invalid'),('${other}','other@example.invalid'),('${admin}','admin@example.invalid');
 insert into eloo_profiles(id,email,role) values('${user}','user@example.invalid','client'),('${admin}','admin@example.invalid','admin');`);
 const tables=new Map();for(const r of rules){const columns=tables.get(r.table)||new Set(['id']);for(const x of [...r.fields,...r.recipients.filter(x=>x!=='@admins'),...Object.keys(r.where||{}),...Object.keys(r.excludeWhere||{})])columns.add(x);tables.set(r.table,columns);}
 for(const [table,fields]of tables){if(['auth.users','eloo_profiles'].includes(table))continue;await db.exec(`create table ${qualified(table)} (${[...fields].map(x=>quote(x)+(x==='id'?' uuid default gen_random_uuid()':['user_id','provider_id','client_id','seller_id','owner_user_id','blocker_id','assigned_admin_id'].includes(x)?' uuid':' jsonb')).join(',')})`);}
 await db.exec(fs.readFileSync('supabase/migrations/20261209090000_sitewide_notification_dispatch.sql','utf8'));
 const migration=fs.readFileSync('supabase/migrations/20261209091000_sitewide_domain_notifications.sql','utf8');
 await db.exec('begin;alter table buyers drop column first_name');
 await assert.rejects(()=>db.exec(migration),e=>/missing column/.test(e.message),'Schema drift must block installation');
 await db.exec('rollback');
 await db.exec(migration);
 await db.exec('update notification_capture_settings set enabled=true');
 const rows=()=>db.query('select payload from notification_dispatch_events');
 const write=async(table,row,update=false)=>{
 const keys=Object.keys(row);if(update)await db.query(`update ${qualified(table)} t set ${keys.filter(k=>k!=='id').map(k=>`${quote(k)}=r.${quote(k)}`).join(',')} from jsonb_populate_record(null::${qualified(table)},$1::jsonb) r where t.id=r.id`,[row]);
 else await db.query(`insert into ${qualified(table)} (${keys.map(quote).join(',')}) select ${keys.map(quote).join(',')} from jsonb_populate_record(null::${qualified(table)},$1::jsonb)`,[row]);
 };
 let verified=0;
 for(const rule of rules){for(const op of rule.operations){await db.exec('begin');try{
  const target=rule.table;const id=target==='auth.users'||target==='eloo_profiles'?user:'44444444-4444-4444-8444-444444444444';
  const base={id};for(const field of rule.fields)base[field]=field==='assigned_admin_id'?other:'old';
  for(const [i,field]of rule.recipients.filter(x=>x!=='@admins').entries())base[field]=i?other:user;
  base.id=id;if(rule.recipients.includes('id'))base.id=user;
  if(target==='auth.users')base.email='user@example.invalid';
  if(target==='eloo_profiles')base.role='client';
  const updated={...base,...rule.where};if(rule.fields.length)updated[rule.fields[0]]=rule.fields[0]==='assigned_admin_id'?admin:'new';Object.assign(updated,rule.where);
  if(rule.notNull)updated[rule.notNull]='2026-12-09T12:00:00Z';
  if(rule.oldEmail)updated.email='new@example.invalid';
  await db.exec('set local session_replication_role=replica');
  if(['auth.users','eloo_profiles'].includes(target))await write(target,base,true);else if(op!=='INSERT')await write(target,base);
  await db.exec('set local session_replication_role=origin');
  if(op==='INSERT')await write(target,updated);
  if(op==='UPDATE')await write(target,updated,true);
  if(op==='DELETE')await db.query(`delete from ${qualified(target)} where id=$1`,[base.id]);
  const events=(await rows()).rows.map(x=>x.payload).filter(p=>p.notificationType===rule.event);
  assert.ok(events.length,`${rule.event}/${op} must enqueue`);
  const expected=rule.recipients.includes('@admins')?[admin]:rule.deletedRecipient?[null]:rule.oldEmail?[user,null]:rule.recipients.map(k=>base[k]);
  assert.deepEqual(events.map(x=>x.userId).sort(),expected.sort(),`${rule.event}: correct audience only`);
  for(const event of events){assert.equal(event.category,'transactional');assert.equal(event.notificationTitle,rule.title);assert.equal(event.sourceTable,target);assert.ok(!JSON.stringify(event).includes('password'));}
  if(op==='UPDATE'){const count=(await rows()).rows.length;await write(target,updated,true);assert.equal((await rows()).rows.length,count,`${rule.event}: unchanged writes are silent`);}
  verified++;
 }finally{await db.exec('rollback');}}}
 // Real cross-table behavior: profiles are mirrors once canonical rows exist.
 await db.exec(`insert into buyers(id) values('${user}')`);await db.exec('truncate notification_dispatch_events');
 await write('eloo_profiles',{id:user,first_name:'Mirror'},true);assert.equal((await rows()).rows.length,0);
 await db.exec('begin');await write('buyers',{id:user,first_name:'Changed'},true);assert.equal((await rows()).rows.length,1);await db.exec('rollback');assert.equal((await rows()).rows.length,0);
 await write('user_badges',{id:other,user_id:user,target_role:'provider'});await db.exec('truncate notification_dispatch_events');
 await write('user_badges',{id:other,user_id:other},true);
 assert.deepEqual((await rows()).rows.map(x=>x.payload.userId).sort(),[user,other].sort(),'A reassigned award notifies both affected users');
 await db.exec('set role authenticated');await assert.rejects(()=>db.query('select * from notification_domain_rules'),e=>e.code==='42501');
 console.log(`PASS: ${verified} domain transitions; explicit audiences, email snapshots, no-op suppression, mirror suppression, rollback, and protected rules. Fixture schemas are isolated; production trigger installation remains required.`);
 }finally{await db.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
