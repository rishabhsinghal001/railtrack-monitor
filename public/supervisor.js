const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];
let currentUser = null;
let inspectionsCache = [];
let defectsCache = [];
let toastTimer;
let networkMapInstance = null;
let detailMiniMap = null;

const SUPERVISOR_PRESETS = {
  "Rajasthan": { email: "supervisor.raj@railway.local", pass: "Supervisor@123" },
  "Maharashtra": { email: "supervisor.mah@railway.local", pass: "Supervisor@123" },
  "Delhi NCR": { email: "supervisor.del@railway.local", pass: "Supervisor@123" },
  "Karnataka": { email: "supervisor.kar@railway.local", pass: "Supervisor@123" },
  "Gujarat": { email: "vikram.sharma@railway.local", pass: "Supervisor@123" },
  "All States": { email: "supervisor@railway.local", pass: "Supervisor@123" }
};
let selectedSupState = "Rajasthan";

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, ch => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[ch]));
}
function formatDate(value) {
  if (!value) return "—";
  const date = new Date(value.length === 10 ? `${value}T00:00:00` : value.replace(" ", "T") + (value.includes("Z") ? "" : "Z"));
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString([], { dateStyle: "medium", timeStyle: value.length > 10 ? "short" : undefined });
}
function badge(value) {
  const className = String(value || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return `<span class="badge badge-${className}">${escapeHtml(value || "—")}</span>`;
}
function showToast(message, error = false) {
  const toast = $("#toast");
  if (!toast) return;
  toast.textContent = message;
  toast.className = `toast show${error ? " error" : ""}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.className = "toast", 3500);
}

async function api(url, options = {}) {
  const headers = { "x-portal-role": "supervisor", ...(options.headers || {}) };
  const response = await fetch(url, { credentials: "same-origin", ...options, headers });
  const data = response.headers.get("content-type")?.includes("application/json")
    ? await response.json() : {};
  if (!response.ok) {
    throw new Error(data.error || `Request failed (${response.status})`);
  }
  return data;
}

function showAuth() {
  currentUser = null;
  $("#authView").classList.remove("hidden");
  $("#appView").classList.add("hidden");
}

function showApp(user) {
  if (user.role !== "supervisor") {
    showToast("Access Denied: This portal is exclusively for Regional Supervisors.", true);
    showAuth();
    return;
  }
  currentUser = user;
  $("#authView").classList.add("hidden");
  $("#appView").classList.remove("hidden");
  $("#userName").textContent = user.name;
  $("#userRole").textContent = `Regional Supervisor (${user.state || 'All States'})`;
  $("#userAvatar").textContent = user.name.split(/\s+/).map(s => s[0]).slice(0, 2).join("").toUpperCase();

  const stateStr = user.state || "All States";
  $("#supJurisdictionTitle").textContent = `Regional Jurisdiction: ${stateStr} Division`;
  $("#sidebarStateLabel").textContent = `${stateStr} Division`;

  goToPage("supervisor-hub");
  loadAll().catch(err => console.warn(err));
}

function goToPage(page) {
  $$(".page").forEach(sec => sec.classList.toggle("hidden", sec.id !== `page-${page}`));
  $$(".nav-item").forEach(btn => btn.classList.toggle("active", btn.dataset.page === page));
  const labels = {
    "supervisor-hub": "Supervisor Hub",
    "state-divisions": "State Divisions & Changes Required",
    inspections: "Inspections Register",
    defects: "Defect Reports & Triage"
  };
  $("#breadcrumbPage").textContent = labels[page] || "Supervisor Hub";
  closeSidebar(true);

  if (page === "supervisor-hub") loadSupervisorHub();
  if (page === "state-divisions") loadStateDivisions();
  if (page === "inspections") renderInspections();
  if (page === "defects") renderDefects();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

async function loadAll() {
  const [dashboard, inspectionData, defectData] = await Promise.all([
    api("/api/dashboard"), api("/api/inspections"), api("/api/defects")
  ]);
  inspectionsCache = inspectionData.inspections || [];
  defectsCache = defectData.defects || [];
  $("#navOpenCount").textContent = dashboard.defects.open;
}

async function loadSupervisorHub() {
  try {
    const data = await api("/api/supervisor/dashboard");
    $("#supStatWorkers").textContent = data.stats.totalWorkers;
    $("#supStatInspections").textContent = data.stats.totalInspections;
    $("#supStatOpenDefects").textContent = data.stats.openDefects;
    $("#supStatRepairs").textContent = data.stats.repairInProgress;

    const roster = await api("/api/supervisor/workers");
    $("#supWorkerRoster").innerHTML = roster.workers.length ? roster.workers.map(w => `
      <div class="worker-card">
        <div class="worker-card-head">
          <div class="worker-avatar">${w.name.slice(0, 2).toUpperCase()}</div>
          <div class="worker-info"><strong>${escapeHtml(w.name)}</strong><small>${escapeHtml(w.email)}</small></div>
        </div>
        <div class="worker-stats-row">
          <div class="worker-stat-item"><span>Checks</span><strong>${w.inspections_count}</strong></div>
          <div class="worker-stat-item"><span>Defects</span><strong>${w.defects_count}</strong></div>
          <div class="worker-stat-item"><span>Division</span><small>${escapeHtml(w.state || 'Rajasthan')}</small></div>
        </div>
      </div>
    `).join("") : '<p class="muted" style="padding:10px;">No field workers assigned to this state division yet.</p>';

    // Render Hub State Breakdown Cards (Priority: States with most changes required)
    const breakdownContainer = $("#supHubStateBreakdown");
    if (breakdownContainer && data.statesSummary) {
      breakdownContainer.innerHTML = data.statesSummary.map(s => {
        const isCritical = s.urgency_level === "Critical";
        const isAttention = s.urgency_level === "Attention Needed";
        const badgeColor = isCritical ? '#fee2e2' : (isAttention ? '#fef3c7' : '#ecfdf5');
        const textColor = isCritical ? '#991b1b' : (isAttention ? '#92400e' : '#065f46');
        const borderColor = isCritical ? '#f87171' : (isAttention ? '#fcd34d' : '#a7f3d0');
        const badgeText = isCritical ? '🚨 CRITICAL CHANGES REQUIRED' : (isAttention ? '⚠️ ATTENTION NEEDED' : '✓ STABLE');

        return `
          <div class="card" style="border:1px solid ${borderColor}; border-radius:10px; padding:14px; background:#ffffff; box-shadow:0 1px 3px rgba(0,0,0,0.05);">
            <div style="display:flex; justify-content:space-between; align-items:flex-start; margin-bottom:8px;">
              <strong style="font-size:15px; color:#0f172a;">📍 ${escapeHtml(s.state)}</strong>
              <span class="badge" style="background:${badgeColor}; color:${textColor}; border:1px solid ${borderColor}; font-size:10px; font-weight:700;">${badgeText}</span>
            </div>
            <div style="display:grid; grid-template-columns:1fr 1fr; gap:6px; font-size:12px; margin:10px 0; background:#f8fafc; padding:8px; border-radius:6px;">
              <div><span>Open Defects:</span> <strong style="color:${s.open_defects > 0 ? '#b91c1c' : '#0f172a'}">${s.open_defects}</strong></div>
              <div><span>Urgent Hazards:</span> <strong style="color:${s.urgent_hazards > 0 ? '#b91c1c' : '#0f172a'}">${s.urgent_hazards}</strong></div>
              <div><span>Inspections:</span> <strong>${s.inspections_count}</strong></div>
              <div><span>Attention Checks:</span> <strong style="color:${s.inspections_attention > 0 ? '#b45309' : '#0f172a'}">${s.inspections_attention}</strong></div>
            </div>
            <div style="display:flex; gap:6px; margin-top:8px;">
              <button class="btn btn-outline btn-sm" style="flex:1; font-size:11px;" data-filter-defects-state="${escapeHtml(s.state)}">Triage Defects (${s.open_defects}) →</button>
            </div>
          </div>
        `;
      }).join("");
    }

    // Render Triage List
    const queue = defectsCache.filter(d => d.status !== "Resolved");
    $("#supTriageList").innerHTML = queue.length ? `<table class="data-table"><thead><tr><th>ID</th><th>Section</th><th>State</th><th>Defect</th><th>Reporter</th><th>Severity</th><th>Status</th><th>Action</th></tr></thead><tbody>${
      queue.map(d => `<tr>
        <td>#DF-${d.id}</td>
        <td><strong>${escapeHtml(d.section_number)}</strong></td>
        <td><span class="badge" style="background:#eff6ff; color:#1d4ed8; font-size:11px;">📍 ${escapeHtml(d.state || 'Rajasthan')}</span></td>
        <td>${escapeHtml(d.defect_type)}</td>
        <td>${escapeHtml(d.reporter_name)}</td>
        <td>${badge(d.severity)}</td>
        <td>${badge(d.status)}</td>
        <td><button class="table-link" data-detail="${d.id}" style="font-weight:700;">Triage / Update →</button></td>
      </tr>`).join("")
    }</tbody></table>` : '<div class="table-empty">All defect reports in this division are currently resolved!</div>';

  } catch (err) {
    showToast(err.message, true);
  }
}

async function loadStateDivisions() {
  try {
    const data = await api("/api/states/summary");
    const states = data.states || [];
    const container = $("#supDetailedStateCards");
    if (!container) return;

    if (states.length && states[0].changes_required_score > 0) {
      $("#supHighestUrgencyBadge").textContent = `Top Priority: ${states[0].state} (${states[0].open_defects} open hazards)`;
    } else {
      $("#supHighestUrgencyBadge").textContent = `All States Operating Normally`;
      $("#supHighestUrgencyBadge").className = "badge badge-success";
    }

    container.innerHTML = states.map(s => {
      const isCritical = s.urgency_level === "Critical";
      const isAttention = s.urgency_level === "Attention Needed";
      const badgeClass = isCritical ? 'badge-critical' : (isAttention ? 'badge-amber' : 'badge-completed');
      const badgeText = isCritical ? '🚨 CRITICAL CHANGES REQUIRED' : (isAttention ? '⚠️ ROUTINE ATTENTION NEEDED' : '✓ STABLE OPERATIONAL STATUS');

      const defectsList = s.recent_defects && s.recent_defects.length ? `
        <div style="margin-top:12px;">
          <small style="font-weight:700; color:#475569; text-transform:uppercase; font-size:11px;">Active Hazard Reports in ${escapeHtml(s.state)}:</small>
          <div style="display:flex; flex-direction:column; gap:6px; margin-top:6px;">
            ${s.recent_defects.map(d => `
              <div style="display:flex; align-items:center; justify-content:space-between; background:#fff; border:1px solid #e2e8f0; border-radius:6px; padding:6px 10px; font-size:12px;">
                <span><strong>#DF-${d.id}</strong> · ${escapeHtml(d.section_number)} (${escapeHtml(d.defect_type)})</span>
                <div style="display:flex; align-items:center; gap:6px;">
                  ${badge(d.severity)}
                  ${badge(d.status)}
                  <button class="table-link" data-detail="${d.id}">Review</button>
                </div>
              </div>
            `).join("")}
          </div>
        </div>
      ` : `<p class="muted" style="margin-top:10px; font-size:12px;">No active unresolved defects in this state division.</p>`;

      return `
        <article class="panel" style="border-left:5px solid ${isCritical ? '#ef4444' : (isAttention ? '#f59e0b' : '#10b981')};">
          <div class="panel-heading" style="padding-bottom:10px;">
            <div>
              <div style="display:flex; align-items:center; gap:8px;">
                <h2 style="margin:0; font-size:18px;">🏛️ ${escapeHtml(s.state)} Division</h2>
                <span class="badge ${badgeClass}" style="font-size:11px;">${badgeText}</span>
              </div>
              <p style="margin-top:4px; font-size:13px;">Supervisor: <strong>${escapeHtml(s.supervisor_name || 'Unassigned')}</strong> · Field Workers Active: <strong>${s.workers_count}</strong></p>
            </div>
            <div style="display:flex; gap:8px;">
              <button class="btn btn-outline btn-sm" data-filter-defects-state="${escapeHtml(s.state)}">Filter Defects (${s.open_defects}) →</button>
              <button class="btn btn-outline btn-sm" data-filter-insp-state="${escapeHtml(s.state)}">Filter Inspections (${s.inspections_count}) →</button>
            </div>
          </div>

          <div style="padding:14px 18px;">
            <div class="stat-grid" style="grid-template-columns:repeat(auto-fit, minmax(130px, 1fr)); gap:10px;">
              <div style="background:#f8fafc; border:1px solid #e2e8f0; border-radius:8px; padding:10px; text-align:center;">
                <small style="color:#64748b; font-size:11px; font-weight:600;">OPEN DEFECTS</small>
                <div style="font-size:22px; font-weight:800; color:${s.open_defects > 0 ? '#dc2626' : '#166534'};">${s.open_defects}</div>
              </div>
              <div style="background:#f8fafc; border:1px solid #e2e8f0; border-radius:8px; padding:10px; text-align:center;">
                <small style="color:#64748b; font-size:11px; font-weight:600;">CRITICAL HAZARDS</small>
                <div style="font-size:22px; font-weight:800; color:${s.urgent_hazards > 0 ? '#dc2626' : '#166534'};">${s.urgent_hazards}</div>
              </div>
              <div style="background:#f8fafc; border:1px solid #e2e8f0; border-radius:8px; padding:10px; text-align:center;">
                <small style="color:#64748b; font-size:11px; font-weight:600;">INSPECTIONS LOGGED</small>
                <div style="font-size:22px; font-weight:800; color:#0f172a;">${s.inspections_count}</div>
              </div>
              <div style="background:#f8fafc; border:1px solid #e2e8f0; border-radius:8px; padding:10px; text-align:center;">
                <small style="color:#64748b; font-size:11px; font-weight:600;">CHECKS NEEDING ATTENTION</small>
                <div style="font-size:22px; font-weight:800; color:${s.inspections_attention > 0 ? '#b45309' : '#166534'};">${s.inspections_attention}</div>
              </div>
              <div style="background:#f8fafc; border:1px solid #e2e8f0; border-radius:8px; padding:10px; text-align:center;">
                <small style="color:#64748b; font-size:11px; font-weight:600;">REPAIRS IN PROGRESS</small>
                <div style="font-size:22px; font-weight:800; color:#2563eb;">${s.repairs_in_progress}</div>
              </div>
              <div style="background:#f8fafc; border:1px solid #e2e8f0; border-radius:8px; padding:10px; text-align:center;">
                <small style="color:#64748b; font-size:11px; font-weight:600;">RESOLVED REPAIRS</small>
                <div style="font-size:22px; font-weight:800; color:#166534;">${s.resolved_defects}</div>
              </div>
            </div>

            ${defectsList}
          </div>
        </article>
      `;
    }).join("");
  } catch (err) {
    showToast(err.message, true);
  }
}

function renderInspections() {
  const table = $("#inspectionTable");
  if (!table) return;
  const q = ($("#inspectionSearch")?.value || "").toLowerCase();
  const state = $("#inspectionStateFilter")?.value || "";
  const status = $("#inspectionStatusFilter")?.value || "";

  const rows = inspectionsCache.filter(i => {
    const tMatch = !q || `${i.section_number} ${i.inspector_name}`.toLowerCase().includes(q);
    const sMatch = !state || (i.state || "Rajasthan") === state;
    const stMatch = !status || i.status === status;
    return tMatch && sMatch && stMatch;
  });

  table.innerHTML = `<table class="data-table"><thead><tr><th>ID</th><th>Section</th><th>State</th><th>Inspector</th><th>Date & Time</th><th>Result</th><th>Notes</th></tr></thead><tbody>${
    rows.length ? rows.map(i => `<tr>
      <td>#IN-${i.id}</td>
      <td><strong>${escapeHtml(i.section_number)}</strong></td>
      <td><span class="badge" style="background:#eff6ff; color:#1d4ed8; font-size:11px;">📍 ${escapeHtml(i.state || 'Rajasthan')}</span></td>
      <td>${escapeHtml(i.inspector_name)}</td>
      <td>${escapeHtml(i.inspection_date)} ${escapeHtml(i.inspection_time)}</td>
      <td>${badge(i.status)}</td>
      <td>${escapeHtml(i.notes || "—")}</td>
    </tr>`).join("") : '<tr><td colspan="7" class="table-empty">No matching inspections found.</td></tr>'
  }</tbody></table>`;
}

function renderDefects() {
  const table = $("#defectTable");
  if (!table) return;
  const q = ($("#defectSearch")?.value || "").toLowerCase();
  const state = $("#defectStateFilter")?.value || "";
  const status = $("#statusFilter")?.value || "";
  const severity = $("#severityFilter")?.value || "";

  const rows = defectsCache.filter(d => {
    const tMatch = !q || `${d.section_number} ${d.defect_type} ${d.description}`.toLowerCase().includes(q);
    const sMatch = !state || (d.state || "Rajasthan") === state;
    const stMatch = !status || d.status === status;
    const sevMatch = !severity || d.severity === severity;
    return tMatch && sMatch && stMatch && sevMatch;
  });

  table.innerHTML = `<table class="data-table"><thead><tr><th>ID</th><th>Section</th><th>State</th><th>Defect</th><th>Reporter</th><th>Severity</th><th>Status</th><th>Updated</th><th>Action</th></tr></thead><tbody>${
    rows.length ? rows.map(d => `<tr>
      <td>#DF-${d.id}</td>
      <td><strong>${escapeHtml(d.section_number)}</strong><br><small>${escapeHtml(d.kilometer_marker || '')}</small></td>
      <td><span class="badge" style="background:#eff6ff; color:#1d4ed8; font-size:11px;">📍 ${escapeHtml(d.state || 'Rajasthan')}</span></td>
      <td>${escapeHtml(d.defect_type)}</td>
      <td>${escapeHtml(d.reporter_name)}</td>
      <td>${badge(d.severity)}</td>
      <td>${badge(d.status)}</td>
      <td>${formatDate(d.updated_at || d.created_at)}</td>
      <td><button class="table-link" data-detail="${d.id}" style="font-weight:700;">Triage / Review</button></td>
    </tr>`).join("") : '<tr><td colspan="9" class="table-empty">No defect reports found.</td></tr>'
  }</tbody></table>`;
}

function renderNetworkMap() {
  const mapContainer = $("#networkDefectsMap");
  if (!mapContainer || typeof L === "undefined") return;
  if (!networkMapInstance) {
    networkMapInstance = L.map(mapContainer).setView([25.0, 75.0], 6);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 18, attribution: "© OpenStreetMap" }).addTo(networkMapInstance);
  }
  const geoDefects = defectsCache.filter(d => d.latitude != null && d.longitude != null);
  geoDefects.forEach(d => {
    L.marker([d.latitude, d.longitude]).addTo(networkMapInstance).bindPopup(`<strong>#DF-${d.id} · ${escapeHtml(d.defect_type)}</strong><br>${escapeHtml(d.section_number)}<br>Status: ${escapeHtml(d.status)}`);
  });
}

