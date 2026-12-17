// ---- Navigation --------------------------------------------------------------
function pageFromHash() {
  const m = location.hash.match(/^#p\/(.+)$/)
  if (!m) return null
  const id = decodeURIComponent(m[1])
  return pageById(id) || isTrashed(id) ? id : blockLinkFromHash(id)
}
function setHash(id, replace) {
  const hash = '#p/' + id
  if (sideNarrow()) {
    const onNote = document.body.classList.contains('side-hidden')
    const st = onNote ? { offidiaNote: 1 } : { offidiaRoot: 1 }
    try {
      if (!onNote) history.replaceState(st, '', hash)
      else if (replace || history.state?.offidiaNote) history.replaceState(st, '', hash)
      else history.pushState(st, '', hash)
    } catch { location.hash = hash }
    return
  }
  if (location.hash === hash) return
  try { if (replace) history.replaceState(null, '', hash); else history.pushState(null, '', hash) } catch { location.hash = hash }
}
function go(id, { replace = false, focusTitle = false } = {}) {
  if (!pageById(id) && !isTrashed(id)) id = S.doc.home
  NAV.poppingToSide = false
  endRun()
  closeMenu()
  closePop()
  BS.ids = []
  S.pageId = id
  expandAncestors(id)
  if (!replace && sideNarrow() && !document.body.classList.contains('side-hidden')) setSideHidden(true)
  setHash(id, replace)
  renderAll()
  ui.scroller.scrollTop = 0
  if (focusTitle) focusEditable('title', 'end')
  if (focusTitle === 'select') {
    const title = editableEl('title')
    if (title?.isContentEditable) getSelection().selectAllChildren(title)
  }
}
function onHashChange() {
  if (NAV.poppingToSide && history.state?.offidiaRoot) return
  if (sideNarrow() && document.body.classList.contains('side-hidden') && history.state?.offidiaRoot) {
    setSideHidden(false, { popHistory: false })
    return
  }
  const id = pageFromHash()
  // While a row is open as a window, the address is the page behind it: do not close the window on a notification arriving at that address (popstate and hashchange arrive in succession for a single navigation)
  if (PEEK && id === PEEK.hostId && !pendingJump) return
  if (id && id !== S.pageId) { endRun(); BS.ids = []; S.pageId = id; expandAncestors(id); renderAll(); ui.scroller.scrollTop = 0 }
  if (sideNarrow() && !document.body.classList.contains('side-hidden') && id) setSideHidden(true)
  flushBlockJump(id)
}
// ---- Visit history (Ctrl+[ · Ctrl+]) · Recent pages ------------------------------------
// Visit history is remembered only within this tab; recent pages are remembered per document (docId) in this browser (the file does not change).
const NAV = { stack: [], idx: -1, last: null, moving: false, poppingToSide: false }
const recentKey = () => 'offidia:recent:' + S.doc.docId
function recentIds() {
  const v = lsGet(recentKey(), [])
  return (Array.isArray(v) ? v : []).filter((id) => typeof id === 'string' && pageById(id))
}
/** Called by renderAll: if the page being viewed has changed, record it in the visit history and recent pages. */
function noteVisit() {
  const id = S.pageId
  if (!id || !pageById(id) || (id === NAV.last && NAV.doc === S.doc.docId)) return
  NAV.last = id
  NAV.doc = S.doc.docId
  if (!NAV.moving) {
    NAV.stack.length = NAV.idx + 1
    NAV.stack.push(id)
    if (NAV.stack.length > 100) NAV.stack.shift()
    NAV.idx = NAV.stack.length - 1
  }
  lsSet(recentKey(), [id, ...recentIds().filter((x) => x !== id)].slice(0, 30))
}
function navStep(d) {
  let i = NAV.idx + d
  while (NAV.stack[i] && (!pageById(NAV.stack[i]) || NAV.stack[i] === S.pageId)) i += d
  if (!NAV.stack[i]) return false
  NAV.idx = i
  NAV.moving = true
  try { go(NAV.stack[i]) } finally { NAV.moving = false }
  return true
}
function goParent() {
  const p = curPage()
  if (p && p.parent && pageById(p.parent)) go(p.parent)
}

