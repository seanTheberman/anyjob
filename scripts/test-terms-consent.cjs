// Isolated tests only: no network, real accounts, posts, quotes, or emails.
const fs = require('node:fs');
const assert = require('node:assert/strict');
const ts = require('typescript');
const { PGlite } = require('@electric-sql/pglite');

function load(file, mocks = {}) {
  const module = { exports: {} };
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  new Function('exports', 'require', 'module', code)(module.exports, name => {
    if (name in mocks) return mocks[name];
    if (name.startsWith('@/')) throw new Error(`Unexpected dependency: ${name}`);
    return require(name);
  }, module);
  return module.exports;
}

async function quotes() {
  const terms = load('src/lib/legal/provider-terms.ts');
  let databaseCalls = 0;
  const moduleSource = fs.readFileSync('src/app/api/bids/route.ts', 'utf8');
  const mocks = Object.fromEntries([...moduleSource.matchAll(/from "(@\/[^\"]+)"/g)].map(match => [match[1], {}]));
  mocks['@/lib/legal/provider-terms'] = terms;
  mocks['@/lib/supabase/server'] = { createServerSupabaseClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'provider' } } }) },
    from() { databaseCalls++; throw new Error('Unexpected database access'); },
  }) };
  mocks['@/lib/supabase/admin'] = { createAdminSupabaseClient() { databaseCalls++; throw new Error('Unexpected admin access'); } };
  const route = load('src/app/api/bids/route.ts', mocks);
  for (const [consent, status] of [
    [{}, 400], [{ terms_accepted: false }, 400], [{ terms_accepted: 'true' }, 400],
    [{ terms_accepted: true }, 409], [{ terms_accepted: true, terms_version: 'provider_quote_terms_v1' }, 409],
  ]) {
    const response = await route.POST(new Request('http://localhost/api/bids', { method: 'POST', body: JSON.stringify({ inquiry_id: 'job', amount: 50, ...consent }) }));
    assert.equal(response.status, status);
    assert.match((await response.json()).error, /terms/i);
  }
  for (const amount of ['NaN', 'Infinity', -1]) {
    const response = await route.POST(new Request('http://localhost/api/bids', { method: 'POST', body: JSON.stringify({ inquiry_id:'job', amount, terms_accepted:true, terms_version:terms.PROVIDER_QUOTE_TERMS_VERSION }) }));
    assert.equal(response.status,400);
  }
  assert.equal(databaseCalls, 0);
  assert.equal(terms.PROVIDER_QUOTE_TERMS_PATH, '/terms-of-use');
  const mobile = fs.readFileSync('anyjob-mobile/src/app/jobs/[id].tsx', 'utf8');
  assert.ok(mobile.includes(`"${terms.PROVIDER_QUOTE_TERMS_VERSION}"`), 'Mobile quote terms version must match the API');
  const jobTerms = load('src/lib/legal/job-posting-terms.ts');
  const mobileTerms = load('anyjob-mobile/src/lib/legal/job-posting-terms.ts');
  assert.equal(mobileTerms.JOB_POSTING_TERMS_VERSION, jobTerms.JOB_POSTING_TERMS_VERSION);
  assert.equal(mobileTerms.JOB_POSTING_TERMS_PATH, jobTerms.JOB_POSTING_TERMS_PATH);
}

