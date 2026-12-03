-- Settlement, wallet, accounting receipt and notification event commit together.
create or replace function public.fulfill_shift_checkout(
  p_payment_id uuid,p_application_id uuid,p_owner_id uuid,p_provider_id uuid,p_business_id uuid,p_post_id uuid,
  p_session_id text,p_intent_id text,p_amount_minor bigint,p_currency text
) returns jsonb language plpgsql set search_path='' as $$
declare payment public.shift_escrow_payments%rowtype; receipt public.payment_transactions%rowtype; result jsonb; reference text;
begin
  if p_session_id is null or p_session_id not like 'cs_%' or p_amount_minor is null or p_amount_minor<=0
    or p_currency is null or p_currency !~ '^[A-Z]{3}$' then
    raise exception using errcode='22023',message='SHIFT_INVALID_PAYMENT';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('shift-checkout:' || p_session_id,0));
  -- Use the same post-first lock order as transition_shift_payment.
  perform 1 from public.business_work_posts where id=p_post_id for update;
  perform 1 from public.shift_applications where id=p_application_id for update;
  select * into payment from public.shift_escrow_payments where id=p_payment_id for update;
  if payment.id is null or payment.shift_application_id is distinct from p_application_id
    or payment.owner_user_id is distinct from p_owner_id or payment.provider_user_id is distinct from p_provider_id
    or payment.business_id is distinct from p_business_id or payment.business_work_post_id is distinct from p_post_id
    or round(payment.total_charged*100) is distinct from p_amount_minor::numeric or payment.currency is distinct from p_currency then
    raise exception using errcode='22023',message='SHIFT_PAYMENT_MISMATCH';
  end if;
  select * into receipt from public.payment_transactions where stripe_checkout_session_id=p_session_id for update;
  if receipt.id is not null and (receipt.kind is distinct from 'shift_escrow' or receipt.source_id is distinct from payment.id::text
    or receipt.user_id is distinct from p_owner_id or receipt.counterparty_user_id is distinct from p_provider_id
    or receipt.amount is distinct from payment.total_charged or receipt.currency is distinct from p_currency
    or receipt.status is distinct from 'paid' or receipt.refunded_amount>0 or receipt.metadata->>'shift_fulfilled' is distinct from 'true') then
    raise exception using errcode='P0001',message='SHIFT_RECONCILIATION_REQUIRED';
  end if;
  reference := case when p_intent_id is null then 'STRIPE-CHECKOUT-' || p_session_id else 'STRIPE-' || p_intent_id end;
  result := public.transition_shift_payment(p_application_id,p_owner_id,'confirm',payment.total_charged,payment.id,reference,p_currency);
  if receipt.id is null then
    insert into public.payment_transactions(kind,source_id,user_id,counterparty_user_id,amount,currency,status,description,
      stripe_checkout_session_id,stripe_payment_intent_id,metadata,reconciled_at,updated_at)
    values('shift_escrow',payment.id::text,p_owner_id,p_provider_id,payment.total_charged,p_currency,'paid','Shift escrow payment',
      p_session_id,p_intent_id,jsonb_build_object('shift_application_id',p_application_id,'post_id',p_post_id,'shift_fulfilled',true),now(),now()) returning * into receipt;
  end if;
  return result || jsonb_build_object('transactionId',receipt.id);
end; $$;
revoke all on function public.fulfill_shift_checkout(uuid,uuid,uuid,uuid,uuid,uuid,text,text,bigint,text) from public,anon,authenticated;
grant execute on function public.fulfill_shift_checkout(uuid,uuid,uuid,uuid,uuid,uuid,text,text,bigint,text) to service_role;
