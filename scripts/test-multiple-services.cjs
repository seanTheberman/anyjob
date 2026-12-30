const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),ts=require('typescript');
const {PGlite}=require('@electric-sql/pglite');
function load(file,mocks={}) {const m={exports:{}};new Function('exports','require','module',ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText)(m.exports,n=>n in mocks?mocks[n]:require(n),m);return m.exports;}
(async()=>{
 const {verifyCatalogueSchema}=require('./check-service-catalogue-schema.cjs');
 await verifyCatalogueSchema({url:'https://test.invalid',key:'test',fetchImpl:async()=>({ok:true,json:async()=>true})});
 await assert.rejects(verifyCatalogueSchema({url:'https://test.invalid',key:'test',fetchImpl:async()=>({ok:false,status:404})}),/Apply 20261216093000/);
 await assert.rejects(verifyCatalogueSchema({url:'https://test.invalid',key:'test',fetchImpl:async()=>({ok:true,json:async()=>false})}),/Required atomic/);
 const select=load('src/lib/questionnaire/service-selection.ts');
 let selection=select.toggleServiceSelection({},'makeup');selection=select.toggleServiceSelection(selection,'manicure');assert.deepEqual(selection,{subcategory_slug:'makeup',subcategory_slugs:['makeup','manicure']});
 selection=select.toggleServiceSelection(selection,'makeup');assert.equal(selection.subcategory_slug,'manicure');selection=select.toggleServiceSelection(selection,'manicure');assert.deepEqual(select.selectedServiceSlugs(selection),[]);
 assert.deepEqual(select.selectedServiceSlugs({subcategory_slug:'old-service'}),['old-service']);
 assert.deepEqual(new URLSearchParams(select.serviceQuestionQuery('beauty',['makeup','manicure'])).getAll('subcategory_slug'),['makeup','manicure']);
 const questions=load('src/lib/questionnaire/questions.ts');const rows=[{id:'shared',subcategory_slug:null},{id:'makeup',subcategory_slug:'makeup'},{id:'nails',subcategory_slug:'manicure'},{id:'other',subcategory_slug:'pedicure'},{id:'excluded',subcategory_slug:null,excluded_subcategory_slugs:['makeup','manicure']}];
 assert.deepEqual(questions.questionsForServices(rows,['makeup','manicure']).map(q=>q.id),['shared','makeup','nails']);
 const {reusableJobDraft}=load('src/lib/jobs/management.ts');const draft=reusableJobDraft({category_slug:'beauty',subcategory_slug:'makeup',subcategory_slugs:['makeup','manicure'],job_description:'Party preparation\n\nHair and nails for a party\n\nSelected services: Makeup, Manicure'});assert.deepEqual(draft.subcategory_slugs,['makeup','manicure']);assert.equal(draft.job_description,'Hair and nails for a party');
 assert.equal(fs.readFileSync('src/lib/questionnaire/service-selection.ts','utf8'),fs.readFileSync('anyjob-mobile/src/lib/service-selection.ts','utf8'));
 const db=new PGlite();try{
 await db.exec(`create role anon;create role authenticated;create role service_role;create table service_inquiries(id text,subcategory_slug text);insert into service_inquiries values('old','menage-regulier');create table service_questions(id uuid default gen_random_uuid(),category_slug text,subcategory_slug text,question_key text,label text,field_type text,required boolean,display_order integer,is_active boolean);`);
 await db.exec(fs.readFileSync('supabase/migrations/20261216093000_admin_service_catalogue.sql','utf8'));
 await db.exec(fs.readFileSync('supabase/migrations/20261219090000_beauty_multiple_services.sql','utf8'));
 assert.equal((await db.query("select count(*)::int n from service_subcategories where category_slug='beauty' and supports_online=false")).rows[0].n,12);
 assert.equal((await db.query("select count(*)::int n from service_questions where category_slug='beauty'")).rows[0].n,3);
 assert.deepEqual((await db.query("select subcategory_slug,subcategory_slugs from service_inquiries where id='old'")).rows[0],{subcategory_slug:'menage-regulier',subcategory_slugs:[]});
 await db.query('insert into service_inquiries values($1,$2,$3)',['new','makeup',['makeup','manicure']]);assert.deepEqual((await db.query("select subcategory_slugs from service_inquiries where id='new'")).rows[0].subcategory_slugs,['makeup','manicure']);
 }finally{await db.close();}
 console.log('PASS: multiple selection/deselection, legacy drafts, question union/exclusions, copying all services, native parity, Beauty seed and persistent multi-service storage.');
})().catch(e=>{console.error(e);process.exitCode=1});
