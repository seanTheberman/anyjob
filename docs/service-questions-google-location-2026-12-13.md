# Service questions, work location and Google sign-in — 13 December 2026

## Changes

- Admin > Service Questions edits the question text, answer type/options, category/service scope, order, required flag and active flag. Hiding a question preserves historical answers.
- Web and native requests load the same active questions and validate required answers on the server. Free-text answers remain private until acceptance; structured answers can appear on the public job. Private snapshots are stored atomically in a service-role-only table.
- Online versus at-location is asked only for tutoring, homework help, remote-capable IT support and custom requests. Cleaning, moving, gardening, childcare, pets, home help, winter services and physical repairs use at-location automatically. The API rejects online mode for physical services.
- LocationIQ autocomplete runs through the server on request and registration addresses in web and app. The API key is a Vercel Production secret. A database quota guard limits requests to 4,900/day, 55/minute and one per second, below the free-plan allowance. Manual address entry remains available.
- Google sign-in uses Supabase PKCE, local-only redirect validation, cancellation/error feedback and a native callback. Existing Google users can complete provider onboarding without creating a second account or replacing their password. Provider approval remains pending until reviewed.
- Google OAuth is configured in the Momkins Google Cloud account; Supabase Google provider is enabled. Only standard name/email scopes are requested.

## Verification

- 53/53 regression suites passed. New checks cover quota enforcement, question privacy, authorization, answers, physical-service eligibility and Google callbacks.
- Web and native TypeScript passed; Next production build and Expo iOS/Android/web export passed.
- Local browser: cleaning has no online choice and proceeds after required answers; tutoring offers online or at-location. Online request flow omits the street field.
- Live database migrations 20261213090000, 20261213091000 and 20261213092000 were applied transactionally. There are 51 questions, 49 active; duplicate work-mode questions were hidden.
- Admin API live check: anonymous access rejected; admin read and save of an unchanged inactive question succeeded. No active question content changed during the check.
- Supabase Google provider and Vercel LocationIQ secret saved and confirmed in their dashboards.

## Native build scope

Version 1.0.8, iOS build 14 / Android versionCode 14. The user requested Google-only iOS EAS and Android APK/AAB builds and deferred Apple sign-in and App Store review submission. Apple UI, native dependencies and entitlement were removed; Supabase Apple provider was disabled. The Apple Developer capability was prepared but is not used by these builds.

The previous iOS 1.0.7 version was checked on 13 December and is READY_FOR_SALE. New build artifact IDs, deployment verification and final smoke checks will be appended after completion. Physical-device OAuth/push testing is not claimed.
