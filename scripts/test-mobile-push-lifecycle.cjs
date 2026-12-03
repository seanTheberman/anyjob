const fs=require('node:fs'),assert=require('node:assert/strict'),ts=require('typescript');
const source=ts.transpileModule(fs.readFileSync('anyjob-mobile/src/providers/push-notification-provider.tsx','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.React}}).outputText;
async function scenario(loading){
 const effects=[],order=[],opened=[];let responseListener,resume,removed=0;
 const response={notification:{request:{identifier:'same',content:{data:{actionUrl:'/dashboard/mail?conversation=qa'}}}}};
 const notifications={setNotificationHandler:()=>{},addNotificationResponseReceivedListener:fn=>{responseListener=fn;return{remove:()=>removed++};},getLastNotificationResponseAsync:async()=>response,clearLastNotificationResponseAsync:async()=>order.push('clear'),
 setNotificationChannelAsync:async()=>order.push('channel'),AndroidImportance:{DEFAULT:3},getPermissionsAsync:async()=>{order.push('permission');return{status:'granted'};},getExpoPushTokenAsync:async()=>{order.push('token');return{data:'ExpoPushToken[qa]'};},addPushTokenListener:()=>({remove:()=>removed++})};
 const react={useEffect:fn=>effects.push(fn),useRef:value=>({current:value}),createElement:()=>null};
 const mocks={'expo-constants':{default:{expoConfig:{extra:{eas:{projectId:'qa'}}}}},'expo-device':{isDevice:true,deviceName:'qa'},'expo-notifications':notifications,react:{...react,default:react},'react-native':{Platform:{OS:'android'},AppState:{addEventListener:(_name,fn)=>{resume=fn;return{remove:()=>removed++};}}},
 '@/lib/api':{api:async()=>order.push('registered'),jsonBody:value=>({body:JSON.stringify(value)})},'@/lib/notification-links':{openNotificationDestination:async value=>opened.push(value)},'@/providers/auth-provider':{useAuth:()=>({loading,session:loading?null:{user:{id:'qa'},access_token:'fake'}})}};
 const m={exports:{}};new Function('exports','require','module',source)(m.exports,n=>mocks[n],m);m.exports.PushNotificationProvider({children:null});
 const cleanups=effects.map(fn=>fn());await new Promise(resolve=>setImmediate(resolve));
 if(loading){assert.equal(opened.length,0);assert.equal(order.length,0);return;}
 assert.equal(opened.length,1);responseListener(response);await new Promise(resolve=>setImmediate(resolve));assert.equal(opened.length,1);
 assert.ok(order.indexOf('channel')<order.indexOf('permission'));assert.ok(order.indexOf('permission')<order.indexOf('token'));assert.ok(order.includes('registered'));
 resume('active');await new Promise(resolve=>setImmediate(resolve));assert.equal(order.filter(x=>x==='registered').length,2);
 cleanups.forEach(fn=>fn?.());assert.equal(removed,3);
}
(async()=>{await scenario(true);await scenario(false);console.log('PASS: cold-start notification waits for authentication, duplicate tap suppressed, Android channel precedes permission/token, resume re-registers and listeners clean up. Mocked native APIs.');})().catch(e=>{console.error(e);process.exitCode=1;});
