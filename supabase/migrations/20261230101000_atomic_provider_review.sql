-- Called after the API's authorization and evidence checks. No direct client grants.
create function public.apply_provider_review(p_actor uuid, p_ids uuid[], p_action text, p_reason text)
returns uuid[] language plpgsql set search_path='' as $$
declare
  uid uuid; seller public.sellers; profile public.eloo_profiles;
  active boolean; event_id uuid; events uuid[] := '{}';
  has_sides boolean; decision text;
begin
  if p_action is null or p_action not in ('approve','reject','suspend','request_docs')
     or coalesce(cardinality(p_ids),0)=0 then raise exception 'INVALID_REVIEW'; end if;
  if not (exists(select 1 from public.eloo_profiles where id=p_actor and role='admin')
    or exists(select 1 from public.user_profiles where id=p_actor and role='admin')) then
    raise exception 'ADMIN_REQUIRED';
  end if;
  active := case when p_action='approve' then true when p_action='suspend' then false end;
  decision := case p_action when 'approve' then 'approved' when 'reject' then 'rejected' when 'suspend' then 'suspended' end;
  for uid in select distinct u from unnest(p_ids) u order by u loop
    select * into strict seller from public.sellers where id=uid for update;
    select * into strict profile from public.eloo_profiles where id=uid for update;
    if p_action in ('approve','reject','request_docs') then
      -- Two distinct documents. Unlabelled legacy evidence may fill one side each.
      with docs as materialized (
        select id,lower(concat_ws(' ',title,description)) as label from public.user_images
        where user_id=uid and image_type='id_document' for share
      )
      select exists(select 1 from docs f join docs b on f.id<>b.id
        where (f.label ~ '\mfront\M' or f.label !~ '\mback\M')
          and (b.label ~ '\mback\M' or b.label !~ '\mfront\M')) into has_sides;
      if p_action<>'request_docs' and (not has_sides or nullif(seller.selfie_video_url,'') is null or
        coalesce(nullif(seller.insurance_document_url,''),nullif(seller.insurance_status::text,'')) is null) then
        raise exception 'EVIDENCE_CHANGED';
      end if;
    end if;
    if p_action='approve' then
      update public.sellers set status='approved',approved_at=now(),rejection_reason=null,insurance_status='approved',
        background_check_status='approved',email_verified=true,phone_verified=true,updated_at=now() where id=uid;
      update public.eloo_profiles set kyc_status='approved',is_verified=true,updated_at=now() where id=uid;
    elsif p_action='suspend' then
      update public.sellers set status='suspended',approved_at=null,rejection_reason=coalesce(nullif(p_reason,''),'Suspended by admin'),
        background_check_status='suspended',updated_at=now() where id=uid;
      update public.eloo_profiles set kyc_status='suspended',is_verified=false,updated_at=now() where id=uid;
    elsif p_action='reject' then
      update public.sellers set status='rejected',approved_at=null,rejection_reason=coalesce(nullif(p_reason,''),'Rejected by admin'),
        background_check_status='rejected',updated_at=now() where id=uid;
      update public.eloo_profiles set kyc_status='rejected',is_verified=false,updated_at=now() where id=uid;
    else
      update public.sellers set status='pending',approved_at=null,rejection_reason=coalesce(nullif(p_reason,''),'Additional KYC documents requested'),updated_at=now() where id=uid;
      update public.eloo_profiles set kyc_status='submitted',is_verified=false,updated_at=now() where id=uid;
    end if;
    if active is not null then
      update public.user_profiles set is_active=active,updated_at=now() where id=uid;
      if not found then raise exception 'ACCOUNT_NOT_FOUND'; end if;
      if to_jsonb(profile) ? 'is_active' then
        update public.eloo_profiles set is_active=active where id=uid;
      end if;
      insert into public.admin_user_flags(user_id,status,risk_override,note,updated_by,updated_at)
      values(uid,case when active then 'active' else 'blocked' end,case when active then null else 'High' end,
        coalesce(nullif(p_reason,''),p_action||' provider by admin'),p_actor,now())
      on conflict(user_id) do update set status=excluded.status,risk_override=excluded.risk_override,
        note=excluded.note,updated_by=excluded.updated_by,updated_at=excluded.updated_at;
    end if;
    if p_action='request_docs' then
      -- Explicit document requests can be sent again by an admin. Worker retries
      -- reuse requestedAt so that the same event keeps its original dedupe key.
      insert into public.notification_dispatch_events(action,payload)
      values('provider_kyc_docs_requested',jsonb_build_object(
        'action','provider_kyc_docs_requested','providerUserId',uid,'tenantSlug','default',
        'providerEmail',coalesce(nullif(to_jsonb(seller)->>'email',''),to_jsonb(profile)->>'email'),
        'providerName',nullif(trim(concat_ws(' ',to_jsonb(seller)->>'first_name',to_jsonb(seller)->>'last_name')),''),
        'missingKyc',array_remove(array[
          case when not has_sides then 'front and back ID documents' end,
          case when nullif(seller.selfie_video_url,'') is null then 'selfie video' end,
          case when nullif(seller.insurance_document_url,'') is null and seller.insurance_status::text is distinct from 'approved'
            then 'insurance proof or insurance status' end
        ],null),
        'requestReason',coalesce(nullif(p_reason,''),'Additional KYC documents requested'),'requestedAt',now()))
      returning id into strict event_id;
      events:=array_append(events,event_id);
    elsif seller.status::text is distinct from decision or profile.kyc_status::text is distinct from decision
      or profile.is_verified is distinct from (p_action='approve')
      or (p_action<>'approve' and nullif(p_reason,'') is not null and seller.rejection_reason is distinct from p_reason) then
      insert into public.notification_dispatch_events(action,payload)
        values('provider_kyc_status_changed',jsonb_build_object('action','provider_kyc_status_changed',
          'providerUserId',uid,'status',decision,
          'reason',p_reason,'changedAt',now(),'tenantSlug','default','sourceTable','sellers','eventId',uid))
        returning id into strict event_id;
      events:=array_append(events,event_id);
    end if;
  end loop;
  return events;
end $$;
revoke all on function public.apply_provider_review(uuid,uuid[],text,text) from public,anon,authenticated;
grant execute on function public.apply_provider_review(uuid,uuid[],text,text) to service_role;
