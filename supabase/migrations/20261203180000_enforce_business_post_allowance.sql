-- Serialize posting per owner so simultaneous requests cannot overspend an allowance.
create or replace function public.enforce_business_post_allowance()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  rules jsonb;
  plans jsonb;
  selected_plan jsonb;
  active_plan_id text;
  window_days integer := 30;
  post_limit integer := 2;
  used_posts bigint;
begin
  if tg_op = 'UPDATE' then
    new.created_at := old.created_at;
    if new.owner_user_id is not distinct from old.owner_user_id then
      return new;
    end if;
  else
    new.created_at := pg_catalog.now();
  end if;
  if new.owner_user_id is null then
    raise exception 'Business post owner is required';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('business-post:' || new.owner_user_id::text, 0));

  select value::jsonb into rules from public.admin_settings where key = 'pricing_provider_plan_rules';
  if pg_catalog.jsonb_typeof(rules) = 'string' then
    rules := (rules #>> '{}')::jsonb;
  end if;
  if rules ? 'usageWindowDays' then
    window_days := pg_catalog.round((rules ->> 'usageWindowDays')::numeric)::integer;
    if window_days <= 0 then raise exception 'Invalid business plan usage window'; end if;
  end if;
  plans := rules -> 'businessPlans';
  if plans is null or plans = '[]'::jsonb then
    plans := '[{"id":"business-free","jobPostLimit":2},{"id":"business-growth","jobPostLimit":15},{"id":"business-pro","jobPostLimit":-1}]'::jsonb;
  end if;

  select plan_id into active_plan_id from public.business_plan_subscriptions
    where user_id = new.owner_user_id and status in ('active', 'trialing')
      and (current_period_end is null or current_period_end > pg_catalog.now());
  select p into selected_plan from pg_catalog.jsonb_array_elements(plans) p
    where p ->> 'id' = coalesce(active_plan_id, 'business-free')
      and coalesce((p ->> 'archived')::boolean, false) = false limit 1;
  if selected_plan is null then
    select p into selected_plan from pg_catalog.jsonb_array_elements(plans) p
      where p ->> 'id' = 'business-free'
        and coalesce((p ->> 'archived')::boolean, false) = false limit 1;
  end if;
  if selected_plan is not null then
    post_limit := pg_catalog.round((selected_plan ->> 'jobPostLimit')::numeric)::integer;
    if post_limit is null then raise exception 'Invalid business posting limit'; end if;
  end if;
  if post_limit < 0 then return new; end if;

  select count(*) into used_posts from public.business_work_posts
    where owner_user_id = new.owner_user_id
      and created_at >= pg_catalog.now() - pg_catalog.make_interval(days => window_days)
      and id is distinct from new.id;
  if used_posts >= post_limit then
    raise exception using errcode = 'P0001', message = 'BUSINESS_POST_LIMIT_REACHED';
  end if;
  return new;
end;
$$;

revoke all on function public.enforce_business_post_allowance() from public;
drop trigger if exists enforce_business_post_allowance on public.business_work_posts;
create trigger enforce_business_post_allowance
  before insert or update on public.business_work_posts
  for each row execute function public.enforce_business_post_allowance();
