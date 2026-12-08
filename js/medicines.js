// ============================================================
// medicines.js – stock list (search + filters) and "Receive from supplier".
// Everyone can read the list; assistant / accountant / manager can receive stock;
// only the manager can delete a medicine.
// ============================================================
import {
  collection, addDoc, deleteDoc, doc, getDocs, query, where, runTransaction,
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { db } from "./firebase-config.js";
import {
  initPage, loadMedicines, medicineStatusTag, escapeHtml, formatDate, showAlert, clearAlert,
  wireSegmented, downloadExcel, LOW_STOCK,
} from "./ui.js";

const user = await initPage("medicines");

let medicines = [];        // every medicine, loaded from Firestore
let filter = "all";        // "all" | "low" | "rx"
let needsRx = false;       // value of the Rx switch in the receive form

const canReceive = ["assistant", "accountant", "manager"].includes(user.role);
const canDelete = user.role === "manager";
const canExport = ["accountant", "manager"].includes(user.role);

// Show only the controls this role is allowed to use.
document.getElementById("receive-card").classList.toggle("hidden", !canReceive);
document.getElementById("export-btn").classList.toggle("hidden", !canExport);

// ---------- Reading + drawing the table ----------

// Reloads medicines from Firestore and redraws the page.
async function refresh() {
  medicines = await loadMedicines();
  document.getElementById("subtitle").textContent =
    `${medicines.length} items in the stock list · search by name, code or active ingredient.`;
  renderTable();
}

// Applies the search box + filter buttons to the list and draws the table.
function renderTable() {
  const text = document.getElementById("search-input").value.trim().toLowerCase();
  const rows = medicines.filter((m) => {
    const matchesSearch = !text || m.nameLower.includes(text) || String(m.code) === text
      || (m.activeIngredient || "").toLowerCase().includes(text);
    const matchesFilter = filter === "all" || (filter === "low" && m.qty <= LOW_STOCK) || (filter === "rx" && m.needsRx);
    return matchesSearch && matchesFilter;
  });

  const body = rows.map((m) => `
    <tr>
      <td class="num muted-num">${m.code}</td>
      <td class="name">${escapeHtml(m.name)}${m.needsRx ? '<span class="rx-mark">Rx</span>' : ""}</td>
      <td>${escapeHtml(m.activeIngredient)}</td>
      <td class="num">${m.price}</td>
      <td class="num ${m.qty === 0 ? "bad-num" : ""}">${m.qty}</td>
      <td class="num">${m.expiryDate}</td>
      <td>${medicineStatusTag(m)}</td>
      ${canDelete ? `<td><button class="btn btn-danger btn-sm" data-delete="${m.id}">Delete</button></td>` : ""}
    </tr>`).join("");

  document.getElementById("table-wrap").innerHTML = rows.length ? `
    <table class="table">
      <thead><tr><th>CODE</th><th>NAME</th><th>INGREDIENT</th><th>PRICE</th><th>STOCK</th><th>EXPIRY</th><th>STATUS</th>
        ${canDelete ? "<th></th>" : ""}</tr></thead>
      <tbody>${body}</tbody>
    </table>` : '<p class="empty">No medicines match.</p>';
}

// ---------- Receive from supplier ----------

// Saves a supplier delivery: adds quantity to the medicine with the same name, or creates a new one.
async function receiveFromSupplier({ name, ingredient, price, qty, expiry, rx }) {
  const nameLower = name.toLowerCase();
  const found = await getDocs(query(collection(db, "medicines"), where("nameLower", "==", nameLower)));

  if (!found.empty) {
    // Existing medicine -> add the quantity inside a transaction so two people can't overwrite each other.
    const ref = found.docs[0].ref;
    await runTransaction(db, async (tx) => {
      const old = (await tx.get(ref)).data();
      // If shelf stock remains, keep the EARLIER expiry (sell oldest first); if empty, use the new batch's date.
      const newExpiry = old.qty > 0 && old.expiryDate < expiry ? old.expiryDate : expiry;
      tx.update(ref, { qty: old.qty + qty, price, expiryDate: newExpiry });
    });
    return `Added ${qty} units to ${name}.`;
  }

  // New medicine -> next code number = highest code + 1.
  const nextCode = medicines.reduce((max, m) => Math.max(max, m.code), 1000) + 1;
  await addDoc(collection(db, "medicines"), {
    code: nextCode, name, nameLower, activeIngredient: ingredient, price, qty, expiryDate: expiry, needsRx: rx,
  });
  return `${name} added as a new medicine (code ${nextCode}).`;
}

// ---------- Events ----------

document.getElementById("search-input").addEventListener("input", renderTable);

wireSegmented(document.getElementById("filter"), (value) => { filter = value; renderTable(); });
wireSegmented(document.getElementById("r-rx"), (value) => { needsRx = value === "yes"; });

// Receive form submit: validate, save, show a message, reload the table.
document.getElementById("receive-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const alertBox = document.getElementById("r-alert");
  clearAlert(alertBox);

  const data = {
    name: document.getElementById("r-name").value.trim(),
    ingredient: document.getElementById("r-ingredient").value.trim(),
    price: Number(document.getElementById("r-price").value),
    qty: Number(document.getElementById("r-qty").value),
    expiry: document.getElementById("r-expiry").value,
    rx: needsRx,
  };
  const exists = medicines.some((m) => m.nameLower === data.name.toLowerCase());
  if (!data.name || data.qty < 1 || data.price < 0 || !data.expiry) {
    return showAlert(alertBox, "bad", "Please fill in name, price, quantity and expiry date.");
  }
  if (!exists && !data.ingredient) {
    return showAlert(alertBox, "bad", "Active ingredient is required for a new medicine.");
  }

  try {
    const message = await receiveFromSupplier(data);
    showAlert(alertBox, "ok", "Saved", message);
    event.target.reset();
    await refresh();
  } catch (err) {
    showAlert(alertBox, "bad", "Could not save", err.message);
  }
});

// Delete button in the table (manager only).
document.getElementById("table-wrap").addEventListener("click", async (event) => {
  const button = event.target.closest("[data-delete]");
  if (!button) return;
  const med = medicines.find((m) => m.id === button.dataset.delete);
  if (!confirm(`Delete ${med.name} from the stock list? This cannot be undone.`)) return;
  await deleteDoc(doc(db, "medicines", med.id));
  await refresh();
});

// Export Excel: downloads the medicine list as a one-sheet workbook.
document.getElementById("export-btn").addEventListener("click", () => {
  downloadExcel("pharmadesk-medicines.xlsx", {
    Medicines: medicines.map((m) => ({
      Code: m.code, Name: m.name, "Active ingredient": m.activeIngredient, "Price (EGP)": m.price,
      Stock: m.qty, Expiry: m.expiryDate, "Needs Rx": m.needsRx ? "Yes" : "No",
    })),
  });
});

await refresh();
