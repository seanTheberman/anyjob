-- Changes are proposals: neither party can silently rewrite an agreed job.
alter table public.service_inquiries add column if not exists actual_price numeric(12,2);
create table if not exists public.job_change_requests (
 id uuid primary key, inquiry_id uuid not null references public.service_inquiries(id) on delete cascade,
 bid_id uuid not null references public.bids(id), requested_by uuid not null references auth.users(id),
 kind text not null check(kind in ('reschedule','price','cancel')),
 status text not null default 'pending' check(status in ('pending','accepted','declined','withdrawn','expired')),
 reason text not null check(length(reason) between 3 and 1000),
 before_values jsonb not null, proposed_values jsonb not null,
 resolved_by uuid references auth.users(id), created_at timestamptz not null default now(), resolved_at timestamptz
);
create unique index if not exists job_change_one_pending on public.job_change_requests(inquiry_id) where status='pending';
create index if not exists job_change_history on public.job_change_requests(inquiry_id,created_at desc);
alter table public.job_change_requests enable row level security;
revoke all on public.job_change_requests from anon,authenticated;
grant all on public.job_change_requests to service_role;

create table if not exists public.job_alert_subscriptions (
 user_id uuid not null references auth.users(id) on delete cascade,
 inquiry_id uuid not null references public.service_inquiries(id) on delete cascade,
 category_slug text not null, subcategory_slug text not null default '', city text not null default '',
 country_code text not null, fulfillment_mode text not null, enabled boolean not null default true,
 updated_at timestamptz not null default now(), primary key(user_id,inquiry_id)
);
create table if not exists public.job_alert_deliveries (
 user_id uuid not null references auth.users(id) on delete cascade,
 inquiry_id uuid not null references public.service_inquiries(id) on delete cascade,
 created_at timestamptz not null default now(), primary key(user_id,inquiry_id)
);
alter table public.job_alert_subscriptions enable row level security;
alter table public.job_alert_deliveries enable row level security;
revoke all on public.job_alert_subscriptions,public.job_alert_deliveries from anon,authenticated;
grant all on public.job_alert_subscriptions,public.job_alert_deliveries to service_role;

create or replace function public.manage_accepted_job(p_inquiry_id uuid,p_actor uuid,p_action text,p_request_id uuid,p_values jsonb default '{}')
returns jsonb language plpgsql security definer set search_path=public as $$
declare
 j public.service_inquiries%rowtype; b public.bids%rowtype; c public.job_change_requests%rowtype;
 snapshot jsonb; proposed jsonb; reason text; recipient uuid; event_action text; event_message text; changed boolean:=false;
