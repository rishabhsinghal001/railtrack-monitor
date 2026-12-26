const path = require('path');
const fs = require('fs');
const sqlite3 = require('sqlite3').verbose();

const rootDir = path.join(__dirname, '..');
const dbPath = path.join(rootDir, 'data', 'railway.db');
const uploadsDir = path.join(rootDir, 'uploads');

const db = new sqlite3.Database(dbPath);

console.log("=== RailTrack Monitor: Purging All Portal Inspection & Defect Data ===");

db.serialize(() => {
  // Disable foreign key constraint during purge
  db.run("PRAGMA foreign_keys = OFF");

  // Delete all inspection and defect records
  db.run("DELETE FROM defect_history");
  db.run("DELETE FROM defects");
  db.run("DELETE FROM inspections");

  // Reset auto-increment counters so new IDs start from #1
  db.run("DELETE FROM sqlite_sequence WHERE name IN ('inspections', 'defects', 'defect_history')");

  // Re-enable foreign keys
  db.run("PRAGMA foreign_keys = ON");

  // Clean uploaded images in uploads folder
  if (fs.existsSync(uploadsDir)) {
    const files = fs.readdirSync(uploadsDir);
    let removedCount = 0;
    for (const file of files) {
      if (file !== '.gitkeep') {
        try {
          fs.unlinkSync(path.join(uploadsDir, file));
          removedCount++;
        } catch (e) {
          console.warn(`Could not remove ${file}:`, e.message);
        }
      }
    }
    console.log(`Cleared ${removedCount} uploaded photo(s) from uploads/`);
  }

  // Optimize and compact database
  db.run("VACUUM", (err) => {
    if (err) console.error("VACUUM error:", err.message);
  });

  // Verify counts
  db.get("SELECT COUNT(*) AS c FROM inspections", (err, row) => {
    console.log(`Inspections remaining: ${row?.c || 0}`);
  });
  db.get("SELECT COUNT(*) AS c FROM defects", (err, row) => {
    console.log(`Defects remaining:     ${row?.c || 0}`);
  });
  db.get("SELECT COUNT(*) AS c FROM defect_history", (err, row) => {
    console.log(`History remaining:     ${row?.c || 0}`);
  });
  db.get("SELECT COUNT(*) AS c FROM users", (err, row) => {
    console.log(`User accounts active:  ${row?.c || 0} (Admin, Supervisors, Worker)`);
    console.log("\n>>> SUCCESS: All portal data has been wiped clean! <<<");
    console.log("You can now add your own inspections and defect reports from any portal.");
    db.close();
  });
});
