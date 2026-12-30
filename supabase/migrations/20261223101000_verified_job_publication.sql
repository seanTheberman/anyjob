-- Opt-in from the request API only. Do not publish existing pending jobs.
alter table public.service_inquiries add column if not exists auto_published boolean not null default false;

create or replace function private.check_job_publication() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  approved constant text[] := array['approved','confirmed','verified','manual_override','manually_verified'];
begin
  if tg_op = 'UPDATE' then
    if new.auto_published is distinct from old.auto_published or
       (old.auto_published and auth.role() in ('authenticated','anon') and
        (to_jsonb(new) - 'updated_at') is distinct from (to_jsonb(old) - 'updated_at')) then
      raise exception 'Published job changes require the job API' using errcode='42501';
    end if;
    return new;
  end if;
  if not new.auto_published then return new; end if;
  if auth.role() is distinct from 'service_role' then
    raise exception 'Publication requires the job API' using errcode='42501';
  end if;
  new.auto_published := false;
  begin
    if new.status::text = 'pending' and new.request_visibility = 'public'
      and new.target_provider_id is null and new.provider_decision_status = 'not_required'
      and not coalesce(new.admin_posted,false) and not coalesce(new.anyjob_select,false)
      and new.location_verified_at is not null and new.country_code is not null
      and new.preferred_date >= (now() at time zone 'Europe/Dublin')::date
      and exists (
        select 1 from public.buyers b
        join public.eloo_profiles p on p.id = b.id
        join auth.users u on u.id = b.id
        join public.user_profiles account on account.id = b.id and account.is_active is true
        where b.id = new.user_id
          -- Older schemas also have flags on buyers and eloo_profiles.
          and (not (to_jsonb(b) ? 'is_active') or (to_jsonb(b)->>'is_active')::boolean is true)
          and (not (to_jsonb(p) ? 'is_active') or (to_jsonb(p)->>'is_active')::boolean is true)
          and u.email_confirmed_at is not null and u.deleted_at is null
          and (u.banned_until is null or u.banned_until <= now())
          and lower(b.kyc_status::text) = any(approved)
          and (p.kyc_status is null or lower(p.kyc_status::text) = any(approved)
               or p.kyc_status::text = 'not_started')
      )
      and not exists (select 1 from public.admin_user_flags where user_id = new.user_id
        and (status <> 'active' or risk_override in ('Medium','High')))
      and not exists (select 1 from public.sellers where id = new.user_id and status::text in ('suspended','blocked','rejected'))
    then
      new.auto_published := true;
      new.status := 'submitted';
    end if;
  exception when undefined_table or undefined_column or insufficient_privilege then
    -- A missing approval source must never promote a job or lose the submission.
    new.auto_published := false;
    new.status := 'pending';
    raise warning 'Automatic job publication unavailable (%)', sqlstate;
  end;
  return new;
end $$;
revoke all on function private.check_job_publication() from public,anon,authenticated;
-- Runs after service_inquiries_verified_market_location.
drop trigger if exists zz_check_job_publication on public.service_inquiries;
create trigger zz_check_job_publication before insert or update on public.service_inquiries
for each row execute function private.check_job_publication();

-- A zero-photo declaration must not let unreviewed media appear later.
create or replace function private.check_published_job_image() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.inquiry_id is not null and exists (
    select 1 from public.service_inquiries where id=new.inquiry_id and auto_published and status::text in ('submitted','approved')
  ) then
    raise exception 'Photos on live jobs require review' using errcode='42501';
  end if;
  return new;
end $$;
revoke all on function private.check_published_job_image() from public,anon,authenticated;
drop trigger if exists check_published_job_image on public.user_images;
create trigger check_published_job_image before insert or update on public.user_images
for each row execute function private.check_published_job_image();
