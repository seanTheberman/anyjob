const fs=require('node:fs'),assert=require('node:assert/strict'),ts=require('typescript');const {NextRequest}=require('next/server');
function load(file,mocks={}){const m={exports:{}};new Function('exports','require','module',ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText)(m.exports,n=>n in mocks?mocks[n]:require(n),m);return m.exports;}
(async()=>{
 const redirect=load('src/lib/auth/oauth-redirect.ts');for(const unsafe of ['https://evil.invalid','//evil.invalid','/\\evil.invalid','/\n/evil.invalid',null])assert.equal(redirect.safeOAuthNext(unsafe),'/');assert.equal(redirect.safeOAuthNext('/dashboard?from=google'),'/dashboard?from=google');
 let exchangeError=null,user={id:'google-user',email:'test@example.invalid',user_metadata:{}},profile={id:'google-user'},inserted=null;
 const supabase={auth:{exchangeCodeForSession:async()=>({error:exchangeError}),getUser:async()=>({data:{user}})},from:()=>({select:()=>({eq:()=>({maybeSingle:async()=>({data:profile})})}),insert:async v=>{inserted=v;return {};}})};
 const callback=load('src/app/auth/callback/route.ts',{'@/lib/supabase/server':{createServerSupabaseClient:async()=>supabase},'@/lib/location/market-location':{verifyMarketLocationToken:()=>{throw Error('expired')},persistUserMarketLocation:async()=>{}},'@/lib/auth/oauth-redirect':redirect});
 const get=(query)=>callback.GET(new NextRequest('https://www.anyjob.ie/auth/callback?'+query,{headers:{cookie:'anyjob_market_location=expired'}}));
 assert.equal((await get('code=ok&next=%2Fdashboard')).headers.get('location'),'https://www.anyjob.ie/dashboard');
 assert.equal((await get('error=access_denied')).headers.get('location'),'https://www.anyjob.ie/login?error=auth_callback_error');
 exchangeError={message:'expired'};assert.match((await get('code=bad')).headers.get('location'),/auth_callback_error/);exchangeError=null;
 profile=null;await get('code=new&role=admin');assert.equal(inserted.role,'client');assert.equal(inserted.id,'google-user');
 let browserResult={type:'cancel'},exchanges=0,seenOptions;
 const mobile=load('anyjob-mobile/src/lib/google-auth.ts',{'expo-web-browser':{maybeCompleteAuthSession:()=>{},openAuthSessionAsync:async()=>browserResult},'./supabase':{supabase:{auth:{signInWithOAuth:async options=>{seenOptions=options;return {data:{url:'https://accounts.google.com/mock'}}},exchangeCodeForSession:async()=>{exchanges++;return {}}}}}});
 assert.equal(await mobile.signInWithGoogle(),false);assert.equal(exchanges,0);assert.equal(mobile.isGoogleSessionInFlight(),false);
 browserResult={type:'success',url:'anyjob://google-callback?code=ok'};assert.equal(await mobile.signInWithGoogle(),true);await mobile.completeGoogleCode('ok');assert.equal(exchanges,1);assert.equal(seenOptions.options.skipBrowserRedirect,true);
 browserResult={type:'success',url:'https://evil.invalid?code=other'};await assert.rejects(mobile.signInWithGoogle(),/not completed/);assert.equal(exchanges,1);assert.equal(mobile.isGoogleSessionInFlight(),false);
 console.log('PASS: local-only redirects, expired location does not block login, denied OAuth, safe default role, native cancellation, callback origin and single code exchange.');
})().catch(e=>{console.error(e);process.exitCode=1});
