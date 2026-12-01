-- Admin-managed content history, media, business subscriptions, and Stripe ledger.

create table if not exists public.app_content_revisions (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null,
  content_key text not null,
  section text not null,
  label text not null,
  value text not null default '',
  previous_value text,
  default_value text not null default '',
  description text not null default '',
  content_type text not null default 'text',
  status text not null default 'draft' check (status in ('draft', 'published', 'rolled_back')),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  published_at timestamptz,
  rolled_back_at timestamptz
);

create index if not exists app_content_revisions_batch_idx
  on public.app_content_revisions (batch_id, created_at desc);
create index if not exists app_content_revisions_key_idx
  on public.app_content_revisions (content_key, created_at desc);

alter table public.app_content_revisions enable row level security;
grant all on public.app_content_revisions to service_role;

create table if not exists public.app_content_media (
  id uuid primary key default gen_random_uuid(),
  public_id text not null unique,
  secure_url text not null,
  format text,
  width integer,
  height integer,
  bytes bigint,
  uploaded_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

alter table public.app_content_media enable row level security;
grant all on public.app_content_media to service_role;

create table if not exists public.business_plan_subscriptions (
  user_id uuid primary key references auth.users(id) on delete cascade,
  business_id uuid references public.business_profiles(id) on delete set null,
  plan_id text not null,
  status text not null default 'active' check (status in ('active', 'trialing', 'past_due', 'cancelled', 'expired')),
  stripe_customer_id text,
  stripe_checkout_session_id text unique,
  stripe_subscription_id text unique,
  current_period_start timestamptz,
  current_period_end timestamptz,
  started_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists business_plan_subscriptions_status_idx
  on public.business_plan_subscriptions (status, current_period_end);
alter table public.business_plan_subscriptions enable row level security;
grant select on public.business_plan_subscriptions to authenticated;
grant all on public.business_plan_subscriptions to service_role;

drop policy if exists "Users can read their business plan" on public.business_plan_subscriptions;
create policy "Users can read their business plan"
  on public.business_plan_subscriptions for select
  to authenticated using (auth.uid() = user_id);

create table if not exists public.payment_transactions (
  id uuid primary key default gen_random_uuid(),
  kind text not null,
  source_id text,
  user_id uuid references auth.users(id) on delete set null,
  counterparty_user_id uuid references auth.users(id) on delete set null,
  amount numeric(12,2) not null default 0,
  currency text not null default 'EUR',
  status text not null default 'pending',
  description text,
  stripe_checkout_session_id text unique,
  stripe_payment_intent_id text,
  stripe_charge_id text,
  stripe_subscription_id text,
  stripe_refund_id text,
  refunded_amount numeric(12,2) not null default 0,
  metadata jsonb not null default '{}'::jsonb,
  reconciled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists payment_transactions_user_idx
  on public.payment_transactions (user_id, created_at desc);
create index if not exists payment_transactions_status_idx
  on public.payment_transactions (status, created_at desc);
create index if not exists payment_transactions_payment_intent_idx
  on public.payment_transactions (stripe_payment_intent_id)
  where stripe_payment_intent_id is not null;

alter table public.payment_transactions enable row level security;
grant select on public.payment_transactions to authenticated;
grant all on public.payment_transactions to service_role;

drop policy if exists "Users can read their payment transactions" on public.payment_transactions;
create policy "Users can read their payment transactions"
  on public.payment_transactions for select
  to authenticated using (auth.uid() = user_id or auth.uid() = counterparty_user_id);

create table if not exists public.user_push_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  expo_push_token text not null unique,
  platform text not null,
  device_name text,
  is_active boolean not null default true,
  last_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index if not exists user_push_tokens_user_idx
  on public.user_push_tokens (user_id, is_active);
alter table public.user_push_tokens enable row level security;
grant select, insert, update, delete on public.user_push_tokens to authenticated;
grant all on public.user_push_tokens to service_role;

drop policy if exists "Users manage their push tokens" on public.user_push_tokens;
create policy "Users manage their push tokens"
  on public.user_push_tokens for all
  to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

insert into public.admin_settings (key, value, updated_at)
values
  ('runtime_provider_response_sla_hours', '24', now()),
  ('runtime_auto_match_radius_km', '50', now()),
  ('runtime_dispute_escalation_hours', '48', now()),
  ('runtime_provider_kyc_required_before_quoting', 'true', now()),
  ('runtime_buyer_kyc_required_before_provider_quotes', 'true', now()),
  ('runtime_buyer_kyc_required_before_quote_acceptance', 'true', now()),
  ('runtime_client_booking_reminders_enabled', 'true', now()),
  ('runtime_provider_job_alerts_enabled', 'true', now()),
  ('runtime_admin_risk_digest_enabled', 'true', now()),
  ('runtime_support_sla_alerts_enabled', 'true', now())
on conflict (key) do nothing;
