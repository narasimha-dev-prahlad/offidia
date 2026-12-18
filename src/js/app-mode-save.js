// ===================================================================
// G. mode, save, autosave copies, dialogs, search, global events, boot, script API
// ===================================================================
const modeKey = () => 'offidia:mode:' + S.doc.docId
function setMode(m) {
  if (S.mode === m) return
  endRun(); closeMenu(); closePop(); hideFmt(); clearBlockSel(); hideGutter()
  S.mode = m
  // Remember edits connected to file only: if permission still alive next open, continue straight in edit mode
  lsSet(modeKey(), m === 'edit' && (F.handle || window.offidiaMobile || window.offidiaDesktop) ? 'edit' : null)
  renderAll()
}
async function enterEdit() {
  if (S.mode === 'edit') return
  if (F.handle) { setMode('edit'); return }
  if (MONGO.on) { setMode('edit'); return }
  if (window.offidiaMobile || window.offidiaDesktop) { if (await mongoRetryBoot()) setMode('edit'); else { setMode('edit'); toast(mongoFailText(), 5000) } return } // App is Mongo-only: never fall through to file/WebDAV connect
  if (MONGO.auth && /^https?:$/.test(location.protocol)) { const ok = await Promise.race([mongoRetryBoot(), new Promise((r) => setTimeout(() => r(false), 2500))]); if (ok) setMode('edit'); else { setMode('edit'); toast(mongoFailText(), 5000) } return } // Agent build: signed-out editing stays local in this browser (server sync resumes after sign-in) instead of refusing to edit — and never waits out the probe retries to do it
  if (cloudLink()) { // File connected to cloud
    if (cloudDraftPending()) { toast(tt('Restore or discard the draft above to reconnect to the cloud'), 5000); setMode('edit'); return }
    if (cloudResuming) { // Already connecting (pressed [Connect] in banner or auto-connect): wait for it. Even if connect fails, continue editing with autosave copy
      const r = await cloudResuming.done
      if (r === null) return // Pressed [Stop] in banner: stay in view mode
      if (!r && !F.handle) toast(tt("Couldn't connect to the cloud, so edits are kept in this browser for now. Click the status indicator to reconnect."), 5000)
      setMode('edit')
      return
    }
    // Never reconnect without asking: connecting would switch screen to cloud contents, and user may have enabled editing to import another document.
    // Choose in connect guide — reconnect to that cloud file (default) · edit without connecting · different save target (file · server)
    if ((await connectFlow('edit')) !== null) setMode('edit')
    return
  }
  // Page opened over http(s): if server accepts WebDAV writes, connect to its file (sync-dav.js). If login needed, browser asks now
  if (await davDetect(true)) {
    if (!davOff() && (await davConnect(true))) { setMode('edit'); return }
    if ((await connectFlow('edit', true)) !== null) setMode('edit') // Disconnected or failed to connect: pick in connect guide
    return
  }
  if (!hasFsa) {
    setMode('edit')
    toast(tt("This browser can't write to files directly. Connect to cloud from the document menu, or press Ctrl+S after editing to download a new file."), 6000)
    return
  }
  const re = await rememberedHandle()
  if (re && (await adopt(re, true, false, true))) { setMode('edit'); return } // Same-name file in another folder: use file picker
  if ((await connectFlow('edit', true)) !== null) setMode('edit') // Connected, or chose edit without connecting (server asked above)
}
async function exitEdit() {
  setMode('view')
  if (F.handle && dirty()) await flush()
  else if (!F.handle && dirty()) toast(tt('You have unsaved changes. Press Ctrl+S to save.'), 4000)
}
/**
 * Discard the carried-in document (S.carried: a document from elsewhere loaded via a remembered connection) and return to the document in this HTML file.
 * Pending changes there are flushed first and the connection cut (its content is not deleted). For cloud, do not reconnect on later opens either.
 */
