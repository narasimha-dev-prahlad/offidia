'use strict'

// Mobile shell: OTA updates + native notifications only. Documents live in MongoDB (src/js/sync-mongo.js);
// there is no local library and no WebDAV in the app.
window.offidiaMobile = (() => {
  const { App, PushNotifications, LocalNotifications } = window.Capacitor.Plugins
  // OTA is disabled: no OTA server route exists and the update UI is suppressed, so updates ship as rebuilt APKs.
  // Re-enabling it needs the server route + badge/flush-first UI as one package, with its own namespaced keys/paths
  // (shared Preferences with the retired mobile/ app: never pick up an old OTA payload).
  let renderer = null
  const prepare = Promise.resolve() // Nothing downloaded to apply at cold open
  let pendingMeta = null // Never set while OTA is disabled
  let onPending = null

  const pushReady = { done: false }
  const hashId = (key) => { let h = 0; for (const c of String(key)) h = (h * 31 + c.charCodeAt(0)) | 0; return (Math.abs(h) % 2147483000) + 1 }
  async function setupPush() {
    if (pushReady.done || !PushNotifications) return
    pushReady.done = true
    try {
      if (PushNotifications.createChannel) await PushNotifications.createChannel({ id: 'reminders', name: 'Reminders', description: 'Reminder notifications', importance: 5, sound: 'default', visibility: 1 })
      const perm = await PushNotifications.requestPermissions()
      if (perm && perm.receive !== 'granted') return
      await PushNotifications.addListener('registration', ({ value }) => {
        try { localStorage.setItem('offidia:fcm-token', JSON.stringify(value)) } catch {}
        try { window.dispatchEvent(new CustomEvent('offidia:push-token', { detail: { token: value, platform: 'android' } })) } catch {}
      })
      await PushNotifications.addListener('registrationError', () => {})
      await PushNotifications.addListener('pushNotificationActionPerformed', (action) => {
        const pageId = action?.notification?.data?.pageId
        if (pageId) { if (renderer?.openPage) renderer.openPage(pageId); else location.hash = '#p/' + encodeURIComponent(pageId) }
      })
      await PushNotifications.register()
    } catch {}
  }
  const native = () => { try { return window.Capacitor?.Plugins?.OffidiaNative || null } catch { return null } }
  async function syncTriggers() {
    const n = native()
    if (!n) return
    try { const lr = await n.consumeLaunchPageId?.(); const pid = lr?.pageId; if (pid) { if (renderer?.openPage) renderer.openPage(pid); else location.hash = '#p/' + encodeURIComponent(pid) } } catch {}
    if (!renderer?.appTriggers) return
    try {
      const rules = (renderer.appTriggers() || []).map((r) => ({ pkg: r.pkg, txt: r.txt || r.text || '', pageId: r.pageId, title: r.pageTitle || '', notBefore: r.notBefore || 0 }))
      await n.setRules({ rules, enabled: rules.length > 0 }).catch(() => {})
      if (rules.length) await n.startMonitor().catch(() => {})
      else await n.stopMonitor?.().catch(() => {})
    } catch {}
  }
  let localListening = false
  async function rescheduleLocal() {
    if (!LocalNotifications || !renderer?.reminders) return
    try {
      if (!localListening) {
        localListening = true
        await LocalNotifications.addListener('localNotificationActionPerformed', (e) => {
          const pageId = e?.notification?.extra?.pageId
          if (pageId) { if (renderer?.openPage) renderer.openPage(pageId); else location.hash = '#p/' + encodeURIComponent(pageId) }
        })
      }
      const perm = await LocalNotifications.checkPermissions?.()
      if (!perm || perm.display !== 'granted') {
        const asked = await LocalNotifications.requestPermissions()
        if (!asked || asked.display !== 'granted') return
      }
      const pending = await LocalNotifications.getPending()
      if (pending?.notifications?.length) await LocalNotifications.cancel({ notifications: pending.notifications.map((n) => ({ id: n.id })) })
      const now = Date.now()
      const list = (renderer.reminders() || []).filter((r) => r && Number.isFinite(r.at) && r.at > now - 60000).slice(0, 64)
      if (!list.length) return
      await LocalNotifications.schedule({ notifications: list.map((r) => ({
        id: hashId(r.key),
        title: '🔔 ' + (r.pageTitle || 'Offidia'),
        body: r.text || '',
        channelId: 'reminders',
        extra: { key: r.key, pageId: r.pageId || null, blockId: r.blockId || null },
        schedule: { at: new Date(Math.max(r.at, now + 1000)), allowWhileIdle: true },
      })) })
    } catch {}
  }

  return {
    prepare,
    onUpdate(cb) { onPending = cb; if (pendingMeta) cb(pendingMeta) },
    async applyUpdate() { /* OTA disabled: nothing to apply */ },
    async start(api) {
      renderer = api
      try { await api.boot({}) } catch { /* Boot failed */ }
      await App.addListener('appStateChange', ({ isActive }) => { if (isActive) { void rescheduleLocal(); void syncTriggers() } })
      await App.addListener('backButton', async ({ canGoBack }) => {
        let consumed = false
        try { consumed = await renderer?.onBack?.() } catch { consumed = true } // A throwing layer must not fall through to exit
        if (consumed) return
        if (canGoBack && !history.state?.offidiaRoot) { history.back(); return }
        if (await renderer?.exitFlush?.()) { try { await App.exitApp() } catch { /* already closing */ } }
      })
      void setupPush()
      void rescheduleLocal()
      void syncTriggers()
      setInterval(() => { if (!document.hidden) { void rescheduleLocal(); void syncTriggers() } }, 60000)
    }
  }
})()
