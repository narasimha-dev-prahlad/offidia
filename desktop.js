'use strict'
// Desktop shell bridge (Tauri): OTA staging via Rust commands OTA_* mirroring
// Android OffidiaOta, tray-resident OS notifications for due reminders.
// Documents live in MongoDB (src/js/sync-mongo.js); desktop.js is loaded by
// desktopHtml() before the app script. Without Tauri (tests inject a fake),
// invoke() rejects and OTA stays inert.
window.offidiaDesktop = (() => {
  const invoke = (cmd, args) => {
    const core = window.__TAURI__ && window.__TAURI__.core
    if (!core || !core.invoke) return Promise.reject(new Error('Tauri unavailable'))
    return core.invoke(cmd, args || {})
  }
  let renderer = null
  let pendingMeta = null
  let onPending = null
  const hashId = (key) => { let h = 0; for (const c of String(key)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return (h % 2147483000) + 1 }
  let fired = {}
  try { fired = JSON.parse(localStorage.getItem('offidia:desk-remind-fired') || '{}') } catch { /* fresh map */ }
  if (!fired || typeof fired !== 'object' || Array.isArray(fired)) fired = {}
  async function rescheduleLocal() {
    if (!renderer || !renderer.reminders) return
    try {
      const now = Date.now()
      const all = renderer.reminders() || []
      const alive = new Set(all.map((r) => r && r.key).filter(Boolean))
      for (const k of Object.keys(fired)) if (!alive.has(k)) delete fired[k]
      const list = all.filter((r) => {
        if (!r || !Number.isFinite(r.at) || r.at > now || r.loud === false) return false
        if (now - r.at >= 30 * 864e5) return false
        const prev = Number(fired[r.key]) || 0
        if (!prev) return r.at > now - 600000 // First alert: avoid stale wake-from-sleep storms older than 10 min
        return now - prev >= 600000 // Loud repeat every 10 min until ticked/snoozed
      })
      for (const r of list.slice(0, 8)) {
        fired[r.key] = now
        try { await invoke('remind_notify', { title: '\u{1F514} ' + (r.pageTitle || 'Offidia'), body: r.text || '', key: r.key }) } catch { /* notification denied */ }
        void hashId(r.key) // stable id source documented for future cancel wiring
      }
      try { localStorage.setItem('offidia:desk-remind-fired', JSON.stringify(fired)) } catch { /* quota */ }
    } catch { /* scheduler is best-effort */ }
  }
  // Prompt OS permission for camera/microphone/location by touching the real
  // WebView APIs once; tracks stop immediately. Returns condition strings.
  async function requestPerms(perms) {
    const out = {}
    for (const p of (perms || [])) {
      try {
        if (p === 'camera') { const s = await navigator.mediaDevices.getUserMedia({ video: true }); s.getTracks().forEach((t) => t.stop()); out[p] = 'granted' }
        else if (p === 'microphone') { const s = await navigator.mediaDevices.getUserMedia({ audio: true }); s.getTracks().forEach((t) => t.stop()); out[p] = 'granted' }
        else if (p === 'location') { await new Promise((res, rej) => navigator.geolocation.getCurrentPosition(() => res(), rej, { timeout: 8000 })); out[p] = 'granted' }
        else if (p === 'notifications') { out[p] = (await Notification.requestPermission()) === 'granted' ? 'granted' : 'denied' }
        else out[p] = 'unknown'
      } catch { out[p] = 'denied' }
    }
    return out
  }
  return {
    prepare: Promise.resolve(),
    onUpdate(cb) { onPending = cb; if (pendingMeta) cb(pendingMeta) },
    async applyUpdate(meta) {
      try { const r = await invoke('ota_activate', { build: (meta && meta.build) || '' }); return !r || r.applied !== false } catch { return false }
    },
    ota: {
      init: () => invoke('ota_init'),
      install: (a) => invoke('ota_install', a),
      confirm: () => invoke('ota_confirm'),
      rollback: () => invoke('ota_rollback'),
    },
    native: { requestPerms },
    async start(api) {
      renderer = api
      try { await api.boot({}) } catch { /* boot failed */ }
      const onAct = (ev) => { const d = ev && ev.payload; if (d && d.key && renderer.onReminderAction) { try { renderer.onReminderAction(d.key, d.action || 'done') } catch { /* ignore */ } } }
      try {
        const ev = window.__TAURI__ && window.__TAURI__.event
        if (ev && ev.listen) await ev.listen('remind:action', onAct)
      } catch { /* events unavailable */ }
      document.addEventListener('visibilitychange', () => { if (!document.hidden) void rescheduleLocal() })
      setInterval(() => { void rescheduleLocal() }, 60000)
      void rescheduleLocal()
    },
  }
})()
