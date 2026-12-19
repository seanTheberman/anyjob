const fs=require('node:fs'),path=require('node:path'),ts=require('typescript'),assert=require('node:assert/strict');
const {PGlite}=require('@electric-sql/pglite');
function loader(mocks={}) { const cache=new Map();function load(file){file=path.resolve(file);if(cache.has(file))return cache.get(file).exports;const m={exports:{}};cache.set(file,m);new Function('exports','require','module',ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,esModuleInterop:true}}).outputText)(m.exports,n=>Object.hasOwn(mocks,n)?mocks[n]:n.endsWith('.json')?require(path.resolve(path.dirname(file),n)):n.startsWith('@/')?load('src/'+n.slice(2)+'.ts'):n.startsWith('.')?load(path.resolve(path.dirname(file),n+'.ts')):require(n),m);return m.exports;}return load;}
(async()=>{
 const db=new PGlite(); let authorized=false;const logs=[];
 // A tiny PostgREST adapter runs real route queries against PostgreSQL, not mock success values.
 const client={from(table){let action='select',values,conditions=[],orders=[],columns='*',range;const q={
 select(c='*'){columns=c;return q;},range(start,end){range=[start,end];return q;},order(c){orders.push(c);return q;},eq(k,v){conditions.push([k,v]);return q;},
 insert(v){action='insert';values=v;return q;},update(v){action='update';values=v;return q;},
 then(ok,fail){return execute(false).then(ok,fail);},single(){return execute(true);},maybeSingle(){return execute(true,true);}};
 async function execute(single,maybe=false){try{let params=[],sql;const bind=v=>{params.push(v);return '$'+params.length;};const where=()=>conditions.length?' where '+conditions.map(([k,v])=>`"${k}"=${bind(v)}`).join(' and '):'';
 if(action==='insert'){const ks=Object.keys(values);sql=`insert into ${table} (${ks.join(',')}) values (${ks.map(k=>bind(values[k])).join(',')}) returning ${columns}`;}
 else if(action==='update'){sql=`update ${table} set ${Object.entries(values).map(([k,v])=>`"${k}"=${bind(v)}`).join(',')}`+where()+` returning ${columns}`;}
 else sql=`select ${columns} from ${table}`+where()+(orders.length?' order by '+orders.join(','):'')+(range?` limit ${range[1]-range[0]+1} offset ${range[0]}`:'');
 const result=await db.query(sql,params);const rows=result.rows.map(r=>Object.fromEntries(Object.entries(r).map(([k,v])=>[k,v instanceof Date?v.toISOString():v])));
 return single?rows.length?{data:rows[0],error:null}:{data:null,error:maybe?null:{code:'PGRST116'}}:{data:rows,error:null};
 }catch(e){return {data:null,error:{code:e.code,message:e.message}};}}return q;}};
 const load=loader({'@/lib/supabase/admin':{createAdminSupabaseClient:()=>client},'@/lib/auth/admin-api':{getAdminApiUser:async()=>authorized?{id:'admin'}:null,adminForbidden:()=>new Response('{}',{status:403}),logAdminAction:async e=>logs.push(e)}});
 try {
 await db.exec('create role anon;create role authenticated;create role service_role;');
 await db.exec(fs.readFileSync('supabase/migrations/20261216093000_admin_service_catalogue.sql','utf8'));
 await db.exec(fs.readFileSync('supabase/migrations/20261219233000_service_icons.sql','utf8'));
 const {readServiceCatalogue}=load('src/lib/service-catalogue/server.ts');
 const {providerCategorySlug}=load('src/lib/service-catalogue/provider-category.ts');
 const {allowsOnline,isAvailableService}=load('src/lib/service-catalogue/model.ts');
 const routes=load('src/app/api/admin/service-categories/route.ts');
 const post=async body=>{const response=await routes.POST(new Request('http://localhost/api/admin/service-categories',{method:'POST',body:JSON.stringify(body)}));return {status:response.status,body:await response.json()};};
 const category={kind:'category',name:'Photography',slug:'photography',color:'#123456',icon:'sparkles',is_active:true,display_order:25,supports_online:false};
 assert.equal((await routes.GET()).status,403);assert.equal((await post(category)).status,403);assert.equal(logs.length,0);
 authorized=true;const initial=await readServiceCatalogue();assert.equal(initial.categories.length,21);assert.equal(Object.values(initial.subcategories).flat().length,224);
 for(const bad of [{...category,slug:'custom'},{...category,name:' '},{...category,display_order:-1},{...category,color:'url(x)'},{...category,slug:'other-cleaning'}])assert.equal((await post(bad)).status,400);
 const created=await post(category);assert.equal(created.status,200);const saved=created.body.item;assert.ok(saved.id&&saved.updated_at);assert.equal(logs.at(-1).action,'service_categories.create');
 assert.equal((await post(category)).status,409);assert.equal((await post({...category,slug:'photo-alias',name:'PHOTOGRAPHY'})).status,409);
 const service={kind:'subcategory',name:'Wedding photography',slug:'wedding-photography',category_slug:'photography',display_order:1,is_active:true,supports_online:false};
 assert.equal((await post({...service,category_slug:'does-not-exist'})).status,400);
 assert.equal((await post({...service,icon:'not-real'})).status,400);
 const sub=await post({...service,icon:'camera'});assert.equal(sub.status,200);assert.equal(sub.body.item.category_id,saved.id);
 let catalogue=await readServiceCatalogue();assert.equal(isAvailableService(catalogue,'photography','wedding-photography'),true);assert.equal(allowsOnline(catalogue,'photography','wedding-photography'),false);
 const {createQuestionSchema}=load('src/lib/admin/service-questions.ts');
 const question={category_slug:'photography',subcategory_slug:'wedding-photography',question_key:'hours',label:'How many hours?',field_type:'number',placeholder:null,options:null,required:true,display_order:1,is_active:true};
 assert.equal(createQuestionSchema(catalogue).safeParse(question).success,true);assert.equal(createQuestionSchema(catalogue).safeParse({...question,subcategory_slug:'menage-regulier'}).success,false);
 assert.equal((await post({...category,...saved,slug:'renamed'})).status,400);
 assert.equal((await post({...service,...sub.body.item,category_slug:'menage'})).status,400);
 const renamed=await post({...category,...saved,name:'Professional photography',display_order:0});assert.equal(renamed.status,200);
 assert.equal((await post({...category,...saved,name:'Stale overwrite'})).status,409);
 catalogue=await readServiceCatalogue();assert.equal(catalogue.categories[0].name,'Professional photography');assert.equal(providerCategorySlug('Photography',catalogue.categories),'photography');assert.equal(providerCategorySlug('Professional photography',catalogue.categories),'photography');assert.equal(providerCategorySlug('Furniture Assembly',catalogue.categories),'furniture-assembly');assert.equal(providerCategorySlug('IT support',catalogue.categories),'informatique');assert.equal(providerCategorySlug('Education',catalogue.categories),'cours-particuliers');assert.equal(catalogue.subcategories.photography[0].id,sub.body.item.id);
 assert.equal(catalogue.subcategories.photography[0].icon,'camera');
 const online=await post({...service,...sub.body.item,supports_online:true,icon:null});assert.equal((await readServiceCatalogue()).subcategories.photography[0].icon,null);assert.equal(online.status,200);assert.equal(allowsOnline(await readServiceCatalogue(),'photography','wedding-photography'),true);
 const hidden=await post({...category,...renamed.body.item,is_active:false});assert.equal(hidden.status,200);
 catalogue=await readServiceCatalogue();assert.equal(isAvailableService(catalogue,'photography','wedding-photography'),false);assert.equal(catalogue.subcategories.photography,undefined);
 const admin=await readServiceCatalogue(true);assert.equal(admin.subcategories.photography[0].id,sub.body.item.id);assert.ok(admin.categories.some(c=>c.slug==='photography'));
 assert.equal((await post({...category,...hidden.body.item,is_active:true})).status,200);
 assert.equal(isAvailableService(await readServiceCatalogue(),'photography','wedding-photography'),true);
 await assert.rejects(db.query("update service_categories set slug='new-slug' where slug='photography'"),/references/);
 await assert.rejects(db.query("update service_subcategories set category_id='1',category_slug='menage' where slug='wedding-photography'"),/parents/);
 await db.exec('set role authenticated');await assert.rejects(db.query('select * from service_categories'),/permission denied/);await assert.rejects(db.query("insert into service_categories(slug,name) values('intruder','Intruder')"),/permission denied/);await db.exec('reset role');
 await db.exec("insert into service_subcategories(category_id,category_slug,slug,name) select '1','menage','bulk-'||n,'Bulk service '||n from generate_series(1,1001) n");
 assert.equal(Object.values((await readServiceCatalogue()).subcategories).flat().length,1226,'All services must load beyond the default database row limit');
 const native=fs.readFileSync('anyjob-mobile/src/lib/service-catalogue-model.ts','utf8').replace('"./questionnaire"','"../questionnaire/catalogue"').replace('"./service-questions"','"../questionnaire/questions"');assert.equal(native,fs.readFileSync('src/lib/service-catalogue/model.ts','utf8'));
 console.log('PASS: seeded catalogue, admin authorization, category/subcategory creation, duplicate conflicts, parent validation, online settings, sorting, follow-up question ownership, stable identities, concurrent edits, hide/restore, denied direct access and native parity.');
 }finally{await db.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
