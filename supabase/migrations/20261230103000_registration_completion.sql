-- Invoker rights, service-role-only. Auth signup remains separate. A signed-in
-- owner can retry missing setup, but cannot replace an existing role record.
create function public.complete_market_registration(p_location jsonb,p_account jsonb,p_provider jsonb,p_shift jsonb,p_marketing boolean)
returns boolean language plpgsql set search_path='' as $$
declare
  uid uuid := (p_account->>'id')::uuid;
  fields text; profile public.eloo_profiles;
  loc public.user_market_locations;
  town text := p_account->>'city';
  postal text := p_account->>'postal_code';
  area text := p_account->>'region';
begin
  select * into strict profile from public.eloo_profiles where id=uid for update;
  if profile.role::text='admin' or (to_jsonb(profile)->>'is_active')::boolean is false
    or not exists(select 1 from public.user_profiles where id=uid and role::text<>'admin' and is_active is true)
    or exists(select 1 from public.admin_user_flags where user_id=uid and status='blocked')
    then raise exception 'ACCOUNT_UNAVAILABLE'; end if;
  loc := jsonb_populate_record(null::public.user_market_locations,p_location);
  if loc.user_id is distinct from uid or loc.country_code is distinct from p_account->>'country_code'
    then raise exception 'INVALID_MARKET'; end if;
  if p_provider is null then
    perform private.insert_market_row('public.buyers',p_account);
  else
    if (p_provider->>'id')::uuid is distinct from uid or p_account->>'status' is distinct from 'pending'
      or p_provider->>'role' is distinct from 'provider' then raise exception 'INVALID_REGISTRATION'; end if;
    perform private.insert_market_row('public.sellers',p_account);
    -- Update only the columns supplied by the server and retain all unrelated flags.
    select string_agg(format('%I',k),',' order by k) into fields from jsonb_object_keys(p_provider) k where k<>'id';
    execute format('update public.eloo_profiles set (%s)=(select %s from jsonb_populate_record(null::public.eloo_profiles,$1)) where id=$2',fields,fields)
      using p_provider,uid;
    if p_shift is not null then
      if (p_shift->>'user_id')::uuid is distinct from uid or (p_shift->>'provider_profile_id')::uuid is distinct from uid
        then raise exception 'INVALID_REGISTRATION'; end if;
      perform private.insert_market_row('public.shift_worker_profiles',p_shift);
    end if;
  end if;
  -- Mirror the existing verified market propagation in this transaction.
  -- New account rows already carry their location. Only sync other profiles.
  insert into public.user_market_locations(user_id,country_code,country_name,region,city,postal_code,
    coarse_latitude,coarse_longitude,accuracy_meters,ip_country_code,gps_country_code,verification_source,verified_at,updated_at)
  values(uid,loc.country_code,loc.country_name,loc.region,loc.city,loc.postal_code,loc.coarse_latitude,
    loc.coarse_longitude,loc.accuracy_meters,loc.ip_country_code,loc.gps_country_code,loc.verification_source,now(),now())
  on conflict(user_id) do update set country_code=excluded.country_code,country_name=excluded.country_name,
    region=excluded.region,city=excluded.city,postal_code=excluded.postal_code,coarse_latitude=excluded.coarse_latitude,
    coarse_longitude=excluded.coarse_longitude,accuracy_meters=excluded.accuracy_meters,ip_country_code=excluded.ip_country_code,
    gps_country_code=excluded.gps_country_code,verification_source=excluded.verification_source,verified_at=now(),updated_at=now();
  if p_provider is null then
    update public.eloo_profiles set country=loc.country_name,country_code=loc.country_code,region=area,
      city=town,postal_code=postal,location_verified_at=now() where id=uid;
    update public.sellers set country=loc.country_name,country_code=loc.country_code,region=area,
      city=town,postal_code=coalesce(postal,postal_code),location_verified_at=now() where id=uid;
  else
    update public.buyers set country=loc.country_name,country_code=loc.country_code,region=area,
      city=town,postal_code=postal,location_verified_at=now() where id=uid;
  end if;
  update public.business_profiles set country=loc.country_name,country_code=loc.country_code,region=area,
    city=town,postal_code=postal,location_verified_at=now() where owner_user_id=uid;
  update public.shift_worker_profiles set country_code=loc.country_code where user_id=uid and country_code is distinct from loc.country_code;
  insert into public.user_notification_preferences(user_id,marketing_emails,marketing_consent_at)
    values(uid,p_marketing,case when p_marketing then now() end)
    on conflict(user_id) do update set marketing_emails=excluded.marketing_emails,marketing_consent_at=excluded.marketing_consent_at;
  return true;
end $$;
revoke all on function public.complete_market_registration(jsonb,jsonb,jsonb,jsonb,boolean) from public,anon,authenticated;
grant execute on function public.complete_market_registration(jsonb,jsonb,jsonb,jsonb,boolean) to service_role;

-- Read-only contract for the existing pre-build compatibility check.
create function public.market_recovery_ready() returns boolean language sql stable set search_path='' as $$
  select to_regprocedure('public.complete_market_registration(jsonb,jsonb,jsonb,jsonb,boolean)') is not null
    and to_regprocedure('public.submit_market_request(jsonb,text,text,boolean,text,jsonb)') is not null
    and to_regprocedure('public.apply_provider_review(uuid,uuid[],text,text)') is not null
    and to_regprocedure('public.queue_due_payment_notifications(uuid)') is not null
    and to_regprocedure('public.outbox_review_summary()') is not null
    and to_regprocedure('public.payment_review_summary()') is not null
    and to_regprocedure('public.booking_fee_account_v1(text)') is not null
    and to_regprocedure('public.fulfill_booking_checkout_ie1(uuid,uuid,uuid,uuid,text,bigint,text,numeric,integer,integer,boolean,text,text,uuid,text)') is not null;
$$;
revoke all on function public.market_recovery_ready() from public,anon,authenticated;
grant execute on function public.market_recovery_ready() to service_role;
