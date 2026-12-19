// ---- Drag: table rows, board cards, calendar events ---------------------------------------------------
/** Drag with the pointer. Releasing without moving more than 5px is a click. locate(x, y, line) returns where to drop and shows it. */
function dbDrag(e, { ghost, locate, drop, click }) {
  if (e.button !== 0 || e.target.closest('input,a,button:not(.db-rh)')) return
  if (!document.body.classList.contains('db-dragging')) document.querySelectorAll('.db-drop-line,.db-ghost').forEach((el) => el.remove()) // Sweep orphan line/ghost from a gesture whose pointerup never arrived
  e.preventDefault()
  const pid = e.pointerId
  const x0 = e.clientX, y0 = e.clientY, scroller = e.target.closest('.scroller') // Side the drag started on (may be the screen behind the side pane if one is open)
  let on = false, gh = null, target = null, capEl = null, lx = x0, ly = y0
  const line = h('div', { class: 'db-drop-line', hidden: true })
  const relocate = () => { target = locate(lx, ly, line) }
  const move = (ev) => {
    if (ev.pointerId !== pid) return
    lx = ev.clientX; ly = ev.clientY
    if (!on) {
      if (Math.abs(lx - x0) + Math.abs(ly - y0) < 5) return
      on = true
      closePop(); closeMenu()
      try { e.target.setPointerCapture && e.target.setPointerCapture(pid); capEl = e.target } catch {} // Capture: pointerup reaches us even when released outside the window
      gh = h('div', { class: 'db-ghost' }, ghost())
      document.body.append(gh, line)
      document.body.classList.add('db-dragging')
    }
    gh.style.transform = `translate(${lx + 10}px, ${ly + 6}px)`
    relocate()
    autoScrollAt(ly, relocate, scroller)
  }
  const end = () => {
    window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', cancel); window.removeEventListener('keydown', key, true); window.removeEventListener('lostpointercapture', lost); window.removeEventListener('blur', blur); window.removeEventListener('scroll', onScroll, true); document.removeEventListener('visibilitychange', onVis); window.removeEventListener('pagehide', onHide)
    if (capEl) { try { capEl.releasePointerCapture(pid) } catch {} capEl = null }
    stopAutoScroll()
    if (gh) gh.remove()
    line.remove()
    document.body.classList.remove('db-dragging')
    for (const el of document.querySelectorAll('.db .drop-on')) el.classList.remove('drop-on')
  }
  const up = (ev) => { if (ev.pointerId !== pid) return; end(); if (!on) { if (click) click(ev); return } if (target) drop(target) }
  const key = (ev) => { if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); target = null; on = true; end() } }
  const cancel = (ev) => { if (ev.pointerId !== pid) return; target = null; end() } // Browser took the gesture (scroll): clean up, drop nothing
  const lost = (ev) => { if (ev.pointerId !== pid) return; target = null; end() }
  const blur = () => { target = null; end() }
  const onScroll = () => { if (on) relocate() } // Table/page scrolled under a stationary pointer: fixed-position line must follow
  const onVis = () => { if (document.hidden) { target = null; end() } }
  const onHide = () => { target = null; end() }
  window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', cancel); window.addEventListener('keydown', key, true); window.addEventListener('lostpointercapture', lost); window.addEventListener('blur', blur); window.addEventListener('scroll', onScroll, true); document.addEventListener('visibilitychange', onVis); window.addEventListener('pagehide', onHide)
}
function showLine(line, rect, y) { line.hidden = false; Object.assign(line.style, { left: rect.left + 'px', top: Math.round(y - 1) + 'px', width: rect.width + 'px' }) }
function onRowHandle(e, dbId, viewId, rowId, tr) {
  const table = tr.closest('.db-table')
  if (subDragOn(dbId, viewId)) return onSubRowDrag(e, dbId, viewId, rowId, tr) // Subitems: dropping on a row makes it that row's subitem
  if (tr.closest('.db-grp')) return onGroupDrag(e, dbId, viewId, rowId, tr, () => rowMenu(rowId, tr.querySelector('.db-rh')))
  dbDrag(e, {
    ghost: () => (pageById(rowId) || {}).title || tt('Untitled'),
    click: () => rowMenu(rowId, tr.querySelector('.db-rh')),
    locate: (x, y, line) => {
      const view = viewOf(dbId, viewId)
      if (!view || view.sorts.length) { line.hidden = true; return null }
      const rows = Array.from(table.querySelectorAll('.db-tr[data-row]'))
      if (!rows.length) return null
      let ref = rows[rows.length - 1], after = true
      for (const r of rows) { const b = r.getBoundingClientRect(); if (y < b.top + b.height / 2) { ref = r; after = false; break } }
      const b = ref.getBoundingClientRect(), tb = table.getBoundingClientRect()
      showLine(line, { left: tb.left + 26, width: Math.min(tb.width, b.width) - 26 }, after ? b.bottom : b.top)
      return { ref: ref.dataset.row, after }
    },
    drop: (t) => { if (t.ref !== rowId) dbCommit(() => moveRowPage(rowId, t.ref, t.after)) },
  })
}
function onCardDown(e, dbId, viewId, rowId, cardEl) {
  const board = cardEl.closest('.db-board'), col0 = cardEl.closest('.db-col'), from = { g: col0.dataset.col, s: col0.dataset.sub }
  dbDrag(e, {
    ghost: () => (pageById(rowId) || {}).title || tt('Untitled'),
    click: (ev) => rowClick(ev, rowId, cardEl),
    locate: (x, y, line) => {
      const bb = board.getBoundingClientRect() // Dragging to a cell edge scrolls the board sideways
      if (x > bb.right - 40) board.scrollLeft += 16; else if (x < bb.left + 40) board.scrollLeft -= 16
      for (const c of board.querySelectorAll('.drop-on')) c.classList.remove('drop-on')
      const col = Array.from(board.querySelectorAll('.db-col:not(.hd)')).find((c) => { const b = c.getBoundingClientRect(), lb = c.dataset.sub === undefined ? null : c.closest('.db-lane').getBoundingClientRect(); return x >= b.left && x <= b.right && (!lb || (y >= lb.top && y <= lb.bottom)) })
      if (!col) { line.hidden = true; return null }
      col.classList.add('drop-on')
      const view = viewOf(dbId, viewId)
      const cards = Array.from(col.querySelectorAll('.db-card')).filter((c) => c.dataset.row !== rowId)
      let ref = null, after = false
      for (const c of cards) { const b = c.getBoundingClientRect(); if (y < b.top + b.height / 2) { ref = c; break } }
      if (!ref && cards.length) { ref = cards[cards.length - 1]; after = true }
      if (ref && view && !view.sorts.length) { const b = ref.getBoundingClientRect(); showLine(line, b, after ? b.bottom + 4 : b.top - 4) } else line.hidden = true
      return { col: col.dataset.col, sub: col.dataset.sub, ref: ref ? ref.dataset.row : null, after }
    },
    drop: (t) => dbCommit(() => {
      const dbp = dbPageOf(dbId), view = viewOf(dbId, viewId), gp = dbp && propById(dbp, view.group), row = pageById(rowId)
      if (!gp || !row) return
      groupDrop(dbp, view, row, { g: t.col, s: t.sub }, from)
      if (t.ref && !view.sorts.length) moveRowPage(rowId, t.ref, t.after)
    }),
  })
}
function onEventDown(e, dbId, viewId, rowId, evEl) {
  const cal = evEl.closest('.db-cal')
  dbDrag(e, {
    ghost: () => (pageById(rowId) || {}).title || tt('Untitled'),
    click: (ev) => rowClick(ev, rowId, evEl),
    locate: (x, y, line) => {
      line.hidden = true
      for (const c of cal.querySelectorAll('.drop-on')) c.classList.remove('drop-on')
      const day = Array.from(cal.querySelectorAll('.day')).find((d) => { const b = d.getBoundingClientRect(); return x >= b.left && x < b.right && y >= b.top && y < b.bottom })
      if (!day) return null
      day.classList.add('drop-on')
      return { date: day.dataset.date }
    },
    drop: (t) => dbCommit(() => {
      const dbp = dbPageOf(dbId), view = viewOf(dbId, viewId), dp = dbp && propById(dbp, view.date), row = pageById(rowId)
      if (!dp || !row) return
      const old = str(propVal(row, dp)), from = (evEl.closest('.day') || {}).dataset
      // Move by the difference between the grabbed day and the drop day (length and times kept for a period)
      if (dateRange(old) && from && from.date) setPropVal(row, dp, shiftDateVal(old, dayDiff(t.date, from.date)))
      else setPropVal(row, dp, t.date)
    }),
  })
}


