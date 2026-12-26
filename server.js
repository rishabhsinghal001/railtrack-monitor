require("dotenv").config();

const http = require("http");
const express = require("express");
const session = require("express-session");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const bcrypt = require("bcryptjs");
const multer = require("multer");
const sqlite3 = require("sqlite3").verbose();
const path = require("path");
const fs = require("fs");

const app = express();
const PORT = Number(process.env.PORT) || 5500;
const PORT_ADMIN = 5501;
const PORT_SUPERVISOR = 5502;
const PORT_WORKER = 5503;

const ROOT = __dirname;
const DATA_DIR = path.join(ROOT, "data");
const UPLOAD_DIR = path.join(ROOT, "uploads");

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const db = new sqlite3.Database(path.join(DATA_DIR, "railway.db"));
db.configure("busyTimeout", 5000);

const run = (sql, params = []) => new Promise((resolve, reject) => {
  db.run(sql, params, function (err) {
    if (err) return reject(err);
    resolve({ id: this.lastID, changes: this.changes });
  });
});
const get = (sql, params = []) => new Promise((resolve, reject) => {
  db.get(sql, params, (err, row) => err ? reject(err) : resolve(row));
});
const all = (sql, params = []) => new Promise((resolve, reject) => {
  db.all(sql, params, (err, rows) => err ? reject(err) : resolve(rows));
});

app.disable("x-powered-by");
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: true }));

// Dedicated Isolated Session Stores for each Portal
const adminSession = session({
  name: "railway_admin_sid",
  secret: (process.env.SESSION_SECRET || "development-secret") + "-admin",
  resave: true,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: "lax", secure: false, maxAge: 7 * 24 * 60 * 60 * 1000 }
});

const supervisorSession = session({
  name: "railway_supervisor_sid",
  secret: (process.env.SESSION_SECRET || "development-secret") + "-supervisor",
  resave: true,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: "lax", secure: false, maxAge: 7 * 24 * 60 * 60 * 1000 }
});

const workerSession = session({
  name: "railway_worker_sid",
  secret: (process.env.SESSION_SECRET || "development-secret") + "-worker",
  resave: true,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: "lax", secure: false, maxAge: 7 * 24 * 60 * 60 * 1000 }
});

function detectPortalRole(req) {
  const port = req.socket?.localPort;
  if (port === PORT_ADMIN) return "admin";
  if (port === PORT_SUPERVISOR) return "supervisor";
  if (port === PORT_WORKER) return "worker";

  const header = req.headers["x-portal-role"];
  if (header === "admin" || header === "supervisor" || header === "worker") return header;

  const referer = req.headers.referer || "";
  if (referer.includes(":5501") || referer.includes("/admin")) return "admin";
  if (referer.includes(":5502") || referer.includes("/supervisor")) return "supervisor";
  if (referer.includes(":5503") || referer.includes("/worker")) return "worker";

  if (req.path.startsWith("/admin")) return "admin";
  if (req.path.startsWith("/supervisor")) return "supervisor";
  if (req.path.startsWith("/worker")) return "worker";
  return "worker";
}

app.use((req, res, next) => {
  req.portalRole = detectPortalRole(req);
  if (req.portalRole === "admin") return adminSession(req, res, next);
  if (req.portalRole === "supervisor") return supervisorSession(req, res, next);
  return workerSession(req, res, next);
});

const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: true, legacyHeaders: false });
app.use("/api/auth/login", authLimiter);
app.use("/api/auth/register", authLimiter);
app.use("/api/auth/register-supervisor", authLimiter);
app.use("/api/auth/register-admin", authLimiter);

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, `${Date.now()}-${Math.random().toString(36).slice(2, 10)}${ext}`);
  }
});
const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => {
    const allowed = ["image/jpeg", "image/png", "image/webp"];
    if (!allowed.includes(file.mimetype)) return cb(new Error("Only JPG, PNG, and WEBP images are allowed."));
    cb(null, true);
  }
});

function requireAuth(req, res, next) {
  if (!req.session.user) return res.status(401).json({ error: "Please log in to continue." });
  next();
}
function requireSupervisor(req, res, next) {
  if (!req.session.user) return res.status(401).json({ error: "Please log in to continue." });
  if (req.session.user.role !== "supervisor" && req.session.user.role !== "admin") {
    return res.status(403).json({ error: "Supervisor or Administrator access is required for this action." });
  }
  next();
}
function requireAdmin(req, res, next) {
  if (!req.session.user) return res.status(401).json({ error: "Please log in to continue." });
  if (req.session.user.role !== "admin") {
    return res.status(403).json({ error: "Administrator access is required for this action." });
  }
  next();
}
function clean(value, max = 500) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}
function validDate(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value));
}
function httpError(res, status, message) {
  return res.status(status).json({ error: message });
}

