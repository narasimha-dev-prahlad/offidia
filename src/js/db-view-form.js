// ---- Form view ------------------------------------------------------------------------
// Configure (edit) mode: properties, order, wording, descriptions and required flags used as questions. Fill (write) mode: entering values and submitting adds one row.
function formCfg(dbp, view) {
  const f = isObj(view.form) ? view.form : {}
  const ok = (p) => p && editableProp(p)
  const fields = Array.isArray(f.fields) ? f.fields.filter((q) => ok(propById(dbp, q.prop))).map((q) => ({ ...q }))
    : dbp.db.props.filter(ok).map((p) => ({ prop: p.id, ...(p.type === 'title' ? { required: true } : {}) }))
  return { ...f, title: str(f.title), desc: str(f.desc), fields }
}
function formState(dbId, viewId) {
  const k = dbId + ':' + viewId
  if (!VX.form.has(k)) VX.form.set(k, { mode: 'build', vals: {}, errs: {}, done: false, last: null })
  return VX.form.get(k)
}
function formEdit(dbId, viewId, fn, opts) {
  if (viewLocked(dbId, viewId)) return
  commit(() => { const d = dbPageOf(dbId), v = viewOf(dbId, viewId); if (!d || !v) return; const f = formCfg(d, v); fn(f, d); v.form = f }, opts)
}
/** Text input: on change goes straight into the model without redrawing the screen (so focus is not lost when moving to the next cell) */
function formText(input, dbId, viewId, cur, apply) {
  const run = () => { if (input.value !== cur()) formEdit(dbId, viewId, (f) => apply(f, input.value), { render: false }) }
  input.addEventListener('change', run)
  input.addEventListener('keydown', (e) => { if (e.isComposing || e.keyCode === 229) return; if (e.key === 'Enter') { e.preventDefault(); run(); input.blur() } })
  return input
}
const formDraftEmpty = (v) => v == null || v === false || (typeof v === 'string' && !v.trim()) || (Array.isArray(v) && !v.length)
/** Input widget for one property. Draft values live in vals[property id] (option id, boolean, date text, or the entered text). */
function formWidget(p, vals, { disabled = false, onEnter = null } = {}) {
  const id = p.id
  const put = (v) => { if (formDraftEmpty(v)) delete vals[id]; else vals[id] = v }
  if (hasOptions(p)) {
    const multi = p.type === 'multi_select'
    const box = h('div', { class: 'fm-opts', role: 'group' })
    const paintAll = () => { for (const b of box.children) { const on = multi ? (vals[id] || []).includes(b.dataset.opt) : vals[id] === b.dataset.opt; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false') } }
    for (const o of p.options) {
      box.append(h('button', { class: 'fm-opt', type: 'button', disabled, dataset: { opt: o.id }, onclick: () => {
        if (multi) { const cur = Array.isArray(vals[id]) ? vals[id] : []; put(cur.includes(o.id) ? cur.filter((x) => x !== o.id) : [...cur, o.id]) }
        else put(vals[id] === o.id ? null : o.id)
        paintAll()
      } }, h('span', { class: 'fm-mk' + (multi ? ' sq' : '') }), pill(o, p.type === 'status')))
    }
    if (!p.options.length) box.append(h('span', { class: 'faint' }, tt('No options. Add options in the property.')))
    paintAll()
    return box
  }
  if (p.type === 'checkbox') {
    const ck = h('input', { type: 'checkbox', disabled })
    ck.checked = !!vals[id]
    ck.addEventListener('change', () => put(ck.checked))
    return h('label', { class: 'fm-ck' }, ck, ' ' + tt('Yes'))
  }
  if (p.type === 'relation') { // Relation: pick several rows of the target database (draft = array of row ids)
    const t = dbPageOf(p.db), rows = t ? dbRows(t).slice(0, 300) : []
    const box = h('div', { class: 'fm-opts fm-rel', role: 'group' })
    const paintAll = () => { for (const b of box.children) { const on = (Array.isArray(vals[id]) ? vals[id] : []).includes(b.dataset.opt); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false') } }
    for (const r of rows) {
      box.append(h('button', { class: 'fm-opt', type: 'button', disabled, dataset: { opt: r.id }, onclick: () => {
        const cur = Array.isArray(vals[id]) ? vals[id] : []
        put(cur.includes(r.id) ? cur.filter((x) => x !== r.id) : [...cur, r.id])
        paintAll()
      } }, h('span', { class: 'fm-mk sq' }), h('span', { class: 'db-rel' }, pageIcon(r), ' ', r.title || tt('Untitled'))))
    }
    if (!rows.length) box.append(h('span', { class: 'faint' }, t ? tt('No rows to link.') : tt('No database to link. Choose a target in the property.')))
    paintAll()
    return box
  }
  if (p.type === 'files') { // File: upload (embed in this HTML file) or add by link (draft = file list)
    const box = h('div', { class: 'fm-files' })
    const paint = () => {
      const cur = normFiles(vals[id])
      const link = h('input', { class: 'fm-in', type: 'text', disabled, placeholder: tt('Paste an https://… address and press Enter (adds a link)'), spellcheck: 'false' })
      link.addEventListener('keydown', (e) => {
        if (e.isComposing || e.keyCode === 229 || e.key !== 'Enter') return
        e.preventDefault()
        const src = safeFileSrc(link.value)
        if (!src) { if (link.value.trim()) toast(tt("This address can't be used")); else if (onEnter) onEnter(); return }
        put([...normFiles(vals[id]), { name: fileNameOf(src), src }]); paint()
      })
      box.replaceChildren(
        h('div', { class: 'db-files' }, cur.map((f, i) => h('span', { class: 'db-file' }, svgIcon('paperclip'), ' ', f.name, disabled ? null : h('b', { class: 'x', title: tt('Remove'), role: 'button', onclick: () => { put(normFiles(vals[id]).filter((_, k) => k !== i)); paint() } }, ' ×')))),
        h('button', { class: 'fm-btn fm-upload', type: 'button', disabled, onclick: () => pickAnyFiles(async (fl) => { const add = await readFileEntries(fl); if (add.length) { put([...normFiles(vals[id]), ...add]); paint() } }) }, ico(tt('⤒ Upload files'))),
        link)
    }
    paint()
    return box
  }
  if (p.type === 'date') { // Date: start, and end (press the end date) -- entering the end makes a period 'start/end'
    const r = dateRange(vals[id]) || { start: '', end: '' }
    const a = h('input', { class: 'fm-in', type: 'date', disabled, value: datePart(r.start), 'aria-label': tt('Date') })
    const b = h('input', { class: 'fm-in fm-end', type: 'date', disabled, value: datePart(r.end), 'aria-label': tt('End date') })
    const sync = () => put(a.value ? a.value + (b.value && b.value > a.value ? '/' + b.value : '') : '')
    const more = h('button', { class: 'fm-btn fm-add-end', type: 'button', disabled, onclick: () => { more.replaceWith(h('span', { class: 'faint' }, svgIcon('arrow-right')), b); b.focus() } }, ico(tt('＋ End date')))
    for (const x of [a, b]) {
      x.addEventListener('input', sync)
      x.addEventListener('keydown', (e) => { if (e.isComposing || e.keyCode === 229) return; if (e.key === 'Enter' && onEnter) { e.preventDefault(); onEnter() } })
    }
    return h('div', { class: 'fm-range' }, a, ...(r.end ? [h('span', { class: 'faint' }, svgIcon('arrow-right')), b] : [more]))
  }
  const kind = opKind(p)
  const type = kind === 'date' ? 'date' : { url: 'url', email: 'email', phone: 'tel' }[p.type] || 'text'
  const input = h('input', { class: 'fm-in', type, disabled, value: str(vals[id]), spellcheck: 'false', inputmode: kind === 'number' ? 'decimal' : null,
    placeholder: kind === 'number' ? tt('Number') : p.type === 'url' ? 'https://' : p.type === 'email' ? 'name@example.com' : kind === 'date' ? null : tt('Type your answer') })
  input.addEventListener('input', () => put(input.value))
  input.addEventListener('keydown', (e) => { if (e.isComposing || e.keyCode === 229) return; if (e.key === 'Enter' && onEnter) { e.preventDefault(); onEnter() } })
  return input
}
/** Draft value -> property value. Returns { v } or { err } */
function formValue(p, draft) {
  if (formDraftEmpty(draft)) return { v: null }
  if (hasOptions(p) || p.type === 'checkbox') return { v: draft }
  if (p.type === 'relation' && Array.isArray(draft)) return { v: draft }
  if (p.type === 'files' && Array.isArray(draft)) return { v: normFiles(draft) }
  if (p.type === 'date' && dateRange(draft) && dateRange(draft).end) return { v: normDateVal(draft) }
  const raw = String(draft).trim(), kind = opKind(p)
  if (kind === 'number') { const n = /^[-+]?[\d,.\s₩$%]+$/.test(raw) ? parseNum(raw) : null; return n == null ? { err: tt('Enter a number') } : { v: n } }
  if (kind === 'date') { const d = parseDateLoose(raw); return d ? { v: d } : { err: tt('Enter a date') } }
  if (p.type === 'email' && !/^[^@\s]+@[^@\s]+$/.test(raw)) return { err: tt('Check the email address') }
  if (p.type === 'title') return { v: raw }
  const v = fromText(p, raw)
  return { v: v == null ? raw : v }
}
function submitForm(dbId, viewId) {
  const dbp = dbPageOf(dbId), view = viewOf(dbId, viewId)
  if (!dbp || !view || S.mode !== 'edit') return
  const st = formState(dbId, viewId), f = formCfg(dbp, view), errs = {}, out = []
  for (const q of f.fields) {
    const p = propById(dbp, q.prop), r = formValue(p, st.vals[p.id])
    if (r.err) errs[p.id] = r.err
    else if (r.v == null && q.required) errs[p.id] = p.type === 'checkbox' ? tt('Check this box to submit') : tt('This question is required')
    else if (r.v != null) out.push([p.id, r.v])
  }
  st.errs = errs
  if (Object.keys(errs).length) { refreshForm(dbId); const bad = document.querySelector('.fm-full .fm-field.err, ' + dbRootSel(dbId, viewId) + ' .fm-field.err'); if (bad) { bad.scrollIntoView({ block: 'center' }); const i = bad.querySelector('input,button'); if (i) i.focus({ preventScroll: true }) } return }
  const row = newRowPage(dbId)
  st.vals = {}; st.done = true; st.last = row.id
  commit(() => { const d = dbPageOf(dbId); for (const [pid, v] of out) setPropVal(row, propById(d, pid), v); templateForNewRow(d, row, null); insertRowPage(dbId, row); autoOnAdd(dbId, row) }) // Default template: fill only unanswered properties and the body
  refreshForm(dbId, true)
  toast(tt('Submitted — a row was added'))
}
/** Redraw the full-screen fill window too when it is open. pageDone: the page side was already redrawn */
function refreshForm(dbId, pageDone = false) {
  if (!pageDone) refreshDb(dbId, true)
  if (VX.full && VX.full.dbId === dbId) renderFormFull()
}
function focusForm(root) { const i = root && root.querySelector('.fm-field input:not([disabled]), .fm-field button:not([disabled])'); if (i) i.focus({ preventScroll: true }) }
/** Fill screen (shared by in-page and full-screen) */
function formFill(dbp, view, { full = false } = {}) {
  const dbId = dbp.id, viewId = view.id, st = formState(dbId, viewId), f = formCfg(dbp, view), can = S.mode === 'edit'
  const card = h('div', { class: 'fm-card fill' })
  card.append(h('h2', { class: 'fm-title' }, f.title || dbp.title || tt('Untitled form')))
  if (f.desc) card.append(h('p', { class: 'fm-desc' }, f.desc))
  if (st.done) {
    card.append(h('div', { class: 'fm-done', role: 'status' }, h('div', { class: 'ok' }, svgIcon('check')), h('b', null, tt('Submitted')), h('p', { class: 'faint' }, tt('Your response was added to the database as a new row.')),
      h('div', { class: 'fm-acts' },
        h('button', { class: 'fm-btn primary fm-again', type: 'button', onclick: () => { st.done = false; st.errs = {}; refreshForm(dbId); focusForm(full ? VX.full && VX.full.el : document.querySelector(dbRootSel(dbId, viewId))) } }, tt('Submit another response')),
        st.last && pageById(st.last) ? h('button', { class: 'fm-btn', type: 'button', dataset: { row: st.last }, onclick: () => { closeFormFull(); openRow(st.last, { dbId, viewId }) } }, tt('Open the new row')) : null)))
    return card
  }
  if (!f.fields.length) card.append(h('div', { class: 'db-empty' }, tt('No questions yet. Add some in Build mode.')))
  const submit = () => submitForm(dbId, viewId)
  for (const q of f.fields) {
    const p = propById(dbp, q.prop), err = st.errs[p.id]
    card.append(h('div', { class: 'fm-field' + (err ? ' err' : ''), dataset: { prop: p.id } },
      h('div', { class: 'fm-label' }, q.label || p.name, q.required ? h('span', { class: 'req', title: tt('Required') }, ' *') : null),
      q.desc ? h('div', { class: 'fm-help' }, q.desc) : null,
      formWidget(p, st.vals, { onEnter: can ? submit : null }),
      err ? h('div', { class: 'fm-err', role: 'alert' }, err) : null))
  }
  if (f.fields.length) {
    card.append(h('div', { class: 'fm-acts' },
      h('button', { class: 'fm-btn primary fm-submit', type: 'button', disabled: !can, onclick: submit }, tt('Submit')),
      h('button', { class: 'fm-btn', type: 'button', onclick: () => { st.vals = {}; st.errs = {}; refreshForm(dbId) } }, tt('Clear'))))
    if (!can) card.append(h('div', { class: 'fm-note' }, tt("You can't submit in view mode. "), h('button', { class: 'fm-link', type: 'button', onclick: () => { closeFormFull(); enterEdit() } }, tt('Switch to edit mode'))))
  }
  return card
}
function formBuild(dbp, view) {
  const dbId = dbp.id, viewId = view.id, f = formCfg(dbp, view)
  const F = () => { const d = dbPageOf(dbId), v = viewOf(dbId, viewId); return d && v ? formCfg(d, v) : { fields: [] } }
  const Q = (pid) => F().fields.find((q) => q.prop === pid) || {}
  const card = h('div', { class: 'fm-card build' })
  card.append(
    formText(h('input', { class: 'fm-title', type: 'text', value: f.title, placeholder: dbp.title || tt('Form title'), 'aria-label': tt('Form title'), spellcheck: 'false' }), dbId, viewId, () => F().title, (x, v) => { x.title = v }),
    formText(h('input', { class: 'fm-desc', type: 'text', value: f.desc, placeholder: tt('Form description (optional)'), 'aria-label': tt('Form description') }), dbId, viewId, () => F().desc, (x, v) => { x.desc = v }))
  const list = h('div', { class: 'fm-qs' })
  f.fields.forEach((q, i) => {
    const p = propById(dbp, q.prop)
    const req = h('input', { type: 'checkbox' })
    req.checked = !!q.required
    req.addEventListener('change', () => formEdit(dbId, viewId, (x) => { const t = x.fields.find((y) => y.prop === p.id); if (t) { if (req.checked) t.required = true; else delete t.required } }, { render: false }))
    const el = h('div', { class: 'fm-q', dataset: { prop: p.id } },
      h('div', { class: 'fm-qh' },
        h('div', { class: 'fm-grip', title: tt('Drag to reorder'), onpointerdown: (e) => onFormGrip(e, dbId, viewId, p.id, el) }, '⋮⋮'),
        h('button', { class: 'fm-qp', type: 'button', title: tt('Edit property'), onclick: (e) => openPropMenu(dbId, p.id, e.currentTarget, null) }, h('span', { class: 'pi' }, typeIcon(p.type)), p.name),
        h('span', { class: 'sp' }),
        h('label', { class: 'fm-req' }, req, ' ' + tt('Required')),
        i > 0 && h('button', { class: 'fm-x', type: 'button', title: tt('Move up'), onclick: () => formEdit(dbId, viewId, (x) => { const k = x.fields.findIndex((y) => y.prop === p.id); if (k > 0) x.fields.splice(k - 1, 0, x.fields.splice(k, 1)[0]) }) }, svgIcon('arrow-up')),
        i < f.fields.length - 1 && h('button', { class: 'fm-x', type: 'button', title: tt('Move down'), onclick: () => formEdit(dbId, viewId, (x) => { const k = x.fields.findIndex((y) => y.prop === p.id); if (k >= 0 && k < x.fields.length - 1) x.fields.splice(k + 1, 0, x.fields.splice(k, 1)[0]) }) }, svgIcon('arrow-down')),
        h('button', { class: 'fm-x', type: 'button', title: tt('Remove question (the property stays)'), onclick: () => formEdit(dbId, viewId, (x) => { x.fields = x.fields.filter((y) => y.prop !== p.id) }) }, svgIcon('x'))),
      formText(h('input', { class: 'fm-ql', type: 'text', value: str(q.label), placeholder: p.name, 'aria-label': tt('Question text') }), dbId, viewId, () => str(Q(p.id).label), (x, v) => { const t = x.fields.find((y) => y.prop === p.id); if (t) { if (v.trim()) t.label = v.trim(); else delete t.label } }),
      formText(h('input', { class: 'fm-qd', type: 'text', value: str(q.desc), placeholder: tt('Description (optional)'), 'aria-label': tt('Question description') }), dbId, viewId, () => str(Q(p.id).desc), (x, v) => { const t = x.fields.find((y) => y.prop === p.id); if (t) { if (v.trim()) t.desc = v.trim(); else delete t.desc } }),
      h('div', { class: 'fm-prev', 'aria-hidden': 'true' }, formWidget(p, {}, { disabled: true })))
    list.append(el)
  })
  if (!f.fields.length) list.append(h('div', { class: 'db-empty' }, tt('No questions yet. Choose properties to use as questions below.')))
  card.append(list, h('button', { class: 'fm-add', type: 'button', onclick: (e) => openFormAdd(dbId, viewId, e.currentTarget) }, ico(tt('+ Add question'))))
  return card
}
function openFormAdd(dbId, viewId, anchor) {
  if (viewLockGuard(dbId, viewId)) return
  const dbp = dbPageOf(dbId), view = viewOf(dbId, viewId)
  if (!dbp || !view) return
  const used = new Set(formCfg(dbp, view).fields.map((q) => q.prop))
  const rest = dbp.db.props.filter((p) => editableProp(p) && !used.has(p.id))
  openMenu(anchor.getBoundingClientRect(), [
    { section: tt('Use a property as a question') },
    ...rest.map((p) => ({ label: p.name, icon: (DB_TYPES[p.type] || {}).icon || '·', action: () => formEdit(dbId, viewId, (x) => { x.fields.push({ prop: p.id }) }) })),
    { label: tt('New question with a new property'), icon: '+', action: () => {
      const np = { id: uid('c'), name: tt('New question'), type: 'text' }
      formEdit(dbId, viewId, (x, d) => { d.db.props.push(np); x.fields.push({ prop: np.id }) })
      const a = document.querySelector(`${dbRootSel(dbId, viewId)} .fm-q[data-prop="${CSS.escape(np.id)}"] .fm-qp`)
      if (a) { a.scrollIntoView({ block: 'nearest' }); openPropMenu(dbId, np.id, a, null); const n = pop && pop.el.querySelector('.pname'); if (n) n.select() }
    } },
  ], { keyboard: true })
}
function onFormGrip(e, dbId, viewId, propId, el) {
  const list = el.parentElement
  dbDrag(e, {
    ghost: () => { const d = dbPageOf(dbId), p = d && propById(d, propId); return p ? p.name : '' },
    locate: (x, y, line) => {
      const qs = Array.from(list.querySelectorAll('.fm-q'))
      let ref = qs[qs.length - 1], after = true
      for (const q of qs) { const b = q.getBoundingClientRect(); if (y < b.top + b.height / 2) { ref = q; after = false; break } }
      const b = ref.getBoundingClientRect()
      showLine(line, b, after ? b.bottom + 5 : b.top - 5)
      return { ref: ref.dataset.prop, after }
    },
    drop: (t) => { if (t.ref !== propId) formEdit(dbId, viewId, (x) => {
      const i = x.fields.findIndex((q) => q.prop === propId)
      if (i < 0) return
      const [q] = x.fields.splice(i, 1)
      const j = x.fields.findIndex((y) => y.prop === t.ref)
      x.fields.splice(j < 0 ? x.fields.length : t.after ? j + 1 : j, 0, q)
    }) },
  })
}
function formView(dbp, view, rows, edit) {
  const body = h('div', { class: 'db-body db-form' })
  if (viewLocked(dbp.id, view.id)) edit = false // Locked: configuring the form is blocked, filling only
  const st = formState(dbp.id, view.id), mode = edit ? st.mode : 'fill'
  const setMode = (m) => { st.mode = m; st.done = false; st.errs = {}; refreshDb(dbp.id, true) }
  body.append(h('div', { class: 'fm-bar' },
    edit && h('div', { class: 'seg', role: 'tablist' },
      h('button', { class: 'fm-mode' + (mode === 'build' ? ' on' : ''), type: 'button', dataset: { mode: 'build' }, onclick: () => setMode('build') }, tt('Build')),
      h('button', { class: 'fm-mode' + (mode === 'fill' ? ' on' : ''), type: 'button', dataset: { mode: 'fill' }, onclick: () => setMode('fill') }, tt('Fill out'))),
    h('span', { class: 'faint' }, tt('{n} responses', { n: dbRows(dbp).length })),
    h('span', { class: 'sp' }),
    h('button', { class: 'fm-fullbtn', type: 'button', title: tt('Fill out the form in full screen'), onclick: () => openFormFull(dbp.id, view.id) }, ico(tt('⛶ Fill out in full screen')))))
  body.append(mode === 'build' ? formBuild(dbp, view) : formFill(dbp, view))
  return body
}
function openFormFull(dbId, viewId) {
  closeFormFull(); closePop(); closeMenu()
  const st = formState(dbId, viewId)
  st.done = false
  const el = h('div', { class: 'fm-full', role: 'dialog', 'aria-modal': 'true', 'aria-label': tt('Fill out form'), tabindex: '-1' })
  // Routed through the document first so Esc still closes when focus is outside the pane (in the body)
  const onKey = (e) => { if (e.key === 'Escape' && !e.defaultPrevented && !pop && !menu && !$('.modal-back')) { e.preventDefault(); e.stopPropagation(); closeFormFull() } }
  document.addEventListener('keydown', onKey, true)
  VX.full = { dbId, viewId, el, onKey }
  document.body.append(el)
  renderFormFull()
  el.focus({ preventScroll: true })
  focusForm(el)
}
function renderFormFull() {
  const x = VX.full
  if (!x) return
  const dbp = dbPageOf(x.dbId), view = viewOf(x.dbId, x.viewId)
  if (!dbp || !view) return closeFormFull()
  x.el.replaceChildren(h('button', { class: 'fm-close', type: 'button', title: tt('Close (Esc)'), onclick: closeFormFull }, ico(tt('✕ Close'))), formFill(dbp, view, { full: true }))
  if (!x.el.contains(document.activeElement)) (x.el.querySelector('.fm-again') || x.el).focus({ preventScroll: true })
}
function closeFormFull() {
  const x = VX.full
  if (!x) return
  VX.full = null
  document.removeEventListener('keydown', x.onKey, true)
  x.el.remove()
  if (dbPageOf(x.dbId)) refreshDb(x.dbId, true)
}

