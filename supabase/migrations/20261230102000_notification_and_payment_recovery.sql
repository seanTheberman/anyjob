-- The legacy 'delivered' value describes an old handoff, not a delivery receipt.
alter table public.payment_notification_events
  add column dispatch_id uuid references public.notification_dispatch_events(id),
  drop constraint payment_notification_events_status_check,
  add constraint payment_notification_events_status_check check(status in ('pending','processing','queued','delivered'));
drop index public.payment_notification_due;
create index payment_notification_due on public.payment_notification_events(available_at)
  where status in ('pending','processing');

-- Commit the handoff in a single call, without a separate claim write or a gap
-- between persistence and acknowledgement. Older workers cannot re-claim it.
create function public.queue_due_payment_notifications(p_transaction_id uuid default null)
returns table(dispatch_id uuid) language plpgsql set search_path='' as $$
declare ev public.payment_notification_events; work uuid;
begin
  for ev in select e.* from public.payment_notification_events e
    where e.status in ('pending','processing') and e.available_at<=now()
      and (p_transaction_id is null or e.transaction_id=p_transaction_id)
    order by e.available_at,e.id limit 20 for update skip locked
  loop
    insert into public.notification_dispatch_events(action,payload)
      values(ev.payload->>'action',ev.payload||jsonb_build_object('changedAt',ev.created_at,'tenantSlug','default'))
      returning id into strict work;
    update public.payment_notification_events set dispatch_id=work,status='queued',
      attempts=attempts+1,lease_token=null,last_error=null where id=ev.id;
    dispatch_id:=work;
    return next;
  end loop;
end $$;
revoke all on function public.queue_due_payment_notifications(uuid) from public,anon,authenticated;
grant execute on function public.queue_due_payment_notifications(uuid) to service_role;
create or replace function public.claim_payment_notification_events(p_transaction_id uuid default null,p_limit integer default 20)
returns setof public.payment_notification_events language sql set search_path='' as $$
  update public.payment_notification_events e set status='processing',attempts=e.attempts+1,
    available_at=now()+interval '2 minutes',lease_token=gen_random_uuid()
  where e.id in (select id from public.payment_notification_events where status in ('pending','processing')
    and available_at<=now() and (p_transaction_id is null or transaction_id=p_transaction_id)
    order by available_at,id limit greatest(1,least(coalesce(p_limit,20),50)) for update skip locked)
  returning e.*;
$$;

-- Store only verified paid webhook failures. Matching a later receipt clears the
-- missing-receipt signal without deleting evidence or writing on every success.
create table public.paid_webhook_failures(
  session_id text primary key, event_id text not null, first_seen timestamptz not null default now()
);
alter table public.paid_webhook_failures enable row level security;
revoke all on public.paid_webhook_failures from public,anon,authenticated;
grant select,insert on public.paid_webhook_failures to service_role;

create function public.payment_review_summary() returns jsonb language sql stable set search_path='' as $$
  select jsonb_build_object(
    'unmatched',(select count(*) from public.paid_webhook_failures f
      where not exists(select 1 from public.payment_transactions t where t.stripe_checkout_session_id=f.session_id)),
    'review',(select count(*) from public.payment_transactions t
      where t.status='paid' and coalesce(t.refunded_amount,0)<t.amount
      and (t.metadata->>'reconciliation_required'='true' or
        (t.kind in ('booking_token','anyjob_select_booking_token') and t.metadata->>'booking_fulfilled'='false')
        or (t.kind='shift_escrow' and t.metadata->>'shift_fulfilled'='false'))),
    'pending',(select count(*) from public.payment_notification_events where status in ('pending','processing')),
    'unaccepted',(select count(*) from public.notification_dispatch_events d
      join public.payment_notification_events e on e.dispatch_id=d.id where d.status in ('pending','processing')),
    'dead',(select count(*) from public.notification_dispatch_events d
      join public.payment_notification_events e on e.dispatch_id=d.id where d.status='dead_letter')
  );
$$;
revoke all on function public.payment_review_summary() from public,anon,authenticated;
grant execute on function public.payment_review_summary() to service_role;

create index dispatch_push_receipts on public.notification_dispatch_events(accepted_at)
  where action='expo_receipts' and status='accepted';

create function public.outbox_review_summary() returns jsonb language sql stable set search_path='' as $$
  select jsonb_build_object(
    'push',(select jsonb_build_object(
      'accepted',coalesce(sum((payload->>'accepted')::int),0),
      'rejected',coalesce(sum((payload->>'rejected')::int),0))
        from public.notification_dispatch_events where action='expo_receipts' and status='accepted'
          and accepted_at>=now()-interval '7 days'),
    'sending',count(*) filter(where status='sending'),
    'uncertain',count(*) filter(where send_after='infinity'::timestamptz and
      (status='failed' or (status='sending' and updated_at<now()-interval '5 minutes'))),
    'exhausted',count(*) filter(where send_after<>'infinity'::timestamptz and
      (attempts>=5 or created_at<now()-interval '14 days')),
    'due',count(*) filter(where send_after<=now() and attempts<5 and created_at>=now()-interval '14 days')
  ) from public.email_outbox where status in ('pending','failed','sending');
$$;
revoke all on function public.outbox_review_summary() from public,anon,authenticated;
grant execute on function public.outbox_review_summary() to service_role;

-- Support batched historical receipt lookups without scanning unrelated payments.
create index payment_booking_source_idx on public.payment_transactions(source_id)
  where kind in ('booking_token','anyjob_select_booking_token');
