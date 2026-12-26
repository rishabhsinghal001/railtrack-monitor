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
  toast.textContent = message;
  toast.className = `toast show${error ? " error" : ""}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.className = "toast", 3500);
}
async function api(url, options = {}) {
  const headers = { "x-portal-role": "unified", ...(options.headers || {}) };
  const response = await fetch(url, { credentials: "same-origin", ...options, headers });
  const data = response.headers.get("content-type")?.includes("application/json")
    ? await response.json() : {};
  if (!response.ok) {
    if (response.status === 401 && url !== "/api/auth/login" && url !== "/api/auth/me") {
      showAuth();
    }
    throw new Error(data.error || `Request failed (${response.status})`);
  }
  return data;
}
function setAuthTab(tab) {
  $$(".auth-tab").forEach(button => button.classList.toggle("active", button.dataset.authTab === tab));
  $("#loginForm").classList.toggle("hidden", tab !== "login");
  $("#registerForm").classList.toggle("hidden", tab !== "register");
}
function showAuth() {
  currentUser = null;
  $("#authView").classList.remove("hidden");
  $("#appView").classList.add("hidden");
  setAuthTab("login");
}
function showApp(user) {
  currentUser = user;
  $("#authView").classList.add("hidden");
  $("#appView").classList.remove("hidden");
  $("#userName").textContent = user.name;
  $("#userRole").textContent = user.role === "admin" ? "Master Administrator" : (user.role === "supervisor" ? "Supervisor" : "Railway worker");
  $("#userAvatar").textContent = user.name.split(/\s+/).map(s => s[0]).slice(0, 2).join("").toUpperCase();
  $("#welcomeTitle").textContent = `Welcome back, ${user.name.split(" ")[0]}`;
  const supervisor = user.role === "supervisor" || user.role === "admin";
  $$('[data-page="new-inspection"], [data-page="new-defect"]').forEach(el => el.classList.toggle("hidden", false));
  $("#sidebar").classList.remove("open");
  goToPage("overview");
  loadAll().catch(err => showToast(err.message, true));
}
function goToPage(page) {
  $$(".page").forEach(section => section.classList.toggle("hidden", section.id !== `page-${page}`));
  $$(".nav-item").forEach(button => button.classList.toggle("active", button.dataset.page === page));
  const labels = { overview: "Overview", inspections: "Inspections", defects: "Defect reports", "new-inspection": "New inspection", "new-defect": "Report a defect" };
  $("#breadcrumbPage").textContent = labels[page] || "Overview";
  $("#sidebar").classList.remove("open");
  if (page === "inspections") renderInspections();
  if (page === "defects") renderDefects();
  if (page === "new-defect") populateInspectionOptions();
  window.scrollTo({ top: 0, behavior: "smooth" });
}
async function loadAll() {
  const [dashboard, inspectionData, defectData] = await Promise.all([
    api("/api/dashboard"), api("/api/inspections"), api("/api/defects")
  ]);
  inspectionsCache = inspectionData.inspections;
  defectsCache = defectData.defects;
  $("#statInspections").textContent = dashboard.inspections.total;
  $("#statOpen").textContent = dashboard.defects.open;
  $("#statUrgent").textContent = dashboard.defects.urgent;
  $("#statResolved").textContent = dashboard.defects.resolved;
  $("#navOpenCount").textContent = dashboard.defects.open;
  renderRecentDefects();
  renderRecentInspections();
  renderInspections();
  renderDefects();
  populateInspectionOptions();
}
function emptyRow(columns, text) {
  return `<tr><td colspan="${columns}" class="table-empty">${escapeHtml(text)}</td></tr>`;
}
function renderRecentDefects() {
  const rows = defectsCache.slice(0, 5);
  $("#recentDefects").innerHTML = `<table class="data-table"><thead><tr><th>Track section</th><th>Defect</th><th>Severity</th><th>Status</th><th></th></tr></thead><tbody>${
    rows.length ? rows.map(d => `<tr><td>${escapeHtml(d.section_number)}</td><td>${escapeHtml(d.defect_type)}</td><td>${badge(d.severity)}</td><td>${badge(d.status)}</td><td><button class="table-link" data-detail="${d.id}">View</button></td></tr>`).join("") : emptyRow(5, "No defect reports yet. Create a report to get started.")
  }</tbody></table>`;
}
function renderRecentInspections() {
  const rows = inspectionsCache.slice(0, 5);
  $("#recentInspections").innerHTML = `<table class="data-table"><thead><tr><th>Section</th><th>Inspector</th><th>Date</th><th>Result</th></tr></thead><tbody>${
    rows.length ? rows.map(i => `<tr><td>${escapeHtml(i.section_number)}</td><td>${escapeHtml(i.inspector_name)}</td><td>${escapeHtml(i.inspection_date)}</td><td>${badge(i.status)}</td></tr>`).join("") : emptyRow(4, "No inspections recorded yet.")
  }</tbody></table>`;
}
function renderInspections() {
  if (!$("#inspectionTable")) return;
  const query = ($("#inspectionSearch")?.value || "").toLowerCase();
  const rows = inspectionsCache.filter(i => `${i.section_number} ${i.inspector_name} ${i.status}`.toLowerCase().includes(query));
  $("#inspectionTable").innerHTML = `<table class="data-table"><thead><tr><th>Inspection ID</th><th>Track section</th><th>Inspector</th><th>Date & time</th><th>Result</th><th>Notes</th></tr></thead><tbody>${
    rows.length ? rows.map(i => `<tr><td>#IN-${i.id}</td><td>${escapeHtml(i.section_number)}</td><td>${escapeHtml(i.inspector_name)}</td><td>${escapeHtml(i.inspection_date)}<br><small>${escapeHtml(i.inspection_time)}</small></td><td>${badge(i.status)}</td><td>${escapeHtml(i.notes || "—")}</td></tr>`).join("") : emptyRow(6, "No matching inspections found.")
  }</tbody></table>`;
}
function renderDefects() {
  if (!$("#defectTable")) return;
  const query = ($("#defectSearch")?.value || "").toLowerCase();
  const status = $("#statusFilter")?.value || "";
  const severity = $("#severityFilter")?.value || "";
  const rows = defectsCache.filter(d =>
    `${d.section_number} ${d.defect_type} ${d.reporter_name} ${d.description} ${d.kilometer_marker}`.toLowerCase().includes(query) &&
    (!status || d.status === status) && (!severity || d.severity === severity)
  );
  $("#defectTable").innerHTML = `<table class="data-table"><thead><tr><th>Report ID</th><th>Section / KM</th><th>Defect</th><th>Reported by</th><th>Severity</th><th>Status</th><th>Updated</th><th></th></tr></thead><tbody>${
    rows.length ? rows.map(d => `<tr><td>#DF-${d.id}</td><td>${escapeHtml(d.section_number)}<br><small>${escapeHtml(d.kilometer_marker || "KM not added")}</small></td><td>${escapeHtml(d.defect_type)}</td><td>${escapeHtml(d.reporter_name)}</td><td>${badge(d.severity)}</td><td>${badge(d.status)}</td><td>${escapeHtml(formatDate(d.updated_at))}</td><td><button class="table-link" data-detail="${d.id}">Details</button></td></tr>`).join("") : emptyRow(8, "No matching defect reports found.")
  }</tbody></table>`;
}
function populateInspectionOptions() {
  const select = $("#inspectionLink");
  if (!select) return;
  const old = select.value;
  select.innerHTML = `<option value="">No linked inspection</option>` + inspectionsCache.map(i =>
    `<option value="${i.id}">#IN-${i.id} · ${escapeHtml(i.section_number)} · ${escapeHtml(i.inspection_date)}</option>`
  ).join("");
  if ([...select.options].some(o => o.value === old)) select.value = old;
}
async function refreshAfterWrite(message) {
  await loadAll();
  showToast(message);
  goToPage("overview");
}
function dateTimeDefaults() {
  const now = new Date();
  const date = now.getFullYear() + "-" + String(now.getMonth() + 1).padStart(2, "0") + "-" + String(now.getDate()).padStart(2, "0");
  const time = String(now.getHours()).padStart(2, "0") + ":" + String(now.getMinutes()).padStart(2, "0");
  const form = $("#inspectionForm");
  if (form && !form.elements.inspection_date.value) form.elements.inspection_date.value = date;
  if (form && !form.elements.inspection_time.value) form.elements.inspection_time.value = time;
}
async function openDefectDetails(id) {
  try {
    const defect = defectsCache.find(d => d.id === Number(id));
    if (!defect) throw new Error("Defect not found. Refresh the page and try again.");
    const data = await api(`/api/defects/${id}/history`);
    $("#dialogTitle").textContent = `Defect #DF-${defect.id}`;
    const gps = defect.latitude != null && defect.longitude != null
      ? `<a href="https://www.google.com/maps?q=${encodeURIComponent(defect.latitude + "," + defect.longitude)}" target="_blank" rel="noopener noreferrer">${escapeHtml(defect.latitude)}, ${escapeHtml(defect.longitude)} ↗</a>`
      : "Not captured";
    const photo = defect.photo_path ? `<img class="detail-photo" src="${escapeHtml(defect.photo_path)}" alt="Uploaded defect photo">` : `<p class="muted">No photo attached.</p>`;
    const statusEditor = currentUser.role === "supervisor" ? `
      <form id="statusUpdateForm" class="status-editor" data-defect-id="${defect.id}">
        <select name="status" aria-label="New defect status" required>
          ${["Reported","Under Inspection","Repair in Progress","Resolved"].map(s => `<option ${s === defect.status ? "selected" : ""}>${s}</option>`).join("")}
        </select>
        <input name="remarks" placeholder="${defect.status === "Resolved" ? "Verification / repair remarks required" : "Add an update or remark"}" maxlength="1000">
        <button class="btn btn-primary" type="submit">Update status</button>
      </form>` : "";
    $("#dialogContent").innerHTML = `
      <div class="detail-grid">
        <div class="detail-field"><small>Track section</small><strong>${escapeHtml(defect.section_number)}</strong></div>
        <div class="detail-field"><small>Kilometer marker</small><strong>${escapeHtml(defect.kilometer_marker || "Not provided")}</strong></div>
        <div class="detail-field"><small>Defect type</small><strong>${escapeHtml(defect.defect_type)}</strong></div>
        <div class="detail-field"><small>Severity</small><strong>${badge(defect.severity)}</strong></div>
        <div class="detail-field"><small>Current status</small><strong>${badge(defect.status)}</strong></div>
        <div class="detail-field"><small>Reported by</small><strong>${escapeHtml(defect.reporter_name)}</strong></div>
        <div class="detail-field"><small>Reported</small><strong>${escapeHtml(formatDate(defect.created_at))}</strong></div>
        <div class="detail-field"><small>GPS location</small><strong>${gps}</strong></div>
      </div>
      <div style="margin-top:18px"><div class="detail-field"><small>Description</small><div class="detail-description">${escapeHtml(defect.description)}</div></div>${photo}</div>
      <h3 style="margin-top:22px">Status history</h3>
      <ul class="history-list">${data.history.length ? data.history.map(h => `<li><strong>${escapeHtml(h.new_status)}</strong><small>${escapeHtml(formatDate(h.created_at))} · ${escapeHtml(h.updated_by_name)}</small><p>${escapeHtml(h.remarks || "No remarks")}${h.old_status ? ` · Previous: ${escapeHtml(h.old_status)}` : ""}</p></li>`).join("") : "<li>No history recorded.</li>"}</ul>
      ${statusEditor}`;
    const dialog = $("#detailDialog");
    if (!dialog.open) dialog.showModal();
  } catch (err) { showToast(err.message, true); }
}

