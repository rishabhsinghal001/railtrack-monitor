const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];
let currentUser = null;
let inspectionsCache = [];
let defectsCache = [];
let adminUsersCache = [];
let adminAuditCache = [];
let toastTimer;
let networkMapInstance = null;
let detailMiniMap = null;

const INDIAN_RAILWAY_STATES = [
  "Andhra Pradesh", "Arunachal Pradesh", "Assam", "Bihar", "Chandigarh", "Chhattisgarh",
  "Delhi NCR", "Goa", "Gujarat", "Haryana", "Himachal Pradesh", "Jammu & Kashmir",
  "Jharkhand", "Karnataka", "Kerala", "Madhya Pradesh", "Maharashtra", "Manipur",
  "Meghalaya", "Mizoram", "Nagaland", "Odisha", "Puducherry", "Punjab", "Rajasthan",
  "Sikkim", "Tamil Nadu", "Telangana", "Tripura", "Uttar Pradesh", "Uttarakhand",
  "West Bengal", "All States"
];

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
  const headers = { "x-portal-role": "admin", ...(options.headers || {}) };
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
  if (user.role !== "admin") {
    showToast("Access Denied: Only Level-3 Administrators can use the Admin Portal.", true);
    showAuth();
    return;
  }
  currentUser = user;
  $("#authView").classList.add("hidden");
  $("#appView").classList.remove("hidden");
  $("#userName").textContent = user.name;
  $("#userRole").textContent = "Master Administrator";
  $("#userAvatar").textContent = user.name.split(/\s+/).map(s => s[0]).slice(0, 2).join("").toUpperCase();

  goToPage("admin-dashboard");
  loadAll().catch(err => console.warn(err));
}

function goToPage(page) {
  $$(".page").forEach(sec => sec.classList.toggle("hidden", sec.id !== `page-${page}`));
  $$(".nav-item").forEach(btn => btn.classList.toggle("active", btn.dataset.page === page));
  const labels = {
    "admin-dashboard": "Administrator Master Dashboard",
    "state-maintenance": "State Divisions & Maintenance Priority",
    "admin-center": "Master Audit & Users",
    "supervisor-hub": "Supervisor Hub Oversight",
    inspections: "Inspections Register",
    defects: "Defect Reports"
  };
  $("#breadcrumbPage").textContent = labels[page] || "Administrator Master Dashboard";
  closeSidebar(true);

  if (page === "admin-dashboard") loadAdminDashboard();
  if (page === "state-maintenance") loadAdminStateMaintenance();
  if (page === "admin-center") loadAdminCenter();
  if (page === "supervisor-hub") loadSupervisorHub();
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
  renderRecentDefects();
  renderRecentInspections();
}

function renderRecentDefects() {
  const rows = defectsCache.slice(0, 5);
  $("#recentDefects").innerHTML = `<table class="data-table"><thead><tr><th>Section</th><th>State</th><th>Defect</th><th>Severity</th><th>Status</th><th></th></tr></thead><tbody>${
    rows.length ? rows.map(d => `<tr>
      <td>${escapeHtml(d.section_number)}</td>
      <td><span class="badge" style="background:#eff6ff; color:#1d4ed8; font-size:11px;">📍 ${escapeHtml(d.state || 'Rajasthan')}</span></td>
      <td>${escapeHtml(d.defect_type)}</td>
      <td>${badge(d.severity)}</td>
      <td>${badge(d.status)}</td>
      <td><button class="table-link" data-detail="${d.id}">View</button></td>
    </tr>`).join("") : '<tr><td colspan="6" class="table-empty">No defect reports recorded.</td></tr>'
  }</tbody></table>`;
}

