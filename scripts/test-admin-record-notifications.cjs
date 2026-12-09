const fs=require('fs'),ts=require('typescript'),assert=require('node:assert/strict');
const rules=JSON.parse(fs.readFileSync('src/lib/notifications/domain-events.json'));
const source=ts.transpileModule(fs.readFileSync('src/lib/notifications/admin-record-events.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText;
async function run(table,values,record,extra={},operation='UPDATE'){
 const calls=[],reads=[];const m={exports:{}};
 new Function('exports','require','module',source)(m.exports,n=>({'server-only':{},'./domain-events.json':rules,'./email-functions':{notifyJobEvent:async payload=>{calls.push(payload);return{ok:true};}}}[n]),m);
 const db={from:t=>{const result=()=>{reads.push(t);return{data:t===table?record:extra[t]};};const q={select:()=>q,eq:()=>q,in:()=>q,maybeSingle:async()=>result(),then:resolve=>Promise.resolve(result()).then(resolve)};return q;}};
 await m.exports.notifyAdminRecordChange(db,table,'record',values,operation);return{calls,reads};
}
(async()=>{
 assert.equal((await run('sellers',{first_name:'Changed'},{id:'seller'})).calls.length,0,'DB-owned event is not sent again');
 assert.equal((await run('eloo_provider_services',{title:'New'},{} ,{},'INSERT')).calls.length,0);
 const profile=await run('eloo_profiles',{role:'provider'},{id:'owner',email:'private@example.invalid'});assert.equal(profile.calls[0].userId,'owner');assert.ok(!JSON.stringify(profile.calls).includes('private@example.invalid'));
 const quote=await run('bids',{amount:10},{provider_id:'seller',inquiry_id:'job'},{service_inquiries:{user_id:'buyer'}});assert.deepEqual(quote.calls.map(c=>c.userId).sort(),['buyer','seller']);
 const job=await run('service_inquiries',{job_description:'Changed'},{user_id:'buyer'},{bids:[{provider_id:'seller'},{provider_id:'seller'}]});assert.equal(job.calls.length,2);assert.equal(job.calls.find(c=>c.userId==='seller').actionPath,'/pro/jobs/record');assert.equal(job.calls.find(c=>c.userId==='buyer').actionPath,'/dashboard/requests/record');
 const internal=await run('support_ticket_messages',{body:'Private admin text'},{internal_note:true,ticket_id:'ticket'}, {},'INSERT');assert.ok(internal.calls.every(c=>c.action==='admin_operations_updated'));assert.ok(!JSON.stringify(internal.calls).includes('Private admin text'));
 assert.equal((await run('sellers',{},null)).calls.length,0,'No-op edit has no event');
 const config=await run('tenant_email_configs',{smtp_username:'sensitive'},null);assert.equal(config.calls[0].action,'admin_operations_updated');assert.ok(!JSON.stringify(config.calls).includes('sensitive'));
 console.log('PASS: admin assistant gap coverage, database-event dedupe, affected quote participants, internal-note/admin isolation, no-op suppression and secret-free copies.');
})().catch(e=>{console.error(e);process.exitCode=1;});
