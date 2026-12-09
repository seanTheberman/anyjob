# Payment, referral and notification continuation

This change completes the local booking/shift fulfillment implementation and replaces both web referral stubs with a shared recommendation dialog. It also includes the preceding chat's uncommitted QA fixes. The web/Edge/database changes were subsequently deployed to the existing AnyJob production destinations from `main` on 9 December; see [the production notification release record](notification-sitewide-2026-12-09.md). No OTA update was required. Signed iOS build 1.0.7 (13) passed Apple processing and became available to the existing internal tester group. The user subsequently authorized public iOS release and Android APK/AAB preparation on 5 December. The iOS update was submitted for App Review with automatic release after approval; see the [public release record](../anyjob-mobile/release-notes/public-release-1.0.7.md) for current store and Android artifact status.

## Payment fulfillment

- `/api/payments/booking-webhook` verifies the raw Stripe request signature with `STRIPE_BOOKING_WEBHOOK_SECRET` or the service-role-only encrypted Vault configuration. It handles paid `checkout.session.completed` and `checkout.session.async_payment_succeeded` events for ordinary bookings, AnyJob Select bookings and shift escrow. Unsupported or unpaid sessions are ignored; fulfillment failure returns 500 for retry.
- Browser success routes and the webhook use the same fulfillment helpers. Browser ownership checks remain in place. Shift settlement, wallet, ledger and notification creation are one database transaction. Booking fulfillment likewise commits quote/job/conversation/receipt together.
- Duplicate webhook/return calls preserve the existing receipt, completion and refunds. A paid session conflicting with cancelled/refunded/changed work is recorded for reconciliation without reopening work or overwriting a refund.
- Payment notification events are inserted transactionally with the payment receipt. The worker uses expiring claims and lease tokens; interrupted requests recover through retry. In-app notifications use deterministic recipient/event IDs; email uses the existing durable, deduplicated email outbox. This is at-least-once processing, not a guarantee of exactly-once SMTP delivery.
- An authenticated `/api/cron/payment-notifications` worker retries payment events and pending email. An active Supabase scheduler invokes the worker every five minutes; automatic HTTP 200 execution is verified.
- Mobile and web return screens distinguish payment confirmation/reconciliation from a failed checkout. They do not falsely tell a charged customer that no payment happened.

## Referral

The user confirmed: recommend another freelancer inside the current chat. Buyer and provider use the same dialog, select from the marketplace's approved visible providers, and send a public profile link plus an optional note. Current chat participants are excluded. Recommendations use the existing authenticated, blocked-user-aware chat API and a stable message ID on retry. No private job details, attachments or contact emails are automatically forwarded, and no third-party invitation email is sent. The recipient can open the public profile from the message.

## Notifications and app version

- Chat notifications include the conversation ID; web and mobile links open that specific conversation; support, verification, reviews and public provider links map to native screens. Unknown custom-scheme destinations are rejected.
- Notification opening waits for authentication, suppresses duplicate tap handling and clears the processed launch response. Android creates its channel before asking permission. App resume/device-token changes retry token registration.
- Mobile notification load/read/navigation failures are visible. Push broadcasts respect opt-out, count missing/error Expo tickets as failures, use a bounded timeout, and deactivate DeviceNotRegistered tokens. The admin UI says Expo accepted a push rather than claiming device delivery.
- App configuration is 1.0.7, iOS build 13 / Android versionCode 13. Local production JS/Hermes bundles are in `output/mobile-1.0.7-build-13/`. The separately authorized signed IPA is `output/ios-release/AnyJob-1.0.7-13.ipa`. Signed production Android APK/AAB files are now in `output/store-release-1.0.7/`, with signature, package/version, bundle validation and emulator launch checks recorded in the [public release record](../anyjob-mobile/release-notes/public-release-1.0.7.md).

## Verification

- `npm run test:regression`: 48 isolated suites, including actual SQL migrations in PGlite, route/Stripe mocks, payment event leases/deduplication, push lifecycle and recommendation retries. No live charge, email, push or chat message is sent by these tests.
- Next production build, web TypeScript and mobile TypeScript pass. Expo exports iOS/Android/web production bundles.
- Deno checks pass for job-payment, shift and platform notification entry points using the repository's versioned import map.
- Notification catalog and mobile content contract checks pass.
- Browser tests in `tests/e2e/referral-flow.spec.ts` use mocked auth/API data, with external requests blocked. They cover buyer/provider recommendation, failed-send retry with the same message ID, profile links, and narrow-screen overflow. Four browser cases pass (buyer/provider × desktop/mobile); unavailable conversation links also deny navigation to an unrelated chat.

## Production verification and remaining limits

The payment migrations, compatible web/Edge changes, live Stripe booking/shift webhook and five-minute notification retry scheduler are deployed. Git pushes to `main` trigger the existing Vercel production project. See the dated release record for exact migrations, deployment and live evidence.

Production-schema booking and shift fulfillment/replay/authority tests passed inside rolled-back transactions. Missing/invalid webhook signatures return 400, and a valid signed unpaid synthetic event returns 200 without fulfillment. The owner notification was observed in Gmail Inbox, duplicate replay produced no second email, and marketing opt-out was honored.

No live charge or paid Stripe test checkout was made. Physical-device foreground/background/terminated push taps, actual paid Stripe-to-site delivery and automatic subscription renewal/cancellation/refund reconciliation have not been independently signed off. The existing iOS/Android binaries consume the updated production backend without a new binary for this server-side release.

References: [Stripe fulfillment](https://docs.stripe.com/checkout/fulfillment), [Expo SDK 58 notifications](https://docs.expo.dev/versions/v58.0.0/sdk/notifications/), [Vercel branch deployment control](https://vercel.com/docs/project-configuration/git-configuration#git.deploymentenabled). Next route/after behavior was checked against the installed Next 16.4.6 documentation.
