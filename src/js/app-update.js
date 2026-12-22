// ===================================================================
// App update: if GitHub release has new version, notify with top badge; click to replace app in this file
// ===================================================================
// No server or login. Three steps.
// · Check: api.github.com releases/latest (CORS open, 60 per hour per IP without login). Drafts and prereleases do not arrive.
//   Auto-check a few seconds after boot, once per 12 hours. Result in localStorage (offidia:update), so known new version shows on badge even offline.
//   HTML files opened via file:// share storage (Chrome), so checking also once together; comparison per file against own APP_VERSION.
//   Auto-check can be turned off in update dialog (offidia:update-auto). Automated browsers (navigator.webdriver: tests · agents) are
//   not auto-checked unless enabled. Manual check (⋯ menu › Check for updates) always works.
// · Fetch: release asset files (release-assets.githubusercontent.com) lack CORS headers, unreadable from page.
//   So Publish (tools/release.mjs) tags release commit containing built offidia.html, and app fetches that tagged file from
//   raw.githubusercontent.com (CORS open). Verify fetched text is offidia app and APP_VERSION equals release version.
// · Replace: swap only document block and <title> of fetched new app (distribution with starter document) to current document (docOut — asset blocks too for large documents), write whole file.
//   - Connected to local file: write there. If that file is this page, reopen to show new app.
//   - No connection, this page file:// and browser can write files: connect first (remembered handle → file picker).
//   - Otherwise (Firefox · Safari, connected to cloud, page opened by web address): download new file and guide to use it instead of current file.
//   - If fetch fails, pick downloaded offidia.html from release page (via received file…) and replace same way.
const UPDATE_REPO = 'cr545l/offidia' // GitHub repository (owner/name). Publish reads this line too to decide release target
const UPDATE_KEY = 'offidia:update' // Last check { at, tag, version, name, notes, url, published } · { at, none: true } if no release
const UPDATE_AUTO_KEY = 'offidia:update-auto' // true | false. Absent means on (off for automated browsers)
const UPDATE_EVERY = 12 * 3600e3 // Auto-check interval
const UPDATE_RETRY = 30 * 60e3 // Delay before retry after network check failure
const UPDATE_API = 'https://api.github.com/repos/' + UPDATE_REPO + '/releases/latest'
const UPDATE_PAGE = 'https://github.com/' + UPDATE_REPO + '/releases'
const updateRawUrl = (tag) => 'https://raw.githubusercontent.com/' + UPDATE_REPO + '/' + encodeURIComponent(tag) + '/offidia.html'
const UPD = { info: null, checking: null, timer: 0, tried: 0, busy: false, ota: null, web: null, swBound: false } // ota: mobile OTA update ready {version, build} (viewer.js); web: SW update ready

// ---- Version ----
/** '1.2.3' · 'v1.2.3-beta.1' → { n: [1, 2, 3], pre: 'beta.1' }. null for unknown shapes */
function verParse(v) {
  const m = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(str(v).trim())
  return m ? { n: [+m[1], +m[2], +m[3]], pre: m[4] || '' } : null
}
/** 1 if a newer than b, 0 if equal, -1 if older. 0 if either shape unknown */
function verCmp(a, b) {
  const x = verParse(a), y = verParse(b)
  if (!x || !y) return 0
  for (let i = 0; i < 3; i++) if (x.n[i] !== y.n[i]) return x.n[i] > y.n[i] ? 1 : -1
  if (x.pre === y.pre) return 0
  if (!x.pre || !y.pre) return x.pre ? -1 : 1 // Prerelease (1.5.0-beta) precedes release (1.5.0)
  return x.pre > y.pre ? 1 : -1
}
/** Known new version info (null if none) */
const updAvailable = () => null // agent-native: GitHub updater suppressed (accepting a release file would erase agent deltas)
const updAutoOn = () => { const v = lsGet(UPDATE_AUTO_KEY, null); return v == null ? !navigator.webdriver : !!v }
function updError(name, message) { const e = new Error(message); e.name = name; return e }

