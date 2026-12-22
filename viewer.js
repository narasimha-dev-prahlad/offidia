'use strict'

// Mobile shell: OTA updates + native notifications only. Documents live in MongoDB (src/js/sync-mongo.js);
// there is no local library and no WebDAV in the app.
window.offidiaMobile = (() => {
  const { App, PushNotifications, LocalNotifications } = window.Capacitor.Plugins
  // OTA: the native OffidiaOta plugin hosts the downloaded shell from internal storage at the same
  // https://localhost origin (never file:// — that breaks the API Bearer fetch and Firebase auth domain).
  // Keys are namespaced offidia_ota_v2; the retired mobile/ app shared this appId, so its old payload
  // keys/paths must never be picked up. Shell checks/downloads live in src/js/ota-client.js.
  let renderer = null
  const prepare = Promise.resolve() // A staged shell is already the server base path before this page loads (native pointer); nothing to fetch pre-boot
  let pendingMeta = null // Set via onUpdate when ota-client.js stages a newer shell
  let onPending = null

  const pushReady = { done: false }
  const hashId = (key) => { let h = 0; for (const c of String(key)) h = (h * 31 + c.charCodeAt(0)) | 0; return (Math.abs(h) % 2147483000) + 1 }
  async function setupPush() {
    if (pushReady.done || !PushNotifications) return
    pushReady.done = true
    try {
      if (PushNotifications.createChannel) await PushNotifications.createChannel({ id: 'reminders', name: 'Reminders', description: 'Reminder notifications', importance: 5, sound: 'default', vibration: true, visibility: 1 })
      const perm = await PushNotifications.requestPermissions()
      if (perm && perm.receive !== 'granted') return
      await PushNotifications.addListener('registration', ({ value }) => {
        try { localStorage.setItem('offidia:fcm-token', JSON.stringify(value)) } catch {}
        try { window.dispatchEvent(new CustomEvent('offidia:push-token', { detail: { token: value, platform: 'android' } })) } catch {}
      })
      await PushNotifications.addListener('registrationError', () => {})
      // Foreground FCM messages are not shown by Android or the plugin (no presentationOptions): schedule a local notification so the user sees it
      await PushNotifications.addListener('pushNotificationReceived', (n) => {
        try {
          const d = n?.data || {}
          const extra = {}
          for (const [k, v] of Object.entries(d)) extra[k] = typeof v === 'string' ? v : JSON.stringify(v)
          if (extra.actionKind && extra.actionValue) extra.action = JSON.stringify({ kind: extra.actionKind, value: extra.actionValue, ...(extra.actionLabel ? { label: extra.actionLabel } : {}) })
          const title = n?.title || 'Offidia'
          const body = n?.body || ''
          LocalNotifications?.schedule({ notifications: [{ id: hashId('fcm' + Date.now()), title, body, channelId: 'reminders', extra }] }).catch(() => {})
        } catch { /* ignore malformed push */ }
      })
      await PushNotifications.addListener('pushNotificationActionPerformed', (action) => {
        const d = (action?.notification?.data) || {}
        if (d.actionKind && runReminderAction({ kind: d.actionKind, value: d.actionValue })) return
        const pageId = d.pageId
        if (pageId) { if (renderer?.openPage) renderer.openPage(pageId); else location.hash = '#p/' + encodeURIComponent(pageId) }
      })
      await PushNotifications.register()
    } catch {}
  }
  const native = () => { try { return window.Capacitor?.Plugins?.OffidiaNative || null } catch { return null } }
  async function runReminderAction(a) {
    const n = native(); if (!n || !a) return false
    try {
      if (a.kind === 'call' && typeof n.openDialer === 'function') { await n.openDialer({ number: a.value }); return true }
      if (a.kind === 'email' && typeof n.openEmail === 'function') { await n.openEmail({ to: a.value }); return true }
      if (a.kind === 'app' && typeof n.openApp === 'function') { await n.openApp({ pkg: a.value }); return true }
    } catch { /* native action unavailable */ }
    return false
  }
  async function syncTriggers() {
    const n = native()
    if (!n) return
    try { const lr = await n.consumeLaunchPageId?.(); const pid = lr?.pageId; if (pid) { if (renderer?.openPage) renderer.openPage(pid); else location.hash = '#p/' + encodeURIComponent(pid) } } catch {}
    try { const cd = await n.consumeDone?.(); const acts = (cd && (cd.actions || cd.done)) || []; if (acts.length && renderer?.onNativeDone) renderer.onNativeDone(acts) } catch {}
    if (!renderer?.appTriggers) return
    try {
      const rules = (renderer.appTriggers() || []).map((r) => ({ pkg: r.pkg, txt: r.txt || r.text || '', pageId: r.pageId, blockId: r.blockId || null, key: r.key || '', fp: r.fp || ((r.key || '') + '|' + (r.txt || r.text || '') + '|' + (r.notBefore || 0)), title: r.pageTitle || '', notBefore: r.notBefore || 0, force: !!r.force, speak: r.speak !== false, action: r.action || null }))
      const sr = await n.setRules({ rules, enabled: rules.length > 0 }).catch(() => null)
      const rej = (sr && sr.rejected) || []
      if (rej.length && renderer?.onTriggerRejected) renderer.onTriggerRejected(rej)
      try {
        const token = renderer?.authToken ? await renderer.authToken() : null
        if (token && renderer?.syncDocId?.()) {
          let deviceName = ''
          try { const st = await n.status?.(); deviceName = (st && st.deviceName) || '' } catch { /* status optional */ }
          const deviceId = typeof appsDeviceId === 'function' ? appsDeviceId() : ''
          await n.setSyncInfo({ base: renderer.syncBase?.() || '', docId: renderer.syncDocId(), token, deviceId, deviceName, appVersion: typeof window.__OFFIDIA_VERSION === 'string' ? window.__OFFIDIA_VERSION : '', appBuild: typeof window.__OFFIDIA_BUILD === 'string' ? window.__OFFIDIA_BUILD : '' }).catch(() => {})
        }
      } catch {}
      // Keep the monitor running: it also syncs the installed-app inventory and fetches doc changes for timed reminders
      await n.startMonitor().catch(() => {})
      if (typeof refreshInstalledApps === 'function') void refreshInstalledApps()
    } catch {}
  }
  let localListening = false
  async function rescheduleLocal() {
    if (!LocalNotifications || !renderer?.reminders) return
    try {
      if (!localListening) {
        localListening = true
        try { await LocalNotifications.registerActionTypes({ types: [{ id: 'remind-actions', actions: [{ id: 'done', title: 'Done' }, { id: 'snooze', title: 'Snooze' }] }] }) } catch {}
        await LocalNotifications.addListener('localNotificationActionPerformed', async (e) => {
          const ex = e?.notification?.extra || {}
          const key = ex.key, actionId = e?.actionId, pageId = ex.pageId
          if (key && (actionId === 'done' || actionId === 'snooze')) {
            try { renderer?.onReminderAction?.(key, actionId) } catch {}
            try { const pend = await LocalNotifications.getPending(); const mine = (pend?.notifications || []).filter((n) => n.extra?.key === key); if (mine.length) await LocalNotifications.cancel({ notifications: mine.map((n) => ({ id: n.id })) }) } catch {}
            void rescheduleLocal(); return
          }
          if (ex.action) { try { if (runReminderAction(JSON.parse(ex.action))) return } catch { /* bad action json */ } }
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
      const list = (renderer.reminders() || []).filter((r) => r && Number.isFinite(r.at) && r.at > now - 60000 && r.loud !== false && !r.force) // Forceful reminders are handled by the native ring/alarm path
      if (!list.length) return
      // Loud repeat while unconfirmed: fixed anchors at due, +10m, +20m (never re-anchored to now, so a reschedule cannot turn into a per-minute loop). Missed anchors stay missed; the in-app banner and the native background fetch cover those.
      const expanded = []
      for (const r of list) for (let occ = 0; occ < 3; occ++) { const schedAt = r.at + occ * 600000; if (schedAt > now - 60000) expanded.push({ ...r, schedAt, occ }) }
      expanded.sort((a, b) => a.schedAt - b.schedAt)
      if (!expanded.length) return
      await LocalNotifications.schedule({ notifications: expanded.slice(0, 64).map((r) => ({
        id: hashId(r.key + '#' + r.occ),
        title: '🔔 ' + (r.pageTitle || 'Offidia'),
        body: r.text || '',
        channelId: 'reminders',
        actionTypeId: 'remind-actions',
        extra: { key: r.key, pageId: r.pageId || null, blockId: r.blockId || null, action: r.action ? JSON.stringify(r.action) : '' },
        schedule: { at: new Date(r.schedAt), allowWhileIdle: true },
      })) })
    } catch {}
  }

  return {
    prepare,
    onUpdate(cb) { onPending = cb; if (pendingMeta) cb(pendingMeta) },
    async applyUpdate(meta) {
      const ota = window.Capacitor?.Plugins?.OffidiaOta
      if (!ota?.activate) return false
      try { const r = await ota.activate({ build: (meta && meta.build) || '' }); return !r || r.applied !== false } catch { return false }
    },
    async start(api) {
      renderer = api
      try { await api.boot({}) } catch (e) { try { window.__bootError?.(e) } catch { /* Ignore */ } }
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
