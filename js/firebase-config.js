// ============================================================
// Firebase configuration + shared Firebase objects.
//
// WHERE TO PASTE YOUR CONFIG:
//   Firebase Console -> Project settings (gear icon) -> "Your apps"
//   -> Web app (</>) -> "SDK setup and configuration" -> choose "Config"
//   Copy the values and replace the two PASTE_... placeholders below.
//   (projectId and messagingSenderId are already filled in for this project.)
// ============================================================
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

export const firebaseConfig = {
  apiKey: "AIzaSyD0nhsN7oaiQNf9gF3Kt7tBYSfaz1uxphM",
  authDomain: "pharmacy-system-f3e54.firebaseapp.com",
  projectId: "pharmacy-system-f3e54",
  storageBucket: "pharmacy-system-f3e54.firebasestorage.app",
  messagingSenderId: "162395115102",
  appId: "1:162395115102:web:5aec0f320da0b19e206ecf",
};

// Main Firebase app + the two services every page uses.
export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);
