-- Owner RLS controls which row is writable, not which state may be asserted.
-- Keep ordinary pending quote editing/withdrawal/rejection compatible while
-- reserving payment, moderation and booking authority to trusted server paths.
create or replace function public.protect_bid_payment_state()
returns trigger language plpgsql security invoker set search_path='' as $$
declare
  allowed_fields text[] := array['status','updated_at'];
  buyer_id uuid;
begin
  if current_user not in ('anon','authenticated') then return new; end if;
  if tg_op='INSERT' then
    if auth.uid() is distinct from new.provider_id or new.status is distinct from 'pending'
      or new.accepted_at is not null or new.rejected_at is not null
      or new.visit_verification_code is not null or new.visit_verification_code_created_at is not null then
      raise exception using errcode='42501',message='Only pending quotes can be created directly';
    end if;
  else
    if old.status is distinct from 'pending' then
      raise exception using errcode='42501',message='Settled quotes require a trusted server transition';
    end if;
    if auth.uid()=old.provider_id then
      allowed_fields := allowed_fields || array['amount','message','estimated_duration_hours','available_date'];
      if new.status not in ('pending','withdrawn') then
        raise exception using errcode='42501',message='Providers may only edit or withdraw pending quotes';
      end if;
    else
      select user_id into buyer_id from public.service_inquiries where id=old.inquiry_id;
      if auth.uid() is distinct from buyer_id or buyer_id is null or new.status is distinct from 'rejected' then
        raise exception using errcode='42501',message='Buyers may only decline pending quotes directly';
      end if;
      allowed_fields := allowed_fields || array['rejected_at'];
    end if;
    if (to_jsonb(new)-allowed_fields) is distinct from (to_jsonb(old)-allowed_fields) then
      raise exception using errcode='42501',message='Quote payment and ownership fields are server controlled';
    end if;
  end if;
  if new.amount is null or new.amount::text in ('NaN','Infinity','-Infinity') or new.amount <= 0 then
    raise exception using errcode='22023',message='Quote amount must be positive and finite';
  end if;
  return new;
end;
$$;

create or replace function public.protect_inquiry_booking_state()
returns trigger language plpgsql security invoker set search_path='' as $$
declare
  incoming jsonb := to_jsonb(new);
  previous jsonb;
  field text;
begin
  if current_user not in ('anon','authenticated') then return new; end if;
  if tg_op='INSERT' then
    if new.user_id is distinct from auth.uid() or new.status is null or new.status::text not in ('draft','pending')
      or coalesce(incoming->>'admin_posted','false') <> 'false'
      or coalesce(incoming->>'anyjob_select','false') <> 'false'
      or coalesce(incoming->>'select_quote_payment_status','unpaid') <> 'unpaid'
      or coalesce(incoming->>'provider_decision_status','not_required') not in ('not_required','pending')
      or coalesce(jsonb_array_length(nullif(incoming->'matched_provider_ids','null'::jsonb)),0)>0 then
      raise exception using errcode='42501',message='Booking and approval state cannot be supplied directly';
    end if;
    foreach field in array array['admin_posted_by','select_quote_selected_bid_id','select_quote_selected_at','provider_decision_at','converted_booking_id','actual_price'] loop
      if incoming->>field is not null then
        raise exception 'Protected inquiry field cannot be supplied directly: %',field using errcode='42501';
      end if;
    end loop;
  else
    previous := to_jsonb(old);
    foreach field in array array['id','user_id','status','country','country_code','location_verified_at',
      'request_visibility','target_provider_id','provider_decision_status','provider_decision_at','provider_rejection_reason',
      'matched_provider_ids','converted_booking_id','actual_price','admin_posted','admin_posted_by','anyjob_select',
      'select_quote_recipient_email','select_quote_recipient_name','select_quote_note','select_quote_selected_bid_id',
      'select_quote_selected_at','select_quote_payment_status'] loop
      if incoming->field is distinct from previous->field then
        raise exception 'Protected inquiry field cannot be changed directly: %',field using errcode='42501';
      end if;
    end loop;
  end if;
  return new;
end;
$$;
drop trigger if exists protect_bid_payment_state on public.bids;
create trigger protect_bid_payment_state before insert or update on public.bids
for each row execute function public.protect_bid_payment_state();
drop trigger if exists protect_inquiry_booking_state on public.service_inquiries;
create trigger protect_inquiry_booking_state before insert or update on public.service_inquiries
for each row execute function public.protect_inquiry_booking_state();
revoke all on function public.protect_bid_payment_state() from public,anon,authenticated;
revoke all on function public.protect_inquiry_booking_state() from public,anon,authenticated;
