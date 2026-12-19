// ---- Column order (per view) ----------------------------------------------------------------
/** Properties in the view's order (array of property ids). Properties missing from order (added later) follow in DB order. */
function orderedProps(dbp, view) {
  const all = dbp.db.props, o = view && Array.isArray(view.order) ? view.order : null
  if (!o || !o.length) return all
  const pos = new Map(o.map((id, i) => [id, i]))
  return [...all.filter((p) => pos.has(p.id)).sort((a, b) => pos.get(a.id) - pos.get(b.id)), ...all.filter((p) => !pos.has(p.id))]
}
/** Move a property before/after ref in this view (called inside a commit). */
function moveCol(dbId, viewId, propId, refId, after) {
  const d = dbPageOf(dbId), v = viewOf(dbId, viewId)
  if (!d || !v || propId === refId || viewLocked(dbId, viewId)) return
  const ids = orderedProps(d, v).map((p) => p.id).filter((id) => id !== propId)
  const i = ids.indexOf(refId)
  if (i < 0) return
  ids.splice(after ? i + 1 : i, 0, propId)
  v.order = ids
}
/** When a property is inserted into a view with a custom order: place it next to the reference property. */
function orderInsert(dbId, viewId, propId, refId, after) {
  const v = viewId && viewOf(dbId, viewId)
  if (v && Array.isArray(v.order) && v.order.length) moveCol(dbId, viewId, propId, refId, !!after)
}
function normalizeViewExtras(out, ids) {
  if (Array.isArray(out.wrapCols)) out.wrapCols = [...new Set(out.wrapCols.filter((id) => ids.has(id)))]
  if (!Array.isArray(out.wrapCols) || !out.wrapCols.length) delete out.wrapCols
  if (Array.isArray(out.pinnedCols)) out.pinnedCols = [...new Set(out.pinnedCols.filter((id) => ids.has(id)))]
  if (!Array.isArray(out.pinnedCols) || !out.pinnedCols.length) delete out.pinnedCols
  if (out.rowChecks !== true) delete out.rowChecks // Absent = row checkbox column hidden; shown only when turned on from the table ... menu
  delete out.statusChecks
  if (!ids.has(out.freezeCol)) delete out.freezeCol
  if (Array.isArray(out.order)) { const seen = new Set(); out.order = out.order.filter((x) => ids.has(x) && !seen.has(x) && seen.add(x)) }
  if (!Array.isArray(out.order) || !out.order.length) delete out.order
  if (out.open !== 'center' && out.open !== 'full') delete out.open // Default is the side pane
}
/** Drag the table header to change column order */
function bindColDrag(th, dbId, viewId, propId) {
  th.addEventListener('pointerdown', (e) => {
    if (viewLocked(dbId, viewId)) return
    if (e.target.closest && e.target.closest('.rz')) return // .rz own pointerdown starts resize
    const r = th.getBoundingClientRect()
    if (e.clientX >= r.right - 32) { startResize(e, dbId, viewId, propId, th); return } // 32px edge strip left of .rz: resize, never reorder (header center/text still drags to reorder)
    const table = th.closest('.db-table')
    dbDrag(e, {
      ghost: () => { const d = dbPageOf(dbId), p = d && propById(d, propId); return p ? p.name : '' },
      locate: (x, y, line) => {
        const ths = Array.from(table.querySelectorAll('.db-thead .db-th[data-prop]'))
        if (!ths.length || !table.isConnected) { line.hidden = true; return null } // Table re-rendered mid-drag: captured table is detached, drop nothing
        const tb0 = table.getBoundingClientRect()
        const frozen = ths.filter((t) => t.classList.contains('frozen')).map((t) => [t, t.getBoundingClientRect()]).sort((a, b) => a[1].left - b[1].left)
        const stack = []
        let stackRight = -Infinity
        for (const [t, b] of frozen) {
          if (!stack.length && b.left - tb0.left > 64) break // Pinned column still in flow (not stuck at left edge): no stack, it stays a normal target
          if (stack.length && b.left > stackRight + 1) break
          stack.push(t); stackRight = Math.max(stackRight, b.right)
        }
        let pool = stack.length && x < stackRight ? stack : ths.filter((t) => !stack.includes(t))
        if (!pool.length) pool = ths
        let ref = pool[pool.length - 1], after = true
        for (const t of pool) { const b = t.getBoundingClientRect(); if (x < b.left + b.width / 2) { ref = t; after = false; break } }
        if (!after && stack.length && !stack.includes(ref) && ref.getBoundingClientRect().left < stackRight) { ref = stack[stack.length - 1]; after = true } // Target hides under the frozen stack: line + drop go at the stack's right edge
        const b = ref.getBoundingClientRect(), tb = table.getBoundingClientRect()
        line.hidden = false
        Object.assign(line.style, { left: Math.round((after ? b.right : b.left) - 2) + 'px', top: b.top + 'px', width: '3px', height: Math.max(b.height, Math.min(tb.bottom, innerHeight) - b.top) + 'px' })
        return { ref: ref.dataset.prop, after }
      },
      drop: (t) => { resizedAt = Date.now(); if (t.ref !== propId) dbCommit(() => moveCol(dbId, viewId, propId, t.ref, t.after)) },
    })
  })
}
/** The "property display" row in view settings: drag the ⋮⋮ handle to reorder (popover stays open) */
function propOrderRow(label, dbId, viewId, propId) {
  label.dataset.prop = propId
  const grip = h('span', { class: 'grip', title: tt('Drag to reorder') }, '⋮⋮')
  grip.addEventListener('click', (e) => e.preventDefault())
  grip.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return
    e.preventDefault(); e.stopPropagation()
    const pid = e.pointerId
    const box = label.parentNode
    let target = null
    const clear = () => { for (const r of box.querySelectorAll('.ptog')) r.classList.remove('drop-before', 'drop-after') }
    const move = (ev) => {
      if (ev.pointerId !== pid) return
      clear(); target = null
      const rows = Array.from(box.querySelectorAll('.ptog'))
      let ref = rows[rows.length - 1], after = true
      for (const r of rows) { const b = r.getBoundingClientRect(); if (ev.clientY < b.top + b.height / 2) { ref = r; after = false; break } }
      if (!ref || ref === label) return
      ref.classList.add(after ? 'drop-after' : 'drop-before')
      target = { ref: ref.dataset.prop, after }
    }
    const cleanup = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', cancel); label.classList.remove('dragging'); clear() }
    const up = (ev) => { if (ev.pointerId !== pid) return; cleanup(); if (target) popCommit(() => moveCol(dbId, viewId, propId, target.ref, target.after)) }
    const cancel = (ev) => { if (ev.pointerId !== pid) return; target = null; cleanup() } // Touch cancel never commits a stale drop target
    label.classList.add('dragging')
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', cancel)
  })
  label.prepend(grip)
  return label
}

