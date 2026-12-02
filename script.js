// ===== DATA: the single source of all incident information on the page =====
// `incidents` is loaded from localStorage on start and saved again after every change.
// The dashboard, Incident Monitoring, Dispatch Board and Reports are all drawn from it.
var STORAGE_KEY = "fireStationIncidents.v1";
var STATUS_ACTIVE = "Active";
var STATUS_PENDING = "Pending";
var STATUS_CLOSED = "Closed";

var incidents = [];

var resources = [
  { id: "FE-01", type: "Fire Engine", name: "Pump Engine 1", crew: "Crew A", maintenance: false },
  { id: "FE-02", type: "Fire Engine", name: "Pump Engine 2", crew: "Crew F", maintenance: false },
  { id: "WT-02", type: "Water Tender", name: "Tanker 2", crew: "Crew B", maintenance: false },
  { id: "RV-01", type: "Rescue Vehicle", name: "Heavy Rescue 1", crew: "Crew C", maintenance: false },
  { id: "AM-03", type: "Ambulance", name: "Medic Unit 3", crew: "Paramedics D", maintenance: false },
  { id: "LT-01", type: "Ladder Truck", name: "Aerial Ladder 1", crew: "Crew E", maintenance: true }
];

var symbols = { critical: "\u2717", high: "\u25B2", medium: "\u25C6", low: "\u25BD" };
var statusSymbols = { Active: "\u25CF", Pending: "\u25D4", Closed: "\u2713" };
var DUPLICATE_WINDOW_MS = 10000; // an identical report inside this window is treated as a repeat
var pendingCloseId = "";

// ===== HELPER FUNCTIONS =====
// Stops text typed by the user from being treated as HTML
function safe(text) {
  var box = document.createElement("div");
  box.textContent = text;
  return box.innerHTML;
}

function pad(n) {
  if (n < 10) {
    return "0" + n;
  }
  return "" + n;
}

function setNow() {
  var now = new Date();
  document.getElementById("report-date").value = now.getFullYear() + "-" + pad(now.getMonth() + 1) + "-" + pad(now.getDate());
  document.getElementById("report-time").value = pad(now.getHours()) + ":" + pad(now.getMinutes());
}

// Inline message next to the form (empty text hides it)
function showMessage(text) {
  var message = document.getElementById("form-message");
  message.className = text === "" ? "" : "notice";
  message.textContent = text;
}

// Pop-up notification ("success" or "error")
function notify(text, type) {
  var area = document.getElementById("toast-area");
  var toast = document.createElement("p");
  toast.className = "toast toast-" + type;
  if (type === "error") { toast.setAttribute("role", "alert"); }
  toast.textContent = (type === "error" ? "\u26A0 " : "\u2713 ") + text;
  toast.title = "Click to dismiss";
  function remove() {
    if (toast.parentNode) { toast.parentNode.removeChild(toast); }
  }
  toast.addEventListener("click", remove);
  area.appendChild(toast);
  while (area.children.length > 3) { area.removeChild(area.firstChild); }
  setTimeout(remove, type === "error" ? 7000 : 4500);
}

function capital(word) {
  return word.charAt(0).toUpperCase() + word.slice(1);
}

