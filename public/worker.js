const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];
let currentUser = null;
let inspectionsCache = [];
let defectsCache = [];
let toastTimer;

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
  const headers = { "x-portal-role": "worker", ...(options.headers || {}) };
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
  if (user.role !== "worker") {
    showToast("Access Denied: This portal is exclusively for Field Track Workers.", true);
    showAuth();
    return;
  }
  currentUser = user;
  $("#authView").classList.add("hidden");
  $("#appView").classList.remove("hidden");
  $("#userName").textContent = user.name;
  $("#userRole").textContent = "Railway Track Worker";
  $("#userAvatar").textContent = user.name.split(/\s+/).map(s => s[0]).slice(0, 2).join("").toUpperCase();
  $("#welcomeTitle").textContent = `Welcome back, ${user.name.split(" ")[0]}`;

  const userState = user.state || "Rajasthan";
  if ($("#workerStateBadge")) $("#workerStateBadge").textContent = `📍 ${userState} Division`;
  if ($("#userDivisionEyebrow")) $("#userDivisionEyebrow").textContent = `${userState.toUpperCase()} DIVISION • FIELD OPERATIONS`;
  if ($("#overviewDivisionText")) $("#overviewDivisionText").textContent = `${userState} Division`;
  if ($("#inspectionState")) $("#inspectionState").value = userState;
  if ($("#defectState")) $("#defectState").value = userState;
  if ($("#inspectionStateFilter")) $("#inspectionStateFilter").value = userState;
  if ($("#defectStateFilter")) $("#defectStateFilter").value = userState;

  dateTimeDefaults();
  goToPage("overview");
  loadAll().catch(err => console.warn(err));
}

function dateTimeDefaults() {
  const now = new Date();
  const date = now.getFullYear() + "-" + String(now.getMonth() + 1).padStart(2, "0") + "-" + String(now.getDate()).padStart(2, "0");
  const time = String(now.getHours()).padStart(2, "0") + ":" + String(now.getMinutes()).padStart(2, "0");
  const form = $("#inspectionForm");
  if (form && !form.elements.inspection_date.value) form.elements.inspection_date.value = date;
  if (form && !form.elements.inspection_time.value) form.elements.inspection_time.value = time;
}