async function openDefectDetails(id) {
  try {
    const defect = defectsCache.find(d => d.id === Number(id));
    if (!defect) throw new Error("Defect not found.");
    const data = await api(`/api/defects/${id}/history`);
    $("#dialogTitle").textContent = `Defect #DF-${defect.id} Triage`;

    const statusEditor = `
      <form id="statusUpdateForm" class="status-editor" data-defect-id="${defect.id}" style="margin-top:16px; background:#f0f7ff; border:1px solid #bfdbfe; border-radius:10px; padding:14px;">
        <label><strong>Update Defect Maintenance Status</strong>
          <select name="status" style="margin-top:6px; font-weight:700;" required>
            ${["Reported","Under Inspection","Repair in Progress","Resolved"].map(s => `<option ${s === defect.status ? "selected" : ""}>${s}</option>`).join("")}
          </select>
        </label>
        <label style="margin-top:10px;"><strong>Supervisor Engineering Remarks</strong>
          <input name="remarks" placeholder="${defect.status === "Resolved" ? "Verification remarks required" : "Add inspection remarks or repair instructions"}" maxlength="1000" style="margin-top:4px;" required>
        </label>
        <div style="margin-top:12px;">
          <button class="btn btn-primary" type="submit">Save Status Update & Log Audit →</button>
        </div>
      </form>
    `;

    $("#dialogContent").innerHTML = `
      <div class="detail-grid">
        <div class="detail-field"><small>Track section</small><strong>${escapeHtml(defect.section_number)}</strong></div>
        <div class="detail-field"><small>Defect type</small><strong>${escapeHtml(defect.defect_type)}</strong></div>
        <div class="detail-field"><small>Severity</small><strong>${badge(defect.severity)}</strong></div>
        <div class="detail-field"><small>Current status</small><strong>${badge(defect.status)}</strong></div>
        <div class="detail-field"><small>Reported by</small><strong>${escapeHtml(defect.reporter_name)}</strong></div>
        <div class="detail-field"><small>Location</small><strong>${escapeHtml(defect.location_name || defect.kilometer_marker || "Not specified")}</strong></div>
      </div>
      <div style="margin-top:14px;"><small>Description</small><p>${escapeHtml(defect.description)}</p></div>
      ${defect.photo_path ? `<img class="detail-photo" src="${escapeHtml(defect.photo_path)}" alt="Defect Photo" style="margin-top:10px; max-height:220px; border-radius:8px;">` : ''}
      <h3 style="margin-top:18px;">Maintenance History</h3>
      <ul class="history-list">${(data.history && data.history.length) ? data.history.map(h => `<li><strong>${escapeHtml(h.new_status)}</strong><small>${formatDate(h.created_at)} · ${escapeHtml(h.updated_by_name || 'System')}</small><p>${escapeHtml(h.remarks || "No remarks")}${h.old_status ? ` · Previous: ${escapeHtml(h.old_status)}` : ""}</p></li>`).join("") : "<li>No maintenance history recorded.</li>"}</ul>
      ${statusEditor}
    `;

    const dialog = $("#detailDialog");
    if (!dialog.open) dialog.showModal();

    $("#statusUpdateForm")?.addEventListener("submit", async e => {
      e.preventDefault();
      const form = new FormData(e.currentTarget);
      const newStatus = form.get("status");
      const remarks = form.get("remarks");
      try {
        await api(`/api/defects/${defect.id}/status`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: newStatus, remarks })
        });
        showToast(`Defect status updated to ${newStatus}.`);
        dialog.close();
        await loadAll();
        loadSupervisorHub();
        renderDefects();
      } catch (err) {
        showToast(err.message, true);
      }
    });

  } catch (err) {
    showToast(err.message, true);
  }
}

