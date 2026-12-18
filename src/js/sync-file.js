// ===================================================================
// F. Core of edit mode: real-time sync with this HTML file (File System Access API)
// ===================================================================
// · Write: change → 400ms debounce (max 2s even during continuous input) → into the shell with the document removed from the actual disk bytes (F.shell)
//   put back only the document block (large documents + asset block — core-fileformat.js) and write. App code stays byte-for-byte identical.
// · Stamp: lastModified+size as reported by the filesystem. Re-read just before writing and compare with what we last saw;
//   if different, do not write — so as not to overwrite edits by other programs (editors, AI agents).
// · Watch: check the stamp every second. If it changed and there are no local changes, reload automatically;
//   if both sides changed, ask which to keep. If the document block is broken (someone is editing it), wait.
// · All disk reads/writes are queued in one line via diskTask: so our own writes are not mistaken for external edits.
// · Cloud (cloud-core.js) · server (sync-dav.js): if F.handle is that file, the stamp is the server version (rev), and writes go through handle.save,
//   only "Only when it is the last seen version" (last-seen version only) (on mismatch, ConflictError → external-change handling below). Intervals follow handle.pace.
const hasFsa = typeof window.showOpenFilePicker === 'function'
const F = {
  // shell: the shell with the document removed from the file (document block emptied, no asset block) · lastBody · lastAssets: the text of the document block and asset blocks last in the file · size: that document's size
  handle: null, shell: null, stamp: null, seen: null, lastBody: null, lastAssets: null, size: 0, chain: Promise.resolve(),
  timer: 0, firstPending: 0, flushQueued: false, pollQueued: false, writing: false,
  conflict: null, error: null, savedAt: null, poll: 0,
  own: false, // Whether the connected target is this page's own file (isOwnBlock in sync-connect.js)
}
const stampOf = (f) => (f ? (f.rev != null ? { r: f.rev, s: f.size } : { m: f.lastModified, s: f.size }) : null)
const sameStamp = (a, f) => !!a && !!f && (a.r != null || f.rev != null ? a.r === f.rev : a.m === f.lastModified && a.s === f.size)
const normBlock = (s) => (s || '').replace(/\r\n/g, '\n').trim()
function diskTask(fn) { const t = F.chain.then(fn); F.chain = t.catch(() => {}); return t }
// Save · watch intervals (ms): write debounce, max maximum wait during continuous input, again changes arriving while writing, retry after failure, poll watching
const LOCAL_PACE = { write: 400, max: 2000, again: 250, retry: 3000, poll: 1000 }
// Large documents (at characters or more) rewrite the whole file (hundreds of MB) on each save: do not write more often than that
const BIG_PACE = { at: 256e6, write: 3000, max: 15000, again: 3000 }
const pace = () => {
  const p = (F.handle && F.handle.pace) || LOCAL_PACE
  return F.size < BIG_PACE.at ? p : { ...p, write: Math.max(p.write, BIG_PACE.write), max: Math.max(p.max, BIG_PACE.max), again: Math.max(p.again, BIG_PACE.again) }
}
/** Save-target name shown in status · notifications: local is the file name, cloud is "Dropbox · file name", server is "host · file name" */
const handleLabel = (hd) => (!hd ? '' : hd.mongo ? 'MongoDB · ' + ((S.doc && S.doc.title) || hd.name) : hd.cloud ? CLOUD[hd.cloud].name + ' · ' + hd.name
  : hd.dav ? (hd.davTarget ? new URL(hd.davTarget).host : location.host) + ' · ' + hd.name : hd.name)
/** Pick text matching the save-target kind: cloud · server (WebDAV) · local file */
const byKind = (hd, cloud, dav, disk) => (hd.mongo ? dav : hd.cloud ? cloud : hd.dav ? dav : disk)

