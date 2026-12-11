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
  return new;
end;
$$;

