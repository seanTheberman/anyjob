alter table public.service_questions add column if not exists subcategory_slug text;
alter table public.service_inquiries add column if not exists service_answers jsonb not null default '[]'::jsonb;
alter table public.service_inquiries add column if not exists fulfillment_mode text not null default 'in_person' check (fulfillment_mode in ('online','in_person'));
-- Editing is handled through the authenticated admin API and its service role.
revoke insert,update,delete on public.service_questions from anon,authenticated;
grant select on public.service_questions to anon,authenticated;
grant all on public.service_questions to service_role;

create or replace function private.apply_inquiry_market_location()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  market_location public.user_market_locations%rowtype;
begin
  -- Only the service-role admin endpoint may assert a customer's job location.
  -- Do not relax authenticated customer location verification or record fake GPS.
  if auth.role() = 'service_role' and new.admin_posted is true and new.anyjob_select is true then
    if new.admin_posted_by is distinct from new.user_id or not exists (
      select 1 from public.eloo_profiles ep
      full join public.user_profiles up on up.id = ep.id
      where coalesce(ep.id, up.id) = new.admin_posted_by
        and lower(coalesce(ep.role::text, up.role::text, '')) = 'admin'
    ) then
      raise exception 'Admin authority required for manual job location' using errcode = '42501';
    end if;
    if new.country_code is distinct from 'IE' or nullif(btrim(new.city), '') is null then
      raise exception 'Enter the job city or area in Ireland' using errcode = '22023';
    end if;
    new.country := 'Ireland';
    new.city := btrim(new.city);
    new.region := null;
    new.coarse_location_label := new.city;
    new.coarse_latitude := null;
    new.coarse_longitude := null;
    new.location_accuracy_meters := null;
    new.location_verified_at := null;
    return new;
  end if;

  select * into market_location
  from public.user_market_locations
  where user_id = new.user_id;

  if not found then
    raise exception 'Verified marketplace location is required before posting a job';
  end if;

  new.country_code := market_location.country_code;
  new.country := market_location.country_name;
  new.region := market_location.region;
  new.city := coalesce(market_location.city, new.city);
  new.postal_code := coalesce(market_location.postal_code, new.postal_code);
  new.coarse_latitude := market_location.coarse_latitude;
  new.coarse_longitude := market_location.coarse_longitude;
  new.location_accuracy_meters := market_location.accuracy_meters;
  new.coarse_location_label := concat_ws(
    ', ',
    market_location.city,
    case
      when nullif(market_location.postal_code, '') is not null
        then left(market_location.postal_code, 3) || ' area'
      else null
    end
  );
  new.location_verified_at := market_location.verified_at;
  if new.fulfillment_mode = 'online' then
    new.address := 'Online';
    new.postal_code := null;
    new.latitude := null;
    new.longitude := null;
    new.coarse_latitude := null;
    new.coarse_longitude := null;
    new.location_accuracy_meters := null;
    new.coarse_location_label := 'Online';
  end if;
  return new;
end;
$$;


-- Free-text answers can contain contact details or addresses. Keep their snapshots
-- out of public inquiry rows atomically, including direct database reads.
create table public.inquiry_service_answers (
  inquiry_id uuid primary key references public.service_inquiries(id) on delete cascade deferrable initially deferred,
  answers jsonb not null check(jsonb_typeof(answers) = 'array')
);
alter table public.inquiry_service_answers enable row level security;
revoke all on public.inquiry_service_answers from public,anon,authenticated;
grant all on public.inquiry_service_answers to service_role;
create or replace function private.store_inquiry_service_answers() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.service_answers is not distinct from old.service_answers then return new; end if;
  if new.service_answers = '[]'::jsonb then return new; end if;
  if auth.role() is distinct from 'service_role' then
    raise exception 'Service answers must be submitted through the request API' using errcode='42501';
  end if;
  if jsonb_typeof(new.service_answers) <> 'array' then raise exception 'Invalid service answers'; end if;
  insert into public.inquiry_service_answers(inquiry_id,answers) values(new.id,new.service_answers)
  on conflict(inquiry_id) do update set answers=excluded.answers;
  select coalesce(jsonb_agg(answer),'[]'::jsonb) into new.service_answers
  from jsonb_array_elements(new.service_answers) as answer where answer->>'private' = 'false';
  return new;
end; $$;
revoke all on function private.store_inquiry_service_answers() from public,anon,authenticated;
create trigger store_inquiry_service_answers before insert or update of service_answers on public.service_inquiries
for each row execute function private.store_inquiry_service_answers();
-- Changing a request to online must also clear its previous physical location.
drop trigger if exists service_inquiries_verified_market_location on public.service_inquiries;
create trigger service_inquiries_verified_market_location before insert or update of user_id,fulfillment_mode on public.service_inquiries
for each row execute function private.apply_inquiry_market_location();
