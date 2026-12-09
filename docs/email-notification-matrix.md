# AnyJob email notification matrix

All email links use `https://www.anyjob.ie`. Delivery goes through the tenant SMTP configuration and `email_outbox`; every transactional event has a stable dedupe key.

## Event contract

The dispatcher registry is `src/lib/notifications/event-catalog.ts` (**71 actions**, including worker commands). The additional database contract is `src/lib/notifications/domain-events.json` (**74 named rules / 91 insert-update-delete cases**). These are separate layers, not a claim of 145 independent product events. Every newly inserted `eloo_notifications` row also creates a durable email fallback. Existing message/activity opt-outs and explicit marketing consent remain enforced.

`npm run test:notification-events` checks all source integrations, awaited scheduling, handler entry points, domain rule destinations and generated SQL consistency. Behavioral suites test recipients, retries and SQL transitions. None of these checks alone proves delivery to a production inbox. See [the 9 December implementation and release notes](notification-sitewide-2026-12-09.md).

## Immediate transactional email

| Area | Events |
| --- | --- |
| Authentication | Verify email, password reset, password changed, welcome |
| Messages | One email per received message, deduped by message ID |
| Jobs | Approved/live, moderation update, more information requested, rejected, cancelled, expired, reminders |
| Quotes and direct requests | Quote received, updated, declined, withdrawn; private request received, accepted, rejected |
| Payments and plans | Booking payment confirmed, provider plan activated, shift payment held/released |
| Provider and business verification | KYC documents requested, verification approved/rejected/suspended, business pending/approved/rejected/suspended |
| Work shifts | Application received/accepted/rejected, payment received, completed, review received |
| Reviews and support | Review received; support ticket acknowledgement; admin queue alert; user reply; admin reply; reopen; status change |
| Safety and account enforcement | Report acknowledgement; admin safety alert; report status change; suspension; restoration; direct admin account message; deletion acknowledgement |
| Payments and refunds | Reconciliation update; partial refund; full refund; buyer, provider, and business plan activation |
| Legal | Provider terms accepted with version and timestamp |

## Scheduled email

| Schedule | Email |
| --- | --- |
| Hourly/on demand | Unread account reminder; per-message email remains immediate |
| Daily | Job reminder and expiration processing |
| Monday 10:00 UTC | Weekly listing impressions and authenticated reach digest |
| Monday 10:00 UTC | Visibility/boost prompt for low-impression provider profiles, marketing opt-in only |
| Monday 10:00 UTC | Dormant-account reactivation after 14 days, marketing opt-in only |
| Monday 10:00 UTC | Active buyer with no request in 30 days reminder, marketing opt-in only |
| Every 5 minutes | Dispatch queued notification events and retry pending/failed SMTP outbox rows; capped attempts and explicit failure visibility |

## Preferences and compliance

- Security, verification, payment, legal, and active-job emails are transactional and remain enabled.
- Message emails and weekly activity digests can be disabled independently.
- Marketing and promotional emails require explicit opt-in; registration newsletter consent is synchronized to this preference.
- Every preference-aware email contains a signed-random-token preference link.
- Admin broadcasts always include the email channel for recipients who have promotional consent.

## Branding and delivery

- Sender: tenant configuration (`AnyJob <info@anyjob.eu>` in production at the time of verification).
- Template: AnyJob wordmark, red CTA, fallback URL, marketplace-email watermark, and preferences footer.
- Health: `/admin/notifications` shows SMTP configuration, SMTP-accepted/pending/failed outbox counts, pending notification work, exhausted events and an authenticated retry action. Unavailable dispatch tables are shown as unavailable, not as zero failures.
- Analytics: provider and job list/detail loads record total impressions and signed-in unique viewers; owners' own views are excluded.