// Preset chips & form handlers
$$("[data-sup-tab]").forEach(btn => {
  btn.addEventListener("click", () => {
    const mode = btn.dataset.supTab;
    $$("[data-sup-tab]").forEach(b => b.classList.toggle("active", b === btn));
    $("#supervisorLoginForm")?.classList.toggle("hidden", mode !== "login");
    $("#supervisorRegisterForm")?.classList.toggle("hidden", mode !== "register");
  });
});

$$("[data-sup-state]").forEach(chip => {
  chip.addEventListener("click", () => {
    selectedSupState = chip.dataset.supState;
    $$("[data-sup-state]").forEach(c => c.classList.toggle("active-state-chip", c === chip));
    const creds = SUPERVISOR_PRESETS[selectedSupState];
    if (creds) {
      if ($("#supervisorLoginEmail")) $("#supervisorLoginEmail").value = creds.email;
      if ($("#supervisorLoginPassword")) $("#supervisorLoginPassword").value = creds.pass;
    }
    showToast(`Selected ${selectedSupState} Supervisor`);
  });
});

$("#fillDemoSupervisorBtn")?.addEventListener("click", () => {
  const creds = SUPERVISOR_PRESETS[selectedSupState] || SUPERVISOR_PRESETS["Rajasthan"];
  if ($("#supervisorLoginEmail")) $("#supervisorLoginEmail").value = creds.email;
  if ($("#supervisorLoginPassword")) $("#supervisorLoginPassword").value = creds.pass;
  showToast(`Filled credentials for ${selectedSupState} Supervisor.`);
});

