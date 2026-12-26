# Corrections applied in this bundle

1. Combined the existing backend and main landing page with the newly uploaded admin, supervisor, and worker portals.
2. Preserved the latest uploaded index/app/style pair (the uploaded versions matched the corrected project's versions).
3. Corrected portal route mapping: `/admin`, `/supervisor`, and `/worker` now serve their own HTML files instead of all serving `index.html`.
4. Corrected the Admin Audit API URL from `/api/admin/audit` to the backend route `/api/admin/audit-logs`.
5. Added the Gujarat supervisor account to the server's demo supervisor seed list so the existing Gujarat preset has a matching account.
6. Rewrote the dataset seeder to use the compatible role/state/location schema, populate state fields, avoid duplicate imports, and label the sample data as simulated.
7. Moved the admin creation helper into `scripts/` and updated the portal URL in its output.
8. Replaced the uploaded hard-coded destructive cleanup script with a read-only record-inspection script. The original script could update/delete unrelated rows by fixed IDs.
9. Replaced the database-mutating workflow test with a read-only worker isolation check and made the feature validator use project-relative paths.
10. Added setup instructions, demo credentials, scripts, and the exact project folder layout in `README.md`.
11. Kept the SQLite database out of the ZIP so the app creates a clean database on first startup.

## Validation performed
- `node --check` passed for the backend, all four frontend JavaScript files, and the two main maintenance scripts.
- The static feature validator passed 8 checks.
- Portal HTML asset paths and backend route mappings were reviewed.
- A full live API/database integration test was not completed in this environment because dependency installation timed out. Run `npm install`, `npm run check`, `npm run validate`, and then test the portals locally.
