-- Only trusted server routes may settle a verified Stripe checkout. All related
-- rows change together; retries cannot reset released or paid-out funds.
create or replace function public.transition_shift_payment(
  p_application_id uuid, p_owner_user_id uuid, p_action text,
  p_amount numeric default null, p_payment_id uuid default null,
  p_reference text default null, p_currency text default null
) returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  application public.shift_applications%rowtype;
  post public.business_work_posts%rowtype;
  payment public.shift_escrow_payments%rowtype;
  wallet public.provider_wallet_entries%rowtype;
  post_id uuid;
  hired_count integer;
  active_count integer;
  did_change boolean := false;
begin
  if p_action is null or p_action not in ('accept', 'confirm', 'complete') then
    raise exception using errcode = '22023', message = 'SHIFT_INVALID_ACTION';
  end if;
  select business_work_post_id into post_id from public.shift_applications
    where id = p_application_id and owner_user_id = p_owner_user_id;
  if post_id is null then raise exception using errcode = 'P0002', message = 'SHIFT_NOT_FOUND'; end if;
  -- All transitions lock in this order, including competing workers on a post.
  select * into post from public.business_work_posts where id = post_id for update;
  select * into application from public.shift_applications where id = p_application_id for update;
  if application.owner_user_id is distinct from p_owner_user_id or post.owner_user_id is distinct from p_owner_user_id
    or application.business_id is distinct from post.business_id then
    raise exception using errcode = 'P0002', message = 'SHIFT_NOT_FOUND';
  end if;
  select * into payment from public.shift_escrow_payments where shift_application_id = p_application_id for update;
  if payment.id is not null and (payment.owner_user_id is distinct from p_owner_user_id
    or payment.provider_user_id is distinct from application.provider_user_id or payment.business_work_post_id is distinct from post.id) then
    raise exception using errcode = 'P0001', message = 'SHIFT_RECONCILIATION_REQUIRED';
  end if;

  if p_action = 'accept' then
    if application.status = 'accepted' then
      if payment.id is null then raise exception using errcode = 'P0001', message = 'SHIFT_RECONCILIATION_REQUIRED'; end if;
      return jsonb_build_object('application', to_jsonb(application), 'payment', to_jsonb(payment), 'changed', false);
    end if;
    if application.status <> 'applied' or post.status not in ('approved', 'submitted')
      or (post.ends_at is not null and post.ends_at <= now()) then
      raise exception using errcode = 'P0001', message = 'SHIFT_NOT_OPEN';
    end if;
    if p_amount is null or p_amount::text in ('NaN', 'Infinity', '-Infinity') or p_amount <= 0 or p_amount <> round(p_amount, 2)
      or p_currency is null or p_currency !~ '^[A-Z]{3}$' then
      raise exception using errcode = '22023', message = 'SHIFT_INVALID_AMOUNT';
    end if;
    select count(*) into hired_count from public.shift_applications
      where business_work_post_id = post_id and status in ('accepted', 'completed');
    if hired_count >= post.headcount then raise exception using errcode = 'P0001', message = 'SHIFT_FULL'; end if;
    if payment.id is not null then
      if payment.status <> 'requires_payment' or payment.total_charged <> p_amount or payment.currency <> p_currency then
        raise exception using errcode = 'P0001', message = 'SHIFT_RECONCILIATION_REQUIRED';
      end if;
    else
      insert into public.shift_escrow_payments(business_work_post_id,shift_application_id,business_id,owner_user_id,provider_user_id,agreed_amount,platform_fee,total_charged,currency)
        values(post.id,application.id,application.business_id,p_owner_user_id,application.provider_user_id,p_amount,0,p_amount,p_currency)
        returning * into payment;
    end if;
    update public.shift_applications set status = 'accepted', accepted_at = now() where id = application.id returning * into application;
    if hired_count + 1 >= post.headcount then update public.business_work_posts set status = 'filled' where id = post.id; end if;
    return jsonb_build_object('application',to_jsonb(application),'payment',to_jsonb(payment),'changed',true);
  end if;

  if payment.id is null or payment.owner_user_id is distinct from p_owner_user_id
    or payment.provider_user_id is distinct from application.provider_user_id or payment.business_work_post_id is distinct from post.id then
    raise exception using errcode = 'P0001', message = 'SHIFT_RECONCILIATION_REQUIRED';
  end if;
  select * into wallet from public.provider_wallet_entries where source_type = 'shift_payment' and source_id = payment.id for update;
  if wallet.id is not null and (wallet.provider_user_id is distinct from payment.provider_user_id
    or wallet.amount is distinct from payment.agreed_amount or wallet.currency is distinct from payment.currency) then
    raise exception using errcode = 'P0001', message = 'SHIFT_RECONCILIATION_REQUIRED';
  end if;

  if p_action = 'confirm' then
    if payment.id is distinct from p_payment_id or p_amount is distinct from payment.total_charged
      or p_currency is distinct from payment.currency or p_reference is null or p_reference not like 'STRIPE-%' then
      raise exception using errcode = '22023', message = 'SHIFT_PAYMENT_MISMATCH';
    end if;
    if payment.status in ('held', 'released') then
      if payment.payment_reference is distinct from p_reference then
        raise exception using errcode = 'P0001', message = 'SHIFT_RECONCILIATION_REQUIRED';
      end if;
    else
      if payment.status <> 'requires_payment' or application.status <> 'accepted' or post.status in ('cancelled','rejected','completed') then
        raise exception using errcode = 'P0001', message = 'SHIFT_RECONCILIATION_REQUIRED';
      end if;
      update public.shift_escrow_payments set status = 'held', paid_at = now(), payment_reference = p_reference
        where id = payment.id returning * into payment;
      did_change := true;
    end if;
    if wallet.id is null and payment.status = 'held' then
      insert into public.provider_wallet_entries(provider_user_id,source_type,source_id,amount,currency,status,description)
        values(payment.provider_user_id,'shift_payment',payment.id,payment.agreed_amount,payment.currency,'pending',post.role_title || ' payment held by AnyJob')
        returning * into wallet;
    end if;
  elsif p_action = 'complete' then
    if application.status = 'completed' and payment.status = 'released' then
      return jsonb_build_object('application',to_jsonb(application),'payment',to_jsonb(payment),'walletEntry',to_jsonb(wallet),'changed',false);
    end if;
    if application.status <> 'accepted' or payment.status <> 'held' or payment.payment_reference is null
      or payment.payment_reference not like 'STRIPE-%' or wallet.id is null or wallet.status not in ('pending','available')
      or wallet.provider_user_id is distinct from payment.provider_user_id or wallet.amount is distinct from payment.agreed_amount
      or wallet.currency is distinct from payment.currency then
      raise exception using errcode = 'P0001', message = 'SHIFT_RECONCILIATION_REQUIRED';
    end if;
    if wallet.status = 'pending' then
      update public.provider_wallet_entries set status = 'available', available_at = now(), description = post.role_title || ' credited after completion'
        where id = wallet.id returning * into wallet;
    end if;
    update public.shift_escrow_payments set status = 'released', released_at = now() where id = payment.id returning * into payment;
    update public.shift_applications set status = 'completed', completed_at = now() where id = application.id returning * into application;
    select count(*), count(*) filter(where status = 'accepted') into hired_count, active_count
      from public.shift_applications where business_work_post_id = post.id and status in ('accepted','completed');
    if active_count = 0 and (hired_count >= post.headcount or post.ends_at <= now()) then
      update public.business_work_posts set status = 'completed' where id = post.id;
    end if;
    did_change := true;
  end if;
  return jsonb_build_object('application',to_jsonb(application),'payment',to_jsonb(payment),'walletEntry',to_jsonb(wallet),'changed',did_change);
end;
$$;

revoke all on function public.transition_shift_payment(uuid,uuid,text,numeric,uuid,text,text) from public, anon, authenticated;
grant execute on function public.transition_shift_payment(uuid,uuid,text,numeric,uuid,text,text) to service_role;

-- The application endpoint checks market, blocks, worker eligibility and quotas.
-- Direct inserts otherwise let callers manufacture accepted/completed applications.
drop policy if exists "Shift applications require verified server creation" on public.shift_applications;
create policy "Shift applications require verified server creation"
  on public.shift_applications as restrictive for insert to anon, authenticated
  with check (false);
