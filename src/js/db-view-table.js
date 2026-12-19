// ---- Table ----------------------------------------------------------------------
const colW = (view, p) => view.widths[p.id] || (p.type === 'title' ? 260 : 170)
let resizedAt = 0
function tableView(dbp, view, rows, edit) {
  const props = visibleProps(dbp, view)
  const wrap = h('div', { class: 'db-body db-table' })
  if (props.some((p) => view.wrapCols?.includes(p.id))) wrap.classList.add('has-wrap')
  const head = h('div', { class: 'db-tr db-thead' }, h('div', { class: 'db-gut' }))
  for (const p of props) {
    const th = h('div', { class: 'db-th', style: `width:${colW(view, p)}px`, dataset: { prop: p.id }, title: edit ? tt('Click to edit property') : p.name,
      onclick: (e) => { if (edit && Date.now() - resizedAt > 300 && !(e.target.closest && e.target.closest('.rz'))) openPropMenu(dbp.id, p.id, e.currentTarget, view.id) } },
    h('span', { class: 'pi' }, typeIcon(p.type)), h('span', { class: 'pn' }, p.name))
    if (edit) th.append(h('div', { class: 'rz', onpointerdown: (e) => startResize(e, dbp.id, view.id, p.id, th) }))
    if (edit) bindColDrag(th, dbp.id, view.id, p.id)
    head.append(th)
  }
  wrap.append(head)
  const mkRow = (r) => {
    // Left spacer cell (empty gutter); the drag handle is a separate cell appended last, at the row's far right
    const tr = h('div', { class: 'db-tr', dataset: { row: r.id } }, h('div', { class: 'db-gut' }))
    for (const p of props) {
      const td = h('div', { class: 'db-td' + (p.type === 'title' ? ' title' : '') + (edit && editableProp(p) ? ' ed' : '') + (view.wrapCols?.includes(p.id) ? ' wrapped' : '') + ' t-' + p.type, style: `width:${colW(view, p)}px` }, renderValue(r, p))
      if (p.type === 'title') td.append(h('button', { class: 'db-open', title: tt('Open as note'), onclick: (e) => { e.stopPropagation(); openRow(r.id, e.currentTarget) } }, tt('Open')))
      bindValueCell(td, dbp.id, r.id, p.id)
      tr.append(td)
    }
    if (edit) tr.append(h('div', { class: 'db-rh', title: tt('Drag to move\nClick to open menu'), onpointerdown: (e) => onRowHandle(e, dbp.id, view.id, r.id, tr) }, '⋮⋮'))
    return tr
  }
  const grouped = groupedBody(dbp, view, rows, edit, wrap, mkRow, { foot: (rs) => hasCalc(view) && calcRow(dbp, view, props, rs, edit, 'grp') })
  if (!rows.length) wrap.append(h('div', { class: 'db-empty' }, dbRows(dbp).length ? tt('No matching rows') : tt('No rows')))
  if (hasCalc(view)) wrap.append(calcRow(dbp, view, props, rows, edit))
  const lastFrozen = orderedProps(dbp, view).findIndex((p) => p.id === view.freezeCol)
  const pinned = new Set(Array.isArray(view.pinnedCols) ? view.pinnedCols : [])
  if (lastFrozen >= 0) for (const p of orderedProps(dbp, view).slice(0, lastFrozen + 1)) pinned.add(p.id)
  if (pinned.size) {
    let left = 0
    const pinIdx = []
    for (let i = 0; i < props.length; i++) {
      if (!pinned.has(props[i].id)) continue
      pinIdx.push([i, left])
      left += colW(view, props[i])
    }
    for (const tr of wrap.querySelectorAll('.db-tr')) {
      const cells = Array.from(tr.children).filter((el) => el.matches('.db-td, .db-th, .db-tf'))
      for (const [index, offset] of pinIdx) {
        const cell = cells[index]
        if (!cell) continue
        cell.classList.add('frozen')
        cell.style.setProperty('--freeze-left', offset + 'px')
      }
    }
  }
  const title = props.find((p) => p.type === 'title')
  const titleHead = title && Array.from(head.children).find((th) => th.dataset.prop === title.id)
  if (titleHead) {
    let clip = 0
    const alignOpen = () => {
      const cell = titleHead.getBoundingClientRect()
      const right = wrap.getBoundingClientRect().left + wrap.clientWidth
      const next = right - cell.left >= 60 ? Math.max(0, Math.ceil(cell.right - right)) : 0
      if (next === clip) return
      clip = next
      wrap.style.setProperty('--db-title-clip', `${clip}px`)
    }
    wrap.addEventListener('scroll', alignOpen, { passive: true })
    onSized(wrap, alignOpen)
    onSized(head, alignOpen)
  }
  return wrap
}
function startResize(e, dbId, viewId, propId, th) {
  if (e.button !== 0) return
  if (viewLocked(dbId, viewId)) return
  e.preventDefault(); e.stopPropagation()
  const x0 = e.clientX, w0 = th.offsetWidth, root = th.closest('.db-table')
  const cells = root.querySelectorAll(`:is(.db-th, .db-td, .db-tf)[data-prop="${CSS.escape(propId)}"]`)
  const pid = e.pointerId
  const mine = (ev) => pid === undefined || !ev.pointerId || ev.pointerId === pid // A second touch must not hijack/commit/cancel this resize (synthetic events without pointerId pass)
  let w = w0
  const move = (ev) => { if (!mine(ev)) return; w = Math.max(60, Math.min(800, w0 + ev.clientX - x0)); for (const c of cells) c.style.width = w + 'px' }
  const cleanup = () => {
    window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', cancel); window.removeEventListener('blur', cancel); window.removeEventListener('lostpointercapture', lost)
    document.body.classList.remove('db-resizing')
  }
  const up = (ev) => {
    if (!mine(ev)) return
    cleanup()
    resizedAt = Date.now()
    if (w !== w0) dbCommit(() => { const v = viewOf(dbId, viewId); if (v) v.widths[propId] = Math.round(w) })
  }
  const cancel = (ev) => { if (ev && !mine(ev)) return; cleanup(); resizedAt = Date.now(); for (const c of cells) c.style.width = w0 + 'px' } // Scroll/blur took the gesture: restore widths, commit nothing
  const lost = (ev) => { if (!mine(ev)) return; cancel() }
  document.body.classList.add('db-resizing')
  window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', cancel); window.addEventListener('blur', cancel); window.addEventListener('lostpointercapture', lost)
}

