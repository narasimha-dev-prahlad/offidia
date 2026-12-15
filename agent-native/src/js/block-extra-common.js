// ===================================================================
// E4. Extra blocks (registered via defineBlock): toggle heading, simple table, columns, table of contents, breadcrumb, equation
// ===================================================================
// To add a new block type, add one defineBlock('type', { … }) in this section (registry notes in A "Block type registry").
// ---- Shared helpers ----------------------------------------------------------------
/** Put caret in first edit area of block (first cell for tables). false if none. */
function focusBlock(id, offset = 'end') {
  const el = editableEl(id) || $$('[data-edit]', ui.page).find((x) => x.dataset.edit.startsWith(id + ':'))
  if (!el || !el.isContentEditable) return false
  setCaret(el, offset)
  return true
}
/** Run registry item chosen in slash menu. make: empty line replaces in place, with text inserts below. convert: replaces that block. */
function runSlashItem(it, b, el, empty) {
  if (it.run) { it.run(b, el); return }
  if (it.convert) {
    let id = b.id
    commit(() => {
      syncEditable(el)
      if (empty) it.convert(b)
      else { const nb = insertAfter(b.id, newBlock('p')); it.convert(nb); id = nb.id }
    })
    focusBlock(id)
    return
  }
  const made = [].concat(it.make(b))
  commit(() => {
    syncEditable(el)
    const blocks = curPage().blocks, i = blockIndex(b.id), ind = indentOf(b)
    for (const m of made) setIndent(m, indentOf(m) + ind)
    if (empty) blocks.splice(i, 1, ...made); else blocks.splice(subtreeEnd(blocks, i), 0, ...made)
  })
  if (it.after) it.after(made)
  else for (const m of made) if (focusBlock(m.id)) break
}
/** Items added to block menu (⋮⋮): heading toggle switch, registered block menu(b). */
function blockMenuExtras(b) {
  const out = []
  if (isHeading(b.type)) {
    out.push({ label: b.toggle ? tt('Remove toggle') : tt('Turn into toggle heading'), icon: '▶', hint: tt('Heading that can be collapsed'), action: () => {
      const cur = blockById(b.id)
      if (cur) commit(() => { if (cur.toggle) { delete cur.toggle; delete cur.open } else { cur.toggle = true; cur.open = true } })
      focusSink()
    } })
  }
  const def = BLOCK_DEFS[b.type]
  if (def && def.menu) out.push(...def.menu(b))
  return out
}
/** Live blocks (TOC · breadcrumb) redraw only their line when document changes. Untouched if sig(b) unchanged. */
let liveFrame = 0
function refreshLive() {
  cancelAnimationFrame(liveFrame)
  liveFrame = requestAnimationFrame(() => {
    const p = curPage()
    if (!ui.blocks || !p || p.db) return
    for (const row of blockRows()) {
      const def = BLOCK_DEFS[row.dataset.type]
      if (!def || !def.live) continue
      const b = blockById(row.dataset.id)
      if (b && row.dataset.sig !== def.sig(b)) refreshRow(b)
    }
  })
}
/** Scroll block into view and highlight briefly. Expands if inside closed toggle. */
function scrollToBlock(id) {
  const blocks = curPage().blocks, i = blockIndex(id)
  if (i < 0) return
  const closed = []
  for (let j = i - 1, ind = indentOf(blocks[i]); j >= 0 && ind > 0; j--) {
    const x = blocks[j]
    if (indentOf(x) >= ind) continue
    ind = indentOf(x)
    if (isToggle(x) && !x.open) closed.push(x)
  }
  if (closed.length) {
    const open = () => { for (const x of closed) x.open = true }
    if (S.mode === 'edit' && !pageLocked()) commit(open); else { open(); renderBlocks() } // View mode · locked page: screen state only
  }
  const row = rowEl(id)
  if (!row) return
  row.scrollIntoView({ block: 'start', behavior: moOn() ? 'smooth' : 'instant' })
  row.classList.add('flash')
  setTimeout(() => row.classList.remove('flash'), 1400)
}
function bindBlockEvents() {
  changeHooks.push(refreshLive)
  // Clicking inline equation opens editor
  ui.page.addEventListener('click', (e) => {
    const m = S.mode === 'edit' && !pageLocked() && e.target.closest ? e.target.closest('.imath') : null
    if (m && editableOf(m)) { e.preventDefault(); editInlineMath(m) }
  })
  // Equation edit popover: outside click applies and closes (after caret at clicked spot is set)
  document.addEventListener('mousedown', (e) => { if (texPop && !texPop.el.contains(e.target)) setTimeout(() => closeTexPop(true), 0) }, true)
  window.addEventListener('hashchange', () => closeTexPop(false))
}

