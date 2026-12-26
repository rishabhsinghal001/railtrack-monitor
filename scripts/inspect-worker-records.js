// Safe replacement for the uploaded hard-coded cleanup script. Read-only unless you use SQL manually after review.
const path = require("path"), sqlite3 = require("sqlite3").verbose();
const db = new sqlite3.Database(path.join(__dirname, "..", "data", "railway.db"));
db.all(`SELECT 'inspection' AS record_type,id,section_number,state,inspector_id AS user_id FROM inspections WHERE inspector_id=2 UNION ALL SELECT 'defect' AS record_type,id,section_number,state,reporter_id AS user_id FROM defects WHERE reporter_id=2 ORDER BY record_type,id`, (err, rows) => { if (err) { console.error(err.message); process.exitCode = 1; } else { console.log("Read-only review of records linked to user ID 2:"); console.table(rows); console.log("No rows were changed or deleted."); } db.close(); });
