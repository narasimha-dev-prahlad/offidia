// ---- Grouping . subgroups ----------------------------------------------------------
// view.group / view.subGroup = property id. view.groupCfg / view.subGroupCfg = { by, step, sort, hideEmpty, collapsed: [keys], hidden: [keys] }
//  - by: for dates a unit (relative, day, week, month, year), for text 'alpha' (first character). step: numeric bucket size (value itself if absent).
//  - Does not branch on property type directly; goes through opKind (the same branch as filters) and value helpers (propVal, valText, fromText).
const GROUP_VIEWS = new Set(['table', 'board', 'list', 'gallery', 'timeline']) // Timeline groups only (no subgroups)
const GROUP_DATE_UNITS = [['relative', tt('Relative')], ['day', tt('Day', null, 'unit')], ['week', tt('Week', null, 'unit')], ['month', tt('Month', null, 'unit')], ['year', tt('Year', null, 'unit')]]
const GROUP_TEXT_MODES = [['exact', tt('Exact value')], ['alpha', tt('First letter')]]
const GROUP_SORTS = [['', tt('Default order')], ['asc', tt('Ascending')], ['desc', tt('Descending')]]
// Relative date groups: [display name, sort date (today+n), date when moved to this group (today+n)]. Group keys (stored values) are English keys like last30.
const GROUP_REL = { last30: [tt('Last 30 days'), -30, -30], last7: [tt('Last 7 days'), -7, -7], yesterday: [tt('Yesterday'), -1, -1], today: [tt('Today'), 0, 0], tomorrow: [tt('Tomorrow'), 1, 1], next7: [tt('Next 7 days'), 2, 7], next30: [tt('Next 30 days'), 8, 30] }
const GROUP_TEXT_WRITE = new Set(['title', 'text', 'url', 'email', 'phone']) // Types whose group name may be used as the value as-is
const DBG = { fold: new Map(), dragAt: 0 } // State not stored in the document: groups collapsed in view mode, time when a drag ended
const dayShift = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return ymd(d) }
const dateUnit = (cfg) => (GROUP_DATE_UNITS.some(([k]) => k === cfg.by) ? cfg.by : 'relative')
/** Read as a number (null if absent or not numeric) */
function numOf(row, p) {
  const v = propVal(row, p)
  if (v == null || v === '' || typeof v === 'boolean' || typeof v === 'object') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}
