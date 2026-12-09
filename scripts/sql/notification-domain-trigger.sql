-- Each rule names an actual product mutation, watched fields and its audience.
-- Raw row contents, passwords, tokens, documents and admin notes are NEVER copied.
create table public.notification_domain_rules (
  event text primary key,
  definition jsonb not null
);
alter table public.notification_domain_rules enable row level security;
revoke all on public.notification_domain_rules from public,anon,authenticated;
grant select on public.notification_domain_rules to service_role;
insert into public.notification_domain_rules(event,definition)
select value->>'event',value from jsonb_array_elements(/* DOMAIN_RULES */);

create or replace function public.capture_domain_notification() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  before_row jsonb:=case when tg_op='INSERT' then '{}'::jsonb else to_jsonb(old) end;
  after_row jsonb:=case when tg_op='DELETE' then to_jsonb(old) else to_jsonb(new) end;
  table_key text:=case when tg_table_schema='public' then tg_table_name else tg_table_schema||'.'||tg_table_name end;
  rule jsonb; field text; recipient record; recipient_ids uuid[]; recipient_field text;
  event_id uuid; snapshot_email text; include_old boolean;
begin
  if not exists(select 1 from public.notification_capture_settings where singleton and enabled) then return coalesce(new,old); end if;
  for rule in select definition from public.notification_domain_rules
    where definition->>'table'=table_key and definition->'operations' ? tg_op
  loop
    if tg_op='UPDATE' and not exists (
      select 1 from jsonb_array_elements_text(rule->'fields') f
      where before_row->f is distinct from after_row->f
    ) then continue; end if;
    if rule ? 'where' and not after_row @> (rule->'where') then continue; end if;
    if rule ? 'notNull' and nullif(after_row->>(rule->>'notNull'),'') is null then continue; end if;
    if rule ? 'excludeWhere' and exists (
      select 1 from jsonb_each(rule->'excludeWhere') e where e.value ? (after_row->>e.key)
    ) then continue; end if;
    if rule->>'canonicalProfile'='true' and (
      exists(select 1 from public.buyers where id=(after_row->>'id')::uuid) or
      exists(select 1 from public.sellers where id=(after_row->>'id')::uuid)
    ) then continue; end if;
    recipient_ids:='{}'::uuid[];
    for recipient_field in select jsonb_array_elements_text(rule->'recipients') loop
      if recipient_field<>'@admins' and nullif(after_row->>recipient_field,'') is not null then
        recipient_ids:=array_append(recipient_ids,(after_row->>recipient_field)::uuid);
      end if;
      if tg_op='UPDATE' and recipient_field<>'@admins' and nullif(before_row->>recipient_field,'') is not null
        and before_row->recipient_field is distinct from after_row->recipient_field then
        recipient_ids:=array_append(recipient_ids,(before_row->>recipient_field)::uuid);
      end if;
    end loop;
    -- Auth-owned addresses prevent a profile edit from routing private updates
    -- to a newly typed, unverified address. Deleted accounts use the old snapshot.
    for recipient in
      select distinct u.id as user_id,u.email from auth.users u
      where u.id=any(recipient_ids)
        or ((rule->'recipients') ? '@admins' and exists(
          select 1 from public.eloo_profiles p where p.id=u.id and p.role='admin'))
      union
      select null::uuid,after_row->>'email'
      where rule->>'deletedRecipient'='true' and nullif(after_row->>'email','') is not null
      union
      select null::uuid,before_row->>'email'
      where rule->>'oldEmail'='true' and nullif(before_row->>'email','') is not null
        and before_row->>'email' is distinct from after_row->>'email'
    loop
      event_id:=gen_random_uuid();
      insert into public.notification_dispatch_events(id,action,payload)
      values(event_id,'notification_email',jsonb_build_object(
        'action','notification_email','notificationId',event_id,
        'userId',recipient.user_id,'email',recipient.email,
        'notificationType',rule->>'event','notificationTitle',rule->>'title',
        'message',(rule->>'title')||'. Open AnyJob to review the details.',
        'actionPath',rule->>'path','category','transactional',
        'dedupeKey','domain:'||event_id::text,'sourceTable',table_key,
        'sourceRecordId',coalesce(after_row->>'id',after_row->>'user_id',after_row->>'key'),
        'domainEvent',true
      ));
    end loop;
  end loop;
  return coalesce(new,old);
end;
$$;
revoke all on function public.capture_domain_notification() from public,anon,authenticated;
-- Fail installation visibly if a required product table is absent. Silently
-- skipping a trigger would present a false coverage guarantee.
do $$
declare table_key text; schema_name text; target_table text; field_name text;
begin
  for table_key in select distinct definition->>'table' from public.notification_domain_rules loop
    schema_name:=case when strpos(table_key,'.')>0 then split_part(table_key,'.',1) else 'public' end;
    target_table:=case when strpos(table_key,'.')>0 then split_part(table_key,'.',2) else table_key end;
    for field_name in
      select distinct f from public.notification_domain_rules r,
        lateral jsonb_array_elements_text((r.definition->'fields')||(r.definition->'recipients')) f
      where r.definition->>'table'=table_key and f<>'@admins'
      union
      select jsonb_object_keys(coalesce(definition->'where','{}'::jsonb)) from public.notification_domain_rules
      where definition->>'table'=table_key
      union
      select jsonb_object_keys(coalesce(definition->'excludeWhere','{}'::jsonb)) from public.notification_domain_rules
      where definition->>'table'=table_key
    loop
      if not exists(select 1 from information_schema.columns c where c.table_schema=schema_name and c.table_name=target_table and c.column_name=field_name) then
        raise exception 'Notification rule references missing column %.%',table_key,field_name;
      end if;
    end loop;
    execute format('create trigger sitewide_domain_notifications after insert or update or delete on %I.%I for each row execute function public.capture_domain_notification()',schema_name,target_table);
  end loop;
end;
$$;
