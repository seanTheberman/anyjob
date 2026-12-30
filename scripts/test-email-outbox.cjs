// No external network or real email: exercise the shared edge module with a fake transport.
const fs=require('node:fs');
const assert=require('node:assert/strict');
const ts=require('typescript');
const compiled=ts.transpileModule(fs.readFileSync('supabase/functions/_shared/tenant-email.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText;
const rows=[]; const tasks=[]; let sendCalls=0; let transport=async()=>({}); let insertFailure=false,failAcks=0;
const supabase={from(table){
  assert.equal(table,'email_outbox');
  let op='select',payload,filters=[],limit=Infinity;
  const q={
    insert(value){op='insert';payload=value;return q;},
    update(value){op='update';payload=value;return q;},
    select(){return q;},order(){return q;},limit(n){limit=n;return q;},
    eq(k,v){filters.push(r=>r[k]===v);return q;},in(k,v){filters.push(r=>v.includes(r[k]));return q;},
    lte(k,v){filters.push(r=>r[k]<=v);return q;},gte(k,v){filters.push(r=>r[k]>=v);return q;},lt(k,v){filters.push(r=>r[k]<v);return q;},
    async single(){const r=execute();return {...r,data:r.data?.[0]||null};},
    async maybeSingle(){const r=execute();return {...r,data:r.data?.[0]||null};},
    then(resolve,reject){return Promise.resolve(execute()).then(resolve,reject);},
  };
  function execute(){
    if(op==='insert'){
      if(insertFailure)return {data:null,error:new Error('insert unavailable')};
      if(rows.some(r=>r.tenant_id===payload.tenant_id && r.dedupe_key===payload.dedupe_key))return {data:null,error:{code:'23505'}};
      const row={id:`qa-${rows.length+1}`,attempts:0,created_at:new Date().toISOString(),send_after:new Date().toISOString(),...payload};rows.push(row);return {data:[{...row}],error:null};
    }
    const matches=rows.filter(r=>filters.every(f=>f(r))).slice(0,limit);
    if(op==='update'&&payload.status==='sent'&&failAcks>0){failAcks--;return {error:Error('save unavailable')}}
    if(op==='update')for(const row of matches)Object.assign(row,payload);
    return {data:matches.map(r=>({...r})),error:null};
  }
  return q;
}};
const moduleUnderTest={exports:{}};
const mocks={nodemailer:{default:{createTransport(options){
  assert.equal(options.connectionTimeout,10000);assert.equal(options.socketTimeout,20000);
  return {sendMail:async()=>{sendCalls++;return transport();}};
}}},'./supabase-admin.ts':{createAdminClient:()=>supabase}};
new Function('exports','require','module','globalThis',compiled)(moduleUnderTest.exports,n=>mocks[n],moduleUnderTest,{EdgeRuntime:{waitUntil(task){tasks.push(task);}}});
const {queueAndSendEmail,retryPendingEmailOutbox}=moduleUnderTest.exports;
const context={tenant:{id:'tenant',slug:'default'},emailConfig:{smtp_host:'mock',smtp_port:587,smtp_username:'mock',smtp_password:'not-real',from_name:'AnyJob',from_email:'test@example.invalid'}};
const input=key=>({eventKey:'qa.test',dedupeKey:key,recipientEmail:'test@example.invalid',subject:'QA',html:'<p>QA</p>'});
async function main(){
  let finish;
  transport=()=>new Promise(resolve=>{finish=resolve;});
  const queued=await queueAndSendEmail(context,input('background'),{background:true});
  assert.equal(queued.queued,true);assert.equal(queued.sent,undefined);assert.equal(rows.length,1);
  await Promise.resolve();assert.equal(sendCalls,1);assert.equal(rows[0].status,'sending');
  finish({});await tasks[0];assert.equal(rows[0].status,'sent');
  const duplicate=await queueAndSendEmail(context,input('background'),{background:true});assert.equal(duplicate.reason,'duplicate');assert.equal(sendCalls,1);
  insertFailure=true;
  await assert.rejects(queueAndSendEmail(context,input('no-durable-row'),{background:true}));assert.equal(tasks.length,1);insertFailure=false;
  transport=async()=>{throw Object.assign(new Error('Mock SMTP unavailable'),{responseCode:451});};
  await assert.rejects(queueAndSendEmail(context,input('failure')));
  const failed=rows.find(r=>r.dedupe_key==='failure');assert.equal(failed.status,'failed');assert.equal(failed.attempts,1);assert.ok(Date.parse(failed.send_after)>Date.now());
  failed.send_after=new Date(Date.now()-1000).toISOString();transport=async()=>({});
  const callsBefore=sendCalls;
  const concurrent=await Promise.all([retryPendingEmailOutbox(context),retryPendingEmailOutbox(context)]);
  assert.equal(sendCalls,callsBefore+1);assert.equal(failed.status,'sent');assert.equal(failed.attempts,2);assert.equal(concurrent.reduce((n,r)=>n+r.sent,0),1);
  failed.status='sending';failed.send_after=new Date(Date.now()-1000).toISOString();
  const recovered=await retryPendingEmailOutbox(context);assert.equal(recovered.sent,1);assert.equal(failed.attempts,3);
  failed.status='sending';failed.send_after=new Date(Date.now()+60000).toISOString();
  assert.equal((await retryPendingEmailOutbox(context)).processed,0,'Active delivery lease must not be reclaimed');
  failed.status='failed';failed.attempts=5;failed.send_after=new Date(Date.now()-1000).toISOString();
  assert.equal((await retryPendingEmailOutbox(context)).processed,0,'Retry cap must be enforced');
  const beforeAck=sendCalls;failAcks=1;
  await queueAndSendEmail(context,input('retry-save'));
  assert.equal(sendCalls,beforeAck+1);assert.equal(rows.at(-1).status,'sent');
  failAcks=2;await assert.rejects(queueAndSendEmail(context,input('lost-save')),/SMTP accepted/);
  assert.equal(rows.at(-1).send_after,'infinity');
  transport=async()=>{throw Object.assign(Error('timeout'),{command:'DATA'})};
  await assert.rejects(queueAndSendEmail(context,input('ambiguous')),/unknown/);
  assert.equal(rows.at(-1).send_after,'infinity');
  assert.equal((await retryPendingEmailOutbox(context)).processed,0);assert.equal(sendCalls,beforeAck+3);
  console.log('PASS: durable enqueue before acknowledgement, background SMTP, duplicate suppression, insertion failure, send failure/backoff, concurrent claims, stale-send recovery, active leases and retry cap');
}
main().catch(error=>{console.error(error);process.exitCode=1;});