// ---- Dragging page blocks onto a database ---------------------------------------------
// Dragging by a block handle onto an inline database body (where rows show) or a sidebar database makes one row per block (like Notion).
// A block with text gives that text as the title and its subblocks as the body; a subpage block becomes that page itself as a row.
// Other blocks (images, tables, dividers, etc.) go into the body of an untitled row.
// Table, list, gallery and board follow the drop spot (when unsorted), group and column; calendar follows the drop day. A view's simple filters are filled into values so rows show immediately.
function clearBlockDbDrop() {
  for (const el of document.querySelectorAll('.db.block-drop')) el.classList.remove('block-drop')
  for (const el of document.querySelectorAll('.db .drop-on')) el.classList.remove('drop-on')
}
/** Cannot insert when a subpage or inline DB attached to a moved block is that DB itself or contains it (the page tree would become a cycle). */
function blocksCanEnterDb(moved, dbp) {
  const page = curPage()
  return !!page && !moved.some((b) => {
    const c = pageById(b.type === 'page' ? b.page : b.type === 'database' && !Array.isArray(b.views) ? b.db : '')
    return c && c.parent === page.id && (c === dbp || pageDescendants(c.id).includes(dbp))
  })
}
/** Over a DB body (.db > .db-body) while dragging blocks: find and show the drop spot (line = the block-drag drop line).
 *  Returns { db, view, g?, s?, date?, ref, after } or null (view not found). Without ref, drop at the very end. */
