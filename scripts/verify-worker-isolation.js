// Read-only check. Start the server first; this script does not create inspections or defects.
(async () => {
    const base = process.env.WORKER_BASE_URL || "http://localhost:5503";
    const login = await fetch(`${base}/api/auth/login`, { method: "POST", headers: { "Content-Type": "application/json", "x-portal-role": "worker" }, body: JSON.stringify({ email: process.env.WORKER_EMAIL || "worker@railway.local", password: process.env.WORKER_PASSWORD || "Worker@123" }) });
    const cookie = (login.headers.get("set-cookie") || "").split(";")[0]; const body = await login.json();
    if (!login.ok || !body.user) throw new Error(body.error || `Worker login failed (${login.status})`);
    const state = body.user.state || "Rajasthan";
    for (const endpoint of ["/api/inspections", "/api/defects"]) { const r = await fetch(`${base}${endpoint}`, { headers: { Cookie: cookie, "x-portal-role": "worker" } }); const d = await r.json(); if (!r.ok) throw new Error(d.error || `${endpoint} failed`); const rows = d.inspections || d.defects || []; const mismatches = rows.filter(x => (x.state || "Rajasthan") !== state); console.log(`${endpoint}: ${rows.length} records; assigned state ${state}; mismatches ${mismatches.length}`); if (mismatches.length) throw new Error(`State isolation failed for ${endpoint}`); }
    console.log("Worker isolation check passed (read-only). ");
})().catch(e => { console.error(e.message || e); process.exit(1) });