function goToPage(page) {
  $$(".page").forEach(sec => sec.classList.toggle("hidden", sec.id !== `page-${page}`));
  $$(".nav-item").forEach(btn => btn.classList.toggle("active", btn.dataset.page === page));
  const labels = {
    overview: "Overview",
    "new-inspection": "New inspection",
    "new-defect": "Report a defect",
    inspections: "Inspections Register",
    defects: "Defect reports"
  };
  $("#breadcrumbPage").textContent = labels[page] || "Overview";
  closeSidebar(true);

  if (page === "overview") { renderRecentDefects(); renderRecentInspections(); }
  if (page === "inspections") renderInspections();
  if (page === "defects") renderDefects();
  if (page === "new-defect") populateInspectionOptions();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

async function loadAll() {
  const [dashboard, inspectionData, defectData] = await Promise.all([
    api("/api/dashboard"), api("/api/inspections"), api("/api/defects")
  ]);
  inspectionsCache = inspectionData.inspections || [];
  defectsCache = defectData.defects || [];
  
  $("#statInspections").textContent = dashboard.inspections.total;
  $("#statOpen").textContent = dashboard.defects.open;
  $("#statUrgent").textContent = dashboard.defects.urgent;
  $("#statResolved").textContent = dashboard.defects.resolved;
  $("#navOpenCount").textContent = dashboard.defects.open;

  renderRecentDefects();
  renderRecentInspections();
  populateInspectionOptions();
}

function renderRecentDefects() {
  const rows = defectsCache.slice(0, 5);
  $("#recentDefects").innerHTML = `<table class="data-table"><thead><tr><th>Section</th><th>Defect</th><th>Severity</th><th>Status</th><th>Action</th></tr></thead><tbody>${
    rows.length ? rows.map(d => `<tr>
      <td><strong>${escapeHtml(d.section_number)}</strong><br><small class="muted" style="color:#64748b;">${escapeHtml(d.kilometer_marker || '')}</small></td>
      <td>${escapeHtml(d.defect_type)}</td>
      <td>${badge(d.severity)}</td>
      <td>${badge(d.status)}</td>
      <td><button class="table-link" data-detail="${d.id}" style="font-weight:700;">View Details →</button></td>
    </tr>`).join("") : '<tr><td colspan="5" class="table-empty">No defect reports recorded yet in this division.</td></tr>'
  }</tbody></table>`;
}

function renderRecentInspections() {
  const rows = inspectionsCache.slice(0, 5);
  $("#recentInspections").innerHTML = `<table class="data-table"><thead><tr><th>Section</th><th>Date &amp; Time</th><th>Result</th><th>Notes</th></tr></thead><tbody>${
    rows.length ? rows.map(i => `<tr>
      <td><strong>${escapeHtml(i.section_number)}</strong></td>
      <td>${escapeHtml(i.inspection_date)} ${escapeHtml(i.inspection_time || '')}</td>
      <td>${badge(i.status)}</td>
      <td><span class="muted" style="color:#64748b;">${escapeHtml(i.notes || "—")}</span></td>
    </tr>`).join("") : '<tr><td colspan="4" class="table-empty">No inspections recorded yet in this division.</td></tr>'
  }</tbody></table>`;
}

function populateInspectionOptions() {
  const select = $("#inspectionLink");
  if (!select) return;
  const oldVal = select.value;
  select.innerHTML = `<option value="">No linked inspection</option>` + inspectionsCache.map(i =>
    `<option value="${i.id}">#IN-${i.id} · ${escapeHtml(i.section_number)} · ${escapeHtml(i.inspection_date)}</option>`
  ).join("");
  if (oldVal) select.value = oldVal;
}

function renderInspections() {
  const table = $("#inspectionTable");
  if (!table) return;
  const q = ($("#inspectionSearch")?.value || "").toLowerCase();
  const state = $("#inspectionStateFilter")?.value || "";
  const status = $("#inspectionStatusFilter")?.value || "";

  const rows = inspectionsCache.filter(i => {
    const tMatch = !q || `${i.section_number} ${i.notes || ''}`.toLowerCase().includes(q);
    const sMatch = !state || (i.state || "Rajasthan") === state;
    const stMatch = !status || i.status === status;
    return tMatch && sMatch && stMatch;
  });

  table.innerHTML = `<table class="data-table"><thead><tr><th>ID</th><th>Track Section</th><th>Date &amp; Time</th><th>Result</th><th>Notes</th></tr></thead><tbody>${
    rows.length ? rows.map(i => `<tr>
      <td>#IN-${i.id}</td>
      <td><strong>${escapeHtml(i.section_number)}</strong></td>
      <td>${escapeHtml(i.inspection_date)} ${escapeHtml(i.inspection_time || '')}</td>
      <td>${badge(i.status)}</td>
      <td>${escapeHtml(i.notes || "—")}</td>
    </tr>`).join("") : '<tr><td colspan="5" class="table-empty">No matching inspections found.</td></tr>'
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

  table.innerHTML = `<table class="data-table"><thead><tr><th>ID</th><th>Track Section</th><th>Defect</th><th>Severity</th><th>Status</th><th>Updated</th><th>Action</th></tr></thead><tbody>${
    rows.length ? rows.map(d => `<tr>
      <td>#DF-${d.id}</td>
      <td><strong>${escapeHtml(d.section_number)}</strong><br><small class="muted" style="color:#64748b;">${escapeHtml(d.kilometer_marker || '')}</small></td>
      <td>${escapeHtml(d.defect_type)}</td>
      <td>${badge(d.severity)}</td>
      <td>${badge(d.status)}</td>
      <td>${formatDate(d.updated_at || d.created_at)}</td>
      <td><button class="table-link" data-detail="${d.id}" style="font-weight:700;">View Details →</button></td>
    </tr>`).join("") : '<tr><td colspan="7" class="table-empty">No matching defects found.</td></tr>'
  }</tbody></table>`;
}

async function openDefectDetails(id) {
  try {
    const defect = defectsCache.find(d => d.id === Number(id));
    if (!defect) throw new Error("Defect not found.");
    const data = await api(`/api/defects/${id}/history`);
    $("#dialogTitle").textContent = `Defect #DF-${defect.id}`;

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
      <h3 style="margin-top:18px;">Status & Supervisor Remarks</h3>
      <ul class="history-list">${(data.history && data.history.length) ? data.history.map(h => `<li><strong>${escapeHtml(h.new_status)}</strong><small>${formatDate(h.created_at)} · ${escapeHtml(h.updated_by_name || 'System')}</small><p>${escapeHtml(h.remarks || "No remarks")}${h.old_status ? ` · Previous: ${escapeHtml(h.old_status)}` : ""}</p></li>`).join("") : "<li>No status history recorded.</li>"}</ul>
    `;

    const dialog = $("#detailDialog");
    if (!dialog.open) dialog.showModal();
  } catch (err) {
    showToast(err.message, true);
  }
}

// Form and Auth Listeners
$$("[data-worker-tab]").forEach(btn => {
  btn.addEventListener("click", () => {
    const mode = btn.dataset.workerTab;
    $$("[data-worker-tab]").forEach(b => b.classList.toggle("active", b === btn));
    $("#workerLoginForm")?.classList.toggle("hidden", mode !== "login");
    $("#workerRegisterForm")?.classList.toggle("hidden", mode !== "register");
  });
});

$("#fillDemoWorkerBtn")?.addEventListener("click", () => {
  if ($("#workerLoginEmail")) $("#workerLoginEmail").value = "worker@railway.local";
  if ($("#workerLoginPassword")) $("#workerLoginPassword").value = "Worker@123";
  showToast("Filled demo worker credentials.");
});

$("#workerLoginForm")?.addEventListener("submit", async e => {
  e.preventDefault();
  const form = new FormData(e.currentTarget);
  try {
    const data = await api("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(Object.fromEntries(form))
    });
    showToast("Signed in as Track Worker.");
    showApp(data.user);
  } catch (err) {
    showToast(err.message, true);
  }
});

$("#workerRegisterForm")?.addEventListener("submit", async e => {
  e.preventDefault();
  const form = new FormData(e.currentTarget);
  try {
    const data = await api("/api/auth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(Object.fromEntries(form))
    });
    showToast("Worker account created!");
    showApp(data.user);
  } catch (err) {
    showToast(err.message, true);
  }
});

$("#inspectionForm")?.addEventListener("submit", async e => {
  e.preventDefault();
  const formElement = e.currentTarget || $("#inspectionForm");
  const form = new FormData(formElement);
  try {
    await api("/api/inspections", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(Object.fromEntries(form))
    });
    if (formElement && typeof formElement.reset === "function") {
      formElement.reset();
    }
    dateTimeDefaults();
    showToast("Inspection logged successfully.");
    await loadAll();
    goToPage("overview");
  } catch (err) {
    showToast(err.message, true);
  }
});

$("#defectForm")?.addEventListener("submit", async e => {
  e.preventDefault();
  const formElement = e.currentTarget || $("#defectForm");
  const form = new FormData(formElement);
  try {
    await api("/api/defects", {
      method: "POST",
      body: form // Send multipart/form-data directly
    });
    if (formElement && typeof formElement.reset === "function") {
      formElement.reset();
    }
    showToast("Track defect reported successfully!");
    await loadAll();
    goToPage("overview");
  } catch (err) {
    showToast(err.message, true);
  }
});

$("#btnUseGps")?.addEventListener("click", () => {
  if (!navigator.geolocation) {
    showToast("Geolocation is not supported by your browser.", true);
    return;
  }
  navigator.geolocation.getCurrentPosition(
    pos => {
      $("#defectLat").value = pos.coords.latitude.toFixed(6);
      $("#defectLng").value = pos.coords.longitude.toFixed(6);
      showToast("Captured device GPS coordinates.");
    },
    err => showToast(`GPS error: ${err.message}`, true)
  );
});

$("#logoutBtn")?.addEventListener("click", async () => {
  try { await api("/api/auth/logout", { method: "POST" }); } catch {}
  showAuth();
  showToast("Worker signed out.");
});

$("#inspectionSearch")?.addEventListener("input", renderInspections);
$("#inspectionStateFilter")?.addEventListener("change", renderInspections);
$("#inspectionStatusFilter")?.addEventListener("change", renderInspections);

$("#defectSearch")?.addEventListener("input", renderDefects);
$("#defectStateFilter")?.addEventListener("change", renderDefects);
$("#statusFilter")?.addEventListener("change", renderDefects);
$("#severityFilter")?.addEventListener("change", renderDefects);

$$("[data-page]").forEach(b => b.addEventListener("click", () => goToPage(b.dataset.page)));
$$("[data-go]").forEach(b => b.addEventListener("click", () => goToPage(b.dataset.go)));

document.addEventListener("click", e => {
  const detailBtn = e.target.closest("[data-detail]");
  if (detailBtn) openDefectDetails(detailBtn.dataset.detail);
});

$("#closeDialog")?.addEventListener("click", () => $("#detailDialog")?.close());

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


// Startup check
(async function init() {
  try {
    const data = await api("/api/auth/me");
    if (data.user && data.user.role === "worker") showApp(data.user);
    else showAuth();
  } catch {
    showAuth();
  }
})();
