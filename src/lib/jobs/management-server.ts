import 'server-only';
import { createServerSupabaseClient } from '@/lib/supabase/server';
import { createAdminSupabaseClient } from '@/lib/supabase/admin';
export async function managedJob(id:string) {
 const supabase=await createServerSupabaseClient();
 const {data:{user},error}=await supabase.auth.getUser();
 if(error||!user)return {error:'Sign in to manage this job.',status:401} as const;
 if(!/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(id))return {error:'Invalid job ID.',status:400} as const;
 const db=createAdminSupabaseClient() as any;
 const [{data:job,error:je},{data:bids,error:be}]=await Promise.all([
  db.from('service_inquiries').select('*').eq('id',id).maybeSingle(),
  db.from('bids').select('id,provider_id,amount,status').eq('inquiry_id',id).in('status',['accepted','in_progress','completed']).order('created_at',{ascending:false}).limit(1),
 ]);
 if(je||be)throw new Error('Job lookup failed');
 if(!job)return {error:'Job not found.',status:404} as const;
 const bid=bids?.[0]||null;
 if(job.user_id!==user.id&&bid?.provider_id!==user.id)return {error:'Only the customer and assigned provider can manage this job.',status:403} as const;
 return {db,user,job,bid};
}
