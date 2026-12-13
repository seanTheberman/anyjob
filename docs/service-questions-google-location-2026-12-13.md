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

## Follow-up admin corrections

The initial editor showed all categories below a category field that only controlled the draft. This confused category browsing with editing; saving also reset the draft to Cleaning. The corrected editor filters the question list by the chosen category, keeps category selection separate from the question draft, shows a red selected card with an Editing badge, and preserves the saved question and category. Desktop uses a list/editor layout; mobile scrolls to the editor and reserves bottom space for the admin assistant.

Browser checks covered Cleaning, IT Support and Home Help, including selected styling, excluding other categories, and saving an unchanged hidden IT question without resetting selection. Mobile mouse/touch-style click on Save succeeded without opening the assistant. A remaining original French garden-waste seed label was translated by migration 20261213093000 without overwriting administrator edits.

Admin login now handles network failures and an eight-second request timeout, resets its loading state on failures and uses a single fresh navigation after successful authentication. API timing from this machine to production was 1.574 seconds; this is one measurement, not an instant-login guarantee. The admin frame no longer eagerly prefetches every administration page at sign-in; it prefetches the specific navigation item on hover/focus. Layout authorization and notification-count reads run concurrently while rendering remains gated by authorization.

Production commit cfb7643 was verified READY through GitHub/Vercel. Live questions returned six Cleaning questions and LocationIQ returned five Dublin suggestions. The new iOS EAS build 1d5ff615-7db4-4ad8-aefa-e1b082b47598 completed; no App Store submission was made.

## Expanded service catalogue and question scope

- Preserved existing category/service IDs and added all 195 links in the supplied service directory to real booking selections. The shared data now has 21 categories and 224 category/service entries (178 distinct display names); discovery groups intentionally cross-list services.
- Web booking, native booking, admin question editor, directory links, search and home category lists use the expanded catalogue. Web/native JSON copies are checked for exact parity.
- Added 546 service-specific editable questions. Existing seeded category-wide questions exclude the newly added services so, for example, car washing does not ask for home size. Admin can edit exclusions and filter questions by service.
- Question selection retains category, has visible selected state, and the service/category relationship is validated on save.
- Added an atomic service-role-only reorder function with an audit entry and range validation. Existing answers remain unchanged.
- Catalogue migration and reorder migration applied to the existing AnyJob Supabase project. No new hosting destination created.
- Validation: 55 isolated regression suites, web/native TypeScript, production Next build; browser confirmed Car Washing shows three relevant questions and IT Support remains selected after selecting Device type.
- Native build 15 (version 1.0.8) includes this expanded catalogue. Build 14 artifacts predate this expansion.

## AnyJob Brain admin capability update

- Added question create/edit/hide/restore/atomic reorder, with the same category/service/option validation as the editor. Question updates preserve historical answers; UI saves detect stale versions.
- Added validated workflow adapters for jobs, user access flags, provider KYC, business review, support replies/assignment, safety reports, review removal, web/app content draft/publish/rollback, marketplace settings, admin-posted jobs and failed notification retry. These reuse the existing admin handlers rather than skipping their checks or notification logic.
- Added reads for content/revisions, audit history, safety reports and notification dispatch errors, and blog draft/publish fields. Payments remain readable; refunds retain the dedicated payment screen's confirmation. Media upload, broadcasts, app builds, deployments and credentials remain dedicated interfaces; the assistant does not claim those powers.
- Requests can read records and prepare a change in one instruction. Invalid/placeholder IDs and uneditable fields are rejected. Writes still show a review card before applying. Failed confirmations remain retryable, network failures are surfaced and successful changes refresh the page data.
- Error responses identify validation fields, permission/not-found/conflict conditions, provider HTTP codes and a server reference without exposing credentials or stack traces. A failing Hugging Face fallback no longer masks the actual Groq error.
- Real-provider discovery showed the former Llama model unavailable (404). GPT-OSS 120B/20B are available on the existing Groq account. Model requests use native action arguments, bounded context and an alternate Groq model for unavailable/rate-limited/invalid action responses. Hugging Face is used only when Groq is not configured.
- Live checks: model resolved Car Washing's existing question ID and proposed the correct rename; a hidden QA question was created, edited, reordered and kept hidden, then removed. No public QA question was activated. Mock checks cover provider format recovery, rate-limit error preservation and already-hidden no-op handling.

## Production assistant configuration

The first production model check returned `MODEL_NOT_CONFIGURED`: the existing Vercel project had no assistant provider credential. The working local Groq credential has now been added as a server-only Production secret to `the-berman/anyjob`, with `GROQ_ADMIN_ASSISTANT_MODEL=openai/gpt-oss-120b`. No credential was added to Git or the native bundle. Main commit `9509aec` deployed successfully to the existing Vercel production project. An authenticated request to `www.anyjob.ie/api/admin/assistant` returned HTTP 200 and correctly prepared a rename of the existing Car Washing question; the rename was not applied. Production question scope returned exactly the three car-wash questions using the preserved `mobile-car-wash` service ID. Hugging Face's earlier HTTP 402 means that provider required billing/credits; no billing purchase was made. Groq quota/rate limits still apply and are reported explicitly.

## Final native artifacts

All three EAS builds finished for 1.0.8 build 15. Signed IPA, production APK and production AAB are downloaded under `output/store-release-1.0.8/`. See [build 15 release notes](../anyjob-mobile/release-notes/1.0.8-build-15.md) for exact build IDs, hashes, checks and distribution limits. Android installed and launched in an API 36 emulator with no captured crash or React Native error. No new App Store or Google Play submission was made.
