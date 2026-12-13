-- Reorder a category atomically. Browser clients cannot invoke this service-role function.
create or replace function public.move_service_question(p_id uuid,p_position integer,p_actor uuid)
returns setof public.service_questions language plpgsql security invoker set search_path=public as $$
declare category text; ids uuid[];
begin
  select category_slug into category from service_questions where id=p_id;
  if category is null then raise exception 'Question not found' using errcode='P0002'; end if;
  perform pg_advisory_xact_lock(hashtext('service_questions:' || category));
  perform 1 from service_questions where category_slug=category for update;
  select array_agg(id order by display_order,id) into ids from service_questions where category_slug=category and id<>p_id;
  ids := coalesce(ids,'{}'::uuid[]);
  if p_position < 1 or p_position > cardinality(ids)+1 then raise exception 'Position must be between 1 and %',cardinality(ids)+1 using errcode='22023'; end if;
  ids := ids[1:p_position-1] || array[p_id] || ids[p_position:cardinality(ids)];
  update service_questions q set display_order=s.ordinality::integer,updated_at=now() from unnest(ids) with ordinality s(id,ordinality) where q.id=s.id;
  insert into admin_action_logs(actor_id,action,target_type,target_id,metadata) values(p_actor,'service_questions.reorder','service_question',p_id::text,jsonb_build_object('position',p_position,'category',category));
  return query select * from service_questions where category_slug=category order by display_order,id;
end $$;
revoke all on function public.move_service_question(uuid,integer,uuid) from public,anon,authenticated;
grant execute on function public.move_service_question(uuid,integer,uuid) to service_role;
