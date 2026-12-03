const fs=require('node:fs'),assert=require('node:assert/strict'),ts=require('typescript');
function load(file,mocks={}){const m={exports:{}};new Function('exports','require','module',ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText)(m.exports,n=>n in mocks?mocks[n]:require(n),m);return m.exports;}
(async()=>{
 const attachment=load('src/lib/chat/attachments.ts');
 const helper=load('src/lib/chat/referral.ts',{'./attachments':attachment});
 const provider={id:'00000000-0000-4000-8000-000000000001',name:'QA Freelancer'};
 assert.throws(()=>helper.referralContent({...provider,id:'../private'},'','https://example.invalid'));
 assert.throws(()=>helper.referralContent(provider,'x'.repeat(1001),'https://example.invalid'));
 const first=helper.referralAttempt(null,'conversation',provider,'Available locally','https://example.invalid/private?token=secret');
 assert.equal(first.content,`Recommended freelancer: QA Freelancer\nhttps://example.invalid/providers/${provider.id}\n\nAvailable locally`);
 assert.equal(helper.referralAttempt(first,'conversation',provider,'Available locally','https://example.invalid'),first);
 assert.notEqual(helper.referralAttempt(first,'different',provider,'Available locally','https://example.invalid').id,first.id);
 const saved=global.fetch;const requests=[];
 try{
  global.fetch=async(_url,options)=>{requests.push(JSON.parse(options.body));return{ok:false,json:async()=>({error:'blocked'})};};
  await assert.rejects(()=>helper.sendReferral(first),/blocked/);
  global.fetch=async(_url,options)=>{requests.push(JSON.parse(options.body));return{ok:true,json:async()=>({message:{id:first.id,content:first.content}})};};
  assert.equal((await helper.sendReferral(first)).id,first.id);assert.equal(requests[0].message_id,requests[1].message_id);assert.deepEqual(requests[1].attachments,[]);
  global.fetch=async()=>({ok:true,json:async()=>({})});await assert.rejects(()=>helper.sendReferral(first),/not confirmed/);
 }finally{global.fetch=saved;}
 console.log('PASS: public profile-only recommendation, input limits, no private URL/query leakage, shared chat transport, stable retry identity, permission and missing-receipt failures. No messages sent.');
})().catch(e=>{console.error(e);process.exitCode=1;});
