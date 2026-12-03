-- Called only by the authenticated application server with its verified requester ID.
create or replace function public.reply_to_support_ticket(
  p_ticket_id uuid,
  p_requester_id uuid,
  p_body text,
  p_message_id uuid default gen_random_uuid()
) returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  ticket public.support_tickets%rowtype;
  reply public.support_ticket_messages%rowtype;
  previous_status text;
  next_status text;
begin
  if p_body is null or length(btrim(p_body)) = 0 or length(p_body) > 5000 or p_message_id is null then
    raise exception 'Invalid support reply' using errcode = '22023';
  end if;

  select * into ticket from public.support_tickets
    where id = p_ticket_id and user_id = p_requester_id for update;
  if not found then
    raise exception 'Ticket not found' using errcode = 'P0002';
  end if;

  select * into reply from public.support_ticket_messages where id = p_message_id;
  if found then
    if reply.ticket_id <> ticket.id or reply.sender_user_id is distinct from p_requester_id
      or reply.sender_role <> 'user' or reply.internal_note or reply.body <> btrim(p_body) then
      raise exception 'Reply identifier already used' using errcode = '23505';
    end if;
    return jsonb_build_object('reply', to_jsonb(reply), 'status', ticket.status, 'previousStatus', ticket.status, 'inserted', false);
  end if;

  previous_status := ticket.status;
  next_status := case when ticket.status in ('closed', 'resolved', 'waiting_user') then 'open' else ticket.status end;
  insert into public.support_ticket_messages(id,ticket_id,sender_user_id,sender_role,body,internal_note)
    values(p_message_id,ticket.id,p_requester_id,'user',btrim(p_body),false)
    returning * into reply;
  update public.support_tickets
    set status = next_status, resolved_at = null, last_user_response_at = reply.created_at, updated_at = reply.created_at
    where id = ticket.id;
  return jsonb_build_object('reply', to_jsonb(reply), 'status', next_status, 'previousStatus', previous_status, 'inserted', true);
end;
$$;

revoke all on function public.reply_to_support_ticket(uuid,uuid,text,uuid) from public, anon, authenticated;
grant execute on function public.reply_to_support_ticket(uuid,uuid,text,uuid) to service_role;
