import { expect,test } from '@playwright/test';
import { loadEnvConfig } from '@next/env';
loadEnvConfig(process.cwd());
const buyer='00000000-0000-4000-8000-000000000001',provider='00000000-0000-4000-8000-000000000002',jobId='00000000-0000-4000-8000-000000000010',conversationId='00000000-0000-4000-8000-000000000020';
for(const role of ['buyer','provider'] as const){
 test(`${role} manages an accepted job from chat, retains failed drafts and sees clear selection`,async({page,context,baseURL})=>{
  const userId=role==='buyer'?buyer:provider;
  const user={id:userId,email:'qa@example.invalid',aud:'authenticated',role:'authenticated',user_metadata:{first_name:'QA',role:role==='buyer'?'client':'provider'},app_metadata:{},created_at:new Date().toISOString()};
  const encode=(v:unknown)=>Buffer.from(JSON.stringify(v)).toString('base64url');const token=`${encode({alg:'HS256',typ:'JWT'})}.${encode({sub:userId,aud:'authenticated',exp:4102444800})}.qa-only`;
  const host=new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!).hostname.split('.')[0];await context.addCookies([{name:`sb-${host}-auth-token`,value:`base64-${encode({access_token:token,refresh_token:'qa-only',expires_at:4102444800,expires_in:3600,token_type:'bearer',user})}`,url:baseURL!}]);
  const conversation={id:conversationId,inquiry_id:jobId,client_id:buyer,provider_id:provider,is_active:true,created_at:new Date().toISOString(),client:{id:buyer,first_name:'QA Buyer',last_name:''},provider:{id:provider,first_name:'QA Provider',last_name:''}};
  const state:any={userId,alertsEnabled:false,job:{id:jobId,title:'Wash my car',status:'confirmed',date:'2027-01-10',start:'09:00',end:'10:00',amount:100,originalAmount:100,isCustomer:role==='buyer',assigned:true,canChange:true,city:'Dublin'},changes:[]};
  const posts:any[]=[];let failed=false;
  await page.routeWebSocket('**/*.supabase.co/**',socket=>socket.close());
  await page.route('**/*',async route=>{const req=route.request(),url=new URL(req.url());const reply=(body:unknown,status=200)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(body)});
   if(url.pathname.endsWith('/auth/v1/user'))return reply(user);if(url.origin!==new URL(baseURL!).origin)return route.abort();if(!url.pathname.startsWith('/api/'))return route.continue();
   if(url.pathname==='/api/auth/session')return reply({user:{id:userId,role:user.user_metadata.role,displayName:'QA'}});
   if(url.pathname==='/api/notifications')return reply({notifications:[],unreadCount:0});
   if(url.pathname==='/api/chat')return reply(url.searchParams.get('action')==='conversations'?{conversations:[conversation]}:{conversation,messages:[]});
   if(url.pathname===`/api/jobs/${jobId}/manage`){if(req.method()==='GET')return reply(state);const body=req.postDataJSON();posts.push(body);if(body.action==='price'&&!failed){failed=true;return reply({error:'Temporary save failure. Please retry.'},503);}
    if(['price','reschedule','cancel'].includes(body.action))state.changes.unshift({id:body.requestId,kind:body.action,status:'pending',reason:body.reason,requested_by:userId,before_values:{amount:state.job.amount,date:state.job.date,start:state.job.start,end:state.job.end},proposed_values:body,created_at:new Date().toISOString()});
    if(body.action==='withdraw')state.changes.find((c:any)=>c.id===body.requestId).status='withdrawn';
    if(body.action==='alerts')state.alertsEnabled=body.enabled;
    if(body.action==='accept'){state.changes.find((c:any)=>c.id===body.requestId).status='accepted';state.job.amount=90;}
    return reply({ok:true});}
   return reply({blocks:[],blocked:false,notice:null});
  });
  await page.goto(`${role==='buyer'?'/dashboard/mail':'/pro/messages'}?conversation=${conversationId}`);
  await page.getByRole('button',{name:'Manage job',exact:true}).click();const dialog=page.getByRole('dialog');await expect(dialog).toBeVisible();
  await dialog.getByRole('button',{name:'Change price',exact:true}).click();await dialog.getByLabel('New provider price (€)').fill('125');await dialog.getByLabel('Reason',{exact:true}).fill('Additional cleaning work');await dialog.getByRole('button',{name:'Send request',exact:true}).click();await expect(dialog.getByRole('alert')).toContainText('Temporary save failure');await expect(dialog.getByLabel('New provider price (€)')).toHaveValue('125');
  await dialog.getByRole('button',{name:'Send request',exact:true}).click();await expect(dialog.getByText('Awaiting the other party’s response')).toBeVisible();expect(posts[0].requestId).toBe(posts[1].requestId);await expect(dialog.getByRole('button',{name:'Accept change'})).toHaveCount(0);
  await dialog.getByRole('button',{name:'Withdraw request'}).click();await dialog.getByRole('button',{name:'Reschedule',exact:true}).click();await dialog.getByLabel('Date',{exact:true}).fill('2027-01-15');await dialog.getByLabel('Start',{exact:true}).fill('11:00');await dialog.getByLabel('End',{exact:true}).fill('13:00');await dialog.getByLabel('Reason',{exact:true}).fill('Need a later date');await dialog.getByRole('button',{name:'Send request',exact:true}).click();await expect(dialog.getByText('Awaiting the other party’s response')).toBeVisible();await dialog.getByRole('button',{name:'Withdraw request'}).click();
  await dialog.getByRole('button',{name:'Cancel task',exact:true}).click();await expect(dialog.getByRole('heading',{name:'Request cancellation'})).toBeVisible();await dialog.getByRole('button',{name:'Back',exact:true}).click();
  await dialog.getByRole('button',{name:'Set up alerts',exact:true}).click();await expect(dialog.getByRole('button',{name:'Turn alerts off'})).toHaveAttribute('aria-pressed','true');
  if(role==='buyer')await expect(dialog.getByRole('link',{name:'Post a similar task'})).toHaveAttribute('href',`/questionnaire?copyFrom=${jobId}&from_dashboard=1`);else await expect(dialog.getByRole('link',{name:'Post a similar task'})).toHaveCount(0);
  state.changes.unshift({id:'00000000-0000-4000-8000-000000000099',kind:'price',status:'pending',reason:'Less work needed',requested_by:role==='buyer'?provider:buyer,before_values:{amount:100},proposed_values:{amount:90}});
  await dialog.getByRole('button',{name:'Close',exact:true}).click();await page.getByRole('button',{name:'Manage job',exact:true}).click();await expect(dialog.getByRole('button',{name:'Accept change'})).toBeVisible();await dialog.getByRole('button',{name:'Accept change'}).click();await expect(dialog.getByTestId('agreed-job-price')).toHaveText('€90.00');
  expect(await dialog.evaluate(e=>e.scrollWidth<=e.clientWidth)).toBeTruthy();
  await dialog.locator(':scope > div').evaluate(e=>e.scrollTo({top:0,behavior:'instant'}));
  await page.screenshot({path:`output/job-management-2026-12-14/${role}-${test.info().project.name}.png`});
 });
}
