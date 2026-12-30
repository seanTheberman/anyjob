-- One immutable receipt per client submission. No client access, no job content.
create table public.job_submission_receipts (
  owner_id uuid not null, submission_key text not null, fingerprint text not null,
  inquiry_id uuid not null, primary key (owner_id,submission_key)
);
alter table public.job_submission_receipts enable row level security;
revoke all on public.job_submission_receipts from public, anon, authenticated;
grant select,insert on public.job_submission_receipts to service_role;

-- Use the destination column types and leave omitted columns at their defaults.
-- Only server-built objects, never raw request bodies, reach this helper.
create schema if not exists private;
create function private.insert_market_row(target regclass, fields jsonb)
returns jsonb language plpgsql set search_path='' as $$
declare columns_sql text; result jsonb;
begin
  select string_agg(format('%I',k),',' order by k) into columns_sql from jsonb_object_keys(fields) k;
  execute format('insert into %s as r (%s) select %s from jsonb_populate_record(null::%s,$1) returning to_jsonb(r)',
    target,columns_sql,columns_sql,target) using fields into strict result;
  return result;
end $$;
revoke all on function private.insert_market_row(regclass,jsonb) from public,anon,authenticated;
grant usage on schema private to service_role;
grant execute on function private.insert_market_row(regclass,jsonb) to service_role;

create function public.submit_market_request(p_job jsonb,p_key text,p_hash text,p_alert boolean,p_message text,p_provider jsonb)
returns jsonb language plpgsql set search_path='' as $$
declare
  owner uuid := (p_job->>'user_id')::uuid;
  previous public.job_submission_receipts;
  job jsonb; chat uuid; event jsonb; dispatch uuid; inquiry uuid; provider uuid;
begin
  if p_key is not null then
    perform pg_advisory_xact_lock(hashtextextended(owner::text||':'||p_key,0));
    select * into previous from public.job_submission_receipts where owner_id=owner and submission_key=p_key;
    if found then
      if previous.fingerprint is distinct from p_hash then raise exception 'SUBMISSION_CONFLICT'; end if;
      select jsonb_build_object('id',id,'status',status) into job from public.service_inquiries
        where id=previous.inquiry_id and user_id=owner;
      if not found then raise exception 'SUBMISSION_CONFLICT'; end if;
      return jsonb_build_object('inquiry',job,'replayed',true);
    end if;
  end if;
  job := private.insert_market_row('public.service_inquiries',p_job);
  inquiry := (job->>'id')::uuid;
  if p_key is not null then
    insert into public.job_submission_receipts values(owner,p_key,p_hash,inquiry);
  end if;
  if job->>'request_visibility'='private' then
    provider := (job->>'target_provider_id')::uuid;
    if provider is null or provider=owner or nullif(p_message,'') is null then raise exception 'INVALID_PRIVATE_REQUEST'; end if;
    insert into public.eloo_conversations(client_id,provider_id,inquiry_id,bid_id,is_active,last_message_at)
      values(owner,provider,inquiry,null,true,now()) returning id into strict chat;
    perform private.insert_market_row('public.eloo_messages',jsonb_build_object(
      'conversation_id',chat,'sender_id',owner,'content',p_message,'attachments','[]'::jsonb));
    event := jsonb_build_object('action','direct_request_received','inquiryId',inquiry,'buyerUserId',owner,
      'providerUserId',provider,'providerEmail',p_provider->>'email','providerName',p_provider->>'name');
  elsif p_alert and job->>'auto_published'='true' and job->>'status'='submitted' then
    event := jsonb_build_object('action','job_marked_live','source','service_inquiry','status','submitted');
  end if;
  if event is not null then
    insert into public.notification_dispatch_events(action,payload)
      values(event->>'action',event||jsonb_build_object('jobId',inquiry,'changedAt',now(),'tenantSlug','default'))
      returning id into strict dispatch;
  end if;
  return jsonb_build_object('inquiry',job,'conversation',case when chat is not null then jsonb_build_object('id',chat) end,
    'dispatchId',dispatch,'replayed',false);
end $$;
revoke all on function public.submit_market_request(jsonb,text,text,boolean,text,jsonb) from public,anon,authenticated;
grant execute on function public.submit_market_request(jsonb,text,text,boolean,text,jsonb) to service_role;
