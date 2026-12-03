# AnyJob email notification matrix

All email links use `https://www.anyjob.ie`. Delivery goes through the tenant SMTP configuration and `email_outbox`; every transactional event has a stable dedupe key.

## Event contract

The executable event registry is `src/lib/notifications/event-catalog.ts`. It currently defines **68 product events** across authentication, accounts, verification, business, jobs, direct hire, quotes, payments, subscriptions, shifts, reviews, messages, support, safety, legal, activity, operations, and consent-based marketing. `npm run test:notification-events` verifies that every literal API notification call is registered and every registered handler exists.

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
| Monday 10:00 UTC | Retry pending/failed outbox rows with exponential backoff and five-attempt cap |

## Preferences and compliance

- Security, verification, payment, legal, and active-job emails are transactional and remain enabled.
- Message emails and weekly activity digests can be disabled independently.
- Marketing and promotional emails require explicit opt-in; registration newsletter consent is synchronized to this preference.
- Every preference-aware email contains a signed-random-token preference link.
- Admin broadcasts marked for email use the same marketing consent check.

## Branding and delivery

- Sender: tenant configuration (`AnyJob <info@anyjob.eu>` in production at the time of verification).
- Template: AnyJob wordmark, red CTA, fallback URL, marketplace-email watermark, and preferences footer.
- Health: `/admin/notifications` shows SMTP readiness and sent/pending/failed outbox counts.
- Analytics: provider and job list/detail loads record total impressions and signed-in unique viewers; owners' own views are excluded.
