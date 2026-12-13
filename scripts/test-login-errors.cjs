const fs = require('node:fs');
const assert = require('node:assert/strict');
const ts = require('typescript');
const source = fs.readFileSync('src/app/api/auth/login/route.ts','utf8');
const compiled = ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText;
async function check(error, expected, payload={email:'test@anyjob.test',password:'not-a-real-password'}) {
  const exported = {exports:{}};
  let authCalls=0;
  const mockRequire = name => {
    if(name==='@/lib/supabase/server') return {createServerSupabaseClient:async()=>({auth:{signInWithPassword:async()=>{authCalls++;return {data:{user:null},error};}}})};
    if(name==='@/lib/supabase/admin') return {createAdminSupabaseClient:()=>{throw new Error('Error path must not query profiles');}};
    return require(name);
  };
  new Function('exports','require','module',compiled)(exported.exports,mockRequire,exported);
  const response=await exported.exports.POST(new Request('http://localhost/api/auth/login',{method:'POST',body:JSON.stringify(payload),headers:{'Content-Type':'application/json'}}));
  assert.equal(response.status,expected);
  const body=await response.json();
  if(expected===503) assert.match(body.error,/temporarily unavailable/);
  if(expected===401) assert.match(body.error,/Invalid email or password/);
  if(expected===400) assert.equal(authCalls,0);
}
async function main(){
  await check({status:504,name:'AuthRetryableFetchError'},503);
  await check({status:502,name:'AuthApiError'},503);
  await check({name:'TypeError'},503);
  await check({status:429,name:'AuthApiError'},429);
  await check({status:400,name:'AuthApiError'},401);
  await check(null,400,{email:42,password:{}});
  console.log('PASS: login timeout, upstream failure, rate limit, invalid credentials and invalid input classification');
}
main().catch(error=>{console.error(error);process.exitCode=1;});

async function checkAdminScreen(mode) {
  const savedFetch=global.fetch, savedWindow=global.window;
  const state=['qa@example.invalid','test-only',false,false,null], updates=[];
  let index=0, timeoutCallback, cleared=false, navigated=null;
  global.window={setTimeout:callback=>{timeoutCallback=callback;return 1;},clearTimeout:()=>{cleared=true;},location:{replace:path=>{navigated=path;}}};
  global.fetch=async (url,options)=>{
    assert.ok(options.signal);
    if(mode==='network')throw new TypeError('offline');
    if(mode==='timeout'){timeoutCallback();throw new DOMException('aborted','AbortError');}
    return {ok:mode!=='invalid',json:async()=>mode==='invalid'?{error:'Invalid credentials'}:{user:{role:'admin'}}};
  };
  try {
    const module={exports:{}};
    const code=ts.transpileModule(fs.readFileSync('src/app/admin-login/page.tsx','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText;
    new Function('exports','require','module',code)(module.exports,name=>name==='react'?{useState:()=>{const key=index++;return [state[key],value=>updates.push({key,value})];}}:require(name),module);
    const tree=module.exports.default();
    const findForm=node=>!node?null:node.type==='form'?node:(Array.isArray(node)?node:node.props?.children?[node.props.children]:[]).map(findForm).find(Boolean);
    await findForm(tree).props.onSubmit({preventDefault(){}});
    assert.equal(cleared,true);assert.deepEqual(updates.at(-1),{key:3,value:false});
    if(mode==='success')assert.equal(navigated,'/admin');
    else {assert.equal(navigated,null);assert.ok(updates.some(x=>x.key===4 && typeof x.value==='string'));}
  } finally {global.fetch=savedFetch;global.window=savedWindow;}
}
(async()=>{for(const mode of ['success','network','timeout','invalid'])await checkAdminScreen(mode);console.log('PASS: admin login redirects once and releases loading state on network failure, timeout and invalid credentials');})().catch(error=>{console.error(error);process.exitCode=1;});
