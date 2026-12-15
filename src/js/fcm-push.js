// ---- FCM push: receive notifications even when app is closed ---------------------------------------------------
// Works when: opened over http(s) and repo-root firebase-messaging-sw.js served same-origin.
// Silently off over file (file://) or offline (existing date-chip notifications still work).
// Token kept in this browser and read via window.offidia.pushToken() (server sender sends with this token).
const FCM_SDK = 'https://www.gstatic.com/firebasejs/12.0.0'
let fcmPromise = null
/** Registered FCM token (null if none). */
function fcmToken() { return lsGet('offidia:fcm-token', null) }
/** Check/request permission and register token. Null (no error) in unsupported environment. Initialize only once. */
async function fcmInit() {
  if (fcmPromise) return fcmPromise
  fcmPromise = (async () => {
    try {
      if (!('serviceWorker' in navigator) || !('Notification' in window) || !FCM_CONFIG) return null
      if (await Notification.requestPermission() !== 'granted') return null
      const [{ initializeApp }, { getMessaging, getToken, onMessage }] = await Promise.all([
        import(FCM_SDK + '/firebase-app.js'),
        import(FCM_SDK + '/firebase-messaging.js'),
      ])
      const messaging = getMessaging(initializeApp(FCM_CONFIG))
      const registration = await navigator.serviceWorker.register('/firebase-messaging-sw.js')
      onMessage(messaging, (payload) => { // Push received while app is open
        const n = payload.notification || {}
        registration.showNotification(n.title || 'Offidia', { body: n.body || '', data: payload.data || {} }).catch(() => {})
      })
      const token = await getToken(messaging, { vapidKey: FCM_CONFIG.vapidKey, serviceWorkerRegistration: registration })
      if (token) lsSet('offidia:fcm-token', token)
      return token || null
    } catch { return null }
  })()
  return fcmPromise
}
