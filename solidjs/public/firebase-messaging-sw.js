// Offidia FCM service worker.
// Must be served from the origin root next to offidia.html (service worker scope).
// Single-file downloads do not include this file; push registration then stays off
// and in-app reminders keep working as before.
/* global importScripts, firebase, self */
importScripts('https://www.gstatic.com/firebasejs/12.0.0/firebase-app-compat.js')
importScripts('https://www.gstatic.com/firebasejs/12.0.0/firebase-messaging-compat.js')

firebase.initializeApp({
  apiKey: 'AIzaSyAOGMu7Xw2kARIn5btKdiuvXzK0f1ZKgLs',
  authDomain: 'offidia-notes.firebaseapp.com',
  projectId: 'offidia-notes',
  storageBucket: 'offidia-notes.firebasestorage.app',
  messagingSenderId: '630476566040',
  appId: '1:630476566040:web:6f86daf7d22b1dd18a1d6d',
})

const messaging = firebase.messaging()

messaging.onBackgroundMessage((payload) => {
  const n = payload.notification || {}
  self.registration.showNotification(n.title || 'Offidia', { body: n.body || '', data: payload.data || {} })
})