function renderRecentInspections() {
  const rows = inspectionsCache.slice(0, 5);
  $("#recentInspections").innerHTML = `<table class="data-table"><thead><tr><th>Section</th><th>State</th><th>Inspector</th><th>Date</th><th>Result</th></tr></thead><tbody>${
    rows.length ? rows.map(i => `<tr>
      <td>${escapeHtml(i.section_number)}</td>
      <td><span class="badge" style="background:#eff6ff; color:#1d4ed8; font-size:11px;">📍 ${escapeHtml(i.state || 'Rajasthan')}</span></td>
      <td>${escapeHtml(i.inspector_name)}</td>
      <td>${escapeHtml(i.inspection_date)}</td>
      <td>${badge(i.status)}</td>
    </tr>`).join("") : '<tr><td colspan="5" class="table-empty">No inspections recorded.</td></tr>'
  }</tbody></table>`;
}

async function loadAdminDashboard() {
  try {
    const selectedState = $("#adminDashboardStateFilter")?.value || "All States";
    const data = await api(`/api/admin/dashboard?state=${encodeURIComponent(selectedState)}`);
    
    $("#dashStatUsers").textContent = data.stats.totalUsers;
    $("#dashStatInspections").textContent = data.stats.totalInspections;
    $("#dashStatDefects").textContent = data.stats.openDefects;
    $("#dashStatReviews").textContent = data.stats.supervisorReviews;

    const tbody = $("#adminStateDivisionsTableBody");
    if (tbody && data.stateBreakdown) {
      tbody.innerHTML = data.stateBreakdown.map((s, idx) => {
        const isCritical = s.urgency_level === "Critical";
        const isAttention = s.urgency_level === "Attention Needed";
        const badgeColor = isCritical ? '#fee2e2' : (isAttention ? '#fef3c7' : '#ecfdf5');
        const textColor = isCritical ? '#991b1b' : (isAttention ? '#92400e' : '#065f46');
        const borderColor = isCritical ? '#f87171' : (isAttention ? '#fcd34d' : '#a7f3d0');
        const badgeText = isCritical ? '🚨 CRITICAL' : (isAttention ? '⚠️ ATTENTION' : '✓ STABLE');

        return `
          <tr>
            <td><strong>📍 ${escapeHtml(s.state)}</strong></td>
            <td><span class="badge" style="background:${badgeColor}; color:${textColor}; border:1px solid ${borderColor}; font-size:11px; font-weight:700;">${badgeText}</span></td>
            <td>${s.supervisor_name ? `<span style="color:#1d4ed8; font-weight:700;">🛡️ ${escapeHtml(s.supervisor_name)}</span>` : '<span class="label-hint">Unassigned</span>'}</td>
            <td>${s.workers_count}</td>
            <td>${s.inspections_count}</td>
            <td><strong style="color:${s.open_defects > 0 ? '#b91c1c' : '#0f172a'}">${s.open_defects}</strong></td>
            <td>${s.urgent_hazards > 0 ? `<span class="badge badge-critical">${s.urgent_hazards}</span>` : '<span style="color:#166534; font-weight:600;">0</span>'}</td>
            <td>
              <div style="display:flex; gap:6px;">
                <button class="btn btn-outline btn-sm" data-filter-defects-state="${escapeHtml(s.state)}">Defects (${s.open_defects}) →</button>
                <button class="btn btn-quiet btn-sm" data-go="state-maintenance">Priority View</button>
              </div>
            </td>
          </tr>
        `;
      }).join("");
    }
  } catch (err) {
    showToast(err.message, true);
  }
}

