const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),ts=require('typescript');
let authorized=true,writes=[],record=null,plans=[],workflowCalls=0;
const mocks={
 '@/lib/service-catalogue/server':{readServiceCatalogue:async()=>load('src/lib/service-catalogue/model.ts').bundledCatalogue},
 'server-only':{},
 '@/lib/auth/admin-api':{getAdminApiUser:async()=>authorized?{id:'11111111-1111-4111-8111-111111111111'}:null,adminForbidden:()=>new Response('{}',{status:403})},
 '@/lib/notifications/admin-record-events':{notifyAdminRecordChange:async()=>{}},
 '@/app/admin/_lib/admin-live-data':{},
 '@/app/api/admin/providers/kyc/route':{POST:async()=>{workflowCalls++;return new Response(JSON.stringify({error:'Provider is missing front and back ID documents.'}),{status:400});}},
 '@/lib/supabase/admin':{createAdminSupabaseClient:()=>({rpc:async()=>({error:{code:'22023',message:'Position out of range'}}),from:table=>{let changed=null;const q={select:()=>q,eq:()=>q,order:()=>q,or:()=>q,limit:async()=>({data:record?[record]:[]}),insert:v=>{changed=v;writes.push({table,values:v});return q;},update:v=>{changed=v;writes.push({table,values:v});return q;},maybeSingle:async()=>({data:record?{...record,...changed}:null}),then:(resolve)=>resolve({data:record?{...record,...changed}:null})};return q;}})},
};
const cache={};function load(file){file=path.resolve(file);if(cache[file])return cache[file];const m={exports:{}};new Function('exports','require','module',ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,esModuleInterop:true,target:ts.ScriptTarget.ES2022}}).outputText)(m.exports,n=>{if(n in mocks)return mocks[n];if(n.endsWith('.json'))return require(path.resolve(path.dirname(file),n));if(n.startsWith('@/'))return load('src/'+n.slice(2)+'.ts');if(n.startsWith('.'))return load(path.resolve(path.dirname(file),n+'.ts'));return require(n);},m);return cache[file]=m.exports;}
(async()=>{
 const {POST}=load('src/app/api/admin/assistant/route.ts');const actions=load('src/lib/admin/assistant-actions.ts');
 const ask=async body=>{const response=await POST(new Request('http://localhost/api/admin/assistant',{method:'POST',body:JSON.stringify(body)}));return {status:response.status,body:await response.json()};};
 authorized=false;assert.equal((await ask({confirmAction:{operation:'insert_record',table:'service_questions',values:{}}})).status,403);assert.equal(writes.length,0);authorized=true;
 for(const bad of [{operation:'delete_record',table:'service_questions',values:{}},{operation:'oops',table:'blog_posts',values:{title:'No'}},{operation:'insert_record',table:'__proto__',values:{title:'No'}},{operation:'update_record',table:'service_questions',id:'x',values:{secret:'No'}}])assert.equal((await ask({confirmAction:bad})).status,400);
 assert.equal(writes.length,0);
 const id='22222222-2222-4222-8222-222222222222';
 record={id,category_slug:'menage',subcategory_slug:null,question_key:'qa',label:'Original question',field_type:'toggle',placeholder:null,options:null,required:false,display_order:1,is_active:true};
 assert.equal((await ask({confirmAction:{operation:'update_record',table:'service_questions',id,values:{subcategory_slug:'plomberie'}}})).status,400);assert.equal(writes.length,0);
 assert.equal((await ask({confirmAction:{operation:'update_record',table:'service_questions',id,values:{is_active:false}}})).status,200);assert.equal(writes[0].values.is_active,false);assert.equal(writes[0].values.label,'Original question');
 writes=[];record=null;const missing=await ask({confirmAction:{operation:'update_record',table:'service_questions',id,values:{is_active:false}}});assert.equal(missing.status,404);assert.equal(writes.length,0);
 const move=await ask({confirmAction:{operation:'move_question',table:'service_questions',id,values:{position:99}}});assert.equal(move.status,400);assert.equal(move.body.code,'22023');
 const kyc=await ask({confirmAction:{operation:'admin_action',table:'kyc',values:{providerIds:[id],action:'approve',reason:'Admin checked documents'}}});assert.equal(kyc.status,400);assert.match(kyc.body.error,/front and back ID/);assert.equal(workflowCalls,1);
 assert.throws(()=>actions.validateAdminAction('support',{ticketId:id,status:'bogus'}),/status/);
 assert.throws(()=>actions.validateAdminAction('settings',{settings:[{key:'api_key',value:'secret'}]}));
 assert.ok(!actions.safeErrorText('api_key=secret123 Bearer abcd sk_live_private').includes('secret123'));
 assert.ok(!actions.assistantError(new Error('password=hunter2')).error.includes('hunter2'));
 const oldFetch=global.fetch,oldKey=process.env.GROQ_API_KEY;process.env.GROQ_API_KEY='test';global.fetch=async()=>new Response(JSON.stringify({choices:[{message:{content:JSON.stringify(plans.shift())}}]}));
 try{
 record={id,label:'Rooms',category_slug:'menage',question_key:'rooms',field_type:'number',options:null,required:false,display_order:1,is_active:true,placeholder:null,subcategory_slug:null};
 plans=[{type:'read',tool:'search_records',table:'service_questions',filters:{category_slug:'menage'}},{type:'write',operation:'update_record',table:'service_questions',id,values:{label:'Number of bedrooms'},reason:'Requested wording'}];
 const result=await ask({messages:[{role:'user',content:'Change Cleaning Rooms question to Number of bedrooms'}]});assert.equal(result.status,200);assert.equal(result.body.pendingAction.id,id);assert.equal(result.body.pendingAction.values.label,'Number of bedrooms');assert.equal(plans.length,0);assert.equal(writes.length,0);
 }finally{global.fetch=oldFetch;if(oldKey===undefined)delete process.env.GROQ_API_KEY;else process.env.GROQ_API_KEY=oldKey;}
 const savedFetch=global.fetch,savedGroq=process.env.GROQ_API_KEY,savedModel=process.env.GROQ_ADMIN_ASSISTANT_MODEL;process.env.GROQ_API_KEY='test';process.env.GROQ_ADMIN_ASSISTANT_MODEL='openai/gpt-oss-120b';
 try {
  let calls=[];global.fetch=async(url,init)=>{calls.push({url,model:JSON.parse(init.body).model});return calls.length===1?new Response(JSON.stringify({error:{code:'tool_use_failed',message:'Tool call rejected'}}),{status:400}):new Response(JSON.stringify({choices:[{message:{tool_calls:[{function:{name:'plan_admin_action',arguments:JSON.stringify({type:'answer',message:'Ready.'})}}]}}]}));};
  const recovered=await ask({messages:[{role:'user',content:'Explain the job status workflow'}]});assert.equal(recovered.status,200);assert.equal(recovered.body.message,'Ready.');assert.equal(calls.length,2);assert.ok(calls.every(c=>c.url.includes('api.groq.com')));assert.equal(calls[1].model,'openai/gpt-oss-20b');
  calls=[];global.fetch=async(url)=>{calls.push(url);return new Response(JSON.stringify({error:{code:'rate_limit_exceeded',message:'Quota reached'}}),{status:429});};
  const exhausted=await ask({messages:[{role:'user',content:'Explain the job status workflow'}]});assert.equal(exhausted.body.code,'MODEL_HTTP_429');assert.ok(!exhausted.body.error.includes('huggingface'));assert.ok(calls.every(url=>url.includes('api.groq.com')));
  record={id,label:'Type of service',category_slug:'informatique',is_active:false};let modelCalled=false;global.fetch=async()=>{modelCalled=true;throw Error('Must not call model');};
  const noop=await ask({messages:[{role:'user',content:"In IT Support keep the question 'Type of service' hidden."}]});assert.equal(noop.status,200);assert.match(noop.body.message,/already hidden/);assert.equal(modelCalled,false);
 }finally{global.fetch=savedFetch;if(savedGroq===undefined)delete process.env.GROQ_API_KEY;else process.env.GROQ_API_KEY=savedGroq;if(savedModel===undefined)delete process.env.GROQ_ADMIN_ASSISTANT_MODEL;else process.env.GROQ_ADMIN_ASSISTANT_MODEL=savedModel;}
 const ui=fs.readFileSync('src/app/admin/_components/AdminAssistant.tsx','utf8');assert.match(ui,/message.id === messageId && response.ok/);assert.match(ui,/Connection lost while applying/);
 console.log('PASS: admin authorization, strict operations/fields, category ownership, soft removal, missing records, atomic reorder errors, normal KYC validation, error redaction, multi-step read-to-write planning and retained retry action.');
})().catch(e=>{console.error(e);process.exitCode=1});
