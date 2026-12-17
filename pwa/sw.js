/* global importScripts, firebase, self, caches, fetch */
// Offidia PWA + FCM service worker (single SW at origin root).
const VERSION = 'offidia-pwa-v1'
const INDEX_CACHE = 'index-cache'
try {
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
  firebase.messaging().onBackgroundMessage((payload) => {
    const n = payload.notification || {}
    self.registration.showNotification(n.title || 'Offidia', { body: n.body || '', icon: '/icon-192.png', data: payload.data || {} })
  })
} catch { /* Push unavailable; PWA caching below still works. */ }
const STATIC_RE = /\.(?:js|css|png|jpg|jpeg|gif|svg|webp|ico|woff2?|ttf|webmanifest)$/i
self.addEventListener('install', (e) => { e.waitUntil(self.skipWaiting()) })
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== VERSION && k !== INDEX_CACHE) await caches.delete(k)
    await self.clients.claim()
  })())
})
self.addEventListener('fetch', (e) => {
  const req = e.request
  if (req.method !== 'GET') return
  let url
  try { url = new URL(req.url) } catch { return }
  if (url.origin !== self.location.origin) return
  if (req.mode === 'navigate' || req.destination === 'document') {
    e.respondWith((async () => {
      try {
        const res = await fetch(req)
        if (res.ok && (url.pathname === '/' || url.pathname === '/index.html' || url.pathname === '/offidia.html')) { const c = await caches.open(INDEX_CACHE); await c.put('/', res.clone()) }
        return res
      } catch {
        const c = await caches.open(INDEX_CACHE)
        return (await c.match('/')) || (await caches.match('/offidia.html')) || (await caches.match('/index.html')) || Response.error()
      }
    })())
    return
  }
  const isStatic = ['script', 'style', 'image', 'font', 'manifest'].includes(req.destination) || STATIC_RE.test(url.pathname)
  if (!isStatic) return
  e.respondWith((async () => {
    const cache = await caches.open(VERSION)
    const cached = await cache.match(req)
    const fetched = fetch(req).then((res) => { if (res.ok) cache.put(req, res.clone()).catch(() => {}); return res }).catch(() => cached)
    e.waitUntil(fetched.then(() => {}))
    return cached || fetched
  })())
})