async function loadAdminStateMaintenance() {
  try {
    const data = await api("/api/states/summary");
    const states = data.states || [];
    const container = $("#adminDetailedStateCards");
    if (!container) return;

    if (states.length && states[0].changes_required_score > 0) {
      $("#adminHighestUrgencyBadge").textContent = `Top Maintenance Priority: ${states[0].state} (${states[0].open_defects} open hazards, ${states[0].urgent_hazards} critical)`;
      $("#adminHighestUrgencyBadge").className = "badge badge-critical";
    } else {
      $("#adminHighestUrgencyBadge").textContent = `All State Divisions Operating Normally`;
      $("#adminHighestUrgencyBadge").className = "badge badge-completed";
    }

    container.innerHTML = states.map((s, idx) => {
      const isCritical = s.urgency_level === "Critical";
      const isAttention = s.urgency_level === "Attention Needed";
      const badgeClass = isCritical ? 'badge-critical' : (isAttention ? 'badge-amber' : 'badge-completed');
      const badgeText = isCritical ? '🚨 CRITICAL CHANGES REQUIRED' : (isAttention ? '⚠️ ROUTINE ATTENTION NEEDED' : '✓ STABLE OPERATIONAL STATUS');

      const defectsList = s.recent_defects && s.recent_defects.length ? `
        <div style="margin-top:14px;">
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
            <small style="font-weight:700; color:#475569; text-transform:uppercase; font-size:11px;">Active Hazard Reports Requiring Engineering Action in ${escapeHtml(s.state)}:</small>
            <span style="font-size:11px; color:#64748b;">Showing ${s.recent_defects.length} of ${s.open_defects} open</span>
          </div>
          <div style="display:flex; flex-direction:column; gap:8px;">
            ${s.recent_defects.map(d => `
              <div style="display:flex; align-items:center; justify-content:space-between; background:#fff; border:1px solid #e2e8f0; border-radius:6px; padding:8px 12px; font-size:12px; gap:8px; flex-wrap:wrap;">
                <div>
                  <strong>#DF-${d.id}</strong> · <span style="color:#0f172a; font-weight:600;">${escapeHtml(d.section_number)}</span>
                  <span style="color:#475569; margin-left:6px;">(${escapeHtml(d.defect_type)})</span>
                  ${d.description ? `<p style="margin:2px 0 0; font-size:11px; color:#64748b;">${escapeHtml(d.description.slice(0, 80))}${d.description.length > 80 ? '...' : ''}</p>` : ''}
                </div>
                <div style="display:flex; align-items:center; gap:8px;">
                  ${badge(d.severity)}
                  ${badge(d.status)}
                  <button class="table-link" data-detail="${d.id}" style="font-weight:700;">Inspect →</button>
                </div>
              </div>
            `).join("")}
          </div>
        </div>
      ` : `<div style="margin-top:12px; padding:10px; background:#f8fafc; border-radius:6px; font-size:12px; color:#64748b;">No active unresolved defects reported in this state division. Tracks verified safe.</div>`;

      return `
        <article class="panel" style="border-left:6px solid ${isCritical ? '#dc2626' : (isAttention ? '#d97706' : '#16a34a')}; box-shadow:0 2px 8px rgba(0,0,0,0.04);">
          <div class="panel-heading" style="padding-bottom:12px; border-bottom:1px solid #f1f5f9;">
            <div>
              <div style="display:flex; align-items:center; gap:10px; flex-wrap:wrap;">
                <span style="font-size:12px; font-weight:800; color:#64748b; background:#f1f5f9; padding:2px 8px; border-radius:4px;">PRIORITY #${idx + 1}</span>
                <h2 style="margin:0; font-size:19px; color:#0f172a;">📍 ${escapeHtml(s.state)} Division</h2>
                <span class="badge ${badgeClass}" style="font-size:11px; font-weight:700;">${badgeText}</span>
              </div>
              <p style="margin-top:5px; font-size:13px; color:#475569;">
                Supervisor in charge: <strong>${escapeHtml(s.supervisor_name || 'Unassigned')}</strong> · Active Field Workers: <strong>${s.workers_count}</strong> · Changes Required Score: <strong style="color:${isCritical ? '#dc2626' : '#0f172a'}; font-size:14px;">${s.changes_required_score}</strong>
              </p>
            </div>
            <div style="display:flex; gap:8px; flex-wrap:wrap;">
              <button class="btn btn-outline btn-sm" data-filter-defects-state="${escapeHtml(s.state)}" style="font-weight:600;">Filter Defects (${s.open_defects}) →</button>
              <button class="btn btn-outline btn-sm" data-filter-insp-state="${escapeHtml(s.state)}" style="font-weight:600;">Filter Inspections (${s.inspections_count}) →</button>
              <button class="btn btn-quiet btn-sm" data-manage-team-state="${escapeHtml(s.state)}">Assign Personnel 👥</button>
            </div>
          </div>

          <div style="padding:16px 20px;">
            <div class="stat-grid" style="grid-template-columns:repeat(auto-fit, minmax(130px, 1fr)); gap:12px;">
              <div style="background:#f8fafc; border:1px solid #e2e8f0; border-radius:8px; padding:10px; text-align:center;">
                <small style="color:#64748b; font-size:10px; font-weight:700; letter-spacing:0.5px;">OPEN DEFECTS</small>
                <div style="font-size:22px; font-weight:800; color:${s.open_defects > 0 ? '#dc2626' : '#166534'};">${s.open_defects}</div>
              </div>
              <div style="background:#f8fafc; border:1px solid #e2e8f0; border-radius:8px; padding:10px; text-align:center;">
                <small style="color:#64748b; font-size:10px; font-weight:700; letter-spacing:0.5px;">CRITICAL HAZARDS</small>
                <div style="font-size:22px; font-weight:800; color:${s.urgent_hazards > 0 ? '#dc2626' : '#166534'};">${s.urgent_hazards}</div>
              </div>
              <div style="background:#f8fafc; border:1px solid #e2e8f0; border-radius:8px; padding:10px; text-align:center;">
                <small style="color:#64748b; font-size:10px; font-weight:700; letter-spacing:0.5px;">TOTAL CHECKS</small>
                <div style="font-size:22px; font-weight:800; color:#0f172a;">${s.inspections_count}</div>
              </div>
              <div style="background:#f8fafc; border:1px solid #e2e8f0; border-radius:8px; padding:10px; text-align:center;">
                <small style="color:#64748b; font-size:10px; font-weight:700; letter-spacing:0.5px;">CHECKS NEEDING ACTION</small>
                <div style="font-size:22px; font-weight:800; color:${s.inspections_attention > 0 ? '#b45309' : '#166534'};">${s.inspections_attention}</div>
              </div>
              <div style="background:#f8fafc; border:1px solid #e2e8f0; border-radius:8px; padding:10px; text-align:center;">
                <small style="color:#64748b; font-size:10px; font-weight:700; letter-spacing:0.5px;">REPAIRS IN PROGRESS</small>
                <div style="font-size:22px; font-weight:800; color:#2563eb;">${s.repairs_in_progress}</div>
              </div>
              <div style="background:#f8fafc; border:1px solid #e2e8f0; border-radius:8px; padding:10px; text-align:center;">
                <small style="color:#64748b; font-size:10px; font-weight:700; letter-spacing:0.5px;">RESOLVED FIXES</small>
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

async function loadAdminCenter() {
  try {
    const [auditData, usersData] = await Promise.all([
      api("/api/admin/audit-logs"), api("/api/admin/users")
    ]);
    adminAuditCache = auditData.logs || [];
    adminUsersCache = usersData.users || [];
    renderAdminAuditTimeline();
    renderAdminUsersTable();
  } catch (err) {
    showToast(err.message, true);
  }
}

function renderAdminAuditTimeline() {
  const container = $("#adminAuditTimeline");
  if (!container) return;
  const q = ($("#auditSearchInput")?.value || "").toLowerCase();
  const role = $("#auditRoleFilter")?.value || "";
  const type = $("#auditTypeFilter")?.value || "";

  const filtered = adminAuditCache.filter(l => {
    const textMatch = !q || `${l.user_name} ${l.summary} ${l.remarks || ''}`.toLowerCase().includes(q);
    const roleMatch = !role || l.user_role === role;
    const typeMatch = !type || l.event_type === type;
    return textMatch && roleMatch && typeMatch;
  });

  if (!filtered.length) {
    container.innerHTML = `<div class="table-empty">No matching audit logs found.</div>`;
    return;
  }

  container.innerHTML = filtered.map(log => {
    const roleClass = `role-${log.user_role}`;
    return `
      <div class="audit-event-card">
        <div class="audit-event-icon-col">
          <span class="audit-icon-badge ${roleClass}">${log.user_role === "admin" ? "⚙️" : (log.user_role === "supervisor" ? "🛡️" : "👷")}</span>
        </div>
        <div class="audit-event-body">
          <div class="audit-event-meta">
            <span class="audit-actor-pill ${roleClass}">${escapeHtml(log.user_name)} (${escapeHtml(log.user_role)})</span>
            <span class="audit-type-pill">${escapeHtml(log.event_type)}</span>
            <span class="audit-timestamp">${formatDate(log.timestamp)}</span>
          </div>
          <div class="audit-event-summary"><strong>${escapeHtml(log.summary)}</strong></div>
          ${log.remarks ? `<div class="audit-event-remarks">"${escapeHtml(log.remarks)}"</div>` : ''}
        </div>
      </div>
    `;
  }).join("");
}

function renderAdminUsersTable() {
  const tbody = $("#adminUsersTableBody");
  if (!tbody) return;
  if (!adminUsersCache.length) {
    tbody.innerHTML = `<tr><td colspan="10" class="table-empty">No user accounts found.</td></tr>`;
    return;
  }
  tbody.innerHTML = adminUsersCache.map(u => {
    const isSelf = currentUser && currentUser.id === u.id;
    return `
      <tr>
        <td><strong>${escapeHtml(u.name)}</strong> ${isSelf ? '<span style="color:#2563eb;font-weight:700;">(You)</span>' : ''}</td>
        <td>${escapeHtml(u.email)}</td>
        <td><span class="badge badge-${u.role}">${escapeHtml(u.role)}</span></td>
        <td>
          <select class="role-select-input" data-change-state-id="${u.id}">
            ${INDIAN_RAILWAY_STATES.map(st => `<option value="${st}" ${((!u.state && st === 'All States') || u.state === st) ? 'selected' : ''}>${st === 'All States' ? '🏛️ All States' : `📍 ${st}`}</option>`).join("")}
          </select>
        </td>
        <td>${u.inspections_count}</td>
        <td>${u.defects_count}</td>
        <td>${u.reviews_count}</td>
        <td><small>${u.last_active ? formatDate(u.last_active) : 'Never'}</small></td>
        <td>
          <select class="role-select-input" data-change-role-id="${u.id}" ${isSelf ? 'disabled' : ''}>
            <option value="worker" ${u.role === 'worker' ? 'selected' : ''}>Worker</option>
            <option value="supervisor" ${u.role === 'supervisor' ? 'selected' : ''}>Supervisor</option>
            <option value="admin" ${u.role === 'admin' ? 'selected' : ''}>Admin</option>
          </select>
        </td>
        <td>
          <button type="button" class="btn btn-quiet btn-sm" data-delete-user-id="${u.id}" ${isSelf ? 'disabled' : ''}>🗑 Delete</button>
        </td>
      </tr>
    `;
  }).join("");
}

async function loadSupervisorHub() {
  try {
    const data = await api("/api/supervisor/dashboard");
    $("#supStatWorkers").textContent = data.stats.totalWorkers;
    $("#supStatInspections").textContent = data.stats.totalInspections;
    $("#supStatOpenDefects").textContent = data.stats.openDefects;
    $("#supStatRepairs").textContent = data.stats.repairInProgress;

    const roster = await api("/api/supervisor/workers");
    $("#supWorkerRoster").innerHTML = roster.workers.map(w => `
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
    `).join("");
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
    const sMatch = !state || i.state === state;
    const stMatch = !status || i.status === status;
    return tMatch && sMatch && stMatch;
  });

  table.innerHTML = `<table class="data-table"><thead><tr><th>ID</th><th>Section</th><th>State</th><th>Inspector</th><th>Date & Time</th><th>Result</th><th>Notes</th></tr></thead><tbody>${
    rows.length ? rows.map(i => `<tr>
      <td>#IN-${i.id}</td>
      <td><strong>${escapeHtml(i.section_number)}</strong></td>
      <td>${escapeHtml(i.state || 'Rajasthan')}</td>
      <td>${escapeHtml(i.inspector_name)}</td>
      <td>${escapeHtml(i.inspection_date)} ${escapeHtml(i.inspection_time)}</td>
      <td>${badge(i.status)}</td>
      <td>${escapeHtml(i.notes || "—")}</td>
    </tr>`).join("") : '<tr><td colspan="7" class="table-empty">No inspections found.</td></tr>'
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

  table.innerHTML = `<table class="data-table"><thead><tr><th>ID</th><th>Section</th><th>State</th><th>Defect</th><th>Reported By</th><th>Severity</th><th>Status</th><th>Updated</th><th>Action</th></tr></thead><tbody>${
    rows.length ? rows.map(d => `<tr>
      <td>#DF-${d.id}</td>
      <td><strong>${escapeHtml(d.section_number)}</strong><br><small>${escapeHtml(d.kilometer_marker || '')}</small></td>
      <td><span class="badge" style="background:#eff6ff; color:#1d4ed8; font-size:11px;">📍 ${escapeHtml(d.state || 'Rajasthan')}</span></td>
      <td>${escapeHtml(d.defect_type)}</td>
      <td>${escapeHtml(d.reporter_name)}</td>
      <td>${badge(d.severity)}</td>
      <td>${badge(d.status)}</td>
      <td>${formatDate(d.updated_at || d.created_at)}</td>
      <td><button class="table-link" data-detail="${d.id}">Details</button></td>
    </tr>`).join("") : '<tr><td colspan="9" class="table-empty">No defects found.</td></tr>'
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
    L.marker([d.latitude, d.longitude]).addTo(networkMapInstance).bindPopup(`<strong>#DF-${d.id} · ${escapeHtml(d.defect_type)}</strong><br>${escapeHtml(d.section_number)}`);
  });
}

async function openDefectDetails(id) {
  try {
    const defect = defectsCache.find(d => d.id === Number(id));
    if (!defect) throw new Error("Defect not found.");
    const data = await api(`/api/defects/${id}/history`);
    const historyList = (data.history && data.history.length)
      ? data.history.map(h => `<li><strong>${escapeHtml(h.new_status)}</strong><small>${formatDate(h.created_at)} · ${escapeHtml(h.updated_by_name || 'System')}</small><p>${escapeHtml(h.remarks || "No remarks")}${h.old_status ? ` · Previous: ${escapeHtml(h.old_status)}` : ""}</p></li>`).join("")
      : "<li>No audit history recorded.</li>";

    const photoHtml = defect.photo_path
      ? `<img class="detail-photo" src="${escapeHtml(defect.photo_path)}" alt="Defect Photo" style="margin-top:12px; max-height:220px; border-radius:8px; display:block;">`
      : "";

    const locText = defect.location_name || defect.kilometer_marker || (defect.latitude != null ? `${defect.latitude}, ${defect.longitude}` : "Not specified");

    $("#dialogTitle").textContent = `Defect #DF-${defect.id}`;
    $("#dialogContent").innerHTML = `
      <div class="detail-grid">
        <div class="detail-field"><small>Track section</small><strong>${escapeHtml(defect.section_number)}</strong></div>
        <div class="detail-field"><small>Defect type</small><strong>${escapeHtml(defect.defect_type)}</strong></div>
        <div class="detail-field"><small>Severity</small><strong>${badge(defect.severity)}</strong></div>
        <div class="detail-field"><small>Current status</small><strong>${badge(defect.status)}</strong></div>
        <div class="detail-field"><small>Reported by</small><strong>${escapeHtml(defect.reporter_name)}</strong></div>
        <div class="detail-field"><small>Location</small><strong>${escapeHtml(locText)}</strong></div>
      </div>
      <div style="margin-top:14px;"><small>Description</small><p>${escapeHtml(defect.description)}</p>${photoHtml}</div>
      <form id="adminDefectStatusForm" class="form-stack" data-defect-id="${defect.id}" style="margin-top:18px; padding:16px; border:1px solid #dbe3ef; border-radius:10px; background:#f8fafc;">
        <h3 style="margin:0;">Change Defect Status</h3>
        <label for="adminDefectStatus">New status</label>
        <select id="adminDefectStatus" name="status" required>
          ${["Reported", "Under Inspection", "Repair in Progress", "Resolved"].map(status => `<option value="${status}" ${defect.status === status ? "selected" : ""}>${status}</option>`).join("")}
        </select>
        <label for="adminDefectRemarks">Remarks ${defect.status === "Resolved" ? "(required when resolving)" : "(optional unless resolving)"}</label>
        <textarea id="adminDefectRemarks" name="remarks" rows="3" maxlength="1000" placeholder="Describe the review, repair, or verification..."></textarea>
        <button type="submit" class="btn btn-primary" style="background:#c53e4a;">Update Status</button>
        <small class="label-hint">For Resolved, enter a repair/verification remark of at least 3 characters.</small>
      </form>
      <h3 style="margin-top:18px;">Audit History</h3>
      <ul class="history-list">${historyList}</ul>
    `;
    const dialog = $("#detailDialog");
    if (!dialog.open) dialog.showModal();
  } catch (err) {
    showToast(err.message, true);
  }
}

// Event Listeners
$$("[data-admin-tab-toggle]").forEach(btn => {
  btn.addEventListener("click", () => {
    const mode = btn.dataset.adminTabToggle;
    $$("[data-admin-tab-toggle]").forEach(b => b.classList.toggle("active", b === btn));
    $("#adminLoginForm")?.classList.toggle("hidden", mode !== "login");
    $("#adminRegisterForm")?.classList.toggle("hidden", mode !== "register");
  });
});

$("#fillDemoAdminBtn")?.addEventListener("click", () => {
  if ($("#adminLoginEmail")) $("#adminLoginEmail").value = "admin@railway.local";
  if ($("#adminLoginPassword")) $("#adminLoginPassword").value = "Admin@123";
  showToast("Filled demo administrator credentials.");
});

$("#adminLoginForm")?.addEventListener("submit", async e => {
  e.preventDefault();
  const form = new FormData(e.currentTarget);
  try {
    const data = await api("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(Object.fromEntries(form))
    });
    showToast("Administrator authenticated successfully.");
    showApp(data.user);
  } catch (err) {
    showToast(err.message, true);
  }
});

$("#adminRegisterForm")?.addEventListener("submit", async e => {
  e.preventDefault();
  const form = new FormData(e.currentTarget);
  try {
    const data = await api("/api/auth/register-admin", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(Object.fromEntries(form))
    });
    showToast("Master Administrator account created & authenticated!");
    showApp(data.user);
  } catch (err) {
    showToast(err.message, true);
  }
});