function renderStatus() {
  if (!ui.status) return
  let cls = '', text
  if (!F.handle && MONGO.auth) {
    cls = 'bad'; text = mongoFailText()
    if (dirty()) text += ' · ' + tt('Unsaved changes (Ctrl+S)')
  } else if (!F.handle) {
    text = DAV.state === 'yes' ? tt('Not connected to the server') : hasFsa ? tt('Not connected to a file') : tt('Not connected')
    if (dirty()) { cls = 'warn'; text += ' · ' + tt('Unsaved changes (Ctrl+S)') }
  } else if (F.conflict) {
    cls = 'bad'
    text = F.conflict.kind === 'invalid' ? byKind(F.handle, tt("Can't read the cloud document"), tt("Can't read the server document"), tt('Can’t read the document on disk'))
      : byKind(F.handle, tt('Conflict with cloud'), tt('Conflict with server'), tt('Conflict with disk'))
  }
  else if (F.error) { cls = 'bad'; text = F.error.name === 'NetworkError' ? tt('Offline · Retrying') : docTooBigErr(F.error) ? tt('Too large to save · Click to split') : F.error.status === 400 ? tt('Save failed · Invalid data') : tt('Save failed · Retrying') }
  else if (F.writing || dirty()) { cls = 'busy'; text = tt('Saving…') }
  else { cls = 'ok'; text = F.savedAt ? tt('Saved {time}', { time: F.savedAt.toLocaleTimeString(UI_LOCALE) }) : tt('Saved') }
  ui.status.className = 'status edit-only ' + cls
  ui.status.title = F.handle ? tt('Edits are saved to {name} in real time', { name: handleLabel(F.handle) })
    : (window.offidiaMobile || window.offidiaDesktop) ? tt('Document settings')
    : MONGO.auth ? tt('Click to reconnect to the MongoDB server')
    : DAV.state === 'yes' ? tt('Click to connect to the server this note came from, or the cloud') : hasFsa ? tt('Click to connect to this HTML file or the cloud') : tt('Connect to server')
  ui.status.style.cursor = 'pointer'
  if (F.handle) ui.status.setAttribute('aria-haspopup', 'menu')
  else ui.status.removeAttribute('aria-haspopup')
  ui.status.replaceChildren(...[h('span', { class: 'dot' }), h('span', null, text),
    F.handle && h('span', { style: 'color:var(--faint)' }, '· ' + handleLabel(F.handle))].filter(Boolean))
  ui.status.dataset.statusText = ui.status.textContent.trim() // agent-native: dot-only topbar; full line lives here, descriptive title above stays the hover/click hint
  ui.status.setAttribute('aria-label', ui.status.dataset.statusText)
}
function onStatusClick(anchorEl) {
  const anchor = anchorEl instanceof Element ? anchorEl : ui.status
  const fromMenu = anchor !== ui.status // ⋯ menu item (status hidden ≤760px): act directly, no intermediate status menu
  if (F.handle && docTooBigErr(F.error)) { void splitFlow(); return } // Could not save because of size: split (doc-split.js)
  if (F.handle?.mongo) {
    if (fromMenu) { openDocumentMenu(anchor); return }
    openMenu(ui.status.getBoundingClientRect(), [
      { label: ui.status.dataset.statusText || tt('MongoDB') },
      { label: tt('Notebooks'), icon: 'library', hint: handleLabel(F.handle), action: () => openDocumentMenu(ui.status) },
    ], { keyboard: true })
    return
  }
  if (F.handle) { openConnMenu(fromMenu ? anchor : undefined); return }
  if (MONGO.auth && /^https?:$/.test(location.protocol)) {
    if (fromMenu) { void mongoRetryBoot().then((ok) => { if (!ok && !dirty()) toast(mongoFailText(), 5000) }); return }
    openMenu(ui.status.getBoundingClientRect(), [
      { label: ui.status.dataset.statusText || tt('MongoDB'), icon: 'library' },
      { label: tt('Reconnect to MongoDB'), icon: 'refresh-cw', action: () => { void mongoRetryBoot().then((ok) => { if (!ok && !dirty()) toast(mongoFailText(), 5000) }) } },
    ], { keyboard: true })
    return
  }
  if (hasFsa || davMaybe()) connectFlow()
  else cloudConnectFlow(cloudLink())
}
/** Clicking the status indicator while connected: the connect menu (disconnect; for cloud, connect immediately on open) */
function openConnMenu(anchorEl) {
  const hd = F.handle
  const anchor = anchorEl || ui.status
  openMenu(anchor.getBoundingClientRect(), [
    hd.mongo ? { label: tt('Notebooks'), icon: 'library', hint: handleLabel(hd), action: () => openDocumentMenu(anchor) }
      : hd.cloud ? cloudMenuItem()
      : hd.dav ? { label: tt('Disconnect from server'), icon: '⛓', hint: handleLabel(hd), action: () => {
        disconnect(true)
        toast(tt("Disconnected from the server. From now on, edits are kept temporarily in this browser, and the note won't reconnect to the server automatically next time."), 5000)
      } }
        : { label: tt('Disconnect file'), icon: '⛓', hint: hd.name, action: () => { disconnect(true); toast(tt('Disconnected the file.')) } },
    hd.cloud && cloudAutoMenuItem(),
  ].filter(Boolean), { keyboard: true, cls: 'conn-menu' })
}