async function discardCarried() {
  const c = S.carried
  if (!c) return
  const go = await modal({ title: tt('Discard carried-over document'),
    body: tt('The document on screen was carried over from {from}; it isn’t the document in this HTML file. Disconnect and go back to this file’s document? What’s saved in {from} won’t be deleted.', { from: c.from }),
    actions: [{ label: tt('Cancel'), value: false }, { label: tt('Discard and use this file’s document'), value: true, danger: true }] })
  if (!go || S.carried !== c) return
  endRun()
  if (F.handle && dirty() && !F.conflict) { try { await flush() } catch { /* Changes that could not be written there are discarded with it */ } }
  const cloud = c.cloud || !!(F.handle && F.handle.cloud)
  disconnect(false)
  if (cloud) cloudForget()
  clearDraft()
  closeMenu(); hideFmt()
  S.doc = bootDoc() || starterDoc('new-' + cyrb53(location.origin + location.pathname).toString(36))
  S.undo = []; S.redo = [] // Prevent document discarded by undo from reviving and not being saved to this file
  S.rev++
  S.savedRev = S.rev
  S.carried = null
  if (!pageById(S.pageId)) S.pageId = S.doc.home
  setHash(S.pageId, true)
  if (S.mode === 'edit') setMode('view'); else renderAll()
  toast(tt('Back to this file’s document'))
}
/**
 * Document menu "New document…": start fresh from an empty document. The new document is independent with a fresh docId, starting with
 * file · cloud connections all cut. The connection remembered in this HTML file (file handle · cloud file) is not carried into it (cloudHome becomes the new document's).
 * The current document and its connection are not deleted: pending changes to the connected place are flushed, unsaved changes kept as a temporary copy.
 * So reopening this HTML file returns to the original document and connection, and the temporary copy can be restored too.
 * The new document is first saved to a new HTML file or the cloud on save (connectFlow → newDocSaveFlow).
 */
