// ---- Dragging by the handle -------------------------------------------------------
// If blocks are selected, move all of them; otherwise the handle's block (and its children). Dragging sideways changes indentation, and
// dropping on a sidebar page moves to that page's end. Dropping into an inline database body or a sidebar database
// turns each block into a row of that DB (moveBlocksToDb). Esc cancels. Releasing without dragging opens the block menu.
let BD = null
function onHandleDown(e) {
  if (e.button !== 0 || S.mode !== 'edit' || !gutterId) return
  e.preventDefault()
  const pid = e.pointerId
  const st = { id: gutterId, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, started: false, target: null, fromRight: ui.gutter.dataset.side === 'right' }
  const move = (ev) => {
    if (ev.pointerId !== pid) return
    st.x = ev.clientX
    st.y = ev.clientY
    if (!st.started) { if (Math.hypot(st.x - st.x0, st.y - st.y0) < 4) return; beginBlockDrag(st) }
    dragUpdate(st)
  }
  const done = (ok) => {
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', up)
    window.removeEventListener('pointercancel', cancel)
    window.removeEventListener('keydown', key, true)
    if (st.started) endBlockDrag(st, ok)
  }
  const up = (ev) => { if (ev.pointerId !== pid) return; const dragged = st.started; done(true); if (!dragged) handleClick(st.id) }
  const cancel = (ev) => { if (ev.pointerId === pid) done(false) }
  const key = (ev) => { if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); done(false) } }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', up)
  window.addEventListener('pointercancel', cancel)
  window.addEventListener('keydown', key, true)
}
function handleClick(id) {
  if (!selCovered().has(id)) selectBlocks([id], { scroll: false }); else focusSink()
  openBlockMenu(ui.gutter.querySelector('.g-handle'))
}
function beginBlockDrag(st) {
  if (!selCovered().has(st.id)) selectBlocks([st.id], { keepFocus: true, scroll: false })
  closeMenu(); hideFmt()
  st.started = true
  BD = st
  const blocks = curPage().blocks
  st.ranges = selRanges()
  st.blocks = st.ranges.flatMap(([a, b]) => blocks.slice(a, b))
  st.moved = new Set(st.blocks.map((x) => x.id))
  const inMoved = (r) => { const up = r.parentElement.closest('.blk'); return !!up && st.moved.has(up.dataset.id) } // When moving a multi-column block, lines inside it are not counted separately
  const rows = blockRows(), dragRows = rows.filter((r) => st.moved.has(r.dataset.id) && !inMoved(r))
  st.rows = rows.filter((r) => !st.moved.has(r.dataset.id))
  st.hasBox = blocks.some((x) => st.moved.has(x.id) && (BLOCK_DEFS[x.type] || {}).container)
  for (const r of dragRows) r.classList.add('dragging')
  st.ghost = h('div', { class: 'drag-ghost', style: `width:${Math.min(ui.blocks.offsetWidth, 600)}px` })
  for (const r of dragRows.slice(0, 5)) {
    const c = r.cloneNode(true)
    c.classList.remove('bsel', 'dragging')
    for (const x of c.querySelectorAll('[contenteditable],[data-edit]')) { x.removeAttribute('contenteditable'); x.removeAttribute('data-edit') }
    st.ghost.append(c)
  }
  if (dragRows.length > 5) st.ghost.append(h('div', { class: 'ghost-more' }, tt('+{n} more', { n: dragRows.length - 5 })))
  st.line = h('div', { class: 'drop-line', hidden: true })
  document.body.append(st.ghost, st.line)
  document.body.classList.add('block-dragging')
  ui.gutter.classList.add('active')
}
let treeDropEl = null
function setTreeDrop(node) {
  if (treeDropEl === node) return
  if (treeDropEl) treeDropEl.classList.remove('drop-in')
  treeDropEl = node
  if (node) node.classList.add('drop-in')
}
function dragUpdate(st) {
  st.ghost.style.transform = `translate(${st.x + 12}px, ${st.y + 8}px)`
  const hit = document.elementFromPoint(st.x, st.y)
  const node = hit && hit.closest ? hit.closest('.tnode[data-id]') : null
  clearBlockDbDrop()
  if (node && node.dataset.id !== S.pageId) { // To another sidebar page
    st.target = { page: node.dataset.id }
    setTreeDrop(node)
    st.line.hidden = true
    stopAutoScroll()
    return
  }
  setTreeDrop(null)
  if (!st.rows.length || (hit && ui.sidebar.contains(hit))) { st.target = null; st.line.hidden = true; return }
  // Over an inline database body: blocks become rows of that DB. Above the header . view bar is the DB block's before/after spot, as below, and
  // the rightmost 40px stays a spot for a new column beside it, like other blocks.
  const dbBody = hit && hit.closest ? hit.closest('.db > .db-body') : null
  const dbBlk = dbBody && dbBody.closest('.blk')
  if (dbBody && ui.blocks.contains(dbBody) && !inMovedRow(st, dbBody) && st.x < dbBlk.getBoundingClientRect().right - 40
    && !(dbBlk.parentElement === ui.blocks && sideLeftAt(st, dbBlk.getBoundingClientRect())) // A table's picker column (outside the left edge) is a spot for a new column on the left
    && blocksCanEnterDb(st.blocks, dbPageOf(dbBody.parentElement.dataset.db))) {
    st.target = blockDropOnDb(dbBody, st.x, st.y, st.line)
    autoScrollAt(st.y, () => dragUpdate(st))
    return
  }
  blockDropAt(st, hit, () => dragUpdate(st))
}
/** Dragged outside the block's left, past the handle: makes a new column left of that block. While moving only vertically, jitter near the handle
 *  must not trigger it, so it must be over 20px left of the drag start. In narrow windows, near the body's left edge is used. */
