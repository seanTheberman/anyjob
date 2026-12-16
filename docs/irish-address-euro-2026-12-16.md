# Irish property addresses and euro pricing — 16 December 2026

## Changes

Marketplace country verification remains based on the signed GPS/network result. The property's town, county and Eircode now have their own editable fields; LocationIQ selection fills all three on web and native registration/request forms. An unknown Eircode may remain blank. Irish codes are normalized with a space, including D6W routing keys; invalid formats and a different marketplace country are rejected server-side. This checks format, not the authoritative ownership or existence of an Eircode.

Changing the address clears its old Eircode. Refreshing the device location preserves edited address fields and saved profile details. Autocomplete retries one temporary HTTP 429 after the shared quota interval. Existing profile city/Eircode fields can be corrected. Business registration, shifts, buyer/provider signup and job creation retain the submitted property address.

Migration `20261216090000` stops job/shift triggers from overwriting property fields with GPS fields. Country authority, admin-posting checks and online-job privacy remain enforced. Device coordinates are not presented as the chosen property's coordinates. Existing rows are not bulk rewritten.

Provider marketplace/detail rates, filters, remaining dollar labels and currency icons use EUR/€. Existing payment routes already use EUR; this change does not convert or rewrite historical amounts.

## Verification

- 58 isolated regression suites passed; an additional actual marketplace rendering test passed for euro cards and price filters.
- Two browser cases passed (desktop and mobile): suggestion selection, county/Eircode fill, manual normalization, temporary quota retry, refresh preservation, submission payload and old-Eircode clearing. Registration was intercepted; no account was created.
- Web/native TypeScript and Next production build passed. Native all-platform export passed; the production update re-bundles final native code with production environment values.
- Production database transaction tested the new trigger definitions, property address preservation, verified country enforcement, blank Eircode and online privacy, then rolled back fully. No real job or email was changed by that check. Migration subsequently applied to existing Supabase project `egtpwmzzjvyptmswddip`.

## Release

Push `main` to the existing AnyJob Vercel project. Publish the native JavaScript update to the existing EAS `production` channel for runtime `1.0.8`; no native dependencies or app configuration changed. Earlier app runtimes do not receive this update. Deployment IDs and live checks are saved in ignored local `output/irish-address-2026-12-16/` evidence after rollout.
