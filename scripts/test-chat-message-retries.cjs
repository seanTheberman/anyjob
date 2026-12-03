const fs = require('node:fs');
const assert = require('node:assert/strict');
const ts = require('typescript');
function load(file, mocks = {}) {
  const m = { exports: {} };
  new Function('exports','require','module',ts.transpileModule(fs.readFileSync(file,'utf8'),{ compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022} }).outputText)(m.exports,n=>n in mocks?mocks[n]:require(n),m);
  return m.exports;
}
const conversationId = '11111111-1111-4111-8111-111111111111';
const userId = '22222222-2222-4222-8222-222222222222';
const shared = load('src/lib/chat/attachments.ts');
const security = load('src/lib/chat/attachment-server.ts', { './attachments': shared, '@/lib/safety/blocks': {} });
const rows = new Map(), events = [], notifications = [];
const conversation = { client_id:userId,provider_id:'provider',is_active:true };
const db = {
  auth: { getUser: async () => ({ data: { user: { id:userId } } }) },
  from: table => {
    let insert, filters = {};
    const execute = async () => {
      if (table === 'eloo_conversations') return { data:conversation };
      if (table === 'eloo_profiles') return { data:{first_name:'QA',role:'provider'} };
      if (table === 'eloo_notifications') { notifications.push(insert); return {error:null}; }
      if (insert) {
        if (rows.has(insert.id)) return { error:{code:'23505'} };
        rows.set(insert.id,insert); return {data:insert};
      }
      const row = rows.get(filters.id);
      return {data:row && Object.entries(filters).every(([key,value])=>row[key]===value)?row:null};
    };
    const q={select:()=>q,eq:(key,value)=>{filters[key]=value;return q;},or:()=>q,insert:data=>{insert=data;return q;},update:()=>q,
      single:execute,maybeSingle:execute,then:(resolve,reject)=>execute().then(resolve,reject)};
    return q;
  },
};
const route=load('src/app/api/chat/route.ts',{
  '@/lib/supabase/server':{createServerSupabaseClient:async()=>db},
  '@/lib/supabase/admin':{createAdminSupabaseClient:()=>db},
  '@/lib/auth/fast-user':{},
  '@/lib/notifications/email-functions':{scheduleJobEvent:event=>events.push(event)},
  '@/lib/safety/blocks':{usersHaveBlockedEachOther:async()=>false},
  '@/lib/chat/attachment-server':security,
});
const send=payload=>route.POST(new Request('http://localhost/api/chat',{method:'POST',body:JSON.stringify(payload)}));
(async()=>{
  const attempt=shared.chatSendAttempt(null,conversationId,'QA retry',null);
  assert.equal(shared.chatSendAttempt(attempt,conversationId,'QA retry',null),attempt);
  assert.notEqual(shared.chatSendAttempt(attempt,conversationId,'changed',null).id,attempt.id);
  const payload=await shared.chatSendPayload(attempt);
  assert.equal((await send(payload)).status,201);
  assert.equal((await send(payload)).status,200);
  assert.equal(rows.size,1);assert.equal(events.length,1);assert.equal(notifications.length,1);
  assert.equal(events[0].actionPath,`/pro/messages?conversation=${conversationId}`,'Recipient path must follow conversation side, not sender account role');
  assert.equal((await send({...payload,content:'different body'})).status,409);
  assert.equal((await send({...payload,message_id:'invalid'})).status,400);
  assert.equal((await send({...payload,content:{bad:true}})).status,400);
  assert.equal((await send({...payload,attachments:[{url:'https://evil.example/file'}]})).status,400);
  assert.equal(events.length,1);
  const originalFetch=global.fetch; let uploads=0;
  global.fetch=async()=>{uploads++;return Response.json({attachment:{publicId:'test',name:'qa.pdf',receipt:'test'}});};
  try {
    const file = new File(['%PDF-1.4'],'qa.pdf',{type:'application/pdf'});
    const fileAttempt=shared.chatSendAttempt(null,conversationId,'QA file',file);
    assert.deepEqual(await shared.chatSendPayload(fileAttempt),await shared.chatSendPayload(fileAttempt));
    assert.equal(uploads,1,'Retry must reuse already uploaded attachment');
    assert.equal(shared.chatSendAttempt(fileAttempt,conversationId,'QA file',file),fileAttempt);
  }finally{global.fetch=originalFetch;}
  console.log('PASS: message retry returns original without duplicate row/notification, changed payload conflicts, input and attachment validation, role-correct recipient path, uploaded file reused on retry. Mock routes only.');
})().catch(error=>{console.error(error);process.exitCode=1;});
