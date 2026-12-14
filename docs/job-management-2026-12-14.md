# Accepted job management — 14 December 2026

## Behaviour

Customers and assigned providers can open **Manage job** from job details and web/native chats. The redesigned responsive panel has a fixed header, status badge, date/price summary, selected action cards, an alerts switch and expandable policy/history. Native uses the same hierarchy and native date/time pickers.

- Reschedule or increase/decrease the directly paid provider price by proposing a change with a reason. The other party accepts or declines; authors can withdraw. One proposal may be pending at a time. Work that has started cannot be rescheduled.
- **Cancel task** requests cancellation from the other party. Acceptance closes the job; declining leaves it active. The existing AnyJob fee is not automatically refunded; support retains fee review/refund authority.
- Price changes update the current agreed provider price without rewriting the original bid/paid receipt, charging a card or issuing a refund.
- **Post a similar task** opens an editable new request for the original customer. Service, description and reusable scope are copied. Dates, address/location verification, contacts, private answers, messages, photos, assignment and payment data are not copied. Fresh answers, schedule/location confirmation and normal submission/moderation apply.
- **Similar-job alerts** means new public jobs for the same service and city/country, or online service. This interpretation was stated because the video did not specify alert behaviour. Alerts can be switched off. Private jobs, other cities/countries and the user's own jobs are excluded; repeated publication is deduplicated. Public alert destinations work for customers and providers.

## Consistency and delivery

The service-role-only `manage_accepted_job` function receives the authenticated actor from the API and checks ownership/assignment again. It locks the job, rejects self-approval, detects stale terms, supports request replay and commits changes and notification work together. Direct authenticated table writes cannot bypass agreed schedule/price controls. Closing a job expires pending proposals. Original bid amounts remain unchanged.

New events: `job_change_requested`, `job_change_resolved`, `job_alert_subscription_updated`, `similar_job_available`. Email/in-app/push contracts, escaped content, stable delivery keys and role-correct links use the existing durable dispatcher. Push follows preferences and registered-device availability; queued delivery does not prove physical-device receipt.

## Verification

- 57 isolated suites passed, including notification-failure rollback, ownership, self-approval, stale terms, price increases/decreases, original-quote preservation, schedule validation, decline/withdraw/cancellation, terminal expiry, direct-write protection, private-job exclusion, deduplication and opt-out.
- API tests cover trusted actor selection, owner-only safe copying, conflict messages, pricing and notification retry keys.
- Four browser cases passed: customer/provider × desktop/mobile. Isolated API fixtures cover failure/retry with the same ID, reschedule, pending state, withdraw, cancellation entry, copy link, alerts, counterpart acceptance and overflow. No customer job was changed by these browser checks.
- Web/native TypeScript, Next production build and iOS/Android/web exports passed. Final native artifacts are recorded separately after completion.

## Rollout

Existing Supabase project `egtpwmzzjvyptmswddip`, existing Vercel AnyJob project, branch `main`; no new hosting destination. Migration `20261214090000` adds agreed price, change history, subscriptions/delivery dedupe and guarded transaction functions. The `platform-notifications` Edge handler includes the new events.

Native version 1.0.8, build 16 / versionCode 16. No new store submission; Apple sign-in remains deferred. Physical-device OAuth/push and live payment settlement are not claimed by these checks.

## Production verification

- Migration and `platform-notifications` handler applied to the existing Supabase project. The transaction function is executable by `service_role`, not authenticated clients.
- A production-database transaction exercised price acceptance, rescheduling, cancellation and alert settings, checked unchanged original bid pricing and queued notifications, then rolled back completely. No real job changes or emails were sent by this check.
- Commit `e0ceb3c6e16c51411ea4368698512b24a83f8c85` was pushed to `main`. Because the automatic Git deployment did not start, the exact GitHub commit was deployed to the existing Vercel project. Deployment `dpl_AFRwDZt5HLRs3Cfx6PEzpifaoaQQ` is `READY` / `PROMOTED` on `www.anyjob.ie` and `anyjob.ie`.
- Live read-only checks passed: anonymous access denied, owner management/copy allowed, unrelated users denied, invalid IDs rejected, and private fields absent from the reusable draft. No job mutations were made.
- iOS build 16 completed; bundle ID/version, ZIP integrity, deep/strict signature and production push entitlement verified. Apple sign-in entitlement remains absent.
- Android build 16 APK and AAB completed with package `ie.anyjob.mobile`, version `1.0.8`, versionCode `16`. APK signing and 16 KB alignment passed; AAB bundletool/manifest/JAR-signature checks passed. Both match the existing Android signing certificate, and ZIP integrity passed.
- APK installed and launched on the Android API 36 emulator. The process remained running with no fatal or JavaScript exception in the launch log. This is an installation/launch smoke check, not a physical-device OAuth or push-delivery test.

## Build artifacts

All three builds use implementation commit `e0ceb3c6e16c51411ea4368698512b24a83f8c85`:

- iOS: EAS build `5ba7a827-b96f-4391-ba8b-bfca6322c6ba`; `output/store-release-1.0.8/AnyJob-1.0.8-16.ipa`.
- Android APK: EAS build `8ac2c52b-e428-4dc1-9583-de10d4b834d3`; `output/store-release-1.0.8/AnyJob-1.0.8-16.apk`.
- Android AAB: EAS build `25508b51-15ed-4fc5-bd89-6ac5f3c2c74c`; `output/store-release-1.0.8/AnyJob-1.0.8-16.aab`.

Hashes, signing/version evidence and artifact URLs are in the ignored local `output/store-release-1.0.8/*16*` reports. Browser screenshots and live read checks are in `output/job-management-2026-12-14/`. Store submission and physical-device delivery are separate from these build checks.
