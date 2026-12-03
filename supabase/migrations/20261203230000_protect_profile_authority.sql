-- Signup metadata is user controlled; administrative roles must be assigned by trusted server operations.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  profile_role public.user_profiles.role%type;
begin
  if new.raw_user_meta_data->>'role' in ('provider', 'seller') then
    profile_role := 'seller';
  else
    profile_role := 'buyer';
  end if;
  insert into public.user_profiles (id, role, email, full_name)
  values (new.id, profile_role, new.email, coalesce(new.raw_user_meta_data->>'full_name', ''))
  on conflict (id) do nothing;
  return new;
end;
$$;

create or replace function public.handle_new_eloo_user()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  profile_role public.eloo_profiles.role%type;
begin
  if new.raw_user_meta_data->>'role' in ('provider', 'seller') then
    profile_role := 'provider';
  else
    profile_role := 'client';
  end if;
  insert into public.eloo_profiles (id, role, email, first_name, last_name)
  values (new.id, profile_role, new.email,
    coalesce(new.raw_user_meta_data->>'first_name', ''), coalesce(new.raw_user_meta_data->>'last_name', ''))
  on conflict (id) do nothing;
  return new;
end;
$$;

create or replace function public.protect_profile_authority()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare
  incoming jsonb := to_jsonb(new);
  previous jsonb;
  field text;
  protected_fields text[] := array[
    'id', 'role', 'email', 'is_active', 'is_verified', 'email_verified', 'phone_verified',
    'kyc_status', 'kyc_verified_at', 'kyc_approved_at', 'kyc_approved_by',
    'approved_at', 'approved_by', 'rejection_reason', 'background_check_status',
    'rating', 'total_jobs', 'stripe_account_id', 'has_business_profile', 'business_registration_status',
    'country', 'country_code', 'region', 'location_verified_at', 'created_at'
  ];
begin
  -- Use the database role, not client-supplied user metadata or an editable profile role.
  if current_user not in ('anon', 'authenticated') then return new; end if;
  if tg_table_name = 'sellers' then protected_fields := protected_fields || array['status']; end if;
  if tg_op = 'UPDATE' then
    previous := to_jsonb(old);
    foreach field in array protected_fields loop
      if incoming->field is distinct from previous->field then
        -- Legacy signup upserts these before the trusted server persists its signed location.
        -- Ignore the untrusted copy; do not block signup or accept it as verified location.
        if tg_table_name = 'eloo_profiles' and field = any(array['country','country_code','region','location_verified_at']) then
          incoming := jsonb_set(incoming, array[field], previous->field);
          new := jsonb_populate_record(new, incoming);
          continue;
        end if;
        -- Submission requests review; it never grants verified/approved status.
        if field = 'kyc_status' and incoming->>field = 'submitted'
          and coalesce(previous->>field, 'not_started') in ('not_started','rejected') then
          continue;
        end if;
        raise exception 'Protected profile field cannot be changed directly: %', field using errcode = '42501';
      end if;
    end loop;
  else
    if coalesce(incoming->>'role', '') not in ('', 'buyer', 'seller', 'client', 'provider')
      or coalesce(incoming->>'status', 'pending') <> 'pending'
      or coalesce(incoming->>'is_active', 'true') <> 'true'
      or coalesce(incoming->>'kyc_status', 'not_started') not in ('not_started','submitted')
      or coalesce(incoming->>'background_check_status', 'pending') <> 'pending'
      or coalesce(incoming->>'business_registration_status', 'not_started') <> 'not_started'
      or coalesce((incoming->>'rating')::numeric, 0) <> 0
      or coalesce((incoming->>'total_jobs')::numeric, 0) <> 0 then
      raise exception 'Privileged profile state cannot be created directly' using errcode = '42501';
    end if;
    foreach field in array array['is_verified', 'email_verified', 'phone_verified', 'has_business_profile'] loop
      if coalesce(incoming->>field, 'false') <> 'false' then
        raise exception 'Verified profile state cannot be created directly' using errcode = '42501';
      end if;
    end loop;
    foreach field in array array['approved_at', 'approved_by', 'kyc_verified_at', 'kyc_approved_at', 'kyc_approved_by', 'stripe_account_id'] loop
      if incoming->>field is not null then
        raise exception 'Protected profile field cannot be supplied directly: %', field using errcode = '42501';
      end if;
    end loop;
  end if;
  return new;
end;
$$;

do $$
declare profile_table text;
begin
  foreach profile_table in array array['user_profiles', 'eloo_profiles', 'sellers', 'buyers'] loop
    execute format('drop trigger if exists protect_profile_authority on public.%I', profile_table);
    execute format('create trigger protect_profile_authority before insert or update on public.%I for each row execute function public.protect_profile_authority()', profile_table);
  end loop;
end;
$$;

revoke all on function public.protect_profile_authority() from public, anon, authenticated;
revoke all on function public.handle_new_user() from public, anon, authenticated;
revoke all on function public.handle_new_eloo_user() from public, anon, authenticated;
