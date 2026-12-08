# PharmaDesk – Pharmacy Management System

University project · FCI – Tanta University.
Plain HTML + CSS + vanilla JavaScript (ES modules) + Firebase. No framework, no build step.

## Roles

| Role | Can open | Can do |
|---|---|---|
| **Pharmacist** | Sales, Medicines | Search, build invoices, in-store checkout, "Mark collected" for delivery orders. Medicines are read-only. |
| **Assistant** | Deliveries, Medicines | Create delivery orders (saved as *pending* with the driver's name). Add a new medicine / receive a batch from a supplier. |
| **Accountant** | Medicines, Expiry, Reports | Enter supplier invoices (update stock). Withdraw expired stock + log damaged units. Monthly reports, daily invoice review, Excel export. |
| **Manager** | Everything + Users | Everything above, plus create users, change roles, deactivate accounts, delete medicines. |

The sidebar only shows the pages of the role. Opening another page directly sends you back to your first page.
The same permissions are enforced in `firestore.rules`.

## 1. Create the Firebase project

1. Go to <https://console.firebase.google.com> → **Add project** (this project uses `pharmacy-system-f3e54`).
2. **Authentication** → *Get started* → *Sign-in method* → enable **Email/Password**.
3. **Firestore Database** → *Create database*. Pick a location. Start in **test mode** (needed once, for the seed).
4. **Project settings** (gear icon) → *Your apps* → add a **Web app** (`</>`) → copy the config.

## 2. Paste your config

Open [`js/firebase-config.js`](js/firebase-config.js) and put your `apiKey` and `appId` (and the other values if you use a different project). Also check `.firebaserc` has your project id.

## 3. Run locally

```bash
npx serve .
```

Then open <http://localhost:3000>. (ES modules need a web server – double-clicking the HTML files will not work.)
Alternative with the Firebase emulator: `firebase emulators:start --only hosting`.

## 4. Seed the demo data (once)

1. With Firestore still in test mode, open <http://localhost:3000/seed.html> and click **Run seed**.
2. It creates 4 users, 10 medicines, ~20 sample sales and a few log rows.

| Username | Role | Password |
|---|---|---|
| ali | pharmacist | 123456 |
| sara | assistant | 123456 |
| mona | accountant | 123456 |
| admin | manager | 123456 |

> **Change these passwords** (or delete the accounts and create your own on the Users page) before showing the app to anyone.

3. **Delete `seed.html` and `js/seed.js`** when it is done.

## 5. Publish the security rules

Firebase Console → Firestore → **Rules**, paste the content of [`firestore.rules`](firestore.rules) and **Publish**
(or run `firebase deploy --only firestore:rules`). Do this *after* the seed – the rules block the seed's writes.

## 6. Deploy

```bash
npm install -g firebase-tools
firebase login
firebase deploy --only hosting,firestore:rules
```

The site is served at `https://pharmacy-system-f3e54.web.app`.

## File map

| File | What it does |
|---|---|
| `index.html` | Login page |
| `sales.html` · `deliveries.html` · `medicines.html` · `expiry.html` · `reports.html` · `users.html` | The pages |
| `css/style.css` | All styling. Figma colour variables are the CSS variables at the top. |
| `js/firebase-config.js` | Firebase config + `auth` and `db` objects |
| `js/auth.js` | Login, logout, page guard, role → pages table |
| `js/ui.js` | Sidebar, tags, alerts, formatting, small shared Firestore readers, Excel helper |
| `js/invoice.js` | The invoice builder shared by Sales and Deliveries (search, steppers, checkout transaction, pending list). One file so the two pages don't duplicate code. |
| `js/sales.js` · `deliveries.js` · `medicines.js` · `expiry.js` · `reports.js` · `users.js` | One script per page |
| `firestore.rules` | Security rules |
| `seed.html` + `js/seed.js` | One-time demo data (delete afterwards) |

## Use cases → page → function → collection

| Use case | Page | JS function | Firestore collection |
|---|---|---|---|
| Log in with username + password | `index.html` | `login()` in `auth.js` | `users` (+ Firebase Auth) |
| Log out | all pages | `logout()` in `auth.js` | – |
| Role-based access (page guard + sidebar) | all pages | `requirePage()`, `pagesForRole()` in `auth.js`; `renderSidebar()` in `ui.js` | `users` |
| Search a medicine by name or code | Sales, Deliveries | `renderSearch()` in `invoice.js` | `medicines` |
| Block expired medicine (red alert) | Sales, Deliveries | `addToInvoice()` in `invoice.js` | `medicines` |
| Warn about medicine expiring in ≤ 60 days | Sales, Deliveries | `renderSearch()`, `renderInvoice()` in `invoice.js` | `medicines` |
| Out-of-stock cannot be added; +/− limited to stock | Sales, Deliveries | `addToInvoice()`, `changeQty()` in `invoice.js` | `medicines` |
| Prescription (Rx) needs patient + doctor | Sales, Deliveries | `checkout()` in `invoice.js` | `sales` |
| Complete a sale (transaction) | Sales | `checkout()` in `invoice.js` | `sales`, `medicines`, `counters` |
| Create a delivery order (pending, with driver) | Deliveries | `checkout()` in `invoice.js` | `sales`, `medicines`, `counters` |
| List pending deliveries | Sales, Deliveries | `loadPending()` in `invoice.js` | `sales` |
| Mark a delivery collected | Sales | `markCollected()` in `invoice.js` | `sales` |
| View stock list, filter low stock / Rx | Medicines | `renderTable()` in `medicines.js` | `medicines` |
| Receive from supplier (new medicine or add quantity) | Medicines | `receiveFromSupplier()` in `medicines.js` | `medicines` |
| Delete a medicine (manager) | Medicines | delete handler in `medicines.js` | `medicines` |
| See expired and expiring stock | Expiry | `refresh()` in `expiry.js` | `medicines` |
| Withdraw expired stock and log it | Expiry | `withdraw()` in `expiry.js` | `medicines`, `damagedLog` |
| Log damaged quantity | Expiry | `logDamaged()` in `expiry.js` | `medicines`, `damagedLog` |
| Monthly summary + best sellers | Reports | `renderSummary()` in `reports.js` | `sales` |
| Low stock report | Reports | `renderLowStock()` in `reports.js` | `medicines` |
| Daily invoice review | Reports | `renderInvoices()` in `reports.js` | `sales` |
| Export to Excel | Reports, Medicines | `exportExcel()` in `reports.js`; `downloadExcel()` in `ui.js` | `medicines`, `sales`, `damagedLog` |
| Create a user | Users | `createUser()` in `users.js` (second Firebase app) | `users` (+ Firebase Auth) |
| Change role / deactivate a user | Users | edit form handler in `users.js` | `users` |

> The table is based on the features listed in the project brief; adjust the names if your project document uses different use-case titles.

## Firestore data model

```
users/{uid}        username, fullName, role, active, createdAt
medicines/{id}     code, name, nameLower, activeIngredient, price, qty, expiryDate ("YYYY-MM-DD"), needsRx
sales/{id}         invoiceNo, createdAt, items[{medicineId,name,qty,unitPrice}], total, payment, orderType,
                   status, driverName, patientName, doctorName, createdBy, closedAt, closedBy
damagedLog/{id}    medicineId, name, qty, reason ("expired"|"damaged"), date, recordedBy (username)
counters/invoices  next
```

## Notes for the discussion

- **Checkout is a transaction** (`checkout()` in `js/invoice.js`): it re-reads every medicine, checks stock and expiry, subtracts the quantities, bumps `counters/invoices` and writes the sale in one atomic step. Two cashiers selling the last box at the same time cannot make stock negative.
- **Usernames** are turned into emails (`ali` → `ali@pharmadesk.app`) in `usernameToEmail()` because Firebase Auth needs an email.
- **Creating users** uses a second Firebase app instance so the manager's own session is not replaced by the new user's.
- **Deactivating** a user sets `active: false`. The page guard and the Firestore rules both refuse inactive accounts.
- Pending delivery orders do not count as income in Reports until they are marked collected.