function showTime(iso) {
  var date = new Date(iso);
  if (isNaN(date.getTime())) { return "Unknown"; }
  return date.toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

// "2026-11-27" style key in the local time zone, used for "Today's Incidents"
function dayKey(date) {
  return date.getFullYear() + "-" + pad(date.getMonth() + 1) + "-" + pad(date.getDate());
}

function findIncident(id) {
  for (var i = 0; i < incidents.length; i++) {
    if (incidents[i].id === id) { return incidents[i]; }
  }
  return null;
}

function isKnownVehicle(id) {
  for (var i = 0; i < resources.length; i++) {
    if (resources[i].id === id) { return true; }
  }
  return false;
}

// Returns the ID of the open (not closed) incident a vehicle is working on ("" if none)
function assignedIncident(vehicleId) {
  for (var i = 0; i < incidents.length; i++) {
    if (incidents[i].status !== STATUS_CLOSED && incidents[i].vehicles.indexOf(vehicleId) !== -1) {
      return incidents[i].id;
    }
  }
  return "";
}

function isAvailable(resource) {
  return !resource.maintenance && assignedIncident(resource.id) === "";
}

function vehicleText(inc) {
  if (inc.vehicles.length === 0) {
    return "None assigned";
  }
  return inc.vehicles.join(", ");
}

function resourceText(inc) {
  var text = vehicleText(inc);
  if (inc.equipment !== "") {
    text = text + ", " + inc.equipment;
  }
  return text;
}

// Status shown as a symbol plus a word, so it never depends on colour alone
function statusBadge(inc) {
  return '<span class="status status-' + inc.status.toLowerCase() + '">' + statusSymbols[inc.status] + " " + inc.status + "</span>";
}

function dispatchStatus(inc) {
  if (inc.status === STATUS_CLOSED) { return "Closed"; }
  if (inc.status === STATUS_PENDING) { return "Pending"; }
  if (inc.vehicles.length > 0) { return "Dispatch simulated"; }
  return "Awaiting dispatch";
}

// ===== SAVING AND LOADING =====
// Checks one saved record and fills in anything missing. Returns null if it cannot be used.
function cleanIncident(rec) {
  if (!rec || typeof rec !== "object") { return null; }
  if (typeof rec.id !== "string" || !/^INC-\d+$/.test(rec.id)) { return null; }
  if (typeof rec.type !== "string" || rec.type === "") { return null; }
  if (rec.status !== STATUS_ACTIVE && rec.status !== STATUS_PENDING && rec.status !== STATUS_CLOSED) { return null; }

  var vehicles = [];
  if (Array.isArray(rec.vehicles)) {
    for (var i = 0; i < rec.vehicles.length; i++) {
      if (isKnownVehicle(rec.vehicles[i]) && vehicles.indexOf(rec.vehicles[i]) === -1) {
        vehicles.push(rec.vehicles[i]);
      }
    }
  }
  function text(value) { return typeof value === "string" ? value : ""; }
  var time = text(rec.time);
  var createdAt = text(rec.createdAt);
  if (isNaN(new Date(createdAt).getTime())) { createdAt = isNaN(new Date(time).getTime()) ? new Date(0).toISOString() : new Date(time).toISOString(); }

  return {
    id: rec.id,
    type: rec.type,
    location: text(rec.location),
    time: time,
    priority: symbols.hasOwnProperty(rec.priority) ? rec.priority : "low",
    status: rec.status,
    vehicles: vehicles,
    equipment: text(rec.equipment),
    team: text(rec.team),
    description: text(rec.description),
    createdAt: createdAt,
    closedAt: rec.status === STATUS_CLOSED ? text(rec.closedAt) : ""
  };
}

// Reads the saved list. Returns { ok: true, list: [...] } or { ok: false } if storage cannot be read.
function readStorage() {
  var raw = null;
  try {
    raw = window.localStorage.getItem(STORAGE_KEY);
  } catch (error) {
    return { ok: false };
  }
  if (raw === null) { return { ok: true, list: [] }; }
  try {
    var parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) { throw new Error("not a list"); }
    var list = [], seen = {};
    for (var i = 0; i < parsed.length; i++) {
      var rec = cleanIncident(parsed[i]);
      if (rec !== null && !seen[rec.id]) {
        seen[rec.id] = true;
        list.push(rec);
      }
    }
    return { ok: true, list: list };
  } catch (error) {
    // Keep a copy of unreadable data instead of silently losing it
    try { window.localStorage.setItem(STORAGE_KEY + ".unreadable", raw); } catch (ignored) {}
    return { ok: false };
  }
}

// Reloads the in-memory list from storage so several tabs never overwrite each other.
function syncFromStorage() {
  var result = readStorage();
  if (result.ok) { incidents = result.list; }
  return result.ok;
}

// Saves a new list. The in-memory list only changes if the save worked.
function persist(newList) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(newList));
  } catch (error) {
    return false;
  }
  incidents = newList;
  return true;
}