// ---- Writing ------------------------------------------------------------------
function scheduleWrite(delay = pace().write) {
  if (!F.handle || F.conflict) return
  if (!F.firstPending) F.firstPending = Date.now()
  clearTimeout(F.timer)
  F.timer = setTimeout(flush, Date.now() - F.firstPending > pace().max ? 0 : delay)
}
function flush() {
  clearTimeout(F.timer)
  if (F.flushQueued) return F.chain
  F.flushQueued = true
  return diskTask(async () => { F.flushQueued = false; await writeNow() })
}
async function writeNow() {
  const handle = F.handle
  if (!handle || F.conflict || !dirty()) { F.firstPending = 0; renderStatus(); return }
  const rev = S.rev
  F.writing = true
  renderStatus()
  try {
    // Data to save: a small document is one HTML text; a large document is a Blob (document block + asset blocks — not merged into a single string)
    const o = handle.mongo ? null : docOut(F.shell, S.doc), data = handle.mongo ? null : await docOutData(o)
    if (F.handle !== handle) return
    let after
    if (handle.mongo) {
      after = await handle.save(null, F.stamp)
    } else if (handle.save) {
      // Cloud · server: write without pre-checking, only "Only when it is the last seen version" (last-seen version only). If it changed in between, ConflictError (catch below)
      after = await handle.save(data, F.stamp)
    } else {
      const file = await handle.getFile()
      if (!sameStamp(F.stamp, file)) { F.seen = stampOf(file); await diskChanged(handle, file); return }
      const w = await handle.createWritable()
      try { await w.write(data) } catch (err) { try { await w.abort() } catch { /* Ignore */ } throw err }
      await w.close()
      after = await handle.getFile()
    }
    if (F.handle !== handle) return
    F.stamp = F.seen = stampOf(after)
    if (o) { F.shell = o.shell; F.lastBody = o.body; F.lastAssets = o.lastAssets; F.size = o.size }
    F.error = null
    F.savedAt = new Date()
    if (S.rev === rev) { S.savedRev = rev; F.firstPending = 0; clearDraft() } // Changes arriving while writing go to the next write (the draft is cleared then too)
    if (o) docSizeSeen(o.size) // Notify when close to the size that fits in one document (doc-split.js)
  } catch (err) {
    if (F.handle !== handle) return
    if (err && err.name === 'ConflictError') { // Cloud · server: saved elsewhere first → same handling as an external change
      try {
        const file = await handle.getFile()
        if (F.handle === handle) { F.seen = stampOf(file); await diskChanged(handle, file) }
      } catch (e2) { if (F.handle === handle) F.error = e2 }
      return
    }
    F.error = err
    // Rewriting a large document's asset Blob may have failed: create a fresh one on the next write (offline · permissions are unrelated to the Blob)
    if (!err || !/^(NetworkError|NotAllowedError|SecurityError)$/.test(err.name)) ASSET_BLOBS.clear()
    if (docTooBigErr(err)) { console.warn('[offidia] Save failed: document too large', err.message); void docTooBig('save'); return } // Retrying gives the same result: stop until split
    // Expected failures (offline, expired cloud login · server permission · missing file) are handled as notifications, so they are only logged as warnings
    if (err && (err.name === 'NetworkError' || (handle.save && (err.name === 'NotAllowedError' || err.name === 'NotFoundError')))) console.warn('[offidia] Save failed', err.message)
    else console.error('[offidia] Save failed', err)
    if (err && (err.name === 'NotAllowedError' || err.name === 'SecurityError')) {
      toast(byKind(handle, handle.cloud && tt('Your {service} sign-in expired or lacks permission. Click the status indicator to reconnect. {detail}', { service: CLOUD[handle.cloud].name, detail: cloudErrMsg(err) }),
        tt("You don't have permission to save to the server. Click the status indicator to reconnect. {detail}", { detail: cloudErrMsg(err) }),
        tt('No permission to write to the file. Click the status indicator to reconnect.')), 6000)
      disconnect(false); scheduleDraft() // Unsaved changes go to this browser's draft
    } else if (err && err.name === 'NotFoundError') {
      toast(byKind(handle, tt("Can't find the file in the cloud (moved or deleted?). Reconnect or download a copy."),
        tt("Couldn't find the file on the server (moved or deleted?). Reconnect or download a copy."),
        tt('Can’t find the connected file (moved or deleted?). Reconnect or download a copy.')), 6000)
      disconnect(false); scheduleDraft()
    }
  } finally {
    F.writing = false
    renderStatus()
    if (F.handle === handle && !F.conflict && dirty() && !docTooBigErr(F.error) && F.error?.status !== 400) scheduleWrite(F.error ? pace().retry : pace().again) // A 400 rejects this payload deterministically: retrying it every 3s never helps; the next edit re-attempts
  }
}

