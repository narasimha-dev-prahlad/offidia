// ---- Database automations ---------------------------------------------------------------
// "When -> then": when a row is added or a property value changes, set another property value on the same row as configured.
// Model (db field of DB, optional): automations: [{ id, name, off?, trigger, actions }]
//  - trigger: { type: 'add' } | { type: 'edit', prop, to? }   to: for select/status an option id, for checkbox true/false (any value if omitted)
//  - actions: [{ prop, value } | { prop, now: true } | { prop, clear: true }]
//      value: select/status = option id, multi-select = [option id...], checkbox = true/false, number = number, date = 'YYYY-MM-DD', text-like = string
//      now: execution day (today) for dates . clear: clear the value
// Execution happens in the same commit as the change (one undo reverts it together). Values changed by an automation do not trigger other automations.
// "Add" fires only when a person creates a row (New, form submission, button block): not for values arriving via CSV, import, duplication, etc.
/** Property types an automation may set (function declarations: usable even if document normalization runs before this file) */
function autoTypeOk(t) { return ['select', 'status', 'multi_select', 'checkbox', 'date', 'text', 'number', 'url', 'email', 'phone'].includes(t) }
const AUTO = { busy: false }
const autoList = (dbp) => (dbp && dbp.db && Array.isArray(dbp.db.automations) ? dbp.db.automations : [])
/** In normalizeDb: drop conditions and actions referring to unknown properties/options, and drop the automation if it has no actions left. */
function normAutomations(db) {
  if (!Array.isArray(db.automations)) { delete db.automations; return db }
  const props = new Map(db.props.map((p) => [p.id, p]))
  const seen = new Set()
  const out = []
  for (const a of db.automations) {
    if (!isObj(a)) continue
    let id = str(a.id) || 'au'
    while (seen.has(id)) id += '~'
    seen.add(id)
    const t = isObj(a.trigger) ? a.trigger : {}
    let trigger
    if (t.type === 'edit') {
      const p = props.get(t.prop)
      if (!p || READONLY_TYPES.has(p.type)) continue
      trigger = { type: 'edit', prop: p.id }
      const to = autoCond(p, t.to)
      if (to !== undefined) trigger.to = to
    } else trigger = { type: 'add' }
    const actions = (Array.isArray(a.actions) ? a.actions : []).map((x) => autoNormAction(props, x)).filter(Boolean)
    if (!actions.length) continue
    const n = { id, name: str(a.name).slice(0, 120), trigger, actions }
    if (a.off) n.off = true
    out.push(n)
  }
  if (out.length) db.automations = out; else delete db.automations
  return db
}
/** Condition value: select/status = existing option id, checkbox = boolean. Anything else (or an invalid value) is undefined = any value */
function autoCond(p, to) {
  if ((p.type === 'select' || p.type === 'status') && typeof to === 'string' && (p.options || []).some((o) => o.id === to)) return to
  if (p.type === 'checkbox' && typeof to === 'boolean') return to
  return undefined
}
function autoNormAction(props, x) {
  if (!isObj(x)) return null
  const p = props.get(x.prop)
  if (!p || !autoTypeOk(p.type)) return null
  if (x.clear) return { prop: p.id, clear: true }
  if (x.now) return p.type === 'date' ? { prop: p.id, now: true } : null
  const v = x.value, opts = new Set((p.options || []).map((o) => o.id))
  if (p.type === 'select' || p.type === 'status') return opts.has(v) ? { prop: p.id, value: v } : null
  if (p.type === 'multi_select') { const l = (Array.isArray(v) ? v : []).filter((k) => opts.has(k)); return l.length ? { prop: p.id, value: [...new Set(l)] } : null }
  if (p.type === 'checkbox') return { prop: p.id, value: !!v }
  if (p.type === 'number') return Number.isFinite(Number(v)) && v !== '' && v !== null ? { prop: p.id, value: Number(v) } : null
  if (p.type === 'date') return /^\d{4}-\d{2}-\d{2}/.test(str(v)) ? { prop: p.id, value: str(v) } : null
  return typeof v === 'string' && v ? { prop: p.id, value: v.slice(0, 2000) } : null
}
/** A row was just added (called inside a commit) */
function autoOnAdd(dbId, row) { autoRun(dbPageOf(dbId), row, (t) => t.type === 'add') }
/** After setPropVal: only when the value really changed. Skip rows not yet in the document (new rows a form is filling in). */
function autoOnEdit(row, p, before) {
  if (AUTO.busy || !row || !row.parent) return
  const dbp = dbPageOf(row.parent)
  if (!autoList(dbp).length || pageById(row.id) !== row) return
  const now = propVal(row, p)
  if (JSON.stringify(now === undefined ? null : now) === before) return
  autoRun(dbp, row, (t) => t.type === 'edit' && t.prop === p.id && (t.to === undefined || (p.type === 'checkbox' ? !!now === t.to : now === t.to)))
}
function autoRun(dbp, row, match) {
  const list = autoList(dbp)
  if (AUTO.busy || !list.length) return
  AUTO.busy = true
  try {
    for (const a of list) {
      if (a.off || !match(a.trigger)) continue
      for (const x of a.actions) {
        const p = propById(dbp, x.prop)
        if (!p || !autoTypeOk(p.type)) continue
        setPropVal(row, p, x.clear ? null : x.now ? ymd(new Date()) : Array.isArray(x.value) ? x.value.slice() : x.value)
      }
    }
  } finally { AUTO.busy = false }
}

