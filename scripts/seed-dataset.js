#!/usr/bin/env node
const path = require("path");
const fs = require("fs");
const sqlite3 = require("sqlite3").verbose();
const bcrypt = require("bcryptjs");
const root = path.join(__dirname, "..");
const dataDir = path.join(root, "data");
fs.mkdirSync(dataDir, { recursive: true });
const db = new sqlite3.Database(path.join(dataDir, "railway.db"));
const run = (sql, params = []) => new Promise((resolve, reject) => db.run(sql, params, function (err) { err ? reject(err) : resolve({ id: this.lastID, changes: this.changes }); }));
const get = (sql, params = []) => new Promise((resolve, reject) => db.get(sql, params, (err, row) => err ? reject(err) : resolve(row)));
const all = (sql, params = []) => new Promise((resolve, reject) => db.all(sql, params, (err, rows) => err ? reject(err) : resolve(rows)));
async function initSchema() {
  await run("PRAGMA foreign_keys=ON");
  await run(`CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT NOT NULL,email TEXT NOT NULL UNIQUE,password_hash TEXT NOT NULL,role TEXT NOT NULL CHECK(role IN ('worker','supervisor','admin')),created_at TEXT NOT NULL DEFAULT (datetime('now')),state TEXT DEFAULT 'All States')`);
  await run(`CREATE TABLE IF NOT EXISTS inspections(id INTEGER PRIMARY KEY AUTOINCREMENT,inspector_id INTEGER NOT NULL,section_number TEXT NOT NULL,inspection_date TEXT NOT NULL,inspection_time TEXT NOT NULL,status TEXT NOT NULL CHECK(status IN ('Completed','Requiring Attention')),notes TEXT DEFAULT '',created_at TEXT NOT NULL DEFAULT (datetime('now')),state TEXT DEFAULT 'Rajasthan',FOREIGN KEY(inspector_id) REFERENCES users(id))`);
  await run(`CREATE TABLE IF NOT EXISTS defects(id INTEGER PRIMARY KEY AUTOINCREMENT,inspection_id INTEGER,reporter_id INTEGER NOT NULL,section_number TEXT NOT NULL,kilometer_marker TEXT DEFAULT '',defect_type TEXT NOT NULL,severity TEXT NOT NULL CHECK(severity IN ('Low','Medium','High','Critical')),description TEXT NOT NULL,photo_path TEXT,latitude REAL,longitude REAL,status TEXT NOT NULL DEFAULT 'Reported' CHECK(status IN ('Reported','Under Inspection','Repair in Progress','Resolved')),created_at TEXT NOT NULL DEFAULT (datetime('now')),updated_at TEXT NOT NULL DEFAULT (datetime('now')),location_name TEXT DEFAULT '',state TEXT DEFAULT 'Rajasthan',FOREIGN KEY(inspection_id) REFERENCES inspections(id),FOREIGN KEY(reporter_id) REFERENCES users(id))`);
  await run(`CREATE TABLE IF NOT EXISTS defect_history(id INTEGER PRIMARY KEY AUTOINCREMENT,defect_id INTEGER NOT NULL,old_status TEXT,new_status TEXT NOT NULL,remarks TEXT DEFAULT '',updated_by INTEGER NOT NULL,created_at TEXT NOT NULL DEFAULT (datetime('now')),FOREIGN KEY(defect_id) REFERENCES defects(id),FOREIGN KEY(updated_by) REFERENCES users(id))`);
  // Migrate older compatible databases without rebuilding or deleting user data.
  for (const [table, column, definition] of [["users", "state", "TEXT DEFAULT 'All States'"], ["inspections", "state", "TEXT DEFAULT 'Rajasthan'"], ["defects", "state", "TEXT DEFAULT 'Rajasthan'"], ["defects", "location_name", "TEXT DEFAULT ''"]]) {
    const cols = await all(`PRAGMA table_info(${table})`);
    if (!cols.some(c => c.name === column)) await run(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}
async function ensureUser(name, email, password, role, state) {
  let user = await get("SELECT id FROM users WHERE email=?", [email]);
  if (!user) {
    const hash = await bcrypt.hash(password, 10);
    const result = await run("INSERT INTO users(name,email,password_hash,role,state) VALUES(?,?,?,?,?)", [name, email, hash, role, state]);
    user = { id: result.id };
  } else {
    await run("UPDATE users SET state=COALESCE(NULLIF(state,''),?) WHERE id=?", [state, user.id]);
  }
  return user;
}
async function main() {
  await initSchema();
  const worker = await ensureUser("Demo Worker (Rajasthan)", "worker@railway.local", "Worker@123", "worker", "Rajasthan");
  const supervisor = await ensureUser("Demo Supervisor (All States)", "supervisor@railway.local", "Supervisor@123", "supervisor", "All States");
  await ensureUser("System Administrator", "admin@railway.local", "Admin@123", "admin", "All States");
  const regional = [
    ["Rajeshwar Rao (Rajasthan)", "supervisor.raj@railway.local", "Rajasthan"],
    ["Prakash Deshmukh (Maharashtra)", "supervisor.mah@railway.local", "Maharashtra"],
    ["Virendra Singh (Delhi NCR)", "supervisor.del@railway.local", "Delhi NCR"],
    ["Suresh Gowda (Karnataka)", "supervisor.kar@railway.local", "Karnataka"],
    ["Vikram Sharma (Gujarat)", "vikram.sharma@railway.local", "Gujarat"]
  ];
  for (const [name, email, state] of regional) await ensureUser(name, email, "Supervisor@123", "supervisor", state);
  const prior = await get("SELECT COUNT(*) AS n FROM inspections WHERE notes LIKE '%[SIMULATED DATA]%'");
  if (prior.n > 0) {
    console.log("Simulated dataset is already present; skipped duplicate import.");
    return;
  }
  const inspectionsPath = path.join(root, "datasets", "inspection_dataset.json");
  const defectsPath = path.join(root, "datasets", "defect_dataset.json");
  const inspections = JSON.parse(fs.readFileSync(inspectionsPath, "utf8"));
  const defects = JSON.parse(fs.readFileSync(defectsPath, "utf8"));
  const ids = {};
  for (const item of inspections) {
    const result = await run("INSERT INTO inspections(inspector_id,section_number,inspection_date,inspection_time,status,notes,created_at,state) VALUES(?,?,?,?,?,?,?,'Rajasthan')", [worker.id, item.section_number, item.inspection_date, item.inspection_time, item.status, item.notes, `${item.inspection_date} ${item.inspection_time}:00`]);
    ids[item.dataset_ref] = result.id;
  }
  for (const item of defects) {
    const lat = item.latitude === "" || item.latitude == null ? null : Number(item.latitude);
    const lon = item.longitude === "" || item.longitude == null ? null : Number(item.longitude);
    const result = await run(`INSERT INTO defects(inspection_id,reporter_id,section_number,kilometer_marker,defect_type,severity,description,photo_path,latitude,longitude,status,created_at,updated_at,location_name,state) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?, 'Rajasthan')`, [ids[item.inspection_ref] || null, worker.id, item.section_number, item.kilometer_marker, item.defect_type, item.severity, item.description, item.photo_path || null, Number.isFinite(lat) ? lat : null, Number.isFinite(lon) ? lon : null, item.status, item.created_at, item.updated_at, ""]);
    await run("INSERT INTO defect_history(defect_id,old_status,new_status,remarks,updated_by,created_at) VALUES(?,NULL,'Reported','[SIMULATED DATA] Initial sample report',?,?)", [result.id, worker.id, item.created_at]);
    if (item.status !== "Reported") await run("INSERT INTO defect_history(defect_id,old_status,new_status,remarks,updated_by,created_at) VALUES(?,?,?,?,?,?)", [result.id, "Reported", item.status, "[SIMULATED DATA] Imported sample status; not a real maintenance action.", supervisor.id, item.updated_at]);
  }
  console.log(`Imported ${inspections.length} simulated inspections and ${defects.length} simulated defects.`);
  console.log("Note: dataset entries are simulated demonstrations, not real railway safety records.");
}
main().catch(err => { console.error("Dataset seeding failed:", err); process.exitCode = 1; }).finally(() => db.close());
