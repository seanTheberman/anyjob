const fs=require('node:fs'),assert=require('node:assert/strict'),ts=require('typescript');
async function scenario(options={}) {
 const requests=[],disabled=[],filters=[];
 const db={from:table=>{const q={select:()=>q,in:(_key,ids)=>{filters.push({table,ids});return q;},eq:()=>q,update:row=>{disabled.push(row);return q;},then:resolve=>resolve(table==='user_notification_preferences'?{data:[{user_id:'out',push_notifications:false}],error:options.preferenceError}:{data:[{expo_push_token:'token1'},{expo_push_token:'token2'},{expo_push_token:'token1'}],error:options.queryError})};return q;}};
 const m={exports:{}},mocks={'server-only':{},'@/lib/supabase/admin':{createAdminSupabaseClient:()=>db}};
 new Function('exports','require','module','fetch',ts.transpileModule(fs.readFileSync('src/lib/notifications/expo-push.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(m.exports,n=>mocks[n],m,async(_url,args)=>{requests.push(JSON.parse(args.body));if(options.throws)throw Error('timeout');return{ok:!options.httpError,json:async()=>options.payload||{data:[{status:'ok'},{status:'error',details:{error:'DeviceNotRegistered'}}]}};});
 let result,error;try{result=await m.exports.sendExpoPushNotifications({userIds:options.allOut?['out']:['in','out'],title:'QA',body:'QA',broadcastId:'qa'});}catch(e){error=e;}
 return{result,error,requests,disabled,filters};
}
(async()=>{
 const ok=await scenario();assert.deepEqual(ok.result,{requested:2,delivered:1,failed:1});assert.equal(ok.disabled.length,1);assert.deepEqual(ok.filters.find(x=>x.table==='user_push_tokens').ids,['in']);assert.equal(ok.requests[0][0].channelId,'default');
 assert.deepEqual((await scenario({allOut:true})).result,{requested:0,delivered:0,failed:0});
 for(const options of [{throws:true},{httpError:true},{payload:{}},{payload:{data:[]}}]) assert.deepEqual((await scenario(options)).result,{requested:2,delivered:0,failed:2});
 assert.ok((await scenario({preferenceError:{}})).error);assert.ok((await scenario({queryError:{}})).error);
 console.log('PASS: push opt-out honored, fail-closed preferences, token dedupe, Android channel, ticket failures/missing tickets/timeouts counted, inactive device disabled. No Expo calls.');
})().catch(e=>{console.error(e);process.exitCode=1;});
