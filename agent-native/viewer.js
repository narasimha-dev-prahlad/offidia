'use strict'

// Mobile shell: OTA updates + native notifications only. Documents live in MongoDB (src/js/sync-mongo.js);
// there is no local library and no WebDAV in the app.
window.offidiaMobile = (() => {
  const { App, Filesystem, Preferences, CapacitorHttp, PushNotifications, LocalNotifications } = window.Capacitor.Plugins
  const storage = { directory: 'DATA', encoding: 'utf8' }
  const otaUrl = 'https://offidia.advancequiz.cloud/agent-native/ota.json' // FR-10: never OTA onto the mobile/ build
  const readyKey = 'offidia-ota-ready' // Downloaded OTA {version, build, url}, applied at next cold open
  const checkedKey = 'offidia-ota-checked' // Last background check time
  const CHECK_EVERY = 6 * 3600e3
  let renderer = null
  let pendingMeta = null
  let onPending = null
  let otaUriPromise = null
  const verCmp = (a, b) => {
    const pa = String(a).split(/[.-]/).map((n) => parseInt(n, 10) || 0)
    const pb = String(b).split(/[.-]/).map((n) => parseInt(n, 10) || 0)
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
      const d = (pa[i] || 0) - (pb[i] || 0)
      if (d) return d > 0 ? 1 : -1
    }
    return 0
  }
  const currentMeta = () => ({ version: window.__OFFIDIA_VERSION || '', build: window.__OFFIDIA_BUILD || '' })
  const isNewer = (meta, cur) => { // Same version with a different build is still new content
    const c = verCmp(meta.version, cur.version)
    return c > 0 || (c === 0 && meta.build !== cur.build)
  }
  const otaFileUri = () => otaUriPromise ??= Filesystem.getUri({ ...storage, path: 'ota/index.html' }).then(({ uri }) => window.Capacitor.convertFileSrc(uri))
  async function fetchMeta() {
    const res = await CapacitorHttp.request({ method: 'GET', url: otaUrl, responseType: 'json', connectTimeout: 5000, readTimeout: 8000 })
    if (res?.status !== 200 || !res.data?.version || !res.data?.url) return null
    if (!String(res.data.url).startsWith('https://offidia.advancequiz.cloud/agent-native/')) return null // Pin OTA payloads to this build's own path
    return { version: String(res.data.version), build: String(res.data.build || ''), url: String(res.data.url) }
  }
  async function downloadOta(meta) {
    const file = await CapacitorHttp.request({ method: 'GET', url: meta.url, responseType: 'text', connectTimeout: 8000, readTimeout: 30000 })
    if (file?.status !== 200 || typeof file.data !== 'string' || !file.data.includes('offidiaMobile') || !file.data.includes('__OFFIDIA_VERSION = ' + JSON.stringify(meta.version))) return false
    await Filesystem.writeFile({ ...storage, path: 'ota/index.html', data: file.data, recursive: true })
    otaUriPromise = null
    return true
  }
  // Background check after boot: download silently, surface badge + sidebar button (onPending). Never reloads mid-work.
  async function checkBackground(force = false) {
    try {
      const cur = currentMeta()
      if (!cur.version || !CapacitorHttp || pendingMeta) return
      const last = Number(((await Preferences.get({ key: checkedKey })).value) || 0)
      if (!force && Date.now() - last < CHECK_EVERY) return
      const meta = await fetchMeta()
      await Preferences.set({ key: checkedKey, value: String(Date.now()) }) // Stamp only after a successful fetch: failures retry next trigger
      if (!meta || !isNewer(meta, cur)) return
      if (await downloadOta(meta)) {
        await Preferences.set({ key: readyKey, value: JSON.stringify(meta) })
        pendingMeta = meta
        onPending?.(meta)
      }
    } catch { /* Offline or server down: retry next foreground */ }
  }
  // Cold open: an OTA downloaded in a previous session applies before boot. The ready key is cleared
  // only after the new page booted (markApplied in start), so a failed load retries next launch.
  const prepare = (async () => {
    try {
      const saved = await Preferences.get({ key: readyKey })
      const meta = saved?.value ? JSON.parse(saved.value) : null
      if (!meta) return
      if (isNewer(meta, currentMeta())) {
        window.location.replace(await otaFileUri())
        return new Promise(() => {}) // Freeze boot of the old copy; the OTA page replaces it
      }
      await Preferences.remove({ key: readyKey }) // Stale entry
    } catch {
      try { await Preferences.remove({ key: readyKey }) } catch { /* Ignore */ }
    }
  })()
  async function markApplied() {
    try {
      const cur = currentMeta()
      await Preferences.set({ key: 'offidia-ota-applied', value: JSON.stringify(cur) })
      const saved = await Preferences.get({ key: readyKey })
      const meta = saved?.value ? JSON.parse(saved.value) : null
      if (meta && meta.version === cur.version && meta.build === cur.build) await Preferences.remove({ key: readyKey })
    } catch { /* Ignore */ }
  }

  const pushReady = { done: false }
  const hashId = (key) => { let h = 0; for (const c of String(key)) h = (h * 31 + c.charCodeAt(0)) | 0; return (Math.abs(h) % 2147483000) + 1 }
  async function setupPush() {
    if (pushReady.done || !PushNotifications) return
    pushReady.done = true
    try {
      if (PushNotifications.createChannel) await PushNotifications.createChannel({ id: 'reminders', name: 'Reminders', description: 'Reminder notifications', importance: 5, sound: 'default', visibility: 1 })
      const perm = await PushNotifications.requestPermissions()
      if (perm && perm.receive !== 'granted') return
      await PushNotifications.addListener('registration', ({ value }) => { try { localStorage.setItem('offidia:fcm-token', JSON.stringify(value)) } catch {} })
      await PushNotifications.addListener('registrationError', () => {})
      await PushNotifications.addListener('pushNotificationActionPerformed', (action) => {
        const pageId = action?.notification?.data?.pageId
        if (pageId) location.hash = '#p/' + encodeURIComponent(pageId)
      })
      await PushNotifications.register()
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
          if (pageId) location.hash = '#p/' + encodeURIComponent(pageId)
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
    async applyUpdate() {
      if (!pendingMeta) return
      try { window.location.replace(await otaFileUri()) } catch { /* Retry from the sidebar button */ }
    },
    async start(api) {
      renderer = api
      try { await api.boot({}); await markApplied() } catch { /* Boot failed: ready key stays, next cold open retries the OTA page */ }
      await App.addListener('appStateChange', ({ isActive }) => { if (isActive) { void checkBackground(); void rescheduleLocal() } })
      window.addEventListener('online', () => void checkBackground())
      void setupPush()
      void rescheduleLocal()
      setInterval(() => { if (!document.hidden) void rescheduleLocal() }, 60000)
      void checkBackground()
    }
  }
})()
