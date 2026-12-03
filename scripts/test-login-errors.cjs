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
