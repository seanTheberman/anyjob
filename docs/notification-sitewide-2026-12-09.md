# Sitewide notification email changes — 9 December 2026

## Scope and delivery contract

After coordinated deployment activation, every new in-app notification is captured transactionally in `notification_dispatch_events`. The fallback waits 90 seconds so the rich template can queue first. Both share an `email_outbox` dedupe key; retries do not create a second email or reset in-app read state. Existing historical notifications are not backfilled. Reading/dismissing notifications, refreshing access tokens, analytics counters and internal delivery bookkeeping do not themselves send email.

New domain rules cover actual profile/service/availability/location changes, preferences, blocking, image changes, badges, legacy bookings, support assignment/priority/internal notes, business profiles, admin content/settings, authentication changes, subscription status changes, failed/cancelled payments and wallet/shift payment events. Internal notes, private records and settings values are not copied into email; admin-only events go only to admins. Canonical profile changes suppress duplicate profile-mirror events. Mobile account updates now write the appropriate buyer/provider record.

Normal route notifications persist before their deferred handler runs. General dispatch and SMTP outbox workers retry separately. Dispatcher claims use expiring leases, stale-worker acknowledgement protection, exponential backoff and 12-attempt dead letters. The five-minute Supabase cron invokes the protected payment-notification route and drains up to 50 general events per invocation; SMTP outbox retries retain their existing cap. Acknowledged/queued/SMTP-accepted are distinct from physical inbox delivery. Large bursts can wait for later cron runs.

The admin assistant sends affected-user or admin notifications for changes outside normal UI routes. No-op edits are suppressed. Review email work is now persisted before the response rather than first being created in an `after` callback. Quote updates go to the buyer and different edits have different keys. More-information moderation no longer creates a redundant second notification. Badge-rule edits reconcile existing awards instead of deleting/re-awarding unchanged badges.

## Verification

- 47 isolated regression suites pass, including database queue/lease/rollback tests, 91 domain transition cases, handler recipient/dedupe/rendering cases and admin-assistant privacy cases.
- Targeted ESLint reports no errors (warnings remain). TypeScript and Next production build pass; Deno checks pass for 19 notification Edge entry points.
- `npm run test:notification-events` validates 71 dispatcher actions, 50 literal integrations, 24 awaited schedule sites and all 74 generated domain rules. Two dynamic call sites are handled by behavioral tests.
- Read-only live REST schema inspection found and corrected stale column assumptions. The migration checks required tables and watched/recipient/filter columns during installation, failing visibly on schema drift. Auth tables are checked at migration installation.
- SQL tests use isolated fixture schemas. They are not a production migration rehearsal with every live policy/trigger, and do not prove concurrent SMTP delivery or delivery to actual devices/inboxes. No real customer test email was sent.

## Release order and current state

Deployment on 9 December: all 19 notification Edge functions and the five pending payment/notification migrations are applied to production. Capture remains disabled until the main-branch web deployment and worker checks pass. Existing App Store/Android binaries do not need rebuilding for these server-side changes. Production sign-off remains withheld until deployment and live checks.

1. Reconcile migration history; earlier notes identify four pending payment migrations (`20261203231000`, `20261203232000`, `20261203233000`, `20261203234000`). Do not blindly reapply previously deployed repairs.
2. Deploy the changed notification Edge handlers/shared code, including `platform-notifications`, while the old web app still runs. Shared files affect all 19 notification entry points. Allow in-flight old handlers to finish before enabling the database mirror: new handlers must write matching email keys first, otherwise the cutover can create a second fallback email.
3. Apply `20261209090000_sitewide_notification_dispatch.sql`, then `20261209091000_sitewide_domain_notifications.sql`. They do not send historical notifications. Database event capture starts disabled; ordinary explicitly queued route notifications can still drain.
4. Deploy the web/API worker, verify `CRON_SECRET` and the five-minute schedule, then inspect the admin queue/outbox health. New web code requires the dispatch migration; do not deploy it first.
5. After all writers and workers match, activate capture with `update public.notification_capture_settings set enabled=true where singleton=true;` using the authorized migration/operator connection. Verify the admin page reports active capture. Set it back to false before rolling web/Edge writers back; queued events remain durable. Never drop the queue as a rollback shortcut.
6. With a controlled QA recipient, verify transactional event → queued row → SMTP acceptance → actual inbox, message opt-out, consented broadcast, retries, correct links, and duplicate suppression. Run the previously pending payment/webhook production checks too.

The user explicitly authorized release to the existing AnyJob Vercel and Supabase destinations and requested production deployments from `main`. Vercel is linked to `seanTheberman/anyjob`, production branch `main`. The branch deployment override was removed. Vercel Hobby rejects sub-daily cron expressions, so `20261209100000_notification_retry_schedule.sql` installs a paused five-minute Supabase pg_cron/pg_net job; its credential is stored in Vault and in the production `CRON_SECRET` environment variable, never in source. Activate that job after verifying the web worker. The original daily/weekly Vercel jobs remain configured. Relevant cron authorization tests and the scheduler migration transactional dry-run pass.

Coverage applies to implemented AnyJob transitions and notifications. The other project’s practitioner/fixture/club events were not imported. Persisted subscription/payment state changes are covered; these rules do not add Stripe webhook event types that the application does not currently consume. Cross-request domain writes followed by separate route enqueue calls are not made into one database transaction by this change; dedicated database rules and in-app inserts are transactional.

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
