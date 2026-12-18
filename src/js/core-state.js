// ===================================================================
// B. State: undo, typing runs, block/page tree helpers, caret
// ===================================================================
const S = {
  doc: null, pageId: null, mode: 'view',
  rev: 0, savedRev: 0, // rev increases per change, savedRev is rev reflected on disk (or download)
  undo: [], redo: [], run: null, runTimer: 0,
  expanded: new Set(),
  carried: null, // Document carried in without asking, not in this HTML file: { from, cloud } — top [Discard] returns to this file document (discardCarried)
  detached: false, // New document started via document menu New document, separate from this HTML file: saves to new file or cloud (startNewDocument)
}
const dirty = () => S.rev !== S.savedRev
const pageById = (id) => S.doc.pages.find((p) => p.id === id)
const curPage = () => pageById(S.pageId) || trashedPage(S.pageId) // Trash pages open read-only only
const blockIndex = (id, page = curPage()) => page.blocks.findIndex((b) => b.id === id)
const blockById = (id, page = curPage()) => page.blocks.find((b) => b.id === id)
const indentOf = (b) => (b && b.indent) || 0
function setIndent(b, n) { n = Math.max(0, Math.min(8, n)); if (n) b.indent = n; else delete b.indent }
/** End (exclusive) of blocks[i] and descendants (following deeper-indented blocks). */
function subtreeEnd(blocks, i) {
  const ind = indentOf(blocks[i])
  let j = i + 1
  while (j < blocks.length && indentOf(blocks[j]) > ind) j++
  return j
}
const childPages = (id) => S.doc.pages.filter((p) => p.parent === id)
function pageDescendants(id) {
  const out = []
  const walk = (pid) => { for (const c of childPages(pid)) { out.push(c); walk(c.id) } }
  walk(id)
  return out
}
function ancestors(page) {
  const out = [], seen = new Set()
  for (let q = pageById(page.parent); q && !seen.has(q.id); q = pageById(q.parent)) { out.unshift(q); seen.add(q.id) }
  return out
}

// ---- Change notification and undo ----------------------------------------------------
const changeHooks = []
function touched() {
  S.rev++
  const t = nowIso()
  S.doc.modified = t
  const p = curPage()
  if (p && !pageLocked(p)) p.updated = t // Locked pages never change contents (so other-place changes like import · adding sub-pages do not move modified time)
  for (const fn of changeHooks) fn()
}
const UNDO_MAX_BYTES = 16 * 1024 * 1024 // Whole-doc snapshots: cap total bytes, not only entries (a 1 MB doc x 200 snapshots ate ~200 MB RAM)
function snapshot(label) {
  const pages = JSON.stringify(S.doc.pages)
  return { pages, bytes: pages.length, label: str(label) || null, title: S.doc.title, icon: S.doc.icon, home: S.doc.home, pageId: S.pageId, caret: captureCaret(), sel: BS.ids.slice(), x: extraSnap() }
}
function trimUndo() { // Evict oldest first; always keep at least the newest 8 steps whatever their size
  const total = (arr) => arr.reduce((a, s) => a + (s.bytes || s.pages.length || 0), 0)
  while (S.undo.length > 8 && total(S.undo) + total(S.redo) > UNDO_MAX_BYTES) S.undo.shift()
  while (S.redo.length > 8 && total(S.undo) + total(S.redo) > UNDO_MAX_BYTES) S.redo.shift()
}
function checkpoint(label) {
  const top = S.undo[S.undo.length - 1]
  if (top && !S.run && JSON.stringify(S.doc.pages) === top.pages && S.doc.title === top.title && S.doc.icon === top.icon && S.doc.home === top.home && JSON.stringify(extraSnap()) === JSON.stringify(top.x)) { S.redo.length = 0; return } // Identical leading state (pages · meta · trash/templates/people): a second step would be a no-op, and redo is still cleared
  S.undo.push(snapshot(label))
  if (S.undo.length > 200) S.undo.shift()
  trimUndo()
  S.redo.length = 0
}
function endRun() { S.run = null; clearTimeout(S.runTimer); if (typeof queueUndoUi === 'function') queueUndoUi() } // Typing pause ends the run: floating undo bar may appear again
/**
 * Typing run: continuous input in one edit area without structural change. Checkpoints once at the first input,
 * then edits in place. Closes on a pause (1s), moving elsewhere, or a structural change.
 * One run = one undo.
 */
let preInput = null // Caret { key, offset } at beforeinput: run undo point has caret before first character
/** Open a run. Must call before changing model, else first input mixes into undo point (no-op if run already open). */
function beginRun(key) {
  const pre = preInput
  preInput = null
  if (S.run === key) return
  endRun()
  checkpoint(tt('Typing'))
  if (pre && pre.key === key) S.undo[S.undo.length - 1].caret = pre
  S.run = key
}
function noteInput(key) {
  beginRun(key)
  clearTimeout(S.runTimer)
  S.runTimer = setTimeout(endRun, 1000)
  touched()
}
/** One structural change = one undo. focus: [edit key, offset|'end'] */
function commit(fn, { render = true, focus = null, label = null } = {}) {
  endRun()
  checkpoint(label)
  const depW = depWatch() // Dependencies: move successors of rows whose date changed in same undo step
  fn()
  depSettle(depW)
  for (const pg of S.doc.pages) if (Array.isArray(pg.blocks)) tidyColumns(pg.blocks) // Changes moving blocks to another page too
  touched()
  if (render) renderAll()
  if (focus) focusEditable(focus[0], focus[1])
}
function restore(snap) {
  peekBeforeRestore(snap)
  BS.ids = []
  if (typeof syncReset === 'function') syncReset(S.doc) // Restored pages differ from the pre-undo future SYNC_STATE remembers; re-derive canon on next enforce
  S.doc.pages = JSON.parse(snap.pages)
  extraRestore(snap.x)
  S.doc.title = snap.title
  S.doc.icon = str(snap.icon)
  S.doc.home = snap.home
  const target = pageById(snap.pageId) ? snap.pageId : pageById(S.pageId) ? S.pageId : S.doc.home
  if (target !== S.pageId) { S.pageId = target; setHash(target, true) }
  touched()
  renderAll()
  if (snap.caret) focusEditable(snap.caret.key, snap.caret.offset)
  else if (snap.sel && snap.sel.length && S.mode === 'edit') selectBlocks(snap.sel) // One op on selected blocks: restore selected ones
}
function undo() { endRun(); const s = S.undo.pop(); if (!s) return; S.redo.push(snapshot()); trimUndo(); restore(s) }
function redo() { endRun(); const s = S.redo.pop(); if (!s) return; S.undo.push(snapshot()); trimUndo(); restore(s) }