// ---- Check ----
function updInit() {
  const otaH = otaHost()
  if (otaH) { otaH.onUpdate?.((meta) => otaPending(meta)); renderUpdateBadge(); void otaBoot(); return } // App updates arrive by OTA (ota-client.js), not by replacing this file
  if (typeof sessionStorage !== 'undefined' && sessionStorage.getItem(OTA_SES_KEY)) otaRestoreSession()
  if (!UPD.swBound && location.protocol.startsWith('http') && !MONGO.noServer && navigator.serviceWorker && typeof navigator.serviceWorker.addEventListener === 'function') {
    UPD.swBound = true
    navigator.serviceWorker.addEventListener('message', (e) => {
      const d = e && e.data
      if (!d || d.type !== 'OFFIDIA_UPDATE_READY') return
      if (d.build && window.__OFFIDIA_BUILD && d.build === window.__OFFIDIA_BUILD) return
      UPD.web = { version: d.version || '', build: d.build || '' }
      renderUpdateBadge()
    })
  }
  const saved = lsGet(UPDATE_KEY, null)
  UPD.info = isObj(saved) ? saved : null
  renderUpdateBadge()
  updSchedule()
  // Reflect checks by other windows using same repository (other offidia files) on badge too
  addEventListener('storage', (e) => {
    if (e.key !== UPDATE_KEY) return
    const v = lsGet(UPDATE_KEY, null)
    UPD.info = isObj(v) ? v : null
    renderUpdateBadge()
  })
}
function updSchedule() {
  clearTimeout(UPD.timer)
  if (!updAutoOn()) return
  const now = Date.now(), at = (UPD.info && +UPD.info.at) || 0
  const wait = Math.min(UPDATE_EVERY, Math.max(4000, at + UPDATE_EVERY - now, UPD.tried + UPDATE_RETRY - now))
  UPD.timer = setTimeout(() => {
    const last = (UPD.info && +UPD.info.at) || 0
    if (Date.now() - last < UPDATE_EVERY - 1000 || navigator.onLine === false) { UPD.tried = Date.now(); updSchedule(); return } // Another window already checked, or offline
    updCheck().catch(() => { /* Auto-check failure is quiet: retry next turn */ }).finally(updSchedule)
  }, wait)
}
/** Ask releases/latest and save result (UPD.info). Throws on failure. manual: human-clicked check bypasses HTTP cache */
function updCheck({ manual = false } = {}) {
  if (UPD.checking) return UPD.checking
  return Promise.resolve({ at: Date.now(), none: true }) // agent-native: no GitHub check (any platform)
  UPD.tried = Date.now()
  UPD.checking = (async () => {
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 20000)
    let r, j = null
    try {
      r = await fetch(UPDATE_API, { headers: { Accept: 'application/vnd.github+json' }, cache: manual ? 'no-store' : 'default', signal: ctl.signal })
      if (r.ok) j = await r.json().catch(() => null)
    } catch {
      throw updError('NetworkError', ctl.signal.aborted ? tt('GitHub isn’t responding') : tt('Can’t reach GitHub (offline?)'))
    } finally { clearTimeout(timer) }
    if (r.status === 403 || r.status === 429) { // Rate limit: keep known info, record time only, do not ask for a while
      updSave({ ...(UPD.info || { none: true }), at: Date.now() })
      throw updError('RateLimit', tt('Hit GitHub’s request limit. Try again in about an hour.'))
    }
    if (!r.ok && r.status !== 404) throw updError('HttpError', tt('GitHub returned an error ({status})', { status: r.status }))
    let info = { at: Date.now(), none: true } // 404: no release yet
    const tag = isObj(j) ? str(j.tag_name).trim() : ''
    if (verParse(tag)) {
      info = { at: Date.now(), tag, version: tag.replace(/^v/, ''), name: str(j.name), notes: str(j.body).slice(0, 20000),
        url: /^https:\/\/github\.com\//.test(str(j.html_url)) ? j.html_url : UPDATE_PAGE, published: str(j.published_at) }
    }
    updSave(info)
    return info
  })().finally(() => { UPD.checking = null })
  return UPD.checking
}
function updSave(info) { UPD.info = info; lsSet(UPDATE_KEY, info); renderUpdateBadge() }
/** ⋯ menu › Check for updates */
async function updManualCheck() {
  if (otaHost()) { // App shell: real manifest check (ota-client.js); never the file-update dialog
    toast(tt('Checking for a new version…'), 20000)
    const meta = await otaCheck({ manual: true }).catch(() => null)
    hideToast()
    if (meta && UPD.ota) toast(tt('Update {version} is ready — tap to update', { version: meta.version }), 4000)
    else if (!UPD.ota) toast(tt('You’re on the latest version.'), 4000)
    return
  }
  toast(tt('Checking for a new version…'), 20000)
  let err = null
  try { await updCheck({ manual: true }) } catch (e) { err = e }
  hideToast()
  updSchedule()
  return openUpdateDialog(err)
}

