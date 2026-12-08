// ============================================================
// invoice.js – the invoice builder shared by Sales and Deliveries:
//   search medicines -> add to invoice -> checkout (Firestore transaction),
//   plus the "Pending deliveries" list with "Mark collected".
// Both pages use the same element ids, so one script serves both.
// ============================================================
import {
  collection, doc, getDoc, getDocs, query, where, runTransaction, updateDoc, serverTimestamp,
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { db } from "./firebase-config.js";
import {
  loadMedicines, tag, egp, formatDate, formatTime, daysUntil, escapeHtml, showAlert, clearAlert,
  wireSegmented, EXPIRY_SOON_DAYS,
} from "./ui.js";

// Wires up the whole page. `user` is the logged-in profile.
export async function setupInvoiceBuilder(user) {
  const $ = (id) => document.getElementById(id);

  let medicines = [];   // all medicines (for searching)
  let lines = [];       // the invoice: [{ med, qty }]
  const orderTypeBox = $("order-type");                         // missing on the Deliveries page
  let orderType = orderTypeBox ? "in_store" : "delivery";       // "in_store" | "delivery"
  let payment = "cash";                                         // "cash" | "card"
  const canCollect = ["pharmacist", "manager"].includes(user.role);   // who may press "Mark collected"

  // ---------- Medicines + search (rules 1-4) ----------

  // Loads all medicines from Firestore.
  async function refreshMedicines() {
    medicines = await loadMedicines();
  }

  // Draws the search results: name or exact code match, with status tags and an Add button.
  function renderSearch() {
    const text = $("search-input").value.trim().toLowerCase();
    const box = $("search-results");
    if (!text) { box.innerHTML = '<p class="empty">Type a medicine name or code to search.</p>'; return; }

    // Rule 1: case-insensitive "contains" on the name, or exact code number.
    const found = medicines.filter((m) => m.nameLower.includes(text) || String(m.code) === text);
    if (!found.length) { box.innerHTML = '<p class="empty">No medicine found.</p>'; return; }

    box.innerHTML = found.map((m) => {
      const days = daysUntil(m.expiryDate);
      let status = "";
      if (days < 0) status = tag("bad", "Expired");                                     // rule 2
      else if (m.qty === 0) status = tag("bad", "Out of stock");                        // rule 4
      else if (days <= EXPIRY_SOON_DAYS) status = tag("warn", `Expires in ${days} days`);   // rule 3
      return `
        <div class="row">
          <div>
            <div class="title">${escapeHtml(m.name)} ${m.needsRx ? tag("warn", "Rx") : ""} ${status}</div>
            <div class="sub">${escapeHtml(m.activeIngredient)} · ${egp(m.price)} · ${m.qty} in stock</div>
          </div>
          <button class="btn btn-secondary" data-add="${m.id}" ${m.qty === 0 ? "disabled" : ""}>Add</button>
        </div>`;
    }).join("");
  }

  // ---------- Invoice ----------

  // Adds one unit of a medicine to the invoice (blocked if expired / out of stock / above stock).
  function addToInvoice(id) {
    const med = medicines.find((m) => m.id === id);
    clearAlert($("invoice-error"));

    if (daysUntil(med.expiryDate) < 0) {      // rule 2: expired -> red alert, not added
      showAlert($("invoice-error"), "bad", "Expired medicine",
        `${med.name} expired on ${formatDate(med.expiryDate)} and cannot be sold.`);
      return;
    }
    if (med.qty === 0) return;                // rule 4 (the button is disabled anyway)

    const line = lines.find((l) => l.med.id === id);
    if (!line) lines.push({ med, qty: 1 });
    else if (line.qty < med.qty) line.qty++;  // rule 5: never above the available stock
    renderInvoice();
  }

  // Changes a line's quantity by +1 / -1. Going below 1 removes the line; above stock is ignored (rule 5).
  function changeQty(id, delta) {
    const line = lines.find((l) => l.med.id === id);
    const newQty = line.qty + delta;
    if (newQty > line.med.qty) return;
    if (newQty < 1) lines = lines.filter((l) => l !== line);
    else line.qty = newQty;
    renderInvoice();
  }

  // Redraws the invoice: lines, expiry alert, Rx fields, driver field, total, button text.
  function renderInvoice() {
    // Lines with +/- steppers
    $("invoice-lines").innerHTML = lines.length ? lines.map(({ med, qty }) => `
      <div class="line">
        <div>
          <div class="title">${escapeHtml(med.name)} ${med.needsRx ? tag("warn", "Rx") : ""}</div>
          <div class="sub">${egp(med.price)} each</div>
        </div>
        <div class="line-right">
          <div class="stepper">
            <button type="button" data-dec="${med.id}">−</button>
            <span>${qty}</span>
            <button type="button" data-inc="${med.id}" ${qty >= med.qty ? "disabled" : ""}>+</button>
          </div>
          <span class="line-price">${egp(qty * med.price)}</span>
        </div>
      </div>`).join("") : '<p class="empty">No items yet. Search and add a medicine.</p>';

    // Rule 3: "Expires soon" alert for any medicine in the invoice that expires within 60 days
    const soon = lines.filter(({ med }) => daysUntil(med.expiryDate) <= EXPIRY_SOON_DAYS);
    if (soon.length) {
      showAlert($("invoice-alerts"), "warn", "Expires soon", soon.map(({ med }) =>
        `${med.name} expires in ${daysUntil(med.expiryDate)} days (${formatDate(med.expiryDate)}). Sell this batch first.`).join(" "));
    } else clearAlert($("invoice-alerts"));

    // Rule 6: Rx medicines need patient + doctor names
    const rxNames = lines.filter(({ med }) => med.needsRx).map(({ med }) => med.name);
    $("rx-block").classList.toggle("hidden", rxNames.length === 0);
    $("rx-label").textContent = "PRESCRIPTION REQUIRED · " + rxNames.join(", ");

    // Driver name only for delivery orders
    $("driver-block").classList.toggle("hidden", orderType !== "delivery");

    // Total + button
    const items = lines.reduce((sum, l) => sum + l.qty, 0);
    const total = lines.reduce((sum, l) => sum + l.qty * l.med.price, 0);
    $("total-items").textContent = `Total · ${items} item${items === 1 ? "" : "s"}`;
    $("total-amount").textContent = egp(total);
    $("checkout-btn").textContent = orderType === "delivery" ? "Create delivery order" : "Complete sale";
    $("checkout-btn").disabled = lines.length === 0;
  }

  // Shows the number the next invoice will get (read from counters/invoices).
  async function showNextInvoiceNo() {
    const snap = await getDoc(doc(db, "counters", "invoices"));
    $("invoice-no").textContent = "#" + (snap.exists() ? snap.data().next : 1001);
  }

  // ---------- Checkout (rule 7) ----------

  // Checks the form, then saves the sale in ONE Firestore transaction:
  // re-read each medicine, check stock, decrement qty, bump the invoice counter, write the sale.
  async function checkout() {
    const errorBox = $("invoice-error");
    clearAlert(errorBox);

    const patientName = $("patient-name").value.trim();
    const doctorName = $("doctor-name").value.trim();
    const driverName = $("driver-name").value.trim();
    const hasRx = lines.some(({ med }) => med.needsRx);

    // Form validation before touching the database
    if (hasRx && (!patientName || !doctorName)) {
      return showAlert(errorBox, "bad", "Prescription required", "Enter the patient name and the doctor name.");
    }
    if (orderType === "delivery" && !driverName) {
      return showAlert(errorBox, "bad", "Driver name required", "Enter the driver's name for the delivery order.");
    }

    $("checkout-btn").disabled = true;
    try {
      const invoiceNo = await runTransaction(db, async (tx) => {
        // 1) READ everything first (a Firestore transaction must read before it writes)
        const counterRef = doc(db, "counters", "invoices");
        const counterSnap = await tx.get(counterRef);
        const medSnaps = [];
        for (const line of lines) medSnaps.push(await tx.get(doc(db, "medicines", line.med.id)));

        // 2) CHECK stock and expiry with the fresh data; build the sale items with the real prices
        const items = [];
        let total = 0;
        medSnaps.forEach((snap, i) => {
          const wanted = lines[i].qty;
          if (!snap.exists()) throw new Error(`${lines[i].med.name} no longer exists.`);
          const med = snap.data();
          if (daysUntil(med.expiryDate) < 0) throw new Error(`${med.name} is expired and cannot be sold.`);
          if (med.qty < wanted) throw new Error(`Only ${med.qty} of ${med.name} left in stock.`);
          items.push({ medicineId: snap.id, name: med.name, qty: wanted, unitPrice: med.price });
          total += wanted * med.price;
        });

        // 3) WRITE: decrement stock, increment the counter, create the sale
        const number = counterSnap.exists() ? counterSnap.data().next : 1001;
        medSnaps.forEach((snap, i) => tx.update(snap.ref, { qty: snap.data().qty - lines[i].qty }));
        tx.set(counterRef, { next: number + 1 });

        const isDelivery = orderType === "delivery";
        tx.set(doc(collection(db, "sales")), {
          invoiceNo: number,
          createdAt: serverTimestamp(),
          items,
          total,
          payment,
          orderType,
          status: isDelivery ? "pending" : "completed",     // rule 8: deliveries wait for the driver
          driverName: isDelivery ? driverName : "",
          patientName: hasRx ? patientName : "",
          doctorName: hasRx ? doctorName : "",
          createdBy: user.uid,
          closedAt: isDelivery ? null : serverTimestamp(),
          closedBy: isDelivery ? null : user.uid,
        });
        return number;
      });

      // Success: reset the invoice and refresh everything
      lines = [];
      ["patient-name", "doctor-name", "driver-name"].forEach((id) => { $(id).value = ""; });
      await refreshMedicines();
      renderSearch();
      renderInvoice();
      showAlert(errorBox, "ok", `Invoice #${invoiceNo} saved`,
        orderType === "delivery" ? "The delivery order is pending until the driver returns." : "");
      await Promise.all([showNextInvoiceNo(), loadPending()]);
    } catch (err) {
      showAlert(errorBox, "bad", "Could not complete the sale", err.message);
      await refreshMedicines();   // stock may have changed – show the real numbers
      renderSearch();
    } finally {
      $("checkout-btn").disabled = lines.length === 0;
    }
  }

  // ---------- Pending deliveries (rule 8) ----------

  // Reads all sales with status "pending" and draws them (with "Mark collected" for pharmacist/manager).
  async function loadPending() {
    const snap = await getDocs(query(collection(db, "sales"), where("status", "==", "pending")));
    const orders = snap.docs.map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => a.createdAt.toMillis() - b.createdAt.toMillis());

    $("pending-count").textContent = `${orders.length} OPEN`;
    const pendingBtn = $("pending-btn");
    if (pendingBtn) pendingBtn.textContent = `Pending orders · ${orders.length}`;

    $("pending-list").innerHTML = orders.length ? orders.map((o) => `
      <div class="row">
        <div>
          <div class="title">#${o.invoiceNo} · ${egp(o.total)}</div>
          <div class="sub">Driver: ${escapeHtml(o.driverName)} · left ${formatTime(o.createdAt)}</div>
        </div>
        ${canCollect ? `<button class="btn btn-secondary" data-collect="${o.id}">Mark collected</button>` : ""}
      </div>`).join("") : '<p class="empty">No pending deliveries.</p>';
  }

  // The driver is back with the cash: mark the order completed and record who closed it.
  async function markCollected(saleId) {
    await updateDoc(doc(db, "sales", saleId), {
      status: "completed", closedAt: serverTimestamp(), closedBy: user.uid,
    });
    await loadPending();
  }

  // ---------- Events ----------

  $("search-input").addEventListener("input", renderSearch);
  $("search-results").addEventListener("click", (e) => {
    const button = e.target.closest("[data-add]");
    if (button) addToInvoice(button.dataset.add);
  });
  $("invoice-lines").addEventListener("click", (e) => {
    const inc = e.target.closest("[data-inc]");
    const dec = e.target.closest("[data-dec]");
    if (inc) changeQty(inc.dataset.inc, +1);
    if (dec) changeQty(dec.dataset.dec, -1);
  });
  if (orderTypeBox) wireSegmented(orderTypeBox, (value) => { orderType = value; renderInvoice(); });
  wireSegmented($("payment"), (value) => { payment = value; });
  $("checkout-btn").addEventListener("click", checkout);
  $("pending-list").addEventListener("click", (e) => {
    const button = e.target.closest("[data-collect]");
    if (button) markCollected(button.dataset.collect);
  });
  const pendingBtn = $("pending-btn");
  if (pendingBtn) pendingBtn.addEventListener("click", () =>
    $("pending-card").scrollIntoView({ behavior: "smooth" }));

  // ---------- Start ----------
  await refreshMedicines();
  renderSearch();
  renderInvoice();
  await Promise.all([showNextInvoiceNo(), loadPending()]);
}