function sideLeftAt(st, q) {
  return st.x < Math.max(q.left - 30, ui.scroller.getBoundingClientRect().left + 10) && (st.fromSide || st.x < st.x0 - 20)
}
/** Find the drop spot above the body at (st.x, st.y) and set st.target and the drop line (st.line). Shared by block dragging and sidebar page dragging.
 *  st = { x, y, x0, moved: Set of moved block ids, hasBox, line, fromSide?: dragged from the sidebar }. again = call again when auto-scroll moves the screen.
 *  st.target: { before, after, indent, tail } = between lines, { side, left? } = a new multi-column beside that block, { cols, before } = a new column in that multi-column */
function blockDropAt(st, hit, again) {
  // Find the drop box: page -> (when the mouse is over a multi-column) its column. Never drop into another multi-column while moving one.
  const free = (el) => Array.from(el.children).filter((r) => !st.moved.has(r.dataset.id))
  let boxEl = ui.blocks, rows = free(boxEl), base = 0, tailOf = null, side = null
  for (let guard = 0; guard < 6; guard++) {
    const over = rows.find((r) => { const q = r.getBoundingClientRect(); return st.y >= q.top && st.y < q.bottom })
    if (!over) break
    const boxes = st.hasBox ? [] : rowBoxes(over), q = over.getBoundingClientRect()
    if (!boxes.length) {
      // Dragging to an outermost block's right end or left outside makes a new column beside it (making a multi-column)
      if (boxEl === ui.blocks && !st.hasBox && over.dataset.type !== 'columns' && !indentOf(blockById(over.dataset.id))) {
        if (!st.fromRight && st.x > q.right - 40) side = { side: over.dataset.id, rect: q, x: q.right + 2 }
        else if (sideLeftAt(st, q)) side = { side: over.dataset.id, left: true, rect: q, x: q.left - 4 }
      }
      break
    }
    // Over a multi-column: far left -> very front; a gap between columns or the right end -> insert a new column there; else into that column
    if (boxes.length < 5 && sideLeftAt(st, q)) { side = { cols: over.dataset.id, before: boxes[0].dataset.col, rect: q, x: q.left - 4 }; break }
    const gap = hit && hit.closest ? hit.closest('.col-rz') : null
    if (boxes.length < 5 && gap && gap.closest('.blk') === over && Math.abs(st.x - st.x0) > 30) {
      const gr = gap.getBoundingClientRect()
      side = { cols: over.dataset.id, before: gap.nextElementSibling.dataset.col, rect: q, x: gr.left + gr.width / 2 }
      break
    }
    if (boxes.length < 5 && !st.fromRight && st.x > q.right - 12) { side = { cols: over.dataset.id, before: null, rect: q, x: q.right + 2 }; break }
    boxEl = boxAtX(boxes, st.x, st.y)
    const colBlock = blockById(boxEl.dataset.col)
    if (!colBlock) break
    rows = free(boxEl); base = indentOf(colBlock) + 1; tailOf = colBlock.id
  }
  if (side) {
    st.target = side
    Object.assign(st.line.style, { top: side.rect.top + 'px', left: side.x - 2 + 'px', width: '4px', height: side.rect.height + 'px' })
    st.line.hidden = false
    autoScrollAt(st.y, again)
    return
  }
  const dx = st.x - st.x0
  let g = rows.length, inside = false
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i], r = row.getBoundingClientRect(), edge = Math.min(8, r.height / 4)
    const left = r.left + (parseFloat(row.style.getPropertyValue('--indent')) || 0) * 26
    // Dragging into a block targets its child spot even above half its height.
    if (dx > 30 && st.x >= left + 26 && st.x < r.right && st.y >= r.top + edge && st.y < r.bottom - edge
      && row.dataset.type !== 'database' && !(BLOCK_DEFS[row.dataset.type] || {}).container) {
      g = i + 1
      inside = true
      break
    }
    if (st.y < r.top + r.height / 2) { g = i; break }
  }
  const A = rows[g - 1], B = rows[g], ba = A ? blockById(A.dataset.id) : null
  // Allowed indentation: up to the block above's child (+1); when the block below is that block's child, at least that depth.
  // Between lines the default is the block above's depth. Over 60px right drags one level in, left drags out
  // (slack so diagonally dragging toward the text does not change indentation).
  const ia = ba ? indentOf(ba) : base
  const hi = ba ? ia + ((BLOCK_DEFS[ba.type] || {}).container ? 0 : 1) : base
  const lo = B ? Math.max(base, Math.min(indentOf(blockById(B.dataset.id)), hi)) : base
  const step = dx > 60 ? 1 + Math.floor((dx - 60) / 40) : dx < -30 ? -(1 + Math.floor((-dx - 30) / 30)) : 0
  const d = Math.max(lo, Math.min(hi, 8, ia + (inside ? 1 : step)))
  // tail: block to place behind when there is no block below (the box's last line; the column itself when empty)
  st.target = { before: B ? B.dataset.id : null, after: A ? A.dataset.id : null, indent: d, tail: B ? null : A ? A.dataset.id : tailOf }
  const box = boxEl.getBoundingClientRect(), dv = d - base - (A ? syncShiftAt(curPage().blocks, blockIndex(A.dataset.id), d) : 0)
  const y = B ? B.getBoundingClientRect().top - 3 : A ? A.getBoundingClientRect().bottom + 1 : box.top
  Object.assign(st.line.style, { top: y + 'px', left: box.left + dv * 26 + 'px', width: Math.max(40, box.width - dv * 26) + 'px', height: '' })
  st.line.hidden = false
  autoScrollAt(st.y, again)
}
/** Is el inside a moved block (or one of them) */
function inMovedRow(st, el) {
  for (let r = el.closest('.blk'); r; r = r.parentElement && r.parentElement.closest('.blk')) if (st.moved.has(r.dataset.id)) return true
  return false
}
function endBlockDrag(st, ok) {
  stopAutoScroll()
  BD = null
  st.ghost.remove()
  st.line.remove()
  setTreeDrop(null)
  clearBlockDbDrop()
  document.body.classList.remove('block-dragging')
  ui.gutter.classList.remove('active')
  for (const r of blockRows()) r.classList.remove('dragging')
  const t = ok ? st.target : null
  if (t && t.page) moveBlocksToPage(st.ranges, t.page)
  else if (t && t.db) moveBlocksToDb(st.ranges, t)
  else if (t) moveBlocksTo(st.ranges, t)
  else focusSink()
}
function moveBlocksTo(ranges, t) {
  const blocks = curPage().blocks
  const moved = ranges.flatMap(([a, b]) => blocks.slice(a, b)), set = new Set(moved)
  const rest = blocks.filter((b) => !set.has(b))
  if (t.side || t.cols ? !rest.some((b) => b.id === (t.side || t.cols))
    : t.indent === indentOf(moved[0]) && blockMoveOrder(rest, moved, t).every((b, i) => b === blocks[i])) { focusSink(); return } // No-op spot
  commit(() => placeBlocks(blocks, moved, rest, t))
  focusSink()
}
/** Order with moved inserted at t's spot among rest (blocks minus the moved ones) */
function blockMoveOrder(rest, moved, t) {
  const tailAt = !t.before && t.tail ? rest.findIndex((b) => b.id === t.tail) : -1
  let at = t.before ? rest.findIndex((b) => b.id === t.before) : tailAt >= 0 ? subtreeEnd(rest, tailAt) : rest.length
  if (at < 0) at = rest.length
  return [...rest.slice(0, at), ...moved, ...rest.slice(at)]
}
/** Inside a commit: place moved at t (a blockDropAt spot) to change blocks (the current page's block array). moved may be new blocks not in blocks. */
function placeBlocks(blocks, moved, rest, t) {
  if (t.side || t.cols) return spliceNewColumn(blocks, moved, rest, t)
  const next = blockMoveOrder(rest, moved, t), delta = t.indent - indentOf(moved[0])
  const opener = t.after ? rest.find((b) => b.id === t.after) : null
  for (const m of moved) setIndent(m, indentOf(m) + delta)
  blocks.splice(0, blocks.length, ...next)
  if (opener && isToggle(opener) && !opener.open && t.indent > indentOf(opener)) opener.open = true // Dropping into a closed toggle expands it
}
function moveBlocksToPage(ranges, pageId) {
  const target = pageById(pageId)
  if (!target) return
  if (target.db) return moveBlocksToDb(ranges, { db: target.id }) // Database: a row per block (a DB lock does not block rows)
  if (pageLocked() || pageLocked(target)) { toast(tt('This note is locked. Unlock it to move blocks')); return }
  const blocks = curPage().blocks
  const moved = ranges.flatMap(([a, b]) => blocks.slice(a, b)), set = new Set(moved), base = indentOf(moved[0])
  BS.ids = []
  commit(() => {
    const keep = blocks.filter((b) => !set.has(b))
    blocks.splice(0, blocks.length, ...(keep.length ? keep : [newBlock('p')]))
    for (const m of moved) setIndent(m, indentOf(m) - base)
    const tb = target.blocks
    if (tb.length === 1 && tb[0].type === 'p' && !htmlToText(tb[0].html)) tb.length = 0
    tb.push(...moved)
    afterBlocksMoved(curPage(), target, moved)
    target.updated = nowIso()
  })
  toast(tt('Moved {n} blocks to “{title}”', { n: moved.length, title: target.title || tt('Untitled') }))
}

