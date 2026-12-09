-- Persist notification work before network delivery. No historical mail is backfilled.
create table public.notification_dispatch_events (
  id uuid primary key default gen_random_uuid(),
  action text not null,
  payload jsonb not null,
  status text not null default 'pending' check (status in ('pending','processing','accepted','dead_letter')),
  attempts integer not null default 0,
  available_at timestamptz not null default now(),
  lease_token uuid,
  last_error text,
  created_at timestamptz not null default now(),
  accepted_at timestamptz
);
-- Activate only after the matching web and Edge code is deployed. This avoids
-- duplicate fallback emails from old writers without shared dedupe metadata.
create table public.notification_capture_settings (
  singleton boolean primary key default true check(singleton),
  enabled boolean not null default false
);
insert into public.notification_capture_settings(singleton,enabled) values(true,false);
alter table public.notification_capture_settings enable row level security;
revoke all on public.notification_capture_settings from public,anon,authenticated;
grant select,update on public.notification_capture_settings to service_role;

create index notification_dispatch_due on public.notification_dispatch_events(available_at,created_at)
  where status in ('pending','processing');
alter table public.notification_dispatch_events enable row level security;
revoke all on public.notification_dispatch_events from public,anon,authenticated;
grant select,insert,update,delete on public.notification_dispatch_events to service_role;

create or replace function public.claim_notification_dispatch(p_id uuid default null,p_limit integer default 25)
returns setof public.notification_dispatch_events language sql security definer set search_path='' as $$
  with due as (
    select id from public.notification_dispatch_events
    where status in ('pending','processing') and available_at<=now()
      and (p_id is null or id=p_id)
    order by created_at for update skip locked limit greatest(1,least(p_limit,100))
  )
  update public.notification_dispatch_events e set status='processing',attempts=e.attempts+1,
    available_at=now()+interval '5 minutes',lease_token=gen_random_uuid()
  from due where e.id=due.id returning e.*;
$$;
revoke all on function public.claim_notification_dispatch(uuid,integer) from public,anon,authenticated;
grant execute on function public.claim_notification_dispatch(uuid,integer) to service_role;

create or replace function public.finish_notification_dispatch(p_id uuid,p_lease uuid,p_error text default null)
returns boolean language plpgsql security definer set search_path='' as $$
declare affected integer;
begin
  update public.notification_dispatch_events set
    status=case when p_error is null then 'accepted' when attempts>=12 then 'dead_letter' else 'pending' end,
    accepted_at=case when p_error is null then now() else null end,
    last_error=left(p_error,500),lease_token=null,
    available_at=now()+make_interval(secs=>least(3600,30*power(2,least(attempts,7)))::double precision)
  where id=p_id and lease_token=p_lease and status='processing';
  get diagnostics affected=row_count;
  return affected=1;
end;
$$;
revoke all on function public.finish_notification_dispatch(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.finish_notification_dispatch(uuid,uuid,text) to service_role;

-- This transactionally covers all in-app notifications, including SQL, admin
-- actions and browser-originated writes, not only calls through a Next route.
create or replace function public.queue_notification_email() returns trigger
language plpgsql security definer set search_path='' as $$
declare recipient_email text; key text; category text; trusted boolean;
begin
  if not exists(select 1 from public.notification_capture_settings where singleton and enabled) then return new; end if;
  select email into recipient_email from auth.users where id=new.user_id;
  if nullif(recipient_email,'') is null then
    select email into recipient_email from public.eloo_profiles where id=new.user_id;
  end if;
  -- Shared handlers supply the same key as their richer email template. The
  -- fallback then collides safely with that outbox row instead of sending twice.
  trusted:=coalesce(current_setting('role',true),'') in ('service_role','none')
    or coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'role','')='service_role';
  key:=coalesce(case when trusted then nullif(new.data->>'email_dedupe_key','') end,'notification:'||new.id::text);
  category:=case when trusted then nullif(new.data->>'email_category','') end;
  category:=coalesce(category,case when new.type in ('message_received','new_message') then 'messages' when new.type in ('admin_broadcast','promo_campaign') then 'marketing' else 'transactional' end);
  if category not in ('transactional','messages','activity','marketing') then category:='transactional'; end if;
  insert into public.notification_dispatch_events(action,payload,available_at)
  values('notification_email',jsonb_build_object(
    'action','notification_email','notificationId',new.id,'userId',new.user_id,
    'email',recipient_email,'notificationTitle',new.title,'message',new.message,
    'actionPath',new.action_url,'notificationType',new.type,
    'dedupeKey',key,'category',category
  ),now()+interval '90 seconds');
  return new;
end;
$$;
revoke all on function public.queue_notification_email() from public,anon,authenticated;
create trigger queue_notification_email after insert on public.eloo_notifications
for each row execute function public.queue_notification_email();
