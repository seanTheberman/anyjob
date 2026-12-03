const fs=require('node:fs');
const ts=require('typescript');
const assert=require('node:assert/strict');
const emails=[];
const m={exports:{}};
const mocks={
  '../tokens.ts':{cleanText:(value,fallback='')=>typeof value==='string'&&value.trim()?value.trim():fallback},
  './core.ts':{
    adminRecipients:async()=>[{userId:'admin',email:'admin@example.invalid'}],
    createInAppNotification:async()=>{},escapeHtml:value=>String(value),
    fullAppUrl:(_,path)=>'https://www.anyjob.ie'+path,
    sendNotificationEmail:async(_,body)=>{emails.push(body);return {queued:true};},
    emailResultCounts:results=>({queued:results.length}),
  },
};
new Function('exports','require','module',ts.transpileModule(fs.readFileSync('supabase/functions/_shared/notifications/support.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText)(m.exports,name=>mocks[name]||require(name),m);
(async()=>{
  const base={action:'support_status_changed',ticketId:'ticket',userId:'user',email:'qa@example.invalid',status:'resolved',actionPath:'/pro/help'};
  await m.exports.notifySupportTicket({}, {...base,changedAt:'2026-12-03T10:00:00Z'});
  await m.exports.notifySupportTicket({}, {...base,changedAt:'2026-12-03T11:00:00Z'});
  await m.exports.notifySupportTicket({}, {...base,changedAt:'2026-12-03T11:00:00Z'});
  assert.notEqual(emails[0].dedupeKey,emails[1].dedupeKey,'Separate transitions to the same status must notify');
  assert.equal(emails[1].dedupeKey,emails[2].dedupeKey,'Retry should deduplicate');
  assert.equal(emails[0].actionUrl,'https://www.anyjob.ie/pro/help');
  await m.exports.notifySupportTicket({}, {action:'support_ticket_reopened',ticketId:'ticket',messageId:'reply',status:'open'});
  assert.equal(emails[3].eventKey,'support.ticket_reopened');
  assert.equal(emails[3].email,'admin@example.invalid');
  console.log('PASS: repeated support status changes each have event-specific dedupe keys, retries retain keys, provider links retained and reopen delivered to admin. Mock email only.');
})().catch(error=>{console.error(error);process.exitCode=1;});