/** Read as a date (YYYY-MM-DD). A period ('start/end') yields its start date. Thin alias of valDate */
function dateOf(row, p) {
  const r = valDate(row, p)
  return r ? datePart(r.start) : datePart(propVal(row, p))
}
/** End date of a period (YYYY-MM-DD). Equals the start date when not a period */
function dateEndOf(row, p) {
  const r = valDate(row, p)
  return r ? datePart(r.end || r.start) : datePart(propVal(row, p))
}
/** Whether a status property is grouped by status group (to do, in progress, done): groupCfg.by === 'group' */
const byStatusGroup = (p, cfg) => !!p && p.type === 'status' && !!cfg && cfg.by === 'group'
function dateGroupKey(d, by) {
  const [y, m, dd] = d.split('-').map(Number)
  if (by === 'day') return d
  if (by === 'year') return d.slice(0, 4)
  if (by === 'week') { const t = new Date(y, m - 1, dd); t.setDate(t.getDate() - t.getDay()); return ymd(t) } // Starts on Sunday, like the calendar
  if (by === 'relative') {
    const now = new Date(), n = Math.round((Date.UTC(y, m - 1, dd) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / 864e5)
    if (n === 0) return 'today'
    if (n === 1) return 'tomorrow'
    if (n === -1) return 'yesterday'
    if (n > 1 && n <= 7) return 'next7'
    if (n < -1 && n >= -7) return 'last7'
    if (n > 7 && n <= 30) return 'next30'
    if (n < -7 && n >= -30) return 'last30'
  }
  return d.slice(0, 7)
}
function dateGroupLabel(key, by) {
  if (GROUP_REL[key]) return GROUP_REL[key][0]
  if (/^\d{4}$/.test(key)) return fmtYear(+key)
  if (/^\d{4}-\d{2}$/.test(key)) return fmtYM(+key.slice(0, 4), +key.slice(5))
  return by === 'week' ? tt('Week of {date}', { date: fmtDate(key) }) : fmtDate(key)
}
/** Move the date so it lands in that group (keeping weekday, day and time where possible) */
function dateForGroup(old, by, key) {
  const base = datePart(old), time = str(old).includes('T') && base ? str(old).slice(10) : ''
  const clamp = (y, m, d) => `${y}-${pad2(m)}-${pad2(Math.min(d, new Date(y, m, 0).getDate()))}`
  let out
  if (GROUP_REL[key]) out = dayShift(GROUP_REL[key][2])
  else if (/^\d{4}$/.test(key)) out = base ? clamp(+key, +base.slice(5, 7), +base.slice(8)) : `${key}-01-01`
  else if (/^\d{4}-\d{2}$/.test(key)) out = clamp(+key.slice(0, 4), +key.slice(5), base ? +base.slice(8) : 1)
  else if (by === 'week') { const [y, m, d] = key.split('-').map(Number), t = new Date(y, m - 1, d); if (base) { const [by_, bm, bd] = base.split('-').map(Number); t.setDate(t.getDate() + new Date(by_, bm - 1, bd).getDay()) } out = ymd(t) }
  else out = key
  return out + time
}
const numStep = (cfg) => (Number(cfg.step) > 0 ? Number(cfg.step) : 0)
/** Group keys a row belongs to. Empty value is ''. Multi-select gives one per option. */
function groupKeys(row, p, cfg) {
  const v = propVal(row, p)
  if (p.type === 'relation') { const ids = relIds(row, p); return ids.length ? ids : [''] } // Relation: one group per linked row
  if (byStatusGroup(p, cfg)) { const o = optOf(p, v); return [o ? 'g:' + statusGroup(o) : ''] }
  switch (opKind(p)) {
    case 'option': return [optOf(p, v) ? v : '']
    case 'multi': { const ids = (Array.isArray(v) ? v : []).filter((id) => optOf(p, id)); return ids.length ? ids : [''] }
    case 'checkbox': return [v ? '1' : '0']
    case 'date': { const d = dateOf(row, p); return [d ? dateGroupKey(d, dateUnit(cfg)) : ''] }
    case 'number': { const n = numOf(row, p), st = numStep(cfg); return [n === null ? '' : String(st ? +(Math.floor(n / st) * st).toPrecision(12) : n)] }
    default: { const t = valText(row, p).trim(); return [t ? (cfg.by === 'alpha' ? Array.from(t)[0].toUpperCase() : t) : ''] }
  }
}
/** Key -> group info { key, label, opt?, ord(sort key), empty? }. key is the stored/compared value, label is the display name (current language). */
function groupInfo(p, cfg, key) {
  if (key === '') return { key, label: tt('No {name}', { name: p.name }), ord: null, empty: true }
  if (p.type === 'relation') { const r = pageById(key), label = r ? r.title || tt('Untitled') : key; return { key, label, ord: label, named: true } }
  if (byStatusGroup(p, cfg)) { const g = key.slice(2), name = STATUS_GROUPS[g] || g; return { key, label: name, opt: { id: key, name, color: { todo: 'default', doing: 'blue', done: 'green' }[g] || 'default', group: g }, ord: Object.keys(STATUS_GROUPS).indexOf(g), named: true } }
  switch (opKind(p)) {
    case 'option': case 'multi': { const o = optOf(p, key); return { key, label: o ? o.name : PERSON_TYPES.has(p.type) ? personName(key) : key, opt: o, ord: propOpts(p).findIndex((x) => x.id === key), named: true } }
    case 'checkbox': return { key, label: key === '1' ? tt('Checked') : tt('Unchecked'), ord: key === '1' ? 0 : 1 }
    case 'date': return { key, label: dateGroupLabel(key, dateUnit(cfg)), ord: GROUP_REL[key] ? dayShift(GROUP_REL[key][1]) : key }
    case 'number': { const a = Number(key), st = numStep(cfg); return { key, label: st ? `${fmtNumber(a, p.format)} ~ ${fmtNumber(+(a + st).toPrecision(12), p.format)}` : fmtNumber(a, p.format), ord: a } }
    default: return { key, label: key, ord: key }
  }
}
/** Split rows into groups -> [{ key, label, opt?, rows }] (visible order).
 *  none: make the empty-value group even with no rows (board). emptyFirst: empty-value group first. */
function buildGroups(p, cfg, rows, { none = false, emptyFirst = false } = {}) {
  const map = new Map(), kind = opKind(p)
  const get = (key) => { let g = map.get(key); if (!g) { g = { ...groupInfo(p, cfg, key), rows: [] }; map.set(key, g) } return g }
  if (byStatusGroup(p, cfg)) for (const g of Object.keys(STATUS_GROUPS)) get('g:' + g)
  else if (p.type === 'relation') { /* Only targets that have linked rows */ }
  else if (kind === 'option' || kind === 'multi') for (const o of p.options || []) get(o.id)
  if (kind === 'checkbox') { get('1'); get('0') }
  else if (none) get('')
  for (const r of rows) for (const k of groupKeys(r, p, cfg)) get(k).rows.push(r)
  const list = [...map.values()].filter((g) => !g.empty)
  if (cfg.sort === 'asc' || cfg.sort === 'desc') list.sort((a, b) => cmpKeys(a.named ? a.label : a.ord, b.named ? b.label : b.ord, cfg.sort === 'desc'))
  else list.sort((a, b) => cmpKeys(a.ord, b.ord, false))
  const empty = map.get('')
  if (empty) { if (emptyFirst) list.unshift(empty); else list.push(empty) }
  const hidden = new Set(cfg.hidden || [])
  return list.filter((g) => !hidden.has(g.key) && !(cfg.hideEmpty && !g.rows.length))
}
/** What a property value must be for a row to join that group. undefined = leave unchanged (already in that group, or a property that cannot change). */
function groupValueFor(row, p, cfg, key, fromKey) {
  if (key === undefined || key === fromKey || !editableProp(p)) return undefined
  const kind = opKind(p), cur = propVal(row, p)
  if (kind === 'multi' || p.type === 'relation') {
    if (!key) return p.type === 'relation' ? [] : null
    const ids = (Array.isArray(cur) ? cur : []).filter((id) => id !== fromKey)
    return ids.includes(key) ? ids : [...ids, key]
  }
  if (groupKeys(row, p, cfg).includes(key)) return undefined
  if (byStatusGroup(p, cfg)) return key ? boardColValue(p, key, cur) || undefined : null // The group's first option
  switch (kind) {
    case 'option': return key || null
    case 'checkbox': return key === '1'
    case 'date': { // A period moves its start to that group, keeping its length
      if (p.type !== 'date') return undefined
      if (!key) return null
      const r = dateRange(cur), start = dateForGroup(r ? r.start : '', dateUnit(cfg), key)
      return r && r.end ? shiftDateVal(cur, dayDiff(datePart(start), datePart(r.start))) : start
    }
    case 'number': return key === '' ? null : Number(key)
    default:
      if (!GROUP_TEXT_WRITE.has(p.type) || (key && cfg.by === 'alpha')) return undefined
      return key || (p.type === 'title' ? '' : null)
  }
}
/** Drop: change values to match group (g) and subgroup (s). Called inside a commit. */
function groupDrop(dbp, view, row, to, from = {}) {
  for (const [p, cfg, key, was] of [[propById(dbp, view.group), view.groupCfg, to.g, from.g], [propById(dbp, view.subGroup), view.subGroupCfg, to.s, from.s]]) {
    if (!p) continue
    const v = groupValueFor(row, p, cfg || {}, key, was)
    if (v !== undefined) setPropVal(row, p, v)
  }
}
/** Values a new row made in that group will have */
function groupPreset(dbp, view, gkey, skey) {
  const out = {}
  for (const [p, cfg, key] of [[propById(dbp, view.group), view.groupCfg, gkey], [propById(dbp, view.subGroup), view.subGroupCfg, skey]]) {
    if (!p || !key || p.type === 'title') continue
    const v = groupValueFor({ title: '', props: {} }, p, cfg || {}, key)
    if (v != null && v !== false && v !== '') out[p.id] = v
  }
  return out
}
function groupFolded(dbp, view, sub, key) {
  const k = `${dbp.id}:${view.id}:${sub ? 's' : 'g'}:${key}`
  if (DBG.fold.has(k) && (S.mode !== 'edit' || viewLocked(dbp.id, view.id))) return DBG.fold.get(k)
  return (((sub ? view.subGroupCfg : view.groupCfg) || {}).collapsed || []).includes(key)
}
/** Collapse/expand. Saved to the view in edit mode; screen-only in view mode or a locked view. */
function toggleGroupFold(dbId, viewId, sub, key) {
  const dbp = dbPageOf(dbId), view = viewOf(dbId, viewId)
  if (!view) return
  const fold = !groupFolded(dbp, view, sub, key), k = `${dbId}:${viewId}:${sub ? 's' : 'g'}:${key}`
  if (S.mode !== 'edit' || viewLocked(dbId, viewId)) { DBG.fold.set(k, fold); refreshDb(dbId, true); return }
  DBG.fold.delete(k)
  dbCommit(() => {
    const v = viewOf(dbId, viewId), ck = sub ? 'subGroupCfg' : 'groupCfg', c = v[ck] || (v[ck] = {})
    const set = new Set(c.collapsed || [])
    if (fold) set.add(key); else set.delete(key)
    if (set.size) c.collapsed = [...set]; else delete c.collapsed
    if (!Object.keys(c).length) delete v[ck]
  })
}
function groupLabel(p, g, asPill = false) {
  if (g.opt) return pill(g.opt, p.type === 'status')
  return h('span', { class: asPill ? 'pill' : 'gl' + (g.empty ? ' faint' : '') }, g.label)
}
/** Group header: collapse, name, count (or chosen calculation), new row in this group */
function groupHead(dbp, view, p, g, sub, foldKey, edit, folded, gkey, skey) {
  return h('div', { class: 'db-gh' + (sub ? ' sub' : '') },
    h('button', { class: 'tg', type: 'button', title: folded ? tt('Expand') : tt('Collapse'), 'aria-expanded': String(!folded), onclick: () => toggleGroupFold(dbp.id, view.id, sub, foldKey) }, folded ? '▸' : '▾'),
    groupLabel(p, g), h('span', { class: 'cnt' }, groupCalcText(dbp, view, g.rows)),
    edit && h('button', { class: 'ga', type: 'button', title: tt('New in this group'), onclick: () => addRow(dbp.id, view.id, { preset: groupPreset(dbp, view, gkey, skey), edit: true }) }, svgIcon('plus')))
}
/** Fill a table, list or gallery body. No group: rows as-is; grouped: under group (and subgroup) headers.
 *  mk(row) -> row element. o.foot(rows) -> element appended at a group's end (table totals row). o.drag: drag row elements to another group. o.itemsClass: gallery grid class. */
function groupedBody(dbp, view, rows, edit, body, mk, o = {}) {
  const gp = GROUP_VIEWS.has(view.type) ? propById(dbp, view.group) : null
  if (!gp) { for (const s of subSeq(dbp, view, rows, true, { add: edit })) body.append(subEl(dbp, view, s, mk, edit)); return false }
  const sp = propById(dbp, view.subGroup)
  body.classList.add('grouped')
  if (o.itemsClass) body.classList.replace(o.itemsClass, o.itemsClass + '-g')
  body.addEventListener('click', (e) => { if (Date.now() - DBG.dragAt < 80) { e.stopPropagation(); e.preventDefault() } }, true) // Block the click right after a drag (page opening)
  const fill = (el, rs, gkey, skey) => {
    const items = h('div', { class: 'db-gitems' + (o.itemsClass ? ' ' + o.itemsClass : '') })
    for (const s of subSeq(dbp, view, rs, false, { add: edit })) {
      const r = s.r, it = subEl(dbp, view, s, mk, edit)
      if (edit && o.drag && r) it.addEventListener('pointerdown', (e) => onGroupDrag(e, dbp.id, view.id, r.id, it))
      items.append(it)
    }
    el.classList.add('leaf')
    el.append(items, (rs.length && o.foot && o.foot(rs)) || '')
    if (edit) el.append(h('div', { class: 'db-add-row', onclick: () => addRow(dbp.id, view.id, { preset: groupPreset(dbp, view, gkey, skey), edit: true }) }, ico(tt('+ New'))))
  }
  for (const g of buildGroups(gp, view.groupCfg || {}, rows)) {
    const folded = groupFolded(dbp, view, false, g.key)
    const el = h('div', { class: 'db-grp' + (folded ? ' folded leaf' : ''), dataset: { g: g.key } }, groupHead(dbp, view, gp, g, false, g.key, edit, folded, g.key))
    if (!folded && !sp) fill(el, g.rows, g.key)
    else if (!folded) for (const sg of buildGroups(sp, view.subGroupCfg || {}, g.rows)) {
      const fk = g.key + '|' + sg.key, f2 = groupFolded(dbp, view, true, fk)
      const se = h('div', { class: 'db-grp sub' + (f2 ? ' folded leaf' : ''), dataset: { g: g.key, s: sg.key } }, groupHead(dbp, view, sp, sg, true, fk, edit, f2, g.key, sg.key))
      if (!f2) fill(se, sg.rows, g.key, sg.key)
      el.append(se)
    }
    body.append(el)
  }
  return true
}
/** Whether any "+" of a group (the header's +, an expanded group's "+ New") was drawn in the grouped body -- if so, the body-bottom "+ New" would duplicate it and is removed. */
const groupHasAdd = (body, grouped) => !!grouped && !!body.querySelector('.db-grp')
/** Dragging rows in a grouped table, list or gallery: change to the dropped group's value and (unless sorted) move the order too */
function onGroupDrag(e, dbId, viewId, rowId, el, click = null) {
  const root = el.closest('.db-body'), src = el.closest('.db-grp.leaf')
  if (!root || !src) return
  const from = { g: src.dataset.g, s: src.dataset.s }, grid = root.classList.contains('db-gallery-g')
  let moved = false
  window.addEventListener('pointerup', () => { if (moved) DBG.dragAt = Date.now() }, { once: true, capture: true })
  dbDrag(e, {
    ghost: () => (pageById(rowId) || {}).title || tt('Untitled'),
    click,
    locate: (x, y, line) => {
      moved = true
      for (const c of root.querySelectorAll('.drop-on')) c.classList.remove('drop-on')
      line.hidden = true; line.style.height = ''
      const grp = Array.from(root.querySelectorAll('.db-grp.leaf')).find((c) => { const b = c.getBoundingClientRect(); return y >= b.top && y <= b.bottom })
      if (!grp) return null
      grp.classList.add('drop-on')
      const view = viewOf(dbId, viewId)
      const items = Array.from(grp.querySelectorAll('.db-tr[data-row], .db-li[data-row], .db-gcard[data-row]')).filter((c) => c.dataset.row !== rowId)
      let ref = null, after = false
      for (const c of items) { const b = c.getBoundingClientRect(); if (grid ? y < b.top || (y <= b.bottom && x < b.left + b.width / 2) : y < b.top + b.height / 2) { ref = c; break } }
      if (!ref && items.length) { ref = items[items.length - 1]; after = true }
      if (ref && view && !view.sorts.length) {
        const b = ref.getBoundingClientRect()
        if (grid) { line.hidden = false; Object.assign(line.style, { left: Math.round((after ? b.right + 6 : b.left - 8)) + 'px', top: b.top + 'px', width: '3px', height: b.height + 'px' }) }
        else { const rb = root.getBoundingClientRect(), left = Math.max(b.left, rb.left) + (ref.classList.contains('db-tr') ? 26 : 0); showLine(line, { left, width: Math.min(b.right, rb.right) - left }, after ? b.bottom : b.top) }
      }
      return { g: grp.dataset.g, s: grp.dataset.s, ref: ref ? ref.dataset.row : null, after }
    },
    drop: (t) => dbCommit(() => {
      const dbp = dbPageOf(dbId), view = viewOf(dbId, viewId), row = pageById(rowId)
      if (!dbp || !view || !row) return
      groupDrop(dbp, view, row, t, from)
      if (t.ref && !view.sorts.length) moveRowPage(rowId, t.ref, t.after)
    }),
  })
}
/** Group settings popover: grouping property, unit, sort, hide empty groups, per-group display, subgroup, header calculation */
function openGroupPop(dbId, viewId, anchor) {
  if (viewLockGuard(dbId, viewId)) return
  openPop(anchor, () => {
    const dbp = dbPageOf(dbId), view = viewOf(dbId, viewId)
    if (!view) return null
    const V = () => viewOf(dbId, viewId)
    const box = h('div', { class: 'gpop' })
    if (!GROUP_VIEWS.has(view.type)) { box.append(h('div', { class: 'faint pad' }, tt('Grouping isn’t available in this view.'))); return box }
    const propPairs = dbp.db.props.map((x) => [x.id, x.name, DB_TYPES[x.type].icon])
    const rows = viewRows(dbp, view, '')
    const line = (label, ctl) => h('label', { class: 'row' }, h('span', { class: 'lb' }, label), ctl)
    const part = (sub) => {
      const gk = sub ? 'subGroup' : 'group', ck = gk + 'Cfg', p = propById(dbp, view[gk]), cfg = view[ck] || {}
      const setCfg = (fn) => popCommit(() => { const v = V(), c = v[ck] || (v[ck] = {}); fn(c); if (!Object.keys(c).length) delete v[ck] })
      const rekey = (c) => { delete c.collapsed; delete c.hidden } // Group keys change when the grouping way changes
      const pairs = [...(sub || view.type !== 'board' ? [['', tt('None')]] : []), ...propPairs.filter(([id]) => !sub || id !== view.group)]
      box.append(h('div', { class: 'sec' }, sub ? (view.type === 'board' ? tt('Sub-group (rows)') : tt('Sub-group')) : tt('Group')),
        line(tt('Group by'), popSel(pairs, view[gk] || '', (id) => popCommit(() => { const v = V(); if (id) v[gk] = id; else delete v[gk]; delete v[ck]; dbViewFix(dbPageOf(dbId).db, v) }))))
      if (!p) return
      const kind = opKind(p)
      if (kind === 'date') box.append(line(tt('Unit'), popSel(GROUP_DATE_UNITS, dateUnit(cfg), (u) => setCfg((c) => { c.by = u; rekey(c) }))))
      else if (kind === 'number') {
        const steps = [['0', tt('Exact value')], ['1', '1'], ['10', '10'], ['100', '100'], ['1000', '1,000'], ['10000', '10,000']]
        if (numStep(cfg) && !steps.some(([k]) => k === String(numStep(cfg)))) steps.push([String(numStep(cfg)), String(numStep(cfg))])
        box.append(line(tt('Interval'), popSel(steps, String(numStep(cfg)), (s) => setCfg((c) => { if (+s) c.step = +s; else delete c.step; rekey(c) }))))
      } else if (p.type === 'status') { // Status groups per option, or per group (to do . in progress . done)
        box.append(line(tt('Grouping'), popSel([['opt', tt('Each option')], ['group', tt('Each status group')]], cfg.by === 'group' ? 'group' : 'opt', (m) => setCfg((c) => { if (m === 'group') c.by = 'group'; else delete c.by; rekey(c) }))))
      } else if (kind !== 'option' && kind !== 'multi' && kind !== 'checkbox' && p.type !== 'relation') {
        box.append(line(tt('Grouping'), popSel(GROUP_TEXT_MODES, cfg.by === 'alpha' ? 'alpha' : 'exact', (m) => setCfg((c) => { if (m === 'alpha') c.by = 'alpha'; else delete c.by; rekey(c) }))))
      }
      box.append(line(tt('Sort'), popSel(GROUP_SORTS, cfg.sort || '', (s) => setCfg((c) => { if (s) c.sort = s; else delete c.sort }))))
      const he = h('input', { type: 'checkbox' })
      he.checked = !!cfg.hideEmpty
      he.addEventListener('change', () => setCfg((c) => { if (he.checked) c.hideEmpty = true; else delete c.hideEmpty }))
      box.append(h('label', { class: 'row ptog' }, he, tt('Hide empty groups')))
      const all = buildGroups(p, { ...cfg, hidden: [], hideEmpty: false }, rows, { none: view.type === 'board' && !sub, emptyFirst: view.type === 'board' && !sub })
      if (all.length) {
        const hidden = new Set(cfg.hidden || []), list = h('div', { class: 'glist' })
        for (const g of all.slice(0, 60)) {
          const ck2 = h('input', { type: 'checkbox' })
          ck2.checked = !hidden.has(g.key)
          ck2.addEventListener('change', () => setCfg((c) => { const s = new Set(c.hidden || []); if (ck2.checked) s.delete(g.key); else s.add(g.key); if (s.size) c.hidden = [...s]; else delete c.hidden }))
          list.append(h('label', { class: 'row ptog' }, ck2, groupLabel(p, g), h('span', { class: 'faint' }, String(g.rows.length))))
        }
        box.append(h('div', { class: 'sec' }, sub ? tt('Visible sub-groups') : tt('Visible groups')), list)
      }
    }
    part(false)
    if (propById(dbp, view.group)) {
      if (view.type !== 'timeline') part(true)
      const cc = view.colCalc || {}, cp = propById(dbp, cc.prop)
      box.append(h('div', { class: 'sec' }, view.type === 'board' ? tt('Column header calculation') : tt('Group header calculation')),
        line(tt('Property'), popSel([['', tt('Row count')], ...propPairs], cp ? cp.id : '', (pid) => popCommit(() => {
          const v = V(), np = pid && propById(dbPageOf(dbId), pid)
          if (np) v.colCalc = { prop: pid, fn: calcDefault(np) }; else delete v.colCalc
        }))))
      if (cp) box.append(line(tt('Calculate'), popSel(calcsFor(cp).map((id) => [id, CALCS[id].label]), cc.fn, (fn) => popCommit(() => { const v = V(); if (v.colCalc) v.colCalc.fn = fn }))))
    }
    return box
  }, { cls: 'wide' })
}