$("#logoutBtn")?.addEventListener("click", async () => {
  try { await api("/api/auth/logout", { method: "POST" }); } catch {}
  showAuth();
  showToast("Administrator signed out.");
});

$$("[data-page]").forEach(b => b.addEventListener("click", () => goToPage(b.dataset.page)));
$$("[data-go]").forEach(b => b.addEventListener("click", () => goToPage(b.dataset.go)));

$$("[data-admin-tab]").forEach(btn => {
  btn.addEventListener("click", () => {
    const tab = btn.dataset.adminTab;
    $$("[data-admin-tab]").forEach(b => b.classList.toggle("active", b === btn));
    $("#adminAuditTab")?.classList.toggle("hidden", tab !== "audit");
    $("#adminUsersTab")?.classList.toggle("hidden", tab !== "users");
    $("#adminCreateUserTab")?.classList.toggle("hidden", tab !== "create-user");
  });
});

document.addEventListener("change", async e => {
  const roleSelect = e.target.closest("[data-change-role-id]");
  if (roleSelect) {
    try {
      await api(`/api/admin/users/${roleSelect.dataset.changeRoleId}/role`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role: roleSelect.value })
      });
      showToast("User role updated.");
      loadAdminCenter();
    } catch (err) { showToast(err.message, true); }
  }
  const stateSelect = e.target.closest("[data-change-state-id]");
  if (stateSelect) {
    try {
      await api(`/api/admin/users/${stateSelect.dataset.changeStateId}/state`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ state: stateSelect.value })
      });
      showToast("State division updated.");
      loadAdminCenter();
    } catch (err) { showToast(err.message, true); }
  }
});

