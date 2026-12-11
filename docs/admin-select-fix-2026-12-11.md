# AnyJob Select fixes — 11 December 2026

The live admin-job test reached email delivery and quote selection, but fee checkout returned `payment_unavailable`. Production lacked `ANYJOB_SELECT_STRIPE_ENABLED`; this non-secret setting is now `true` for the next Vercel production deployment. Existing Stripe credentials and the signed booking webhook remain in use. Only the AnyJob fee is charged online; the provider quote is paid separately in cash/on-site.

Admin-created jobs previously required the admin's own verified location, which could also overwrite the customer's job city. The admin endpoint now validates the entered Irish job city. Migration `20261211090000` permits this explicit location only for a service-role write attributed to an actual admin with matching job ownership and Select markers. It does not fabricate GPS verification or change ordinary customer location verification. The obsolete schema fallback that silently dropped Select markers is removed.

Recipient job-created emails now link to public next-step guidance instead of the provider dashboard. Quote emails show the provider cash/on-site amount, separate online fee and combined total. Stripe checkout describes the fee-only charge. Temporary payment unavailability has its own explanation and retains the quote token for retry.

Validation: 50 isolated regression suites and TypeScript pass. Location tests cover missing location, non-admin and authenticated callers, invalid countries/cities, preservation of the job city despite a different admin location, and unchanged customer-location behavior. Checkout tests cover disabled/missing configuration, token retention, closed/private/blocked jobs and the fee-only amount. The migration passed a rollback dry-run on the production schema before application.

The first live QA job `148ab935-3949-4589-b749-2feb8c4f8ff9` was closed and its temporary QA-admin location removed. Reverification evidence is saved locally under `output/select-fix-2026-12-11/`; no real charge is authorized by this QA check. Web and Edge changes do not require new native app binaries.