begin
 select * into j from public.service_inquiries where id=p_inquiry_id for update;
 if j.id is null then raise exception 'JOB_NOT_FOUND' using errcode='P0002'; end if;
 select * into b from public.bids where inquiry_id=j.id and status in ('accepted','in_progress','completed') order by created_at desc limit 1 for update;
 if p_actor is null or (p_actor is distinct from j.user_id and p_actor is distinct from b.provider_id) then
  raise exception 'JOB_FORBIDDEN' using errcode='42501';
 end if;
 if p_action='alerts' then
  if jsonb_typeof(p_values->'enabled') is distinct from 'boolean' then raise exception 'JOB_INVALID_ALERT' using errcode='22023'; end if;
  if exists(select 1 from public.job_alert_subscriptions where user_id=p_actor and inquiry_id=j.id and enabled=(p_values->>'enabled')::boolean) then return jsonb_build_object('changed',false); end if;
  insert into public.job_alert_subscriptions(user_id,inquiry_id,category_slug,subcategory_slug,city,country_code,fulfillment_mode,enabled)
   values(p_actor,j.id,j.category_slug,coalesce(j.subcategory_slug,''),lower(trim(coalesce(j.city,''))),j.country_code,coalesce(j.fulfillment_mode,'in_person'),(p_values->>'enabled')::boolean)
   on conflict(user_id,inquiry_id) do update set enabled=excluded.enabled,updated_at=now();
  insert into public.notification_dispatch_events(action,payload) values('job_alert_subscription_updated',jsonb_build_object('action','job_alert_subscription_updated','userId',p_actor,'jobId',j.id,'changedAt',now(),'message',case when (p_values->>'enabled')::boolean then 'Similar-job alerts are on for this service and area.' else 'Similar-job alerts are off for this job.' end,'actionPath',case when p_actor=j.user_id then '/dashboard/requests/' else '/pro/jobs/' end||j.id));
  return jsonb_build_object('changed',true);
 end if;
 if b.id is null then raise exception 'JOB_NOT_ASSIGNED' using errcode='23514'; end if;
 if p_request_id is null then raise exception 'JOB_INVALID_REQUEST' using errcode='22023'; end if;
 select * into c from public.job_change_requests where id=p_request_id for update;
 if p_action in ('reschedule','price','cancel') and c.id is not null then
  if c.inquiry_id<>j.id or c.requested_by<>p_actor or c.kind<>p_action or c.reason is distinct from trim(p_values->>'reason')
   or (c.kind='price' and c.proposed_values->>'amount' is distinct from ((p_values->>'amount')::numeric)::text)
   or (c.kind='reschedule' and c.proposed_values is distinct from jsonb_build_object('date',p_values->>'date','start',p_values->>'start','end',p_values->>'end')) then
    raise exception 'JOB_REQUEST_REUSED' using errcode='23514';
  end if;
  return jsonb_build_object('changed',false,'request',to_jsonb(c));
 end if;
 if p_action in ('accept','decline','withdraw') and c.id is not null and c.inquiry_id=j.id and c.status<>'pending' then
  if c.resolved_by=p_actor and c.status=(case p_action when 'accept' then 'accepted' when 'decline' then 'declined' else 'withdrawn' end) then
   return jsonb_build_object('changed',false,'request',to_jsonb(c));
  end if;
  raise exception 'JOB_CHANGE_ALREADY_RESOLVED' using errcode='23514';
 end if;
 if j.status::text not in ('bid_accepted','confirmed','in_progress') then raise exception 'JOB_CLOSED' using errcode='23514'; end if;
 snapshot:=jsonb_build_object('amount',coalesce(j.actual_price,b.amount),'date',j.preferred_date,'start',left(j.preferred_time_start::text,5),'end',left(j.preferred_time_end::text,5));
 if p_action in ('reschedule','price','cancel') then
  reason:=trim(p_values->>'reason');
  if reason is null or length(reason) not between 3 and 1000 then raise exception 'JOB_REASON_REQUIRED' using errcode='22023'; end if;
  if exists(select 1 from public.job_change_requests where inquiry_id=j.id and status='pending') then raise exception 'JOB_CHANGE_PENDING' using errcode='23514'; end if;
  if p_action='price' then
   if (p_values->>'amount') is null or (p_values->>'amount')::numeric<=0 or (p_values->>'amount')::numeric>100000
    or (p_values->>'amount')::numeric::text in ('NaN','Infinity','-Infinity')
    or round((p_values->>'amount')::numeric,2)<>(p_values->>'amount')::numeric then raise exception 'JOB_INVALID_PRICE' using errcode='22023'; end if;
   if (snapshot->>'amount')::numeric=(p_values->>'amount')::numeric then raise exception 'JOB_UNCHANGED' using errcode='22023'; end if;
   proposed:=jsonb_build_object('amount',(p_values->>'amount')::numeric);
  elsif p_action='reschedule' then
   if j.status::text='in_progress' then raise exception 'JOB_ALREADY_STARTED' using errcode='23514'; end if;
   if (p_values->>'date') is null or (p_values->>'date')::date<current_date or (p_values->>'date')::date>current_date+730
    or coalesce(p_values->>'start','') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
    or coalesce(p_values->>'end','') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
    or (p_values->>'end')::time<=(p_values->>'start')::time then raise exception 'JOB_INVALID_SCHEDULE' using errcode='22023'; end if;
   proposed:=jsonb_build_object('date',p_values->>'date','start',p_values->>'start','end',p_values->>'end');
   if snapshot-'amount'=proposed then raise exception 'JOB_UNCHANGED' using errcode='22023'; end if;
  else proposed:='{}'; end if;
  insert into public.job_change_requests(id,inquiry_id,bid_id,requested_by,kind,reason,before_values,proposed_values)
   values(p_request_id,j.id,b.id,p_actor,p_action,reason,snapshot,proposed) returning * into c;
  event_action:='job_change_requested'; event_message:='A '||case c.kind when 'price' then 'price change' when 'reschedule' then 'schedule change' else 'cancellation' end||' was requested. Review and accept or decline it. Your agreed job has not changed yet.';
 elsif p_action in ('accept','decline','withdraw') then
  if c.id is null or c.inquiry_id<>j.id or c.bid_id<>b.id then raise exception 'JOB_CHANGE_NOT_FOUND' using errcode='P0002'; end if;
  if (p_action='withdraw' and c.requested_by<>p_actor) or (p_action<>'withdraw' and c.requested_by=p_actor) then raise exception 'JOB_SELF_APPROVAL' using errcode='42501'; end if;
  if p_action='accept' and snapshot is distinct from c.before_values then raise exception 'JOB_TERMS_CHANGED' using errcode='23514'; end if;
  if p_action='accept' and c.kind='reschedule' and (j.status::text='in_progress' or (c.proposed_values->>'date')::date<current_date) then raise exception 'JOB_INVALID_SCHEDULE' using errcode='22023'; end if;
  update public.job_change_requests set status=case p_action when 'accept' then 'accepted' when 'decline' then 'declined' else 'withdrawn' end,resolved_by=p_actor,resolved_at=now() where id=c.id returning * into c;
  if p_action='accept' then
   if c.kind='price' then update public.service_inquiries set actual_price=(c.proposed_values->>'amount')::numeric,updated_at=now() where id=j.id;
   elsif c.kind='reschedule' then update public.service_inquiries set preferred_date=(c.proposed_values->>'date')::date,preferred_time_start=(c.proposed_values->>'start')::time,preferred_time_end=(c.proposed_values->>'end')::time,updated_at=now() where id=j.id;
   else update public.service_inquiries set status='cancelled',updated_at=now() where id=j.id;
   end if;
  end if;
  event_action:='job_change_resolved'; event_message:='The '||c.kind||' request was '||c.status||'.'||case when c.status='accepted' and c.kind='price' then ' The new amount is paid directly to the provider. The original AnyJob fee receipt is unchanged.' when c.status='accepted' and c.kind='cancel' then ' The job is cancelled. This does not automatically refund the AnyJob fee; contact support for a fee review.' else '' end;
 else raise exception 'JOB_INVALID_ACTION' using errcode='22023'; end if;
 event_message:=event_message||case when c.kind='price' then ' Provider price: EUR '||(c.before_values->>'amount')||' to EUR '||(c.proposed_values->>'amount')||'.' when c.kind='reschedule' then ' Proposed schedule: '||(c.proposed_values->>'date')||' '||(c.proposed_values->>'start')||'-'||(c.proposed_values->>'end')||' (job local time).' else '' end;
 -- Notification persistence and the business transition commit together.
 foreach recipient in array array[j.user_id,b.provider_id] loop
  insert into public.notification_dispatch_events(action,payload) values(event_action,jsonb_build_object('action',event_action,'userId',recipient,'jobId',j.id,'eventId',c.id,'status',c.status,'changedAt',coalesce(c.resolved_at,c.created_at),'message',event_message,'reason',c.reason,'sourceTable','job_change_requests','actionPath',case when recipient=j.user_id then '/dashboard/requests/' else '/pro/jobs/' end||j.id));
 end loop;
 return jsonb_build_object('changed',true,'request',to_jsonb(c));