$$(".auth-tab").forEach(button => button.addEventListener("click", () => setAuthTab(button.dataset.authTab)));
$("#fillDemoWorkerBtn")?.addEventListener("click", () => {
  const form = $("#loginForm");
  if (form) { form.elements.email.value = "worker@railway.local"; form.elements.password.value = "Worker@123"; }
  showToast("Filled demo worker credentials.");
});
$("#fillDemoSupBtn")?.addEventListener("click", () => {
  const form = $("#loginForm");
  if (form) { form.elements.email.value = "supervisor@railway.local"; form.elements.password.value = "Supervisor@123"; }
  showToast("Filled demo supervisor credentials.");
});
$("#fillDemoAdminBtn")?.addEventListener("click", () => {
  const form = $("#loginForm");
  if (form) { form.elements.email.value = "admin@railway.local"; form.elements.password.value = "Admin@123"; }
  showToast("Filled demo administrator credentials.");
});
$("#loginForm").addEventListener("submit", async event => {
  event.preventDefault();
  const formElement = event.currentTarget;
  const button = event.submitter;
  button.disabled = true;
  try {
    const form = new FormData(formElement);
    const data = await api("/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(Object.fromEntries(form)) });
    formElement.reset();
    showApp(data.user);
    showToast("Signed in successfully.");
  } catch (err) { showToast(err.message, true); }
  finally { button.disabled = false; }
});
$("#registerForm").addEventListener("submit", async event => {
  event.preventDefault();
  const formElement = event.currentTarget;
  const button = event.submitter;
  button.disabled = true;
  try {
    const form = new FormData(formElement);
    const data = await api("/api/auth/register", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(Object.fromEntries(form)) });
    formElement.reset();
    showApp(data.user);
    showToast("Worker account created.");
  } catch (err) { showToast(err.message, true); }
  finally { button.disabled = false; }
});
$("#logoutBtn").addEventListener("click", async () => {
  try { await api("/api/auth/logout", { method: "POST" }); } catch {}
  showAuth();
  showToast("You have signed out.");
});
$$("[data-page]").forEach(button => button.addEventListener("click", () => goToPage(button.dataset.page)));
$$("[data-go]").forEach(button => button.addEventListener("click", () => goToPage(button.dataset.go)));
$("#mobileMenu").addEventListener("click", () => $("#sidebar").classList.toggle("open"));
$("#inspectionSearch").addEventListener("input", renderInspections);
["defectSearch","statusFilter","severityFilter"].forEach(id => $("#" + id).addEventListener("input", renderDefects));
$("#inspectionForm").addEventListener("submit", async event => {
  event.preventDefault();
  const formElement = event.currentTarget;
  const button = event.submitter;
  button.disabled = true;
  const form = Object.fromEntries(new FormData(formElement));
  try {
    await api("/api/inspections", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(form) });
    formElement.reset();
    dateTimeDefaults();
    await refreshAfterWrite("Inspection saved successfully.");
  } catch (err) { showToast(err.message, true); }
  finally { button.disabled = false; }
});
$("#defectForm").addEventListener("submit", async event => {
  event.preventDefault();
  const formElement = event.currentTarget;
  const button = event.submitter;
  button.disabled = true;
  const form = new FormData(formElement);
  if (!form.get("inspection_id")) form.delete("inspection_id");
  try {
    await api("/api/defects", { method: "POST", body: form });
    formElement.reset();
    $("#latitude").value = "";
    $("#longitude").value = "";
    $("#gpsStatus").textContent = "No location captured. Browser permission is required to use GPS.";
    await refreshAfterWrite("Defect report submitted successfully.");
  } catch (err) { showToast(err.message, true); }
  finally { button.disabled = false; }
});
$("#captureGps").addEventListener("click", () => {
  if (!navigator.geolocation) {
    $("#gpsStatus").textContent = "Geolocation is not supported by this browser.";
    showToast("This browser does not support GPS location.", true);
    return;
  }
  $("#gpsStatus").textContent = "Requesting location permission…";
  navigator.geolocation.getCurrentPosition(position => {
    $("#latitude").value = position.coords.latitude;
    $("#longitude").value = position.coords.longitude;
    $("#gpsStatus").textContent = `Location captured (approx. accuracy: ${Math.round(position.coords.accuracy)} m).`;
    showToast("GPS coordinates captured.");
  }, error => {
    const messages = { 1: "Location permission was denied.", 2: "Location is currently unavailable.", 3: "Location request timed out." };
    $("#gpsStatus").textContent = messages[error.code] || "Could not capture location.";
    showToast($("#gpsStatus").textContent, true);
  }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 });
});
$("#closeDialog").addEventListener("click", () => $("#detailDialog").close());
$("#detailDialog").addEventListener("click", event => {
  if (event.target === $("#detailDialog")) $("#detailDialog").close();
});
document.addEventListener("click", event => {
  const detailButton = event.target.closest("[data-detail]");
  if (detailButton) openDefectDetails(detailButton.dataset.detail);
});
$("#dialogContent").addEventListener("submit", async event => {
  if (event.target.id !== "statusUpdateForm") return;
  event.preventDefault();
  const formEl = event.target;
  const id = formEl.dataset.defectId;
  const button = formEl.querySelector("button");
  button.disabled = true;
  const form = Object.fromEntries(new FormData(formEl));
  try {
    await api(`/api/defects/${id}/status`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(form) });
    $("#detailDialog").close();
    await loadAll();
    showToast("Defect status updated and history saved.");
    await openDefectDetails(id);
  } catch (err) { showToast(err.message, true); }
  finally { button.disabled = false; }
});

(async function init() {
  dateTimeDefaults();
  try {
    const data = await api("/api/auth/me");
    if (data.user) showApp(data.user);
    else showAuth();
  } catch { showAuth(); }
})();
