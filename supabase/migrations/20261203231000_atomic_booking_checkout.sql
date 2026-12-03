-- Restore the existing Select feature's missing schema before sharing the
-- fulfillment transaction between normal and admin-selected bookings.
alter table public.service_inquiries
  add column if not exists admin_posted boolean not null default false,
  add column if not exists admin_posted_by uuid references auth.users(id) on delete set null,
  add column if not exists anyjob_select boolean not null default false,
  add column if not exists select_quote_recipient_email text,
  add column if not exists select_quote_recipient_name text,
  add column if not exists select_quote_note text,
  add column if not exists select_quote_selected_bid_id uuid references public.bids(id) on delete set null,
  add column if not exists select_quote_selected_at timestamptz,
  add column if not exists select_quote_payment_status text not null default 'unpaid';

create table if not exists public.admin_select_quote_acceptances (
  id uuid primary key default gen_random_uuid(),
  inquiry_id uuid not null references public.service_inquiries(id) on delete cascade,
  bid_id uuid not null references public.bids(id) on delete cascade,
  recipient_email text not null,
  token text not null unique,
  status text not null default 'emailed' check(status in ('emailed','selected','paid','expired')),
  selected_at timestamptz,
  paid_at timestamptz,
  stripe_checkout_session_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  metadata jsonb not null default '{}'::jsonb
);
create index if not exists idx_admin_select_quote_acceptances_inquiry on public.admin_select_quote_acceptances(inquiry_id,created_at desc);
create index if not exists idx_admin_select_quote_acceptances_bid on public.admin_select_quote_acceptances(bid_id);
alter table public.admin_select_quote_acceptances enable row level security;
revoke all on public.admin_select_quote_acceptances from public, anon, authenticated;
grant select,insert,update,delete on public.admin_select_quote_acceptances to service_role;

-- Called only after a trusted server has retrieved a paid Stripe session and
-- checked its metadata. Browser roles cannot assert that money was received.
create or replace function public.fulfill_booking_checkout(
  p_bid_id uuid, p_inquiry_id uuid, p_buyer_id uuid, p_provider_id uuid,
  p_session_id text, p_amount_minor bigint, p_currency text, p_quote_amount numeric,
  p_visit_code text, p_payment_intent_id text default null,
  p_selection_id uuid default null, p_selection_token text default null
) returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  inquiry public.service_inquiries%rowtype;
  bid public.bids%rowtype;
  conversation public.eloo_conversations%rowtype;
  receipt public.payment_transactions%rowtype;
  selection public.admin_select_quote_acceptances%rowtype;
  expected_minor bigint;
  kind text := case when p_selection_id is null then 'booking_token' else 'anyjob_select_booking_token' end;
