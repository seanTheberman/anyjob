const fs = require('node:fs');
const assert = require('node:assert/strict');
const ts = require('typescript');
function load(path, mocks = {}) {
  const m = { exports: {} };
  new Function('exports','require','module',ts.transpileModule(fs.readFileSync(path,'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText)(m.exports, n => n in mocks ? mocks[n] : require(n), m);
  return m.exports;
}
process.env.CLOUDINARY_API_SECRET = 'local-unit-test-not-a-real-secret';
process.env.CLOUDINARY_API_KEY = 'local-test';
process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME = 'local-test';
const conversationId = '11111111-1111-4111-8111-111111111111';
const senderId = '22222222-2222-4222-8222-222222222222';
const messageId = '33333333-3333-4333-8333-333333333333';
const shared = load('src/lib/chat/attachments.ts');
let blocked = false, user = { id: senderId }, conversation, bid, message, uploaded = [], downloaded = [];
const db = {
  auth: { getUser: async () => ({ data: { user } }) },
  from: table => {
    const q = { select: () => q, eq: () => q, or: () => q, maybeSingle: async () => ({ data: table === 'eloo_conversations' ? conversation : table === 'bids' ? bid : message }) };
    return q;
  },
};
const cloud = { config: () => {}, uploader: { upload_stream: (options, callback) => ({ end: bytes => { uploaded.push({ options, bytes }); callback(null, { public_id: options.public_id }); } }) },
  utils: { private_download_url: (id, format, options) => { downloaded.push({ id, format, options }); return 'https://cloudinary.example.invalid/private'; } } };
const server = load('src/lib/chat/attachment-server.ts', {
  './attachments': shared, cloudinary: { v2: cloud },
  '@/lib/safety/blocks': { usersHaveBlockedEachOther: async () => blocked },
});
const route = load('src/app/api/chat/attachments/route.ts', {
  '@/lib/supabase/server': { createServerSupabaseClient: async () => db },
  '@/lib/chat/attachments': shared, '@/lib/chat/attachment-server': server,
});
const { NextRequest } = require('next/server');
const pdf = Buffer.from('%PDF-1.4\nQA only');
function requestUpload(bytes = pdf, type = 'application/pdf', name = 'qa.pdf') {
  const form = new FormData(); form.set('file', new File([bytes], name, { type }));
  return new NextRequest(`http://localhost/api/chat/attachments?conversation_id=${conversationId}`, { method: 'POST', body: form });
}
async function statusUpload(status, ...args) { const response = await route.POST(requestUpload(...args)); assert.equal(response.status, status, await response.clone().text()); return response; }
(async () => {
  conversation = { client_id: senderId, provider_id: 'other', is_active: true };
  user = null; await statusUpload(401); user = { id: senderId };
  conversation = null; await statusUpload(404);
  conversation = { client_id: 'outsider', provider_id: 'other', is_active: true }; await statusUpload(404);
  conversation.client_id = senderId;
  blocked = true; await statusUpload(403); blocked = false;
  conversation.is_active = false; await statusUpload(403); conversation.is_active = true;
  conversation.bid_id = 'bid'; bid = { status: 'pending' }; await statusUpload(403);
  bid.status = 'accepted';
  await statusUpload(400, Buffer.from('<script>bad</script>'), 'image/png');
  await statusUpload(400, pdf, 'image/svg+xml');
  await statusUpload(400, Buffer.alloc(shared.CHAT_FILE_LIMIT + 1), 'application/pdf');
  assert.equal(uploaded.length, 0);
  const response = await statusUpload(201);
  const { attachment } = await response.json();
  assert.equal(uploaded[0].options.type, 'authenticated'); assert.equal(uploaded[0].options.resource_type, 'raw');
  assert.equal(uploaded[0].options.overwrite, false); assert.equal(attachment.url, undefined);
  assert.deepEqual(server.verifiedChatAttachments([attachment], conversationId, senderId), [attachment]);
  for (const change of [{ publicId: 'https://evil.example/file' }, { name: 'changed.pdf' }, { size: 999 }, { receipt: 'a'.repeat(64) }]) {
    assert.throws(() => server.verifiedChatAttachments([{ ...attachment, ...change }], conversationId, senderId), server.ChatFileError);
  }
  assert.throws(() => server.verifiedChatAttachments([attachment], conversationId, 'different-sender'), server.ChatFileError);
  assert.throws(() => server.verifiedChatAttachments([attachment], messageId, senderId), server.ChatFileError);
  assert.throws(() => server.verifiedChatAttachments([attachment, attachment], conversationId, senderId), server.ChatFileError);
  message = { conversation_id: conversationId, sender_id: senderId, attachments: [attachment] };
  const download = () => route.GET(new NextRequest(`http://localhost/api/chat/attachments?message_id=${messageId}`));
  const originalFetch = global.fetch;
  global.fetch = async url => { assert.equal(url, 'https://cloudinary.example.invalid/private'); return new Response(pdf); };
  try {
    blocked = true; assert.equal((await download()).status, 403); blocked = false;
    user = null; assert.equal((await download()).status, 401); user = { id: senderId };
    const result = await download(); assert.equal(result.status, 200); assert.equal(result.headers.get('cache-control'), 'private, no-store');
    assert.match(result.headers.get('content-disposition'), /attachment;.*qa.pdf/);
    assert.equal(result.headers.get('content-type'), 'application/octet-stream');
    assert.deepEqual(Buffer.from(await result.arrayBuffer()), pdf);
    assert.equal(downloaded.length, 1); assert.equal(downloaded[0].options.type, 'authenticated');
    assert.ok(downloaded[0].options.expires_at <= Date.now() / 1000 + 60);
    message.attachments[0].name = 'tampered'; assert.equal((await download()).status, 400);
  } finally { global.fetch = originalFetch; }
  assert.equal(server.chatFileFormat(Buffer.from([137,80,78,71,13,10,26,10]), 'image/png'), 'png');
  assert.equal(server.chatFileFormat(Buffer.from([255,216,255]), 'image/jpeg'), 'jpg');
  assert.equal(server.chatFileFormat(Buffer.from('RIFF0000WEBP'), 'image/webp'), 'webp');
  console.log('PASS: private chat file upload/download auth, membership, blocks, inactive/locked gates, size/type signatures, authenticated storage, bound tamper-proof receipts, expiring server-only URL and no-store download. Storage and DB mocked; no live upload.');
})().catch(error => { console.error(error); process.exitCode = 1; });
