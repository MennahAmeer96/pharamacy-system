// ============================================================
// seed.js – ONE-TIME script that fills the database with demo data.
// Creates: 4 users (Auth + Firestore), 10 medicines, ~20 sales, 2 damaged-log rows, invoice counter.
// Run it from seed.html, then delete seed.html and this file.
// ============================================================
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth, createUserWithEmailAndPassword, signInWithEmailAndPassword,
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  collection, doc, getDoc, getDocs, writeBatch, Timestamp,
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { firebaseConfig, db } from "./firebase-config.js";
import { usernameToEmail } from "./auth.js";
import { toDateStr } from "./ui.js";

const PASSWORD = "123456";   // demo password for all seeded users – change it after the first login!

const USERS = [
  { username: "ali",   fullName: "Dr. Ali Hassan", role: "pharmacist" },
  { username: "sara",  fullName: "Sara Mostafa",   role: "assistant" },
  { username: "mona",  fullName: "Mona Adel",      role: "accountant" },
  { username: "admin", fullName: "Admin Manager",  role: "manager" },
];

// daysFromNow: expiry date relative to today (negative = already expired).
const MEDICINES = [
  { code: 1001, name: "Panadol 500",  activeIngredient: "paracetamol",   price: 25,  qty: 120, daysFromNow: 400, needsRx: false },
  { code: 1002, name: "Augmentin 1g", activeIngredient: "amoxicillin + clavulanate", price: 140, qty: 40, daysFromNow: 300, needsRx: true },
  { code: 1003, name: "Amoxil 500",   activeIngredient: "amoxicillin",   price: 65,  qty: 12,  daysFromNow: 250, needsRx: true },
  { code: 1004, name: "Brufen 400",   activeIngredient: "ibuprofen",     price: 45,  qty: 0,   daysFromNow: 200, needsRx: false },
  { code: 1005, name: "Cataflam 50",  activeIngredient: "diclofenac",    price: 55,  qty: 30,  daysFromNow: 20,  needsRx: false },
  { code: 1006, name: "Aspirin 100",  activeIngredient: "acetylsalicylic acid", price: 20, qty: 25, daysFromNow: -15, needsRx: false },
  { code: 1007, name: "Claritine",    activeIngredient: "loratadine",    price: 60,  qty: 50,  daysFromNow: 350, needsRx: false },
  { code: 1008, name: "Telfast 120",  activeIngredient: "fexofenadine",  price: 95,  qty: 18,  daysFromNow: 45,  needsRx: false },
  { code: 1009, name: "Tramal 50",    activeIngredient: "tramadol",      price: 80,  qty: 8,   daysFromNow: 280, needsRx: true },
  { code: 1010, name: "Zyrtec",       activeIngredient: "cetirizine",    price: 70,  qty: 35,  daysFromNow: 330, needsRx: false },
];

const logEl = document.getElementById("log");
const button = document.getElementById("seed-btn");
const resetButton = document.getElementById("reset-btn");

// Appends one line to the on-page log.
function log(text) {
  logEl.textContent += text + "\n";
}

// Today + n days, as a "YYYY-MM-DD" string.
function dateFromNow(n) {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return toDateStr(d);
}

// Creates the Auth account on a SECOND app (so we don't get logged in as it).
// If the account already exists, signs in instead, so we can still read its uid.
async function createAuthUser(secondaryAuth, username) {
  const email = usernameToEmail(username);
  try {
    return (await createUserWithEmailAndPassword(secondaryAuth, email, PASSWORD)).user.uid;
  } catch (err) {
    if (err.code === "auth/email-already-in-use") {
      return (await signInWithEmailAndPassword(secondaryAuth, email, PASSWORD)).user.uid;
    }
    throw err;
  }
}

// Builds ~20 sample sales spread over the current month (the last 3 are pending deliveries).
function buildSales(meds, uids) {
  const sellable = meds.filter((m) => m.qty > 0 && m.daysFromNow > 0);   // never sell expired/out-of-stock
  const today = new Date();
  const sales = [];

  for (let i = 0; i < 20; i++) {
    // Spread the sales over day 1 .. today of this month.
    const day = 1 + Math.floor((i * today.getDate()) / 20);
    const when = new Date(today.getFullYear(), today.getMonth(), day, 9 + (i % 3), (i * 7) % 60);

    // 1 or 2 different medicines per invoice.
    const picks = [sellable[i % sellable.length]];
    const second = sellable[(i * 3 + 2) % sellable.length];
    if (i % 2 === 0 && second !== picks[0]) picks.push(second);
    const items = picks.map((m) => ({ medicineId: m.id, name: m.name, qty: 1 + (i % 3), unitPrice: m.price }));

    const total = items.reduce((sum, it) => sum + it.qty * it.unitPrice, 0);
    const hasRx = picks.some((m) => m.needsRx);
    const pending = i >= 17;                     // last 3 sales are still out with the driver
    const delivery = pending || i % 5 === 0;     // some delivery orders, the rest in-store

    sales.push({
      id: `seed-sale-${i + 1}`,
      invoiceNo: 1001 + i,
      createdAt: Timestamp.fromDate(when),
      items,
      total,
      payment: pending ? "cash" : i % 3 === 0 ? "card" : "cash",
      orderType: delivery ? "delivery" : "in_store",
      status: pending ? "pending" : "completed",
      driverName: delivery ? (i % 2 === 0 ? "Mahmoud" : "Karim") : "",
      patientName: hasRx ? "Sample Patient" : "",
      doctorName: hasRx ? "Dr. Samir Fouad" : "",
      createdBy: delivery ? uids.sara : uids.ali,
      closedAt: pending ? null : Timestamp.fromDate(when),
      closedBy: pending ? null : uids.ali,
    });
  }
  return sales;
}

