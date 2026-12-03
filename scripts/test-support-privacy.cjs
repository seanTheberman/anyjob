const fs = require('node:fs');
const assert = require('node:assert/strict');
const ts = require('typescript');
const source = fs.readFileSync('src/lib/support/tickets.ts', 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
const moduleUnderTest = { exports: {} };
new Function('exports', 'require', 'module', compiled)(moduleUnderTest.exports, require, moduleUnderTest);
const { mapRequesterSupportTicketRow, mapSupportTicketRow } = moduleUnderTest.exports;
const row = { id: 'test-ticket', support_ticket_messages: [
  { id: 'public', sender_role: 'admin', body: 'Public reply', internal_note: false },
  { id: 'private', sender_role: 'admin', body: 'Private note', internal_note: true },
] };
assert.equal(mapSupportTicketRow(row).messages.length, 2);
assert.deepEqual(mapRequesterSupportTicketRow(row).messages.map(m => m.id), ['public']);
assert.equal(mapRequesterSupportTicketRow({ id: 'empty' }).messages.length, 0);
assert.equal(row.support_ticket_messages.length, 2, 'Requester mapping must not mutate admin data');
const route = fs.readFileSync('src/app/api/support/tickets/route.ts', 'utf8');
assert.match(route, /\.map\(mapRequesterSupportTicketRow\)/);
assert.match(route, /private, no-store/);
console.log('Support privacy regression checks passed: requester redaction, admin preservation, no mutation, no cache.');
