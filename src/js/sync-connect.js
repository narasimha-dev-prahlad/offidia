// ---- Connecting: getting a file handle, permission, remembering --------------------------------------------
// Handles are remembered in IndexedDB by docId+file name, so the next open only confirms permission, without a file picker.
// Caution: HTML files opened over file:// share one IndexedDB store (Chrome). So a revived handle is
// used only when its name matches the current file and that file's document docId matches the current document (checked in adopt).
function idb(op, key, val) {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('offidia-handles', 1)
    req.onupgradeneeded = () => req.result.createObjectStore('h')
    req.onerror = () => reject(req.error)
    req.onsuccess = () => {
      const db = req.result
      try {
        const tx = db.transaction('h', op === 'get' ? 'readonly' : 'readwrite')
        const st = tx.objectStore('h')
        const r = op === 'get' ? st.get(key) : op === 'put' ? st.put(val, key) : st.delete(key)
        r.onsuccess = () => resolve(r.result)
        r.onerror = () => reject(r.error)
        tx.oncomplete = () => db.close()
      } catch (err) { db.close(); reject(err) }
    }
  })
}
const handleKey = (name) => S.doc.docId + '\u001f' + name
const isRealHandle = (x) => typeof FileSystemFileHandle !== 'undefined' && x instanceof FileSystemFileHandle
async function persistHandle(handle) { if (isRealHandle(handle)) { try { await idb('put', handleKey(handle.name), handle) } catch { /* Pick it again next time */ } } }
async function forgetHandle(name) { try { await idb('delete', handleKey(name)) } catch { /* Ignore */ } }
async function rememberedHandle() {
  if (!hasFsa || !FILE_NAME) return null
  try { const x = await idb('get', handleKey(FILE_NAME)); return isRealHandle(x) && x.name === FILE_NAME ? x : null } catch { return null }
}
async function ensureWrite(handle, interactive) {
  try { if ((await handle.queryPermission({ mode: 'readwrite' })) === 'granted') return true } catch { /* Ignore */ }
  if (!interactive) return false
  // If the user declines, obey that. Only when the request itself fails (user gesture expired) ask again below.
  try { return (await handle.requestPermission({ mode: 'readwrite' })) === 'granted' } catch { /* Gesture expired */ }
  // Request once more inside a fresh click (user gesture)
  return !!(await modal({ title: tt('Allow write access'), body: tt('Write access is needed to save your edits to {name}.', { name: handle.name }),
    actions: [{ label: tt('Cancel'), value: false }, { label: tt('Allow'), primary: true,
      run: () => handle.requestPermission({ mode: 'readwrite' }).then((p) => p === 'granted', () => false) }] }))
}
// The document block this page's own file last contained: the text at open time (BOOT_BLOCK), and the last text read/written from that file after connecting (kept on disconnect).
// Remembered handles (IndexedDB) are found by docId and file name only. HTML files opened over file:// share the store, so a file with the same name and docId
// from another folder (a copy of the same distribution, another build with the starter document unchanged) may be remembered. Connecting to that file would let its document
// overwrite the screen and save edits into that file. So remembered handles are used only when they are the same file as this text (adopt's own).
let ownBody = null
const isOwnBlock = (b) => b != null && (normBlock(b) === normBlock(BOOT_BLOCK) || (ownBody != null && normBlock(b) === normBlock(ownBody)))
/**
 * Make the handle this document's save target. Deciding the target and reconciling content are done separately:
 *  1. Read the file and compare it with the current screen.
 *  2. If the content is the same, connect as-is. If different, decide which side to align to —
 *     · Empty document block (new shell): write the current document in.
 *     · The file is as it was when this screen opened (last connected write) and only the screen changed (same document · unsaved changes): save the screen's changes.
 *     · Reconnecting to an already-decided target (trusted · own) and only the file changed: align to the file content (same as watch loading an external change).
 *     · Otherwise ask (askSync): show file and screen side by side, and the user chooses load or overwrite.
 *       If not interactive, do not ask; if asking would be needed, do not connect.
 *  3. After aligning as chosen, make it the save target and, if interactive, report what was done.
 * trusted: a target directly connected from this file (cloud), so even if a different document is in it, load without asking when there are no unsaved changes.
 * own: a remembered handle — unless it is this page's own file (isOwnBlock), neither ask nor connect; return false (the caller falls through to the file picker).
 * When loading without asking (non-interactive) a document that was not in this file, keep it in S.carried: return to this file's document via the [Discard] banner above.
 */