async function initDb() {
  await run("PRAGMA foreign_keys = ON");
  await run(`CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK(role IN ('worker','supervisor','admin')),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`);

  const userTableInfo = await get("SELECT sql FROM sqlite_master WHERE type='table' AND name='users'");
  if (userTableInfo && !userTableInfo.sql.includes("'admin'")) {
    await run("PRAGMA foreign_keys = OFF");
    await run(`CREATE TABLE users_new (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('worker','supervisor','admin')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`);
    await run("INSERT INTO users_new(id, name, email, password_hash, role, created_at) SELECT id, name, email, password_hash, role, created_at FROM users");
    await run("DROP TABLE users");
    await run("ALTER TABLE users_new RENAME TO users");
    await run("PRAGMA foreign_keys = ON");
  }
  await run(`CREATE TABLE IF NOT EXISTS inspections (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    inspector_id INTEGER NOT NULL,
    section_number TEXT NOT NULL,
    inspection_date TEXT NOT NULL,
    inspection_time TEXT NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('Completed','Requiring Attention')),
    notes TEXT DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY(inspector_id) REFERENCES users(id)
  )`);
  await run(`CREATE TABLE IF NOT EXISTS defects (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    inspection_id INTEGER,
    reporter_id INTEGER NOT NULL,
    section_number TEXT NOT NULL,
    kilometer_marker TEXT DEFAULT '',
    defect_type TEXT NOT NULL,
    severity TEXT NOT NULL CHECK(severity IN ('Low','Medium','High','Critical')),
    description TEXT NOT NULL,
    photo_path TEXT,
    latitude REAL,
    longitude REAL,
    location_name TEXT DEFAULT '',
    status TEXT NOT NULL DEFAULT 'Reported'
      CHECK(status IN ('Reported','Under Inspection','Repair in Progress','Resolved')),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY(inspection_id) REFERENCES inspections(id),
    FOREIGN KEY(reporter_id) REFERENCES users(id)
  )`);
  await run(`CREATE TABLE IF NOT EXISTS defect_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    defect_id INTEGER NOT NULL,
    old_status TEXT,
    new_status TEXT NOT NULL,
    remarks TEXT DEFAULT '',
    updated_by INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY(defect_id) REFERENCES defects(id),
    FOREIGN KEY(updated_by) REFERENCES users(id)
  )`);

  try {
    await run("ALTER TABLE defects ADD COLUMN location_name TEXT DEFAULT ''");
  } catch {}

  const sampleTrackCoords = {
    "MVJ-FAN": { lat: 24.7820, lon: 73.9920, loc: "Mavli - Fatehnagar Railway Line, Rajasthan" },
    "COR-BHL": { lat: 25.1050, lon: 74.6300, loc: "Chittorgarh - Bhilwara Section, km 44.2" },
    "GBP-BJNR": { lat: 25.9230, lon: 74.8820, loc: "Gulabpura - Bijainagar Track Section" },
    "AII-KSG": { lat: 26.5400, lon: 74.7500, loc: "Ajmer - Kishangarh Main Line, km 18.5" },
    "JOB-JP": { lat: 26.9010, lon: 75.3850, loc: "Jobner - Jaipur Track Section" },
    "COR-MDL": { lat: 25.0100, lon: 74.6100, loc: "Chittorgarh - Mandal Line, km 12.0" },
    "KIN-COR": { lat: 24.7900, lon: 74.5500, loc: "Kapasan - Chittorgarh Section" },
    "BHL-MDL": { lat: 25.4300, lon: 74.6000, loc: "Bhilwara - Mandalgarh Track" },
    "BJNR-NSD": { lat: 26.1500, lon: 74.8200, loc: "Bijainagar - Nasirabad Line, km 30.1" },
    "KSG-FL": { lat: 26.7100, lon: 75.0500, loc: "Kishangarh - Phulera Junction Line" },
    "UDZ-MVJ": { lat: 24.6700, lon: 73.8500, loc: "Udaipur - Mavli Track, km 22.4" },
    "AII-JP": { lat: 26.7000, lon: 75.2500, loc: "Ajmer - Jaipur High Speed Track Section" },
    "TR-105": { lat: 21.2923, lon: 74.8390, loc: "Track Section TR-105, km 12.0" }
  };
  for (const [sec, data] of Object.entries(sampleTrackCoords)) {
    try {
      await run("UPDATE defects SET latitude=?, longitude=?, location_name=? WHERE section_number=? AND (latitude IS NULL OR location_name IS NULL OR location_name='')",
        [data.lat, data.lon, data.loc, sec]);
    } catch {}
  }

  try {
    await run("ALTER TABLE users ADD COLUMN state TEXT DEFAULT 'All States'");
  } catch {}
  try {
    await run("ALTER TABLE inspections ADD COLUMN state TEXT DEFAULT 'Rajasthan'");
  } catch {}
  try {
    await run("ALTER TABLE defects ADD COLUMN state TEXT DEFAULT 'Rajasthan'");
  } catch {}

  const defaultAdmin = await get("SELECT id FROM users WHERE email = ?", ["admin@railway.local"]);
  if (!defaultAdmin) {
    const hash = await bcrypt.hash("Admin@123", 10);
    await run("INSERT INTO users(name,email,password_hash,role,state) VALUES(?,?,?,?,'All States')",
      ["System Administrator", "admin@railway.local", hash, "admin"]);
  }

  // Seed regional supervisors for different states
  const regionalSupervisors = [
    { name: "Central Directorate Supervisor", email: "supervisor@railway.local", pass: "Supervisor@123", state: "All States" },
    { name: "Rajeshwar Rao (Rajasthan)", email: "supervisor.raj@railway.local", pass: "Supervisor@123", state: "Rajasthan" },
    { name: "Prakash Deshmukh (Maharashtra)", email: "supervisor.mah@railway.local", pass: "Supervisor@123", state: "Maharashtra" },
    { name: "Virendra Singh (Delhi NCR)", email: "supervisor.del@railway.local", pass: "Supervisor@123", state: "Delhi NCR" },
    { name: "Suresh Gowda (Karnataka)", email: "supervisor.kar@railway.local", pass: "Supervisor@123", state: "Karnataka" }
  ];

  for (const s of regionalSupervisors) {
    const existing = await get("SELECT id FROM users WHERE email = ?", [s.email]);
    if (!existing) {
      const hash = await bcrypt.hash(s.pass, 10);
      await run("INSERT INTO users(name,email,password_hash,role,state) VALUES(?,?,?,'supervisor',?)",
        [s.name, s.email, hash, s.state]);
    } else {
      await run("UPDATE users SET state=? WHERE id=? AND (state IS NULL OR state='')", [s.state, existing.id]);
    }
  }

  const defaultWorker = await get("SELECT id FROM users WHERE email = ?", ["worker@railway.local"]);
  if (!defaultWorker) {
    const hash = await bcrypt.hash("Worker@123", 10);
    await run("INSERT INTO users(name,email,password_hash,role,state) VALUES(?,?,?,?,'Rajasthan')",
      ["Demo Worker (Rajasthan)", "worker@railway.local", hash, "worker"]);
  }
}

app.get("/api/health", (_req, res) => res.json({ ok: true, app: "Railway Track Inspection System" }));

