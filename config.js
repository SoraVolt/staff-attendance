// Fill these in during setup (see SETUP.md).
// 1. Firebase console → Project settings → Your apps → Web app → "SDK setup and configuration" → Config.
//    These values are not secret; they only identify your Firebase project.
export const firebaseConfig = {
  apiKey: "AIzaSyAYSuooaCnjoErRX7bLlZx8pDaziKPNjqQ",
  authDomain: "staff-attendance-b3af8.firebaseapp.com",
  projectId: "staff-attendance-b3af8",
  storageBucket: "staff-attendance-b3af8.firebasestorage.app",
  messagingSenderId: "119043050421",
  appId: "1:119043050421:web:a160efe786ad4bde13e7fc"
};

// 2. The owner's account IDs: Firebase console → Authentication → Users → "User UID".
//    They must match the IDs in firestore.rules. They are not secret.
export const OWNER_UIDS = ["jo7dEdKIJpQQIejn2xwI1V8lMKl1"];

// Used only for local testing with the Firebase emulator. Leave false.
export const USE_EMULATOR = false;

// Office internet check: needs Firebase's paid Blaze plan (see SETUP.md). Leave false on the free plan.
export const NET_CHECK = false;