async function adopt(handle, interactive, trusted = false, own = false) {
  if (!(await ensureWrite(handle, interactive))) { if (interactive) toast(tt('Couldn’t connect without write access')); return false }
  let file, r
  try { file = await handle.getFile(); r = await readDocFile(file) } catch (err) { // Large files are read in pieces
    if (interactive && !handle.signal?.aborted) toast(tt('Can’t read the file: {error}', { error: err.message || err.name }))
    return false
  }
  if (handle.signal?.aborted) return false
  const block = r.body
  if (own && !isOwnBlock(block)) return false
  const say = (title, body) => interactive && modal({ title, body, actions: [{ label: tt('OK'), value: true, primary: true }] })
  if (block === null) { await say(tt('Not an offidia document'), tt('{name} has no document block (#{id}). Choose the HTML file that’s open right now.', { name: handle.name, id: DOC_BLOCK_ID })); return false }
  const disk = block ? parseDocText(block, r.assets) : null
  if (block && !disk) { await say(tt('Can’t read the document'), tt('The document JSON in {name} is damaged, so it wasn’t connected. Fix the file and try again.', { name: handle.name })); return false }
  // how: what was done (notification text) — same content identical · empty wrote to the empty file · mine wrote the screen's changes · sync followed the file · load/overwrite user chose
  let action = disk ? 'keep' : 'overwrite', how = disk ? 'same' : 'empty'
  if (disk && !docSame(disk, S.doc)) {
    const sameDoc = disk.docId === S.doc.docId, mine = dirty(), known = isOwnBlock(block)
    if (sameDoc && known && mine) { action = 'overwrite'; how = 'mine' }
    else if ((sameDoc || trusted) && !mine && (trusted || own || !interactive)) { action = 'load'; how = 'sync' }
    else if (!interactive) return false
    else {
      action = await askSync(handle, file, disk, { sameDoc, mine, changed: !known })
      if (!action) return false
      how = action
    }
  }
  if (handle.signal?.aborted) return false
  disconnect(false)
  if (!handle.cloud) cloudForget() // There is a single save target: choosing a local file reconnects to this file, not the cloud, on later opens too
  F.handle = handle
  F.shell = r.shell
  F.stamp = F.seen = stampOf(file)
  F.lastBody = block
  F.lastAssets = r.assets
  F.size = file.size || 0
  F.own = !handle.cloud && isOwnBlock(block)
  if (action === 'load') {
    applyDisk(disk, r, file)
    // A file from the server (sync-dav.js) is this page's own file: the server side was merely newer, not a document connected from elsewhere
    S.carried = !interactive && !handle.dav && !isOwnBlock(block) ? { from: handle.cloud ? CLOUD[handle.cloud].name : handle.name, cloud: !!handle.cloud } : null
  }
  if (action === 'overwrite') S.savedRev = -1
  void persistHandle(handle)
  startPolling()
  renderStatus()
  if (dirty()) flush()
  // Report what was done. Cloud is reported by the caller (cloud-ui.js · cloud-core.js); a silent reconnect to the remembered own file is not reported
  if (interactive && !handle.cloud && !(own && how === 'same')) {
    const name = handleLabel(handle)
    toast(how === 'same' ? tt('Connected to {name}. Edits are saved to it in real time', { name })
      : how === 'empty' ? tt('Saved the current document to {name} and connected', { name })
        : how === 'mine' ? tt('Saved your unsaved changes to {name} and connected', { name })
          : how === 'overwrite' ? tt('Overwrote {name} with what’s on screen and connected', { name })
            : how === 'load' ? tt('Loaded the contents of {name} and connected. Press Ctrl+Z to go back to the previous screen', { name })
              : tt('Loaded the latest contents of {name} and connected', { name }), how === 'same' || how === 'sync' ? 3500 : 5000)
  }
  return true
}

