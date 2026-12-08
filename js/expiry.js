// ============================================================
// expiry.js – expired / expiring medicines, withdraw + log, damaged-stock log.
// Used by the accountant (and the manager).
// ============================================================
import {
  collection, doc, runTransaction,
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { db } from "./firebase-config.js";
import {
  initPage, loadMedicines, loadDamagedLog, tag, statCard, egp, formatDate, daysUntil, todayStr,
  escapeHtml, showAlert, clearAlert, EXPIRY_SOON_DAYS,
} from "./ui.js";

const user = await initPage("expiry");
let medicines = [];

// ---------- Drawing ----------

// Reloads medicines + log from Firestore and redraws every part of the page.
async function refresh() {
  medicines = await loadMedicines();
  const log = await loadDamagedLog();

  // Only medicines that still have stock on the shelf matter here.
  const inStock = medicines.filter((m) => m.qty > 0);
  const expired = inStock.filter((m) => daysUntil(m.expiryDate) < 0);
  const soon = inStock.filter((m) => { const d = daysUntil(m.expiryDate); return d >= 0 && d <= EXPIRY_SOON_DAYS; })
    .sort((a, b) => a.expiryDate.localeCompare(b.expiryDate));
  const thisMonth = log.filter((l) => l.date.startsWith(todayStr().slice(0, 7)));

  // 4 stat cards
  document.getElementById("stats").innerHTML =
    statCard("Expired on shelf", String(expired.length), expired.map((m) => `${m.name} · ${m.qty} units`).join(", ") || "nothing expired") +
    statCard(`Expiring ≤ ${EXPIRY_SOON_DAYS} days`, String(soon.length), soon.map((m) => m.name).join(" · ") || "nothing expiring") +
    statCard("Value at risk", egp(soon.reduce((sum, m) => sum + m.qty * m.price, 0)), "stock expiring soon") +
    statCard("Withdrawn this month", String(thisMonth.reduce((sum, l) => sum + l.qty, 0)), "units logged");

  // Expired list (red) and expiring list (amber)
  document.getElementById("expired-count").innerHTML = tag("bad", `${expired.length} item${expired.length === 1 ? "" : "s"}`);
  document.getElementById("soon-count").innerHTML = tag("warn", `${soon.length} item${soon.length === 1 ? "" : "s"}`);

  document.getElementById("expired-list").innerHTML = expired.length ? expired.map((m) => `
    <div class="row">
      <div><div class="title">${escapeHtml(m.name)}</div>
        <div class="sub">${m.qty} units · expired ${formatDate(m.expiryDate)}</div></div>
      <div class="row-actions">
        ${tag("bad", `${-daysUntil(m.expiryDate)} days ago`)}
        <button class="btn btn-danger" data-withdraw="${m.id}">Withdraw &amp; log</button>
      </div>
    </div>`).join("") : '<p class="empty">Nothing expired on the shelf.</p>';

  document.getElementById("soon-list").innerHTML = soon.length ? soon.map((m) => `
    <div class="row">
      <div><div class="title">${escapeHtml(m.name)}</div>
        <div class="sub">${m.qty} units · ${formatDate(m.expiryDate)}</div></div>
      <div class="row-actions">
        ${tag("warn", `${daysUntil(m.expiryDate)} days`)}
        <button class="btn btn-secondary" data-withdraw="${m.id}">Withdraw</button>
      </div>
    </div>`).join("") : '<p class="empty">Nothing expiring soon.</p>';

  // Log table (this month)
  document.getElementById("log-table").innerHTML = thisMonth.length ? `
    <table class="table">
      <thead><tr><th>MEDICINE</th><th>QTY</th><th>DATE</th><th>REASON</th><th>RECORDED BY</th></tr></thead>
      <tbody>${thisMonth.map((l) => `
        <tr>
          <td class="name">${escapeHtml(l.name)}</td>
          <td class="num">${l.qty}</td>
          <td class="num">${formatDate(l.date)}</td>
          <td>${l.reason === "expired" ? tag("bad", "Expired") : tag("neutral", "Damaged")}</td>
          <td class="num">${escapeHtml(l.recordedBy)}</td>
        </tr>`).join("")}</tbody>
    </table>` : '<p class="empty">Nothing logged this month.</p>';

  // Medicine drop-down of the damaged form
  document.getElementById("d-med").innerHTML = inStock
    .map((m) => `<option value="${m.id}">${escapeHtml(m.name)} (${m.qty} in stock)</option>`).join("");
}

// ---------- Actions ----------

// Withdraws ALL remaining units of a medicine (qty -> 0) and writes a log row (rule 9).
async function withdraw(medicineId) {
  const med = medicines.find((m) => m.id === medicineId);
  if (!confirm(`Withdraw ${med.qty} units of ${med.name} from stock and log it?`)) return;

  const pageAlert = document.getElementById("page-alert");
  clearAlert(pageAlert);
  try {
    // Transaction: read the real quantity, set it to 0 and log that quantity together.
    await runTransaction(db, async (tx) => {
      const ref = doc(db, "medicines", medicineId);
      const current = (await tx.get(ref)).data();
      if (current.qty === 0) throw new Error("Nothing left to withdraw.");
      tx.update(ref, { qty: 0 });
      tx.set(doc(collection(db, "damagedLog")), {
        medicineId, name: current.name, qty: current.qty, reason: "expired",
        date: todayStr(), recordedBy: user.username,
      });
    });
    await refresh();
  } catch (err) {
    showAlert(pageAlert, "bad", "Could not withdraw", err.message);
  }
}

// Logs a damaged quantity: lowers the stock by that amount and writes a log row (reason "damaged").
async function logDamaged(medicineId, amount) {
  await runTransaction(db, async (tx) => {
    const ref = doc(db, "medicines", medicineId);
    const current = (await tx.get(ref)).data();
    if (amount > current.qty) throw new Error(`Only ${current.qty} units of ${current.name} in stock.`);
    tx.update(ref, { qty: current.qty - amount });
    tx.set(doc(collection(db, "damagedLog")), {
      medicineId, name: current.name, qty: amount, reason: "damaged",
      date: todayStr(), recordedBy: user.username,
    });
  });
}

// ---------- Events ----------

// "Withdraw" buttons in both lists.
document.querySelector(".main").addEventListener("click", (event) => {
  const button = event.target.closest("[data-withdraw]");
  if (button) withdraw(button.dataset.withdraw);
});

// Damaged form submit.
document.getElementById("damaged-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const alertBox = document.getElementById("d-alert");
  clearAlert(alertBox);
  try {
    await logDamaged(document.getElementById("d-med").value, Number(document.getElementById("d-qty").value));
    event.target.reset();
    showAlert(alertBox, "ok", "Logged");
    await refresh();
  } catch (err) {
    showAlert(alertBox, "bad", "Could not log", err.message);
  }
});

await refresh();
