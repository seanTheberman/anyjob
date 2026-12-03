-- Repair existing installations where the earlier ALTER TYPE IF EXISTS syntax failed.
do $$
begin
  if exists (
    select 1 from pg_type t
    join pg_namespace n on n.oid = t.typnamespace
    where n.nspname = 'public' and t.typname = 'inquiry_status' and t.typtype = 'e'
  ) then
    alter type public.inquiry_status add value if not exists 'approved';
    alter type public.inquiry_status add value if not exists 'rejected';
    alter type public.inquiry_status add value if not exists 'more_info_needed';
    alter type public.inquiry_status add value if not exists 'pending_for_review';
  end if;
end;
$$;
