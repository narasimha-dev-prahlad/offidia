// ---- Simple table ---------------------------------------------------------------------
// Model: { type:'table', rows:[[cell html, …], …], hrow?:true (header row), hcol?:true (header column), bg?:[[color name|'', …], …],
//        colW?:[column width px|null, …] (widths set by dragging cell boundaries; null = automatic) }
// bg same shape as rows, color names same as block colors ('red' is text color, 'red_bg' background). Cell edit key is "blockId:c:row:col".
const TBL_MAX_COLS = 60, TBL_MAX_ROWS = 1000, TBL_MIN_W = 60, TBL_MAX_W = 1200
const tblKey = (id, r, c) => `${id}:c:${r}:${c}`
function tblBg(b) { return b.bg || (b.bg = b.rows.map((r) => r.map(() => ''))) }
function tblInsertRow(b, at, copy = -1) {
  if (b.rows.length >= TBL_MAX_ROWS) return
  const n = b.rows[0].length
  b.rows.splice(at, 0, copy >= 0 ? b.rows[copy].slice() : Array(n).fill(''))
  if (b.bg) b.bg.splice(at, 0, copy >= 0 ? b.bg[copy].slice() : Array(n).fill(''))
}
function tblInsertCol(b, at, copy = -1) {
  if (b.rows[0].length >= TBL_MAX_COLS) return
  for (const r of b.rows) r.splice(at, 0, copy >= 0 ? r[copy] : '')
  if (b.bg) for (const r of b.bg) r.splice(at, 0, copy >= 0 ? r[copy] : '')
  if (b.colW) b.colW.splice(at, 0, copy >= 0 ? b.colW[copy] : null)
}
function tblDeleteRow(b, r) { if (b.rows.length < 2) return; b.rows.splice(r, 1); if (b.bg) b.bg.splice(r, 1) }
function tblDeleteCol(b, c) { if (b.rows[0].length < 2) return; for (const r of [...b.rows, ...(b.bg || []), ...(b.colW ? [b.colW] : [])]) r.splice(c, 1) }
function tblMoveRow(b, from, to) { for (const a of [b.rows, ...(b.bg ? [b.bg] : [])]) a.splice(to, 0, a.splice(from, 1)[0]) }
function tblMoveCol(b, from, to) { for (const r of [...b.rows, ...(b.bg || []), ...(b.colW ? [b.colW] : [])]) r.splice(to, 0, r.splice(from, 1)[0]) }
/** Edit table (1 undo); focus=[row,col] after   */
function tblEdit(id, fn, focus = null) {
  const b = blockById(id)
  if (!b || b.type !== 'table') return
  commit(() => {
    fn(b)
    if (b.bg && !b.bg.some((r) => r.some(Boolean))) delete b.bg
    if (b.colW && !b.colW.some(Boolean)) delete b.colW
  }, { focus: focus ? [tblKey(id, focus[0], focus[1]), 'end'] : null })
}
function openTblMenu(id, kind, r, c, rect) {
  const b = blockById(id)
  if (!b) return
  const nR = b.rows.length, nC = b.rows[0].length
  const paint = (cells) => () => openMenu(rect, colorItems((col) => tblEdit(id, (t) => { const bg = tblBg(t); for (const [y, x] of cells(t)) bg[y][x] = col || '' })), { keyboard: true })
  const rowItems = [
    { label: tt('Insert row above'), icon: '↑', action: () => tblEdit(id, (t) => tblInsertRow(t, r), [r, c]) },
    { label: tt('Insert row below'), icon: '↓', action: () => tblEdit(id, (t) => tblInsertRow(t, r + 1), [r + 1, c]) },
    { label: tt('Duplicate row'), icon: '⧉', action: () => tblEdit(id, (t) => tblInsertRow(t, r + 1, r)) },
    r > 0 && { label: tt('Move row up'), icon: '⇡', action: () => tblEdit(id, (t) => tblMoveRow(t, r, r - 1), [r - 1, c]) },
    r < nR - 1 && { label: tt('Move row down'), icon: '⇣', action: () => tblEdit(id, (t) => tblMoveRow(t, r, r + 1), [r + 1, c]) },
    { label: tt('Row color'), icon: '🎨', action: paint((t) => t.rows[r].map((_, x) => [r, x])) },
    { label: tt('Clear row contents'), icon: '⌫', action: () => tblEdit(id, (t) => { t.rows[r] = t.rows[r].map(() => '') }) },
    nR > 1 && { label: tt('Delete row'), icon: '🗑', danger: true, action: () => tblEdit(id, (t) => tblDeleteRow(t, r)) },
  ]
  const colItems = [
    { label: tt('Insert column left'), icon: '←', action: () => tblEdit(id, (t) => tblInsertCol(t, c), [r, c]) },
    { label: tt('Insert column right'), icon: '→', action: () => tblEdit(id, (t) => tblInsertCol(t, c + 1), [r, c + 1]) },
    { label: tt('Duplicate column'), icon: '⧉', action: () => tblEdit(id, (t) => tblInsertCol(t, c + 1, c)) },
    c > 0 && { label: tt('Move column left'), icon: '⇠', action: () => tblEdit(id, (t) => tblMoveCol(t, c, c - 1), [r, c - 1]) },
    c < nC - 1 && { label: tt('Move column right'), icon: '⇢', action: () => tblEdit(id, (t) => tblMoveCol(t, c, c + 1), [r, c + 1]) },
    { label: tt('Column color'), icon: '🎨', action: paint((t) => t.rows.map((_, y) => [y, c])) },
    { label: tt('Clear column contents'), icon: '⌫', action: () => tblEdit(id, (t) => { for (const row of t.rows) row[c] = '' }) },
    nC > 1 && { label: tt('Delete column'), icon: '🗑', danger: true, action: () => tblEdit(id, (t) => tblDeleteCol(t, c)) },
  ]
  const items = kind === 'row' ? [{ section: tt('Row {n}', { n: r + 1 }) }, ...rowItems]
    : kind === 'col' ? [{ section: tt('Column {n}', { n: c + 1 }) }, ...colItems]
      : [{ section: tt('Cell') }, { label: tt('Cell color'), icon: '🎨', hint: tt('Text color · Background color'), action: paint(() => [[r, c]]) }, { section: tt('Row') }, ...rowItems, { section: tt('Column') }, ...colItems]
  openMenu(rect, [...items, { section: tt('Table options') }, ...tblOptionItems(id)].filter(Boolean), { keyboard: true })
}
function tblOptionItems(id) {
  const b = blockById(id)
  const flip = (k) => () => tblEdit(id, (t) => { if (t[k]) delete t[k]; else t[k] = true })
  return [
    { label: tt('Header row') + (b.hrow ? '  ✓' : ''), icon: '▔', hint: tt('Use the first row as a header'), action: flip('hrow') },
    { label: tt('Header column') + (b.hcol ? '  ✓' : ''), icon: '▏', hint: tt('Use the first column as a header'), action: flip('hcol') },
  ]
}
/** Edit tools: row/col handles (click menu, drag move), +edge bars, cell menu             */
let tblDragging = false
const tblZoom = (el) => (el.currentCSSZoom > 0 ? el.currentCSSZoom : (el.offsetWidth > 0 ? el.getBoundingClientRect().width / el.offsetWidth : 1))
function tblControls(b, wrap, table) {
  const id = b.id, sc = table.parentElement
  const rh = h('div', { class: 'tbl-h tbl-rh', title: tt('Click: row menu\nDrag: move row'), hidden: true }, svgIcon('grip-vertical'))
  const ch = h('div', { class: 'tbl-h tbl-ch', title: tt('Click: column menu\nDrag: move column'), hidden: true }, svgIcon('grip-horizontal'))
  let cur = [0, 0] // Pointed row/col 
  const place = (td) => {
    const z = tblZoom(wrap), w = wrap.getBoundingClientRect(), q = td.getBoundingClientRect(), t = table.getBoundingClientRect()
    cur = [+td.dataset.r, +td.dataset.c]
    Object.assign(rh.style, { left: Math.max(0, (t.left - w.left) / z) - 7 + 'px', top: (q.top - w.top + q.height / 2) / z - 11 + 'px' })
    Object.assign(ch.style, { left: Math.max(0, Math.min(w.width / z - 28, (q.left - w.left + q.width / 2) / z - 14)) + 'px', top: (t.top - w.top) / z - 7 + 'px' })
    rh.hidden = ch.hidden = false
  }
  const cellOf = (e) => { const td = e.target.closest ? e.target.closest('th,td') : null; return td && table.contains(td) ? td : null }
  wrap.addEventListener('mousemove', (e) => { const td = !tblDragging && cellOf(e); if (td) place(td) })
  wrap.addEventListener('mouseleave', () => { if (!tblDragging && !wrap.contains(document.activeElement)) rh.hidden = ch.hidden = true })
  table.addEventListener('focusin', (e) => { const td = cellOf(e); if (td) place(td) })
  table.addEventListener('contextmenu', (e) => {
    const td = cellOf(e)
    if (!td) return
    e.preventDefault()
    openTblMenu(id, 'cell', +td.dataset.r, +td.dataset.c, { left: e.clientX, right: e.clientX, top: e.clientY, bottom: e.clientY })
  })
  rh.addEventListener('pointerdown', (e) => tblHandleDown(e, id, 'row', cur, table, rh))
  ch.addEventListener('pointerdown', (e) => tblHandleDown(e, id, 'col', cur, table, ch))
  // Col width(Notion-like): hover edge→line, drag resizes   
  const rz = h('div', { class: 'tbl-rz', hidden: true })
  let rzCol = -1
  const rzAt = (x) => {
    const cell = table.rows[0] && table.rows[0].cells[x]
    if (!cell) { rz.hidden = true; rzCol = -1; return }
    const z = tblZoom(wrap), w = wrap.getBoundingClientRect(), q = cell.getBoundingClientRect(), t = table.getBoundingClientRect(), s = sc.getBoundingClientRect()
    if (!tblDragging && (q.right < s.left - 1 || q.right > s.right + 1)) { rz.hidden = true; rzCol = -1; return }
    rzCol = x
    Object.assign(rz.style, { left: (q.right - w.left) / z - 6 + 'px', top: (t.top - w.top) / z + 'px', height: t.height / z + 'px' })
    rz.hidden = false
  }
  table.addEventListener('mousemove', (e) => {
    if (tblDragging) return
    const hit = 6 * tblZoom(wrap)
    const cells = table.rows[0] ? Array.from(table.rows[0].cells) : []
    const x = cells.findIndex((c) => Math.abs(e.clientX - c.getBoundingClientRect().right) <= hit)
    if (x >= 0) rzAt(x); else if (!rz.matches(':hover')) rz.hidden = true
  })
  sc.addEventListener('scroll', () => { if (!tblDragging) rz.hidden = true })
  wrap.addEventListener('mouseleave', () => { if (!tblDragging) rz.hidden = true })
  rz.addEventListener('pointerdown', (e) => tblResizeDown(e, id, rzCol, table, () => rzAt(rzCol)))
  wrap.append(rh, ch, rz, tblAddBar(id, table, 'col'), tblAddBar(id, table, 'row'), tblAddBar(id, table, 'both'))
}
/** Drag col border: resize col; release saves colW (1undo). Esc cancels */
function tblResizeDown(e, id, x, table, follow) {
  if (e.button !== 0 || x < 0) return
  e.preventDefault()
  hideTip()
  const cells = Array.from(table.rows, (r) => r.cells[x]).filter(Boolean)
  if (!cells.length) return
  const z = tblZoom(table)
  const orig = cells.map((c) => c.getAttribute('style'))
  const w0 = Math.round(cells[0].getBoundingClientRect().width / z), x0 = e.clientX
  const pid = e.pointerId, cap = e.currentTarget
  let w = w0, ended = false
  tblDragging = true
  document.body.classList.add('tbl-resizing', 'tbl-resizing-col')
  try { if (pid != null && cap && cap.setPointerCapture) cap.setPointerCapture(pid) } catch {}
  const mine = (ev) => pid == null || ev.pointerId == null || ev.pointerId === pid
  const move = (ev) => {
    if (!mine(ev)) return
    w = Math.round(Math.max(TBL_MIN_W, Math.min(TBL_MAX_W, w0 + (ev.clientX - x0) / z)))
    for (const c of cells) Object.assign(c.style, { width: w + 'px', minWidth: w + 'px', maxWidth: w + 'px' })
    follow()
  }
  const done = (ok) => {
    if (ended) return
    ended = true
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', up)
    window.removeEventListener('pointercancel', cancel)
    window.removeEventListener('blur', blur)
    window.removeEventListener('keydown', esc, true)
    if (cap) cap.removeEventListener('lostpointercapture', cancel)
    try { if (pid != null && cap && cap.hasPointerCapture && cap.hasPointerCapture(pid)) cap.releasePointerCapture(pid) } catch {}
    tblDragging = false
    document.body.classList.remove('tbl-resizing', 'tbl-resizing-col')
    if (ok && Math.abs(w - w0) >= 2) { tblEdit(id, (t) => { const cw = t.colW || (t.colW = t.rows[0].map(() => null)); cw[x] = w }); return }
    cells.forEach((c, i) => { if (orig[i] == null) c.removeAttribute('style'); else c.setAttribute('style', orig[i]) })
    follow()
  }
  const up = (ev) => { if (mine(ev)) done(true) }
  const cancel = (ev) => { if (mine(ev)) done(false) }
  const blur = () => done(false)
  const esc = (ev) => { if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); done(false) } }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', up)
  window.addEventListener('pointercancel', cancel)
  window.addEventListener('blur', blur)
  window.addEventListener('keydown', esc, true)
  if (cap) cap.addEventListener('lostpointercapture', cancel)
}
// ＋ bars (Notion-like): click adds, drag adds/removes cols·rows ----                 
// Drag previews only (add empties, hide deletes); release commits model (1 undo)
// From end only, empty cols/rows; stop at content, keep firsts  
const TBL_ADD = {
  col: { label: tt('Add column'), tip: tt('<b>Click</b> to add a new column<br><b>Drag</b> to add or remove columns.') },
  row: { label: tt('Add row'), tip: tt('<b>Click</b> to add a new row<br><b>Drag</b> to add or remove rows.') },
  both: { label: tt('Add row and column'), tip: tt('<b>Click</b> to add one row and one column<br><b>Drag</b> to add or remove rows and columns.') },
}
function tblAddBar(id, table, kind) {
  const bar = h('div', { class: 'tbl-add tbl-add-' + kind, role: 'button', 'aria-label': TBL_ADD[kind].label }, svgIcon('plus'))
  hoverTip(bar, TBL_ADD[kind].tip)
  bar.addEventListener('pointerdown', (e) => tblAddDown(e, id, kind, table, bar))
  return bar
}
const tblEmpty = (html) => !html || !htmlToText(html).trim()
function tblAddDown(e, id, kind, table, bar) {
  const b = blockById(id)
  if (e.button !== 0 || !b) return
  e.preventDefault()
  hideTip()
  const nR = b.rows.length, nC = b.rows[0].length
  let minC = nC, minR = nR
  while (minC > 1 && b.rows.every((r) => tblEmpty(r[minC - 1]))) minC--
  while (minR > 1 && b.rows[minR - 1].every(tblEmpty)) minR--
  const rows = () => Array.from(table.tBodies[0].rows)
  const last = rows()[nR - 1], stepY = Math.max(24, last ? last.getBoundingClientRect().height : 37)
  const lastCell = rows()[0] && rows()[0].cells[nC - 1], stepX = Math.max(60, lastCell ? lastCell.getBoundingClientRect().width : 120)
  const x0 = e.clientX, y0 = e.clientY
  let started = false, tc = nC, tr = nR
  // Preview cells match real (box·header·width); empty td hides new row
  const newCell = (y, x) => {
    const w = b.colW && b.colW[x]
    return h((b.hrow && y === 0) || (b.hcol && x === 0) ? 'th' : 'td', { class: 'tbl-new', style: w ? `width:${w}px;min-width:${w}px;max-width:${w}px` : null }, h('div', { class: 'txt' }))
  }
  const preview = () => {
    for (const x of table.querySelectorAll('.tbl-new')) x.remove()
    rows().forEach((row, y) => {
      row.hidden = y >= tr
      Array.from(row.cells).forEach((cell, x) => { cell.hidden = x >= tc })
      for (let x = nC; x < tc; x++) row.append(newCell(y, x))
    })
    for (let y = nR; y < tr; y++) table.tBodies[0].append(h('tr', { class: 'tbl-new' }, Array.from({ length: tc }, (_, x) => newCell(y, x))))
    const sc = table.closest('.tbl-scroll')
    if (sc && tc > nC) sc.scrollLeft = sc.scrollWidth // Visible   
  }
  const move = (ev) => {
    const dx = ev.clientX - x0, dy = ev.clientY - y0
    if (!started) {
      if (Math.hypot(dx, dy) < 4) return
      started = tblDragging = true
      bar.classList.add('drag')
      document.body.classList.add('tbl-resizing', 'tbl-resizing-' + kind)
    }
    const c = kind === 'row' ? nC : Math.max(minC, Math.min(TBL_MAX_COLS, nC + Math.round(dx / stepX)))
    const r = kind === 'col' ? nR : Math.max(minR, Math.min(TBL_MAX_ROWS, nR + Math.round(dy / stepY)))
    if (c !== tc || r !== tr) { tc = c; tr = r; preview() }
  }
  const done = (ok) => {
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', up)
    window.removeEventListener('pointercancel', cancel)
    window.removeEventListener('keydown', esc, true)
    if (!started) { // Click adds 
      if (!ok) return
      if (kind === 'col') tblEdit(id, (t) => tblInsertCol(t, nC), [0, nC])
      else if (kind === 'row') tblEdit(id, (t) => tblInsertRow(t, nR), [nR, 0])
      else tblEdit(id, (t) => { tblInsertCol(t, nC); tblInsertRow(t, nR) }, [nR, 0])
      return
    }
    tblDragging = false
    bar.classList.remove('drag')
    document.body.classList.remove('tbl-resizing', 'tbl-resizing-' + kind)
    tc = ok ? tc : nC; tr = ok ? tr : nR
    if (tc === nC && tr === nR) { tr = nR; tc = nC; preview(); return }
    tblEdit(id, (t) => {
      while (t.rows[0].length < tc) tblInsertCol(t, t.rows[0].length)
      while (t.rows[0].length > tc) tblDeleteCol(t, t.rows[0].length - 1)
      while (t.rows.length < tr) tblInsertRow(t, t.rows.length)
      while (t.rows.length > tr) tblDeleteRow(t, t.rows.length - 1)
    })
  }
  const up = () => done(true)
  const cancel = () => done(false)
  const esc = (ev) => { if (ev.key === 'Escape' && started) { ev.preventDefault(); ev.stopPropagation(); done(false) } }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', up)
  window.addEventListener('pointercancel', cancel)
  window.addEventListener('keydown', esc, true)
}
function tblHandleDown(e, id, kind, [r, c], table, handle) {
  if (e.button !== 0) return
  e.preventDefault()
  const index = kind === 'row' ? r : c, x0 = e.clientX, y0 = e.clientY
  let started = false, to = index, line = null
  const move = (ev) => {
    if (!started) {
      if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 4) return
      started = tblDragging = true
      closeMenu()
      line = h('div', { class: 'drop-line' })
      document.body.append(line)
      document.body.classList.add('block-dragging')
    }
    const rects = (kind === 'row' ? Array.from(table.rows) : Array.from(table.rows[0].cells)).map((x) => x.getBoundingClientRect())
    const t = table.getBoundingClientRect(), pos = kind === 'row' ? ev.clientY : ev.clientX
    let g = rects.length
    for (let k = 0; k < rects.length; k++) { const q = rects[k]; if (pos < (kind === 'row' ? q.top + q.height / 2 : q.left + q.width / 2)) { g = k; break } }
    to = g > index ? g - 1 : g
    const edge = g < rects.length ? (kind === 'row' ? rects[g].top : rects[g].left) : (kind === 'row' ? rects[g - 1].bottom : rects[g - 1].right)
    Object.assign(line.style, kind === 'row' ? { left: t.left + 'px', top: edge - 2 + 'px', width: t.width + 'px', height: '4px' }
      : { left: edge - 2 + 'px', top: t.top + 'px', width: '4px', height: t.height + 'px' })
  }
  const done = (ok) => {
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', up)
    window.removeEventListener('pointercancel', cancel)
    if (!started) { if (ok) openTblMenu(id, kind, r, c, handle.getBoundingClientRect()); return }
    tblDragging = false
    line.remove()
    document.body.classList.remove('block-dragging')
    if (ok && to !== index) tblEdit(id, (t) => (kind === 'row' ? tblMoveRow : tblMoveCol)(t, index, to))
  }
  const up = () => done(true)
  const cancel = () => done(false)
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', up)
  window.addEventListener('pointercancel', cancel)
}
/** Cell keys: Tab/arrows move; Enter down (new row at end); Shift+Enter newline      */
function tblKeydown(e, el, b, key) {
  const parts = key.split(':'), r = +parts[2], c = +parts[3], nR = b.rows.length, nC = b.rows[0].length
  const cell = (y, x) => editableEl(tblKey(b.id, y, x))
  if ((e.ctrlKey || e.metaKey) && !e.altKey) {
    const k = e.key.toLowerCase()
    if (e.shiftKey && k === 'e') { e.preventDefault(); inlineMathCommand() }
    else if (k === 'e') { e.preventDefault(); toggleInline('code') }
    else if (k === 'k' && !getSelection().isCollapsed) { e.preventDefault(); e.stopPropagation(); startLink() }
    else if (e.shiftKey && (k === 's' || k === 'x')) { e.preventDefault(); document.execCommand('strikeThrough') }
    else if (e.shiftKey && k === 'h') { e.preventDefault(); toggleInline('mark') }
    else if (k === 'd') e.preventDefault()
    return
  }
  // Neighbor outside  
  const outside = (dir) => { const list = editables(); return dir < 0 ? list[list.indexOf(cell(0, 0)) - 1] : list[list.indexOf(cell(nR - 1, nC - 1)) + 1] }
  switch (e.key) {
    case 'Tab': {
      e.preventDefault()
      let y = r, x = c + (e.shiftKey ? -1 : 1)
      if (x >= nC) { x = 0; y++ } else if (x < 0) { x = nC - 1; y-- }
      if (y < 0) return
      if (y >= nR) { commit(() => tblInsertRow(b, nR), { focus: [tblKey(b.id, nR, 0), 0] }); return } // Tab@end: new row
      const t = cell(y, x)
      if (t) setCaret(t, 'end')
      return
    }
    case 'Enter': {
      if (e.shiftKey) return // Break  
      e.preventDefault()
      if (r + 1 >= nR) { commit(() => tblInsertRow(b, nR), { focus: [tblKey(b.id, nR, c), 0] }); return }
      const t = cell(r + 1, c)
      if (t) setCaret(t, 'end')
      return
    }
    case 'ArrowUp': case 'ArrowDown': {
      if (e.shiftKey || e.altKey) return
      const up = e.key === 'ArrowUp'
      if (!onEdgeLine(el, up ? -1 : 1)) return
      const t = up ? (r > 0 ? cell(r - 1, c) : outside(-1)) : (r < nR - 1 ? cell(r + 1, c) : outside(1))
      if (!t) return
      e.preventDefault()
      const cr = caretRect()
      focusAtX(t, cr ? cr.left : null, up)
      return
    }
    case 'ArrowLeft': case 'ArrowRight': return arrowLR(e, el)
    case 'Escape': e.preventDefault(); selectBlocks([b.id]); return
  }
}
defineBlock('table', {
  fields: ['rows', 'hrow', 'hcol', 'bg', 'colW'],
  init(b) { b.rows = [['', ''], ['', ''], ['', '']] },
  normalize(b, out) {
    const src = (Array.isArray(b.rows) ? b.rows : []).filter(Array.isArray).slice(0, TBL_MAX_ROWS)
    const n = Math.max(1, Math.min(TBL_MAX_COLS, src.reduce((m, r) => Math.max(m, r.length), 0)))
    if (!src.length) src.push([])
    out.rows = src.map((r) => Array.from({ length: n }, (_, c) => sanitizeInline(r[c] == null || typeof r[c] === 'object' ? '' : String(r[c]))))
    const bg = Array.isArray(b.bg) ? out.rows.map((r, y) => r.map((_, x) => validColor(Array.isArray(b.bg[y]) ? b.bg[y][x] : '') || '')) : null
    if (bg && bg.some((r) => r.some(Boolean))) out.bg = bg; else delete out.bg
    if (b.hrow) out.hrow = true; else delete out.hrow
    if (b.hcol) out.hcol = true; else delete out.hcol
    const cw = Array.isArray(b.colW) ? out.rows[0].map((_, x) => { const v = Math.round(Number(b.colW[x])); return v >= TBL_MIN_W ? Math.min(TBL_MAX_W, v) : null }) : null
    if (cw && cw.some(Boolean)) out.colW = cw; else delete out.colW
  },
  render(b, el, { edit, text }) {
    const width = (x) => { const w = b.colW && b.colW[x]; return w ? `width:${w}px;min-width:${w}px;max-width:${w}px` : '' }
    const paint = (y, x) => { const col = b.bg && b.bg[y] && b.bg[y][x]; return [col ? (col.endsWith('_bg') ? `background:var(--b-${col.slice(0, -3)})` : `color:var(--t-${col})`) : '', width(x)].filter(Boolean).join(';') || null }
    const table = h('table', { class: 'tbl' }, h('tbody', null, b.rows.map((row, y) => h('tr', null, row.map((html, x) =>
      h((b.hrow && y === 0) || (b.hcol && x === 0) ? 'th' : 'td', { style: paint(y, x), dataset: { r: y, c: x } }, text(html, tblKey(b.id, y, x), '')))))))
    const wrap = h('div', { class: 'tbl-wrap', 'data-norubber': '' }, h('div', { class: 'tbl-scroll' }, table))
    if (edit) tblControls(b, wrap, table)
    el.append(h('div', { class: 'body' }, wrap))
  },
  sync(b, key, el) {
    const parts = key.split(':'), row = b.rows[+parts[2]]
    if (parts[1] !== 'c' || !row || !(+parts[3] < row.length)) return
    if (el.innerHTML === '<br>') el.innerHTML = ''
    row[+parts[3]] = sanitizeInline(el.innerHTML)
  },
  keydown: tblKeydown,
  plain: (b) => b.rows.map((r) => r.map(htmlToText).join(' ')).join(' '),
  md(b) { // GFM pipes; no-header → blank header(strip on paste)
    const cell = (html) => inlineMd(html).replace(/\|/g, '\\|').replace(/\s*\n/g, '<br>')
    const line = (r) => `| ${r.map(cell).join(' | ')} |`
    const n = b.rows[0].length
    return [b.hrow ? line(b.rows[0]) : `| ${Array(n).fill(' ').join(' | ')} |`, `| ${Array(n).fill('---').join(' | ')} |`, ...(b.hrow ? b.rows.slice(1) : b.rows).map(line)].join('\n')
  },
  html: (b) => `<table>${b.rows.map((row, y) => `<tr>${row.map((c, x) => { const t = (b.hrow && y === 0) || (b.hcol && x === 0) ? 'th' : 'td'; return `<${t}>${c}</${t}>` }).join('')}</tr>`).join('')}</table>`,
  menu: (b) => tblOptionItems(b.id),
  slash: [{ t: 'table', label: tt('Table'), hint: tt('Simple table (free rows and columns)'), icon: '▦', kw: 'table simple grid Table simple row column', make: () => newBlock('table') }],
})
/** Multi-line blocks in Markdown paste: pipe tables, $$ block equations. From lines[i]: { block, last (last line no.) }. */
function mdSpecialAt(lines, i) {
  const line = lines[i].trim()
  const ind = Math.floor(lines[i].match(/^\s*/)[0].replace(/\t/g, '  ').length / 2)
  const done = (block, last) => { setIndent(block, ind); return { block, last } }
  if (line.startsWith('$$')) {
    const one = line.match(/^\$\$(.+)\$\$$/)
    if (one) return one[1].trim() ? done(newBlock('equation', { tex: one[1].trim() }), i) : null
    const body = [line.slice(2)]
    let j = i + 1
    while (j < lines.length && !lines[j].trim().endsWith('$$')) body.push(lines[j++])
    if (j >= lines.length) return null
    body.push(lines[j].trim().slice(0, -2))
    return done(newBlock('equation', { tex: body.join('\n').trim() }), j)
  }
  const sep = lines[i + 1]
  if (!line.includes('|') || sep == null || !/^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(sep) || !(sep.includes('|') || line.startsWith('|'))) return null
  const cells = (s) => s.trim().replace(/^\|/, '').replace(/(^|[^\\])\|$/, '$1').split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'))
  const toHtml = (c) => mdInline(c.replace(/<br\s*\/?>/gi, '\n')).replace(/\n/g, '<br>')
  const head = cells(line), rows = []
  let j = i + 2
  while (j < lines.length && lines[j].trim() && lines[j].includes('|')) rows.push(cells(lines[j++]))
  const hasHead = head.some(Boolean)
  const all = [...(hasHead ? [head] : []), ...rows]
  if (!all.length) return null
  const b = newBlock('table', { rows: all.map((r) => r.map(toHtml)) })
  if (hasHead) b.hrow = true
  return done(normalizeBlock(b, b.id), j - 1)
}

