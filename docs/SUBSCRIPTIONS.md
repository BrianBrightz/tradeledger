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

## Agreed initial plan design

The product owner approved this initial Free/Pro feature matrix on 15 December 2026:

| Capability | Free | Pro |
|---|---:|---:|
| Trading accounts | Up to 2 | Unlimited |
| Trade journal entries | Unlimited | Unlimited |
| Gold risk calculator | Yes | Yes |
| Trade planner | Yes | Yes |
| Trading calendar | Yes | Yes |
| Basic analytics | Yes | Yes |
| Cloud sync | Yes | Yes |
| JSON backup | Yes | Yes |
| Advanced analytics and reports | No | Yes |
| CSV import/export | No | Yes |
| Advanced performance filters | No | Yes |

### Rollout and data-protection rules

- This is the approved target plan design, not an active feature gate.
- The current app continues to work as it does today. No feature has been disabled and no account has been removed or capped by this documentation change.
- Existing users' current accounts and trading records must be preserved. When account limits are eventually enforced, existing accounts above the Free limit must remain accessible; do not delete or hide them. The user must be given a clear migration/upgrade path before any restriction on creating additional accounts.
- Unlimited trade history applies to both plans.
- The current analytics page and CSV tools remain available until a later, explicitly announced rollout. Pro-only advanced reports/filters should be implemented as additional capabilities, rather than silently removing existing data or unexpectedly breaking established workflows.
- The Free plan is the default when a user has no subscription row. Pro entitlements require a trusted backend-confirmed subscription in an eligible status; browser state is never authoritative.

### Still undecided

Approved initial Pro pricing (15 December 2026): USD $7.99 per month, or USD $79.99 per year (approximately 17% less than paying monthly for 12 months). These are the intended launch prices; local-currency display/conversion, taxes, provider fees, and final settlement details must be confirmed during payment-provider onboarding. No checkout or recurring billing is active.

The trial policy, exact scope of the future advanced reports/filters, and final payment provider remain undecided.
