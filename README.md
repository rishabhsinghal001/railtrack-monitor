# Railway Track Inspection and Defect Reporting System

Student mini-project demonstrating railway-track inspections, defect reporting, role-based portals, maintenance status history, and a SQLite database. The included Udaipur–Jaipur dataset is **simulated demo data**, not an official railway dataset or an engineering-approved route/chainage reference. Do not use this application for real safety decisions.

## Requirements
- Node.js 18 or newer (Node.js 20/22 recommended)
- npm
- Internet access in the browser for OpenStreetMap tiles/geocoding features

## Install and run
1. Extract the ZIP and open a terminal in the `railway-track-inspection-final` folder.
2. Install dependencies: `npm install`
3. Copy `.env.example` to `.env` and set a long random `SESSION_SECRET`. Keep `.env` private.
4. Start the app: `npm start`
5. Open the portals:
   - Main landing page: http://localhost:5500/
   - Administrator: http://localhost:5501/ or http://localhost:5500/admin
   - Supervisor: http://localhost:5502/ or http://localhost:5500/supervisor
   - Worker: http://localhost:5503/ or http://localhost:5500/worker

The server initializes `data/railway.db` and seeds demo accounts at startup. Stop the server with Ctrl+C before running the dataset import. Then run `npm run seed`, and restart `npm start`. The seed command is idempotent and will skip importing duplicate simulated inspections.

## Demo accounts
- Worker: `worker@railway.local` / `Worker@123`
- Supervisor (all states): `supervisor@railway.local` / `Supervisor@123`
- Rajasthan supervisor: `supervisor.raj@railway.local` / `Supervisor@123`
- Maharashtra supervisor: `supervisor.mah@railway.local` / `Supervisor@123`
- Delhi NCR supervisor: `supervisor.del@railway.local` / `Supervisor@123`
- Karnataka supervisor: `supervisor.kar@railway.local` / `Supervisor@123`
- Gujarat supervisor: `vikram.sharma@railway.local` / `Supervisor@123`
- Demo admin: `admin@railway.local` / `Admin@123`

Change demo passwords before any non-demo use. These accounts and passwords are for local demonstration only.

## Create a personal admin account
After starting the server once so the database schema is initialized, stop it and run:
`npm run create-admin -- "Your Name" "your-email@example.com" "A-Strong-Password-123"`
Then restart the server and sign in on the admin portal.

## Validation and diagnostics
- `npm run check` checks JavaScript syntax.
- `npm run validate` runs static frontend/backend feature checks.
- Start the server, then `npm run test:isolation` checks worker data state isolation using read-only GET requests.
- `node scripts/inspect-worker-records.js` prints records linked to user ID 2; it makes no changes.

## Project layout
```text
railway-track-inspection-final/
  server.js
  package.json
  .env.example
  public/
    index.html, app.js, style.css
    admin.html, admin.js
    supervisor.html, supervisor.js
    worker.html, worker.js
    vendor/leaflet.js, vendor/leaflet.css
  scripts/
    seed-dataset.js, create-admin.js
    validate_features.js, verify-worker-isolation.js
    inspect-worker-records.js
  datasets/
    inspection_dataset.json/.csv
    defect_dataset.json/.csv
    route_stations.csv
  data/ (created at runtime; database is not bundled)
  uploads/
```

## Notes
- The server listens on ports 5500, 5501, 5502, and 5503. Ensure these ports are free.
- The database is intentionally excluded from the ZIP so it is initialized cleanly on each installation.
- The cleanup script uploaded with the original files contained hard-coded record IDs and destructive SQL. It has been replaced with a read-only inspection script to avoid deleting or changing unrelated data.
- The UI is a student demonstration, not a production railway maintenance platform. Production deployment would require security review, strong credentials, HTTPS, persistent session storage, access-control testing, and engineering validation.