// Next ID is one more than the highest saved number, so IDs are never reused
function nextIncidentId() {
  var highest = 1000;
  for (var i = 0; i < incidents.length; i++) {
    var number = parseInt(incidents[i].id.slice(4), 10);
    if (number > highest) { highest = number; }
  }
  return "INC-" + (highest + 1);
}

// ===== DASHBOARD STATISTICS (one function, one source of truth) =====
function computeStats() {
  var stats = { total: incidents.length, active: 0, pending: 0, closed: 0, today: 0, engines: 0, teams: 0 };
  var todayKey = dayKey(new Date());
  for (var i = 0; i < incidents.length; i++) {
    var inc = incidents[i];
    if (inc.status === STATUS_ACTIVE) { stats.active++; }
    if (inc.status === STATUS_PENDING) { stats.pending++; }
    if (inc.status === STATUS_CLOSED) { stats.closed++; }
    if (dayKey(new Date(inc.createdAt)) === todayKey) { stats.today++; }
  }
  for (var j = 0; j < resources.length; j++) {
    if (isAvailable(resources[j])) {
      stats.teams++;
      if (resources[j].type === "Fire Engine") { stats.engines++; }
    }
  }
  return stats;
}

// ===== SHOWING THE DATA ON THE PAGE =====
function renderDashboard() {
  var stats = computeStats();
  document.getElementById("count-total").textContent = stats.total;
  document.getElementById("count-active").textContent = stats.active;
  document.getElementById("count-pending").textContent = stats.pending;
  document.getElementById("count-closed").textContent = stats.closed;
  document.getElementById("count-today").textContent = stats.today;
  document.getElementById("count-engines").textContent = stats.engines;
  document.getElementById("count-teams").textContent = stats.teams;
}

function actionButtons(inc) {
  var id = safe(inc.id);
  var html = "";
  if (inc.status === STATUS_PENDING) {
    html += '<button type="button" class="btn-secondary" data-action="start" data-id="' + id + '" aria-label="Start handling incident ' + id + '">Start handling</button>';
  }
  if (inc.status !== STATUS_CLOSED) {
    html += '<button type="button" class="btn-close" data-action="close" data-id="' + id + '" aria-label="Close case ' + id + '">Close Case</button>';
  }
  if (html === "") { return ""; }
  return '<div class="incident-actions">' + html + "</div>";
}

function renderIncidents() {
  var html = "";
  for (var i = 0; i < incidents.length; i++) {
    var inc = incidents[i];
    var closedRow = "";
    if (inc.status === STATUS_CLOSED && inc.closedAt !== "") {
      closedRow = '<dt>Closed</dt><dd><time datetime="' + safe(inc.closedAt) + '">' + showTime(inc.closedAt) + "</time></dd>";
    }
    html += '<article id="' + inc.id.toLowerCase() + '"' + (inc.status === STATUS_CLOSED ? ' class="is-closed"' : "") + ">" +
      "<h3>" + safe(inc.type) + "</h3><dl>" +
      "<dt>Incident ID</dt><dd>" + safe(inc.id) + "</dd>" +
      "<dt>Location</dt><dd>" + safe(inc.location) + "</dd>" +
      '<dt>Reported</dt><dd><time datetime="' + safe(inc.time) + '">' + showTime(inc.time) + "</time></dd>" +
      '<dt>Priority</dt><dd class="' + inc.priority + '">' + symbols[inc.priority] + " " + capital(inc.priority) + "</dd>" +
      "<dt>Status</dt><dd>" + statusBadge(inc) + "</dd>" +
      closedRow +
      "<dt>Resources</dt><dd>" + safe(resourceText(inc)) + "</dd>" +
      "</dl><p>" + safe(inc.description) + "</p>" + actionButtons(inc) + "</article>";
  }
  if (html === "") {
    html = '<p class="empty-state"><strong>No incidents registered yet.</strong> Reported cases appear here as soon as you submit the <a href="#report-form">Incident Reporting Form</a>.</p>';
  }
  document.getElementById("incident-list").innerHTML = html;
}