// Register custom personal Master Administrator
app.post("/api/auth/register-admin", async (req, res, next) => {
  try {
    const name = clean(req.body.name, 100);
    const email = clean(req.body.email, 150).toLowerCase();
    const password = typeof req.body.password === "string" ? req.body.password : "";
    const passkey = clean(req.body.passkey, 60);

    if (name.length < 2) return httpError(res, 400, "Please enter your full administrative name.");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return httpError(res, 400, "Enter a valid official email address.");
    if (password.length < 8) return httpError(res, 400, "Admin password must contain at least 8 characters.");

    const requiredKey = process.env.ADMIN_SETUP_PASSKEY || "RAILWAY-ADMIN-2026";
    if (passkey && passkey !== requiredKey) {
      return httpError(res, 403, "Invalid Master Setup Passkey. Contact the operations directorate.");
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const result = await run("INSERT INTO users(name,email,password_hash,role,state) VALUES(?,?,?,?,'All States')",
      [name, email, passwordHash, "admin"]);

    req.session.user = { id: result.id, name, email, role: "admin", state: "All States" };
    req.session.save((saveErr) => {
      if (saveErr) return next(saveErr);
      res.status(201).json({ user: req.session.user });
    });
  } catch (err) {
    if (err.code === "SQLITE_CONSTRAINT" || String(err.message).includes("UNIQUE")) {
      return httpError(res, 409, "An account with this email address already exists.");
    }
    next(err);
  }
});

// Register new Regional Division Supervisor
app.post("/api/auth/register-supervisor", async (req, res, next) => {
  try {
    const name = clean(req.body.name, 100);
    const email = clean(req.body.email, 150).toLowerCase();
    const password = typeof req.body.password === "string" ? req.body.password : "";
    const state = clean(req.body.state, 50) || "Rajasthan";

    if (name.length < 2) return httpError(res, 400, "Please enter your full supervisor name.");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return httpError(res, 400, "Enter a valid official email address.");
    if (password.length < 8) return httpError(res, 400, "Supervisor password must contain at least 8 characters.");

    const passwordHash = await bcrypt.hash(password, 10);
    const result = await run("INSERT INTO users(name,email,password_hash,role,state) VALUES(?,?,?,'supervisor',?)",
      [name, email, passwordHash, state]);

    req.session.user = { id: result.id, name, email, role: "supervisor", state };
    req.session.save((saveErr) => {
      if (saveErr) return next(saveErr);
      res.status(201).json({ user: req.session.user });
    });
  } catch (err) {
    if (err.code === "SQLITE_CONSTRAINT" || String(err.message).includes("UNIQUE")) {
      return httpError(res, 409, "An account with this email address already exists.");
    }
    next(err);
  }
});

app.post("/api/auth/register", async (req, res, next) => {
  try {
    const name = clean(req.body.name, 100);
    const email = clean(req.body.email, 150).toLowerCase();
    const password = typeof req.body.password === "string" ? req.body.password : "";
    const state = clean(req.body.state, 50) || "Rajasthan";
    if (name.length < 2) return httpError(res, 400, "Please enter your full name.");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return httpError(res, 400, "Enter a valid email address.");
    if (password.length < 8) return httpError(res, 400, "Password must contain at least 8 characters.");
    const passwordHash = await bcrypt.hash(password, 10);
    const result = await run("INSERT INTO users(name,email,password_hash,role,state) VALUES(?,?,?,'worker',?)",
      [name, email, passwordHash, state]);
    req.session.user = { id: result.id, name, email, role: "worker", state };
    res.status(201).json({ user: req.session.user });
  } catch (err) {
    if (err.code === "SQLITE_CONSTRAINT" || String(err.message).includes("UNIQUE")) {
      return httpError(res, 409, "An account with this email already exists.");
    }
    next(err);
  }
});

app.post("/api/auth/login", async (req, res, next) => {
  try {
    const email = clean(req.body.email, 150).toLowerCase();
    const password = typeof req.body.password === "string" ? req.body.password : "";
    const user = await get("SELECT * FROM users WHERE email = ?", [email]);
    if (!user || !(await bcrypt.compare(password, user.password_hash))) {
      return httpError(res, 401, "Incorrect email or password.");
    }

    // Strict portal role authorization guard
    const portal = req.portalRole;
    if (portal === "admin" && user.role !== "admin") {
      return httpError(res, 403, "Access Denied: This login portal is strictly reserved for Administrators. Supervisors and Track Workers must use their dedicated portals.");
    }
    if (portal === "supervisor" && user.role !== "supervisor") {
      return httpError(res, 403, "Access Denied: This login portal is strictly reserved for Regional Supervisors. Track workers must use Port 5503.");
    }
    if (portal === "worker" && user.role !== "worker") {
      return httpError(res, 403, "Access Denied: This login portal is strictly reserved for Field Track Workers. Supervisors must use Port 5502.");
    }

    req.session.user = { id: user.id, name: user.name, email: user.email, role: user.role, state: user.state || "All States" };
    req.session.save((saveErr) => {
      if (saveErr) return next(saveErr);
      res.json({ user: req.session.user, portalRole: portal });
    });
  } catch (err) { next(err); }
});

app.get("/api/auth/me", (req, res) => {
  const user = req.session?.user || null;
  const portal = req.portalRole;
  if (user) {
    if (portal === "admin" && user.role !== "admin") {
      req.session.destroy(() => {});
      return res.json({ user: null, portalRole: portal });
    }
    if (portal === "supervisor" && user.role !== "supervisor") {
      req.session.destroy(() => {});
      return res.json({ user: null, portalRole: portal });
    }
    if (portal === "worker" && user.role !== "worker") {
      req.session.destroy(() => {});
      return res.json({ user: null, portalRole: portal });
    }
  }
  res.json({ user, portalRole: portal });
});
app.post("/api/auth/logout", (req, res) => {
  req.session.destroy(() => {
    res.clearCookie("railway_admin_sid");
    res.clearCookie("railway_supervisor_sid");
    res.clearCookie("railway_worker_sid");
    res.clearCookie("railway.sid");
    res.json({ ok: true });
  });
});

app.get("/api/inspections", requireAuth, async (req, res, next) => {
  try {
    const params = [];
    const conditions = [];
    const userRole = req.session.user.role;
    const userState = req.session.user.state || "All States";
    const reqState = clean(req.query.state, 50);

    if (userRole === "worker") {
      conditions.push("i.inspector_id = ?");
      params.push(req.session.user.id);
    }
    
    // Workers and supervisors assigned to a specific state only see their division's records
    const isStateScoped = (userRole === "worker" || userRole === "supervisor") && userState !== "All States";
    const filterState = isStateScoped ? userState : (reqState && reqState !== "All" && reqState !== "All States" ? reqState : "");
    if (filterState) {
      conditions.push("(i.state = ? OR i.state IS NULL)");
      params.push(filterState);
    }

    const where = conditions.length ? "WHERE " + conditions.join(" AND ") : "";
    const rows = await all(`SELECT i.*, u.name AS inspector_name, u.state AS inspector_state
      FROM inspections i JOIN users u ON u.id = i.inspector_id
      ${where} ORDER BY i.created_at DESC`, params);
    res.json({ inspections: rows, filterState: filterState || "All States" });
  } catch (err) { next(err); }
});

app.post("/api/inspections", requireAuth, async (req, res, next) => {
  try {
    const section = clean(req.body.section_number, 60);
    const date = clean(req.body.inspection_date, 10);
    const time = clean(req.body.inspection_time, 5);
    const status = clean(req.body.status, 40);
    const notes = clean(req.body.notes, 1000);
    const userState = req.session.user.state || "Rajasthan";
    const state = (req.session.user.role === "worker" && userState !== "All States")
      ? userState
      : (clean(req.body.state, 50) || userState);

    if (!section) return httpError(res, 400, "Track section number is required.");
    if (!validDate(date)) return httpError(res, 400, "Enter a valid inspection date.");
    if (!/^\d{2}:\d{2}$/.test(time)) return httpError(res, 400, "Enter a valid inspection time.");
    if (!["Completed", "Requiring Attention"].includes(status)) return httpError(res, 400, "Select a valid inspection status.");
    const result = await run(`INSERT INTO inspections(inspector_id,section_number,inspection_date,inspection_time,status,notes,state)
      VALUES(?,?,?,?,?,?,?)`, [req.session.user.id, section, date, time, status, notes, state]);
    const inspection = await get(`SELECT i.*, u.name AS inspector_name FROM inspections i
      JOIN users u ON u.id=i.inspector_id WHERE i.id=?`, [result.id]);
    res.status(201).json({ inspection });
  } catch (err) { next(err); }
});

app.get("/api/defects", requireAuth, async (req, res, next) => {
  try {
    const params = [];
    const conditions = [];
    const userRole = req.session.user.role;
    const userState = req.session.user.state || "All States";
    const reqState = clean(req.query.state, 50);

    if (userRole === "worker") {
      conditions.push("d.reporter_id = ?");
      params.push(req.session.user.id);
    }
    
    // Workers and supervisors assigned to a specific state only see their division's records
    const isStateScoped = (userRole === "worker" || userRole === "supervisor") && userState !== "All States";
    const filterState = isStateScoped ? userState : (reqState && reqState !== "All" && reqState !== "All States" ? reqState : "");
    if (filterState) {
      conditions.push("(d.state = ? OR d.state IS NULL)");
      params.push(filterState);
    }

    const where = conditions.length ? "WHERE " + conditions.join(" AND ") : "";
    const rows = await all(`SELECT d.*, u.name AS reporter_name, u.state AS reporter_state
      FROM defects d JOIN users u ON u.id=d.reporter_id
      ${where} ORDER BY
      CASE d.severity WHEN 'Critical' THEN 1 WHEN 'High' THEN 2 WHEN 'Medium' THEN 3 ELSE 4 END,
      d.created_at DESC`, params);
    res.json({ defects: rows, filterState: filterState || "All States" });
  } catch (err) { next(err); }
});

app.get("/api/geocode", async (req, res) => {
  const query = clean(req.query.q, 200).trim();
  if (!query) return res.json({ results: [] });

  // Check if query is already numeric coordinates e.g. "28.6428, 77.2195"
  const coordMatch = query.match(/^([-+]?\d{1,2}(?:\.\d+)?)[,\s]+([-+]?\d{1,3}(?:\.\d+)?)$/);
  if (coordMatch) {
    const lat = parseFloat(coordMatch[1]);
    const lon = parseFloat(coordMatch[2]);
    if (lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180) {
      return res.json({
        results: [{
          name: `Coordinates (${lat.toFixed(4)}, ${lon.toFixed(4)})`,
          display: `GPS Position: Latitude ${lat.toFixed(5)}, Longitude ${lon.toFixed(5)}`,
          lat,
          lon
        }]
      });
    }
  }

  const presets = [
    { name: "New Delhi Railway Station (NDLS)", lat: 28.6428, lon: 77.2195, display: "New Delhi Railway Station, Delhi, India" },
    { name: "Kanpur Central (CNB)", lat: 26.4539, lon: 80.3513, display: "Kanpur Central, Uttar Pradesh, India" },
    { name: "Ghaziabad Junction (GZB)", lat: 28.6644, lon: 77.4338, display: "Ghaziabad Junction, Uttar Pradesh, India" },
    { name: "Howrah Junction (HWH)", lat: 22.5839, lon: 88.3426, display: "Howrah Junction, Kolkata, West Bengal, India" },
    { name: "Mumbai Central (MMCT)", lat: 18.9696, lon: 72.8193, display: "Mumbai Central, Maharashtra, India" },
    { name: "Chhatrapati Shivaji Maharaj Terminus (CSMT)", lat: 18.9400, lon: 72.8353, display: "CSMT Mumbai, Maharashtra, India" },
    { name: "Ajmer Junction (AII)", lat: 26.4526, lon: 74.6399, display: "Ajmer Junction, Rajasthan, India" },
    { name: "Jaipur Junction (JP)", lat: 26.9196, lon: 75.7878, display: "Jaipur Junction, Rajasthan, India" },
    { name: "Lucknow Charbagh (LKO)", lat: 26.8322, lon: 80.9234, display: "Lucknow Charbagh Railway Station, UP, India" },
    { name: "Agra Cantt (AGC)", lat: 27.1585, lon: 77.9904, display: "Agra Cantt Railway Station, UP, India" },
    { name: "Varanasi Junction (BSB)", lat: 25.3283, lon: 82.9868, display: "Varanasi Junction, UP, India" },
    { name: "Patna Junction (PNBE)", lat: 25.6022, lon: 85.1376, display: "Patna Junction, Bihar, India" },
    { name: "Bhopal Junction (BPL)", lat: 23.2687, lon: 77.4126, display: "Bhopal Junction, Madhya Pradesh, India" },
    { name: "Nagpur Junction (NGP)", lat: 21.1524, lon: 79.0888, display: "Nagpur Junction, Maharashtra, India" },
    { name: "Ahmedabad Junction (ADI)", lat: 23.0238, lon: 72.6009, display: "Ahmedabad Junction, Gujarat, India" },
    { name: "Pune Junction (PUNE)", lat: 18.5284, lon: 73.8744, display: "Pune Junction, Maharashtra, India" },
    { name: "KSR Bengaluru (SBC)", lat: 12.9784, lon: 77.5694, display: "KSR Bengaluru City Junction, Karnataka, India" },
    { name: "Puratchi Thalaivar Dr. M.G.R. Central (MAS)", lat: 13.0827, lon: 80.2755, display: "Chennai Central, Tamil Nadu, India" },
    { name: "Secunderabad Junction (SC)", lat: 17.4344, lon: 78.5015, display: "Secunderabad Junction, Telangana, India" },
    { name: "Chittorgarh Junction (COR)", lat: 24.8887, lon: 74.6269, display: "Chittorgarh Junction, Rajasthan, India" },
    { name: "Udaipur City (UDZ)", lat: 24.5854, lon: 73.7125, display: "Udaipur City, Rajasthan, India" },
    { name: "Bhilwara (BHL)", lat: 25.3407, lon: 74.6313, display: "Bhilwara Railway Station, Rajasthan, India" },
    { name: "Fatehnagar (FAN)", lat: 24.7820, lon: 73.9920, display: "Fatehnagar Railway Station, Rajasthan, India" },
    { name: "Mavli Junction (MVJ)", lat: 24.7928, lon: 73.9877, display: "Mavli Junction, Rajasthan, India" },
    { name: "Kishangarh (KSG)", lat: 26.5746, lon: 74.8647, display: "Kishangarh Railway Station, Rajasthan, India" },
    { name: "Phulera Junction (FL)", lat: 26.8726, lon: 75.2415, display: "Phulera Junction, Rajasthan, India" }
  ];

  const qLower = query.toLowerCase();
  const matched = presets.filter(p =>
    p.name.toLowerCase().includes(qLower) ||
    p.display.toLowerCase().includes(qLower)
  );

  try {
    const url = `https://nominatim.openstreetmap.org/search?format=json&limit=5&q=${encodeURIComponent(query)}`;
    const response = await fetch(url, {
      headers: { "User-Agent": "RailTrackInspectionSystem/2.0 (railway-monitoring-app)" }
    });
    if (response.ok) {
      const data = await response.json();
      const apiResults = data.map(item => ({
        name: item.display_name.split(",").slice(0, 2).join(",").trim(),
        display: item.display_name,
        lat: parseFloat(item.lat),
        lon: parseFloat(item.lon)
      }));
      const combined = [...matched, ...apiResults];
      const unique = combined.filter((v, i, a) =>
        a.findIndex(t => Math.abs(t.lat - v.lat) < 0.005 && Math.abs(t.lon - v.lon) < 0.005) === i
      );
      return res.json({ results: unique.slice(0, 8) });
    }
  } catch {}

  res.json({ results: matched.slice(0, 8) });
});

app.get("/api/reverse-geocode", async (req, res) => {
  const lat = parseFloat(req.query.lat);
  const lon = parseFloat(req.query.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return res.json({ display: "" });

  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lon}`;
    const response = await fetch(url, {
      headers: { "User-Agent": "RailTrackInspectionSystem/2.0 (railway-monitoring-app)" }
    });
    if (response.ok) {
      const data = await response.json();
      return res.json({ display: data.display_name || `${lat.toFixed(5)}, ${lon.toFixed(5)}` });
    }
  } catch {}

  res.json({ display: `Track Location (${lat.toFixed(4)}, ${lon.toFixed(4)})` });
});

app.post("/api/defects", requireAuth, (req, res, next) => {
  upload.single("photo")(req, res, async (uploadErr) => {
    if (uploadErr) return httpError(res, 400, uploadErr.message || "Photo upload failed.");
    try {
      const section = clean(req.body.section_number, 60);
      const defectType = clean(req.body.defect_type, 60);
      const severity = clean(req.body.severity, 20);
      const description = clean(req.body.description, 2000);
      const kilometer = clean(req.body.kilometer_marker, 60);
      const locationName = clean(req.body.location_name, 255);
      const inspectionId = req.body.inspection_id ? Number(req.body.inspection_id) : null;
      const latitude = req.body.latitude === "" || req.body.latitude == null ? null : Number(req.body.latitude);
      const longitude = req.body.longitude === "" || req.body.longitude == null ? null : Number(req.body.longitude);
      if (!section) return httpError(res, 400, "Track section number is required.");
      if (!defectType || defectType.length < 2) return httpError(res, 400, "Select a valid defect type.");
      if (!["Low","Medium","High","Critical"].includes(severity)) return httpError(res, 400, "Select a valid severity.");
      if (description.length < 5) return httpError(res, 400, "Please provide a short description (at least 5 characters).");
      if ((latitude !== null && !Number.isFinite(latitude)) || (longitude !== null && !Number.isFinite(longitude))) {
        return httpError(res, 400, "GPS coordinates must be valid numbers.");
      }
      if ((latitude === null) !== (longitude === null)) return httpError(res, 400, "Provide both GPS coordinates or leave both blank.");
      if (latitude !== null && (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180)) {
        return httpError(res, 400, "GPS coordinates are outside valid ranges.");
      }
      if (inspectionId) {
        const linked = await get("SELECT id, inspector_id FROM inspections WHERE id=?", [inspectionId]);
        if (!linked) return httpError(res, 400, "Selected inspection does not exist.");
        if (req.session.user.role !== "supervisor" && linked.inspector_id !== req.session.user.id) {
          return httpError(res, 403, "You can only link a defect to your own inspection.");
        }
      }
      const userState = req.session.user.state || "Rajasthan";
      const state = (req.session.user.role === "worker" && userState !== "All States")
        ? userState
        : (clean(req.body.state, 50) || userState);
      const photoPath = req.file ? `/uploads/${req.file.filename}` : null;
      const result = await run(`INSERT INTO defects
        (inspection_id,reporter_id,section_number,kilometer_marker,defect_type,severity,description,photo_path,latitude,longitude,location_name,state)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`,
        [inspectionId, req.session.user.id, section, kilometer, defectType, severity, description, photoPath, latitude, longitude, locationName, state]);
      await run(`INSERT INTO defect_history(defect_id,old_status,new_status,remarks,updated_by)
        VALUES(?,NULL,'Reported','Defect report created',?)`, [result.id, req.session.user.id]);
      const defect = await get(`SELECT d.*, u.name AS reporter_name FROM defects d
        JOIN users u ON u.id=d.reporter_id WHERE d.id=?`, [result.id]);
      res.status(201).json({ defect });
    } catch (err) { next(err); }
  });
});

app.patch("/api/defects/:id/status", requireSupervisor, async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const status = clean(req.body.status, 40);
    const remarks = clean(req.body.remarks, 1000);
    const allowed = ["Reported", "Under Inspection", "Repair in Progress", "Resolved"];
    if (!Number.isInteger(id) || id < 1) return httpError(res, 400, "Invalid defect ID.");
    if (!allowed.includes(status)) return httpError(res, 400, "Select a valid defect status.");
    if (status === "Resolved" && remarks.length < 3) {
      return httpError(res, 400, "Add a short verification/repair remark before resolving a defect.");
    }
    const defect = await get("SELECT * FROM defects WHERE id=?", [id]);
    if (!defect) return httpError(res, 404, "Defect not found.");
    if (defect.status === status) return httpError(res, 400, "The defect already has this status.");
    await run("UPDATE defects SET status=?, updated_at=datetime('now') WHERE id=?", [status, id]);
    await run(`INSERT INTO defect_history(defect_id,old_status,new_status,remarks,updated_by)
      VALUES(?,?,?,?,?)`, [id, defect.status, status, remarks, req.session.user.id]);
    const updated = await get(`SELECT d.*, u.name AS reporter_name FROM defects d
      JOIN users u ON u.id=d.reporter_id WHERE d.id=?`, [id]);
    res.json({ defect: updated });
  } catch (err) { next(err); }
});

app.get("/api/defects/:id/history", requireAuth, async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const defect = await get("SELECT reporter_id FROM defects WHERE id=?", [id]);
    if (!defect) return httpError(res, 404, "Defect not found.");
    if (req.session.user.role !== "supervisor" && req.session.user.role !== "admin" && defect.reporter_id !== req.session.user.id) {
      return httpError(res, 403, "You cannot view this defect's history.");
    }
    const history = await all(`SELECT h.*, u.name AS updated_by_name FROM defect_history h
      JOIN users u ON u.id=h.updated_by WHERE h.defect_id=? ORDER BY h.id DESC`, [id]);
    res.json({ history });
  } catch (err) { next(err); }
});

app.get("/api/dashboard", requireAuth, async (req, res, next) => {
  try {
    const isManager = req.session.user.role === "supervisor" || req.session.user.role === "admin";
    const userRole = req.session.user.role;
    const userState = req.session.user.state || "All States";
    const isStateScoped = (userRole === "worker" || userRole === "supervisor") && userState !== "All States";

    const inspWhere = [];
    const inspParams = [];
    const defWhere = [];
    const defParams = [];

    if (!isManager) {
      inspWhere.push("inspector_id = ?");
      inspParams.push(req.session.user.id);
      defWhere.push("reporter_id = ?");
      defParams.push(req.session.user.id);
    }
    if (isStateScoped) {
      inspWhere.push("(state = ? OR state IS NULL)");
      inspParams.push(userState);
      defWhere.push("(state = ? OR state IS NULL)");
      defParams.push(userState);
    }

    const inspClause = inspWhere.length ? "WHERE " + inspWhere.join(" AND ") : "";
    const defClause = defWhere.length ? "WHERE " + defWhere.join(" AND ") : "";

    const inspections = await get(`SELECT COUNT(*) AS total,
      SUM(CASE WHEN status='Requiring Attention' THEN 1 ELSE 0 END) AS attention
      FROM inspections ${inspClause}`, inspParams);
    const defects = await get(`SELECT COUNT(*) AS total,
      SUM(CASE WHEN status!='Resolved' THEN 1 ELSE 0 END) AS open,
      SUM(CASE WHEN severity IN ('High','Critical') AND status!='Resolved' THEN 1 ELSE 0 END) AS urgent,
      SUM(CASE WHEN status='Resolved' THEN 1 ELSE 0 END) AS resolved
      FROM defects ${defClause}`, defParams);
    res.json({
      inspections: { total: inspections?.total || 0, attention: inspections?.attention || 0 },
      defects: { total: defects?.total || 0, open: defects?.open || 0, urgent: defects?.urgent || 0, resolved: defects?.resolved || 0 }
    });
  } catch (err) { next(err); }
});

// --- Supervisor Hub: Worker Tracking & Verification ---
app.get(["/api/supervisor/workers-overview", "/api/supervisor/dashboard", "/api/supervisor/workers", "/api/supervisor/hub"], requireSupervisor, async (req, res, next) => {
  try {
    const userState = req.session.user.state || "All States";
    const requestedState = clean(req.query.state, 50);
    // If supervisor is assigned to a specific state (not All States), scope to their assigned state.
    // If Admin or All States supervisor, allow filtering by requestedState if provided.
    const activeState = (req.session.user.role === "supervisor" && userState !== "All States")
      ? userState
      : (requestedState && requestedState !== "All" && requestedState !== "All States" ? requestedState : "");

    let workerWhere = "WHERE u.role = 'worker'";
    let inspWhere = "WHERE u.role = 'worker'";
    let defWhere = "WHERE u.role = 'worker'";
    const workerParams = [];
    const inspParams = [];
    const defParams = [];

    if (activeState) {
      workerWhere += " AND (u.state = ? OR u.state = 'All States')";
      workerParams.push(activeState);
      inspWhere += " AND (i.state = ? OR i.state IS NULL)";
      inspParams.push(activeState);
      defWhere += " AND (d.state = ? OR d.state IS NULL)";
      defParams.push(activeState);
    }

    const workers = await all(`
      SELECT u.id, u.name, u.email, u.role, u.state, u.created_at,
        COUNT(DISTINCT i.id) AS inspections_count,
        COUNT(DISTINCT d.id) AS defects_count,
        COUNT(DISTINCT CASE WHEN d.severity IN ('High','Critical') THEN d.id END) AS urgent_defects_count,
        COUNT(DISTINCT CASE WHEN d.status = 'Reported' THEN d.id END) AS pending_defects_count,
        MAX(COALESCE(d.created_at, i.created_at)) AS last_active
      FROM users u
      LEFT JOIN inspections i ON i.inspector_id = u.id
      LEFT JOIN defects d ON d.reporter_id = u.id
      ${workerWhere}
      GROUP BY u.id
      ORDER BY last_active DESC NULLS LAST, u.name ASC
    `, workerParams);

    const workerInspections = await all(`
      SELECT i.*, u.name AS inspector_name, u.email AS inspector_email, u.state AS inspector_state
      FROM inspections i
      JOIN users u ON u.id = i.inspector_id
      ${inspWhere}
      ORDER BY i.created_at DESC LIMIT 150
    `, inspParams);

    const workerDefects = await all(`
      SELECT d.*, u.name AS reporter_name, u.email AS reporter_email, u.state AS reporter_state
      FROM defects d
      JOIN users u ON u.id = d.reporter_id
      ${defWhere}
      ORDER BY
        CASE d.severity WHEN 'Critical' THEN 1 WHEN 'High' THEN 2 WHEN 'Medium' THEN 3 ELSE 4 END,
        d.created_at DESC LIMIT 150
    `, defParams);

    // List of all active states in database for supervisor / admin filter dropdown
    const availableStates = (await all(`
      SELECT DISTINCT state FROM (
        SELECT state FROM users WHERE state IS NOT NULL AND state != 'All States'
        UNION
        SELECT state FROM defects WHERE state IS NOT NULL
        UNION
        SELECT state FROM inspections WHERE state IS NOT NULL
      ) ORDER BY state ASC
    `)).map(r => r.state);

    const statesSummary = await getStateDivisionsSummary();

    const stats = {
      totalWorkers: workers.length,
      totalInspections: (await get(`SELECT COUNT(*) AS c FROM inspections ${activeState ? "WHERE state=?" : ""}`, activeState ? [activeState] : []))?.c || 0,
      openDefects: (await get(`SELECT COUNT(*) AS c FROM defects WHERE status != 'Resolved' ${activeState ? "AND state=?" : ""}`, activeState ? [activeState] : []))?.c || 0,
      repairInProgress: (await get(`SELECT COUNT(*) AS c FROM defects WHERE status = 'Repair in Progress' ${activeState ? "AND state=?" : ""}`, activeState ? [activeState] : []))?.c || 0
    };

    res.json({
      activeState: activeState || "All States",
      supervisorState: userState,
      availableStates,
      stats,
      workers,
      workerInspections,
      workerDefects,
      statesSummary
    });
  } catch (err) { next(err); }
});

async function getStateDivisionsSummary() {
  const rows = await all(`
    WITH all_state_names AS (
      SELECT DISTINCT state FROM inspections WHERE state IS NOT NULL AND state != ''
      UNION
      SELECT DISTINCT state FROM defects WHERE state IS NOT NULL AND state != ''
      UNION
      SELECT DISTINCT state FROM users WHERE state IS NOT NULL AND state != '' AND state != 'All States'
      UNION SELECT 'Rajasthan' UNION SELECT 'Maharashtra' UNION SELECT 'Delhi NCR'
      UNION SELECT 'Karnataka' UNION SELECT 'Gujarat' UNION SELECT 'Uttar Pradesh'
      UNION SELECT 'West Bengal' UNION SELECT 'Tamil Nadu' UNION SELECT 'Madhya Pradesh' UNION SELECT 'Bihar'
    )
    SELECT
      s.state,
      (SELECT COUNT(*) FROM inspections WHERE state = s.state) AS inspections_count,
      (SELECT COUNT(*) FROM inspections WHERE state = s.state AND status = 'Requiring Attention') AS inspections_attention,
      (SELECT COUNT(*) FROM defects WHERE state = s.state) AS defects_count,
      (SELECT COUNT(*) FROM defects WHERE state = s.state AND status != 'Resolved') AS open_defects,
      (SELECT COUNT(*) FROM defects WHERE state = s.state AND severity IN ('High','Critical') AND status != 'Resolved') AS urgent_hazards,
      (SELECT COUNT(*) FROM defects WHERE state = s.state AND status = 'Repair in Progress') AS repairs_in_progress,
      (SELECT COUNT(*) FROM defects WHERE state = s.state AND status = 'Resolved') AS resolved_defects,
      (SELECT COUNT(*) FROM users WHERE role='supervisor' AND state = s.state) AS supervisors_count,
      (SELECT COUNT(*) FROM users WHERE role='worker' AND (state = s.state OR state = 'All States')) AS workers_count,
      (SELECT u.name FROM users u WHERE u.role='supervisor' AND u.state = s.state LIMIT 1) AS supervisor_name
    FROM all_state_names s
    WHERE s.state IS NOT NULL AND s.state != '' AND s.state != 'All States'
  `);

  for (const row of rows) {
    const score = (row.urgent_hazards * 3) + (row.open_defects * 2) + (row.inspections_attention * 1);
    row.changes_required_score = score;
    row.urgency_level = (row.urgent_hazards > 0 || score >= 5) ? "Critical" : (score >= 1 ? "Attention Needed" : "Normal");
    row.recent_defects = await all(`
      SELECT id, section_number, defect_type, severity, status, description, created_at
      FROM defects
      WHERE state = ? AND status != 'Resolved'
      ORDER BY CASE severity WHEN 'Critical' THEN 1 WHEN 'High' THEN 2 WHEN 'Medium' THEN 3 ELSE 4 END, created_at DESC
      LIMIT 3
    `, [row.state]);
  }

  rows.sort((a, b) => b.changes_required_score - a.changes_required_score || b.open_defects - a.open_defects || b.inspections_count - a.inspections_count);
  return rows;
}

app.get("/api/states/summary", requireAuth, async (_req, res, next) => {
  try {
    const states = await getStateDivisionsSummary();
    res.json({ states });
  } catch (err) { next(err); }
});

// --- Admin Center: Master Audit & User Management ---
app.get(["/api/admin/system-overview", "/api/admin/dashboard"], requireAdmin, async (req, res, next) => {
  try {
    const rawState = clean(req.query.state, 50);
    const activeState = (rawState && rawState !== "All" && rawState !== "All States") ? rawState : "";

    const userCounts = await all(`
      SELECT role, COUNT(*) AS count
      FROM users
      ${activeState ? "WHERE (state = ? OR state = 'All States')" : ""}
      GROUP BY role
    `, activeState ? [activeState] : []);
    const totalUsers = userCounts.reduce((acc, r) => acc + r.count, 0);
    const workerCount = userCounts.find(r => r.role === "worker")?.count || 0;
    const supervisorCount = userCounts.find(r => r.role === "supervisor")?.count || 0;
    const adminCount = userCounts.find(r => r.role === "admin")?.count || 0;

    const inspWhere = activeState ? "WHERE state = ?" : "";
    const inspParams = activeState ? [activeState] : [];
    const totalInspections = (await get(`SELECT COUNT(*) AS total FROM inspections ${inspWhere}`, inspParams))?.total || 0;

    const defWhere = activeState ? "WHERE state = ?" : "";
    const defParams = activeState ? [activeState] : [];
    const defectStats = await get(`
      SELECT
        COUNT(*) AS total,
        SUM(CASE WHEN status = 'Reported' THEN 1 ELSE 0 END) AS reported,
        SUM(CASE WHEN status = 'Under Inspection' THEN 1 ELSE 0 END) AS under_inspection,
        SUM(CASE WHEN status = 'Repair in Progress' THEN 1 ELSE 0 END) AS repair_in_progress,
        SUM(CASE WHEN status = 'Resolved' THEN 1 ELSE 0 END) AS resolved,
        SUM(CASE WHEN severity IN ('High','Critical') AND status != 'Resolved' THEN 1 ELSE 0 END) AS urgent
      FROM defects
      ${defWhere}
    `, defParams);

    const totalReviews = (await get("SELECT COUNT(*) AS total FROM defect_history WHERE old_status IS NOT NULL"))?.total || 0;

    // Accurate Regional breakdown across ALL states with activity and changes required
    const regionalBreakdown = await getStateDivisionsSummary();

    // Live inspections for the Admin Dashboard feed (explicit table qualifier i.state)
    const recentInspections = await all(`
      SELECT i.*, u.name AS inspector_name, u.state AS inspector_state
      FROM inspections i
      JOIN users u ON u.id = i.inspector_id
      ${activeState ? "WHERE i.state = ?" : ""}
      ORDER BY i.created_at DESC
      LIMIT 25
    `, inspParams);

    // Live defects for the Admin Dashboard (explicit table qualifier d.state)
    const recentDefects = await all(`
      SELECT d.*, u.name AS reporter_name, u.state AS reporter_state
      FROM defects d
      JOIN users u ON u.id = d.reporter_id
      ${activeState ? "WHERE d.state = ?" : ""}
      ORDER BY d.created_at DESC
      LIMIT 25
    `, defParams);

    res.json({
      filterState: activeState || "All States",
      stats: {
        totalUsers,
        totalInspections,
        openDefects: defectStats?.total ? (defectStats.total - (defectStats.resolved || 0)) : 0,
        supervisorReviews: totalReviews
      },
      users: { total: totalUsers, workers: workerCount, supervisors: supervisorCount, admins: adminCount },
      inspections: { total: totalInspections },
      defects: defectStats || { total: 0, reported: 0, under_inspection: 0, repair_in_progress: 0, resolved: 0, urgent: 0 },
      reviews: { total: totalReviews },
      regionalBreakdown,
      stateBreakdown: regionalBreakdown,
      statesOverview: regionalBreakdown,
      recentInspections,
      recentDefects
    });
  } catch (err) { next(err); }
});

app.get("/api/admin/audit-logs", requireAdmin, async (req, res, next) => {
  try {
    const limit = Math.min(Number(req.query.limit) || 120, 300);
    const roleFilter = clean(req.query.role, 20);
    const typeFilter = clean(req.query.type, 30);

    // 1. Defect status updates & supervisor remarks
    const historyRows = await all(`
      SELECT
        h.id,
        'status_update' AS event_type,
        h.created_at AS timestamp,
        u.id AS user_id,
        u.name AS user_name,
        u.email AS user_email,
        u.role AS user_role,
        h.defect_id AS target_id,
        d.section_number AS section,
        d.defect_type,
        h.old_status,
        h.new_status,
        h.remarks,
        'Updated defect #' || h.defect_id || ' status to ' || h.new_status || ' (' || d.defect_type || ' on ' || d.section_number || ')' AS summary
      FROM defect_history h
      JOIN users u ON u.id = h.updated_by
      JOIN defects d ON d.id = h.defect_id
      WHERE h.old_status IS NOT NULL
    `);

    // 2. Defect reports created (by worker)
    const defectRows = await all(`
      SELECT
        d.id,
        'defect_created' AS event_type,
        d.created_at AS timestamp,
        u.id AS user_id,
        u.name AS user_name,
        u.email AS user_email,
        u.role AS user_role,
        d.id AS target_id,
        d.section_number AS section,
        d.defect_type,
        NULL AS old_status,
        d.status AS new_status,
        d.description AS remarks,
        'Reported ' || d.severity || ' severity defect: ' || d.defect_type || ' on section ' || d.section_number || COALESCE(' (' || d.location_name || ')', '') AS summary
      FROM defects d
      JOIN users u ON u.id = d.reporter_id
    `);

    // 3. Inspections logged (by worker/inspector)
    const inspectionRows = await all(`
      SELECT
        i.id,
        'inspection_created' AS event_type,
        i.created_at AS timestamp,
        u.id AS user_id,
        u.name AS user_name,
        u.email AS user_email,
        u.role AS user_role,
        i.id AS target_id,
        i.section_number AS section,
        'Track Inspection' AS defect_type,
        NULL AS old_status,
        i.status AS new_status,
        i.notes AS remarks,
        'Logged track inspection on section ' || i.section_number || ' marked as ' || i.status AS summary
      FROM inspections i
      JOIN users u ON u.id = i.inspector_id
    `);

    let allEvents = [...historyRows, ...defectRows, ...inspectionRows];

    if (roleFilter && roleFilter !== "all") {
      allEvents = allEvents.filter(e => e.user_role === roleFilter);
    }
    if (typeFilter && typeFilter !== "all") {
      allEvents = allEvents.filter(e => e.event_type === typeFilter);
    }

    allEvents.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
    res.json({ logs: allEvents.slice(0, limit) });
  } catch (err) { next(err); }
});

app.get("/api/admin/users", requireAdmin, async (req, res, next) => {
  try {
    const rows = await all(`
      SELECT u.id, u.name, u.email, u.role, u.state, u.created_at,
        COUNT(DISTINCT i.id) AS inspections_count,
        COUNT(DISTINCT d.id) AS defects_count,
        COUNT(DISTINCT h.id) AS reviews_count,
        MAX(COALESCE(d.created_at, i.created_at, h.created_at)) AS last_active
      FROM users u
      LEFT JOIN inspections i ON i.inspector_id = u.id
      LEFT JOIN defects d ON d.reporter_id = u.id
      LEFT JOIN defect_history h ON h.updated_by = u.id AND h.old_status IS NOT NULL
      GROUP BY u.id
      ORDER BY
        CASE u.role WHEN 'admin' THEN 1 WHEN 'supervisor' THEN 2 ELSE 3 END,
        u.name ASC
    `);
    res.json({ users: rows });
  } catch (err) { next(err); }
});

app.post("/api/admin/users", requireAdmin, async (req, res, next) => {
  try {
    const name = clean(req.body.name, 100);
    const email = clean(req.body.email, 150).toLowerCase();
    const password = typeof req.body.password === "string" ? req.body.password : "";
    const role = clean(req.body.role, 30);
    const state = clean(req.body.state, 50) || (role === "admin" ? "All States" : "Rajasthan");
    if (name.length < 2) return httpError(res, 400, "Please enter a valid full name.");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return httpError(res, 400, "Enter a valid email address.");
    if (password.length < 8) return httpError(res, 400, "Password must contain at least 8 characters.");
    if (!["worker", "supervisor", "admin"].includes(role)) return httpError(res, 400, "Select a valid role (worker, supervisor, admin).");
    const hash = await bcrypt.hash(password, 10);
    const result = await run("INSERT INTO users(name,email,password_hash,role,state) VALUES(?,?,?,?,?)", [name, email, hash, role, state]);
    const user = await get("SELECT id, name, email, role, state, created_at FROM users WHERE id=?", [result.id]);
    res.status(201).json({ user });
  } catch (err) {
    if (err.code === "SQLITE_CONSTRAINT" || String(err.message).includes("UNIQUE")) {
      return httpError(res, 409, "A user with this email already exists.");
    }
    next(err);
  }
});

app.patch("/api/admin/users/:id/state", requireAdmin, async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const state = clean(req.body.state, 50);
    if (!Number.isInteger(id) || id < 1) return httpError(res, 400, "Invalid user ID.");
    if (!state) return httpError(res, 400, "Select a valid state or regional division.");
    const target = await get("SELECT * FROM users WHERE id=?", [id]);
    if (!target) return httpError(res, 404, "User not found.");
    await run("UPDATE users SET state=? WHERE id=?", [state, id]);
    res.json({ ok: true, id, state });
  } catch (err) { next(err); }
});

app.patch("/api/admin/users/:id/role", requireAdmin, async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const role = clean(req.body.role, 30);
    if (!Number.isInteger(id) || id < 1) return httpError(res, 400, "Invalid user ID.");
    if (!["worker", "supervisor", "admin"].includes(role)) return httpError(res, 400, "Select a valid role.");
    const target = await get("SELECT * FROM users WHERE id=?", [id]);
    if (!target) return httpError(res, 404, "User not found.");
    if (target.role === "admin" && role !== "admin") {
      const adminCount = await get("SELECT COUNT(*) AS total FROM users WHERE role='admin'");
      if (adminCount.total <= 1) return httpError(res, 400, "Cannot demote the only remaining administrator.");
    }
    await run("UPDATE users SET role=? WHERE id=?", [role, id]);
    res.json({ ok: true, id, role });
  } catch (err) { next(err); }
});

app.delete("/api/admin/users/:id", requireAdmin, async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id < 1) return httpError(res, 400, "Invalid user ID.");
    if (id === req.session.user.id) return httpError(res, 400, "You cannot delete your own logged in account.");
    const target = await get("SELECT * FROM users WHERE id=?", [id]);
    if (!target) return httpError(res, 404, "User not found.");
    if (target.role === "admin") {
      const adminCount = await get("SELECT COUNT(*) AS total FROM users WHERE role='admin'");
      if (adminCount.total <= 1) return httpError(res, 400, "Cannot delete the only remaining administrator.");
    }
    await run("DELETE FROM users WHERE id=?", [id]);
    res.json({ ok: true, deletedId: id });
  } catch (err) { next(err); }
});

app.get(["/admin", "/admin/*", "/admin.html"], (req, res) => {
  const port = req.socket?.localPort;
  if (port === PORT) return res.redirect(`http://localhost:${PORT_ADMIN}/`);
  res.sendFile(path.join(ROOT, "public", "admin.html"));
});
app.get(["/supervisor", "/supervisor/*", "/supervisor.html"], (req, res) => {
  const port = req.socket?.localPort;
  if (port === PORT) return res.redirect(`http://localhost:${PORT_SUPERVISOR}/`);
  res.sendFile(path.join(ROOT, "public", "supervisor.html"));
});
app.get(["/worker", "/worker/*", "/worker.html"], (req, res) => {
  const port = req.socket?.localPort;
  if (port === PORT) return res.redirect(`http://localhost:${PORT_WORKER}/`);
  res.sendFile(path.join(ROOT, "public", "worker.html"));
});

app.get("/", (req, res) => {
  const port = req.socket?.localPort;
  if (port === PORT_ADMIN) return res.sendFile(path.join(ROOT, "public", "admin.html"));
  if (port === PORT_SUPERVISOR) return res.sendFile(path.join(ROOT, "public", "supervisor.html"));
  if (port === PORT_WORKER) return res.sendFile(path.join(ROOT, "public", "worker.html"));
  res.sendFile(path.join(ROOT, "public", "index.html"));
});

app.use("/uploads", express.static(UPLOAD_DIR, { fallthrough: false, maxAge: "1h" }));
app.use(express.static(path.join(ROOT, "public")));

app.use((err, _req, res, _next) => {
  console.error(err);
  if (res.headersSent) return;
  res.status(500).json({ error: "Unexpected server error. Check the server terminal for details." });
});

initDb().then(() => {
  http.createServer(app).listen(PORT, () => {
    console.log(`Unified Hub running at http://localhost:${PORT}`);
  });
  http.createServer(app).listen(PORT_ADMIN, () => {
    console.log(`Dedicated Admin Portal running at http://localhost:${PORT_ADMIN}`);
  });
  http.createServer(app).listen(PORT_SUPERVISOR, () => {
    console.log(`Dedicated Supervisor Portal running at http://localhost:${PORT_SUPERVISOR}`);
  });
  http.createServer(app).listen(PORT_WORKER, () => {
    console.log(`Dedicated Worker Portal running at http://localhost:${PORT_WORKER}`);
  });
}).catch(err => {
  console.error("Database initialization failed:", err);
  process.exit(1);
});
