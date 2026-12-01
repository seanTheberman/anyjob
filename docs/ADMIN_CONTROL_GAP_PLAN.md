# Admin control gap plan

## Objective

Use the database-backed admin console as the source of truth for user-facing content and safe operational configuration across web and mobile. Secrets, deployment configuration, webhook credentials, and destructive financial operations remain outside the general content editor.

## Completed in this pass

- Added category visibility and ordering controls shared by the web category bar and mobile home screen.
- Registered the previously missing `home.shifts.title` content key.
- Expanded editable authentication, registration, welcome, reset-password, and plan-screen copy.
- Reduced content cache delay and forced a refresh when a consuming screen mounts.
- Rendered configured plan currency, discounts, labels, and payment terms in mobile.
- Exposed the business Stripe coupon field already supported by the plan schema.
- Added mobile delivery for enabled buyer/provider warning messages.
- Added mobile account links to admin-managed privacy, terms, and refund policy pages.
- Removed bulk payment buttons that did not perform Stripe reconciliation or refunds.
- Added a contract check that fails when a static mobile content key is missing from the admin catalog.
- Added automatic admin copy keys to shared mobile headers, sections, fields, actions, rows, loading, empty, and error states.
- Added custom `ui.*` content keys for screens that do not need a native data-shape change.
- Added content drafts, publish batches, revision history, rollback, and an optimized Cloudinary-backed media uploader.
- Added validated runtime controls for KYC gates, provider response SLA, support escalation, match radius, reminders, provider alerts, and risk/support toggles.
- Wired those controls into bids, payment acceptance, provider matching, job alerts, reminder delivery, and support prioritization.
- Added a unified Stripe transaction ledger with transaction detail, read-back reconciliation, confirmed partial/full refunds, idempotency, and audit logs.
- Made payment, escrow, wallet payout, booking paid-state, and subscription records read-only in the general admin assistant so financial state can change only through guarded workflows.
- Removed paid-plan dummy activation when Stripe is unavailable.
- Added native mobile business-plan checkout and secure mobile return handling for buyer, provider, and business subscriptions.
- Added controlled plan creation, ordering, and archiving using stable plan IDs.
- Added optional email and Expo push channels to admin broadcasts with recipient/delivery counts and mobile token registration.

## Phase 2: content coverage

- Static high-traffic copy is catalogued; shared UI primitives resolve safe custom keys for the remaining route-specific copy.
- Draft, publish, revision history, rollback, and media uploads are implemented.
- Web/mobile copy is shared where both surfaces intentionally use the same content key.

## Phase 3: operational settings

- Validated runtime settings and code fallbacks are implemented separately from policy prose.
- Enforcement is wired to the relevant APIs and reminder/support services.
- Type checks and route-level browser smoke tests cover the resulting contracts.

## Phase 4: payments and plans

- Transaction detail, reconciliation, refunds, native business checkout, and controlled plan lifecycle are implemented.
- Checkout uses a configured Stripe Price when supplied and otherwise creates price data from the reviewed admin amount.
- Live Stripe price comparison remains a release-operations check because it requires the production Stripe account and is not performed by local tests.

## Phase 5: notification delivery

- In-app broadcasts remain in `eloo_notifications`.
- Optional email and push delivery, mobile token registration, counts, and audit results are implemented.
- Broadcast copy and channels are selected in admin without exposing provider credentials.
- Existing scheduled reminders now respect validated runtime enablement and SLA fields.

## Verification gates

- `npm run test:mobile-content`
- `npx tsc --noEmit`
- `cd anyjob-mobile && npm run typecheck`
- `npm run lint`
- `cd anyjob-mobile && npm run lint`
- `cd anyjob-mobile && npx expo export -p ios`
- Playwright admin smoke test for content publish, category controls, settings, and payments ledger.
- Expo device smoke test for home, authentication, plans, warnings, and policy links.

## Release rule

Database content and supported runtime settings can change without a native release. A new App Store build is still required whenever mobile code must learn a new field, screen, native permission, payment return path, or rendering behavior.