document.addEventListener("click", async e => {
  const delBtn = e.target.closest("[data-delete-user-id]");
  if (delBtn) {
    if (!confirm("Are you sure you want to delete this account?")) return;
    try {
      await api(`/api/admin/users/${delBtn.dataset.deleteUserId}`, { method: "DELETE" });
      showToast("Account deleted.");
      loadAdminCenter();
    } catch (err) { showToast(err.message, true); }
    return;
  }
  const detailBtn = e.target.closest("[data-detail]");
  if (detailBtn) {
    openDefectDetails(detailBtn.dataset.detail);
    return;
  }

  const filterDefectsState = e.target.closest("[data-filter-defects-state]");
  if (filterDefectsState) {
    const state = filterDefectsState.dataset.filterDefectsState;
    if ($("#defectStateFilter")) $("#defectStateFilter").value = state;
    goToPage("defects");
    return;
  }

  const filterInspState = e.target.closest("[data-filter-insp-state]");
  if (filterInspState) {
    const state = filterInspState.dataset.filterInspState;
    if ($("#inspectionStateFilter")) $("#inspectionStateFilter").value = state;
    goToPage("inspections");
    return;
  }

  const manageTeamState = e.target.closest("[data-manage-team-state]");
  if (manageTeamState) {
    goToPage("admin-center");
    $('[data-admin-tab="users"]')?.click();
    return;
  }

  const filterReg = e.target.closest("[data-inspect-region]");
  if (filterReg) {
    const sel = $("#adminDashboardStateFilter");
    if (sel) { sel.value = filterReg.dataset.inspectRegion; loadAdminDashboard(); }
    return;
  }
  const shortcut = e.target.closest("[data-admin-shortcut]");
  if (shortcut) {
    const target = shortcut.dataset.adminShortcut;
    if (target === "audit") { goToPage("admin-center"); $('[data-admin-tab="audit"]')?.click(); }
    if (target === "users") { goToPage("admin-center"); $('[data-admin-tab="users"]')?.click(); }
    if (target === "map") { goToPage("defects"); $('[data-defects-view="map"]')?.click(); }
    return;
  }
});

