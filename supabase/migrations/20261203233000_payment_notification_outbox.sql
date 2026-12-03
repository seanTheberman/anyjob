-- Persist payment notifications in the same transaction as the receipt. A lost
-- HTTP response or stopped process must not lose the event or duplicate it.
create table if not exists public.payment_notification_events (
  id uuid primary key default gen_random_uuid(),
  transaction_id uuid not null unique references public.payment_transactions(id),
  payload jsonb not null,
  status text not null default 'pending' check(status in ('pending','processing','delivered')),
  attempts integer not null default 0,
  available_at timestamptz not null default now(),
  lease_token uuid,
  last_error text,
  created_at timestamptz not null default now(),
  delivered_at timestamptz
);
alter table public.payment_notification_events enable row level security;
revoke all on public.payment_notification_events from public,anon,authenticated;
grant all on public.payment_notification_events to service_role;
create index if not exists payment_notification_due on public.payment_notification_events(available_at) where status <> 'delivered';

create or replace function public.enqueue_payment_notification() returns trigger language plpgsql set search_path='' as $$
declare payload jsonb;
begin
  if new.status <> 'paid' or new.metadata->>'reconciliation_required' = 'true' then return new; end if;
  if new.kind in ('booking_token','anyjob_select_booking_token') and new.metadata->>'booking_fulfilled' = 'true' then
    payload := jsonb_build_object('action','job_payment_accepted','jobId',new.metadata->>'inquiry_id',
      'inquiryId',new.metadata->>'inquiry_id','bidId',new.source_id,'buyerUserId',new.user_id,
      'providerUserId',new.counterparty_user_id,'status','bid_accepted');
  elsif new.kind='shift_escrow' and new.metadata->>'shift_fulfilled' = 'true' then
    payload := jsonb_build_object('action','shift_payment_received','applicationId',new.metadata->>'shift_application_id',
      'postId',new.metadata->>'post_id','ownerUserId',new.user_id,'providerUserId',new.counterparty_user_id);
  else return new;
  end if;
  insert into public.payment_notification_events(transaction_id,payload)
    values(new.id,payload || jsonb_build_object('eventId',new.id)) on conflict(transaction_id) do nothing;
  return new;
end; $$;
drop trigger if exists enqueue_payment_notification on public.payment_transactions;
create trigger enqueue_payment_notification after insert on public.payment_transactions for each row execute function public.enqueue_payment_notification();

create or replace function public.claim_payment_notification_events(p_transaction_id uuid default null,p_limit integer default 20)
returns setof public.payment_notification_events language sql set search_path='' as $$
  update public.payment_notification_events e set status='processing',attempts=e.attempts+1,
    available_at=now()+interval '2 minutes',lease_token=gen_random_uuid()
  where e.id in (select id from public.payment_notification_events where status<>'delivered'
    and available_at<=now() and (p_transaction_id is null or transaction_id=p_transaction_id)
    order by available_at,id limit greatest(1,least(coalesce(p_limit,20),50)) for update skip locked)
  returning e.*;
$$;
revoke all on function public.claim_payment_notification_events(uuid,integer) from public,anon,authenticated;
grant execute on function public.claim_payment_notification_events(uuid,integer) to service_role;
