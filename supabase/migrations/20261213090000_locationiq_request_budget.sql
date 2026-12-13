-- Global server-side budget shared by every web/native instance. No addresses are stored.
create table if not exists private.locationiq_budget (
  id boolean primary key default true check(id), day date not null, day_count integer not null,
  minute timestamptz not null, minute_count integer not null, last_request timestamptz
);
revoke all on private.locationiq_budget from public, anon, authenticated;
create or replace function public.claim_locationiq_request() returns boolean
language plpgsql security definer set search_path = '' as $$
declare b private.locationiq_budget%rowtype; t timestamptz := clock_timestamp();
begin
  insert into private.locationiq_budget values(true,(t at time zone 'UTC')::date,0,date_trunc('minute',t),0,null) on conflict do nothing;
  select * into b from private.locationiq_budget where id for update;
  t := clock_timestamp();
  if b.day <> (t at time zone 'UTC')::date then b.day := (t at time zone 'UTC')::date; b.day_count := 0; end if;
  if b.minute <> date_trunc('minute',t) then b.minute := date_trunc('minute',t); b.minute_count := 0; end if;
  if b.day_count >= 4900 or b.minute_count >= 55 or b.last_request > t - interval '1 second' then return false; end if;
  update private.locationiq_budget set day=b.day,day_count=b.day_count+1,minute=b.minute,minute_count=b.minute_count+1,last_request=t where id;
  return true;
end; $$;
revoke all on function public.claim_locationiq_request() from public, anon, authenticated;
grant execute on function public.claim_locationiq_request() to service_role;
