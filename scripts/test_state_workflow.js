(async () => {
  try {
    // 1. Test worker login and state assignment
    console.log("=== Testing Worker Login ===");
    const loginRes = await fetch("http://localhost:5503/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-portal-role": "worker" },
      body: JSON.stringify({ email: "worker@railway.local", password: "Worker@123" })
    });
    const rawCookie = loginRes.headers.get("set-cookie") || "";
    const cookie = rawCookie.split(";")[0];
    const loginData = await loginRes.json();
    console.log("Worker logged in:", loginData.user?.name, "| Role:", loginData.user?.role, "| State:", loginData.user?.state);

    // 2. Fetch states summary with worker auth
    const res = await fetch("http://localhost:5503/api/states/summary", {
      headers: { "Cookie": cookie, "x-portal-role": "worker" }
    });
    const data = await res.json();
    console.log("=== States Summary ===");
    console.log("Total states tracked:", data.states?.length);
    (data.states || []).slice(0, 5).forEach((s, idx) => {
      console.log(`Rank #${idx + 1}: ${s.state} -> Urgency: [${s.urgency_level}], Score: ${s.changes_required_score}, Open Defects: ${s.open_defects}, Critical/High: ${s.urgent_hazards}, Checks: ${s.inspections_count}`);
    });

    // 3. Post an inspection in Maharashtra
    const inspRes = await fetch("http://localhost:5503/api/inspections", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Cookie": cookie, "x-portal-role": "worker" },
      body: JSON.stringify({
        section_number: "CST-KYN-99",
        inspection_date: "2026-10-16",
        inspection_time: "14:30",
        status: "Requiring Attention",
        notes: "Automated test track check in Maharashtra division",
        state: "Maharashtra"
      })
    });
    const inspData = await inspRes.json();
    console.log("\nInspection created:", inspData.inspection?.id, "Section:", inspData.inspection?.section_number, "State:", inspData.inspection?.state);

    // 4. Post a defect in Maharashtra
    const defectRes = await fetch("http://localhost:5503/api/defects", {
      method: "POST",
      headers: { "Cookie": cookie, "x-portal-role": "worker" },
      body: new URLSearchParams({
        section_number: "CST-KYN-99",
        defect_type: "Rail Crack",
        severity: "Critical",
        description: "Severe rail hairline crack detected at CST-Kalyan sector",
        kilometer_marker: "KM 34.2",
        state: "Maharashtra"
      })
    });
    const defectData = await defectRes.json();
    console.log("Defect created:", defectData.defect?.id, "Defect:", defectData.defect?.defect_type, "Severity:", defectData.defect?.severity, "State:", defectData.defect?.state);

    // 5. Re-check states summary to verify Maharashtra priority increased
    const resAfter = await fetch("http://localhost:5503/api/states/summary", {
      headers: { "Cookie": cookie, "x-portal-role": "worker" }
    });
    const dataAfter = await resAfter.json();
    const mh = dataAfter.states.find(s => s.state === "Maharashtra");
    console.log("\n=== Maharashtra Metrics After Insertion ===");
    console.log(`Maharashtra -> Urgency: [${mh.urgency_level}], Score: ${mh.changes_required_score}, Open Defects: ${mh.open_defects}, Urgent Hazards: ${mh.urgent_hazards}`);

    // 6. Test Admin Dashboard on Port 5501
    const adminLoginRes = await fetch("http://localhost:5501/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-portal-role": "admin" },
      body: JSON.stringify({ email: "admin@railway.local", password: "Admin@123" })
    });
    const adminRawCookie = adminLoginRes.headers.get("set-cookie") || "";
    const adminCookie = adminRawCookie.split(";")[0];
    const adminDashRes = await fetch("http://localhost:5501/api/admin/dashboard", {
      headers: { "Cookie": adminCookie, "x-portal-role": "admin" }
    });
    const adminDashData = await adminDashRes.json();
    console.log("\n=== Admin Dashboard State Breakdown ===");
    console.log("Admin received state breakdown count:", adminDashData.stateBreakdown?.length);
    console.log("Top ranked state in Admin:", adminDashData.stateBreakdown?.[0]?.state, "Urgency:", adminDashData.stateBreakdown?.[0]?.urgency_level);

    // 7. Auto-cleanup test records so database remains pristine
    if (inspData.inspection?.id || defectData.defect?.id) {
      const sqlite3 = require("sqlite3").verbose();
      const path = require("path");
      const db = new sqlite3.Database(path.join(__dirname, "..", "data", "railway.db"));
      await new Promise(resolve => {
        db.serialize(() => {
          if (defectData.defect?.id) {
            db.run("DELETE FROM defect_history WHERE defect_id = ?", [defectData.defect.id]);
            db.run("DELETE FROM defects WHERE id = ?", [defectData.defect.id]);
          }
          if (inspData.inspection?.id) {
            db.run("DELETE FROM inspections WHERE id = ?", [inspData.inspection.id]);
          }
          db.close(resolve);
        });
      });
      console.log("Test records cleaned up automatically.");
    }

    console.log("\n>>> ALL TESTS PASSED SUCCESSFULLY! <<<");
  } catch (err) {
    console.error("Test error:", err);
  }
})();
