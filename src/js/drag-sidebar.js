// ---- Dragging pages in the sidebar ---------------------------------------------
// Drop above/below a page line to place before/after it; center places it as that page's subpage.
// Dropping into the current page body puts a subpage block there and the page under the current page (dropPageInBody), like Notion.
let treeDragEnd = 0
function onTreePointerDown(e) {
  if (e.button !== 0 || (S.mode !== 'edit' && e.pointerType !== 'mouse')) return
  const node = e.target.closest('.tnode[data-id]') // View lines (.tview) are not dragged: they are not pages
  if (!node || e.target.closest('.ta, .tw')) return
  if (e.pointerType === 'mouse') node.classList.remove('tree-arm') // Mouse never arms: clear any stuck touch arm
  const st = { id: node.dataset.id, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, started: false, target: null }
  const pid = e.pointerId // One gesture at a time: ignore a second finger's moves
  const touch = e.pointerType === 'touch'
  const preArmed = touch && node.classList.contains('tree-arm') // Armed by an earlier long-press: this gesture may move at once
  let armTimer = 0, armedNow = false
  const swallowMenu = (ev) => { ev.preventDefault(); ev.stopPropagation() } // Long-press must not open the page menu mid-arm (stop the sidebar handler too, even before the arm timer fires)
  const blockScroll = (ev) => { if (node.classList.contains('tree-arm')) ev.preventDefault() } // touch-action is frozen at gesture start: stop the scroll claim on touchmove so the same hold+drag gesture survives
  const begin = () => {
    if (st.started) return
    st.started = true
    st.ghost = h('div', { class: 'drag-ghost tree-ghost' }, node.querySelector('.ti').cloneNode(true), node.querySelector('.tt').cloneNode(true))
    st.line = h('div', { class: 'drop-line', hidden: true })
    document.body.append(st.ghost, st.line)
    st.ghost.style.transform = `translate(${st.x + 12}px, ${st.y + 8}px)`
    document.body.classList.add('block-dragging')
    if (touch) window.addEventListener('touchmove', blockScroll, { passive: false })
    closeMenu()
    treeDragUpdate(st, st.x, st.y)
  }
  const move = (ev) => {
    if (ev.pointerId !== pid) return
    st.x = ev.clientX; st.y = ev.clientY
    if (touch && !preArmed && !armedNow) { // Waiting for long-press: moving now means scroll, not drag
      if (Math.hypot(ev.clientX - st.x0, ev.clientY - st.y0) > 10) clearTimeout(armTimer)
      return
    }
    if (!st.started) {
      if (Math.hypot(ev.clientX - st.x0, ev.clientY - st.y0) < 5) return
      begin()
    }
    st.ghost.style.transform = `translate(${ev.clientX + 12}px, ${ev.clientY + 8}px)`
    treeDragUpdate(st, ev.clientX, ev.clientY)
  }
  const done = (ok, keepArm = false) => {
    clearTimeout(armTimer)
    node.removeEventListener('contextmenu', swallowMenu)
    window.removeEventListener('touchmove', blockScroll)
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', up)
    window.removeEventListener('pointercancel', cancel)
    window.removeEventListener('keydown', key, true)
    if (!st.started) { if (preArmed && (ok || !keepArm)) node.classList.remove('tree-arm'); return } // Tap opens the page; an armed row disarms (browser-cancelled gesture keeps the arm for the next try)
    treeDragEnd = Date.now()
    stopAutoScroll()
    st.ghost.remove()
    st.line.remove()
    setTreeDrop(null)
    document.body.classList.remove('block-dragging')
    if (ok || !keepArm) node.classList.remove('tree-arm') // Dropped or cancelled on purpose: disarm. Only a browser-cancelled armed gesture keeps it
    if (ok && st.target) {
      const target = st.target, page = curPage()
      const applyDrop = async () => {
        if (S.mode !== 'edit') await enterEdit()
        if (curPage() !== page || !pageById(st.id)) return
        if (target.body) dropPageInBody(st.id, target.body)
        else if (pageById(target.id)) movePageTo(st.id, target.id, target.zone)
      }
      void applyDrop().catch(() => {})
    }
  }
  const up = (ev) => { if (ev.pointerId === pid) done(true) }
  const cancel = (ev) => { if (ev.pointerId === pid) done(false, true) }
  const key = (ev) => { if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); done(false) } }
  if (touch && !preArmed) armTimer = setTimeout(() => { armedNow = true; node.classList.add('tree-arm'); if (navigator.vibrate) navigator.vibrate(10); begin() }, 400)
  if (touch) node.addEventListener('contextmenu', swallowMenu)
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', up)
  window.addEventListener('pointercancel', cancel)
  window.addEventListener('keydown', key, true)
}
function treeDragUpdate(st, x, y) {
  st.target = null
  st.line.hidden = true
  setTreeDrop(null)
  const hit = document.elementFromPoint(x, y), node = hit && hit.closest ? hit.closest('.tnode[data-id]') : null
  if (!node) { treeBodyDragUpdate(st, x, y, hit); return }
  stopAutoScroll()
  const tid = node.dataset.id
  if (tid === st.id || pageDescendants(st.id).some((p) => p.id === tid)) return // Never move under itself
  const r = node.getBoundingClientRect(), f = (y - r.top) / r.height
  const zone = f < 0.28 ? 'before' : f > 0.72 ? 'after' : 'in'
  st.target = { id: tid, zone }
  if (zone === 'in') { setTreeDrop(node); return }
  const inset = (parseFloat(node.style.getPropertyValue('--d')) || 0) * 14 + 24
  Object.assign(st.line.style, { top: (zone === 'before' ? r.top - 2 : r.bottom - 2) + 'px', left: r.left + inset + 'px', width: Math.max(30, r.width - inset) + 'px' })
  st.line.hidden = false
}
/** Subpage this block stands at (subpage block . source inline database). A linked view does not contain its source. */
const heldPage = (b) => pageById(b.type === 'page' ? b.page : b.type === 'database' && !Array.isArray(b.views) ? b.db : '')
const holdsPage = (id) => (b) => (b.type === 'page' && b.page === id) || (b.type === 'database' && b.db === id && !Array.isArray(b.views))
/** Can page p be dropped into page's body: not itself or a page under it, a database . template editing . locked page, nor while a row pane is open. */
function treeCanDropInBody(p, page) {
  return !!p && !!page && !PEEK && !!ui.blocks && p.id !== page.id && !page.db && !page.folder && !page.tplEdit && !pageLocked(page)
    && !pageDescendants(p.id).some((q) => q.id === page.id)
}
/** When a sidebar page is dragged over the body: show the drop spot with the same line as block dragging (between blocks . new column beside a block).
 *  Indentation follows the block above, and far-left is a left-column spot anyway since it came from the sidebar, even without dragging left separately. */