async function startNewDocument() {
  if (MONGO.on || MONGO.auth) {
    if (!MONGO.on && !(await mongoRetryBoot())) { if (!dirty()) { draftPut(); toast(mongoFailText(), 5000) } return }
    endRun()
    clearTimeout(F.timer); clearTimeout(draftTimer)
    if (dirty() && !F.conflict) { try { await flush() } catch { /* draftPut below */ } }
    if (dirty() || F.conflict || F.error) draftPut() // Auto-save over manual save: keep unsaved edits as the current notebook's draft and start the new one anyway (the draft applies when switching back)
    try { await freshNotebook(); toast(tt('New document started. Saved to MongoDB.'), 4000) }
    catch { toast(tt('Could not create the new notebook'), 4000) }
    return
  }
  const target = F.handle ? handleLabel(F.handle) : ''
  const keep = target ? tt('The current document stays as saved in {target}.', { target })
    : dirty() ? tt('Unsaved changes to the current document are kept as a draft in this browser; reopen this HTML file to recover them.')
      : tt('The current document stays in this HTML file.')
  const yes = await modal({ title: tt('New document'), body: h('div', null,
    h('p', null, tt('Start over from a blank document. The new document stands on its own with no file or cloud connection, and is first saved to a new file or the cloud when you save it.')),
    h('p', null, keep)),
  actions: [{ label: tt('Cancel'), value: false }, { label: tt('Start from blank'), value: true, primary: true }] })
  if (!yes) return
  endRun()
  if (F.handle && dirty() && !F.conflict) { try { await flush() } catch { /* Unwritten changes remain in autosave copy below */ } }
  if (dirty()) { clearTimeout(draftTimer); draftPut() } // Reopening this file shows recovery banner
  disconnect(false) // Disconnect while remembering current document connection: reopening this HTML file reconnects as before
  if (PEEK) dropPeek()
  closeMenu(); closePop(); hideFmt(); hideGutter()
  const home = newPage('')
  S.doc = normalizeDoc({ format: FORMAT, version: 1, docId: uuid(), title: tt('New document'), home: home.id, modified: nowIso(), pages: [home] })
  cloudHome = S.doc.docId // Cloud connection also looks only for new document's own
  S.detached = true
  S.carried = null
  S.undo = []; S.redo = [] // Prevent document revived by undo from being written to new document save target
  S.rev++
  S.savedRev = S.rev // Nothing written yet: closing empty document asks nothing
  S.expanded = new Set([home.id])
  S.pageId = home.id
  if (S.mode !== 'edit') setMode('edit') // Even in view mode, edit immediately without asking connection
  go(home.id, { replace: true, focusTitle: true })
  if (MONGO.on) {
    try { await mongoCreateForNewDoc(S.doc); toast(tt('New document started. Saved to MongoDB.'), 4000) }
    catch { toast(tt('New document started. Could not save to the server.'), 4000) }
    return
  }
  toast(tt('Started a new document. Press Ctrl+S to save it.'), 4000)
}
async function saveNow() {
  endRun()
  if (F.handle) { await flush(); if (!dirty() && !F.conflict) toast(tt('Saved')); return }
  if (window.offidiaMobile || window.offidiaDesktop) { if (await mongoRetryBoot()) { if (S.mode !== 'edit') setMode('edit'); await flush() } else if (!dirty()) toast(mongoFailText(), 5000); return } // App is Mongo-only
  if (MONGO.auth && /^https?:$/.test(location.protocol)) { if (await mongoRetryBoot()) { if (S.mode !== 'edit') setMode('edit'); await flush() } else if (!dirty()) toast(mongoFailText(), 5000); return }
  if (hasFsa || davMaybe()) {
    // Pick in connect guide: connect to file (live save) · download copy · cancel (does nothing)
    const r = await connectFlow('save')
    if (r) { if (S.mode !== 'edit') setMode('edit') } else if (r === false) await downloadCopy()
    return
  }
  await downloadCopy()
}
const fileSafe = (s) => s.replace(/[\\/:*?"<>|]+/g, '_').trim() || 'offidia'
async function downloadCopy() {
  if (MONGO.on) await mongoMaterializeAssets()
  let o, data
  try { o = docOut(F.shell || pristineShell(), S.doc); data = await docOutData(o) } catch (err) {
    if (docTooBigErr(err)) { void docTooBig('save'); return } // Exceeded size fit in one document (doc-split.js)
    throw err
  }
  docSizeSeen(o.size)
  downloadHtml(data)
}
/** Download whole HTML (text · Blob) containing current document under this file name. Without connection, that file itself is the saved copy. */
function downloadHtml(data) {
  const a = h('a', { href: URL.createObjectURL(new Blob([data], { type: 'text/html' })), download: (!S.detached && FILE_NAME) || fileSafe(S.doc.title) + '.html' })
  document.body.append(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
  if (!F.handle && !window.offidiaMobile && !window.offidiaDesktop) { S.savedRev = S.rev; clearDraft(); renderStatus() }
}

// ---- Autosave copies: safety net while file cannot be written ------------------------------------------
// Keep also while connected to cloud · server (WebDAV): closing window without uploading due to offline · expired login must not lose it (deleted once uploaded).
const draftWanted = () => !F.handle || !!F.handle.save
const draftKey = () => 'offidia:draft:' + S.doc.docId
let draftTimer = 0
/** Keep a temporary copy. A large document (assets in asset blocks — core-fileformat.js) keeps only text, minus assets: it would not fit this browser's storage.
 *  Restoring that copy takes assets from the file (unsaved new images · files are lost). Text alone larger than storage is not kept either (lsSet fails silently) */
function draftPut() {
  if (MONGO.on) { mongoDraftPut(); return }
  lsSet(draftKey(), { at: Date.now(), body: docText(S.doc, docAssetTotal(S.doc) > DOC_LIMIT.inline) })
}
function scheduleDraft() {
  clearTimeout(draftTimer)
  draftTimer = setTimeout(() => { if (draftWanted() && dirty()) draftPut() }, 800)
}
function clearDraft() { clearTimeout(draftTimer); lsSet(draftKey(), null); if (MONGO.on) mongoDraftClear() }
/** Show banner asking whether to recover leftover autosave copy, if any. true if shown */
function checkDraft() {
  if (MONGO.on) return false // Server draft applied quietly at boot (sync-mongo.js)
  const d = lsGet(draftKey(), null)
  if (!d || typeof d.body !== 'string') return false
  const doc = parseDocText(d.body)
  if (!doc || docText(doc, true) === docText(S.doc, true)) { clearDraft(); return false } // Asset keys are in text: compare without assets
  showBanner('draft', [h('span', null, svgIcon('save')),
    h('span', { class: 'grow' }, tt('Unsaved changes were left in this browser ({time}).', { time: new Date(d.at).toLocaleString(UI_LOCALE) })),
    h('button', { onclick: () => { clearDraft(); hideBanner(); cloudAfterDraft(false) } }, tt('Discard')),
    h('button', { class: 'primary', onclick: () => {
      hideBanner(); endRun(); checkpoint()
      doc.assets = { ...S.doc.assets, ...doc.assets }
      S.doc = doc
      touched(); renderAll()
      if (F.handle) toast(tt('Draft restored. Saving to the connected location.'), 4000)
      else toast(tt('Draft restored. Connect to a file in edit mode, or press Ctrl+S to save.'), 5000)
      cloudAfterDraft(true)
    } }, tt('Restore'))])
  return true
}
function onDocChanged() {
  if (MONGO.switching) return
  if (F.handle) scheduleWrite()
  if (draftWanted()) scheduleDraft()
  renderStatus()
}

