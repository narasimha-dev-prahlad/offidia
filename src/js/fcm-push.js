// ---- FCM 푸시: 앱이 닫혀 있어도 알림 받기 ---------------------------------------------------
// 동작 조건: http(s)로 열렸고, 저장소 루트의 firebase-messaging-sw.js가 같은 출처로 서빙될 때.
// 파일(file://)·오프라인으로는 조용히 꺼진다(기존 날짜 칩 알림은 그대로 동작).
// 토큰은 이 브라우저에 두고 window.offidia.pushToken()으로 읽는다(서버 발송 쪽이 이 토큰으로 보낸다).
const FCM_SDK = 'https://www.gstatic.com/firebasejs/12.0.0'
let fcmPromise = null
/** 등록된 FCM 토큰(없으면 null). */
function fcmToken() { return lsGet('offidia:fcm-token', null) }
/** 권한을 확인·요청하고 토큰을 등록한다. 안 되는 환경이면 null(오류 없음). 한 번만 초기화한다. */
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
      onMessage(messaging, (payload) => { // 앱이 열려 있을 때 온 푸시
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