function blockDropOnDb(body, x, y, line) {
  const root = body.parentElement, dbId = root.dataset.db, viewId = root.dataset.view, view = viewOf(dbId, viewId)
  line.hidden = true
  if (!dbPageOf(dbId) || !view) return null
  root.classList.add('block-drop')
  const t = { db: dbId, view: viewId, ref: null, after: false }
  let items = [], grid = false
  if (body.classList.contains('db-board')) {
    const bb = body.getBoundingClientRect() // Dragging to a cell edge scrolls the board sideways (inside the rightmost 40px, which block dragging uses for a new column)
    if (x > bb.right - 80) body.scrollLeft += 16; else if (x < bb.left + 40) body.scrollLeft -= 16
    const col = Array.from(body.querySelectorAll('.db-col:not(.hd)')).find((c) => { const b = c.getBoundingClientRect(), lb = c.dataset.sub === undefined ? null : c.closest('.db-lane').getBoundingClientRect(); return x >= b.left && x <= b.right && (!lb || (y >= lb.top && y <= lb.bottom)) })
    if (!col) return t
    col.classList.add('drop-on')
    t.g = col.dataset.col; t.s = col.dataset.sub
    items = Array.from(col.querySelectorAll('.db-card[data-row]'))
  } else if (view.type === 'calendar') {
    const day = Array.from(body.querySelectorAll('.day[data-date]')).find((d) => { const b = d.getBoundingClientRect(); return x >= b.left && x < b.right && y >= b.top && y < b.bottom })
    if (day) { day.classList.add('drop-on'); t.date = day.dataset.date }
    return t
  } else if (view.type === 'table' || view.type === 'list' || view.type === 'gallery') {
    const leaves = Array.from(body.querySelectorAll('.db-grp.leaf'))
    const grp = leaves.find((c) => { const b = c.getBoundingClientRect(); return y >= b.top && y <= b.bottom })
    if (leaves.length && !grp) return t
    if (grp) { grp.classList.add('drop-on'); t.g = grp.dataset.g; t.s = grp.dataset.s }
    items = Array.from((grp || body).querySelectorAll('.db-tr[data-row], .db-li[data-row], .db-gcard[data-row]'))
    grid = view.type === 'gallery'
  }
  // A sorted view's position is fixed by values, and a nested subitem table's rows are levels themselves, so no position is chosen (drop at the very end)
  if (!items.length || view.sorts.length || subDragOn(dbId, viewId)) return t
  let ref = null
  for (const c of items) { const b = c.getBoundingClientRect(); if (grid ? y < b.top || (y <= b.bottom && x < b.left + b.width / 2) : y < b.top + b.height / 2) { ref = c; break } }
  if (!ref) { ref = items[items.length - 1]; t.after = true }
  t.ref = ref.dataset.row
  const b = ref.getBoundingClientRect(), bb = body.getBoundingClientRect()
  if (grid) Object.assign(line.style, { left: Math.round(t.after ? b.right + 6 : b.left - 8) + 'px', top: b.top + 'px', width: '4px', height: b.height + 'px' })
  else {
    const left = Math.max(b.left, bb.left) + (ref.classList.contains('db-tr') ? 26 : 0)
    Object.assign(line.style, { left: left + 'px', top: Math.round((t.after ? b.bottom : b.top) - 2) + 'px', width: Math.max(40, Math.min(b.right, bb.right) - left) + 'px', height: '' })
  }
  line.hidden = false
  return t
}
/** Move the current page's blocks (ranges = [start, end) spans) into DB rows. t = blockDropOnDb result, or { db } from the sidebar. One undo. */
function moveBlocksToDb(ranges, t) {
  const page = curPage(), dbp = dbPageOf(t.db)
  if (!page || !dbp) return
  if (pageLocked()) { toast(tt('This note is locked. Unlock it to move blocks')); return }
  const blocks = page.blocks, groups = [] // Per top-level block [head, ...subblocks]
  for (const [a, b] of ranges) for (let i = a; i < b;) { const j = Math.min(subtreeEnd(blocks, i), b); groups.push(blocks.slice(i, j)); i = j }
  if (!groups.length) return
  if (!blocksCanEnterDb(groups.flat(), dbp)) { toast(tt("Can't move a database into itself")); return }
  const view = t.view ? viewOf(t.db, t.view) : null, ref = t.ref && view && !view.sorts.length ? t.ref : null
  DBUI.query.delete(t.db) // Leftover search text would hide the new rows
  BS.ids = []
  const rows = []
  dbCommit(() => {
    const pages = S.doc.pages, gone = new Set(groups.flat())
    const keep = blocks.filter((b) => !gone.has(b))
    blocks.splice(0, blocks.length, ...(keep.length ? keep : [newBlock('p')]))
    for (const [head, ...kids] of groups) {
      const ind = indentOf(head), sub = head.type === 'page' ? pageById(head.page) : null
      let row, body
      if (sub && sub.parent === page.id && !sub.db) { // Subpage: that page itself becomes the row. Subblocks go to that page's end
        row = sub
        body = kids
        for (const k of body) setIndent(k, indentOf(k) - ind - 1)
        pages.splice(pages.indexOf(row), 1)
        row.parent = dbp.id
        if (!isObj(row.props)) row.props = {}
        if (body.length) {
          if (row.blocks.length === 1 && row.blocks[0].type === 'p' && !htmlToText(row.blocks[0].html)) row.blocks.length = 0
          row.blocks.push(...body)
        }
      } else {
        const titled = isRich(head.type) || head.type === 'code'
        row = newRowPage(dbp.id)
        if (titled) row.title = blockTitleText(head)
        body = titled ? kids : [head, ...kids]
        for (const k of body) setIndent(k, indentOf(k) - ind - (titled ? 1 : 0))
        row.blocks = body
      }
      afterBlocksMoved(page, row, body)
      if (view) {
        fillRowFromFilters(dbp, view, row)
        Object.assign(row.props, groupPreset(dbp, view, t.g, t.s))
        const dp = t.date ? propById(dbp, view.date) : null
        if (dp && dp.type === 'date') row.props[dp.id] = t.date
        for (const [k, v] of Object.entries(barPreset(dbp.id, view.id))) if (row.props[k] == null) row.props[k] = v // Calendar . timeline: today when there is no date
      }
      // Several blocks go in order at the drop spot
      const prev = rows[rows.length - 1], refPage = !prev && ref ? pageById(ref) : null
      const at = prev ? pages.indexOf(prev) + 1 : refPage ? pages.indexOf(refPage) + (t.after ? 1 : 0) : -1
      if (at >= 0) { pages.splice(at, 0, row); afterRowInsert(dbp, row) } else insertRowPage(dbp.id, row)
      autoOnAdd(dbp.id, row)
      rows.push(row)
    }
  })
  const title = dbp.title || tt('Untitled')
  toast(rows.length > 1 ? tt('Moved {n} blocks into “{title}” as rows', { n: rows.length, title }) : tt('Moved the block into “{title}” as a row', { title }))
}
