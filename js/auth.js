// ============================================================
// auth.js – login, logout, current user + role, and the page guard.
// ============================================================
import {
  signInWithEmailAndPassword, signOut, onAuthStateChanged,
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { doc, getDoc } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { auth, db } from "./firebase-config.js";

// Which pages each role may open. The ORDER of this list is also the order of the sidebar.
export const PAGES = [
  { key: "sales",      label: "Sales",      file: "sales.html",      roles: ["pharmacist", "manager"] },
  { key: "deliveries", label: "Deliveries", file: "deliveries.html", roles: ["assistant", "manager"] },
  { key: "medicines",  label: "Medicines",  file: "medicines.html",  roles: ["pharmacist", "assistant", "accountant", "manager"] },
  { key: "expiry",     label: "Expiry",     file: "expiry.html",     roles: ["accountant", "manager"] },
  { key: "reports",    label: "Reports",    file: "reports.html",    roles: ["accountant", "manager"] },
  { key: "users",      label: "Users",      file: "users.html",      roles: ["manager"] },
];

// Users type a username, but Firebase Auth needs an email, so we add a fixed domain.
export function usernameToEmail(username) {
  return username.trim().toLowerCase() + "@pharmadesk.app";
}

// Returns the list of pages a role is allowed to open (used by the sidebar).
export function pagesForRole(role) {
  return PAGES.filter((p) => p.roles.includes(role));
}

// Returns the first page a role can open (where we send people after login).
export function homePageFor(role) {
  const pages = pagesForRole(role);
  return pages.length ? pages[0].file : "index.html";
}

// Reads the user's profile (fullName, role, active...) from Firestore: users/{uid}.
// Returns null if there is no profile OR if Firestore refuses to show it (deactivated users).
async function loadProfile(uid) {
  try {
    const snap = await getDoc(doc(db, "users", uid));
    return snap.exists() ? { uid, ...snap.data() } : null;
  } catch (err) {
    if (err.code === "permission-denied") return null;   // rules hide the profile of inactive users
    throw err;
  }
}

// Logs in with username + password. Returns the profile, or throws an Error with a friendly message.
export async function login(username, password) {
  try {
    const cred = await signInWithEmailAndPassword(auth, usernameToEmail(username), password);
    const profile = await loadProfile(cred.user.uid);
    if (!profile || !profile.active) throw new Error("This account is deactivated or has no profile. Ask the manager.");
    return profile;
  } catch (err) {
    await signOut(auth);   // never stay half logged-in
    // Only real "bad credentials" errors become the friendly message.
    const badCredentials = ["auth/invalid-credential", "auth/user-not-found", "auth/wrong-password", "auth/invalid-email"];
    if (badCredentials.includes(err.code)) throw new Error("Wrong username or password");
    // Anything else (auth not enabled, network, permissions...) is shown as-is so it can be fixed.
    throw new Error(err.code ? `${err.message} (${err.code})` : err.message);
  }
}

// Logs the current user out and goes back to the login page.
export async function logout() {
  await signOut(auth);
  window.location.href = "index.html";
}

// Waits for Firebase to tell us who is logged in (it restores the session asynchronously).
function waitForAuthUser() {
  return new Promise((resolve) => {
    const stop = onAuthStateChanged(auth, (user) => { stop(); resolve(user); });
  });
}

// PAGE GUARD – call this first on every page except the login page.
// Not logged in / deactivated -> login page. Wrong role -> that role's first page.
// Otherwise resolves with the profile { uid, username, fullName, role, ... }.
export async function requirePage(pageKey) {
  const fbUser = await waitForAuthUser();
  if (!fbUser) { window.location.href = "index.html"; return new Promise(() => {}); }

  const profile = await loadProfile(fbUser.uid);
  if (!profile || !profile.active) {
    await signOut(auth);
    window.location.href = "index.html";
    return new Promise(() => {});   // stop the page script from continuing
  }

  const page = PAGES.find((p) => p.key === pageKey);
  if (!page.roles.includes(profile.role)) {
    window.location.href = homePageFor(profile.role);
    return new Promise(() => {});
  }
  return profile;
}

// Used by the login page: if someone is already logged in, skip the form.
export async function redirectIfLoggedIn() {
  const fbUser = await waitForAuthUser();
  if (!fbUser) return;
  const profile = await loadProfile(fbUser.uid);
  if (profile && profile.active) window.location.href = homePageFor(profile.role);
}
