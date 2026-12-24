const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const stored = new Map([['private_setting', 'never public']]);
const readBatchSizes = [];
let admin = false;
const db = {
  from(table) {
    assert.equal(table, 'admin_settings');
    return {
      async upsert(rows) {
        rows.forEach(row => stored.set(row.key, row.value));
        return { error: null };
      },
      select() {
        return { async in(_, keys) {
          readBatchSizes.push(keys.length);
          return { data: keys.filter(k => stored.has(k)).map(key => ({key, value: stored.get(key)})) };
        }};
      },
    };
  },
};
const mocks = {
  'server-only': {},
  '@/lib/supabase/admin': { createAdminSupabaseClient: () => db },
  '@/lib/auth/admin-api': {
    getAdminApiUser: async () => admin ? {id: 'admin'} : null,
    adminForbidden: () => new Response(null, {status: 403}),
    logAdminAction: async () => {},
  },
};
function load(file) {
  const output = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022},
  }).outputText;
  const result = {};
  new Function('exports', 'require', output)(result, key => {
    if (Object.hasOwn(mocks, key)) return mocks[key];
    if (key.startsWith('@/')) return load('src/' + key.slice(2) + '.ts');
    if (key.startsWith('.')) return load(path.resolve(path.dirname(file), key + '.ts'));
    return require(key);
  });
  return result;
}

(async () => {
  const { POST } = load('src/app/api/admin/settings/route.ts');
  const { GET } = load('src/app/api/public/footer/route.ts');
  const { getCmsPolicyDocument } = load('src/lib/cms/policy-content.ts');
  const post = settings => POST(new Request('http://localhost', {
    method: 'POST', body: JSON.stringify({settings: Object.entries(settings).map(([key, value]) => ({key, value}))}),
  }));
  const updates = {
    footer_social_instagram: 'https://www.instagram.com/example',
    footer_social_facebook: '',
    cms_policy_privacy_policy_page_title: 'Privacy statement',
    cms_policy_privacy_policy_1_introduction_heading: 'Your data',
    cms_policy_privacy_policy_1_introduction: 'New paragraphs',
    cms_policy_privacy_policy_updated_label: 'Updated in December',
  };
  assert.equal((await post(updates)).status, 403);
  admin = true;
  for (const value of ['javascript:alert(1)', 'https://facebook.com.example.org/', 'https://user@facebook.com/']) {
    assert.equal((await post({footer_social_facebook:value})).status, 400);
  }
  assert.equal((await post({cms_policy_privacy_policy_1_introduction: ' '})).status, 400);
  assert.equal(stored.size, 1);
  assert.equal((await post(updates)).status, 200);
  const footer = await (await GET()).json();
  assert.ok(!JSON.stringify(footer).includes('never public'));
  assert.equal(footer.social.find(x => x.label === 'Instagram').href, updates.footer_social_instagram);
  assert.ok(!footer.social.some(x => x.label === 'Facebook'));
  const policy = await getCmsPolicyDocument('privacy-policy');
  assert.ok(readBatchSizes.every(size => size <= 40));
  assert.ok(readBatchSizes.length >= 2);
  assert.equal(policy.title, 'Privacy statement');
  assert.equal(footer.policies.find(x => x.href === policy.path).label, policy.title);
  assert.equal(policy.blocks[0].title, 'Your data');
  assert.equal(policy.blocks[0].body, 'New paragraphs');
  assert.equal(policy.updatedLabel, 'Updated in December');
  assert.equal((await getCmsPolicyDocument('terms-of-use')).title, 'Terms and Conditions');
  assert.equal((await getCmsPolicyDocument('cookie-policy')).title, 'Cookie Policy');
  assert.equal((await getCmsPolicyDocument('fee-policy')).title, 'Fees and Payment Policy');
  console.log('PASS: admin-only edits, unsafe URL and blank policy rejection, footer privacy, policy publication and defaults.');
})().catch(error => { console.error(error); process.exitCode = 1; });
