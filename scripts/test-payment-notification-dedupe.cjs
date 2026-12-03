const fs=require('node:fs'),assert=require('node:assert/strict'),ts=require('typescript');
(async()=>{
 const rows=[],seen=new Set();let fail=false;
 const mocks={'../supabase-admin.ts':{createAdminClient:()=>({from:()=>({insert:async row=>{rows.push(row);if(fail)return{error:{code:'57014'}};if(seen.has(row.id))return{error:{code:'23505'}};seen.add(row.id);return{error:null};}})})},'../tokens.ts':{},'../tenant-email.ts':{}};
 const m={exports:{}};new Function('exports','require','module',ts.transpileModule(fs.readFileSync('supabase/functions/_shared/notifications/core.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(m.exports,n=>mocks[n],m);
 const event={userId:'buyer',title:'Paid',message:'Confirmed',type:'booking_payment_confirmed',dedupeKey:'receipt'};
 await m.exports.createInAppNotification(event);await m.exports.createInAppNotification(event);
 assert.equal(rows[0].id,rows[1].id);assert.equal(seen.size,1);
 await m.exports.createInAppNotification({...event,userId:'seller'});assert.notEqual(rows[0].id,rows[2].id);
 fail=true;await assert.rejects(()=>m.exports.createInAppNotification(event),e=>e.code==='57014');
 console.log('PASS: payment in-app notifications have deterministic recipient/event IDs, duplicate retry does not reset read state, storage failures propagate for durable retry.');
})().catch(e=>{console.error(e);process.exitCode=1;});