// Adds the demo DATA (not the users) to a batch: medicines, sales, damaged log, invoice counter.
// `uids` = { ali, sara } so the sample sales can say who created them.
function addDemoData(batch, uids) {
  // Medicines (fixed ids like med-1001 so sales can point to them)
  const meds = MEDICINES.map((m) => ({ ...m, id: `med-${m.code}` }));
  for (const m of meds) {
    batch.set(doc(db, "medicines", m.id), {
      code: m.code, name: m.name, nameLower: m.name.toLowerCase(), activeIngredient: m.activeIngredient,
      price: m.price, qty: m.qty, expiryDate: dateFromNow(m.daysFromNow), needsRx: m.needsRx,
    });
  }

  // Sales
  const sales = buildSales(meds, uids);
  for (const { id, ...data } of sales) batch.set(doc(db, "sales", id), data);

  // Damaged log (so the Expiry page has history this month)
  batch.set(doc(db, "damagedLog", "seed-log-1"), {
    medicineId: "med-1001", name: "Panadol 500", qty: 3, reason: "damaged", date: dateFromNow(0), recordedBy: "mona" });
  batch.set(doc(db, "damagedLog", "seed-log-2"), {
    medicineId: "med-1010", name: "Zyrtec", qty: 2, reason: "damaged", date: dateFromNow(0), recordedBy: "mona" });

  // Invoice counter – the next invoice number to hand out
  batch.set(doc(db, "counters", "invoices"), { next: 1001 + sales.length });
}

// RESET: deletes every medicine, sale, log row and counter, then writes the demo data again.
// The users collection and the Auth accounts are NOT touched (so changed passwords/roles stay).
async function resetDatabase() {
  if (!confirm("Reset medicines, sales and logs back to the demo data? Everything you added or sold will be lost. Users are kept.")) return;
  resetButton.disabled = true;
  try {
    // The sample sales need the uids of ali and sara – read them from the existing users.
    log("Reading users...");
    const users = (await getDocs(collection(db, "users"))).docs.map((d) => ({ uid: d.id, ...d.data() }));
    const uids = {};
    for (const name of ["ali", "sara"]) {
      const found = users.find((u) => u.username === name);
      if (!found) throw new Error(`User "${name}" not found. Run the normal seed first.`);
      uids[name] = found.uid;
    }

    // Delete the old data collections and write the demo data in one batch.
    const batch = writeBatch(db);
    for (const name of ["medicines", "sales", "damagedLog", "counters"]) {
      const snap = await getDocs(collection(db, name));
      snap.docs.forEach((d) => batch.delete(d.ref));
      log(`  clearing ${name} (${snap.size})`);
    }
    addDemoData(batch, uids);   // runs after the deletes, so the demo documents win
    await batch.commit();
    log("\nReset done. Medicines, sales, damaged log and invoice counter are back to the seed version.");
  } catch (err) {
    log("\nRESET FAILED: " + err.message);
  } finally {
    resetButton.disabled = false;
  }
}

// Main seed routine: users -> medicines -> sales -> damaged log -> invoice counter.
async function runSeed() {
  button.disabled = true;
  try {
    // Safety: refuse to run twice (it would reset stock levels).
    if ((await getDoc(doc(db, "counters", "invoices"))).exists()) {
      log("Seed already ran (counters/invoices exists). Nothing done.");
      return;
    }

    // 1) Users
    log("Creating users...");
    const secondaryAuth = getAuth(initializeApp(firebaseConfig, "seed-secondary"));
    const uids = {};
    const batch = writeBatch(db);
    for (const u of USERS) {
      uids[u.username] = await createAuthUser(secondaryAuth, u.username);
      batch.set(doc(db, "users", uids[u.username]), {
        username: u.username, fullName: u.fullName, role: u.role, active: true, createdAt: Timestamp.now(),
      });
      log(`  ${u.username} (${u.role})`);
    }

    // 2) Medicines, sales, damaged log, invoice counter
    log("Adding medicines, sample sales and log rows...");
    addDemoData(batch, uids);

    await batch.commit();
    log("\nDone! Log in with ali / sara / mona / admin, password " + PASSWORD);
    log("Now delete seed.html and js/seed.js, and change the passwords.");
  } catch (err) {
    log("\nFAILED: " + err.message);
    button.disabled = false;
  }
}

button.addEventListener("click", runSeed);
resetButton.addEventListener("click", resetDatabase);
