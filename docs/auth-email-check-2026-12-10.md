# Auth email verification — 10 December 2026

The production forgot-password request and email-verification request both succeeded for the owner's account. Both messages were physically observed in the Gmail Inbox at 10:26 AM on 10 December, with matching subjects and the AnyJob sender. Each outbox entry was sent on its first attempt.

The generated links use `https://www.anyjob.ie/reset-password` and `/verify-email`, with the expected recipient and a token. Both pages returned HTTP 200 without redirects. Tokens and full bearer URLs are excluded from these notes and the sanitized evidence in `output/auth-email-check-2026-12-10/`.

The login and forgot-password pages return HTTP 200. Reset and verification screens link back to `/login`; a failed auth callback redirects to `/login?error=auth_callback_error`. These checks did not change the owner's password or complete a real password reset/sign-in. Delivery evidence covers the reset and verification messages, not a newly generated sign-in alert.

Live invalid-token requests exposed a response classification bug: the website returned HTTP 502 even though the underlying function correctly rejected the link as invalid/expired. Both web routes now preserve validation status 400 and rate-limit status 429; upstream failures remain 502. No Edge function or email-template change is needed.

The new isolated suite exercises the actual reset/verification handlers with mocked dependencies: expired, used, missing and wrong-recipient tokens cause no account mutation; a valid token succeeds once and sequential reuse fails; password completion email is queued once; web routes preserve actionable status codes. Concurrent redemption and a real account password change are outside this check.

Validation on the release branch: all 49 isolated regression suites and TypeScript (`tsc --noEmit`) passed.

Release destination: existing AnyJob Vercel production, through a Git push to `main`. This server-only fix does not require new iOS or Android binaries. The unrelated euro/terms commit remains on its existing branch and is not part of this auth fix.
