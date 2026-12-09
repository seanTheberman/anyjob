# Sitewide notification email changes — 9 December 2026

## Scope and delivery contract

After coordinated deployment activation, every new in-app notification is captured transactionally in `notification_dispatch_events`. The fallback waits 90 seconds so the rich template can queue first. Both share an `email_outbox` dedupe key; retries do not create a second email or reset in-app read state. Existing historical notifications are not backfilled. Reading/dismissing notifications, refreshing access tokens, analytics counters and internal delivery bookkeeping do not themselves send email.

New domain rules cover actual profile/service/availability/location changes, preferences, blocking, image changes, badges, legacy bookings, support assignment/priority/internal notes, business profiles, admin content/settings, authentication changes, subscription status changes, failed/cancelled payments and wallet/shift payment events. Internal notes, private records and settings values are not copied into email; admin-only events go only to admins. Canonical profile changes suppress duplicate profile-mirror events. Mobile account updates now write the appropriate buyer/provider record.

Normal route notifications persist before their deferred handler runs. General dispatch and SMTP outbox workers retry separately. Dispatcher claims use expiring leases, stale-worker acknowledgement protection, exponential backoff and 12-attempt dead letters. The five-minute Supabase cron invokes the protected payment-notification route and drains up to 50 general events per invocation; SMTP outbox retries retain their existing cap. Acknowledged/queued/SMTP-accepted are distinct from physical inbox delivery. Large bursts can wait for later cron runs.

The admin assistant sends affected-user or admin notifications for changes outside normal UI routes. No-op edits are suppressed. Review email work is now persisted before the response rather than first being created in an `after` callback. Quote updates go to the buyer and different edits have different keys. More-information moderation no longer creates a redundant second notification. Badge-rule edits reconcile existing awards instead of deleting/re-awarding unchanged badges.

## Verification

- 48 isolated regression suites pass, including database queue/lease/rollback tests, 91 domain transition cases, handler recipient/dedupe/rendering cases and admin-assistant privacy cases.
- Targeted ESLint reports no errors (warnings remain). TypeScript and Next production build pass; Deno checks pass for 19 notification Edge entry points.
- `npm run test:notification-events` validates 71 dispatcher actions, 50 literal integrations, 24 awaited schedule sites and all 74 generated domain rules. Two dynamic call sites are handled by behavioral tests.
- Read-only live REST schema inspection found and corrected stale column assumptions. The migration checks required tables and watched/recipient/filter columns during installation, failing visibly on schema drift. Auth tables are checked at migration installation.
- SQL tests use isolated fixture schemas. They are not a production migration rehearsal with every live policy/trigger, and do not prove concurrent SMTP delivery or delivery to actual devices/inboxes. No real customer test email was sent.

## Production release — 9 December 2026

The user authorized the existing AnyJob Vercel and Supabase destinations and requested deployment from `main`. Code commit `e985b98` is deployed and READY on `https://www.anyjob.ie`; Vercel deployment `dpl_5MZshwKgx9MmMBNPkNAU9r119PXs` was triggered by the main-branch Git push. The local workspace also uses `main`; unrelated uncommitted edits were preserved and were not included in the release.

