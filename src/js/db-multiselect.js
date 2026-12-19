// ---- Selecting multiple rows and bulk actions ----------------------------------------------------------
// Selection is screen state (not stored in the document). Only rows of one DB are selected at a time.
const DBSEL = { db: '', lk: '', ids: new Set(), anchor: null }
const ROW_EL = '.db-tr[data-row], .db-card[data-row], .db-gcard[data-row], .db-li[data-row], .ev[data-row], .tl-row[data-row]'
let selBar = null, selBarSlot = null, selBarQueued = false
function animateRowCheck(check) {
  if (!moOn()) return
  for (const animation of check.getAnimations()) if (animation.id === 'row-check') animation.cancel()
  const animation = moPop(check)
  if (animation) animation.id = 'row-check'
}
/** After drawing the view body: add a checkbox column to the table and paint the selected rows. */
function decorateDbBody(body, dbp, view, edit) {
  if (edit && view.rowChecks && body.classList.contains('db-table')) {
    body.classList.add('selable')
    const head = body.querySelector('.db-thead')
    if (head) {
      const all = h('input', { type: 'checkbox', title: tt('Select all'), 'aria-label': tt('Select all') })
      all.addEventListener('click', (e) => {
        e.stopPropagation()
        const ids = Array.from(body.querySelectorAll('.db-tr[data-row]')).map((r) => r.dataset.row)
        if (DBSEL.db !== dbp.id) { DBSEL.db = dbp.id; DBSEL.ids.clear() }
        DBSEL.lk = body.closest('.db').dataset.lk || ''
        const every = ids.length && ids.every((id) => DBSEL.ids.has(id))
        for (const id of ids) { if (every) DBSEL.ids.delete(id); else DBSEL.ids.add(id) }
        DBSEL.anchor = null
        paintAllRowSel()
        animateRowCheck(all)
      })
      head.prepend(h('div', { class: 'db-gut db-ck' }, all))
    }
    for (const tr of body.querySelectorAll('.db-tr[data-row]')) {
      const ck = h('input', { type: 'checkbox', title: tt('Select (Shift+click: range)'), 'aria-label': tt('Select row') })
      ck.addEventListener('click', (e) => {
        e.stopPropagation()
        toggleRowSel(tr, tr.dataset.row, e.shiftKey)
        animateRowCheck(ck)
      })
      tr.prepend(h('div', { class: 'db-gut db-ck' }, ck))
    }
    for (const tr of body.querySelectorAll('.db-tr.db-calc')) tr.prepend(h('div', { class: 'db-gut db-ck' })) // The totals row gets the same number of cells
  }
  paintRowSel(body, dbp.id)
  queueSelBar()
  return body
}
function paintRowSel(body, dbId) {
  const mine = DBSEL.db === dbId && S.mode === 'edit'
  let n = 0, total = 0
  for (const el of body.querySelectorAll(ROW_EL)) {
    const on = mine && DBSEL.ids.has(el.dataset.row)
    el.classList.toggle('sel', on)
    if (el.classList.contains('db-tr')) { total++; if (on) n++; const ck = el.querySelector(':scope > .db-ck input'); if (ck) ck.checked = on }
  }
  const all = body.querySelector('.db-thead .db-ck input')
  if (all) { all.checked = total > 0 && n === total; all.indeterminate = n > 0 && n < total }
  body.classList.toggle('has-sel', mine && DBSEL.ids.size > 0)
}
function paintAllRowSel() {
  for (const root of document.querySelectorAll('.db')) { const b = root.querySelector(':scope > .db-body'); if (b) paintRowSel(b, root.dataset.db) }
  updateSelBar()
}
function queueSelBar() {
  if (selBarQueued) return
  selBarQueued = true
  queueMicrotask(() => { selBarQueued = false; updateSelBar() })
}
function toggleRowSel(el, rowId, range) {
  const root = el.closest('.db')
  if (!root || S.mode !== 'edit') return
  if (DBSEL.db !== root.dataset.db) { DBSEL.db = root.dataset.db; DBSEL.ids.clear(); DBSEL.anchor = null }
  DBSEL.lk = root.dataset.lk || ''
  const order = [...new Set(Array.from(root.querySelectorAll(ROW_EL)).map((x) => x.dataset.row))]
  const a = range && DBSEL.anchor ? order.indexOf(DBSEL.anchor) : -1, b = order.indexOf(rowId)
  if (a >= 0 && b >= 0) { for (let i = Math.min(a, b); i <= Math.max(a, b); i++) DBSEL.ids.add(order[i]) }
  else { if (DBSEL.ids.has(rowId)) DBSEL.ids.delete(rowId); else DBSEL.ids.add(rowId); DBSEL.anchor = rowId }
  paintAllRowSel()
}
function clearRowSel() {
  if (!DBSEL.ids.size) return false
  DBSEL.ids.clear(); DBSEL.anchor = null
  paintAllRowSel()
  return true
}
const selRows = () => S.doc.pages.filter((p) => DBSEL.ids.has(p.id)) // Document order
/** Floating action bar: N selected . edit property . duplicate . delete . clear selection */
function updateSelBar() {
  for (const id of [...DBSEL.ids]) if (!pageById(id)) DBSEL.ids.delete(id)
  const root = DBSEL.ids.size && S.mode === 'edit' && [...document.querySelectorAll(`.db[data-db="${CSS.escape(DBSEL.db)}"]`)]
    .find((el) => (el.dataset.lk || '') === DBSEL.lk)
  if (!root) {
    if (DBSEL.ids.size) { DBSEL.ids.clear(); DBSEL.anchor = null; for (const el of document.querySelectorAll('.db .sel')) el.classList.remove('sel') }
    if (selBar && !selBar.inert) {
      const slot = selBarSlot
      const animation = moDbChips(slot, selBar, false)
      const remove = () => {
        if (selBarSlot !== slot || !selBar.inert) return
        slot.remove()
        selBar = selBarSlot = null
      }
      if (animation) animation.addEventListener('finish', remove, { once: true })
      else remove()
    }
    return
  }
  if (!selBar) {
    const btn = (label, onclick, cls, title) => h('button', { class: cls || null, type: 'button', title: title || null, onmousedown: (e) => e.preventDefault(), onclick }, label)
    selBar = h('div', { class: 'db-selbar', role: 'toolbar', hidden: true, 'aria-label': tt('Selected rows') },
      h('span', { class: 'n' }),
      btn(tt('Edit property'), (e) => openBulkEdit(e.currentTarget)),
      btn(tt('Duplicate'), duplicateSelRows),
      btn(tt('Delete'), deleteSelRows, 'danger', 'Delete'),
      btn('✕', clearRowSel, 'x', tt('Deselect (Esc)')))
    selBarSlot = h('div', { class: 'db-selbar-slot', hidden: true }, selBar)
  }
  const count = tt('{n} selected', { n: DBSEL.ids.size })
  if (selBar.firstElementChild.textContent !== count) selBar.firstElementChild.textContent = count
  if (selBarSlot.parentElement !== root) root.insertBefore(selBarSlot, root.querySelector(':scope > .db-bar'))
  if (selBarSlot.hidden || selBar.inert) moDbChips(selBarSlot, selBar, true)
}
function deleteSelRows() {
  if (dbLockGuard(DBSEL.db)) return // Bulk actions obey the lock like single-row ones
  const doomed = new Set()
  let n = 0
  for (const id of DBSEL.ids) { if (id === S.doc.home) continue; n++; doomed.add(id); for (const p of pageDescendants(id)) doomed.add(p.id) }
  if (!n) return
  const picked = selRows().filter((p) => p.id !== S.doc.home).map((p) => p.id)
  DBSEL.ids.clear(); DBSEL.anchor = null
  closePop()
  trashRows(picked.reverse()) // To the trash (restored all at once by the notification's "Undo"). Insert from the last row so restore order matches.
}
function duplicateSelRows() {
  if (dbLockGuard(DBSEL.db)) return
  const srcs = selRows(), copies = []
  if (!srcs.length) return
  closePop()
  dbCommit(() => {
    const picked = new Set(srcs.map((p) => p.id))
    for (const src of srcs) {
      const d = dbPageOf(src.parent)
      if (d && subAncestors(d, src.id).some((id) => picked.has(id))) continue // Duplicated together with the chosen parent item
      const id = dupRowTree(src.id)
      if (id) copies.push(id)
    }
  })
  DBSEL.ids = new Set(copies); DBSEL.anchor = null
  paintAllRowSel()
}
/** Bulk property edit: pick a property, set a value, apply to every chosen row (one undo) */
function openBulkEdit(anchor) {
  if (dbLockGuard(DBSEL.db)) return
  const dbp = dbPageOf(DBSEL.db)
  if (!dbp) return
  const rect = anchor.getBoundingClientRect()
  closePop()
  openMenu(rect, [{ section: tt('Edit a property of {n} rows', { n: DBSEL.ids.size }) }, ...dbp.db.props.filter(editableProp).map((p) => (
    { label: p.name, icon: (DB_TYPES[p.type] || {}).icon, action: () => openBulkValue(p.id, rect) }))], { keyboard: true })
}
function openBulkValue(propId, rect) {
  const dbId = DBSEL.db
  const P = () => { const d = dbPageOf(dbId); return d && propById(d, propId) }
  if (P()?.type === 'relation') {
    const ids = [...DBSEL.ids]
    return openRelationPicker(dbId, ids, propId, { getBoundingClientRect: () => rect }, true)
  }
  const apply = (fn, keep = false) => {
    if (dbLockGuard(dbId)) { closePop(); return } // Re-check at apply time: the database may have been locked while picking
    commit(() => { const p = P(); if (p) for (const row of selRows()) fn(row, p) })
    if (keep) rebuildPop(); else closePop()
  }
  const textInput = (ph, done) => {
    const input = h('input', { type: 'text', class: 'pq', placeholder: ph })
    input.addEventListener('keydown', (e) => {
      if (e.isComposing || e.keyCode === 229) return
      if (e.key === 'Enter') { e.preventDefault(); done(input.value) }
    })
    return input
  }
  openPop({ getBoundingClientRect: () => rect }, () => {
    const p = P(), rows = selRows()
    if (!p || !rows.length) return null
    const box = h('div', { class: 'bpop' }, h('div', { class: 'sec' }, tt('{prop} — apply to {n} rows', { prop: p.name, n: rows.length })))
    if (OPTION_TYPES.has(p.type)) {
      const multi = p.type === 'multi_select'
      const has = (r, id) => { const v = propVal(r, p); return multi ? Array.isArray(v) && v.includes(id) : v === id }
      const put = (row, q, id, off) => {
        if (!multi) return setPropVal(row, q, id)
        const cur = Array.isArray(propVal(row, q)) ? propVal(row, q) : []
        setPropVal(row, q, off ? cur.filter((k) => k !== id) : cur.includes(id) ? cur : [...cur, id])
      }
      const list = h('div', { class: 'olist' })
      for (const o of p.options || []) {
        const n = rows.filter((r) => has(r, o.id)).length
        list.append(h('div', { class: 'oi', onmousedown: (e) => e.preventDefault(), onclick: () => apply((row, q) => put(row, q, o.id, multi && n === rows.length), multi) },
          pill(o, p.type === 'status'), n === rows.length ? h('span', { class: 'ck' }, svgIcon('check')) : n ? h('span', { class: 'ck faint' }, '–') : null))
      }
      box.append(list, textInput(tt('Type a new option name and press Enter'), (name) => { if (name.trim()) apply((row, q) => put(row, q, optionByName(q, name, true).id, false), multi) }))
    } else if (p.type === 'checkbox') {
      box.append(popBtn(tt('☑ Check'), () => apply((row, q) => setPropVal(row, q, true))), popBtn(tt('☐ Uncheck'), () => apply((row, q) => setPropVal(row, q, false))))
    } else if (p.type === 'date') {
      // Start only = one day, start and end = a period ('start/end'). To write the end, enter the end first, then pick the start (applied the moment the start is picked)
      const inp = h('input', { type: 'date', class: 'dq', 'aria-label': tt('Date (start)') }), end = h('input', { type: 'date', class: 'dq dq-end', 'aria-label': tt('End date (optional)'), title: tt('End date (optional) — pick it first to set a date range') })
      const put = () => { if (DATE_RE.test(inp.value)) apply((row, q) => setPropVal(row, q, inp.value + (end.value && end.value > inp.value ? '/' + end.value : ''))) }
      // Calendar pick applies at once; typed values apply on Enter (typing fires change per segment: year "0002" must not hit every row)
      inp.addEventListener('change', (e) => { if (!dtTyped(e)) put() })
      for (const x of [inp, end]) { x.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); put() } }); x.addEventListener('blur', () => put()) } // Blur applies too: a typed date is never silently dropped
      box.append(inp, h('label', { class: 'row to' }, h('span', { class: 'lb' }, tt('End (optional)')), end, popBtn(tt('Apply range'), put)), popBtn(tt('Today'), () => apply((row, q) => setPropVal(row, q, ymd(new Date())))))
    } else {
      box.append(textInput(tt('Type a value and press Enter'), (val) => apply((row, q) => setPropVal(row, q, q.type === 'title' ? val : fromText(q, val)))))
    }
    if (p.type !== 'checkbox') box.append(h('div', { class: 'acts' }, popBtn(tt('Clear value'), () => apply((row, q) => setPropVal(row, q, q.type === 'title' ? '' : null)))))
    return box
  }, { focus: '.pq, .dq' })
}
/** Row (card, list item, event) click: Ctrl/Cmd/Shift+click selects in edit mode, else opens */
function rowClick(e, rowId, el) {
  if (e.target.closest && e.target.closest('a,input')) return
  if (S.mode === 'edit' && (e.ctrlKey || e.metaKey || e.shiftKey)) { toggleRowSel(el, rowId, e.shiftKey); return }
  openRow(rowId, el)
}
/** Global keys (after all other handling): Esc -- clear row selection -> close open pane, Delete -- delete chosen rows. true when handled. */
function dbKeydown(e) {
  const t = e.target
  const typing = !!t && t !== sink && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName || ''))
  if (e.key === 'Escape') {
    if (clearRowSel()) { e.preventDefault(); return true }
    if (PEEK) { e.preventDefault(); closePeek(); return true }
    return false
  }
  if ((e.key === 'Delete' || e.key === 'Backspace') && DBSEL.ids.size && S.mode === 'edit' && !typing) { e.preventDefault(); deleteSelRows(); return true }
  return false
}

