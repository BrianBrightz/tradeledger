# TradeLedger subscription foundation

## Current state

This repository now contains the first database migration for subscriptions. It is a foundation only:
- No payment provider is connected.
- No checkout, recurring charge, webhook endpoint, price, or paid feature gate is active.
- Existing trading accounts, trades, screenshots, and free app features are unchanged.
- A user with no row in `public.subscriptions` is treated as Free by the future billing layer.

## Database migration

Apply `supabase/migrations/20261215000100_subscription_foundation.sql` in the Supabase SQL Editor for the TradeLedger project.

The migration creates:

### `public.subscriptions`
One row per user, with a Pro plan code, subscription status, provider identifiers, billing period, cancellation state, and timestamps.

Security:
- RLS is enabled.
- Authenticated users can read only their own row.
- Browser users cannot create, update, or delete subscription rows.
- Only the trusted `service_role` backend can write subscription state.

### `public.billing_webhook_events`
A private inbox/audit table for verified payment-provider events. Its unique provider/event ID pair supports idempotent webhook processing.

Security:
- RLS is enabled.
- No browser role has table privileges.
- The trusted backend processes and records events.

## Rules for the future payment integration

1. The browser may request checkout, but must never decide that payment succeeded.
2. A server-side Supabase Edge Function must authenticate the signed-in user before creating checkout.
3. The payment provider must notify a server-side webhook. Verify the provider signature/hash and, where appropriate, confirm the transaction with the provider API before activating Pro.
4. Process each provider event idempotently using its provider event ID. Duplicate notifications must not create duplicate activations.
5. Only server-side code may write `subscriptions` or `billing_webhook_events`.
6. Never put a Supabase secret/service-role key or payment-provider secret key in GitHub frontend files, browser code, or chat.
7. Never trust browser storage, user-editable metadata, or a client-supplied `plan_code` to grant paid access.
8. Before launch, add provider-specific signature verification, transaction verification, cancellation/refund handling, retry handling, audit tests, and an operational recovery procedure.

## Deliberately undecided

The Free/Pro feature limits, prices, billing interval, trial policy, and payment provider remain undecided. The schema does not assume any price or activate any restrictions.