// ---- Reconciling content: when the chosen file differs from the current screen ------------------------------------------
// The user chooses which content to keep. Show both side by side (document · last edit · page count · what changed)
// so the choice is made knowing what will be overwritten. The default button (Enter) is the reversible "Load file contents" (Ctrl+Z).
const syncWhen = (ms) => { if (!ms) return ''; try { return new Date(ms).toLocaleString(UI_LOCALE, { dateStyle: 'medium', timeStyle: 'short' }) } catch { return new Date(ms).toLocaleString() } }
const docEdited = (doc) => { const t = Date.parse(doc && doc.modified); return Number.isFinite(t) ? t : 0 }
/** Page differences between two documents (by the on-disk shape): pages only in the file · only on screen, and pages in both with different content */
function pageDiff(fileDoc, screenDoc) {
  const pages = (d) => { try { return new Map(JSON.parse(docText(d, true)).pages.map((p) => [p.id, p])) } catch { return new Map() } }
  const a = pages(fileDoc), b = pages(screenDoc), out = { onlyFile: [], onlyScreen: [], changed: [] }
  for (const [id, p] of a) { const q = b.get(id); if (!q) out.onlyFile.push(p); else if (JSON.stringify(p) !== JSON.stringify(q)) out.changed.push(q) }
  for (const [id, q] of b) if (!a.has(id)) out.onlyScreen.push(q)
  return out
}
/**
 * Ask which side to align file/screen to. 'load' (screen ← file) · 'overwrite' (file ← screen) · null (cancel)
 * st: { sameDoc whether same document, mine whether the screen has unsaved changes, changed whether the file differs from when this screen opened }
 */
