-- Requesters may read public replies only, including through direct PostgREST.
drop policy if exists "Users can read own support ticket messages" on public.support_ticket_messages;
create policy "Users can read own support ticket messages"
  on public.support_ticket_messages for select
  to authenticated
  using (
    internal_note = false
    and exists (
      select 1 from public.support_tickets ticket
      where ticket.id = support_ticket_messages.ticket_id
        and ticket.user_id = (select auth.uid())
    )
  );