async function acceptedQuote({ acceptanceFails = false } = {}) {
  const terms = load('src/lib/legal/provider-terms.ts');
  const writes = [];
  const notifications = [];
  const mocks = Object.fromEntries([...fs.readFileSync('src/app/api/bids/route.ts', 'utf8').matchAll(/from "(@\/[^\"]+)"/g)].map(match => [match[1], {}]));
  const admin = { from(table) {
    let values;
    const q = {
      insert(row) { values=row; writes.push({table,action:'insert',row}); return q; },
      delete() { writes.push({table,action:'delete'}); return q; },
      select() {return q;}, eq() {return q;},
      then(resolve) { return Promise.resolve({data:null,error:null}).then(resolve); },
      async single() {
        if(table==='provider_terms_acceptances' && acceptanceFails) return {data:null,error:{code:'ERROR'}};
        return {data:{id:table==='bids'?'bid':'acceptance',...values},error:null};
      },
    };return q;
  }};
  mocks['@/lib/legal/provider-terms']=terms;
  mocks['@/lib/supabase/admin']={createAdminSupabaseClient:()=>admin};
  mocks['@/lib/supabase/server']={createServerSupabaseClient:async()=>({
    auth:{getUser:async()=>({data:{user:{id:'provider',email:'provider@example.invalid'}}})},
    from(table) {
      const q={select:()=>q,eq:()=>q,maybeSingle:async()=>({data:null}),single:async()=>({data:table==='service_inquiries'?{id:'job',user_id:'buyer',status:'approved',request_visibility:'public'}:{id:'provider',email:'provider@example.invalid'}})};
      return q;
    },
  })};
  mocks['@/lib/location/market-location']={viewerCountryCode:async()=> 'IE'};
  mocks['@/lib/anyjob-select']={isAnyJobSelectInquiry:()=>false};
  mocks['@/lib/settings/marketplace-runtime-server']={getMarketplaceRuntimeSettings:async()=>({buyerKycRequiredBeforeProviderQuotes:false,providerKycRequiredBeforeQuoting:false})};
  mocks['@/lib/plans/provider-plan-server']={getProviderApplicationEntitlement:async()=>({allowed:true})};
  mocks['@/lib/notifications/email-functions']={notifyJobEvent:async event=>{notifications.push(event);return {ok:true};}};
  mocks['@/lib/booking-token']={formatMoney:amount=>`€${amount}`};
  const route=load('src/app/api/bids/route.ts',mocks);
  const response=await route.POST(new Request('http://localhost/api/bids',{method:'POST',body:JSON.stringify({inquiry_id:'job',amount:50,terms_accepted:true,terms_version:terms.PROVIDER_QUOTE_TERMS_VERSION})}));
  assert.equal(response.status,acceptanceFails?500:201);
  assert.equal(writes[0].table,'bids');
  assert.equal(writes[0].row.provider_id,'provider');
  assert.equal(writes[1].table,'provider_terms_acceptances');
  assert.equal(writes[1].row.terms_url,'/terms-of-use');
  assert.equal(writes[1].row.terms_version,terms.PROVIDER_QUOTE_TERMS_VERSION);
  assert.ok(Number.isFinite(Date.parse(writes[1].row.accepted_at)));
  if(acceptanceFails) {
    assert.deepEqual(writes[2],{table:'bids',action:'delete'});
    assert.equal(notifications.length,0);
  }
}

async function database() {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create table service_inquiries(id integer primary key, job_description text);
      create table business_work_posts(id integer primary key, description text);
      create table bids(id integer primary key, amount numeric);
      create table provider_terms_acceptances(id integer primary key, terms_version text default 'provider_quote_terms_v1', terms_url text default '/pricing#terms');
      insert into service_inquiries values(1,'Historical request');
      insert into business_work_posts values(1,'Historical shift');
      insert into provider_terms_acceptances(id) values(1);
      grant usage on schema public to anon,authenticated,service_role;
      grant all on all tables in schema public to anon,authenticated,service_role;
    `);
    const migration = fs.readFileSync('supabase/migrations/20261209120000_job_posting_terms_acceptance.sql', 'utf8');
    await db.exec(migration);
    await db.exec(migration);
    for (const table of ['service_inquiries', 'business_work_posts']) {
      assert.equal((await db.query(`select terms_accepted_at from ${table} where id=1`)).rows[0].terms_accepted_at, null);
      await db.exec(`set role service_role; insert into ${table}(id,terms_accepted_at,terms_version,terms_url) values(2,now(),'job_posting_terms_v1','/terms-of-use'); reset role;`);
      for (const role of ['anon', 'authenticated']) {
        await db.exec(`set role ${role}`);
        await assert.rejects(() => db.exec(`insert into ${table}(id) values(3)`), e => e.code === '42501');
        for (const field of ["terms_accepted_at=terms_accepted_at + interval '1 day'", "terms_version='forged'", "terms_url='/other'"]) {
          await assert.rejects(() => db.exec(`update ${table} set ${field} where id=2`), e => e.code === '42501');
        }
        await db.exec('reset role');
      }
      const description = table === 'service_inquiries' ? 'job_description' : 'description';
      await db.exec(`set role authenticated; update ${table} set ${description}='Updated description' where id=2; reset role;`);
    }
    await db.exec('set role authenticated');
    await assert.rejects(() => db.exec('insert into bids values(1,50)'), e => e.code === '42501');
    await db.exec('reset role; set role service_role; insert into bids values(1,50); reset role;');
    assert.equal((await db.query('select terms_version from provider_terms_acceptances where id=1')).rows[0].terms_version, 'provider_quote_terms_v1');
    await db.exec('insert into provider_terms_acceptances(id) values(2)');
    assert.equal((await db.query('select terms_url from provider_terms_acceptances where id=2')).rows[0].terms_url, '/terms-of-use');
  } finally { await db.close(); }
}
(async () => {
  await quotes();
  await acceptedQuote();
  await acceptedQuote({acceptanceFails:true});
  await database();
  console.log('PASS: quote API rejects absent/false/string consent and stale versions before database access; web/app versions match; migration preserves history, blocks direct inserts and acceptance edits, allows trusted posting and ordinary edits.');
})().catch(error => { console.error(error); process.exitCode = 1; });
