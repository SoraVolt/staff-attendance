// Fill these in during setup (see SETUP.md).
// 1. Firebase console → Project settings → Your apps → Web app → "SDK setup and configuration" → Config.
//    These values are not secret; they only identify your Firebase project.
export const firebaseConfig = {
  apiKey: "PASTE_API_KEY",
  authDomain: "PASTE_PROJECT_ID.firebaseapp.com",
  projectId: "PASTE_PROJECT_ID",
  storageBucket: "PASTE_PROJECT_ID.appspot.com",
  messagingSenderId: "PASTE_SENDER_ID",
  appId: "PASTE_APP_ID"
};

// 2. The owner's email, in lowercase. It must match the email in firestore.rules.
export const OWNER_EMAIL = "owner@example.com";

// Used only for local testing with the Firebase emulator. Leave false.
export const USE_EMULATOR = false;
