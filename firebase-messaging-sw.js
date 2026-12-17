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

// Keep in sync with LOGO_SVG in src/js/logo.js if the artwork changes.
const OFFIDIA_ICON = 'data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%2284%2066%20354%20384%22%3E%3Cdefs%3E%3ClinearGradient%20id%3D%22g%22%20x1%3D%220%22%20y1%3D%220%22%20x2%3D%220.35%22%20y2%3D%221%22%3E%3Cstop%20offset%3D%220%22%20stop-color%3D%22%23FFEA4D%22%2F%3E%3Cstop%20offset%3D%221%22%20stop-color%3D%22%23FFC400%22%2F%3E%3C%2FlinearGradient%3E%3C%2Fdefs%3E%3Crect%20x%3D%22132%22%20y%3D%2288%22%20width%3D%22284%22%20height%3D%22340%22%20rx%3D%2224%22%20fill%3D%22url%28%23g%29%22%2F%3E%3Crect%20x%3D%22196%22%20y%3D%22134%22%20width%3D%22168%22%20height%3D%2250%22%20rx%3D%2214%22%20fill%3D%22%23FFBE3C%22%2F%3E%3Crect%20x%3D%22162%22%20y%3D%22380%22%20width%3D%22224%22%20height%3D%2220%22%20rx%3D%2210%22%20fill%3D%22%23F7DEEF%22%2F%3E%3Cg%20fill%3D%22none%22%20stroke%3D%22%23C9C9D4%22%20stroke-width%3D%2217%22%20stroke-linecap%3D%22round%22%3E%3Cpath%20d%3D%22M140%20124%20A26%2026%200%201%200%20140%20176%22%2F%3E%3Cpath%20d%3D%22M140%20192%20A26%2026%200%201%200%20140%20244%22%2F%3E%3Cpath%20d%3D%22M140%20260%20A26%2026%200%201%200%20140%20312%22%2F%3E%3Cpath%20d%3D%22M140%20328%20A26%2026%200%201%200%20140%20380%22%2F%3E%3C%2Fg%3E%3C%2Fsvg%3E'

messaging.onBackgroundMessage((payload) => {
  const n = payload.notification || {}
  self.registration.showNotification(n.title || 'Offidia', { body: n.body || '', icon: OFFIDIA_ICON, data: payload.data || {} })
})
