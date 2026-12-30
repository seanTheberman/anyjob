# AnyJob posting, verification and publication review

Release scope and pre-deployment checks. No dependency changes or installations were needed.

## Customer experience

- A blank Post a job opens “What service are you looking for?” on web and in the current Expo app. Choosing a category goes straight to “Specify your need”. Multiple services can be selected there. Returning to the same category preserves selections. Changing categories clears incompatible answers. Explicit Other, typed custom searches, preselected service links, shifts and saved drafts retain their special routes. The legacy dashboard booking wizard also advances on category choice.
- Pickup and delivery floors support text such as Ground floor, 2B and 0. The web and Expo clients and the server normalize the old numeric definitions for moving floor fields. The SQL update keeps IDs, labels and old snapshots. Numeric item counts remain numeric. New text answers use the existing private answer snapshot. The customer, admins and authorized booked provider can see those details. Providers cannot inspect those free-text answers while bidding. The legacy booking form stores them as strings in its existing notes.
- Desktop buyer account, provider profile and provider signup now offer camera photos for both sides of the ID and a guided selfie video. Camera access starts on demand. Audio is off. The user can preview, retake, cancel or confirm, with a 30-second recording limit and file selection as fallback. Account and profile capture use the existing signed upload and completion flow. Signup reuses its existing validation and authenticated multipart upload after registration. Existing file limits, resource checks and provider insurance requirements still apply.
- The two signed-in verification pages offer a QR link to the corresponding AnyJob login redirect. It contains only a fixed public URL. Sign in on the phone with the same account, complete the uploads and refresh the computer. Unsaved signup forms and login sessions do not transfer. Existing mobile web and native camera options remain. The Expo checklist now distinguishes evidence received from verification approval.
- Front and back labels are matched separately in the web account views, mobile API, buyer checks, trust calculation, provider approval and missing-document email. One legacy ID URL cannot stand in for both sides. Duplicate labels on the same side cannot satisfy the opposite side. Two older unlabelled records can fill two slots. Reviewers still need to inspect the actual images.
- Turning left and right is guided for human review. The camera cannot verify liveness, match a face or authenticate a document. No biometric provider is configured in this flow. Automated checks would need an approved provider, credentials, server-verified results bound to the user, retention and consent decisions, and a manual fallback. Existing buyer quote and payment settings can check evidence completeness or an existing approved override. Uploading does not grant approval.

## Publication policy for review

The current web and native public job forms both use `POST /api/mobile/requests`. Previously all these jobs were inserted as `pending`. The marketplace feeds query `submitted`. The manual moderation action tries `approved` first and falls back to `submitted` on the legacy enum. Validate the actual enum and manual visibility before rollout.

The new server switch `ANYJOB_AUTO_PUBLISH_VERIFIED=true` is **off by default**. When enabled, eligible requests become `submitted` in the insert transaction. The database records `auto_published`. No existing job is republished. Emergency and normal requests pass through the same checks.

- The proposed initial scope covers in-person public cleaning, handyman, gardening, moving, winter services, furniture assembly and mounting jobs. Require the current questionnaire, valid catalogue and answers, supported job and schedule choices, verified marketplace location, confirmed email, active accounts, explicit buyer KYC approval or approved manual status, and no conflicting identity, suspension, watchlist or medium/high risk flags. The API excludes the app-review location shortcut. The database checks eligibility again for account and location state and requires a service-role insert.
- Private or targeted jobs, custom jobs, Other, attachments, remote work, legacy clients missing the photo count and content flagged for contact details or safety review stay on existing paths. Shifts, admin-created jobs and AnyJob Select retain separate workflows. Invalid submissions still fail validation. Only new submissions can be promoted. Newly approved buyers with older pending jobs still need moderation for those jobs.
- The text filters are heuristics. They can miss harmful content or hold legitimate requests. No image moderation service was introduced. The database prevents adding unreviewed images to an automatically published live job and prevents ordinary client writes to its published content. Missing publication settings or missing approval sources cause a hold. Keep the manual queue staffed, including emergency holds. Decide who handles them and how quickly.
- Existing public job notifications use `job_marked_live` when the provider alerts setting is enabled. Alert failure does not undo the saved job. Check notification logs independently. Quoting, blocking, booking and payment checks remain in place.
- Confirm the initial seven categories, moderation criteria and the operational owner of buyer KYC approval. The rule requires an approved value in `buyers.kyc_status`. A submitted upload or a general profile badge alone will not qualify. The provider review screen is separate. Confirm how buyer approvals are recorded before predicting coverage.

## Connection fee and contact visibility

The normal homeowner flow selects a pending quote. The checkout handler checks the owner, job state, blocks, configured buyer verification and any private provider decision. Stripe collects the AnyJob charge. The provider quote remains payable directly to the provider. Verified payment via the success handler or webhook runs booking fulfillment, accepts the winning bid, closes competing bids and links the conversation. A return URL alone cannot unlock a bid. The job API relies on the accepted bid as the authority.

No price or checkout logic was changed for this feedback. The release keeps the existing booking calculation in src/lib/booking-token.ts. The separate local fee changes are excluded.

