const fs = require("fs");
const path = require("path");
const root = path.join(__dirname, "..");
const read = f => fs.readFileSync(path.join(root, "public", f), "utf8");
const workerHtml = read("worker.html"), workerJs = read("worker.js"), supHtml = read("supervisor.html"), supJs = read("supervisor.js"), adminHtml = read("admin.html"), adminJs = read("admin.js");
const checks = [
    ["Worker state selector exists", workerHtml.includes('id="inspectionState"') && workerHtml.includes('id="defectState"')],
    ["Worker state filters exist", workerHtml.includes('id="inspectionStateFilter"') && workerHtml.includes('id="defectStateFilter"')],
    ["Supervisor state dashboard exists", supHtml.includes('id="page-state-divisions"') && supJs.includes("loadStateDivisions")],
    ["Supervisor defect status form is rendered and handled", supJs.includes('id="statusUpdateForm"') && supJs.includes('/api/defects/${defect.id}/status')],
    ["Admin state maintenance exists", adminHtml.includes('id="page-state-maintenance"') && adminJs.includes("loadAdminStateMaintenance")],
    ["Admin audit endpoint matches backend", adminJs.includes('/api/admin/audit-logs')],
    ["All portal assets are present", ["index.html", "app.js", "style.css", "admin.html", "admin.js", "supervisor.html", "supervisor.js", "worker.html", "worker.js", "vendor/leaflet.js", "vendor/leaflet.css"].every(f => fs.existsSync(path.join(root, "public", f)))],
    ["Backend contains audit endpoint", fs.readFileSync(path.join(root, "server.js"), "utf8").includes('/api/admin/audit-logs')]
];
let failed = false; for (const [label, ok] of checks) { console.log(`${ok ? 'PASS' : 'FAIL'}: ${label}`); if (!ok) failed = true; } if (failed) process.exit(1); console.log(`\n${checks.length} static validation checks passed.`);