$("#dialogContent")?.addEventListener("submit", async e => {
  const form = e.target;
  if (!(form instanceof HTMLFormElement) || form.id !== "adminDefectStatusForm") return;
  e.preventDefault();
  const defectId = Number(form.dataset.defectId);
  const submitButton = form.querySelector('button[type="submit"]');
  if (submitButton) submitButton.disabled = true;
  try {
    const formData = new FormData(form);
    const result = await api(`/api/defects/${defectId}/status`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: formData.get("status"), remarks: formData.get("remarks") || "" })
    });
    const index = defectsCache.findIndex(d => d.id === defectId);
    if (index >= 0 && result.defect) defectsCache[index] = { ...defectsCache[index], ...result.defect };
    renderDefects();
    renderRecentDefects();
    showToast("Defect status updated successfully.");
    await openDefectDetails(defectId);
  } catch (err) {
    showToast(err.message, true);
  } finally {
    if (submitButton) submitButton.disabled = false;
  }
});

$("#closeDialog")?.addEventListener("click", () => $("#detailDialog")?.close());
$("#refreshAdminDashBtn")?.addEventListener("click", () => { loadAdminDashboard(); showToast("Refreshed Command Center."); });
$("#refreshAdminStatesBtn")?.addEventListener("click", () => { loadAdminStateMaintenance(); showToast("Refreshed State Analysis."); });
$("#adminDashboardStateFilter")?.addEventListener("change", loadAdminDashboard);

$("#inspectionSearch")?.addEventListener("input", renderInspections);
$("#inspectionStateFilter")?.addEventListener("change", renderInspections);
$("#inspectionStatusFilter")?.addEventListener("change", renderInspections);

$("#defectSearch")?.addEventListener("input", renderDefects);
$("#defectStateFilter")?.addEventListener("change", renderDefects);
$("#statusFilter")?.addEventListener("change", renderDefects);
$("#severityFilter")?.addEventListener("change", renderDefects);

// Sidebar handlers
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
    if (data.user && data.user.role === "admin") showApp(data.user);
    else showAuth();
  } catch {
    showAuth();
  }
})();