function renderResources() {
  var html = "";
  for (var i = 0; i < resources.length; i++) {
    var r = resources[i];
    var css = "available", label = "\u2713 Available", where = "None";
    if (r.maintenance) {
      css = "maintenance"; label = "\u26A0 Under Maintenance"; where = "Workshop";
    } else if (assignedIncident(r.id) !== "") {
      css = "assigned"; label = "\u27A4 Assigned"; where = assignedIncident(r.id);
    }
    html += '<tr><th scope="row">' + r.id + "</th><td>" + r.type + "</td><td>" + r.name + "</td><td>" + r.crew +
      '</td><td class="' + css + '">' + label + "</td><td>" + where + "</td></tr>";
  }
  document.getElementById("resource-rows").innerHTML = html;
}

function renderDispatch() {
  var html = "";
  for (var i = 0; i < incidents.length; i++) {
    var inc = incidents[i];
    var equipment = inc.equipment;
    var team = inc.team;
    if (equipment === "") { equipment = "None"; }
    if (team === "") { team = "Not assigned"; }
    html += '<tr><th scope="row">' + safe(inc.id) + "</th><td>" + safe(inc.type) + ", " + capital(inc.priority) + "</td><td>" +
      vehicleText(inc) + "</td><td>" + safe(equipment) + "</td><td>" + safe(team) + "</td><td>" + dispatchStatus(inc) +
      '</td><td><a href="#' + inc.id.toLowerCase() + '">View incident</a></td></tr>';
  }
  if (html === "") {
    html = '<tr><td colspan="7">No dispatch records yet.</td></tr>';
  }
  document.getElementById("dispatch-rows").innerHTML = html;
}

function renderReports() {
  var html = "";
  for (var i = 0; i < incidents.length; i++) {
    var inc = incidents[i];
    var closedRow = "";
    if (inc.status === STATUS_CLOSED && inc.closedAt !== "") {
      closedRow = "<dt>Closed</dt><dd>" + showTime(inc.closedAt) + "</dd>";
    }
    html += "<article><h3>Incident " + safe(inc.id) + "</h3><dl>" +
      "<dt>Location</dt><dd>" + safe(inc.location) + "</dd>" +
      "<dt>Status</dt><dd>" + statusBadge(inc) + "</dd>" +
      closedRow +
      "<dt>Resources sent</dt><dd>" + safe(resourceText(inc)) + "</dd></dl></article>";
  }
  if (html === "") {
    html = "<p>No reports yet. The activity log fills in as incidents are registered.</p>";
  }
  document.getElementById("report-list").innerHTML = html;
}

// Vehicles that are busy or in maintenance cannot be chosen in the form
function updateVehicleOptions() {
  for (var i = 0; i < resources.length; i++) {
    var box = document.getElementById("vehicle-" + resources[i].id.toLowerCase().replace("-", ""));
    var label = document.querySelector('label[for="' + box.id + '"]');
    box.disabled = !isAvailable(resources[i]);
    if (box.disabled) { box.checked = false; }
    label.textContent = label.textContent.replace(" (not available)", "");
    if (box.disabled) {
      label.textContent = label.textContent + " (not available)";
    }
  }
}

// Redraws every section of the page from the data
function renderAll() {
  renderDashboard();
  renderIncidents();
  renderResources();
  renderDispatch();
  renderReports();
  updateVehicleOptions();
}

// ===== SESSION GUARD =====
// Incident actions need a valid login. If the session ended while the page was open,
// the visitor is sent back to the login page and nothing is changed.
function ensureSignedIn() {
  if (FireAuth.getSession() === null) {
    FireAuth.redirectToLogin("expired");
    return false;
  }
  return true;
}

// ===== ACTIONS =====
// Returns a message describing what is wrong with the form, or "" if it is fine
function checkReport(data) {
  if (data.type === "") { return "Choose an incident type."; }
  if (data.location === "") { return "Enter the incident location."; }
  if (data.description === "") { return "Enter a description of the incident."; }
  if (!symbols.hasOwnProperty(data.priority)) { return "Choose a priority."; }
  if (data.status !== STATUS_ACTIVE && data.status !== STATUS_PENDING) { return "Choose an initial status."; }
  if (data.reportedBy === "") { return "Enter who reported the incident."; }
  if (data.team === "") { return "Enter the response team."; }
  if (isNaN(new Date(data.time).getTime())) { return "Enter a valid date and time."; }
  for (var i = 0; i < data.vehicles.length; i++) {
    for (var j = 0; j < resources.length; j++) {
      if (resources[j].id === data.vehicles[i] && !isAvailable(resources[j])) {
        return data.vehicles[i] + " is not available. Choose another vehicle or close the case it is working on.";
      }
    }
  }
  return "";
}

