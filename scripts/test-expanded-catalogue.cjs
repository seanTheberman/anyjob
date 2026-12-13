const fs=require('node:fs'),assert=require('node:assert/strict'),ts=require('typescript'),path=require('node:path');
const {PGlite}=require('@electric-sql/pglite');
function load(file){const m={exports:{}};new Function('exports','require','module',ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,esModuleInterop:true}}).outputText)(m.exports,n=>n.endsWith('.json')?require(path.resolve(path.dirname(file),n)):n.startsWith('.')?load(path.resolve(path.dirname(file),n+'.ts')):require(n),m);return m.exports;}
(async()=>{
 const data=require('../src/lib/questionnaire/service-catalogue.json');assert.deepEqual(data,require('../anyjob-mobile/src/lib/service-catalogue.json'));
 const {TASKRABBIT_CATEGORIES,getTaskrabbitServiceHref,getTaskrabbitCategoryHref}=load('src/lib/taskrabbit-categories.ts');
 assert.equal(data.categories.length,21);let entries=0;
 for(const group of TASKRABBIT_CATEGORIES){assert.ok(!getTaskrabbitCategoryHref(group).includes('custom'));for(const service of group.services){const url=new URL(getTaskrabbitServiceHref(service),'http://localhost');const cat=url.searchParams.get('category'),sub=url.searchParams.get('subcategory');assert.ok(data.subcategories[cat].some(s=>s.slug===sub),service.title);entries++;}}
 for(const cat of data.categories){const services=data.subcategories[cat.slug];assert.equal(new Set(services.map(s=>s.slug)).size,services.length);assert.ok(services.every(s=>s.category_id===cat.id));}
 const {supportsOnlineWork,questionAppliesToService}=load('src/lib/questionnaire/questions.ts');
 for(const cat of data.categories)for(const service of data.subcategories[cat.slug])if(/plumb|electri|clean|mount|moving|delivery|baby-proof|snow-removal/.test(service.slug))assert.equal(supportsOnlineWork(cat.slug,service.slug),false,cat.slug+'/'+service.slug);
 assert.equal(supportsOnlineWork('online-tasks','data-entry'),true);assert.equal(supportsOnlineWork('personal-assistant','virtual-assistant'),true);
 assert.equal(questionAppliesToService({subcategory_slug:null,excluded_subcategory_slugs:['car-washing']},'car-washing'),false);
 const db=new PGlite();try{
 await db.exec(`create role anon;create role authenticated;create role service_role;create table service_questions(id uuid primary key default gen_random_uuid(),category_slug text,subcategory_slug text,question_key text,label text,field_type text,placeholder text,options jsonb,required boolean,display_order integer,is_active boolean,updated_at timestamptz default now());create table admin_action_logs(actor_id uuid,action text,target_type text,target_id text,metadata jsonb);`);
 const seed=fs.readFileSync('supabase/migrations/20261213103000_expanded_service_catalogue.sql','utf8');await db.exec(seed);await db.exec(seed);
 assert.equal((await db.query('select count(*)::int n from service_questions')).rows[0].n,546);
 await db.exec(fs.readFileSync('supabase/migrations/20261213104000_move_service_question.sql','utf8'));
 const rows=(await db.query("select * from service_questions where category_slug='menage' order by display_order,id")).rows;const actor='11111111-1111-4111-8111-111111111111';
 await db.query('select * from move_service_question($1,1,$2)',[rows.at(-1).id,actor]);const ordered=(await db.query("select * from service_questions where category_slug='menage' order by display_order")).rows;assert.equal(ordered[0].id,rows.at(-1).id);assert.deepEqual(ordered.map(q=>q.display_order),ordered.map((_,i)=>i+1));
 await assert.rejects(db.query('select * from move_service_question($1,999,$2)',[rows[0].id,actor]),/Position/);
 assert.deepEqual((await db.query("select * from service_questions where category_slug='menage' order by display_order")).rows,ordered);
 assert.equal((await db.query("select has_function_privilege('authenticated','move_service_question(uuid,integer,uuid)','execute') allowed")).rows[0].allowed,false);
 assert.equal((await db.query('select count(*)::int n from admin_action_logs')).rows[0].n,1);
 console.log(`PASS: ${entries} listed service links, 21 categories, web/native parity, no duplicate slugs, physical/remote eligibility, 546 idempotent questions, atomic reordering, rejected invalid position and denied browser RPC.`);
 }finally{await db.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
