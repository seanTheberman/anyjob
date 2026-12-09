-- Only the trusted server can configure/read the Stripe signing credential.
-- This lets provisioning use Vercel's existing sensitive Stripe key in place.
create or replace function public.get_booking_webhook_config()
returns jsonb language sql security definer set search_path='' as $$
  select decrypted_secret::jsonb from vault.decrypted_secrets
    where name='anyjob_booking_webhook_config';
$$;
create or replace function public.save_booking_webhook_config(p_config jsonb)
returns boolean language plpgsql security definer set search_path='' as $$
declare existing jsonb;
begin
  if p_config->>'secret' not like 'whsec_%' or p_config->>'endpointId' not like 'we_%'
    or p_config->>'url' is distinct from 'https://www.anyjob.ie/api/payments/booking-webhook'
    or p_config->>'secret' is null or p_config->>'endpointId' is null then
    raise exception 'Invalid booking webhook configuration';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('anyjob-booking-webhook-config',0));
  existing:=public.get_booking_webhook_config();
  if existing is not null then
    if existing is distinct from p_config then raise exception 'Booking webhook already configured'; end if;
    return true;
  end if;
  perform vault.create_secret(p_config::text,'anyjob_booking_webhook_config','AnyJob Stripe booking webhook signing credential');
  return true;
end;
$$;
revoke all on function public.get_booking_webhook_config() from public,anon,authenticated;
revoke all on function public.save_booking_webhook_config(jsonb) from public,anon,authenticated;
grant execute on function public.get_booking_webhook_config() to service_role;
grant execute on function public.save_booking_webhook_config(jsonb) to service_role;
