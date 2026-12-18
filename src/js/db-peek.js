// ---- Opening a row in a side pane or center pane --------------------------------------------------------
// The editor inside the pane is the full editor unchanged. While the pane is open, S.pageId is that row, and
// the editing area (ui.scroller) is moved into the pane -- block editing, the slash menu and undo behave exactly as on a full page.
// The original page behind it (host) is a separately drawn screen: the database stays operable, but text is editable only after the pane closes.
// The URL (#p/...) stays on the original page. Pane state is not stored in the document (only the view's open setting is saved).
let PEEK = null // { rowId, hostId, dbId, viewId, mode: 'side' | 'center', split, el, hostSc, hostPage, bar }
const PEEK_SEEN = new Map() // Row id -> context in which it was opened in a pane. When undo returns to that row, reopen it in a pane instead of the full page.
const PEEK_W = 'offidia:peek-width'
addEventListener('resize', () => { if (PEEK && PEEK.mode === 'side' && innerWidth <= 900) closePeek() }) // Side pane cannot squeeze under the phone layout on shrink: back to the host database
/** Open a row. src: the clicked element (finds its view) or { dbId, viewId, focusTitle }. Follows the view's "page open" setting. */
function openRow(rowId, src) {
  const row = pageById(rowId)
  if (!row) return
  let dbId = row.parent, viewId = '', focusTitle = false
  if (src instanceof Element) { const r = src.closest('.db'); if (r) { dbId = r.dataset.db; viewId = r.dataset.view || '' } }
  else if (src) { dbId = src.dbId || dbId; viewId = src.viewId || ''; focusTitle = !!src.focusTitle }
  const view = viewId ? viewOf(dbId, viewId) : null
  const mode = innerWidth <= 900 ? 'full' : (view && view.open) || 'side'
  if (PEEK && PEEK.hostId === rowId) { closePeek(); return }
  if (mode === 'full' || (!PEEK && S.pageId === rowId)) { dropPeek(); go(rowId, { focusTitle }); return }
  endRun(); closeMenu(); closePop(); hideFmt()
  BS.ids = []
  if (!PEEK) PEEK = { hostId: S.pageId }
  Object.assign(PEEK, { rowId, dbId, viewId, mode })
  S.pageId = rowId
  renderAll()
  ui.scroller.scrollTop = 0
  if (focusTitle) focusEditable('title', 'end')
}
/** Remove the pane from the screen (without redrawing). Returns: scroll position of the page behind */
function dropPeek() {
  const p = PEEK
  PEEK = null
  if (!p || !p.split) return 0
  const top = p.hostSc.scrollTop
  moPeekOut(p.el) // Motion: the pane vanishes in place
  if (p.mode === 'side') moDrawerSpace(p.el, ui.scroller, false)
  p.split.replaceWith(ui.scroller)
  return top
}
function closePeek() {
  if (!PEEK) return
  endRun(); closeMenu(); closePop(); hideFmt()
  BS.ids = []
  const host = PEEK.hostId, top = dropPeek()
  S.pageId = pageById(host) ? host : S.doc.home
  renderAll()
  ui.scroller.scrollTop = top
}
/** At the very start of renderAll: align pane state with the current page (close it if the row was deleted or moved elsewhere). */
function syncPeek() {
  if (!PEEK) return
  const host = pageById(PEEK.hostId)
  let row = pageById(PEEK.rowId)
  if (!row || !host) { // The row (or the page behind) is gone -> back to the page behind
    if (S.pageId === PEEK.rowId || !pageById(S.pageId)) S.pageId = host ? host.id : S.doc.home
    row = null
  } else if (S.pageId !== PEEK.rowId) {
    const q = pageById(S.pageId)
    if (q && q.id !== host.id && q.parent === row.parent) { PEEK.rowId = q.id; row = q } // Another row of the same DB (e.g. from undo) -> change inside the pane
    else row = null
  }
  if (!row) {
    const back = S.pageId === PEEK.hostId, top = dropPeek()
    if (back) queueMicrotask(() => { ui.scroller.scrollTop = top })
    return
  }
  PEEK_SEEN.set(row.id, { hostId: PEEK.hostId, dbId: PEEK.dbId, viewId: PEEK.viewId, mode: PEEK.mode })
  setHash(PEEK.hostId, true)
  if (!PEEK.split) mountPeek()
  PEEK.el.className = 'peek ' + PEEK.mode
  renderPeekHost()
  renderPeekBar()
}
/** At the very start of restore: if this undo returns to a row edited in a pane, reopen the pane. */
function peekBeforeRestore(snap) {
  if (PEEK || snap.pageId === S.pageId) return
  const c = PEEK_SEEN.get(snap.pageId)
  if (c && c.hostId === S.pageId) PEEK = { ...c, rowId: snap.pageId }
}
function mountPeek() {
  const P = PEEK
  P.hostPage = h('article', { class: 'page' })
  P.hostSc = h('div', { class: 'scroller peek-host' }, P.hostPage)
  P.bar = h('div', { class: 'peek-bar' })
  const rz = h('div', { class: 'peek-rz', title: tt('Drag to resize') })
  const box = h('div', { class: 'peek-box' }, P.bar)
  P.el = h('aside', { class: 'peek ' + P.mode, 'aria-label': tt('Row note') }, rz, box)
  P.split = h('div', { class: 'peek-split' }, P.hostSc, P.el)
  const w = Number(lsGet(PEEK_W, 0))
  if (w) P.el.style.setProperty('--peek-w', w + 'px')
  const top = ui.scroller.scrollTop
  ui.scroller.replaceWith(P.split)
  box.append(ui.scroller)
  if (P.mode === 'side') moDrawerSpace(P.el, ui.scroller, true)
  P.hostSc.scrollTop = top
  P.hostTop = top
  // Page behind: clicking outside the DB closes the pane (text is editable only after the pane closes)
  P.hostPage.addEventListener('mousedown', (e) => { if (e.button === 0 && !e.target.closest('.db')) closePeek() })
  P.hostSc.addEventListener('scroll', () => closePop(), { passive: true })
  P.el.addEventListener('mousedown', (e) => { if (e.target === P.el && P.mode === 'center') closePeek() })
  rz.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return
    e.preventDefault()
    const x0 = e.clientX, w0 = P.el.offsetWidth, max = Math.max(360, P.split.offsetWidth - 200)
    let nw = w0
    const move = (ev) => { nw = Math.max(360, Math.min(max, w0 + x0 - ev.clientX)); P.el.style.setProperty('--peek-w', nw + 'px') }
    const cleanup = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', cancel); document.body.classList.remove('db-resizing') }
    const up = () => { cleanup(); lsSet(PEEK_W, Math.round(nw)) }
    const cancel = () => { cleanup(); P.el.style.setProperty('--peek-w', w0 + 'px') } // Touch/stylus cancel: discard the drag, keep the old width
    document.body.classList.add('db-resizing')
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', cancel)
  })
}
/** Draw the page behind: briefly make the host the current page and reuse renderPage as-is. */
function renderPeekHost() {
  initPageLook()
  const P = PEEK, keep = [ui.page, ui.blocks, S.pageId, ui.cover]
  const top = P.hostPage.firstChild ? P.hostSc.scrollTop : P.hostTop
  // There is only one cover, in the editing area (ui.scroller): the page behind draws it in a separate slot
  if (!P.hostCover) { P.hostCover = h('figure', { class: 'page-cover', hidden: true }); P.hostPage.before(P.hostCover) }
  ui.page = P.hostPage
  ui.cover = P.hostCover
  S.pageId = P.hostId
  try { renderPage() } finally { [ui.page, ui.blocks, S.pageId, ui.cover] = keep }
  P.hostCover.onpointerdown = null
  for (const el of P.hostCover.querySelectorAll('button')) el.remove() // Changing the cover or its position closes the pane first
  for (const el of P.hostPage.querySelectorAll('[contenteditable]')) el.removeAttribute('contenteditable')
  P.hostSc.scrollTop = top
}
/** Rows before/after this one in the pane: the opened view's filter and sort unchanged */
function peekRows() {
  const dbp = PEEK && dbPageOf(PEEK.dbId)
  if (!dbp) return []
  const view = viewOf(PEEK.dbId, PEEK.viewId) || dbp.db.views[0]
  return viewRows(dbp, view, DBUI.query.get(dbp.id) || '')
}
function peekMove(d) {
  if (!PEEK) return
  const rows = peekRows(), i = rows.findIndex((r) => r.id === PEEK.rowId), next = i < 0 ? null : rows[i + d]
  if (!next) return
  endRun(); closeMenu(); closePop(); hideFmt()
  BS.ids = []
  PEEK.rowId = next.id
  S.pageId = next.id
  renderAll()
  ui.scroller.scrollTop = 0
}
function renderPeekBar() {
  const rows = peekRows(), i = rows.findIndex((r) => r.id === PEEK.rowId)
  const btn = (label, title, onclick, off) => h('button', { type: 'button', title, disabled: !!off, onmousedown: (e) => e.preventDefault(), onclick },
    typeof label === 'string' && [...label].length === 1 && iconName(label) ? svgIcon(iconName(label)) : ico(label))
  PEEK.bar.replaceChildren(
    btn('»', tt('Close (Esc)'), closePeek),
    btn(tt('⤢ Open as full note'), tt('Open as full note'), () => { const id = PEEK.rowId; dropPeek(); go(id) }),
    h('span', { class: 'sep' }),
    btn('↑', tt('Previous row (Ctrl+Shift+K)'), () => peekMove(-1), i <= 0),
    btn('↓', tt('Next row (Ctrl+Shift+J)'), () => peekMove(1), i < 0 || i >= rows.length - 1),
    h('span', { class: 'pos' }, i >= 0 ? `${i + 1} / ${rows.length}` : ''),
    h('span', { class: 'grow' }),
    btn(PEEK.mode === 'side' ? withIcon('square', tt('Center peek')) : withIcon('panel-right', tt('Side peek')), tt('Switch peek mode'), () => { PEEK.mode = PEEK.mode === 'side' ? 'center' : 'side'; PEEK.el.className = 'peek ' + PEEK.mode; renderPeekBar() }))
}
// While typing the title in the pane (a typing run does not redraw the screen), make the title follow immediately in the view behind.
// Other changes go through commit -> renderAll, which redraws behind the pane too.
let peekLiveTimer = 0
changeHooks.push(() => {
  if (!PEEK || S.run !== 'title' || S.pageId !== PEEK.rowId) return
  clearTimeout(peekLiveTimer)
  peekLiveTimer = setTimeout(() => {
    const row = PEEK && pageById(PEEK.rowId), host = PEEK && PEEK.hostPage
    if (!row || !host || !row.parent || !host.querySelector(`.db[data-db="${CSS.escape(row.parent)}"]`)) return
    if (host.querySelector('.db-cell-input') || pop) return // Do nothing while a cell is being edited on the screen behind
    for (const el of host.querySelectorAll(`.db[data-db="${CSS.escape(row.parent)}"]`)) {
      const d = dbPageOf(row.parent), b = el.querySelector(':scope > .db-body')
      if (!d || !b) continue
      const keep = Array.from(b.querySelectorAll('.db-table, .tl-scroll, .db-board')).concat(b).map((x) => x.scrollLeft)
      const nb = renderDbBody(d, activeView(d, (el._opts || {}).lk), S.mode === 'edit')
      b.replaceWith(nb)
      Array.from(nb.querySelectorAll('.db-table, .tl-scroll, .db-board')).concat(nb).forEach((x, i) => { if (keep[i]) x.scrollLeft = keep[i] })
    }
  }, 120)
})
/** The "page open" row in view settings */
function openModeRow(dbId, viewId) {
  const view = viewOf(dbId, viewId)
  return h('label', { class: 'row' }, h('span', { class: 'lb' }, tt('Open notes in')),
    popSel([['side', tt('Side peek')], ['center', tt('Center peek')], ['full', tt('Full note')]], (view && view.open) || 'side',
      (m) => popCommit(() => { const v = viewOf(dbId, viewId); if (!v) return; if (m === 'side') delete v.open; else v.open = m })))
}

