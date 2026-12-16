const fs=require('fs'),assert=require('node:assert/strict'),ts=require('typescript');
const {PGlite}=require('@electric-sql/pglite');
function load(file,mocks={}) { const m={exports:{}};new Function('exports','require','module',ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText)(m.exports,n=>n in mocks?mocks[n]:require(n),m);return m.exports; }
(async()=>{
 const helper=load('src/lib/location/address-details.ts');
 const expected={city:'Dublin',region:'County Dublin',postalCode:'D02 AD92',countryCode:'IE'};
 assert.deepEqual(helper.validateAddressDetails({...expected,postalCode:'d02ad92'},'IE'),expected);
 assert.equal(helper.validateAddressDetails({...expected,postalCode:'D6W1234'},'IE').postalCode,'D6W 1234');
 assert.equal(helper.validateAddressDetails({...expected,postalCode:''},'IE').postalCode,'');
 for(const postalCode of ['D02','ABCDEFG','D02 A!92'])assert.throws(()=>helper.validateAddressDetails({...expected,postalCode},'IE'),/complete Eircode/);
 assert.throws(()=>helper.validateAddressDetails({...expected,countryCode:'GB'},'IE'),/marketplace country/);
 assert.throws(()=>helper.validateAddressDetails({...expected,city:''},'IE'),/town or city/);
 const writes=[];const dbMock={from:table=>({upsert:async row=>{writes.push({table,row});return {};},update:row=>({eq:async()=>{writes.push({table,row});return {};}})})};
 const market=load('src/lib/location/market-location.ts',{'server-only':{},'./address-details':helper,'@/lib/supabase/admin':{createAdminSupabaseClient:()=>dbMock}});
 const location={countryCode:'IE',country:'Ireland',city:'Galway',region:'County Galway',postalCode:'H91 XXXX',source:'gps'};
 await market.persistUserMarketLocation('qa',location);
 assert.ok(writes.filter(w=>w.table!=='user_market_locations').every(w=>!('city' in w.row)&&!('postal_code' in w.row)));
 writes.length=0;await market.persistUserMarketLocation('qa',location,expected);
 assert.equal(writes.find(w=>w.table==='eloo_profiles').row.postal_code,'D02 AD92');
 assert.equal(writes.find(w=>w.table==='user_market_locations').row.city,'Galway');
 const db=new PGlite();try{
 await db.exec(`create schema auth;create schema private;
 create function auth.role() returns text language sql as $$select current_setting('request.jwt.claim.role',true)$$;
 create table eloo_profiles(id uuid,role text);create table user_profiles(id uuid,role text);
 create table user_market_locations(user_id uuid,country_code text,country_name text,region text,city text,postal_code text,coarse_latitude numeric,coarse_longitude numeric,accuracy_meters int,verified_at timestamptz);
 create table service_inquiries(user_id uuid,admin_posted bool,anyjob_select bool,admin_posted_by uuid,country_code text,country text,city text,region text,postal_code text,coarse_location_label text,coarse_latitude numeric,coarse_longitude numeric,location_accuracy_meters int,location_verified_at timestamptz,fulfillment_mode text default 'in_person',address text,latitude numeric,longitude numeric);
 create table business_work_posts(owner_user_id uuid,country_code text,country text,region text,city text,postal_code text,location_verified_at timestamptz);`);
 await db.exec(fs.readFileSync('supabase/migrations/20261216090000_preserve_property_address.sql','utf8'));
 await db.exec(`create trigger market before insert on service_inquiries for each row execute function private.apply_inquiry_market_location();create trigger market before insert on business_work_posts for each row execute function private.apply_business_post_market_location();set request.jwt.claim.role='service_role';`);
 const id='11111111-1111-4111-8111-111111111111';
 await assert.rejects(db.exec(`insert into service_inquiries(user_id) values('${id}')`),/Verified marketplace/);
 await db.exec(`insert into user_market_locations(user_id,country_code,country_name,city,region,postal_code,coarse_latitude) values('${id}','IE','Ireland','Galway','County Galway','H91 XXXX',53.2);insert into service_inquiries(user_id,city,region,postal_code,country_code) values('${id}','Dublin','County Dublin','D02 AD92','GB');insert into business_work_posts(owner_user_id,city,region,postal_code) values('${id}','Dublin','County Dublin','D02 AD92');`);
 const row=(await db.query('select * from service_inquiries')).rows[0];assert.equal(row.city,'Dublin');assert.equal(row.postal_code,'D02 AD92');assert.equal(row.region,'County Dublin');assert.equal(row.country_code,'IE');assert.equal(row.coarse_latitude,null);
 assert.equal((await db.query('select postal_code from business_work_posts')).rows[0].postal_code,'D02 AD92');
 await db.exec(`insert into service_inquiries(user_id,city,postal_code,fulfillment_mode) values('${id}','Dublin','D02 AD92','online');`);
 const online=(await db.query("select * from service_inquiries where fulfillment_mode='online'")).rows[0];assert.equal(online.postal_code,null);assert.equal(online.address,'Online');
 }finally{await db.close();}
 console.log('PASS: Eircode normalization/validation, country authority, selected address persistence, refresh preservation, job/shift database triggers and online privacy.');
})().catch(e=>{console.error(e);process.exitCode=1});