function treeBodyDragUpdate(st, x, y, hit) {
  const page = curPage(), p = pageById(st.id)
  if (!hit || hit.closest('.scroller') !== ui.scroller || !treeCanDropInBody(p, page)) { stopAutoScroll(); return }
  const i = page.blocks.findIndex(holdsPage(p.id))
  const own = i < 0 ? [] : page.blocks.slice(i, subtreeEnd(page.blocks, i))
  const bst = { x, y, x0: x, fromSide: true, moved: new Set(own.map((b) => b.id)), hasBox: false, line: st.line, target: null }
  blockDropAt(bst, hit, () => { if (st.x != null) treeDragUpdate(st, st.x, st.y) })
  if (bst.target) st.target = { body: bst.target }
}
/** Drop a sidebar page into the current page's body (like Notion): that page becomes a subpage of the current page and a subpage block stands at the drop spot.
 *  Its block already on this page is moved; else the subpage block is fetched from the original parent's body (created when there is none).
 *  Sidebar order also follows the body subpage block order. One undo. */
function dropPageInBody(id, t) {
  const page = curPage(), p = pageById(id)
  if (!treeCanDropInBody(p, page)) return
  const blocks = page.blocks, from = p.parent ? pageById(p.parent) : null
  const span = (list) => { const i = list.findIndex(holdsPage(id)); return i < 0 ? null : list.slice(i, subtreeEnd(list, i)) }
  const own = span(blocks)
  const away = !own && from && from !== page && !pageLocked(from) ? span(from.blocks) : null
  const moved = own || away || [newBlock('page', { page: id })]
  const set = new Set(moved), rest = blocks.filter((b) => !set.has(b))
  if (t.side || t.cols ? !rest.some((b) => b.id === (t.side || t.cols))
    : own && p.parent === page.id && t.indent === indentOf(own[0]) && blockMoveOrder(rest, own, t).every((b, k) => b === blocks[k])) return // No-op spot
  BS.ids = []
  commit(() => {
    if (away) { // Detached from the original parent's body
      const fb = from.blocks, gone = new Set(away)
      fb.splice(0, fb.length, ...fb.filter((b) => !gone.has(b)))
      if (!fb.length) fb.push(newBlock('p'))
      cmMoveThreads(from, page, away)
      from.updated = nowIso()
    }
    placeBlocks(blocks, moved, rest, t)
    const pages = S.doc.pages, moves = p.parent !== page.id
    pages.splice(pages.indexOf(p), 1)
    p.parent = page.id
    const at = blocks.indexOf(moved[0])
    const next = blocks.slice(at + 1).map(heldPage).find((q) => q && q !== p && q.parent === page.id)
    if (next) pages.splice(pages.indexOf(next), 0, p); else pages.push(p)
    if (moves) p.updated = nowIso()
    page.updated = nowIso()
    S.expanded.add(page.id)
    lsSet(expandKey(), [...S.expanded])
  })
}
function movePageTo(id, targetId, zone) {
  const p = pageById(id), t = pageById(targetId)
  if (!p || !t || id === targetId || pageDescendants(id).some((q) => q.id === targetId)) return
  if (zone === 'after' && S.expanded.has(t.id) && childPages(t.id).some((q) => q.id !== id)) zone = 'first' // Right below an expanded page = its first subpage
  const from = p.parent
  commit(() => {
    const pages = S.doc.pages
    pages.splice(pages.indexOf(p), 1)
    if (zone === 'in' || zone === 'first') {
      p.parent = t.id
      const first = zone === 'first' && childPages(t.id)[0]
      if (first) pages.splice(pages.indexOf(first), 0, p); else pages.push(p)
      S.expanded.add(t.id)
      lsSet(expandKey(), [...S.expanded])
    } else {
      p.parent = t.parent
      pages.splice(pages.indexOf(t) + (zone === 'after' ? 1 : 0), 0, p)
    }
    const d = p.parent !== from && dbPageOf(p.parent)
    if (d) { delete p.folder; afterRowInsert(d, p) } // Moved into a database and became a row: assign an ID number, drop folder
  })
}

