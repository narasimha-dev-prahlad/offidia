// ---- Boot --------------------------------------------------------------------
/** Register the PWA service worker late (after first paint) and forward native push tokens to the server. */
function initServiceWorkerAndPush() {
  try {
    window.addEventListener('offidia:push-token', (e) => {
      const token = e?.detail?.token
      if (!token) return
      const platform = e?.detail?.platform || 'web'
      if (typeof mongoApi === 'function') mongoApi('/api/push/register', { method: 'PUT', json: { token, platform, utcOffsetMin: -new Date().getTimezoneOffset() } }).catch(() => {})
    })
    const cachedToken = (typeof fcmToken === 'function' && fcmToken()) || null
    // Full init (not just re-register): wires the foreground onMessage handler every load. Without it Chrome routes pushes to the open page, which silently drops them.
    if (!(window.offidiaMobile || window.offidiaDesktop) && cachedToken && typeof Notification !== 'undefined' && Notification.permission === 'granted' && typeof fcmInit === 'function') void fcmInit().catch(() => {})
  } catch {}
  try {
    const nativeShell = !!(window.offidiaMobile || window.offidiaDesktop)
    if (nativeShell && 'serviceWorker' in navigator) { // Native shells load local assets/OTA: a stale SW cache can serve old or broken HTML after an APK/OTA update
      navigator.serviceWorker.getRegistrations?.().then((rs) => rs.forEach((r) => r.unregister())).catch(() => {})
      if (typeof caches !== 'undefined' && caches?.keys) caches.keys().then((ks) => ks.forEach((k) => caches.delete(k))).catch(() => {})
    }
    if (!nativeShell && !MONGO.noServer && location.protocol.startsWith('http') && 'serviceWorker' in navigator) { // No SW registration on plain static/WebDAV hosts that do not serve /sw.js (404 console noise)
      const reg = () => { navigator.serviceWorker.register('/sw.js').catch(() => {}) }
      if (typeof requestIdleCallback === 'function') requestIdleCallback(reg, { timeout: 4000 })
      else setTimeout(reg, 2000)
    }
  } catch {}
}
async function resumeConnection(wantEdit, drafted = false) {
  if (MONGO.on) { if (wantEdit) setMode('edit'); return }
  if (cloudLink()) {
    // File connected to cloud. Connecting replaces screen with cloud contents, so ask in banner first (if auto-connect allowed,
    // connect without asking but show progress and [Stop] in banner). If unuploaded autosave copy remains in this browser,
    // ask after recovering/discarding in autosave banner (cloudAfterDraft).
    if (!drafted) cloudStartup(wantEdit)
    return
  }
  // Page opened over http(s): if serving server accepts WebDAV writes, connect to its file (sync-dav.js) without asking: screen is exactly that file just received,
  // so nothing changes. Even in view mode, other-place saves reflect within seconds. If disconnected, do not connect.
  if (davEligible() && (await davDetect(false))) {
    if (!davOff() && (await davConnect(false))) { if (wantEdit) setMode('edit'); return }
    renderStatus() // Not connected: status must show not-connected text
  }
  // Permission already "Always allow": reconnect without asking → file changes reflect live even in view mode.
  const re = await rememberedHandle()
  const ok = !!re && (await adopt(re, false, false, true))
  if (wantEdit) {
    if (ok || !hasFsa) setMode('edit')
    else toast(tt('Click ✏️ Edit to keep editing'), 4000)
  }
}
async function boot(mobile) {
  let doc = null
  const broken = !mobile?.doc && !!BOOT_BLOCK && !(doc = bootDoc())
  const embedded = mobile?.doc || doc || starterDoc(broken ? uuid() : 'new-' + cyrb53(location.origin + location.pathname).toString(36))
  const served = !!MONGO_BASE || /^https?:$/.test(location.protocol) || !!window.offidiaDesktop // Served origin (web/app/desktop shell): Google sign-in first, nothing renders before it. file:// keeps the standalone embedded document.
  let fastCached = null // Native shell with a signed-in cached notebook: paint it at once and reconnect quietly in the background (Render cold start never blocks the app)
  if (!broken && served) {
    if (!MONGO_BASE && /\/login\/?$/.test(location.pathname)) { // /login page: sign-in first (gate over the splash, no shell), then on to the app
      await mongoProbe().catch(() => false)
      if (AUTH.mode === 'firebase') { try { await authGateIfNeeded() } catch { return } if (!(await authReadyUser().catch(() => null))) return } // Gate failed or still pending: stay on /login, never bounce to / signed-out
      location.replace('/' + location.hash); return
    }
    if (!MONGO_BASE) { // Web app root: probe + session check before anything renders; signed out goes to /login on the black splash, never to the embedded document
      await mongoProbe().catch(() => false)
      if (AUTH.mode === 'firebase' && !(await authReadyUser().catch(() => null))) { location.replace('/login' + location.hash); return }
    }
    if (MONGO_BASE && !MONGO.on) {
      const cd = mongoOfflineDoc()
      if (cd && (await authReadyUser().catch(() => null))) { const em = (AUTH.email || '').toLowerCase(); if (!AUTH.notAllowed && !(em && blockedEmail() && em === blockedEmail().toLowerCase())) fastCached = cd }
      if (!fastCached) await mongoProbe().catch(() => false)
    }
    const serverDoc = !fastCached && MONGO.on ? await mongoBootDoc(embedded).catch(() => null) : null // Probe failed: open the cached copy; mongoArmRetry reconnects in the background. Otherwise awaits the sign-in gate; the splash (src/index.html) stays until a document is ready
    if (serverDoc) { S.doc = serverDoc; sessionStorage.removeItem('offidia:boot-gate-reload') }
    else if (AUTH.mode === 'loopback' && !fastCached) S.doc = embedded // Local test/dev server without auth env: embedded document is the fixture
    else {
      let cached = fastCached
      if (!cached) {
        const cachedDoc = mongoOfflineDoc() // Checked first: no Firebase import on plain static/WebDAV origins that never had a cache
        if (cachedDoc && (await authReadyUser().catch(() => null))) { const em = (AUTH.email || '').toLowerCase(); if (!AUTH.notAllowed && !(em && blockedEmail() && em === blockedEmail().toLowerCase())) cached = cachedDoc } // Blocked accounts never open the cache, even when sign-out failed
      }
      if (fastCached) MONGO.quietRetry = true // Fast cached paint: reconnect in background without the offline error banner
      if (cached) { S.doc = cached.doc; MONGO.docId = cached.docId; if (!fastCached) mongoDownBanner() } // Offline with a signed-in session: last cached notebook, edits queue as drafts and sync when the server returns
      else if (MONGO_BASE || AUTH.mode === 'firebase') {
        if (AUTH.mode === 'firebase' && !document.querySelector('.auth-gate') && !sessionStorage.getItem('offidia:boot-gate-reload')) void authGateIfNeeded().then(() => { sessionStorage.setItem('offidia:boot-gate-reload', '1'); location.reload() }).catch(() => {})
        return // Signed out or offline without cache: keep the splash/gate only. mongoArmRetry reloads into this boot once the server answers.
      } else { S.doc = embedded; MONGO.down = false; MONGO.auth = false; MONGO.failMsg = ''; MONGO.noServer = true } // No Mongo server at this origin (plain HTTP static/WebDAV hosting): standalone document flow below, unpolluted by the failed probe
    }
  } else S.doc = embedded
  cloudHome = S.doc.docId // Key by which this HTML file finds cloud file to connect to
  S.expanded = new Set(lsGet(expandKey(), [S.doc.home]))
  applyTheme()
  buildShell()
  bindEvents()
  moInit() // Motion: disappear as copy, listeners before/after pressed thing
  popInit() // Pressing open button of expanded popup again only closes
  selInit() // Expand picker field as app menu
  dtInit() // Expand date·time fields as app calendar·time list
  S.pageId = (mobile ? (pageById(mobile.page)?.id || pageById(recentIds()[0])?.id) : pageFromHash()) || S.doc.home // App cold start: no hash, restore last viewed page
  expandAncestors(S.pageId)
  setHash(S.pageId, true)
  renderAll()
  if (!MONGO.quietRetry) mongoDownBanner() // Probe may have failed before the shell existed: show the offline banner now
  if (fastCached) { mongoArmRetry(); setTimeout(() => { void mongoRetryBoot() }, 600) } // Background reconnect after the fast cached paint
  document.getElementById('splash')?.remove() // First paint done: drop the splash screen (src/index.html)
  initServiceWorkerAndPush()
  flushBlockJump()
  changeHooks.push(onDocChanged)
  if (MONGO.draftPending) { MONGO.draftPending = false; S.savedRev = S.rev - 1; void flush() }
  initInputExtras()
  if (mobile) {
    const wantEdit = lsGet(modeKey(), null) === 'edit'
    if (MONGO.on) void resumeConnection(wantEdit, false)
    else { if (wantEdit) setMode('edit'); checkDraft() } // Server down at cold start: edit offline, draft merges on next successful boot
    updInit()
    return
  }
  if (broken) {
    showBanner('broken', [h('span', null, svgIcon('triangle-alert')), h('span', { class: 'grow' },
      tt('Can’t read this file’s document block (#{id}), so a starter document is shown. Check the JSON in a text editor. While in this state, connecting to the file won’t overwrite it.', { id: DOC_BLOCK_ID }))])
    return
  }
  const drafted = checkDraft()
  void resumeConnection(lsGet(modeKey(), null) === 'edit', drafted)
  updInit() // New-version check and badge (not when document unread: update must not write starter document)
}