- All 19 notification Edge functions are ACTIVE at new versions. Existing JWT settings were preserved, and all 19 authenticated no-action smoke checks passed.
- Migration `20261203231000` was already present. Applied `20261203232000`, `20261203233000`, `20261203234000`, `20261209090000`, `20261209091000`, `20261209100000` and `20261209110000` after transactional dry-runs.
- `notification_capture_settings.enabled` is true. No historical notification backfill ran.
- Vercel Hobby rejects sub-daily cron expressions. The new five-minute Supabase pg_cron/pg_net job calls the protected production worker; its credential is in Vault and production `CRON_SECRET`. The scheduler is active, and its automatic run and HTTP 200 response were verified. Original daily/weekly Vercel jobs remain configured. Unauthorized worker calls return 401.
- A clearly labelled notification to the owner's `sean@theberman.eu` account passed transactional capture, dispatcher acknowledgement and SMTP acceptance on the first attempt. It was physically observed in the Gmail Inbox at 14:45 IST. Replaying that event returned `duplicate`, with exactly one email outbox row. A non-consented marketing email was correctly skipped without sending.
- The Stripe live booking/shift webhook is enabled at `/api/payments/booking-webhook` for `checkout.session.completed` and `checkout.session.async_payment_succeeded`. Provisioning ran inside the production build using the existing sensitive Vercel key; the API key was not exported. The signing secret is encrypted in Vault and available only to the service role. One-time provisioning is now disabled. Missing/invalid signature requests return 400; a valid signed unpaid test event returns 200 without fulfillment.
- Production-schema rollback tests passed for booking fulfillment/replay, buyer/provider payment authority, shift fulfillment/replay, single receipt/payment event/wallet credit and quota enforcement. All test business/financial writes were rolled back; no Stripe charge was made.
- The final code passed 48 isolated regression suites, TypeScript and the Vercel production build. Evidence logs are local under `output/production-notification-release/` (ignored by Git).

Rollback: disable database capture before rolling back web/Edge writers. Pause `anyjob-notification-retries` before removing or changing its worker credentials. Keep durable queued events; do not drop the queues.

Coverage applies to implemented AnyJob transitions and notifications; the other project's practitioner/fixture/club list was not imported. Marketing consent and message/activity preferences are respected. This is not a claim that every event was generated against real production users. Cross-request domain writes followed by separate route enqueue calls are not one database transaction. Actual paid Stripe-to-site delivery and physical-device foreground/background/terminated push delivery remain unverified; the signature test used a synthetic unpaid event, and payment database tests were rolled back. Native binaries do not require rebuilding for these server-side changes.

## Additional database event matrix

