// ---- Columns (2–5 columns) ------------------------------------------------------------------
// Model and structure rules: see "Fixing column structure" above. Column markers are boxes (.col) on screen, not block lines.
function makeColumns(n) {
  const out = [newBlock('columns')]
  for (let k = 0; k < n; k++) out.push(newBlock('column', { indent: 1 }), newBlock('p', { indent: 2 }))
  return out
}
/** Drag gap between columns to change width ratio (w) of both columns. */
function onColResize(e) {
  if (e.button !== 0 || S.mode !== 'edit') return
  const rz = e.currentTarget, ea = rz.previousElementSibling, eb = rz.nextElementSibling
  const a = blockById(ea.dataset.col), b = blockById(eb.dataset.col)
  if (!a || !b) return
  e.preventDefault()
  const wa = ea.getBoundingClientRect().width, wb = eb.getBoundingClientRect().width, total = (a.w || 1) + (b.w || 1), x0 = e.clientX
  let na = a.w || 1, nb = b.w || 1
  document.body.classList.add('col-resizing')
  hideGutter()
  const move = (ev) => {
    const d = Math.max(Math.min(0, 60 - wa), Math.min(Math.max(0, wb - 60), ev.clientX - x0))
    na = total * (wa + d) / (wa + wb)
    nb = total - na
    ea.style.flex = `${na} 1 0`
    eb.style.flex = `${nb} 1 0`
  }
  const up = () => {
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', up)
    window.removeEventListener('pointercancel', up)
    document.body.classList.remove('col-resizing')
    const round = (v) => Math.round(v * 1000) / 1000
    if (Math.abs(na - (a.w || 1)) > 0.004) commit(() => { a.w = round(na); b.w = round(nb) })
  }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', up)
  window.addEventListener('pointercancel', up)
}
/** Drop→cols. t.side:new cols beside block. t.cols:add col (before t.before, else end)     */
/** Inside commit: make a new column from the dragged block (moved). rest = the remainder without the moved block.
 *  t.side = the new multi-column pair beside that block (t.left puts the dragged block in the left column), t.cols = in that pair, before t.before's column (at the end if none). */
function spliceNewColumn(blocks, moved, rest, t) {
  const m0 = indentOf(moved[0])
  const col = (ind) => newBlock('column', { indent: ind })
  const i = rest.findIndex((b) => b.id === (t.side || t.cols))
  if (i < 0) return
  const d = indentOf(rest[i]), end = subtreeEnd(rest, i)
  for (const m of moved) setIndent(m, indentOf(m) - m0 + d + 2)
  if (t.side) {
    const box = newBlock('columns'), here = rest.slice(i, end)
    setIndent(box, d)
    for (const x of here) setIndent(x, indentOf(x) + 2)
    const stay = [col(d + 1), ...here], come = [col(d + 1), ...moved]
    blocks.splice(0, blocks.length, ...rest.slice(0, i), box, ...(t.left ? [...come, ...stay] : [...stay, ...come]), ...rest.slice(end))
  } else {
    let at = t.before ? rest.findIndex((b) => b.id === t.before) : -1
    if (at < 0) at = end
    blocks.splice(0, blocks.length, ...rest.slice(0, at), col(d + 1), ...moved, ...rest.slice(at))
  }
}
defineBlock('columns', {
  container: true,
  render(b, el) { el.append(h('div', { class: 'cols' })) },
  /** Per column: box+draw blocks inside     */
  renderKids(b, el, blocks, i, end, edit, live = false) {
    const wrap = el.firstChild
    while (i < end) {
      const c = blocks[i], stop = Math.min(end, subtreeEnd(blocks, i))
      if (c.type === 'column') {
        if (wrap.children.length) wrap.append(h('div', { class: 'col-rz', 'data-norubber': '', title: edit ? tt('Drag to resize columns') : null, onpointerdown: edit ? onColResize : null }))
        const box = h('div', { class: 'col', dataset: { col: c.id }, style: `flex:${c.w || 1} 1 0` })
        wrap.append(box)
        renderRange(box, blocks, i + 1, stop, indentOf(c) + 1, edit, live)
      }
      i = stop
    }
  },
  slash: [2, 3, 4, 5].map((n) => ({ t: 'cols' + n, label: tt('{n} columns', { n }), hint: tt('Lay out blocks side by side in {n} columns', { n }), icon: '▯'.repeat(Math.min(n, 3)), kw: `columns column ${n} Multi-column columns side-by-side column`, make: () => makeColumns(n) })),
})
defineBlock('column', {
  fields: ['w'],
  normalize(b, out) { const w = Number(b.w); if (w > 0 && Number.isFinite(w) && w !== 1) out.w = Math.round(w * 1000) / 1000; else delete out.w },
  render() { /* Cols draw  */ },
})

