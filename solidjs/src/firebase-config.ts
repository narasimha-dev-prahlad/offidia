// Public Firebase web client settings (not secret), copied from the legacy
// app (../src/js/firebase-config.js). Used for Google sign-in (sync token)
// and FCM push registration via the Firebase CDN SDK.
export const FIREBASE_CONFIG = {
  apiKey: 'AIzaSyAOGMu7Xw2kARIn5btKdiuvXzK0f1ZKgLs',
  authDomain: 'offidia-notes.firebaseapp.com',
  projectId: 'offidia-notes',
  storageBucket: 'offidia-notes.firebasestorage.app',
  messagingSenderId: '630476566040',
  appId: '1:630476566040:web:6f86daf7d22b1dd18a1d6d',
  measurementId: 'G-N3B0B3M76H',
  vapidKey: 'BHa9RUyw_JZaB3ZENRIOsA8VQGGDW4je0p7fFvesIxqDUKhU6vh2cYGkmTDsPuzbxCSmLWkQKcG-N9EdVltdVlY',
}

export const FCM_SDK = 'https://www.gstatic.com/firebasejs/12.0.0'