| Event | Source | Changes | Recipient |
| --- | --- | --- | --- |
| buyer_profile_updated | `buyers` | UPDATE | id |
| provider_profile_updated | `sellers` | UPDATE | id |
| account_profile_updated | `eloo_profiles` | UPDATE | id |
| provider_availability_updated | `sellers` | UPDATE | id |
| provider_work_mode_updated | `sellers` | UPDATE | id |
| provider_service_created | `eloo_provider_services` | INSERT | provider_id |
| provider_service_updated | `eloo_provider_services` | UPDATE | provider_id |
| provider_service_deleted | `eloo_provider_services` | DELETE | provider_id |
| provider_service_area_created | `seller_service_areas` | INSERT | seller_id |
| provider_service_area_updated | `seller_service_areas` | UPDATE | seller_id |
| provider_service_area_deleted | `seller_service_areas` | DELETE | seller_id |
| verified_location_updated | `user_market_locations` | INSERT, UPDATE | user_id |
| notification_preferences_updated | `user_notification_preferences` | UPDATE | user_id |
| user_blocked | `user_blocks` | INSERT | blocker_id |
| user_unblocked | `user_blocks` | DELETE | blocker_id |
| account_image_created | `user_images` | INSERT | user_id |
| account_image_updated | `user_images` | UPDATE | user_id |
| account_image_deleted | `user_images` | DELETE | user_id |
| badge_awarded | `user_badges` | INSERT | user_id |
| badge_updated | `user_badges` | UPDATE | user_id |
| badge_removed | `user_badges` | DELETE | user_id |
| business_profile_updated | `business_profiles` | UPDATE | owner_user_id |
| shift_worker_profile_updated | `shift_worker_profiles` | UPDATE | user_id |
| booking_created | `eloo_bookings` | INSERT | client_id, provider_id |
| booking_updated | `eloo_bookings` | UPDATE | client_id, provider_id |
| booking_deleted | `eloo_bookings` | DELETE | client_id, provider_id |
| support_priority_updated | `support_tickets` | UPDATE | @admins |
| support_assignment_updated | `support_tickets` | UPDATE | @admins |
| support_internal_note_added | `support_ticket_messages` | INSERT | @admins |
| blog_post_created | `blog_posts` | INSERT | @admins |
| blog_post_updated | `blog_posts` | UPDATE | @admins |
| blog_post_deleted | `blog_posts` | DELETE | @admins |
| app_content_created | `app_content_entries` | INSERT | @admins |
| app_content_updated | `app_content_entries` | UPDATE | @admins |
| app_content_deleted | `app_content_entries` | DELETE | @admins |
| app_media_created | `app_content_media` | INSERT | @admins |
| app_media_updated | `app_content_media` | UPDATE | @admins |
| app_media_deleted | `app_content_media` | DELETE | @admins |
| platform_setting_created | `admin_settings` | INSERT | @admins |
| platform_setting_updated | `admin_settings` | UPDATE | @admins |
| platform_setting_deleted | `admin_settings` | DELETE | @admins |
| report_schedule_created | `admin_report_schedules` | INSERT | @admins |
| report_schedule_updated | `admin_report_schedules` | UPDATE | @admins |
| report_schedule_deleted | `admin_report_schedules` | DELETE | @admins |
| badge_definition_created | `badge_definitions` | INSERT | @admins |
| badge_definition_updated | `badge_definitions` | UPDATE | @admins |
| badge_definition_deleted | `badge_definitions` | DELETE | @admins |
| badge_rule_created | `badge_rules` | INSERT | @admins |
| badge_rule_updated | `badge_rules` | UPDATE | @admins |
| badge_rule_deleted | `badge_rules` | DELETE | @admins |
| account_signed_in | `auth.users` | UPDATE | id |
| email_verified | `auth.users` | UPDATE | id |
| account_email_changed | `auth.users` | UPDATE | id |
| account_deleted | `auth.users` | DELETE | id |
| buyer_plan_past_due | `buyer_plan_subscriptions` | INSERT, UPDATE | user_id |
| buyer_plan_cancelled | `buyer_plan_subscriptions` | INSERT, UPDATE | user_id |
| buyer_plan_expired | `buyer_plan_subscriptions` | INSERT, UPDATE | user_id |
| buyer_plan_paused | `buyer_plan_subscriptions` | INSERT, UPDATE | user_id |
| provider_plan_past_due | `provider_plan_subscriptions` | INSERT, UPDATE | user_id |
| provider_plan_cancelled | `provider_plan_subscriptions` | INSERT, UPDATE | user_id |
| provider_plan_expired | `provider_plan_subscriptions` | INSERT, UPDATE | user_id |
| provider_plan_paused | `provider_plan_subscriptions` | INSERT, UPDATE | user_id |
| business_plan_past_due | `business_plan_subscriptions` | INSERT, UPDATE | user_id |
| business_plan_cancelled | `business_plan_subscriptions` | INSERT, UPDATE | user_id |
| business_plan_expired | `business_plan_subscriptions` | INSERT, UPDATE | user_id |
| payment_failed | `payment_transactions` | INSERT, UPDATE | user_id |
| payment_cancelled | `payment_transactions` | INSERT, UPDATE | user_id |
| app_content_revision_saved | `app_content_revisions` | INSERT | @admins |
| app_content_revision_updated | `app_content_revisions` | UPDATE | @admins |
| wallet_credit_created | `provider_wallet_entries` | INSERT | provider_user_id |
| wallet_credit_updated | `provider_wallet_entries` | UPDATE | provider_user_id |
| shift_payment_receipt | `shift_escrow_payments` | INSERT, UPDATE | owner_user_id |
| shift_payment_refunded | `shift_escrow_payments` | INSERT, UPDATE | owner_user_id, provider_user_id |
| shift_payment_cancelled | `shift_escrow_payments` | INSERT, UPDATE | owner_user_id, provider_user_id |
