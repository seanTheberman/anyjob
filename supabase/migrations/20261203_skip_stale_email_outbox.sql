update public.email_outbox
set status = 'skipped',
    last_error = coalesce(last_error, 'Skipped by notification-system upgrade: email was pending for more than 14 days'),
    updated_at = now()
where status in ('pending', 'failed')
  and created_at < now() - interval '14 days';
