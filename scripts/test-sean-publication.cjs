// No application accounts, external network calls, notifications or Stripe charges.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { PGlite } = require("@electric-sql/pglite");
const ts = require("typescript");
const { NextRequest } = require("next/server");
const mocks = {};
function load(file) {
  const exports = {};
  new Function(
    "exports",
    "require",
    ts.transpileModule(fs.readFileSync(file, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX,
      },
    }).outputText,
  )(exports, (k) => (k in mocks ? mocks[k] : require(k)));
  return exports;
}
const migration = (name) => fs.readFileSync("supabase/migrations/" + name + ".sql", "utf8");
const userId = "11111111-1111-4111-8111-111111111111";
const pickup = "6085329f-8a94-40f8-814a-1d7dc5b66f6c";
const delivery = "8b045129-0816-41a8-bfc8-6d4f38399917";
const { documentSides } = load("src/lib/kyc/document-sides.ts");
const id = (title) => ({ image_type: "id_document", title });
assert.equal(documentSides([id("ID back")]).front, undefined);
assert.equal(documentSides([id("ID front"), id("ID front")]).back, undefined);
assert.equal(documentSides([id("ID front"), id("ID back")]).back.title, "ID back");
assert.equal(documentSides([id("one"), id("two")]).back.title, "two");
async function verifyChecklist() {
  // syncKycUpload writes one legacy URL for either side. It cannot count twice.
  const buyer = { kyc_status: "submitted", id_document_url: "legacy", selfie_video_url: "selfie" };
  let unavailable;
  const rows = { buyers: [buyer], user_images: [] };
  const client = {
    auth: { getUser: async () => ({ data: { user: { id: userId } } }) },
    from(table) {
      const q = {
        select: () => q,
        eq: () => q,
        in: () => q,
        order: () => q,
        maybeSingle: async () => ({ error: table === unavailable, data: rows[table]?.[0] }),
        then: (res, rej) => Promise.resolve({ error: table === unavailable, data: rows[table] || [] }).then(res, rej),
      };
      return q;
    },
  };
  Object.assign(mocks, {
    "./document-sides": { documentSides },
    "server-only": {},
    "@/lib/kyc/document-sides": { documentSides },
    "@/lib/notifications/email-functions": {},
    "@/lib/supabase/server": { createServerSupabaseClient: async () => client },
    "@/lib/supabase/admin": { createAdminSupabaseClient: () => client },
  });
  const kyc = load("src/lib/kyc/buyer-kyc.ts");
  mocks["@/lib/kyc/buyer-kyc"] = kyc;
  const { GET } = load("src/app/api/mobile/verification/route.ts");
  for (const [files, front, back] of [
    [[], true, false],
    [[id("ID back")], false, true],
    [[id("ID front"), id("ID front")], true, false],
    [[id("ID front"), { ...id("ID"), description: "back side" }], true, true],
  ]) {
    rows.user_images = files;
    const { verification } = await (await GET()).json();
    assert.equal(verification.idFrontUploaded, front);
    assert.equal(verification.idBackUploaded, back);
    assert.equal(verification.approved, false);
    assert.equal((await kyc.getBuyerKycStatus(client, userId)).isComplete, front && back);
  }
  rows.eloo_profiles = [{is_verified:true}];
  buyer.kyc_status = "rejected";
  assert.equal((await (await GET()).json()).verification.approved, false);
  assert.equal((await kyc.getBuyerKycStatus(client, userId)).isComplete, false);
  unavailable = "eloo_profiles";
  await assert.rejects(kyc.getBuyerKycStatus(client, userId), /unavailable/);
  assert.equal((await GET()).status,503);
  unavailable = undefined;
  buyer.kyc_status = "approved";
  assert.equal((await (await GET()).json()).verification.approved, true);
  const provider = load("src/app/api/provider/verification/route.ts");
  rows.sellers = [{ status:"pending", selfie_video_url:"fixture", insurance_status:"approved",
    email_verified:true, phone_verified:true, id_document_url:"fixture" }];
  const complete = async () => (await (await provider.GET()).json()).verification.kycComplete;
  assert.equal(await complete(),true);
  rows.sellers[0].status = "rejected";
  assert.equal(await complete(),false);
  rows.sellers[0].status = "pending";
  rows.user_images = [id("front"),id("front")];
  assert.equal(await complete(),false);
  unavailable = "user_images";
  assert.equal((await provider.GET()).status,503);
  assert.equal((await GET()).status,503);
}
const questions = load("src/lib/questionnaire/questions.ts");
assert.equal(
  fs.readFileSync("src/lib/questionnaire/questions.ts", "utf8"),
  fs.readFileSync("anyjob-mobile/src/lib/service-questions.ts", "utf8"),
);
const seed = require("../src/lib/questionnaire/service-catalogue.json");
mocks["../questionnaire/catalogue"] = { CATEGORIES: seed.categories, SUBCATEGORIES: seed.subcategories };
mocks["../questionnaire/questions"] = questions;
const model = load("src/lib/service-catalogue/model.ts");
const originalFlag = process.env.ANYJOB_AUTO_PUBLISH_VERIFIED;
(async () => {
  await verifyChecklist();
  const db = new PGlite();
  try {
    await db.exec(`create schema private;create schema auth;create role anon;create role authenticated;create role service_role;
 create function auth.role() returns text language sql as $$select current_setting('request.jwt.claim.role',true)$$;
 set request.jwt.claim.role='service_role';
 create table auth.users(id uuid,email_confirmed_at timestamptz,deleted_at timestamptz,banned_until timestamptz);
 create table buyers(id uuid,kyc_status text,is_active boolean);
 create table eloo_profiles(id uuid,role text,is_active boolean,kyc_status text);
 create table user_profiles(id uuid,role text,is_active boolean);
 create table sellers(id uuid,status text);
 create table admin_user_flags(user_id uuid,status text,risk_override text);
 create table user_images(inquiry_id uuid);
 create table user_market_locations(user_id uuid,country_code text,country_name text,region text,city text,postal_code text,coarse_latitude numeric,coarse_longitude numeric,accuracy_meters int,verified_at timestamptz);
 create table service_questions(id uuid,category_slug text,question_key text,label text,field_type text,placeholder text,required boolean);
 create type inquiry_status as enum ('pending','submitted','rejected');
 create table service_inquiries(id uuid primary key default gen_random_uuid(),user_id uuid,admin_posted bool,anyjob_select bool,admin_posted_by uuid,country_code text,country text,city text,region text,postal_code text,address text,latitude numeric,longitude numeric,coarse_location_label text,coarse_latitude numeric,coarse_longitude numeric,location_accuracy_meters int,location_verified_at timestamptz,
   status inquiry_status,request_visibility text,target_provider_id uuid,provider_decision_status text,preferred_date date,job_description text);
 insert into auth.users values('${userId}',now(),null,null);
 insert into buyers values('${userId}','approved',true);
 insert into user_profiles values('${userId}','buyer',true);
 insert into eloo_profiles values('${userId}','buyer',true,'approved');
 insert into user_market_locations(user_id,country_code,country_name,city,verified_at) values('${userId}','IE','Ireland','Dublin',now());
 insert into service_questions values('${pickup}','demenagement','pickup_floor','Pickup floor','number',null,true),
 ('${delivery}','demenagement','delivery_floor','Delivery floor','number',null,true),
 (gen_random_uuid(),'demenagement','items','Number of items','number',null,false);`);
    await db.exec(migration("20261213091000_service_question_configuration"));
    const old = (await db.query("select * from service_questions")).rows;
    const answers = { [pickup]: "Ground floor", [delivery]: "2B" };
    assert.equal(questions.validateAnswers(old, answers).error, null);
    assert.equal(questions.validateAnswers(old, { ...answers, [pickup]: 0 }).snapshot[0].answer, "0");
    assert.ok(questions.validateAnswers(old, { ...answers, [old[2].id]: "test" }).error);
    for (const file of ["20261223100000_moving_floor_text", "20261223101000_verified_job_publication"]) {
      await db.exec(migration(file));
      await db.exec(migration(file));
    }
    assert.equal(
      (await db.query("select count(*)::int as n from service_questions where field_type='text'")).rows[0].n,
      2,
    );
    let alerts = [],
      settings = true,
      failSettings = false;
    await db.exec(`
      create table notification_dispatch_events(id uuid primary key default gen_random_uuid(),action text,payload jsonb);
      create table eloo_conversations(id uuid default gen_random_uuid(),client_id uuid,provider_id uuid,inquiry_id uuid,bid_id uuid,is_active boolean,last_message_at timestamptz);
      create table eloo_messages(conversation_id uuid,sender_id uuid,content text,attachments jsonb);
    `);
    await db.exec(migration("20261230100000_atomic_request_submission"));
    const admin = {
      async rpc(name,{p_job,p_key,p_hash,p_alert,p_message,p_provider}) {
        assert.equal(name,"submit_market_request");
        const job = Object.fromEntries(Object.entries(p_job).filter(([k])=>
          ["user_id","request_visibility","status","auto_published","provider_decision_status","preferred_date","job_description","service_answers","target_provider_id"].includes(k)));
        try {
          const {rows} = await db.query("select submit_market_request($1,$2,$3,$4,$5,$6) as result",
            [job,p_key,p_hash,p_alert,p_message,p_provider]);
          if (rows[0].result.dispatchId) alerts.push((await db.query("select payload from notification_dispatch_events where id=$1",[rows[0].result.dispatchId])).rows[0].payload);
          return {data:rows[0].result};
        } catch (error) { return {error}; }
      },
      from() {
        const q={select:()=>q,eq:()=>q,maybeSingle:async()=>({data:{}}),order:async()=>({data:old})};
        return q;
      },
    };
    const location = { city: "Dublin", countryCode: "IE", country: "Ireland" };
    Object.assign(mocks, {
      "@/lib/service-catalogue/server": { readServiceCatalogue: async () => model.bundledCatalogue },
      "@/lib/service-catalogue/model": model,
      "@/lib/questionnaire/questions": questions,
      "@/lib/safety/job-publication": load("src/lib/safety/job-publication.ts"),
      "@/lib/settings/marketplace-runtime-server": {
        getMarketplaceRuntimeSettings: async () => {
          if (failSettings) throw Error();
          return { providerJobAlertsEnabled: settings };
        },
      },
      "@/lib/supabase/server": {
        createServerSupabaseClient: async () => ({
          auth: {
            getUser: async () => ({ data: { user: { id: userId, email_confirmed_at: "confirmed" } } }),
          },
        }),
      },
      "@/lib/supabase/admin": { createAdminSupabaseClient: () => admin },
      "@/lib/location/market-location": {
        addressForMarket: () => location,
        reviewMarketLocationForUser: () => null,
        verifyMarketLocationToken: () => location,
        persistUserMarketLocation: async () => {},
        MarketLocationError: class extends Error {},
      },
      "@/lib/notifications/email-functions": { wakeNotification: () => {} },
      "@/lib/private-requests": {},
      "@/lib/safety/blocks": {},
    });
    const { POST } = load("src/app/api/mobile/requests/route.ts");
    async function post(change = {}, status = "pending", expected=201) {
      const body = {
        category: "demenagement",
        subcategory: "aide-demenagement",
        serviceType: "emergency",
        urgency: "asap",
        title: "Moving needed",
        description: "Move two armchairs today",
        preferredDate: "2099-05-01",
        address: "Private location",
        durationHours: 2,
        budgetRange: "50-100",
        questionnaire_version: 1,
        service_answers: answers,
        work_image_count: 0,
        ...change,
      };
      const res = await POST(
        new NextRequest("http://localhost/api/mobile/requests", {
          method: "POST",
          body: JSON.stringify(body),
        }),
      );
      const json = await res.json();
      assert.equal(res.status, expected, JSON.stringify(json));
      if(expected>=400) return;
      assert.equal(json.inquiry.status, status, JSON.stringify(change));
      return json.inquiry;
    }
    process.env.ANYJOB_AUTO_PUBLISH_VERIFIED = "false";
    await post({ auto_published: true, status: "submitted" });
    process.env.ANYJOB_AUTO_PUBLISH_VERIFIED = "true";
    const bodyKey = {submission_key:"example-submission-0001"};
    const job = await post(bodyKey, "submitted");
    assert.equal((await post(bodyKey,"submitted",200)).id,job.id);
    await post({...bodyKey,title:"A changed submission"},"submitted",409);
    assert.equal((await db.query("select count(*)::int n from job_submission_receipts")).rows[0].n,1);
    await db.exec("alter table notification_dispatch_events add constraint mock_failure check(false) not valid");
    await post({submission_key:"failure-submission-0002"},"submitted",503);
    assert.equal((await db.query("select count(*)::int n from service_inquiries")).rows[0].n,2);
    await db.exec("alter table notification_dispatch_events drop constraint mock_failure");
    assert.equal(alerts[0].action, "job_marked_live");
    assert.equal(alerts[0].jobId, job.id);
    assert.deepEqual(job.service_answers, []);
    const stored = (
      await db.query("select answers from inquiry_service_answers where inquiry_id=$1", [job.id])
    ).rows[0].answers;
    assert.deepEqual(
      stored.map((a) => a.answer),
      ["Ground floor", "2B"],
    );
    const { ServiceAnswers } = load("src/components/shared/ServiceAnswers.tsx");
    const display = require("react-dom/server").renderToStaticMarkup(
      require("react").createElement(ServiceAnswers, { answers: stored }),
    );
    assert.match(display, /Pickup floor.*Ground floor.*Delivery floor.*2B/);
    await assert.rejects(db.query("insert into user_images values($1)", [job.id]), /require review/);
    for (const change of [
      { work_image_count: 1 },
      { work_image_count: undefined },
      { questionnaire_version: undefined },
      { description: "Please contact me on 085 1234567" },
      { title: "Email x@example.com" },
      { custom_tags: ["hidden"] },
      { description: "There is a gas leak here" },
      { preferredDate: "2020-02-01" },
    ])
      await post(change);
    for (const [bad, reset] of [
      ["update buyers set kyc_status='submitted'", "update buyers set kyc_status='approved'"],
      ["update eloo_profiles set kyc_status='rejected'", "update eloo_profiles set kyc_status='approved'"],
      ["update user_profiles set is_active=false", "update user_profiles set is_active=true"],
      ["update buyers set is_active=false", "update buyers set is_active=true"],
      [
        "update auth.users set banned_until=now()+interval '1 day'",
        "update auth.users set banned_until=null",
      ],
      ["update auth.users set email_confirmed_at=null", "update auth.users set email_confirmed_at=now()"],
      [`insert into admin_user_flags values('${userId}','blocked',null)`, "delete from admin_user_flags"],
      [
        `insert into admin_user_flags values('${userId}','watchlisted','Medium')`,
        "delete from admin_user_flags",
      ],
      [
        "update user_market_locations set verified_at=null",
        "update user_market_locations set verified_at=now()",
      ],
    ]) {
      await db.exec(bad);
      await post();
      await db.exec(reset);
    }
    failSettings = true;
    await post();
    failSettings = false;
    settings = false;
    await post({ serviceType: "one_time", urgency: "flexible" }, "submitted");
    assert.equal(alerts.length, 1);
    // The production schema keeps the required active flag on user_profiles only.
    await db.exec("alter table buyers drop column is_active; alter table eloo_profiles drop column is_active");
    await post({}, "submitted");
    await db.exec("update user_profiles set is_active=false");
    await post();
    await db.exec("update user_profiles set is_active=null");
    await post();
    await db.exec("delete from user_profiles");
    await post();
    await db.exec(`insert into user_profiles values('${userId}','buyer',true)`);
    await db.exec("alter table user_profiles rename column is_active to missing_status");
    await post();
    await db.exec("set request.jwt.claim.role='authenticated'");
    await assert.rejects(
      db.query("update service_inquiries set job_description='Contact me' where id=$1", [job.id]),
      /job API/,
    );
    await assert.rejects(
      db.query("insert into service_inquiries(user_id,auto_published,status) values($1,true,'pending')", [
        userId,
      ]),
      /job API/,
    );
    console.log(
      "PASS: real request handler with isolated PostgreSQL, publication and holds, alerts, floor snapshots, identity sides, write guards.",
    );
  } finally {
    await db.close();
    if (originalFlag === undefined) delete process.env.ANYJOB_AUTO_PUBLISH_VERIFIED;
    else process.env.ANYJOB_AUTO_PUBLISH_VERIFIED = originalFlag;
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