function askSync(handle, file, disk, st) {
  const label = handleLabel(handle)
  const fileAt = docEdited(disk) || file.lastModified || 0, screenAt = docEdited(S.doc)
  const newer = fileAt && screenAt && fileAt !== screenAt ? (fileAt > screenAt ? 'file' : 'screen') : ''
  const card = (side, head, sub, doc, at, tags) => h('section', { class: 'sc-side', dataset: { side } },
    h('div', { class: 'sc-head' }, h('b', null, head), newer === side && h('span', { class: 'sc-newer' }, tt('Newer'))),
    h('div', { class: 'sc-name', title: sub }, sub),
    h('dl', { class: 'sc-meta' },
      h('dt', null, tt('Document')), h('dd', null, doc.title || tt('Untitled')),
      h('dt', null, tt('Last edited')), h('dd', null, syncWhen(at) || '—'),
      h('dt', null, tt('Note', null, 'plural')), h('dd', null, String(doc.pages.length))),
    h('div', { class: 'sc-tags' }, tags.filter(Boolean).map(([cls, text]) => h('span', { class: 'sc-tag ' + cls }, text))))
  const fileTags = [!st.sameDoc ? ['warn', tt('Different document')] : st.changed ? ['warn', tt('Changed since this note was opened')] : ['', tt('Same as when this note was opened')]]
  const screenTags = [st.mine ? ['warn', tt('Unsaved changes')] : ['', tt('No unsaved changes')]]
  // For the same document, show what differs, page by page
  let diff = null
  if (st.sameDoc) {
    const d = pageDiff(disk, S.doc)
    const names = (list) => list.slice(0, 3).map((p) => '“' + (p.title || tt('Untitled')) + '”').join(', ') + (list.length > 3 ? ' ' + tt('+{n} more', { n: list.length - 3 }) : '')
    const rows = [
      d.onlyFile.length && [tt('Only in the file: {n} notes', { n: d.onlyFile.length }), names(d.onlyFile)],
      d.onlyScreen.length && [tt('Only on screen: {n} notes', { n: d.onlyScreen.length }), names(d.onlyScreen)],
      d.changed.length && [tt('Different in both: {n} notes', { n: d.changed.length }), names(d.changed)],
    ].filter(Boolean)
    diff = h('div', { class: 'sc-diff' }, h('b', null, tt('What’s different')),
      rows.length ? h('ul', null, rows.map(([a, b]) => h('li', null, h('span', null, a), ' ', h('span', { class: 'sc-pages' }, b))))
        : h('p', { class: 'x-note' }, tt('The notes are the same; only document settings such as the name, trash, or history differ.')))
  }
  // Situation description and recommendation: if the screen has no changes and only the file differs, loading the file is right
  const recommendLoad = st.sameDoc && !st.mine && st.changed
  const lead = !st.sameDoc ? tt('{name} contains a different document (“{title}”). Before making this file the place you save to, choose which contents to keep.', { name: label, title: disk.title || tt('Untitled') })
    : st.changed && st.mine ? tt('{name} changed after this note was opened, and there are unsaved changes on screen too. Whichever side you choose, the other side’s changes will be lost.', { name: label })
      : recommendLoad ? tt('{name} changed after this note was opened. There are no unsaved changes on screen, so you can simply load the file’s contents.', { name: label })
        : tt('The contents of {name} differ from what’s on screen. Before making this file the place you save to, choose which contents to keep.', { name: label })
  const body = h('div', { class: 'x-form sc-form' },
    h('p', { class: 'sc-lead' }, lead),
    h('div', { class: 'sc-sides' },
      card('file', tt('File'), label, disk, fileAt, fileTags),
      card('screen', tt('On screen'), tt('What this window shows'), S.doc, screenAt, screenTags)),
    diff,
    h('ul', { class: 'sc-what x-note' },
      h('li', null, h('b', null, tt('Load file contents')), ' — ', tt('The screen switches to the file’s contents. Press Ctrl+Z to return to what’s on screen now.')),
      h('li', null, h('b', null, tt('Overwrite the file with the screen')), ' — ', tt('What’s on screen is saved in place of the file’s contents. The file’s contents can’t be restored.'))))
  return modal({ title: st.sameDoc ? tt('The file and the screen differ') : tt('This file contains a different document'), body,
    // Put the dangerous side (overwrite) in the middle so the default focus (last button) lands on the reversible load
    actions: [{ label: tt('Cancel'), value: null }, { label: tt('Overwrite the file with the screen'), value: 'overwrite', danger: true },
      { label: tt('Load file contents'), value: 'load', primary: recommendLoad }],
    onOpen: ({ el }) => { const m = $('.modal', el); if (m) m.classList.add('sc-modal') } })
}
// Start location for the file picker.
// This API cannot set the start folder by a path string (startIn accepts only a fixed folder name or an already-held handle).
// A page opened over file:// has no handle to itself, so at first "Folder containing this file" cannot be specified. So:
//  · If a remembered handle exists, pass it as startIn → the picker opens in that file's folder.
//  · Give each file its own picker id → the browser remembers the last folder per file.
//  · At first, put this file's full path on the clipboard so it can be pasted into the file-name field and opened with Enter.
const PICKER_ID = 'offidia-' + cyrb53(location.origin + location.pathname).toString(36) // Alphanumeric·-·_ within 32 chars
/** This file's OS path when opened over file://. '' for other protocols. */
const FILE_PATH = (() => {
  if (location.protocol !== 'file:') return ''
  try {
    const p = decodeURIComponent(location.pathname)
    if (location.host) return '\\\\' + location.host + p.replace(/\//g, '\\') // \\Server\Share\…
    if (/^\/[A-Za-z]:\//.test(p)) return p.slice(1).replace(/\//g, '\\') // C:\…
    return p // macOS, Linux
  } catch { return '' }
})()
const IS_WINDOWS_PATH = /^([A-Za-z]:\\|\\\\)/.test(FILE_PATH)
function copyQuiet(text) {
  try { if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text).then(() => true, () => false) } catch { /* Ignore */ }
  return Promise.resolve(false)
}
async function pickAndAdopt(startHandle) {
  const opts = { id: PICKER_ID, multiple: false,
    types: [{ description: tt('offidia document (HTML)'), accept: { 'text/html': ['.html', '.htm'] } }] }
  if (startHandle) opts.startIn = startHandle
  let handle
  try {
    [handle] = await window.showOpenFilePicker(opts)
  } catch (err) {
    if (err.name === 'AbortError') return false
    if (!startHandle) { toast(tt('Can’t open the file: {error}', { error: err.message })); return false }
    // If the remembered file was moved or deleted, try once more without a start location
    try { [handle] = await window.showOpenFilePicker({ ...opts, startIn: undefined }) } catch (e2) {
      if (e2.name !== 'AbortError') toast(tt('Can’t open the file: {error}', { error: e2.message }))
      return false
    }
  }
  const other = await pickedNotDoc(handle)
  if (other) return notDocPicked(other)
  return adopt(handle, true)
}
/** If the file chosen in the picker is not an offidia document (Markdown · plain HTML · Word …), that File; null if it is a document (empty shell included) or unreadable (adopt handles it).
 *  Before asking for write permission, use the read permission the picker granted: so write permission is never asked for a non-document file. Non-HTML files are not opened at all */
async function pickedNotDoc(handle) {
  try {
    const file = await handle.getFile(), ext = extOf(file.name)
    if ((ext === 'html' || ext === 'htm') && (await readDocFile(file, { assets: false })).body !== null) return null
    return file
  } catch { return null }
}
/** In the connect picker, a non-offidia document file was chosen (mistaking the edit button for "Open file" and picking Markdown is common).
 *  If it is an importable file, ask whether to import it: { file } import · false cancel. Otherwise only tell them to choose this HTML file */
async function notDocPicked(file) {
  if (!IMPORT_KINDS.test(extOf(file.name))) {
    await modal({ title: tt('Not an offidia document'), body: tt('{name} has no document block (#{id}). Choose the HTML file that’s open right now.', { name: file.name, id: DOC_BLOCK_ID }),
      actions: [{ label: tt('OK'), value: true, primary: true }] })
    return false
  }
  const v = await modal({ title: tt('Not an offidia document'), body: h('div', { class: 'x-form sc-form' },
    h('p', { class: 'sc-lead' }, ttParts("{name} isn't an offidia document, so edits can't be saved to it. You can import its contents into this document as notes.", { name: h('b', null, file.name) })),
    h('p', { class: 'x-note' }, tt("To save in real time, choose the HTML file that's open right now. You can also import from “Import…” in the document menu."))),
  actions: [{ label: tt('Cancel'), value: null }, { label: tt('Import as notes'), value: 'import', primary: true }],
  onOpen: ({ el }) => { const m = $('.modal', el); if (m) m.classList.add('sc-modal') } })
  return v === 'import' ? { file } : false
}
/** Switched to import from the connect guide (a non-document file was chosen or [Import…] was pressed). The save destination is not decided yet, so
 *  enter edit mode without connecting and call run (connect later or Ctrl+S). Enter first, so importing does not re-enter edit mode and show this guide again.
 *  Return value is connectFlow's: false if via the edit button (edit without connecting), else null (so Ctrl+S does not download a copy) */
function importRoute(why, run) {
  if (S.mode !== 'edit') setMode('edit')
  run()
  return why === 'edit' ? false : null
}
/** Last line of the connect guide: mistaking the edit button's [Select file…] for "Open file" and picking Markdown etc. is common (GitHub issue #2).
 *  Those wanting another file go to import here. Pressing it closes the guide as 'import' (connectModalOpen) */
function connectImportNote() {
  const link = h('button', { type: 'button', class: 'sc-link' }, tt('Import…'))
  return h('p', { class: 'x-note sc-import' }, ttParts('To open other files such as Markdown or Word, use {import} — they come into this document as notes.', { import: link }))
}
/** When opening the connect guide (file · server): use the wide form, and pressing the import row closes it as 'import' */
function connectModalOpen({ el, close }) {
  const m = $('.modal', el); if (m) m.classList.add('sc-modal')
  const a = $('.sc-import .sc-link', el); if (a) a.addEventListener('click', () => close('import'))
}
/** The connect guide's other path: one, depending on how it was opened (edit → edit without connecting · Ctrl+S → download a copy), or none from menu · status. Choosing it returns false */
function connectAlt(why) {
  return why === 'edit' ? { label: tt('Edit without connecting'), value: 'alt', note: tt('If you edit without connecting, changes are kept in this browser for now. Connect later, or press Ctrl+S to download a new file.') }
    : why === 'save' ? { label: tt('Download a copy'), value: 'alt', note: tt('“Download a copy” downloads a new HTML file with the current contents. Nothing gets connected, so this file stays unchanged.') }
      : null
}
/** The connect guide's cloud button: if this file has a linked cloud file, a button to reconnect to it (stating where); otherwise a button opening the cloud connect dialog */
function connectCloudAction(primary = false) {
  const link = cloudLink()
  return { label: link ? tt('Reconnect to {service}', { service: CLOUD[link.p].name }) : tt('Cloud…'), value: 'cloud', primary }
}
/** One line of the connect guide: if a cloud file is linked, where it is and what happens on reconnect. null if none */
function connectCloudNote() {
  const link = cloudLink()
  return link ? h('p', { class: 'sc-lead sc-cloud' }, ttParts('This file is linked to {target}. Reconnecting replaces the screen with the latest cloud content.', { target: h('b', null, cloudTarget(link)) })) : null
}
/** Cloud chosen in the connect guide: if a linked file exists, reconnect (progress and [Stop] in the banner); else the cloud connect dialog. true connected · null could not connect · aborted · cancelled */
async function connectCloud() {
  const link = cloudLink()
  const ok = link && !F.handle && !cloudDraftPending() ? await cloudResume(true) : await cloudConnectFlow(link)
  return ok ? true : null
}
/** A browser that cannot write files directly, but this file is linked to a cloud file: choose reconnect, or the other path (edit without connecting) */
async function cloudLinkFlow(why) {
  const alt = connectAlt(why)
  const v = await modal({ title: tt('Linked cloud file'), body: h('div', { class: 'x-form sc-form' }, connectCloudNote()),
    actions: [{ label: tt('Cancel'), value: null }, alt, connectCloudAction(true)].filter(Boolean),
    onOpen: ({ el }) => { const m = $('.modal', el); if (m) m.classList.add('sc-modal') } })
  if (v === 'cloud') return connectCloud()
  return v === 'alt' ? false : null
}
/**
 * Connect guide: decide the file that saves edits. The body is one line and the buttons say what can be chosen. At the end put one line, "To open another file, [Import…]"
 * (mistaking [Select file…] for "Open file" and picking Markdown is common — even then pickAndAdopt recommends import, but tell them the way first).
 * Reconciling the chosen file with the screen (asking if different) is done by adopt at that point.
 * A new document (S.detached) is first saved to a new file or the cloud, not this file (newDocSaveFlow).
 * A page opened over http(s) goes to the server-version guide (davConnectFlow) if that server accepts WebDAV writes, or straight to cloud if the browser cannot write files either.
 * If this file is linked to a cloud file (cloudLink), either guide names that file and makes "Reconnect" the default button. Reconnecting replaces the screen with
 * the cloud content, so it never reconnects without asking (edit mode may have been enabled to import another document). A browser that cannot write files uses cloudLinkFlow.
 * why: how it was opened — 'edit' via edit mode (edit without connecting) · 'save' Ctrl+S (download a copy) · 'connect' menu · status indicator (no other path)
 * davAsked: the caller just asked the server (enterEdit). If the login prompt was cancelled, do not ask again (so the prompt does not appear twice)
 * Return value: true connected · false chose another path (edit without connecting · download a copy) · null cancelled
 */
async function connectFlow(why = 'connect', davAsked = false) {
  if (MONGO.on || (F.handle && F.handle.mongo)) return true
  if (MONGO.auth && /^https?:$/.test(location.protocol) && !F.handle) { if (await mongoRetryBoot()) return true; if (!dirty()) toast(mongoFailText(), 5000); return null }
  if (S.detached) return newDocSaveFlow(why)
  // Page opened over http(s): if that server accepts WebDAV writes, connect to this file on the server instead of this file (sync-dav.js)
  if (davAsked ? DAV.state === 'yes' : await davDetect(true)) return davConnectFlow(why)
  // Server rejects writes or is not logged in, and the browser cannot write files: the path that came via the server guide goes to its original destination (Ctrl+S downloads a copy)
  if (!hasFsa && davEligible() && why === 'save') return false
  if (!hasFsa && cloudLink() && connectAlt(why)) return cloudLinkFlow(why) // Linked cloud file: choose reconnect first
  if (!hasFsa && davEligible()) return (await cloudConnectFlow(cloudLink())) ? true : null
  const name = FILE_NAME || tt('this HTML file')
  const startHandle = await rememberedHandle()
  const copyPath = !startHandle && IS_WINDOWS_PATH
  const alt = connectAlt(why), linked = !!cloudLink()
  // Body is one line: if a cloud file is linked, say to choose it; otherwise only say to choose this file (the buttons say what can be chosen).
  // The last line sends those wanting another file to import
  const v = await modal({ title: tt('Save to this file in real time'), body: h('div', { class: 'x-form sc-form' },
    linked ? connectCloudNote() : h('p', { class: 'sc-lead', html: tt('Choose <b>{name}</b>, the file that’s open now, and your edits are saved to it in real time.', { name: escapeHtml(name) }) }),
    connectImportNote()),
  // If a cloud file is linked, reconnecting to it is the default (at the very end · focused); otherwise the file picker is the default
  actions: [{ label: tt('Cancel'), value: null }, alt, ...(linked ? [{ label: tt('Choose file…'), value: 'pick' }, connectCloudAction(true)]
    : [connectCloudAction(), { label: tt('Choose file…'), value: 'pick', primary: true }])].filter(Boolean),
  onOpen: connectModalOpen })
  if (v === 'import') return importRoute(why, openImportDialog)
  if (v === 'pick') {
    // First (with no remembered handle), put this file's path on the clipboard so it can be pasted into the picker's file-name field and opened with Enter. Inside the click (user gesture), before opening the picker
    if (copyPath && (await copyQuiet(FILE_PATH))) toast(tt('Copied this file’s path. In the picker, press Ctrl+V in the file name box, then Enter.'), 8000)
    const r = await pickAndAdopt(startHandle)
    // A non-document file (Markdown …) was chosen and import was chosen. offidia JSON documents go through the picker window, the rest through importFiles
    if (r && r.file) return importRoute(why, () => void offidiaRouteFiles([r.file], { frontmatter: !!lsGet(IMPORT_KEY, {}).frontmatter }))
    return r ? true : null
  }
  if (v === 'cloud') return connectCloud()
  return v === 'alt' ? false : null
}
/** Connect guide for a new document (S.detached): first save to a new file or the cloud rather than the currently open HTML file (so as not to overwrite that file's document).
 *  why · return value are as in connectFlow: true connected · false another path (edit without connecting · download a copy) · null cancelled. */
async function newDocSaveFlow(why = 'connect') {
  const alt = connectAlt(why)
  const v = await modal({ title: tt('Save new document'), body: h('div', null,
    h('p', null, tt('This is a new document that hasn’t been saved anywhere yet. Save it as a new HTML file and later edits are saved to that file as you type.')),
    h('p', null, tt('The HTML file open now and its document are left unchanged.')),
    alt && h('p', null, alt.note)),
  actions: [{ label: tt('Cancel'), value: null }, alt, connectCloudAction(), { label: tt('Save as new file…'), value: 'save', primary: true }].filter(Boolean) })
  if (v === 'save') return (await saveAsNewFile()) ? true : null
  if (v === 'cloud') return connectCloud()
  return v === 'alt' ? false : null
}
/** Create a new HTML file containing the current document (choosing the save location) and connect to it. Later edits save to that file in real time. */
async function saveAsNewFile() {
  if (typeof window.showSaveFilePicker !== 'function') { await downloadCopy(); return false }
  let handle
  try {
    handle = await window.showSaveFilePicker({ id: PICKER_ID, suggestedName: fileSafe(S.doc.title) + '.html',
      types: [{ description: tt('offidia document (HTML)'), accept: { 'text/html': ['.html', '.htm'] } }] })
  } catch (err) {
    if (err.name !== 'AbortError') toast(tt('Couldn’t save the file: {error}', { error: err.message }))
    return false
  }
  try {
    const data = await docOutData(docOut(pristineShell(), S.doc)) // Large documents use a Blob (core-fileformat.js)
    const w = await handle.createWritable()
    await w.write(data)
    await w.close()
  } catch (err) { toast(tt('Couldn’t save the file: {error}', { error: err.message || err.name })); return false }
  if (!(await adopt(handle, true))) return false
  toast(tt('Saved to {name}. Changes are now saved to this file as you type.', { name: handle.name }), 4000)
  return true
}
function disconnect(forget) {
  clearInterval(F.poll)
  clearTimeout(F.timer)
  const old = F.handle
  if (old && F.own && F.lastBody != null) ownBody = F.lastBody // This page's own file: recognized when reconnecting after disconnect
  Object.assign(F, { handle: null, shell: null, stamp: null, seen: null, lastBody: null, lastAssets: null, size: 0, conflict: null, error: null, firstPending: 0, own: false })
  hideBanner()
  if (old && old.mongo) { MONGO.on = false; mongoSseStop() }
  if (forget && old) {
    if (old.cloud) cloudForget()
    else if (old.dav && !old.davTarget) davSetOff(true)
    else if (!old.dav) void forgetHandle(old.name)
  }
  renderStatus()
}