// ---- External-change detection -------------------------------------------------------------
async function diskChanged(handle, file) {
  const r = await readDocFile(file) // Large files are read in pieces
  if (F.handle !== handle) return
  if (r.body !== null && normBlock(r.body) === normBlock(F.lastBody) && sameAssets(r.assets, F.lastAssets)) {
    // The document is unchanged — only app code or timestamps changed. Accept the new shell and keep writing.
    const codeChanged = r.shell !== F.shell
    F.shell = r.shell
    F.stamp = stampOf(file)
    if (codeChanged) toast(tt('The app code in the file has changed. Reload to apply the new code.'), 5000)
    return
  }
  const incoming = r.body ? parseDocText(r.body, r.assets) : null
  if (!incoming) { F.conflict = { kind: 'invalid' }; showConflict(); renderStatus(); return }
  if (!dirty()) { applyDisk(incoming, r, file); toast(byKind(handle, tt('Loaded changes from the cloud'), tt('Loaded changes from the server'), tt('Loaded changes from the file'))); return }
  F.conflict = { kind: 'both' }
  showConflict()
  renderStatus()
}
/** Apply the disk document to the screen. Undo can return to the previous state. r: what was read from that file (readDocFile) */
function applyDisk(incoming, r, file) {
  const caret = captureCaret(), scroll = ui.scroller.scrollTop
  endRun()
  checkpoint()
  incoming.assets = { ...S.doc.assets, ...incoming.assets }
  S.doc = incoming
  S.rev++
  S.savedRev = S.rev
  F.shell = r.shell
  F.stamp = F.seen = stampOf(file)
  F.lastBody = r.body
  F.lastAssets = r.assets
  F.size = (file && file.size) || 0
  F.conflict = null
  F.error = null
  F.savedAt = new Date()
  hideBanner()
  closeMenu(); hideFmt()
  if (!pageById(S.pageId)) S.pageId = S.doc.home
  renderAll()
  ui.scroller.scrollTop = scroll
  if (caret) focusEditable(caret.key, caret.offset)
  clearDraft()
}
function startPolling() { clearInterval(F.poll); F.poll = setInterval(pollDisk, pace().poll) }
function pollDisk() {
  if (!F.handle || F.pollQueued || F.flushQueued || F.writing || document.hidden) return
  F.pollQueued = true
  diskTask(async () => {
    F.pollQueued = false
    const handle = F.handle
    if (!handle) return
    if (handle.mongo) { await mongoPoll().catch((err) => console.warn('[offidia] Poll failed', err.message || err)); return } // A poll failure is not a save failure: never overwrite F.error with it (it stuck forever after one transient timeout)
    let file
    try { file = await handle.getFile() } catch (err) {
      if (handle.save && err && err.name === 'NotAllowedError') { // Login expired or the server blocked reading: disconnect and fall back to the draft
        toast(handle.cloud ? tt('Your {service} sign-in expired or lacks permission. Click the status indicator to reconnect.', { service: CLOUD[handle.cloud].name })
          : tt("The server won't let you read the file. Click the status indicator to reconnect. {detail}", { detail: cloudErrMsg(err) }), 6000)
        disconnect(false); scheduleDraft()
        return
      }
      if (!F.error) {
        F.error = err; renderStatus()
        const error = err.message || err.name
        toast(byKind(handle, tt("Can't read the file in the cloud: {error}", { error }), tt("Can't read the file on the server: {error}", { error }), tt('Can’t read the connected file: {error}', { error })), 5000)
      }
      return
    }
    // When reading works again, clear errors raised while watching (if there are unsaved changes, the next write retry clears them)
    const hadError = !!F.error
    if (F.error && (F.error.name === 'NotFoundError' || !dirty())) F.error = null
    if (sameStamp(F.seen, file)) { if (hadError && !F.error) renderStatus(); return }
    F.seen = stampOf(file)
    F.conflict = null
    await diskChanged(handle, file)
    if (!F.conflict) hideBanner()
    renderStatus()
    if (!F.conflict && dirty()) scheduleWrite()
  })
}
function showConflict() {
  const c = F.conflict
  if (!c || !F.handle) return hideBanner()
  const name = handleLabel(F.handle)
  const msg = c.kind === 'invalid'
    ? tt('Can’t read the document block in {name}. Another program may be editing it, or the JSON is broken. It will reload automatically once the file is fixed; saving is paused until then.', { name })
    : tt('{name} was changed elsewhere, and there are also unsaved changes here.', { name })
  showBanner('conflict', [h('span', null, svgIcon('triangle-alert')), h('span', { class: 'grow' }, msg),
    c.kind === 'both' && h('button', { onclick: () => resolveConflict('disk') }, tt('Load file contents')),
    h('button', { class: 'primary', onclick: () => resolveConflict('mine') }, tt('Overwrite with my version'))])
}
// The top banner reuses one element (draft · conflict · cloud reconnect …). Record in kind which banner is currently asking.
function showBanner(kind, children) { ui.banner.replaceChildren(...children.filter(Boolean)); ui.banner.dataset.kind = kind; ui.banner.hidden = false }
function hideBanner() { if (ui.banner) { ui.banner.hidden = true; ui.banner.textContent = ''; delete ui.banner.dataset.kind } }
const bannerKind = () => (ui.banner && !ui.banner.hidden && ui.banner.dataset.kind) || ''
function resolveConflict(which) {
  return diskTask(async () => {
    const handle = F.handle
    if (!handle) return
    const file = await handle.getFile(), r = await readDocFile(file)
    if (which === 'disk') {
      const incoming = r.body ? parseDocText(r.body, r.assets) : null
      if (!incoming) { toast(tt('Can’t read the document in the file')); return }
      applyDisk(incoming, r, file)
      toast(tt('Loaded the file contents. Press Ctrl+Z to go back to your version.'), 4000)
    } else {
      if (r.body !== null) F.shell = r.shell // If the shell is damaged, restore the whole file from the last known shell
      F.stamp = F.seen = stampOf(file)
      F.conflict = null
      hideBanner()
      if (!dirty()) S.savedRev = -1
    }
  }).then(() => { renderStatus(); if (which === 'mine') flush() }, (e) => { toast(tt("Couldn't read the file: {error}", { error: cloudErrMsg(e) }), 5000) })
}

