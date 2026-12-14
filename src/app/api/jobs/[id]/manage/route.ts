import { NextRequest, NextResponse, after } from 'next/server';
import { managedJob } from '@/lib/jobs/management-server';
import { jobManagementAction, jobManagementErrors } from '@/lib/jobs/management';
import { dispatchNotificationEvents } from '@/lib/notifications/email-functions';
type Context={params:Promise<{id:string}>};
export async function GET(_request:NextRequest,{params}:Context) {
 try {
  const ctx=await managedJob((await params).id);
  if('error' in ctx)return NextResponse.json({error:ctx.error},{status:ctx.status});
  const {db,user,job,bid}=ctx;
  const [changes,alerts]=await Promise.all([
   db.from('job_change_requests').select('*').eq('inquiry_id',job.id).order('created_at',{ascending:false}).limit(30),
   db.from('job_alert_subscriptions').select('enabled').eq('user_id',user.id).eq('inquiry_id',job.id).maybeSingle(),
  ]);
  if(changes.error||alerts.error)throw new Error('Management lookup failed');
  return NextResponse.json({job:{id:job.id,title:String(job.job_description||'Job').split('\n')[0].slice(0,120),status:job.status,
   date:job.preferred_date,start:job.preferred_time_start?.slice(0,5)||'',end:job.preferred_time_end?.slice(0,5)||'',
   amount:bid?Number(job.actual_price??bid.amount):null,originalAmount:bid?Number(bid.amount):null,
   isCustomer:job.user_id===user.id,assigned:Boolean(bid),city:job.city,online:job.fulfillment_mode==='online',
   canChange:Boolean(bid)&&['bid_accepted','confirmed','in_progress'].includes(job.status)},
   userId:user.id,changes:changes.data||[],alertsEnabled:alerts.data?.enabled===true},{headers:{'Cache-Control':'no-store'}});
 }catch{return NextResponse.json({error:'Job management could not be loaded. Please retry.'},{status:503});}
}
export async function POST(request:NextRequest,{params}:Context) {
 try {
  const ctx=await managedJob((await params).id);
  if('error' in ctx)return NextResponse.json({error:ctx.error},{status:ctx.status});
  const parsed=jobManagementAction.safeParse(await request.json().catch(()=>null));
  if(!parsed.success)return NextResponse.json({error:parsed.error.issues[0]?.message||'Invalid job change.'},{status:400});
  const {action,...values}=parsed.data;
  const {data,error}=await ctx.db.rpc('manage_accepted_job',{p_inquiry_id:ctx.job.id,p_actor:ctx.user.id,p_action:action,p_request_id:'requestId' in values?values.requestId:null,p_values:values});
  if(error){const known=jobManagementErrors[error.message];return NextResponse.json({error:known?.[1]||'The job could not be updated. Refresh and retry.'},{status:known?.[0]||503});}
  after(async()=>{try{await dispatchNotificationEvents();}catch{console.error('Job notifications retained for retry');}});
  return NextResponse.json({ok:true,...data});
 }catch{return NextResponse.json({error:'The job could not be updated. Refresh to check its status before retrying.'},{status:503});}
}
