// ============================================================
// ui.js – shared helpers used by every page:
//   sidebar, tags, alerts, formatting, and a few small Firestore readers.
// ============================================================
import { collection, getDocs } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { db } from "./firebase-config.js";
import { requirePage, pagesForRole, logout } from "./auth.js";

// Business constants (rules 3 and the "low stock" definition).
export const EXPIRY_SOON_DAYS = 60;   // amber warning if a medicine expires within this many days
export const LOW_STOCK = 15;          // "low stock" means this many units or fewer

// ---------- Page setup ----------

// Standard start of every page: run the page guard, draw the sidebar, fill in today's date.
// Returns the logged-in user's profile.
export async function initPage(pageKey) {
  const user = await requirePage(pageKey);
  renderSidebar(user, pageKey);
  const dateEl = document.getElementById("today");
  if (dateEl) dateEl.textContent = formatLongDate(new Date());
  return user;
}

// Draws the sidebar into <aside id="sidebar">, showing only the pages this role may open.
export function renderSidebar(user, activeKey) {
  const links = pagesForRole(user.role)
    .map((p) => `<a class="nav-item ${p.key === activeKey ? "active" : ""}" href="${p.file}">${p.label}</a>`)
    .join("");

  document.getElementById("sidebar").innerHTML = `
    <div class="logo"><span class="logo-pill"></span>PharmaDesk</div>
    <p class="menu-label">MENU</p>
    ${links}
    <div class="sidebar-spacer"></div>
    <div class="user-box">
      <span class="name">${escapeHtml(user.fullName)}</span>
      <span class="role">${escapeHtml(user.role)}</span>
      <button class="logout" id="logout-btn">Log out →</button>
    </div>`;
  document.getElementById("logout-btn").addEventListener("click", logout);
}

// ---------- Small HTML builders ----------

// Returns the HTML of a status tag. kind = "ok" | "warn" | "bad" | "neutral".
export function tag(kind, text) {
  return `<span class="tag tag-${kind}">${escapeHtml(text)}</span>`;
}

// Returns the HTML of a StatCard (label, big value, small note).
export function statCard(label, value, note) {
  return `<div class="stat-card"><span class="label">${escapeHtml(label)}</span>
    <span class="value">${escapeHtml(value)}</span><span class="note">${escapeHtml(note)}</span></div>`;
}

// Returns the status tag for a medicine: Expired / Out of stock / N days left / Low / Valid.
export function medicineStatusTag(med) {
  const days = daysUntil(med.expiryDate);
  if (days < 0) return tag("bad", "Expired");
  if (med.qty === 0) return tag("bad", "Out of stock");
  if (days <= EXPIRY_SOON_DAYS) return tag("warn", `${days} days left`);
  if (med.qty <= LOW_STOCK) return tag("warn", "Low stock");
  return tag("ok", "Valid");
}

// Shows a coloured alert inside `container`. kind = "bad" | "warn" | "ok".
export function showAlert(container, kind, title, message = "") {
  container.innerHTML = `<div class="alert alert-${kind}"><div><strong>${escapeHtml(title)}</strong>${
    message ? `<p>${escapeHtml(message)}</p>` : ""}</div></div>`;
}

// Removes any alert from the container.
export function clearAlert(container) {
  container.innerHTML = "";
}

// Makes text safe to put inside innerHTML (so names like "<b>" cannot break the page).
export function escapeHtml(text) {
  return String(text ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

// Makes a segmented control (buttons with data-value) work: highlights the clicked button
// and calls onChange(value). Used for order type, payment, filters...
export function wireSegmented(container, onChange) {
  container.addEventListener("click", (event) => {
    const button = event.target.closest("button");
    if (!button) return;
    container.querySelectorAll("button").forEach((b) => b.classList.toggle("active", b === button));
    onChange(button.dataset.value);
  });
}

// ---------- Formatting ----------

// 1234.5 -> "EGP 1,234.5"
export function egp(amount) {
  return "EGP " + Number(amount).toLocaleString("en-US", { maximumFractionDigits: 2 });
}

// Today as "YYYY-MM-DD" (local time) – the format we store dates in.
export function todayStr() {
  return toDateStr(new Date());
}

// Date object -> "YYYY-MM-DD" (local time, no timezone surprises).
export function toDateStr(date) {
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${m}-${d}`;
}

// "2026-12-28" -> "28 Dec 2026"
export function formatDate(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}

// Date -> "TUE · 08 DEC 2026" (used in the page header)
export function formatLongDate(date) {
  const wd = date.toLocaleDateString("en-GB", { weekday: "short" });
  const rest = date.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
  return `${wd} · ${rest}`.toUpperCase();
}

// Firestore Timestamp -> "14:05"
export function formatTime(timestamp) {
  return timestamp.toDate().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
}

// Firestore Timestamp -> "08 Dec 2026 · 14:05"
export function formatDateTime(timestamp) {
  return `${formatDate(toDateStr(timestamp.toDate()))} · ${formatTime(timestamp)}`;
}

// How many days from today until the date? Negative = already passed.
export function daysUntil(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  const target = new Date(y, m - 1, d);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.round((target - today) / 86400000);
}

// ---------- Small Firestore readers shared by several pages ----------

// Reads every medicine (sorted by code). The list is small, so we filter it in the browser.
export async function loadMedicines() {
  const snap = await getDocs(collection(db, "medicines"));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => a.code - b.code);
}

// Reads the damaged & expired log, newest first.
export async function loadDamagedLog() {
  const snap = await getDocs(collection(db, "damagedLog"));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => b.date.localeCompare(a.date));
}

// ---------- Excel export (SheetJS must be loaded with a <script> tag on the page) ----------

// sheets = { "Sheet name": [ {column: value, ...}, ... ] }  ->  downloads an .xlsx file.
export function downloadExcel(filename, sheets) {
  const workbook = XLSX.utils.book_new();
  for (const [name, rows] of Object.entries(sheets)) {
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(rows), name);
  }
  XLSX.writeFile(workbook, filename);
}