// ---- Badge · menu · dialog ----
function renderUpdateBadge() {
  const el = ui.updBadge
  if (!el) return
  if (!otaHost()) {
    if (UPD.web) {
      el.hidden = false
      const label = UPD.web.version ? tt('Update {version}', { version: UPD.web.version }) : tt('Update ready')
      el.title = UPD.web.version ? tt('Update {version} is ready — tap to update', { version: UPD.web.version }) : tt('Update ready')
      el.setAttribute('aria-label', el.title)
      el.replaceChildren(svgIcon('arrow-up'), h('span', null, label))
      if (ui.sideUpdBtn) {
        ui.sideUpdBtn.hidden = false
        const v = ui.sideUpdBtn.querySelector('.side-upd-ver')
        if (v) v.textContent = UPD.web.version || ''
      }
      return
    }
    el.hidden = true; if (ui.sideUpdBtn) ui.sideUpdBtn.hidden = true; return
  } // Plain web: GitHub/file updater stays suppressed; app badge below is OTA-only
  if (UPD.ota) {
    el.hidden = false
    el.title = tt('Update {version} is ready — tap to update', { version: UPD.ota.version })
    el.setAttribute('aria-label', el.title)
    el.replaceChildren(svgIcon('arrow-up'), h('span', null, tt('Update {version}', { version: UPD.ota.version })))
    if (ui.sideUpdBtn) {
      ui.sideUpdBtn.hidden = false
      const v = ui.sideUpdBtn.querySelector('.side-upd-ver')
      if (v) v.textContent = UPD.ota.version
    }
    return
  }
  if (ui.sideUpdBtn) ui.sideUpdBtn.hidden = true
  const i = updAvailable()
  el.hidden = !i
  if (!i) { el.textContent = ''; return }
  el.title = tt('New version {version} — click to update', { version: i.version })
  el.setAttribute('aria-label', el.title)
  el.replaceChildren(svgIcon('arrow-up'), h('span', null, tt('New version {version}', { version: i.version })))
}
/** Tap on the top badge: OTA update in the app, file update dialog everywhere else */
function updBadgeClick() {
  if (otaHost() && UPD.ota) void applyMobileOta()
  else if (!otaHost() && UPD.web) void applyWebUpdate()
  else openUpdateDialog()
}
/** Apply a staged web update by flushing/draft-acking edits, saving session state, then reloading. */
async function applyWebUpdate() {
  if (UPD.busy || !UPD.web) return false
  UPD.busy = true
  try {
    endRun()
    let settled = false
    for (let attempt = 0; attempt < 3 && !settled; attempt++) {
      if (dirty()) { try { await Promise.race([flush(), new Promise((r) => setTimeout(r, 10000))]) } catch { /* Fall through to the draft */ } }
      if (dirty() || F.conflict || F.error) {
        const revBefore = S.rev
        if (!(await mongoDraftPutAck(10000))) { toast(tt('Couldn’t save your draft, so the update was not applied'), 4000); return false }
        if (S.rev !== revBefore) continue
      }
      settled = true
    }
    if (!settled) { toast(tt('Couldn’t save your draft, so the update was not applied'), 4000); return false }
    try { sessionStorage.setItem(OTA_SES_KEY, JSON.stringify({ ...otaCaptureState(), targetBuild: UPD.web.build || '' })) } catch { /* Ignore */ }
    S.reloading = true
    location.reload()
    return true
  } finally { UPD.busy = false }
}
/** Apply a staged OTA update now. Edits must be MongoDB-acknowledged first (flush, then server draft PUT); an unacked draft aborts the reload and keeps the badge pending. */
async function applyMobileOta() {
  const host = otaHost()
  if (!host || UPD.busy || !UPD.ota) return false
  UPD.busy = true
  try {
    endRun()
    let st = otaCaptureState()
    let settled = false
    for (let attempt = 0; attempt < 3 && !settled; attempt++) {
      if (dirty()) { try { await Promise.race([flush(), new Promise((r) => setTimeout(r, 10000))]) } catch { /* Fall through to the draft */ } }
      if (dirty() || F.conflict || F.error) {
        const revBefore = S.rev
        if (!(await mongoDraftPutAck(10000))) { toast(tt('Couldn’t save your draft, so the update was not applied'), 4000); return false }
        if (S.rev !== revBefore) continue // Typed during the PUT flight: the acked payload is stale, re-ack the newest rev before any reload
      }
      settled = true
    }
    if (!settled) { toast(tt('Couldn’t save your draft, so the update was not applied'), 4000); return false }
    st = otaCaptureState()
    try { sessionStorage.setItem('offidia:ota-session', JSON.stringify({ ...st, targetBuild: UPD.ota.build || '', targetVersion: UPD.ota.version || '' })) } catch { /* Ignore */ }
    const r = await host.apply(UPD.ota)
    if (r === false) { try { sessionStorage.removeItem('offidia:ota-session') } catch { /* Ignore */ } return false }
    return true
  } finally { UPD.busy = false }
}
/** Settings row in ⋯ menu */
function updMenuItem() {
  if (!otaHost()) return UPD.web ? { label: tt('Update now'), icon: 'arrow-up', hint: UPD.web.version || '', action: () => void applyWebUpdate() } : null // Plain web: no GitHub update entries
  if (UPD.ota) return { label: tt('Update now'), icon: 'arrow-up', hint: UPD.ota.version, action: () => void applyMobileOta() }
  const i = updAvailable()
  return i ? { label: tt('Update to the new version…'), icon: 'arrow-up', hint: APP_VERSION + ' → ' + i.version, action: () => openUpdateDialog() }
    : { label: tt('Check for updates'), icon: 'refresh-cw', hint: 'v' + APP_VERSION, action: updManualCheck }
}
/** Where to write new app: 'file' connected local file · server (WebDAV) this file · 'connect' connect to this file first · 'download' download new file */
function updMode() {
  if (F.handle && !F.handle.cloud) return 'file'
  if (!F.handle && hasFsa && location.protocol === 'file:' && !S.detached) return 'connect' // New document is not this file's document: download without connecting to this file
  return 'download'
}
function updModeNote(mode) {
  return mode === 'file' ? tt('Replaces the app part of {name} with the new version. Your document stays as it is.', { name: F.handle.name })
    : mode === 'connect' ? tt('Give write access to this file and its app part is replaced with the new version. Your document stays as it is.')
      : S.detached ? tt('Downloads a file with the new version and the current (new) document. The file open now is left unchanged.')
        : tt('Downloads the new version with your current document inside. Open that file instead of this one.')
}
/** Release notes (Markdown) made readable: heading lines bold, list lines bullets, **bold** · `code` · [text](url) keep text only. All inserted as text (not read as HTML) */
function updNotesEl(md) {
  const plain = (s) => s.replace(/\*\*(.+?)\*\*/g, '$1').replace(/`([^`]+)`/g, '$1').replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '$1')
  return h('div', { class: 'upd-notes' }, str(md).replace(/\r\n?/g, '\n').trim().split('\n').map((line) => {
    let m
    if ((m = /^#{1,6}\s+(.*)$/.exec(line))) return h('div', { class: 'upd-h' }, plain(m[1]))
    if ((m = /^\s*[-*+]\s+(.*)$/.exec(line))) return h('div', { class: 'upd-li' }, plain(m[1]))
    return line.trim() ? h('div', null, plain(line)) : h('div', { class: 'upd-gap' })
  }))
}
const updDate = (iso) => { const d = iso ? new Date(iso) : null; return d && !isNaN(d) ? d.toLocaleDateString(UI_LOCALE) : '' }
/** Update dialog. With new version: release notes and [Update]; without: current version and check result. err: reason just-checked failed */
async function openUpdateDialog(err = null) {
  return // agent-native: update dialog suppressed
  const i = updAvailable(), mode = updMode(), last = UPD.info
  const auto = h('input', { type: 'checkbox' })
  auto.checked = updAutoOn()
  auto.addEventListener('change', () => { lsSet(UPDATE_AUTO_KEY, auto.checked); updSchedule() })
  const parts = []
  if (i) {
    const date = updDate(i.published)
    parts.push(h('p', null, tt('Current version {current} → new version {version}', { current: APP_VERSION, version: i.version }) + (date ? ' · ' + date : '')))
    if (i.notes.trim()) parts.push(updNotesEl(i.notes))
    parts.push(h('p', { class: 'x-note' }, updModeNote(mode)))
  } else {
    parts.push(h('p', null, err ? tt('Couldn’t check for updates: {error}', { error: err.message })
      : last && last.none ? tt('No release has been published yet.') : tt('You’re on the latest version.')))
    parts.push(h('p', null, tt('Current version {current}', { current: APP_VERSION })
      + (last && last.at ? ' · ' + tt('Last checked {time}', { time: new Date(last.at).toLocaleString(UI_LOCALE) }) : '')))
  }
  parts.push(h('p', { class: 'x-note' }, h('a', { href: i ? i.url : UPDATE_PAGE, target: '_blank', rel: 'noopener' }, tt('View releases on GitHub'))))
  parts.push(h('label', { class: 'x-row upd-auto' }, h('span', null, tt('Check for new versions on startup')), auto))
  const v = await modal({ title: i ? tt('New version {version}', { version: i.version }) : tt('Update'), body: h('div', { class: 'upd-body' }, parts),
    actions: i
      ? [{ label: tt('From a downloaded file…'), value: 'file' }, { label: tt('Close'), value: null }, { label: mode === 'download' ? tt('Download the new version') : tt('Update'), value: 'go', primary: true }]
      : [{ label: tt('From a downloaded file…'), value: 'file' }, { label: tt('Check again'), value: 'check' }, { label: tt('Close'), value: null, primary: true }] })
  // All below continues inside button click (user gesture): file picker · write permission prompt never blocked
  if (v === 'go') return updFromRelease(i)
  if (v === 'file') return updFromFile()
  if (v === 'check') return updManualCheck()
}

// ---- Fetch ----
/** Verify fetched text is offidia app and return its app version. Must match want if given */
function updCheckHtml(html, want) {
  if (!str(html).slice(0, 4000).includes('<meta name="generator" content="offidia">') || !locateDocBlock(html)) throw updError('InvalidFile', tt('Not an offidia file'))
  const m = /\nconst APP_VERSION = '([^'\n]+)'/.exec(html)
  const v = m ? m[1] : ''
  if (!verParse(v)) throw updError('InvalidFile', tt('Can’t tell this file’s app version (an old file from before updates?)'))
  if (want && v !== want) throw updError('InvalidFile', tt('The downloaded file’s version ({got}) doesn’t match the release ({want})', { got: v, want }))
  return v
}
async function updFetch(info) {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 90000)
  try {
    let r
    try { r = await fetch(updateRawUrl(info.tag), { cache: 'no-store', signal: ctl.signal }) } catch {
      throw updError('NetworkError', ctl.signal.aborted ? tt('The download is taking too long') : tt('Can’t reach GitHub (offline?)'))
    }
    if (r.status === 404) throw updError('NotFoundError', tt('Release {tag} has no offidia.html. Check that it was published with the Publish command.', { tag: info.tag }))
    if (!r.ok) throw updError('HttpError', tt('Couldn’t download the new version ({status})', { status: r.status }))
    const html = await r.text()
    updCheckHtml(html, info.version)
    return html
  } finally { clearTimeout(timer) }
}
/** Connect to write target (this page file). Must call inside click. true if connected */
async function updConnect() {
  const re = await rememberedHandle()
  if (re && (await adopt(re, true, false, true))) return true // Only when this is page own file (otherwise let user pick below)
  if (IS_WINDOWS_PATH) await copyQuiet(FILE_PATH)
  toast(IS_WINDOWS_PATH ? tt('In the file picker, choose this file you have open. Its path is on the clipboard (Ctrl+V).')
    : tt('In the file picker, choose this file you have open.'), 6000)
  return pickAndAdopt(null)
}
async function updFromRelease(info) {
  if (UPD.busy || !info) return
  if (updMode() === 'connect' && !(await updConnect())) return
  UPD.busy = true
  let html
  try {
    toast(tt('Downloading version {version}…', { version: info.version }), 90000)
    html = await updFetch(info)
  } catch (err) { UPD.busy = false; hideToast(); return updFailed(err) }
  return updInstall(html, info.version)
}
/** Pick downloaded offidia.html from release page to update. Must call inside click (file picker) */
function updFromFile() {
  const input = h('input', { type: 'file', accept: '.html,.htm,text/html', hidden: true })
  input.addEventListener('cancel', () => input.remove())
  input.addEventListener('change', async () => {
    const f = input.files && input.files[0]
    input.remove()
    if (!f || UPD.busy) return
    let html, version
    try { html = await f.text(); version = updCheckHtml(html) } catch (err) { toast(tt('{name}: {error}', { name: f.name, error: err.message }), 5000); return }
    const newer = verCmp(version, APP_VERSION) > 0, mode = updMode()
    const v = await modal({ title: newer ? tt('Update from a downloaded file') : tt('Same or older version'), body: h('div', null,
      h('p', null, tt('Current version {current} → chosen file {version}', { current: APP_VERSION, version })),
      h('p', { class: 'x-note' }, updModeNote(mode))),
    actions: [{ label: tt('Cancel'), value: null }, { label: mode === 'download' ? tt('Download the new version') : newer ? tt('Update') : tt('Replace anyway'), value: 'go', primary: newer, danger: !newer }] })
    if (v !== 'go' || UPD.busy) return
    if (mode === 'connect' && !(await updConnect())) return
    UPD.busy = true
    return updInstall(html, version)
  })
  document.body.append(input)
  input.click()
}

// ---- Replace ----
/** Put current document into new app (html), write to connected file or download. Call with UPD.busy on; turned off here */
async function updInstall(html, version) {
  try {
    if (updMode() !== 'file') {
      hideToast()
      downloadHtml(await docOutData(docOut(html, S.doc)))
      await modal({ title: tt('New version downloaded'), body: h('div', null,
        h('p', null, tt('The downloaded file holds your current document and the new app ({version}).', { version })),
        h('p', null, S.detached ? tt('Open the downloaded file to keep working on the new document.') : tt('Replace the file you have open with the downloaded one, then open it.'))) })
      return
    }
    const handle = F.handle
    await updWrite(html)
    // If written to this page own file, reopen to show new app (server file is always this page address). New document write file is not this page file
    if (!S.detached && !handle.davTarget && (handle.dav || (handle.name === FILE_NAME && location.protocol === 'file:'))) {
      toast(tt('Reopening with the new version ({version})…', { version }), 10000)
      if (dirty()) draftPut() // Changes arriving while writing: reopening asks recovery
      S.reloading = true // Skip leave confirmation (beforeunload)
      location.reload()
    } else {
      hideToast()
      await modal({ title: tt('Updated to the new version'), body: tt('Updated {name} to the new version ({version}). Open that file again to run the new version.', { name: handle.name, version }) })
    }
  } catch (err) {
    hideToast()
    void updFailed(err)
  } finally { UPD.busy = false }
}
/** Write whole connected local file (or server this-file) as new app + current document. Queues on same line (diskTask) as save engine (sync-file.js), same rules */
async function updWrite(html) {
  endRun()
  if (dirty()) await flush()
  return diskTask(async () => {
    const handle = F.handle
    if (!handle || handle.cloud) throw updError('NotConnected', tt('No file is connected'))
    if (F.conflict) throw updError('Conflict', tt('Resolve the conflict with the file first'))
    const changed = () => updError('Changed', tt('The file was changed elsewhere. Load the changes, then try again.'))
    const rev = S.rev, o = docOut(html, S.doc), out = await docOutData(o) // Large document is Blob (core-fileformat.js)
    let after
    if (handle.save) { // Server: write only if version last seen (sync-dav.js)
      try { after = await handle.save(out, F.stamp) } catch (err) { throw err && err.name === 'ConflictError' ? changed() : err }
    } else {
      if (!sameStamp(F.stamp, await handle.getFile())) throw changed()
      const w = await handle.createWritable()
      try { await w.write(out) } catch (err) { try { await w.abort() } catch { /* Ignore */ } throw err }
      await w.close()
      after = await handle.getFile()
    }
    if (F.handle !== handle) return
    F.shell = o.shell
    F.stamp = F.seen = stampOf(after)
    F.lastBody = o.body
    F.lastAssets = o.lastAssets
    F.size = o.size
    F.error = null
    F.savedAt = new Date()
    if (S.rev === rev) { S.savedRev = rev; F.firstPending = 0; clearDraft() }
  }).finally(renderStatus)
}
async function updFailed(err) {
  console.warn('[offidia] Update failed', err)
  const v = await modal({ title: tt('Couldn’t update'), body: h('div', null,
    h('p', null, (err && err.message) || String(err)),
    h('p', null, tt('Download offidia.html from the releases page, then click “From a downloaded file…” and choose it to update the same way.'))),
  actions: [{ label: tt('Close'), value: null }, { label: tt('Open the releases page'), value: 'page' }, { label: tt('From a downloaded file…'), value: 'file', primary: true }] })
  if (v === 'page') window.open((UPD.info && UPD.info.url) || UPDATE_PAGE, '_blank', 'noopener')
  if (v === 'file') updFromFile()
}
