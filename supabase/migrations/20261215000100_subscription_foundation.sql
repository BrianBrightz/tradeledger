-- TradeLedger subscription foundation
-- Apply this migration in Supabase SQL Editor.
-- No payment provider is connected by this migration. No existing trading data is changed.
--
-- Security model:
--   * Signed-in users may SELECT only their own subscription row.
--   * Browser clients cannot INSERT, UPDATE, or DELETE subscription rows.
--   * Billing webhook/event records are not accessible to browser roles.
--   * A trusted server/Edge Function using the Supabase secret key performs writes
--     only after authenticating the user or verifying the payment provider event.

create table if not exists public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  plan_code text not null default 'pro'
    check (plan_code in ('pro')),
  status text not null default 'incomplete'
    check (status in ('incomplete', 'trialing', 'active', 'past_due', 'canceled', 'expired', 'unpaid')),
  provider text,
  provider_customer_id text,
  provider_subscription_id text,
  provider_plan_id text,
  current_period_start timestamptz,
  current_period_end timestamptz,
  trial_ends_at timestamptz,
  cancel_at_period_end boolean not null default false,
  last_payment_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint subscriptions_provider_length check (provider is null or length(provider) <= 40)
);

create unique index if not exists subscriptions_provider_subscription_unique
  on public.subscriptions (provider, provider_subscription_id)
  where provider_subscription_id is not null;

create index if not exists subscriptions_user_status_idx
  on public.subscriptions (user_id, status);

alter table public.subscriptions enable row level security;

drop policy if exists "Users can view their own subscription" on public.subscriptions;
create policy "Users can view their own subscription"
  on public.subscriptions
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

-- Explicitly remove default API grants, then allow read-only access to own row.
revoke all on table public.subscriptions from public, anon, authenticated;
grant select on table public.subscriptions to authenticated;
grant all on table public.subscriptions to service_role;

-- Private webhook inbox. Store provider event IDs for idempotency and retain a
-- minimal audit trail of processing outcomes. Never expose raw payment details.
create table if not exists public.billing_webhook_events (
  id uuid primary key default gen_random_uuid(),
  provider text not null,
  provider_event_id text not null,
  event_type text not null,
  processing_status text not null default 'received'
    check (processing_status in ('received', 'processed', 'failed', 'ignored')),
  payload jsonb not null default '{}'::jsonb,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  error_message text,
  constraint billing_webhook_provider_length check (length(provider) <= 40),
  constraint billing_webhook_event_id_length check (length(provider_event_id) <= 255)
);

create unique index if not exists billing_webhook_provider_event_unique
  on public.billing_webhook_events (provider, provider_event_id);

create index if not exists billing_webhook_status_received_idx
  on public.billing_webhook_events (processing_status, received_at);

alter table public.billing_webhook_events enable row level security;

-- No browser policies and no browser grants for the webhook inbox.
revoke all on table public.billing_webhook_events from public, anon, authenticated;
grant all on table public.billing_webhook_events to service_role;

-- Confirm the intended browser grants:
-- subscriptions: authenticated SELECT only
-- billing_webhook_events: no anon/authenticated privileges
