// ============================================================
// users.js – manager only: list accounts, create users, change role, deactivate.
// ============================================================
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth, createUserWithEmailAndPassword, signOut,
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  collection, doc, getDocs, setDoc, updateDoc, serverTimestamp,
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { firebaseConfig, db } from "./firebase-config.js";
import { PAGES, usernameToEmail } from "./auth.js";
import { initPage, tag, escapeHtml, formatDate, toDateStr, showAlert, clearAlert } from "./ui.js";

const me = await initPage("users");

// A SECOND Firebase app, used only to create Auth accounts. Creating a user signs that user in,
// so doing it on the main app would log the manager out. The second app has its own session.
const secondaryAuth = getAuth(initializeApp(firebaseConfig, "secondary"));

let users = [];
let editingUid = null;   // uid of the user in the Edit card (null = card hidden)

// ---------- Drawing ----------

// Role -> tag colour (pharmacist green, manager amber, others grey).
function roleTag(role) {
  const label = role.charAt(0).toUpperCase() + role.slice(1);
  return tag(role === "pharmacist" ? "ok" : role === "manager" ? "warn" : "neutral", label);
}

// Reads all users from Firestore and redraws the accounts table.
async function refresh() {
  const snap = await getDocs(collection(db, "users"));
  users = snap.docs.map((d) => ({ uid: d.id, ...d.data() })).sort((a, b) => a.username.localeCompare(b.username));

  document.getElementById("active-count").textContent = `${users.filter((u) => u.active).length} ACTIVE`;
  document.getElementById("users-table").innerHTML = `
    <table class="table">
      <thead><tr><th>USERNAME</th><th>FULL NAME</th><th>ROLE</th><th>STATUS</th><th>CREATED</th><th></th></tr></thead>
      <tbody>${users.map((u) => `
        <tr>
          <td class="num">${escapeHtml(u.username)}</td>
          <td class="name">${escapeHtml(u.fullName)}</td>
          <td>${roleTag(u.role)}</td>
          <td>${u.active ? tag("ok", "Active") : tag("bad", "Deactivated")}</td>
          <td class="num muted-num">${u.createdAt ? formatDate(toDateStr(u.createdAt.toDate())) : "—"}</td>
          <td><button class="btn btn-secondary btn-sm" data-edit="${u.uid}">Edit</button></td>
        </tr>`).join("")}</tbody>
    </table>`;
}

// Permissions grid: one row per role, one column per page. Built from PAGES so it always matches the real rules.
function renderPermissions() {
  const roles = ["pharmacist", "assistant", "accountant", "manager"];
  document.getElementById("permissions-table").innerHTML = `
    <table class="table">
      <thead><tr><th>ROLE</th>${PAGES.map((p) => `<th>${p.label.toUpperCase()}</th>`).join("")}</tr></thead>
      <tbody>${roles.map((role) => `
        <tr>
          <td class="name">${role.charAt(0).toUpperCase() + role.slice(1)}</td>
          ${PAGES.map((p) => {
            if (!p.roles.includes(role)) return '<td class="num muted-num">—</td>';
            const view = role === "pharmacist" && p.key === "medicines";   // pharmacist can only read medicines
            return `<td class="num ${view ? "" : "yes"}">${view ? "VIEW" : "YES"}</td>`;
          }).join("")}
        </tr>`).join("")}</tbody>
    </table>`;
}

// ---------- Add user ----------

// Creates the Auth account (on the secondary app) and then the Firestore profile users/{uid}.
async function createUser({ username, fullName, password, role }) {
  const cred = await createUserWithEmailAndPassword(secondaryAuth, usernameToEmail(username), password);
  await signOut(secondaryAuth);   // the secondary app doesn't need to stay logged in
  await setDoc(doc(db, "users", cred.user.uid), {
    username, fullName, role, active: true, createdAt: serverTimestamp(),
  });
}

document.getElementById("add-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const alertBox = document.getElementById("add-alert");
  clearAlert(alertBox);

  const data = {
    username: document.getElementById("u-username").value.trim().toLowerCase(),
    fullName: document.getElementById("u-fullname").value.trim(),
    password: document.getElementById("u-password").value,
    role: document.getElementById("u-role").value,
  };
  if (!/^[a-z0-9._-]{3,}$/.test(data.username)) {
    return showAlert(alertBox, "bad", "Invalid username", "Use at least 3 letters, numbers, dots or dashes (no spaces).");
  }
  if (data.password.length < 6) return showAlert(alertBox, "bad", "Password must be at least 6 characters.");

  try {
    await createUser(data);
    event.target.reset();
    showAlert(alertBox, "ok", "User created", `${data.username} can log in now.`);
    await refresh();
  } catch (err) {
    const message = err.code === "auth/email-already-in-use" ? "That username is already taken." : err.message;
    showAlert(alertBox, "bad", "Could not create user", message);
  }
});

// ---------- Edit user (role + active) ----------

// Table "Edit" button: fills the Edit card with that user's current values.
document.getElementById("users-table").addEventListener("click", (event) => {
  const button = event.target.closest("[data-edit]");
  if (!button) return;
  const u = users.find((x) => x.uid === button.dataset.edit);
  editingUid = u.uid;
  document.getElementById("edit-username").textContent = u.username;
  document.getElementById("e-role").value = u.role;
  document.getElementById("e-active").value = String(u.active);
  // The manager can't demote or deactivate their own account (they would lock themselves out).
  const isSelf = u.uid === me.uid;
  document.getElementById("e-role").disabled = isSelf;
  document.getElementById("e-active").disabled = isSelf;
  clearAlert(document.getElementById("edit-alert"));
  document.getElementById("edit-card").classList.remove("hidden");
});

document.getElementById("edit-cancel").addEventListener("click", () => {
  document.getElementById("edit-card").classList.add("hidden");
  editingUid = null;
});

// Saves the new role / active flag to users/{uid}.
document.getElementById("edit-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const alertBox = document.getElementById("edit-alert");
  try {
    await updateDoc(doc(db, "users", editingUid), {
      role: document.getElementById("e-role").value,
      active: document.getElementById("e-active").value === "true",
    });
    showAlert(alertBox, "ok", "Saved");
    await refresh();
  } catch (err) {
    showAlert(alertBox, "bad", "Could not save", err.message);
  }
});

renderPermissions();
await refresh();