begin
  if p_session_id is null or p_session_id not like 'cs_%' or p_buyer_id is null or p_provider_id is null
    or p_buyer_id = p_provider_id or p_quote_amount is null or p_quote_amount::text in ('NaN','Infinity','-Infinity')
    or p_quote_amount <= 0 or p_amount_minor is null or p_amount_minor <= 0 or p_currency is distinct from 'EUR'
    or p_visit_code is null or p_visit_code !~ '^[0-9]{4}$' then
    raise exception using errcode='22023',message='BOOKING_INVALID_PAYMENT';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('booking-checkout:' || p_session_id,0));
  select * into inquiry from public.service_inquiries where id=p_inquiry_id for update;
  select * into bid from public.bids where id=p_bid_id for update;
  if inquiry.id is null or bid.id is null or bid.inquiry_id is distinct from inquiry.id
    or inquiry.user_id is distinct from p_buyer_id or bid.provider_id is distinct from p_provider_id then
    raise exception using errcode='P0002',message='BOOKING_NOT_FOUND';
  end if;
  expected_minor := round(greatest(bid.amount * 0.2,20) * 100)::bigint;
  if bid.amount is distinct from p_quote_amount or expected_minor is distinct from p_amount_minor then
    raise exception using errcode='22023',message='BOOKING_PAYMENT_MISMATCH';
  end if;
  if p_selection_id is not null then
    select * into selection from public.admin_select_quote_acceptances where id=p_selection_id for update;
    if selection.id is null or selection.inquiry_id is distinct from inquiry.id or selection.bid_id is distinct from bid.id
      or p_selection_token is null or selection.token is distinct from p_selection_token then
      raise exception using errcode='22023',message='BOOKING_SELECTION_MISMATCH';
    end if;
  end if;
  select * into receipt from public.payment_transactions where stripe_checkout_session_id=p_session_id for update;
  if receipt.id is not null then
    if receipt.kind is distinct from kind or receipt.source_id is distinct from bid.id::text
      or receipt.user_id is distinct from p_buyer_id or receipt.counterparty_user_id is distinct from p_provider_id
      or receipt.amount is distinct from (p_amount_minor::numeric/100) or receipt.currency is distinct from p_currency
      or receipt.status is distinct from 'paid' or receipt.refunded_amount > 0
      or receipt.metadata->>'booking_fulfilled' is distinct from 'true'
      or (p_selection_id is not null and (selection.status <> 'paid' or selection.stripe_checkout_session_id is distinct from p_session_id)) then
      raise exception using errcode='P0001',message='BOOKING_RECONCILIATION_REQUIRED';
    end if;
    select * into conversation from public.eloo_conversations where inquiry_id=inquiry.id and bid_id=bid.id
      and client_id=p_buyer_id and provider_id=p_provider_id and is_active=true;
    if conversation.id is null or bid.status not in ('accepted','in_progress','completed') then
      raise exception using errcode='P0001',message='BOOKING_RECONCILIATION_REQUIRED';
    end if;
    return jsonb_build_object('bid',to_jsonb(bid),'conversation',to_jsonb(conversation),'transactionId',receipt.id,'changed',false);
  end if;
  if bid.status <> 'pending' or exists(select 1 from public.bids where inquiry_id=inquiry.id and id<>bid.id and status in ('accepted','in_progress','completed'))
    or not (inquiry.status::text in ('approved','submitted') or (inquiry.request_visibility='private' and inquiry.status::text='pending')) then
    raise exception using errcode='P0001',message='BOOKING_NO_LONGER_OPEN';
  end if;
  if inquiry.request_visibility='private' and (inquiry.provider_decision_status is distinct from 'accepted' or inquiry.target_provider_id is distinct from p_provider_id) then
    raise exception using errcode='P0001',message='BOOKING_PROVIDER_NOT_ACCEPTED';
  end if;
  if p_selection_id is not null and selection.status not in ('emailed','selected') then
    raise exception using errcode='P0001',message='BOOKING_SELECTION_CLOSED';
  end if;
  if exists(select 1 from public.user_blocks where (blocker_id=p_buyer_id and blocked_user_id=p_provider_id) or (blocker_id=p_provider_id and blocked_user_id=p_buyer_id)) then
    raise exception using errcode='P0001',message='BOOKING_PARTICIPANT_BLOCKED';
  end if;
  select * into conversation from public.eloo_conversations where inquiry_id=inquiry.id and is_active=true for update;
  if conversation.id is not null and (conversation.client_id is distinct from p_buyer_id or conversation.provider_id is distinct from p_provider_id) then
    raise exception using errcode='P0001',message='BOOKING_CONVERSATION_CONFLICT';
  end if;
  update public.bids set status='accepted',accepted_at=now(),visit_verification_code=p_visit_code,
    visit_verification_code_created_at=now(),updated_at=now() where id=bid.id returning * into bid;
  update public.bids set status='rejected',rejected_at=now(),updated_at=now() where inquiry_id=inquiry.id and id<>bid.id and status='pending';
  update public.service_inquiries set status='bid_accepted',matched_provider_ids=array[p_provider_id],updated_at=now() where id=inquiry.id;
  if conversation.id is null then
    insert into public.eloo_conversations(client_id,provider_id,bid_id,inquiry_id,is_active,last_message_at)
      values(p_buyer_id,p_provider_id,bid.id,inquiry.id,true,now()) returning * into conversation;
  else
    update public.eloo_conversations set bid_id=bid.id,last_message_at=now() where id=conversation.id returning * into conversation;
  end if;
  insert into public.eloo_messages(conversation_id,sender_id,content)
    values(conversation.id,p_buyer_id,'Booking confirmed: the AnyJob booking fee has been paid. Use this conversation to coordinate the service.');
  insert into public.payment_transactions(kind,source_id,user_id,counterparty_user_id,amount,currency,status,description,
    stripe_checkout_session_id,stripe_payment_intent_id,metadata,reconciled_at,updated_at)
    values(kind,bid.id::text,p_buyer_id,p_provider_id,p_amount_minor::numeric/100,p_currency,'paid','Booking fee for request ' || inquiry.id::text,
      p_session_id,p_payment_intent_id,jsonb_build_object('inquiry_id',inquiry.id,'selection_id',p_selection_id,'booking_fulfilled',true),now(),now()) returning * into receipt;
  if p_selection_id is not null then
    update public.admin_select_quote_acceptances set status='paid',paid_at=now(),stripe_checkout_session_id=p_session_id,updated_at=now() where id=selection.id;
    update public.service_inquiries set select_quote_payment_status='paid',select_quote_selected_bid_id=bid.id,
      select_quote_selected_at=coalesce(selection.selected_at,now()) where id=inquiry.id;
    if inquiry.admin_posted_by is not null then
      insert into public.eloo_notifications(user_id,title,message,type,action_url,is_read,data)
        values(inquiry.admin_posted_by,'AnyJob Select payment received','The selected booking fee has been paid.','anyjob_select_quote_paid',
          '/admin/jobs?tab=all&q=' || left(inquiry.id::text,8),false,jsonb_build_object('inquiry_id',inquiry.id,'bid_id',bid.id,'selection_id',selection.id,'stripe_checkout_session_id',p_session_id));
    end if;
  end if;
  return jsonb_build_object('bid',to_jsonb(bid),'conversation',to_jsonb(conversation),'transactionId',receipt.id,'changed',true);
end;
$$;
revoke all on function public.fulfill_booking_checkout(uuid,uuid,uuid,uuid,text,bigint,text,numeric,text,text,uuid,text) from public,anon,authenticated;
grant execute on function public.fulfill_booking_checkout(uuid,uuid,uuid,uuid,text,bigint,text,numeric,text,text,uuid,text) to service_role;
