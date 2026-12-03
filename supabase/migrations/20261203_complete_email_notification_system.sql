create table if not exists public.user_notification_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  message_emails boolean not null default true,
  activity_digest_emails boolean not null default true,
  marketing_emails boolean not null default false,
  push_notifications boolean not null default true,
  unsubscribe_token uuid not null default gen_random_uuid() unique,
  marketing_consent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.listing_analytics_daily (
  listing_type text not null,
  listing_id uuid not null,
  owner_user_id uuid not null,
  event_date date not null default current_date,
  impressions integer not null default 0,
  authenticated_impressions integer not null default 0,
  unique_authenticated_viewers integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (listing_type, listing_id, event_date),
  constraint listing_analytics_type_check check (listing_type in ('provider', 'job', 'business_shift')),
  constraint listing_analytics_counts_check check (
    impressions >= 0 and authenticated_impressions >= 0 and unique_authenticated_viewers >= 0
  )
);

create table if not exists public.listing_analytics_viewers (
  listing_type text not null,
  listing_id uuid not null,
  event_date date not null default current_date,
  viewer_user_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (listing_type, listing_id, event_date, viewer_user_id),
  constraint listing_analytics_viewer_type_check check (listing_type in ('provider', 'job', 'business_shift'))
);

create index if not exists idx_listing_analytics_owner_date
  on public.listing_analytics_daily(owner_user_id, event_date desc);

drop trigger if exists set_public_user_notification_preferences_updated_at on public.user_notification_preferences;
create trigger set_public_user_notification_preferences_updated_at
  before update on public.user_notification_preferences
  for each row execute function public.set_updated_at();

drop trigger if exists set_public_listing_analytics_daily_updated_at on public.listing_analytics_daily;
create trigger set_public_listing_analytics_daily_updated_at
  before update on public.listing_analytics_daily
  for each row execute function public.set_updated_at();

alter table public.user_notification_preferences enable row level security;
alter table public.listing_analytics_daily enable row level security;
alter table public.listing_analytics_viewers enable row level security;

drop policy if exists user_notification_preferences_select_own on public.user_notification_preferences;
create policy user_notification_preferences_select_own
  on public.user_notification_preferences for select to authenticated
  using (auth.uid() = user_id);

drop policy if exists user_notification_preferences_update_own on public.user_notification_preferences;
create policy user_notification_preferences_update_own
  on public.user_notification_preferences for update to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

revoke all on public.user_notification_preferences from anon, authenticated;
grant select, update on public.user_notification_preferences to authenticated;
grant select, insert, update, delete on public.user_notification_preferences to service_role;

revoke all on public.listing_analytics_daily from anon, authenticated;
revoke all on public.listing_analytics_viewers from anon, authenticated;
grant select, insert, update, delete on public.listing_analytics_daily to service_role;
grant select, insert, update, delete on public.listing_analytics_viewers to service_role;

create or replace function public.record_listing_impressions(
  p_items jsonb,
  p_viewer_user_id uuid default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  item jsonb;
  item_type text;
  item_id uuid;
  owner_id uuid;
  inserted_viewer integer;
begin
  if jsonb_typeof(p_items) <> 'array' then
    return;
  end if;

  for item in select value from jsonb_array_elements(p_items)
  loop
    item_type := item->>'listing_type';
    begin
      item_id := (item->>'listing_id')::uuid;
      owner_id := (item->>'owner_user_id')::uuid;
    exception when others then
      continue;
    end;

    if item_type not in ('provider', 'job', 'business_shift') or item_id is null or owner_id is null then
      continue;
    end if;
    if p_viewer_user_id is not null and p_viewer_user_id = owner_id then
      continue;
    end if;

    insert into public.listing_analytics_daily (
      listing_type, listing_id, owner_user_id, event_date, impressions, authenticated_impressions
    ) values (
      item_type, item_id, owner_id, current_date, 1, case when p_viewer_user_id is null then 0 else 1 end
    )
    on conflict (listing_type, listing_id, event_date) do update
    set impressions = public.listing_analytics_daily.impressions + 1,
        authenticated_impressions = public.listing_analytics_daily.authenticated_impressions
          + case when p_viewer_user_id is null then 0 else 1 end,
        owner_user_id = excluded.owner_user_id,
        updated_at = now();

    if p_viewer_user_id is not null then
      insert into public.listing_analytics_viewers (listing_type, listing_id, event_date, viewer_user_id)
      values (item_type, item_id, current_date, p_viewer_user_id)
      on conflict do nothing;
      get diagnostics inserted_viewer = row_count;

      if inserted_viewer = 1 then
        update public.listing_analytics_daily
        set unique_authenticated_viewers = unique_authenticated_viewers + 1,
            updated_at = now()
        where listing_type = item_type and listing_id = item_id and event_date = current_date;
      end if;
    end if;
  end loop;
end;
$$;

revoke all on function public.record_listing_impressions(jsonb, uuid) from public, anon, authenticated;
grant execute on function public.record_listing_impressions(jsonb, uuid) to service_role;

insert into public.user_notification_preferences (user_id)
select id from auth.users
on conflict (user_id) do nothing;

create or replace function public.ensure_user_notification_preferences()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.user_notification_preferences (user_id)
  values (new.id)
  on conflict (user_id) do nothing;
  return new;
end;
$$;

drop trigger if exists ensure_user_notification_preferences_after_signup on auth.users;
create trigger ensure_user_notification_preferences_after_signup
  after insert on auth.users
  for each row execute function public.ensure_user_notification_preferences();