$("#supervisorLoginForm")?.addEventListener("submit", async e => {
  e.preventDefault();
  const form = new FormData(e.currentTarget);
  try {
    const data = await api("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(Object.fromEntries(form))
    });
    showToast("Supervisor authenticated.");
    showApp(data.user);
  } catch (err) {
    showToast(err.message, true);
  }
});

$("#supervisorRegisterForm")?.addEventListener("submit", async e => {
  e.preventDefault();
  const form = new FormData(e.currentTarget);
  try {
    const data = await api("/api/auth/register-supervisor", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(Object.fromEntries(form))
    });
    showToast("Supervisor registered & authenticated!");
    showApp(data.user);
  } catch (err) {
    showToast(err.message, true);
  }
});

$("#logoutBtn")?.addEventListener("click", async () => {
  try { await api("/api/auth/logout", { method: "POST" }); } catch {}
  showAuth();
  showToast("Supervisor signed out.");
});

$$("[data-page]").forEach(b => b.addEventListener("click", () => goToPage(b.dataset.page)));
$$("[data-go]").forEach(b => b.addEventListener("click", () => goToPage(b.dataset.go)));

document.addEventListener("click", e => {
  const detailBtn = e.target.closest("[data-detail]");
  if (detailBtn) {
    openDefectDetails(detailBtn.dataset.detail);
    return;
  }

  const filterDefectsBtn = e.target.closest("[data-filter-defects-state]");
  if (filterDefectsBtn) {
    const state = filterDefectsBtn.dataset.filterDefectsState;
    if ($("#defectStateFilter")) $("#defectStateFilter").value = state;
    goToPage("defects");
    return;
  }

  const filterInspBtn = e.target.closest("[data-filter-insp-state]");
  if (filterInspBtn) {
    const state = filterInspBtn.dataset.filterInspState;
    if ($("#inspectionStateFilter")) $("#inspectionStateFilter").value = state;
    goToPage("inspections");
    return;
  }
});

