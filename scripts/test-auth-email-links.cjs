const assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript');
const {NextRequest}=require('next/server');
function load(file,mocks,deno){const m={exports:{}};const source=fs.readFileSync(file,'utf8').replace(/import "jsr:[^"]+";/g,'');new Function('exports','require','module','Deno',ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText)(m.exports,n=>n in mocks?mocks[n]:require(n),m,deno);return m.exports;}
const tokens=load('supabase/functions/_shared/tokens.ts',{},{});
const cors={handleCors:()=>null,jsonResponse:(body,status=200)=>Response.json(body,{status})};
async function edge(name,fixture){
  let handler;const changes=[],emails=[];
  const db={auth:{admin:{updateUserById:async(id,body)=>{changes.push({auth:id,body});return{error:null};}}},from:table=>{
    const filters=[];let update;const q={select:()=>q,eq:(k,v)=>{filters.push(r=>r[k]===v);return q;},is:(k,v)=>{filters.push(r=>r[k]===v);return q;},gt:(k,v)=>{filters.push(r=>r[k]>v);return q;},update:body=>{update=body;return q;},maybeSingle:async()=>({data:fixture&&filters.every(f=>f(fixture))?fixture:null,error:null}),then:resolve=>{changes.push({table,update});if(table.endsWith('_tokens'))Object.assign(fixture,update);return Promise.resolve(resolve({error:null}));}};return q;}};
  load(`supabase/functions/${name}/index.ts`,{'../_shared/cors.ts':cors,'../_shared/supabase-admin.ts':{createAdminClient:()=>db},'../_shared/tokens.ts':tokens,'../_shared/tenant-email.ts':{getTenantContext:async()=>({tenant:{id:'tenant'}}),brandedEmail:()=>'<p>QA</p>',queueAndSendEmail:async(_,body)=>emails.push(body)},bcryptjs:{hash:async()=> 'qa-hash'}},{serve:fn=>handler=fn});
  const send=body=>handler(new Request('https://qa.invalid',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}));return{send,changes,emails};
}
(async()=>{
  // Real handler query filters reject expired/used/wrong-email tokens before any mutation.
  const email='qa@example.test',token='qa-token',token_hash=await tokens.sha256Hex(token);
  for(const name of ['reset-password','email-verification']){
    const base={id:'token-id',tenant_id:'tenant',email,token_hash,used_at:null,expires_at:new Date(Date.now()+3600000).toISOString(),supabase_user_id:'qa-user',custom_auth_user_id:null};
    const body={email,token,password:'QaOnlyPassword123!',action:'confirm'};
    for(const fixture of [null,{...base,expires_at:'2000-01-01T00:00:00Z'},{...base,used_at:new Date().toISOString()},{...base,email:'other@example.test'}]){
      const h=await edge(name,fixture);const r=await h.send(body);assert.equal(r.status,400);assert.equal(h.changes.length,0);assert.equal(h.emails.length,0);
    }
    const h=await edge(name,{...base});assert.equal((await h.send(body)).status,200);assert.equal((await h.send(body)).status,400);
    assert.equal(h.changes.filter(x=>x.auth).length,1);assert.equal(h.emails.length,name==='reset-password'?1:0);
  }
  // Preserve actionable validation/rate-limit errors instead of reporting a gateway outage.
  for(const route of ['reset-password','verify-email'])for(const upstream of [400,429,500,undefined]){
    const mod=load(`src/app/api/auth/${route}/route.ts`,{'@/lib/notifications/email-functions':{invokeEmailFunction:async()=>({ok:false,status:upstream,error:'QA validation response'})}});
    const r=await mod.POST(new NextRequest('https://qa.invalid',{method:'POST',body:JSON.stringify({email,token,password:'QaOnlyPassword123!'})}));
    assert.equal(r.status,upstream===400||upstream===429?upstream:502);
  }
  console.log('PASS: reset/verification expiry, used token, identity mismatch, sequential replay, completion email and route error classification. No live password changed.');
})().catch(e=>{console.error(e);process.exitCode=1;});
