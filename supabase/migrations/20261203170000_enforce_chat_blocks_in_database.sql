-- Block checks must see both directions even though users can read only their own blocks.
create or replace function public.chat_pair_is_unblocked(first_user uuid, second_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(auth.uid() in (first_user, second_user), false)
    and not exists (
      select 1 from public.user_blocks b
      where (b.blocker_id = first_user and b.blocked_user_id = second_user)
         or (b.blocker_id = second_user and b.blocked_user_id = first_user)
    );
$$;

revoke all on function public.chat_pair_is_unblocked(uuid, uuid) from public;
grant execute on function public.chat_pair_is_unblocked(uuid, uuid) to authenticated;

-- Restrictive policies intersect with, rather than replace, existing ownership policies.
alter table public.eloo_conversations enable row level security;
drop policy if exists "Chat participants must not be blocked" on public.eloo_conversations;
create policy "Chat participants must not be blocked"
  on public.eloo_conversations as restrictive for all to authenticated
  using (public.chat_pair_is_unblocked(client_id, provider_id))
  with check (public.chat_pair_is_unblocked(client_id, provider_id));

alter table public.eloo_messages enable row level security;
drop policy if exists "Messages require an unblocked conversation" on public.eloo_messages;
create policy "Messages require an unblocked conversation"
  on public.eloo_messages as restrictive for all to authenticated
  using (
    exists (
      select 1 from public.eloo_conversations c
      where c.id = eloo_messages.conversation_id
        and public.chat_pair_is_unblocked(c.client_id, c.provider_id)
    )
  )
  with check (
    exists (
      select 1 from public.eloo_conversations c
      where c.id = eloo_messages.conversation_id
        and public.chat_pair_is_unblocked(c.client_id, c.provider_id)
    )
  );
