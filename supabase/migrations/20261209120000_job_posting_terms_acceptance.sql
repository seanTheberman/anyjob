-- Acceptance belongs to each post. Leave historical rows unset rather than
-- attributing consent to users who were never asked for it.
alter table public.service_inquiries
  add column if not exists terms_accepted_at timestamptz,
  add column if not exists terms_version text,
  add column if not exists terms_url text;

alter table public.business_work_posts
  add column if not exists terms_accepted_at timestamptz,
  add column if not exists terms_version text,
  add column if not exists terms_url text;

-- Browser clients must use the posting API, which checks explicit agreement
-- and writes the timestamp/version itself. Do not allow later client edits to
-- change the acceptance record. Trusted admin/manual-post flows stay supported.
create or replace function public.protect_job_posting_terms()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if current_user not in ('anon', 'authenticated') then return new; end if;
  if tg_op = 'INSERT' then
    raise exception using errcode = '42501', message = 'Use the posting or quote submission flow to agree to the Terms & Conditions';
  end if;
  if new.terms_accepted_at is distinct from old.terms_accepted_at
    or new.terms_version is distinct from old.terms_version
    or new.terms_url is distinct from old.terms_url then
    raise exception using errcode = '42501', message = 'Terms acceptance cannot be changed';
  end if;
  return new;
end;
$$;

drop trigger if exists protect_service_inquiry_terms on public.service_inquiries;
create trigger protect_service_inquiry_terms before insert or update on public.service_inquiries
for each row execute function public.protect_job_posting_terms();
drop trigger if exists protect_business_post_terms on public.business_work_posts;
create trigger protect_business_post_terms before insert or update on public.business_work_posts
for each row execute function public.protect_job_posting_terms();
-- Quote acceptance is recorded by the quote API in provider_terms_acceptances.
-- A direct client insert would bypass that mandatory step.
drop trigger if exists protect_quote_terms_insert on public.bids;
create trigger protect_quote_terms_insert before insert on public.bids
for each row execute function public.protect_job_posting_terms();
revoke all on function public.protect_job_posting_terms() from public, anon, authenticated;

-- Update defaults only; existing quote acceptance records retain their old terms.
alter table public.provider_terms_acceptances
  alter column terms_version set default 'provider_quote_terms_v2',
  alter column terms_url set default '/terms-of-use';
