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
    const isShell = url.pathname === '/' || url.pathname === '/index.html' || url.pathname === '/offidia.html'
    e.respondWith((async () => {
      const c = await caches.open(INDEX_CACHE)
      const cached = isShell ? await c.match('/') : null
      const cachedCopy = cached ? cached.clone() : null
      const revalidate = (async () => {
        try {
          const res = await fetch(req)
          if (res.ok && !res.redirected && isShell) {
            let changed = false
            let version = ''
            let build = ''
            if (cachedCopy) {
              const oldTxt = await cachedCopy.text().catch(() => '')
              const newTxt = await res.clone().text().catch(() => '')
              const buildRe = /window\.__OFFIDIA_BUILD\s*=\s*"([^"]+)"/
              const verRe = /const APP_VERSION = '([^']+)'/
              const oldB = (buildRe.exec(oldTxt) || [])[1] || ''
              const newB = (buildRe.exec(newTxt) || [])[1] || ''
              build = newB
              version = (verRe.exec(newTxt) || [])[1] || ''
              if (oldB && newB) changed = oldB !== newB
              else if (cachedCopy.headers.get('etag') && res.headers.get('etag')) changed = cachedCopy.headers.get('etag') !== res.headers.get('etag')
              else changed = !!oldTxt && !!newTxt && oldTxt !== newTxt
            }
            await c.put('/', res.clone())
            if (cachedCopy && changed) {
              const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
              for (const client of clients) client.postMessage({ type: 'OFFIDIA_UPDATE_READY', version, build })
            }
          }
          return res
        } catch {
          return cached || (await caches.match('/offidia.html')) || (await caches.match('/index.html')) || Response.error()
        }
      })()
      if (cached) { e.waitUntil(revalidate.then(() => {})); return cached }
      return revalidate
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
