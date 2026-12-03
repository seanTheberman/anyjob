const fs=require('node:fs'),assert=require('node:assert/strict'),ts=require('typescript');
const m={exports:{}},opened=[],pushed=[];
const mocks={'expo-router':{router:{push:value=>pushed.push(value)}},'react-native':{Linking:{openURL:async value=>opened.push(value)}},'./config':{API_URL:'http://localhost:3001'}};
new Function('exports','require','module',ts.transpileModule(fs.readFileSync('anyjob-mobile/src/lib/notification-links.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(m.exports,n=>mocks[n],m);
(async()=>{
 const resolve=m.exports.resolveNotificationDestination,id='00000000-0000-4000-8000-000000000001';
 for(const [input,path] of [
  [`/dashboard/mail?conversation=${id}`,`/conversation/${id}`],[`https://www.anyjob.ie/pro/messages?conversation=${id}`,`/conversation/${id}`],
  ['/dashboard/mail?conversation=../bad','/(app)/inbox'],['/dashboard/account?tab=support','/support'],['/pro/help','/support'],
  ['/pro/profile#kyc','/provider/verification'],['/dashboard/account#kyc','/verification'],['/dashboard/reviews','/reviews'],
  [`/providers/${id}`,`/provider/${id}`],[`anyjob://requests/${id}?payment=success`,`/requests/${id}?payment=success`],
  [`http://localhost:3001/pro/jobs/${id}`,`/jobs/${id}`],['/dashboard/business','/business'],
 ])assert.deepEqual(resolve(input),{kind:'internal',href:path},input);
 for(const input of ['javascript:alert(1)','data:text/html,foo','anyjob://unknown-screen','',null])assert.equal(resolve(input),null);
 assert.equal(resolve('https://example.invalid/pro/messages').kind,'external');
 await m.exports.openNotificationDestination(`/dashboard/mail?conversation=${id}`);assert.equal(pushed[0],`/conversation/${id}`);assert.equal(opened.length,0);
 await m.exports.openNotificationDestination('invalid');assert.equal(pushed[1],'/notifications');
 console.log('PASS: exact chat conversation routing, role-specific support/verification/reviews/provider links, localhost and app schemes, invalid paths/schemes rejected.');
})().catch(error=>{console.error(error);process.exitCode=1;});
