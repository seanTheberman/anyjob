do $$
begin
  if exists (select 1 from pg_type t join pg_namespace n on n.oid = t.typnamespace where n.nspname = 'public' and t.typname = 'inquiry_status' and t.typtype = 'e') then
    alter type public.inquiry_status add value if not exists 'approved';
    alter type public.inquiry_status add value if not exists 'rejected';
    alter type public.inquiry_status add value if not exists 'more_info_needed';
    alter type public.inquiry_status add value if not exists 'pending_for_review';
  end if;
end;
$$;

alter table if exists public.business_work_posts
  drop constraint if exists business_work_posts_status_check;

alter table if exists public.business_work_posts
  add constraint business_work_posts_status_check
  check (
    status in (
      'submitted',
      'approved',
      'rejected',
      'more_info_needed',
      'pending_for_review',
      'filled',
      'cancelled',
      'completed'
    )
  );

create index if not exists idx_business_work_posts_status on public.business_work_posts(status);
