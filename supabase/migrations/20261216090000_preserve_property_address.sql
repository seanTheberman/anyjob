-- Marketplace country stays verified; property address is independently confirmed by its owner.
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
  new.region := coalesce(new.region, market_location.region);
  new.city := coalesce(nullif(btrim(new.city), ''), market_location.city);
  -- A GPS postcode must never replace the property's user-confirmed postcode.
  new.postal_code := nullif(btrim(new.postal_code), '');
  new.coarse_latitude := null;
  new.coarse_longitude := null;
  new.location_accuracy_meters := null;
  new.coarse_location_label := concat_ws(
    ', ',
    new.city,
    case
      when nullif(new.postal_code, '') is not null
        then left(new.postal_code, 3) || ' area'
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

create or replace function private.apply_business_post_market_location()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  market_location public.user_market_locations%rowtype;
begin
  select * into market_location
  from public.user_market_locations
  where user_id = new.owner_user_id;

  if not found then
    raise exception 'Verified marketplace location is required before posting work';
  end if;

  new.country_code := market_location.country_code;
  new.country := market_location.country_name;
  new.region := coalesce(new.region, market_location.region);
  new.city := coalesce(nullif(btrim(new.city), ''), market_location.city);
  -- A GPS postcode must never replace the property's user-confirmed postcode.
  new.postal_code := nullif(btrim(new.postal_code), '');
  new.location_verified_at := market_location.verified_at;
  return new;
end;
$$;
