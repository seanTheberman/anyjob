import { NextResponse } from 'next/server';
import { managedJob } from '@/lib/jobs/management-server';
import { reusableJobDraft } from '@/lib/jobs/management';
export async function GET(_request:Request,{params}:{params:Promise<{id:string}>}) {
 try{
  const ctx=await managedJob((await params).id);
  if('error' in ctx)return NextResponse.json({error:ctx.error},{status:ctx.status});
  if(ctx.job.user_id!==ctx.user.id)return NextResponse.json({error:'Only the customer can copy their job.'},{status:403});
  return NextResponse.json({draft:reusableJobDraft(ctx.job)},{headers:{'Cache-Control':'no-store'}});
 }catch{return NextResponse.json({error:'Could not copy this job. Please retry.'},{status:503});}
}
