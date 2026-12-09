const fs=require('node:fs'),assert=require('node:assert/strict'),ts=require('typescript');
const root='supabase/functions/_shared/notifications/';
function load(file,mocks){const m={exports:{}};new Function('exports','require','module',ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(m.exports,n=>{if(!(n in mocks))throw Error('Unmocked '+n);return mocks[n];},m);return m.exports;}
(async()=>{
 const cleanText=(v,f='')=>String(v??'').trim()||f;const notifications=[],emails=[];
 const actualCore=load(root+'core.ts',{'../tokens.ts':{cleanText},'../supabase-admin.ts':{},'../tenant-email.ts':{}});
 const core={...actualCore,profileForUser:async id=>({id,email:id+'@example.invalid',first_name:id}),getServiceInquiry:async()=>({id:'job',user_id:'buyer',email:'buyer@example.invalid'}),adminRecipients:async()=>[{userId:'admin',email:'admin@example.invalid'}],createInAppNotification:async row=>notifications.push(row),sendNotificationEmail:async(_,row)=>{emails.push(row);return{queued:true};}};
 const mocks={'../tokens.ts':{cleanText},'./core.ts':core};const context={tenant:{app_url:'https://anyjob.example.invalid'}};
 const {notifyQuoteActivity}=load(root+'quotes.ts',mocks);
 for(const changedAt of ['first-edit','second-edit'])await notifyQuoteActivity(context,{action:'quote_updated',jobId:'job',bidId:'bid',providerUserId:'seller',changedAt});
 assert.ok(emails.every(x=>x.userId==='buyer'));assert.notEqual(emails[0].dedupeKey,emails[1].dedupeKey);assert.equal(notifications[0].emailDedupeKey,emails[0].dedupeKey);
 await notifyQuoteActivity(context,{action:'quote_declined',jobId:'job',bidId:'bid',providerUserId:'seller'});assert.equal(emails.at(-1).userId,'seller');
 const {notifyPlatformEvent}=load(root+'platform.ts',mocks);
 for(const changedAt of ['first','second'])await notifyPlatformEvent(context,{action:'user_account_suspended',userId:'buyer',status:'suspended',changedAt});
 assert.notEqual(emails.at(-1).dedupeKey,emails.at(-2).dedupeKey,'Second suspension after restoration is another event');
 const before=notifications.length;await notifyPlatformEvent(context,{action:'account_deletion_requested',userId:'deleted',email:'snapshot@example.invalid',changedAt:'now'});assert.equal(notifications.length,before,'No FK insert after deletion');assert.equal(emails.at(-1).userId,null);
 const {notifyNotificationEmail}=load(root+'notification-email.ts',mocks);
 for(const actionPath of ['https://evil.invalid','//evil.invalid','javascript:alert(1)']){await notifyNotificationEmail(context,{notificationId:'n',userId:'buyer',notificationTitle:'<script>',message:'<img src=x>',actionPath,dedupeKey:'rich-key',category:'messages'});const e=emails.at(-1);assert.equal(e.actionUrl,'https://anyjob.example.invalid/dashboard/notifications');assert.equal(e.body,'<p>&lt;img src=x&gt;</p>');assert.equal(e.category,'messages');assert.equal(e.dedupeKey,'rich-key');}
 await notifyNotificationEmail(context,{notificationId:'n',email:'deleted@example.invalid',actionPath:'/dashboard/account',domainEvent:true,sourceTable:'auth.users',sourceRecordId:'deleted-id'});assert.equal(emails.at(-1).userId,null);assert.equal(emails.at(-1).sourceTable,'auth.users');
 await assert.rejects(()=>notifyNotificationEmail(context,{notificationId:'n'}));
 console.log('PASS: quote update/decline audiences, repeated edits/status changes, shared dedupe, deleted-account snapshot delivery, HTML escaping, same-origin navigation and preserved message preferences.');
})().catch(e=>{console.error(e);process.exitCode=1;});