$("#closeDialog")?.addEventListener("click", () => $("#detailDialog")?.close());
$("#refreshSupHubBtn")?.addEventListener("click", () => { loadSupervisorHub(); showToast("Refreshed Hub."); });
$("#refreshSupStatesBtn")?.addEventListener("click", () => { loadStateDivisions(); showToast("Refreshed State Divisions."); });

$("#inspectionSearch")?.addEventListener("input", renderInspections);
$("#inspectionStateFilter")?.addEventListener("change", renderInspections);
$("#inspectionStatusFilter")?.addEventListener("change", renderInspections);

$("#defectSearch")?.addEventListener("input", renderDefects);
$("#defectStateFilter")?.addEventListener("change", renderDefects);
$("#statusFilter")?.addEventListener("change", renderDefects);
$("#severityFilter")?.addEventListener("change", renderDefects);

// Sidebar controls
function openSidebar() { $("#sidebar")?.classList.add("slide-open"); $("#sidebarBackdrop")?.classList.add("active"); }
function closeSidebar(immediate = false) { $("#sidebar")?.classList.remove("slide-open"); $("#sidebarBackdrop")?.classList.remove("active"); }
function toggleSidebar() {
  if ($("#sidebar")?.classList.contains("slide-open")) closeSidebar();
  else openSidebar();
}
$("#sidebarTab")?.addEventListener("click", toggleSidebar);
$("#mobileMenu")?.addEventListener("click", toggleSidebar);
$("#sidebarBackdrop")?.addEventListener("click", () => closeSidebar(true));
$("#pinSidebarBtn")?.addEventListener("click", () => {
  const isPinned = $("#appView")?.classList.toggle("sidebar-pinned");
  $("#pinSidebarBtn")?.classList.toggle("active", isPinned);
});

$$("[data-defects-view]").forEach(btn => {
  btn.addEventListener("click", () => {
    const view = btn.dataset.defectsView;
    $$("[data-defects-view]").forEach(b => b.classList.toggle("active", b === btn));
    $("#defectTable")?.classList.toggle("hidden", view !== "table");
    $("#defectsMapWrap")?.classList.toggle("hidden", view !== "map");
    if (view === "map") renderNetworkMap();
  });
});

// Startup check
(async function init() {
  try {
    const data = await api("/api/auth/me");
    if (data.user && data.user.role === "supervisor") showApp(data.user);
    else showAuth();
  } catch {
    showAuth();
  }
})();
