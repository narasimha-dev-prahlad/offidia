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
    if (cachedToken && typeof mongoApi === 'function' && typeof Notification !== 'undefined' && Notification.permission === 'granted') mongoApi('/api/push/register', { method: 'PUT', json: { token: cachedToken, platform: 'web', utcOffsetMin: -new Date().getTimezoneOffset() } }).catch(() => {})
  } catch {}
  try {
    if (location.protocol.startsWith('http') && 'serviceWorker' in navigator) {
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
  S.doc = embedded
  let lateBoot = null // The server load can wait on the sign-in gate: render the embedded document at once instead of freezing on the splash, then adopt the server document if nothing was touched meanwhile
  if (!broken) {
    const bootLoad = mongoBootDoc(embedded).catch(() => null)
    const early = await Promise.race([bootLoad, new Promise((r) => setTimeout(() => r(undefined), 1200))])
    if (early) S.doc = early
    else lateBoot = bootLoad
  }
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
  mongoDownBanner() // Probe may have failed before the shell existed: show the offline banner now
  document.getElementById('splash')?.remove() // First paint done: drop the splash screen (src/index.html)
  initServiceWorkerAndPush()
  if (lateBoot) void lateBoot.then((sd) => {
    if (!sd || S.doc !== embedded || S.rev !== 0) return // Sign-in landed late and the page was already edited: never swap the document under the user
    S.doc = sd
    S.pageId = pageById(S.pageId)?.id || sd.home
    S.expanded = new Set(lsGet(expandKey(), [sd.home]))
    setHash(S.pageId, true)
    renderAll()
  })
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

