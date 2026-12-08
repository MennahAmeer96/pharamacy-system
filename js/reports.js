// ============================================================
// reports.js – monthly summary, best sellers, low stock, daily invoice review, Excel export.
// Used by the accountant (and the manager).
// ============================================================
import {
  collection, getDocs, query, where, orderBy, Timestamp,
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { db } from "./firebase-config.js";
import {
  initPage, loadMedicines, loadDamagedLog, tag, statCard, egp, formatDateTime, toDateStr,
  escapeHtml, downloadExcel, LOW_STOCK,
} from "./ui.js";

await initPage("reports");

let sales = [];       // all sales of the selected month (newest first)
let medicines = [];
const monthInput = document.getElementById("month-input");
const dayInput = document.getElementById("day-input");

// ---------- Loading ----------

// Reads the sales of the selected month ("YYYY-MM") from Firestore.
async function loadSalesOfMonth(monthValue) {
  const [year, month] = monthValue.split("-").map(Number);
  const start = Timestamp.fromDate(new Date(year, month - 1, 1));
  const end = Timestamp.fromDate(new Date(year, month, 1));
  const snap = await getDocs(query(collection(db, "sales"),
    where("createdAt", ">=", start), where("createdAt", "<", end), orderBy("createdAt", "desc")));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

// Loads the month's sales + medicines, then redraws everything.
async function refresh() {
  sales = await loadSalesOfMonth(monthInput.value);
  medicines = await loadMedicines();

  // The day filter can only pick days inside the selected month.
  const [year, month] = monthInput.value.split("-").map(Number);
  dayInput.min = toDateStr(new Date(year, month - 1, 1));
  dayInput.max = toDateStr(new Date(year, month, 0));
  dayInput.value = "";

  const monthName = new Date(year, month - 1, 1).toLocaleDateString("en-GB", { month: "long", year: "numeric" });
  document.getElementById("subtitle").textContent = `${monthName} · sales performance and stock to reorder.`;

  renderSummary();
  renderLowStock();
  renderInvoices();
}

// ---------- Drawing ----------

// Stat cards + best sellers. Only COMPLETED sales count as money earned (pending deliveries are not paid yet).
function renderSummary() {
  const completed = sales.filter((s) => s.status === "completed");
  const pending = sales.length - completed.length;
  const totalSales = completed.reduce((sum, s) => sum + s.total, 0);
  const average = completed.length ? totalSales / completed.length : 0;

  // Units sold per medicine name
  const units = {};
  completed.forEach((s) => s.items.forEach((it) => { units[it.name] = (units[it.name] || 0) + it.qty; }));
  const ranking = Object.entries(units).sort((a, b) => b[1] - a[1]);
  const top = ranking[0];

  document.getElementById("stats").innerHTML =
    statCard("Total sales", egp(totalSales), `${completed.length} completed invoices`) +
    statCard("Invoices", String(sales.length), `${pending} pending delivery`) +
    statCard("Average invoice", egp(Math.round(average)), "per completed invoice") +
    statCard("Top seller", top ? top[0] : "—", top ? `${top[1]} units` : "no sales yet");

  // Best sellers bar list (top 6); bar width = share of the best seller's units
  const best = ranking.slice(0, 6);
  document.getElementById("best-sellers").innerHTML = best.length ? best.map(([name, count], i) => `
    <div class="bar-row ${i === 0 ? "first" : ""}">
      <span class="name">${escapeHtml(name)}</span>
      <div class="track"><div class="bar" style="width: ${Math.round((count / best[0][1]) * 100)}%"></div></div>
      <span class="units">${count}</span>
    </div>`).join("") : '<p class="empty">No sales in this month.</p>';
}

// Low stock card: medicines with LOW_STOCK units or fewer, emptiest first.
function renderLowStock() {
  const low = medicines.filter((m) => m.qty <= LOW_STOCK).sort((a, b) => a.qty - b.qty);
  document.getElementById("low-count").innerHTML = tag("warn", `${low.length} item${low.length === 1 ? "" : "s"}`);
  document.getElementById("low-list").innerHTML = low.length ? low.map((m) => `
    <div class="row">
      <div><div class="title">${escapeHtml(m.name)}</div>
        <div class="sub">${m.qty} left · ${escapeHtml(m.activeIngredient)}</div></div>
      ${m.qty === 0 ? tag("bad", "Out of stock") : tag("warn", "Low")}
    </div>`).join("") : '<p class="empty">Everything is well stocked.</p>';
}

// Invoices table, optionally filtered to one day (the accountant's daily review).
function renderInvoices() {
  const day = dayInput.value;
  const rows = sales.filter((s) => !day || toDateStr(s.createdAt.toDate()) === day);

  document.getElementById("invoice-table").innerHTML = rows.length ? `
    <table class="table">
      <thead><tr><th>INVOICE</th><th>DATE</th><th>ITEMS</th><th>PAYMENT</th><th>TYPE</th><th>STATUS</th><th>TOTAL</th></tr></thead>
      <tbody>${rows.map((s) => `
        <tr>
          <td class="num">#${s.invoiceNo}</td>
          <td class="num">${formatDateTime(s.createdAt)}</td>
          <td>${s.items.map((it) => `${escapeHtml(it.name)} ×${it.qty}`).join(", ")}</td>
          <td>${s.payment === "card" ? "Card" : "Cash"}</td>
          <td>${s.orderType === "delivery" ? "Delivery" : "In-store"}</td>
          <td>${s.status === "pending" ? tag("warn", "Pending") : tag("ok", "Completed")}</td>
          <td class="num">${egp(s.total)}</td>
        </tr>`).join("")}</tbody>
    </table>
    <p class="small-note">${rows.length} invoice${rows.length === 1 ? "" : "s"} · total ${egp(rows.reduce((sum, s) => sum + s.total, 0))}</p>`
    : '<p class="empty">No invoices for this selection.</p>';
}

// ---------- Export ----------

// Downloads an Excel file with 3 sheets: Medicines, Sales (selected month), Damaged.
async function exportExcel() {
  const damaged = await loadDamagedLog();
  downloadExcel(`pharmadesk-${monthInput.value}.xlsx`, {
    Medicines: medicines.map((m) => ({
      Code: m.code, Name: m.name, "Active ingredient": m.activeIngredient, "Price (EGP)": m.price,
      Stock: m.qty, Expiry: m.expiryDate, "Needs Rx": m.needsRx ? "Yes" : "No",
    })),
    Sales: sales.map((s) => ({
      Invoice: s.invoiceNo, Date: formatDateTime(s.createdAt),
      Items: s.items.map((it) => `${it.name} x${it.qty}`).join("; "), "Total (EGP)": s.total,
      Payment: s.payment, Type: s.orderType, Status: s.status, Driver: s.driverName,
      Patient: s.patientName, Doctor: s.doctorName,
    })),
    Damaged: damaged.map((l) => ({
      Date: l.date, Medicine: l.name, Qty: l.qty, Reason: l.reason, "Recorded by": l.recordedBy,
    })),
  });
}

// ---------- Events ----------

monthInput.addEventListener("change", refresh);
dayInput.addEventListener("change", renderInvoices);
document.getElementById("day-clear").addEventListener("click", () => { dayInput.value = ""; renderInvoices(); });
document.getElementById("export-btn").addEventListener("click", exportExcel);

// Start on the current month.
monthInput.value = toDateStr(new Date()).slice(0, 7);
await refresh();
