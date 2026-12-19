// ---- Left handle (＋ ⋮⋮) -------------------------------------------------------
// One handle follows the row under the mouse instead of one handle per block.
// Moving the mouse to the empty area left of the row does not hide it, so the handle stays reachable.
let gutterId = null
/** All block rows on screen (document order), including rows inside multi-column boxes. */
const blockRows = () => (ui.blocks ? $$('.blk[data-id]', ui.blocks) : [])
const rowEl = (id) => blockRows().find((r) => r.dataset.id === id) || null
/** Column boxes inside a row (multi-column block). Empty array for normal blocks. A box's children are all block rows. */
const rowBoxes = (row) => (row.dataset.type === 'columns' ? $$(':scope > .cols > .col', row) : [])
const COL_GAP = 46 // gap between columns: where the right column's handle (＋ ⋮⋮) sits
/** Column at x (and y when columns stack vertically). The gap left of a column belongs to that column. */
function boxAtX(boxes, x, y) {
  if (boxes.length > 1 && y != null && boxes[1].getBoundingClientRect().top > boxes[0].getBoundingClientRect().top + 4) {
    let above = boxes[0]
    for (const c of boxes) { const r = c.getBoundingClientRect(); if (y >= r.top && y < r.bottom) return c; if (y >= r.top) above = c }
    return above
  }
  let hit = boxes[0]
  for (const c of boxes) if (x >= c.getBoundingClientRect().left - COL_GAP) hit = c
  return hit
}
/** Block row at (x, y) (2px slack above/below). Rows run top to bottom, so binary-search, then descend into the column for multi-column blocks. */
function rowAt(x, y, box = ui.blocks) {
  const rows = box ? box.children : []
  let lo = 0, hi = rows.length - 1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1, r = rows[mid].getBoundingClientRect()
    if (y < r.top - 2) hi = mid - 1
    else if (y >= r.bottom + 2) lo = mid + 1
    else { const boxes = rowBoxes(rows[mid]); return (boxes.length && rowAt(x, y, boxAtX(boxes, x, y))) || rows[mid] }
  }
  return null
}
/** Row nearest y: picks one even in gaps between blocks or beyond the page. With x, descends into a multi-column column. */
function rowNear(y, x = null, box = ui.blocks) {
  const rows = box ? Array.from(box.children) : []
  let best = rows[0] || null
  for (const r of rows) { if (r.getBoundingClientRect().top - 2 <= y) best = r; else break }
  const boxes = best && x != null ? rowBoxes(best) : []
  return (boxes.length && rowNear(y, x, boxAtX(boxes, x, y))) || best
}
function onScrollerMove(e) {
  if (S.mode !== 'edit' || e.buttons || BD || !ui.blocks) return
  if (pageLocked() || singleTextOn()) return hideGutter()
  const box = ui.blocks.getBoundingClientRect()
  if (e.clientX < box.left - 96 || e.clientX > box.right + 48) return hideGutter()
  // Left edge of the inter-column gap is the resize zone: do not show the right column block's handle
  const rz = e.target.closest ? e.target.closest('.col-rz') : null
  if (rz && e.clientX - rz.getBoundingClientRect().left < 9) return hideGutter()
  const row = rowAt(e.clientX, e.clientY)
  if (row) showGutter(row, e); else hideGutter()
}
function showGutter(row, at = null) {
  if (singleTextOn()) return hideGutter()
  const b = blockById(row.dataset.id)
  if (!b) return hideGutter()
  syncHover(row)
  const right = sideNarrow() && matchMedia('(hover: none)').matches // Touch on narrow: gutter at the row's right edge, in padding the row itself frees (padding-right), never over its text
  if (right) {
    ui.gutter.dataset.side = 'right'
    ui.blocks.querySelectorAll('.blk.gutter-on').forEach((e) => { if (e !== row) e.classList.remove('gutter-on') })
    row.classList.add('gutter-on')
  } else {
    delete ui.gutter.dataset.side
    ui.blocks.querySelectorAll('.blk.gutter-on').forEach((e) => e.classList.remove('gutter-on'))
  }
  const boxes = rowBoxes(row), sc = ui.scroller.getBoundingClientRect()
  if (boxes.length && at) {
    // Multi-column block's own handle: when the mouse is in empty space below the first column's blocks, place it left of the columns at mouse height.
    // (It must not overlap a block handle inside a column, so moving the mouse to the handle still points at the columns.
    //  Hide it in another column's empty space — the gap left of it is the column-width resize zone.)
    if (boxAtX(boxes, at.clientX, at.clientY) !== boxes[0]) return hideGutter()
    if (gutterId === b.id && !ui.gutter.hidden && ui.gutter.dataset.at === b.id) return
    gutterId = b.id
    ui.gutter.dataset.at = b.id
    ui.gutter.style.top = Math.round(at.clientY - 12 - sc.top + ui.scroller.scrollTop) + 'px'
    const want = right ? Math.max(sc.left + 2, Math.min(sc.right - 72, row.getBoundingClientRect().right - 72)) : Math.max(sc.left + 2, row.getBoundingClientRect().left - 48) // Clamp, don't hide: mobile padding (22-56px) is narrower than the 48px desktop offset
    ui.gutter.style.left = Math.round(want - sc.left + ui.scroller.scrollLeft) + 'px'
    ui.gutter.hidden = false
    return
  }
  delete ui.gutter.dataset.at
  gutterId = b.id
  const scale = getViewerZoom() / 100
  let mid = row.getBoundingClientRect().top + 14 * scale
  // Align to the center of the first line's text (headings have larger text; callouts have inner padding)
  const t = b.type !== 'code' && b.type !== 'image' && row.querySelector(':scope > .txt, :scope > .body > .txt')
  if (b.type === 'synced') mid = row.getBoundingClientRect().top + row.getBoundingClientRect().height / 2 // handle for the whole synced block: at the top border edge
  else if (t) { const cs = getComputedStyle(t); mid = t.getBoundingClientRect().top + (parseFloat(cs.paddingTop) + (parseFloat(cs.lineHeight) || 24) / 2) * scale }
  const rmBtn = ui.gutter.querySelector('.g-remind'); if (rmBtn) rmBtn.classList.toggle('on', !!cleanRemind(b.remind))
  const left = right ? Math.max(sc.left + 2, Math.min(sc.right - 72, row.getBoundingClientRect().right - 72)) : Math.max(sc.left + 2, row.getBoundingClientRect().left + (parseFloat(row.style.getPropertyValue('--indent')) || 0) * 26 * scale - 48)
  ui.gutter.style.top = Math.round(mid - 12 - sc.top + ui.scroller.scrollTop) + 'px'
  ui.gutter.style.left = Math.round(left - sc.left + ui.scroller.scrollLeft) + 'px'
  ui.gutter.hidden = false
}
function hideGutter() {
  if (!ui.gutter || BD) return
  syncHover(null)
  ui.blocks?.querySelectorAll('.blk.gutter-on').forEach((e) => e.classList.remove('gutter-on'))
  ui.gutter.hidden = true
  gutterId = null
}
/** ＋: create a new block below (above with Alt+click) and open the block picker menu. */
function onGutterAdd(e) {
  const b = gutterId && blockById(gutterId)
  if (!b) return
  const blocks = curPage().blocks, i = blockIndex(b.id)
  const nb = newBlock('p', { html: '/' })
  setIndent(nb, indentOf(b))
  clearBlockSel()
  commit(() => blocks.splice(e.altKey ? i : subtreeEnd(blocks, i), 0, nb))
  const el = editableEl(nb.id)
  if (!el) return
  setCaret(el, 1)
  openSlash(el, nb.id, 0, true)
}
/** 🔔 (touch right gutter): open the block reminder popover directly (no need to dig into ⋮⋮ menu). */
function onGutterRemind() {
  const b = gutterId && blockById(gutterId)
  if (!b) return
  const pid = S.pageId, bid = b.id
  const anchor = ui.gutter.querySelector('.g-remind') || ui.gutter
  openRemindPop(anchor, b.remind, (v) => commit(() => {
    const q = pageById(pid), blk = q && blockById(bid, q)
    if (!blk) return
    if (v) blk.remind = v
    else delete blk.remind
  }))
}