end $$;
revoke all on function public.manage_accepted_job(uuid,uuid,text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.manage_accepted_job(uuid,uuid,text,uuid,jsonb) to service_role;

-- Direct table writes must not bypass the accepted-job agreement flow.
create or replace function public.protect_agreed_job_terms() returns trigger language plpgsql set search_path=public as $$
begin
 if current_user in ('anon','authenticated') and old.status::text in ('bid_accepted','confirmed','in_progress','completed','cancelled','converted')
  and (new.preferred_date is distinct from old.preferred_date or new.preferred_time_start is distinct from old.preferred_time_start or new.preferred_time_end is distinct from old.preferred_time_end or new.actual_price is distinct from old.actual_price) then
  raise exception 'Use the job change request flow' using errcode='42501';
 end if;
 return new;
end $$;
drop trigger if exists protect_agreed_job_terms on public.service_inquiries;
create trigger protect_agreed_job_terms before update on public.service_inquiries for each row execute function public.protect_agreed_job_terms();

create or replace function public.job_management_status_events() returns trigger language plpgsql security definer set search_path=public as $$
declare s record; inserted integer;
begin
 if tg_op='UPDATE' and new.status is not distinct from old.status then return new; end if;
 if new.status::text in ('completed','converted','cancelled','expired','rejected') then
  with expired as (update public.job_change_requests set status='expired',resolved_at=now() where inquiry_id=new.id and status='pending' returning *)
  insert into public.notification_dispatch_events(action,payload)
   select 'job_change_resolved',jsonb_build_object('action','job_change_resolved','userId',recipient,'jobId',new.id,'eventId',e.id,'status','expired','changedAt',now(),'message','The pending change expired because the job is now closed.','actionPath',case when recipient=new.user_id then '/dashboard/requests/' else '/pro/jobs/' end||new.id)
   from expired e join public.bids b on b.id=e.bid_id cross join lateral unnest(array[new.user_id,b.provider_id]) recipient;
 end if;
 if new.status::text not in ('approved','submitted','open','live') or coalesce(new.request_visibility,'public')<>'public' then return new; end if;
 for s in select distinct user_id from public.job_alert_subscriptions where enabled and user_id<>new.user_id and country_code=new.country_code
  and category_slug=new.category_slug and (subcategory_slug='' or subcategory_slug=coalesce(new.subcategory_slug,''))
  and fulfillment_mode=coalesce(new.fulfillment_mode,'in_person')
  and (fulfillment_mode='online' or (city<>'' and city=lower(trim(coalesce(new.city,''))))) loop
  insert into public.job_alert_deliveries(user_id,inquiry_id) values(s.user_id,new.id) on conflict do nothing;
  get diagnostics inserted=row_count;
  if inserted=1 then
   insert into public.notification_dispatch_events(action,payload) values('similar_job_available',jsonb_build_object('action','similar_job_available','userId',s.user_id,'jobId',new.id,'eventId',new.id,'changedAt',now(),'message','A new job matches your saved service and area. Open it to view the public details.','actionPath','/tasks/'||new.id));
  end if;
 end loop;
 return new;
end $$;
drop trigger if exists job_management_status_events on public.service_inquiries;
create trigger job_management_status_events after insert or update of status on public.service_inquiries for each row execute function public.job_management_status_events();