function failReport(text) {
  showMessage(text);
  notify(text, "error");
}

function addIncident(event) {
  event.preventDefault();
  if (!ensureSignedIn()) { return; }

  // Use the latest saved data so another tab's changes are not overwritten
  syncFromStorage();

  var vehicles = [];
  var boxes = document.getElementsByName("vehicle");
  for (var i = 0; i < boxes.length; i++) {
    if (boxes[i].checked && !boxes[i].disabled) {
      vehicles.push(boxes[i].value);
    }
  }
  var checkedPriority = document.querySelector('input[name="priority"]:checked');
  var statusField = document.getElementById("initial-status");

  var data = {
    type: document.getElementById("incident-type").value.trim(),
    location: document.getElementById("incident-location").value.trim(),
    description: document.getElementById("incident-description").value.trim(),
    priority: checkedPriority ? checkedPriority.value : "",
    status: statusField ? statusField.value : STATUS_ACTIVE,
    reportedBy: document.getElementById("reported-by").value.trim(),
    time: document.getElementById("report-date").value + "T" + document.getElementById("report-time").value,
    equipment: document.getElementById("assign-equipment").value.trim(),
    team: document.getElementById("assign-team").value.trim(),
    vehicles: vehicles
  };

  var problem = checkReport(data);
  if (problem !== "") {
    failReport(problem);
    return;
  }

  // Repeat submission: the same report saved a moment ago
  var now = Date.now();
  for (var k = 0; k < incidents.length; k++) {
    var old = incidents[k];
    if (now - new Date(old.createdAt).getTime() < DUPLICATE_WINDOW_MS && old.type === data.type &&
        old.location === data.location && old.description === data.description && old.time === data.time) {
      failReport("This report was already submitted as " + old.id + ". No duplicate was created.");
      return;
    }
  }

  var record = {
    id: nextIncidentId(),
    type: data.type,
    location: data.location,
    time: data.time,
    priority: data.priority,
    status: data.status,
    vehicles: data.vehicles,
    equipment: data.equipment,
    team: data.team,
    description: data.description,
    createdAt: new Date(now).toISOString(),
    closedAt: ""
  };

  if (!persist([record].concat(incidents))) {
    failReport("The incident could not be saved, so nothing was added. Check that this browser allows site storage and try again.");
    return;
  }

  document.getElementById("incident-form").reset();
  setNow();
  showMessage("");
  renderAll();
  document.getElementById("incidents").scrollTop = 0;
  notify(record.id + " registered as " + record.status.toLowerCase() + ". Dashboard updated.", "success");
}

// Changes one incident and saves. Returns true only if the change was saved.
function updateIncident(id, changes) {
  var updated = [];
  for (var i = 0; i < incidents.length; i++) {
    var item = incidents[i];
    updated.push(item.id === id ? Object.assign({}, item, changes) : item);
  }
  return persist(updated);
}

// Checks the incident exists and can still be closed. Returns the incident, or null after showing an error.
function findClosable(id) {
  if (!ensureSignedIn()) { return null; }
  syncFromStorage();
  var inc = typeof id === "string" ? findIncident(id) : null;
  if (inc === null) {
    notify("Incident " + id + " was not found. Nothing was closed.", "error");
    renderAll();
    return null;
  }
  if (inc.status === STATUS_CLOSED) {
    notify(inc.id + " is already closed.", "error");
    renderAll();
    return null;
  }
  return inc;
}

