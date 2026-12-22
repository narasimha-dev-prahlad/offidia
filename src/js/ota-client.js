// ===================================================================
// App OTA client: server manifest (SSE push + 60s poll) -> download ->
// SHA-256 verify -> native staging (mobile OffidiaOta / desktop offidiaDesktop) -> draft-acked live
// apply. Runs only in a native shell (window.offidiaMobile or window.offidiaDesktop via otaHost()).
// Reload safety: applyMobileOta never reloads while edits are unacknowledged
// by MongoDB (flush, then the server draft PUT). Session state (page, mode,
// scroll, caret) is captured before reload and restored after first render.
// ===================================================================
const OTA = { checking: null, sseCtl: null, sseTimer: 0, sseWake: null, poll: 0, booted: false, gateNoticed: '', readyBuild: '' }
const OTA_SES_KEY = 'offidia:ota-session' // sessionStorage: survives the OTA reload, never synced as a pref
const OTA_LAST_KEY = 'offidia:ota-last' // Last completed OTA update {version, build, at} on this device

function otaPlugin() { try { return window.Capacitor?.Plugins?.OffidiaOta || null } catch { return null } }
/** Native shell host: mobile APK first (preserves its behavior if both somehow present), desktop Tauri second. null on plain web/file. */
function otaHost() {
  const p = otaPlugin()
  if (p || window.offidiaMobile) return { kind: 'mobile', plugin: p, apply: (m) => (window.offidiaMobile?.applyUpdate ? window.offidiaMobile.applyUpdate(m) : Promise.resolve(false)), onUpdate: (cb) => window.offidiaMobile?.onUpdate?.(cb), gate: 'minNative', ver: (i) => i?.nativeVersion, manifest: '/api/app/manifest', bundle: '/api/app/bundle', events: '/api/app/events' }
  const d = window.offidiaDesktop && window.offidiaDesktop.ota
  if (d) return { kind: 'desktop', plugin: d, apply: (m) => window.offidiaDesktop.applyUpdate(m), onUpdate: (cb) => window.offidiaDesktop.onUpdate?.(cb), gate: 'minDesktopShell', ver: (i) => i?.shellVersion, manifest: '/api/desktop/manifest', bundle: '/api/desktop/bundle', events: '/api/desktop/events' }
  return null
}
/** Newer shell than the running one: higher version, or same version with different build (Docker builds carry no git revision count, so the build hash is the real signal there) */
function otaIsNewer(m) {
  if (!m || typeof m.version !== 'string' || !m.version) return false
  const c = verCmp(m.version, APP_VERSION)
  if (c > 0) return true
  if (c < 0) return false
  return !!(m.build && window.__OFFIDIA_BUILD && m.build !== window.__OFFIDIA_BUILD)
}
/** Record a staged/pending OTA meta and repaint the badge. Returns true when a newer shell was recorded. */
function otaPending(m) {
  if (!m || !otaIsNewer(m)) return false
  UPD.ota = { version: m.version, build: m.build || '', sha256: m.sha256 || '', bytes: m.bytes || 0, url: (typeof m.url === 'string' && m.url.startsWith('/')) ? m.url : (otaHost()?.bundle || '/api/app/bundle'), force: !!m.force, notes: m.notes || '', minNative: m.minNative || '', minDesktopShell: m.minDesktopShell || '' }
  renderUpdateBadge()
  return true
}
async function otaVerifyText(text, sha256hex) {
  if (!sha256hex || !crypto?.subtle) return true // Native install re-verifies authoritatively when the plugin is present
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  const hex = [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')
  return hex === String(sha256hex).toLowerCase()
}
async function otaFetchText(path) {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 30000)
  try {
    const headers = {}, token = await authIdToken().catch(() => null)
    if (token) headers.authorization = 'Bearer ' + token
    const res = await fetch(MONGO_BASE + path, { headers, signal: ctl.signal, credentials: MONGO_BASE ? 'omit' : 'same-origin' })
    if (!res.ok) throw new Error('HTTP ' + res.status)
    return await res.text()
  } finally { clearTimeout(timer) }
}
/** Check the server manifest; download + verify + stage a newer shell, then apply live (draft-acked). Returns pending meta or null. */
function otaCheck({ manual = false } = {}) {
  const host = otaHost()
  if (!host) return Promise.resolve(null)
  if (OTA.checking) return OTA.checking
  OTA.checking = (async () => {
    try {
      const m = JSON.parse(await otaFetchText(host.manifest))
      if (!otaIsNewer(m)) return null
      if (UPD.ota && m.build && UPD.ota.build === m.build) { await applyMobileOta(); if (UPD.ota && OTA.readyBuild !== UPD.ota.build) { OTA.readyBuild = UPD.ota.build; toast(tt('Update {version} is ready — tap to update', { version: UPD.ota.version }), 5000) } return UPD.ota } // Already staged: retry the apply (a previous draft abort may have cleared)
      const plugin = host.plugin
      const mGate = m[host.gate]
      const info = plugin && typeof plugin.init === 'function' ? await plugin.init().catch(() => null) : null
      if (plugin && mGate) {
        if (!host.ver(info) || verCmp(mGate, host.ver(info)) > 0) { if (OTA.gateNoticed !== m.build) { OTA.gateNoticed = m.build; toast(tt('This update needs a newer app version'), 4000) } return null } // Fail closed when the manifest gates on native version
      }
      if (plugin && info && info.pendingBuild && m.build && info.pendingBuild === m.build) { // Background service already staged this build: apply without re-downloading
        if (!otaPending(m)) return null
        await applyMobileOta()
        return UPD.ota
      }
      if (!UPD.ota || UPD.ota.build !== m.build) toast(tt('Updating to OTA version {version}…', { version: m.version || '' }), 20000)
      const text = await otaFetchText((typeof m.url === 'string' && m.url.startsWith('/')) ? m.url : host.bundle)
      if (m.bytes && new TextEncoder().encode(text).length !== Number(m.bytes)) { if (manual) toast(tt('Couldn’t download the update'), 4000); return null }
      if (!(await otaVerifyText(text, m.sha256))) { if (manual) toast(tt('Couldn’t download the update'), 4000); return null }
      if (plugin?.install) await plugin.install({ html: text, sha256: m.sha256 || '', version: m.version, build: m.build || '' })
      if (!otaPending(m)) return null
      await applyMobileOta() // Live apply; a draft abort keeps the badge pending for the next try
      return UPD.ota
    } catch { if (manual) toast(tt('Couldn’t download the update'), 4000); return null }
    finally { OTA.checking = null }
  })()
  return OTA.checking
}
/** Editor state to restore after the OTA reload */
function otaCaptureState() {
  return {
    docId: MONGO.docId || (S.doc && S.doc.docId) || '',
    pageId: S.pageId || '',
    mode: S.mode || 'view',
    scrollTop: ui.scroller ? ui.scroller.scrollTop : 0,
    caret: captureCaret(),
  }
}
/** Restore page/mode/scroll/caret captured before reload. Runs after first render (updInit sits past renderAll in boot.js). */
function otaRestoreSession() {
  let st = null
  try { st = JSON.parse(sessionStorage.getItem(OTA_SES_KEY) || 'null') } catch { /* Ignore */ }
  if (!st) return false
  try { sessionStorage.removeItem(OTA_SES_KEY) } catch { /* Ignore */ }
  if (st.targetVersion && st.targetBuild && st.targetBuild === window.__OFFIDIA_BUILD) {
    lsSet(OTA_LAST_KEY, { version: st.targetVersion, build: st.targetBuild, at: Date.now() })
    toast(tt('Updated to OTA version {version}', { version: st.targetVersion }), 5000)
  }
  if (st.pageId && S.doc && pageById(st.pageId) && st.pageId !== S.pageId) go(st.pageId, { replace: true })
  if (st.mode === 'edit' && S.mode !== 'edit') setMode('edit')
  const apply = () => {
    if (ui.scroller && st.scrollTop != null) ui.scroller.scrollTop = st.scrollTop
    if (st.caret) focusEditable(st.caret.key, st.caret.offset)
  }
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(apply); else apply()
  return true
}
// Live push over fetch-stream (EventSource cannot send the Bearer token), same pattern as mongoSseStart.
function otaSseStop() { if (OTA.sseCtl) { try { OTA.sseCtl.abort() } catch { /* Ignore */ } OTA.sseCtl = null } clearTimeout(OTA.sseTimer) }
async function otaSseStart() {
  otaSseStop()
  if (!otaHost()) return
  const ctl = new AbortController()
  OTA.sseCtl = ctl
  let fails = 0
  while (OTA.sseCtl === ctl) {
    try {
      const headers = {}, token = await authIdToken().catch(() => null)
      if (token) headers.authorization = 'Bearer ' + token
      const res = await fetch(MONGO_BASE + (otaHost()?.events || '/api/app/events'), { headers, signal: ctl.signal, credentials: MONGO_BASE ? 'omit' : 'same-origin' })
      if (!res.ok || !res.body) throw new Error('SSE ' + res.status)
      fails = 0
      const reader = res.body.getReader(), dec = new TextDecoder()
      let buf = ''
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        buf += dec.decode(value, { stream: true })
        let i
        while ((i = buf.indexOf('\n\n')) >= 0) {
          const block = buf.slice(0, i); buf = buf.slice(i + 2)
          if (block.startsWith('event: version')) void otaCheck()
          else if (block.startsWith('event: hello')) {
            const m = /^data:\s*(.+)$/m.exec(block)
            let data = null
            if (m) { try { data = JSON.parse(m[1]) } catch { /* Ignore */ } }
            if (!(data && data.build && window.__OFFIDIA_BUILD && data.build === window.__OFFIDIA_BUILD)) void otaCheck()
          }
        }
      }
    } catch { /* Reconnect below unless stopped */ }
    if (OTA.sseCtl !== ctl) return
    fails++
    await new Promise((r) => { OTA.sseWake = r; OTA.sseTimer = setTimeout(() => { OTA.sseWake = null; r() }, Math.min(fails * 3000, 30000)) })
  }
}
/** Post-boot entry (updInit, mobile branch): restore session, confirm the trial shell healthy, start checks. */
async function otaBoot() {
  otaRestoreSession()
  const plugin = otaHost()?.plugin
  if (plugin?.confirm) { try { await plugin.confirm() } catch { /* Ignore */ } }
  void otaCheck()
  if (OTA.booted) return
  OTA.booted = true
  void otaSseStart()
  OTA.poll = setInterval(() => { if (!document.hidden) void otaCheck() }, 60000)
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) otaSseStop()
    else { void otaSseStart(); void otaCheck() }
  })
}
