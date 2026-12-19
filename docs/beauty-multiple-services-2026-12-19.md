# Beauty, Other and multiple services

The footer now reads the editable service catalogue and includes **Other**, which opens a custom job request. **Beauty** contains 12 physical services: haircut/styling, hair colouring, blow-dry, makeup, bridal hair/makeup, manicure, pedicure, gel/acrylic nails, brows/lashes, waxing/threading, facials/skincare and men's grooming. Its follow-up questions are editable in admin.

Web and native booking step 2 now allow multiple selections and deselection. The first service remains in `subcategory_slug` for older integrations; all selections are stored in `subcategory_slugs`. Shared questions appear once, service-specific questions cover every selected service, and the server validates every selection and required answer. Remote work is offered only when every selected service supports it. Changing the selection clears stale answers/mode. Reviews, job descriptions, copied requests, mobile draft restoration and admin exports retain the complete selection.

## Validation

- 61 isolated regression suites passed, including real PostgreSQL migration tests, API persistence and rejection tests, legacy compatibility, question union/exclusions, copying and deployment readiness checks.
- Web and mobile TypeScript checks, Next.js production compilation and iOS/Android Expo bundle exports passed.
- Desktop and mobile browser checks covered footer links, multiple selection/deselection, required follow-up questions, Back navigation and admin category creation. Test catalogue writes were intercepted; no production jobs, notifications or categories were created by these tests.
- An initial development-server run reported an unexpected-token page error; the production desktop rerun passed. A production mobile admin login timed out against remote authentication; its retry passed. These are recorded rather than hidden by relaxing assertions.

## Database and deployment

Apply these migrations, in order, to the existing AnyJob database before deploying:

1. `supabase/migrations/20261216093000_admin_service_catalogue.sql`
2. `supabase/migrations/20261219090000_beauty_multiple_services.sql`

The initial deployment was stopped because the required database schema was missing. After Keychain access was restored, both migrations passed a production transaction dry run and were then committed to the existing AnyJob Supabase project. Verification returned 22 categories, 236 subcategories, 12 Beauty services and both migration-history entries. The database readiness check now passes. `npm run build` retains this check before compilation or payment-webhook configuration to prevent deploying against an outdated schema.

## Production release verification — 19 December 2026

- Main commit `6f3eb10` deployed successfully to the existing AnyJob Vercel project. Live catalogue responses returned 22 categories, 236 subcategories and 12 Beauty services. The homepage contains Beauty and Other links.
- The live Beauty questionnaire accepted Makeup and Manicure together, loaded the three shared questions once, required the people count, retained selections on Back, and correctly kept the service physical. No browser console errors were observed in this flow. No job was submitted.
- EAS production update group `9123b3fc-eaa2-41d5-a9d1-6fdbe2df30fe` published both platforms using the production environment. Public update manifests returned HTTP 200 and the new IDs: iOS `01a28ca3-94b0-7b71-9fb5-c89468cc8dbc`, Android `01a28ca3-94b0-70e1-a171-46995e88db55`.
- This is an over-the-air JavaScript update for compatible installed apps with runtime `1.0.8`, not a new signed IPA/APK/AAB or a new store approval. Delivery to an individual device was not tested.