## Activation status

- Applied `20261130180000_admin_control_completion.sql` to the linked production Supabase project and recorded migration version `20261130180000`.
- Saved all validated runtime toggles and thresholds through the admin Settings page.
- Verified a temporary content publish and rollback through admin against the mobile API, web frontend, and Expo frontend.

## Final parity audit

- Buyer, provider, and business profile writes now preserve the authenticated email and server-verified country/location instead of trusting editable client fields.
- Mobile buyer, provider, and business screens use the same account, verification, service-area, plan, request, bid, shift, review, support, and notification APIs as the web application.
- Buyer quote acceptance shows the provider quote, AnyJob booking payment due now, and total cost; a buyer can decline a quote and a provider can withdraw a pending quote.
- Bid acceptance, work-shift escrow, and AnyJob Select quote payments now fail closed in production when Stripe is disabled or unavailable. Dummy success is limited to an explicit non-production local test mode.
- Mobile buyer, provider, and business plan checkout returns through a verified app deep link and refreshes account entitlements after Stripe confirmation.
- Bid visibility is scoped to the owning buyer or bidding provider; unrelated authenticated accounts cannot enumerate private bids.
- Android Firebase initialization and FCM v1 credentials are configured, with Expo push-token registration feeding the admin notification channel.
- A dedicated testing admin was verified across every admin route plus provider and business approve/suspend actions without changing the owner account.
- Browser verification passes 30/30 flows across desktop and mobile viewports. TypeScript, the 73-key mobile-content contract, Expo Doctor 20/20, production web build, and runtime dependency audit also pass.
- A signed Android `1.0.5` APK was built, signature-verified, installed on a physical Redmi Note 10 Pro, and cold-started without a fatal native or Firebase initialization error.
- A live role smoke test passed customer verification/account access, provider wallet/bids, business shift posting and application review, country-scoped request creation, and cleanup across the dedicated review accounts. No real payment was executed.

## Production release verification

- Deployed commit `03ef326` to the existing `the-berman/anyjob` Vercel production project through the linked GitHub `main` branch.
- The live `/api/mobile/plans` route now returns the correct role-specific plans for the dedicated review identities: buyer `buyer-premium`, provider `pro`, and business `business-pro`.
- The review-plan maintenance script now stores business access in `business_plan_subscriptions`, removes the non-paid legacy buyer-plan row for that dedicated business test account, and validates all returned plan IDs against the active role-specific catalog.
- Restored `demo@anyjob.com` to a dedicated buyer review identity by removing an unreferenced pending QA business attachment, recreating its buyer profile, preserving its requests, and recording the change in the admin audit log.
- The local role smoke test now asserts plan families and passes buyer (`buyer-premium`), provider (`pro`), and business (`business-pro`) access plus request, shift, application, wallet, and cleanup flows.
- Provider KYC admin updates start auth-user validation in parallel with document checks, reducing avoidable serial latency. Remote integration setup and cleanup now use realistic timeouts and retry the admin identity lookup.
- The same role smoke test passes against `https://anyjob-mu.vercel.app`, including temporary shift/request creation and cleanup. No real payment was executed.
- Live payment endpoints reject unauthenticated checkout attempts, and mobile content returns the deployed admin-managed catalog.
- Live API transport showed one intermittent `fetch failed` before a complete retry passed. The mobile login/session retry and timeout handling are included locally, but production infrastructure latency still requires monitoring after deployment.

## Intentional control boundaries

- API secrets, Stripe secret keys, webhook signing secrets, Apple/Google credentials, and deployment configuration are not editable from the general admin panel.
- Native permissions, new screens, deep-link schemes, and app binary behavior still require a signed app release.
- Refunds require transaction detail, Stripe reconciliation, explicit confirmation, and an audit entry; they are not exposed as an unguarded bulk action.

## Release-only work not performed

- Verify configured Stripe Price IDs against the intended test/live Stripe account.
- Produce App Store/Play Store releases after the database and backend are released. A local signed Android APK was produced for device testing only.
