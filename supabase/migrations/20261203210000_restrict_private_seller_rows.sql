-- Raw seller rows include contact, address and verification data. Public listings
-- use the server's explicit marketplace/profile projection, never this full row.
alter table public.sellers enable row level security;
drop policy if exists "Public can view approved sellers" on public.sellers;
drop policy if exists "Seller private row owner boundary" on public.sellers;
create policy "Seller private row owner boundary"
  on public.sellers as restrictive for select
  to anon, authenticated
  using (id = (select auth.uid()));

-- Existing owner policies continue to grant self access; service_role keeps its
-- normal RLS bypass for authenticated admin and filtered marketplace endpoints.
