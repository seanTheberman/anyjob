-- Vercel Hobby cannot schedule sub-daily cron jobs. Keep the durable retry
-- worker on the existing Supabase project, with its credential in Vault.
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

create or replace function public.run_notification_dispatch_cron()
returns bigint language plpgsql security definer set search_path='' as $$
declare cron_secret text;
begin
  select decrypted_secret into cron_secret from vault.decrypted_secrets
    where name='anyjob_notification_cron_secret';
  if cron_secret is null or length(cron_secret)<32 then
    raise exception 'Notification cron secret is not configured';
  end if;
  return net.http_get(
    url := 'https://www.anyjob.ie/api/cron/payment-notifications',
    headers := jsonb_build_object('Authorization','Bearer ' || cron_secret),
    timeout_milliseconds := 45000
  );
end;
$$;
revoke all on function public.run_notification_dispatch_cron() from public,anon,authenticated,service_role;
revoke all on all tables in schema net from anon,authenticated;

select cron.schedule('anyjob-notification-retries','*/5 * * * *',
  'select public.run_notification_dispatch_cron();');
-- Activate only after the main-branch web deployment and its secret are verified.
select cron.alter_job(jobid,active:=false) from cron.job where jobname='anyjob-notification-retries';