// ---- Fixing column structure ----------------------------------------------------------
// Columns expressed by indenting over flat block list:
//   columns (indent d) → column (d+1, width ratio w) → that column blocks (d+2 and deeper) → column (d+1) → …
// Deleting/moving blocks can break this shape, so fix right after every structure-changing commit and on document load:
// Empty columns deleted, single remaining column unrolls columns, stray column markers outside columns removed.
function tidyColumns(blocks) {
  if (!blocks.some((b) => b.type === 'columns' || b.type === 'column')) return
  for (let guard = 0; guard < 200 && tidyColumnsPass(blocks); guard++) { /* Until nothing left to fix */ }
}
function tidyColumnsPass(blocks) {
  const parentOf = (i) => { const ind = indentOf(blocks[i]); for (let j = i - 1; j >= 0; j--) if (indentOf(blocks[j]) < ind) return blocks[j]; return null }
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i], d = indentOf(b)
    if (b.type === 'column') {
      const up = parentOf(i)
      if (up && up.type === 'columns' && indentOf(up) === d - 1) continue
      // Stray column outside columns: erase marker, raise contents to columns depth
      const end = subtreeEnd(blocks, i), cut = d >= 1 ? 2 : 1
      for (let j = i + 1; j < end; j++) setIndent(blocks[j], indentOf(blocks[j]) - cut)
      blocks.splice(i, 1)
      return true
    }
    if (b.type !== 'columns') continue
    if (d > 6) { const end = subtreeEnd(blocks, i); for (let j = i; j < end; j++) setIndent(blocks[j], indentOf(blocks[j]) - (d - 6)); return true } // Fit within indent limit (8)
    const end = subtreeEnd(blocks, i), cols = []
    let cur = null
    for (let j = i + 1; j < end; j++) {
      const x = blocks[j], ix = indentOf(x)
      if (x.type === 'column' && ix === d + 1) { cur = { j, n: 0 }; cols.push(cur); continue }
      if (!cur) { const c = newBlock('column'); setIndent(c, d + 1); blocks.splice(j, 0, c); return true } // Blocks outside columns wrapped in new column
      if (ix < d + 2) setIndent(x, d + 2)
      cur.n++
    }
    const empty = cols.filter((c) => !c.n)
    if (empty.length) { for (const c of empty.reverse()) blocks.splice(c.j, 1); return true }
    if (cols.length < 2) { // One or fewer columns: unroll columns, leave contents in place
      for (let j = i + 1; j < end; j++) setIndent(blocks[j], indentOf(blocks[j]) - 2)
      if (cols.length) blocks.splice(cols[0].j, 1)
      blocks.splice(i, 1)
      return true
    }
  }
  return false
}
/** Export use: strip column shells, flatten inner blocks top-to-bottom (original untouched). */
function flattenBoxes(list) {
  if (!list.some((b) => b.type === 'columns' || b.type === 'column')) return list
  const out = [], open = [] // open: indent of shells wrapping current block
  for (const b of list) {
    const ind = indentOf(b)
    while (open.length && ind <= open[open.length - 1]) open.pop()
    if (b.type === 'columns' || b.type === 'column') { open.push(ind); continue }
    out.push(open.length ? { ...b, indent: Math.max(0, ind - open.length) } : b)
  }
  return out
}

// ---- Toggle headings -------------------------------------------------------------------
// Heading blocks (h1–h3) with toggle:true. Fold/unfold and child handling share toggle-list code (isToggle).
for (const n of [1, 2, 3]) {
  MORE_SLASH.push({ t: 'th' + n, label: tt('Toggle heading {n}', { n }), hint: tt('Heading that can be collapsed'), icon: '▸H' + n, kw: `toggle heading h${n} Toggle title heading collapse`,
    convert: (b) => { convertBlock(b, 'h' + n); b.toggle = true; b.open = true } })
}