// ---- Screen: the ⚡ button in the DB bar, the list popover, the edit popover -------------------------------------------
function autoBarButton(dbp, edit) {
  if (!edit || dbLocked(dbp.id)) return null
  const n = autoList(dbp).filter((a) => !a.off).length
  return h('button', { class: 'db-auto' + (n ? ' on' : ''), title: tt('Automations'), onclick: (e) => openAutomations(dbp.id, e.currentTarget) }, svgIcon('zap'), n ? ' ' + n : null)
}
const autoPropName = (dbp, id) => { const p = propById(dbp, id); return p ? p.name : tt('(missing property)') }
function autoValueText(dbp, x) {
  const p = propById(dbp, x.prop)
  if (!p) return ''
  if (x.clear) return tt('Clear')
  if (x.now) return tt('Today')
  const opt = (id) => ((p.options || []).find((o) => o.id === id) || {}).name || '?'
  if (p.type === 'select' || p.type === 'status') return opt(x.value)
  if (p.type === 'multi_select') return x.value.map(opt).join(', ')
  if (p.type === 'checkbox') return x.value ? tt('Check', null, 'state') : tt('Uncheck', null, 'state')
  return String(x.value)
}
function autoSummary(dbp, a) {
  const t = a.trigger
  let when = tt('When a note is added')
  if (t.type === 'edit') {
    const p = propById(dbp, t.prop), prop = autoPropName(dbp, t.prop)
    if (t.to === undefined) when = tt('When “{prop}” changes', { prop })
    else {
      const value = p && p.type === 'checkbox' ? (t.to ? tt('Check', null, 'state') : tt('Uncheck', null, 'state')) : ((((p && p.options) || []).find((o) => o.id === t.to) || {}).name || tt('Deleted option'))
      when = tt('When “{prop}” changes to {value}', { prop, value })
    }
  }
  return when + ' · ' + a.actions.map((x) => `${autoPropName(dbp, x.prop)} = ${autoValueText(dbp, x)}`).join(', ')
}
/** Automation list */
function openAutomations(dbId, anchor) {
  if (dbLockGuard(dbId)) return
  openPop(anchor, () => {
    const dbp = dbPageOf(dbId)
    if (!dbp) return null
    const list = autoList(dbp)
    const box = h('div', { class: 'auto-pop' }, h('div', { class: 'sec' }, ico(tt('⚡ Automations'))))
    if (!list.length) box.append(h('div', { class: 'auto-empty' }, tt('Automatically set property values when a row is added or a property changes.')))
    for (const a of list) {
      const ck = h('input', { type: 'checkbox', title: a.off ? tt('Off') : tt('On') })
      ck.checked = !a.off
      ck.addEventListener('change', () => popCommit(() => { const x = autoById(dbId, a.id); if (!x) return; if (ck.checked) delete x.off; else x.off = true }))
      box.append(h('div', { class: 'auto-item' + (a.off ? ' off' : '') }, ck,
        h('div', { class: 'auto-txt', onclick: () => openAutoEdit(dbId, a.id, anchor) }, h('b', null, a.name || tt('Untitled automation')), h('small', null, autoSummary(dbp, a))),
        popBtn('✎', () => openAutoEdit(dbId, a.id, anchor), 'icon'),
        popBtn('🗑', () => popCommit(() => { const d = dbPageOf(dbId); d.db.automations = autoList(d).filter((x) => x.id !== a.id); if (!d.db.automations.length) delete d.db.automations }), 'icon danger')))
    }
    box.append(h('div', { class: 'acts' }, popBtn(tt('+ New automation'), () => {
      const d = dbPageOf(dbId), first = d.db.props.find((p) => autoTypeOk(p.type))
      if (!first) { toast(tt('There are no properties an automation can set (select, status, checkbox, date, text, number, etc.). Add a property first.')); return }
      const a = { id: uid('au'), name: '', trigger: { type: 'add' }, actions: [autoDefaultAction(first)] }
      commit(() => { const x = dbPageOf(dbId); if (!Array.isArray(x.db.automations)) x.db.automations = []; x.db.automations.push(a) })
      openAutoEdit(dbId, a.id, anchor)
    })))
    return box
  }, { cls: 'wide' })
}
const autoById = (dbId, id) => autoList(dbPageOf(dbId)).find((a) => a.id === id) || null
function autoDefaultAction(p) {
  if (p.type === 'select' || p.type === 'status') return p.options && p.options.length ? { prop: p.id, value: p.options[0].id } : { prop: p.id, clear: true }
  if (p.type === 'multi_select') return p.options && p.options.length ? { prop: p.id, value: [p.options[0].id] } : { prop: p.id, clear: true }
  if (p.type === 'checkbox') return { prop: p.id, value: true }
  if (p.type === 'date') return { prop: p.id, now: true }
  return { prop: p.id, clear: true }
}
/** Edit one automation: name, when (add . property change [+value]), then (property = value ...) */
function openAutoEdit(dbId, autoId, anchor) {
  const up = (fn, e) => popCommitDt(e, () => { const a = autoById(dbId, autoId); if (a) fn(a, dbPageOf(dbId)) }) // e: typed date-field change (ui-datetime.js)
  openPop(anchor, () => {
    const dbp = dbPageOf(dbId), a = autoById(dbId, autoId)
    if (!dbp || !a) return null
    const box = h('div', { class: 'auto-pop auto-edit' })
    const name = h('input', { type: 'text', class: 'auto-name', value: a.name, placeholder: tt('Automation name'), 'aria-label': tt('Automation name') })
    bindTextCommit(name, () => (autoById(dbId, autoId) || {}).name || '', (v) => { const x = autoById(dbId, autoId); if (x) x.name = v.trim().slice(0, 120) })
    box.append(name, h('div', { class: 'sec' }, tt('When')))
    const trigProps = dbp.db.props.filter((p) => !READONLY_TYPES.has(p.type))
    const t = a.trigger
    box.append(h('label', { class: 'row' }, h('span', { class: 'lb' }, tt('Trigger')),
      popSel([['add', tt('When a note is added')], ['edit', tt('When a property changes')]], t.type, (v) => up((x) => {
        x.trigger = v === 'edit' ? { type: 'edit', prop: (trigProps.find((p) => p.type !== 'title') || trigProps[0]).id } : { type: 'add' }
      }))))
    if (t.type === 'edit') {
      const tp = propById(dbp, t.prop)
      box.append(h('label', { class: 'row' }, h('span', { class: 'lb' }, tt('Property')),
        popSel(trigProps.map((p) => [p.id, p.name, DB_TYPES[p.type].icon]), t.prop, (v) => up((x) => { x.trigger = { type: 'edit', prop: v } }))))
      if (tp && (tp.type === 'select' || tp.type === 'status' || tp.type === 'checkbox')) {
        const pairs = tp.type === 'checkbox' ? [['', tt('Any value')], ['1', tt('Checked')], ['0', tt('Unchecked')]] : [['', tt('Any value')], ...(tp.options || []).map((o) => [o.id, o.name || tt('(Untitled)')])]
        const cur = t.to === undefined ? '' : tp.type === 'checkbox' ? (t.to ? '1' : '0') : t.to
        box.append(h('label', { class: 'row' }, h('span', { class: 'lb' }, tt('Changed to')), popSel(pairs, cur, (v) => up((x) => {
          if (!v) delete x.trigger.to; else x.trigger.to = tp.type === 'checkbox' ? v === '1' : v
        }))))
      }
    }
    box.append(h('div', { class: 'sec' }, tt('Then (sets properties on this row)')))
    const actProps = dbp.db.props.filter((p) => autoTypeOk(p.type))
    a.actions.forEach((x, i) => {
      const p = propById(dbp, x.prop)
      const setAct = (fn, e) => up((y) => { const act = y.actions[i]; if (act) fn(act, y) }, e)
      box.append(h('div', { class: 'row auto-act' },
        popSel(actProps.map((q) => [q.id, q.name, DB_TYPES[q.type].icon]), x.prop, (v) => up((y) => { y.actions[i] = autoDefaultAction(propById(dbPageOf(dbId), v)) })),
        h('span', { class: 'auto-eq' }, '='),
        p ? autoValueInput(p, x, setAct) : null,
        popBtn('✕', () => up((y) => { if (y.actions.length > 1) y.actions.splice(i, 1) }), 'icon')))
    })
    box.append(h('div', { class: 'acts' },
      popBtn(tt('+ Add an action'), () => up((y) => { const used = new Set(y.actions.map((q) => q.prop)); const p = actProps.find((q) => !used.has(q.id)) || actProps[0]; if (p) y.actions.push(autoDefaultAction(p)) })),
      popBtn(tt('← All automations'), () => openAutomations(dbId, anchor))))
    return box
  }, { cls: 'wide', focus: a0Name(dbId, autoId) })
}
const a0Name = (dbId, autoId) => ((autoById(dbId, autoId) || {}).name ? null : '.auto-name')
/** Pick an action value: a different input per type */
function autoValueInput(p, x, setAct) {
  if (p.type === 'multi_select') { // Multi-select actions set several tags at once: toggle chips, empty set clears
    const picked = new Set(x.clear ? [] : (Array.isArray(x.value) ? x.value : []))
    const box = h('span', { class: 'auto-multi' })
    for (const o of p.options || []) {
      const on = picked.has(o.id)
      box.append(h('button', { type: 'button', class: 'pill' + (on ? ' on' : ''), 'aria-pressed': String(on), onclick: (e) => { e.preventDefault(); setAct((act) => { delete act.now; const s = new Set(Array.isArray(act.value) ? act.value : picked); if (s.has(o.id)) s.delete(o.id); else s.add(o.id); if (s.size) { act.value = [...s]; delete act.clear } else { delete act.value; act.clear = true } }) } }, o.name || tt('(Untitled)')))
    }
    if (!(p.options || []).length) box.append(tt('(Empty)'))
    return box
  }
  if (p.type === 'select' || p.type === 'status') {
    const cur = x.clear ? '' : x.value || ''
    return popSel([['', tt('(Empty)')], ...(p.options || []).map((o) => [o.id, o.name || tt('(Untitled)')])], cur, (v) => setAct((act) => {
      delete act.value; delete act.clear; delete act.now
      if (!v) act.clear = true; else act.value = v
    }))
  }
  if (p.type === 'checkbox') return popSel([['1', tt('Check', null, 'state')], ['0', tt('Uncheck', null, 'state')]], x.value ? '1' : '0', (v) => setAct((act) => { delete act.clear; act.value = v === '1' }))
  if (p.type === 'date') {
    const mode = x.now ? 'now' : x.clear ? 'clear' : 'fixed'
    const sel = popSel([['now', tt('Today (day it runs)')], ['clear', tt('Clear')], ['fixed', tt('Specific date…')]], mode, (v) => setAct((act) => {
      delete act.value; delete act.clear; delete act.now
      if (v === 'now') act.now = true; else if (v === 'clear') act.clear = true; else act.value = ymd(new Date())
    }))
    if (mode !== 'fixed') return sel
    const di = h('input', { type: 'date', value: str(x.value).slice(0, 10) })
    di.addEventListener('change', (e) => { if (DATE_RE.test(di.value)) setAct((act) => { act.value = di.value }, e) }) // Year segment accepts up to six digits while typing
    return h('span', { class: 'auto-date' }, sel, di)
  }
  const input = h('input', { type: 'text', value: x.clear ? '' : String(x.value ?? ''), placeholder: tt('(Empty)'), inputmode: p.type === 'number' ? 'decimal' : null })
  const apply = () => setAct((act) => {
    const v = input.value.trim()
    delete act.value; delete act.clear
    if (!v) act.clear = true
    else if (p.type === 'number') { const n = Number(v.replace(/,/g, '')); if (Number.isFinite(n)) act.value = n; else act.clear = true }
    else act.value = v
  })
  input.addEventListener('change', apply)
  input.addEventListener('keydown', (e) => { if (e.isComposing || e.keyCode === 229) return; if (e.key === 'Enter') { e.preventDefault(); apply() } })
  return input
}
