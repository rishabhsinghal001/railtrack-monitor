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
async function main() {
  const args = process.argv.slice(2);
  const name = args[0] || process.env.ADMIN_NAME || "Administrator";
  const email = (args[1] || process.env.ADMIN_EMAIL || "").trim().toLowerCase();
  const password = args[2] || process.env.ADMIN_PASSWORD || "";
  const state = args[3] || "All States";
  if (!email || !password) throw new Error('Usage: npm run create-admin -- "Full Name" "admin@example.com" "Password123" [State]');
  if (password.length < 8) throw new Error("Password must be at least 8 characters long.");
  const schema = await get("SELECT sql FROM sqlite_master WHERE type='table' AND name='users'");
  if (!schema || !schema.sql.includes("state")) throw new Error("Database schema is not initialized. Start the server once, stop it, then run this command.");
  const existing = await get("SELECT id FROM users WHERE email=?", [email]);
  const hash = await bcrypt.hash(password, 10);
  if (existing) await run("UPDATE users SET name=?, password_hash=?, role='admin', state=? WHERE id=?", [name, hash, state, existing.id]);
  else await run("INSERT INTO users(name,email,password_hash,role,state) VALUES(?,?,?,'admin',?)", [name, email, hash, state]);
  console.log(`Administrator account ready: ${email} (${state})`);
  console.log("Sign in at http://localhost:5501/ or http://localhost:5500/admin");
}
main().catch(err => { console.error(err.message || err); process.exitCode = 1; }).finally(() => db.close());
