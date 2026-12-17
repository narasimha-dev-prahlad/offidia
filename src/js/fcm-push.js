// ---- FCM push: receive notifications even when app is closed ---------------------------------------------------
// Works when: opened over http(s) and repo-root firebase-messaging-sw.js served same-origin.
// Silently off over file (file://) or offline (existing date-chip notifications still work).
// Token kept in this browser and read via window.offidia.pushToken() (server sender sends with this token).
const FCM_SDK = 'https://www.gstatic.com/firebasejs/12.0.0'
let fcmPromise = null
let fbAppPromise = null
let fcmWired = false // onMessage wired once; a retry after a partial failure must not stack foreground handlers
/** The one shared Firebase app for FCM + Auth; a second initializeApp() would throw duplicate-app. */
async function fbApp(getApp) {
  if (!fbAppPromise) fbAppPromise = (async () => { try { return getApp() } catch { const { initializeApp } = await import(FCM_SDK + '/firebase-app.js'); return initializeApp(FCM_CONFIG) } })()
    .catch((e) => { fbAppPromise = null; throw e })
  return fbAppPromise
}
/** Registered FCM token (null if none). */
function fcmToken() { return lsGet('offidia:fcm-token', null) }
/** Check/request permission and register token. Null (no error) in unsupported environment. Initialize only once. */
async function fcmInit() {
  if (fcmPromise) return fcmPromise
  fcmPromise = (async () => {
    try {
      if (!('serviceWorker' in navigator) || !('Notification' in window) || !FCM_CONFIG) return null
      if (await Notification.requestPermission() !== 'granted') return null
      const [{ getApp }, { getMessaging, getToken, onMessage }] = await Promise.all([
        import(FCM_SDK + '/firebase-app.js'),
        import(FCM_SDK + '/firebase-messaging.js'),
      ])
      const messaging = getMessaging(await fbApp(getApp))
      let registration = await navigator.serviceWorker.register('/sw.js')
      if (!registration.active) registration = await navigator.serviceWorker.ready // getToken reads registration.pushManager: a not-yet-active registration can be undefined there (token-manager TypeError)
      if (!fcmWired) { fcmWired = true; onMessage(messaging, (payload) => { // Push received while app is open
        const n = payload.notification || {}
        registration.showNotification(n.title || 'Offidia', { body: n.body || '', icon: logoFaviconUrl(), data: payload.data || {} }).catch(() => {})
      }) }
      let token = null
      try { token = await getToken(messaging, { vapidKey: FCM_CONFIG.vapidKey, serviceWorkerRegistration: registration }) }
      catch (e) { if (!/pushManager/.test(String(e && e.message))) throw e; registration = await navigator.serviceWorker.ready; token = await getToken(messaging, { vapidKey: FCM_CONFIG.vapidKey, serviceWorkerRegistration: registration }) }
      if (token) {
        const prev = fcmToken()
        lsSet('offidia:fcm-token', token)
        if (typeof mongoApi === 'function') { try { await mongoApi('/api/push/register', { method: 'PUT', json: { token, platform: 'web', utcOffsetMin: -new Date().getTimezoneOffset() } }) } catch {} 
          if (prev && prev !== token) { try { await mongoApi('/api/push/register', { method: 'DELETE', json: { token: prev } }) } catch {} } } // Rotated token: drop the stale row or every test send fails NotRegistered on it
      }
      return token || null
    } catch { return null }
  })().then((t) => { if (!t) fcmPromise = null; return t }) // Denied/failed stays retryable this session (the Allow button re-runs it)
  return fcmPromise
}