// Close Case button: asks first, then closes
function requestClose(id) {
  var inc = findClosable(id);
  if (inc === null) { return; }

  var dialog = document.getElementById("confirm-dialog");
  var message = "Incident " + inc.id + " (" + inc.type + ", " + inc.location + ") will be marked as closed and its vehicles will be released. It stays in the incident history.";
  if (typeof dialog.showModal !== "function") {
    if (window.confirm("Close case " + inc.id + "? " + message)) { closeIncident(inc.id); }
    return;
  }
  pendingCloseId = inc.id;
  document.getElementById("confirm-text").textContent = message;
  dialog.returnValue = "";
  dialog.showModal();
}

// Does the closing (no prompt). Safe to call twice: a closed incident is never closed again.
function closeIncident(id) {
  var inc = findClosable(id);
  if (inc === null) { return false; }
  if (!updateIncident(inc.id, { status: STATUS_CLOSED, closedAt: new Date().toISOString() })) {
    notify("Could not close " + inc.id + ". The case is still " + inc.status.toLowerCase() + ". Check browser storage and try again.", "error");
    return false;
  }
  renderAll();
  notify(inc.id + " closed. Dashboard updated.", "success");
  return true;
}

function startHandling(id) {
  if (!ensureSignedIn()) { return; }
  syncFromStorage();
  var inc = typeof id === "string" ? findIncident(id) : null;
  if (inc === null) {
    notify("Incident " + id + " was not found.", "error");
    renderAll();
    return;
  }
  if (inc.status !== STATUS_PENDING) {
    notify(inc.id + " is not pending, so it cannot be started.", "error");
    renderAll();
    return;
  }
  if (!updateIncident(inc.id, { status: STATUS_ACTIVE })) {
    notify("Could not update " + inc.id + ". It is still pending.", "error");
    return;
  }
  renderAll();
  notify(inc.id + " is now active.", "success");
}

// ===== START =====
document.getElementById("incident-form").addEventListener("submit", addIncident);

document.getElementById("incident-list").addEventListener("click", function (event) {
  var button = event.target.closest("button[data-action]");
  if (!button) { return; }
  var id = button.getAttribute("data-id");
  if (button.getAttribute("data-action") === "close") { requestClose(id); }
  if (button.getAttribute("data-action") === "start") { startHandling(id); }
});

document.getElementById("confirm-dialog").addEventListener("close", function () {
  var id = pendingCloseId;
  pendingCloseId = "";
  if (this.returnValue === "close" && id !== "") {
    closeIncident(id);
  }
  // the clicked button was redrawn, so put keyboard focus back on the list
  document.getElementById("incidents").focus({ preventScroll: true });
});

// Another tab changed the data, or the page came back from the browser cache
window.addEventListener("storage", function (event) {
  if (event.key === STORAGE_KEY || event.key === null) {
    if (syncFromStorage()) { renderAll(); }
  }
});
window.addEventListener("pageshow", function (event) {
  if (event.persisted && syncFromStorage()) { renderAll(); }
});
// "Today's Incidents" must roll over at midnight without a reload
setInterval(renderDashboard, 60000);

// ----- Logout (clears the session only; incident records are never touched) -----
var logoutDialog = document.getElementById("logout-dialog");

function showSessionInfo() {
  var session = FireAuth.getSession();
  var info = document.getElementById("session-info");
  if (session !== null) {
    info.textContent = "Logged in as " + session.name + " (" + session.email + ")";
    info.hidden = false;
  }
}

function logOut() {
  FireAuth.signOut();
  FireAuth.redirectToLogin("loggedout");
}

document.getElementById("logout-button").addEventListener("click", function () {
  if (typeof logoutDialog.showModal === "function") {
    logoutDialog.returnValue = "";
    logoutDialog.showModal();
  } else if (window.confirm("Log out of FireRescue 360? Your incident records are kept.")) {
    logOut();
  }
});

logoutDialog.addEventListener("close", function () {
  if (this.returnValue === "logout") { logOut(); }
});

showSessionInfo();

var loaded = readStorage();
if (loaded.ok) {
  incidents = loaded.list;
} else {
  notify("Saved incident data could not be read, so the list starts empty. Check that this browser allows site storage.", "error");
}
setNow();
renderAll();
