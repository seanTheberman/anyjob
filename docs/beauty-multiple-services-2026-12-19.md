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

The production readiness check found both the catalogue tables and the multiple-selection column missing. Supabase CLI authentication is waiting for the user's macOS Keychain unlock. `npm run build` now checks the required schema before compiling or running payment-webhook configuration. Until migrations are applied, the Vercel build is expected to stop and leave the previous deployment serving users. `npx next build` remains available for local compilation without a production database mutation.

The mobile exports validate JavaScript bundles; they are not signed IPA/APK/AAB builds or published EAS updates. A mobile release is still required for installed apps to receive the new selector.
