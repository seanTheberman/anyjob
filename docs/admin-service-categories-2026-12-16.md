# Admin service categories and subcategories

## Scope and use

Open **Admin → Service categories**. Use **Add category**, save its name and settings, then select it and use **Add subcategory**. Existing items have edit controls. Display order, visibility, category colour/icon and online-work eligibility are editable. The selected category has a coloured background and checkmark. **Manage follow-up questions** opens the question editor for that category.

The shared catalogue now supplies web and mobile booking, browsing, provider selection and category search. The admin assistant has a validated `service_category` workflow using the same authenticated API. No model training is required.

## Data and compatibility

- Migration: `supabase/migrations/20261216093000_admin_service_catalogue.sql`.
- Seeds the existing 21 categories and 224 subcategories with their original identifiers and online-work settings.
- Category/subcategory references and parent relationships remain immutable. Hide items instead of deleting them, preserving existing jobs and questions.
- Rename history preserves provider matching where older profiles stored a category name.
- Admin writes enforce authorization, duplicate checks, optimistic concurrency and audit logging. Direct anonymous/authenticated database access is denied.
- Public catalogue reads expose active items; admin reads include hidden items. Reads are paginated beyond the default database row limit.
- Clients refresh the catalogue on focus and periodically. Once the updated mobile client is released, later catalogue edits require no app rebuild.

## Verification

- All 60 isolated regression suites passed. The subsequently extended catalogue and public-profile suites also passed.
- Catalogue tests run the migration and actual admin API against local PostgreSQL via PGlite, covering creation, invalid input, duplicates, parent validation, renaming, stale writes, online eligibility, hiding/restoring, direct-access denial and more than 1,000 services.
- Web and mobile TypeScript checks passed.
- Desktop and phone browser flows passed for category/subcategory creation, edit selection and customer booking. Catalogue requests were intercepted in browser tests; no production categories or jobs were created. One phone run timed out during the existing remote admin login; its retry passed.
- Local iOS and Android Expo exports passed. These are bundle checks, not signed IPA/APK/AAB builds or store releases.
- Next.js production build passed, including its TypeScript check.

## Release status

Initial implementation was local only. See `beauty-multiple-services-2026-12-19.md` for the combined changes and current migration/deployment requirements.

For a later authorized release, apply the migration to the intended database before deploying the web code, then release the matching mobile update. Before migration, the public API falls back to the bundled catalogue; the admin editor reports the missing migration rather than pretending to save. Installed mobile versions without this change keep their bundled categories until updated.
