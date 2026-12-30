const fs = require('node:fs');
const assert = require('node:assert/strict');
const ts = require('typescript');
const { NextRequest } = require('next/server');
async function run(route, secret, authorization, ok = true, counts = {processed:1,sent:1,failed:0,skipped:0}) {
  const calls = [];
  const module = { exports: {} };
  const mocks = { '@/lib/payments/notification-outbox': { dispatchPaymentNotifications: async () => { calls.push({ action: 'payment_events' }); return { processed: 1, pending: ok ? 0 : 1 }; } }, '@/lib/notifications/email-functions': { dispatchNotificationEvents: async () => { calls.push({action: 'notification_events'}); return { processed: 1, pending: ok ? 0 : 1 }; }, notifyJobEvent: async input => { calls.push(input); return { ok, body: counts, error: ok ? undefined : 'QA simulated failure' }; } } };
  new Function('exports', 'require', 'module', 'process', ts.transpileModule(fs.readFileSync(`src/app/api/cron/${route}/route.ts`, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText)(module.exports, name => name in mocks ? mocks[name] : require(name), module, { env: { CRON_SECRET: secret } });
  const response = await module.exports.GET(new NextRequest(`http://localhost/api/cron/${route}`, { headers: authorization ? { authorization } : {} }));
  return { status: response.status, calls };
}
(async () => {
  for (const route of ['email-engagement', 'job-reminders', 'unread-alerts', 'payment-notifications']) {
    for (const auth of [undefined, 'Bearer undefined', 'Bearer anything']) {
      const result = await run(route, undefined, auth); assert.equal(result.status, 503); assert.equal(result.calls.length, 0);
    }
    for (const auth of [undefined, 'Bearer incorrect']) {
      const result = await run(route, 'qa-secret', auth); assert.equal(result.status, 401); assert.equal(result.calls.length, 0);
    }
    const result = await run(route, 'qa-secret', 'Bearer qa-secret'); assert.equal(result.status, 200); assert.equal(result.calls.length, route === 'unread-alerts' ? 1 : route === 'payment-notifications' ? 3 : 2);
    assert.equal((await run(route, 'qa-secret', 'Bearer qa-secret', false)).status, 502);
  }
  for (const counts of [{}, {processed:1,sent:0,failed:1,skipped:0}, {processed:2,sent:1,failed:0,skipped:0}]) {
    assert.equal((await run('payment-notifications','qa-secret','Bearer qa-secret',true,counts)).status,502);
  }
  console.log('PASS: missing cron secret fails closed, incorrect/missing credentials denied before any jobs or email, authorized invocation works, worker failures return 502. Mocked transport only.');
})().catch(error => { console.error(error); process.exitCode = 1; });