The buyer can see provider profile information and quotes before acceptance. The accepted provider sees the customer's phone, email, exact location and private answers in the job detail API. Buyer and provider have booking chat after acceptance. Private directed requests can already use a requirements conversation before payment. The buyer-facing quote and request views do not show a dedicated post-payment provider phone/email reveal. Decide whether the buyer should receive those fields too, with what consent, and whether private requirements chat should remain available. No new contact disclosure was added.

The provider list previously spread the inquiry row, exposing contact fields and session IDs before payment. It now returns allowed listing fields only. Public job details hide held requests from non-owners. Visit codes are limited to the accepted pair in these job APIs. Unstructured user messages and other channels require separate controls if strict off-platform contact prevention is a product requirement.

## Local validation

- Web and Expo TypeScript checks, optimized Next build, Expo exports for Android, iOS and web, and `git diff --check` passed. The Expo exports are JavaScript bundles. No signed app binaries were created.
- Playwright ran `tests/e2e/sean-posting.spec.ts` and `tests/e2e/multiple-services.spec.ts` against localhost. Six cases passed. Two desktop-only camera cases were skipped under mobile Chrome. The tests used simulated Chromium media and stubbed upload endpoints. They exercised navigation, multi-selection, returning to a category, both floor inputs, numeric validation, retake, cancellation, permission denial, preview, track cleanup, signed upload handoff and the QR control.
- Fifteen local Node suites passed on the isolated release revision. The new publication suite runs the real request handler against a test adapter and isolated PGlite fixtures with SQL triggers. It covers regular and emergency publication, hold cases, settings and identity failures, direct-write restrictions, alert dispatch, distinct ID sides, private floor storage and HTML rendering. The contact suite exercises the real list and detail handlers with fixture data. External services are mocked.

Run the local checks from the project root using the existing dependencies. Use the Next binary directly since the project build wrapper also configures Stripe.

```sh
./node_modules/.bin/tsc --noEmit --pretty false
(cd anyjob-mobile && ./node_modules/.bin/tsc --noEmit --pretty false)
./node_modules/.bin/next build
(cd anyjob-mobile && ./node_modules/.bin/expo export --platform all --output-dir "$(mktemp -d /tmp/aj-sean-mobile-XXXXXX)")
for suite in sean-contacts sean-publication private-request-guards service-questions multiple-services inquiry-moderation-enum provider-onboarding-safety booking-authority profile-authority public-profile-privacy private-payment-gates booking-fulfillment booking-transactions select-checkout public-content
do
  node "scripts/test-$suite.cjs" || exit 1
done
```

Start `./node_modules/.bin/next start -H 127.0.0.1 -p 4173` in one terminal. In another, run `PLAYWRIGHT_SKIP_WEBSERVER=1 ./node_modules/.bin/playwright test tests/e2e/sean-posting.spec.ts tests/e2e/multiple-services.spec.ts`.

## Proposed rollout after explicit approval

1. Review and isolate this diff from unrelated local changes, particularly fee work in the job and customer request details. Include new components, helpers, tests, SVGs and both migrations. Keep pricing changes and `20261222180000_ireland_booking_fees.sql` separate unless expressly approved. Rerun checks against the exact release revision.
2. On an approved non-production database first, back up the relevant definitions and check existing profile and booking authority protections, verified-location trigger, private answer storage, role restrictions, flags, KYC values and job status enum. Test direct Supabase access as guest, unrelated user, owner and provider. This review checked app APIs and isolated triggers, not deployed grants or row policies.
3. Apply only `20261223100000_moving_floor_text.sql` followed by `20261223101000_verified_job_publication.sql` through the reviewed migration process. Verify the two moving questions and trigger order. Leave the switch off for initial web/API release. Check CMS overrides for mobile step titles and submit labels. Confirm the existing notification function and allowed camera permissions over HTTPS.
4. Test with non-production accounts, synthetic documents and sandbox Stripe. Confirm signed Cloudinary upload and replacement, registration, manual review, both role redirects, contact visibility, payment cancellation, duplicate webhook handling, blocked users, private requests and alert delivery. Check actual iPhone, Android, Safari and desktop Chrome. The committed QR assets point to www.anyjob.ie. Verify the intended host before scanning, and use a test-host equivalent during staging. Regenerate assets with `node scripts/generate-verification-qr.cjs` if the destination changes. Do not embed tokens.
5. On an approved test environment enable the flag, verify immediate marketplace visibility, emergency holds, manual review, media rejection and alert deduplication. After release approval, repeat the approved migrations on the target, then use the existing main-to-Vercel process. Release current Expo client changes through a compatible runtime update or signed builds after device QA. Older clients missing photo counts remain on manual review. No new native dependency is required.
6. Enable the server flag on the target only after operational sign-off and redeploy the server. Monitor live versus held counts, flags, publication warnings and alert errors. Roll back by disabling the flag and redeploying, then manually review affected live jobs using the marker. Roll back client releases separately if needed. Keep the text-capable schema and private snapshots. Avoid converting existing text back to numbers.
