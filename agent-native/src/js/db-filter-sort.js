// ---- Filter and sort ----------------------------------------------------------------
// [operator id (stored value), display name]. Display names are translated in the 'filter::' context.
const FILTER_OPS = {
  text: [['contains', tt('Contains', null, 'filter')], ['not_contains', tt('Does not contain', null, 'filter')], ['is', tt('Is', null, 'filter')], ['is_not', tt('Is not', null, 'filter')], ['starts', tt('Starts with', null, 'filter')], ['empty', tt('Empty', null, 'filter')], ['not_empty', tt('Is not empty', null, 'filter')]],
  number: [['eq', '='], ['ne', '≠'], ['gt', '>'], ['lt', '<'], ['ge', '≥'], ['le', '≤'], ['empty', tt('Empty', null, 'filter')], ['not_empty', tt('Is not empty', null, 'filter')]],
  option: [['is', tt('Is', null, 'filter')], ['is_not', tt('Is not', null, 'filter')], ['empty', tt('Empty', null, 'filter')], ['not_empty', tt('Is not empty', null, 'filter')]],
  multi: [['has', tt('Contains', null, 'filter')], ['has_not', tt('Does not contain', null, 'filter')], ['empty', tt('Empty', null, 'filter')], ['not_empty', tt('Is not empty', null, 'filter')]],
  date: [['is', tt('Is', null, 'filter')], ['before', tt('Previous', null, 'filter')], ['after', tt('Is after', null, 'filter')], ['on_before', tt('Is on or before', null, 'filter')], ['on_after', tt('Is on or after', null, 'filter')], ['empty', tt('Empty', null, 'filter')], ['not_empty', tt('Is not empty', null, 'filter')]],
  checkbox: [['checked', tt('Checked', null, 'filter')], ['unchecked', tt('Unchecked', null, 'filter')]],
}
const NO_VALUE_OPS = new Set(['empty', 'not_empty', 'checked', 'unchecked'])
// Relative dates for the date filter (stored value = same name as the Notion API): [display name, translation pattern, unit (d days . m months)]. Resolved against today each time it filters
const DATE_REL = { today: [tt('Today'), 0, 'd'], yesterday: [tt('Yesterday'), -1, 'd'], tomorrow: [tt('Tomorrow'), 1, 'd'],
  one_week_ago: [tt('1 week ago'), -7, 'd'], one_week_from_now: [tt('1 week from now'), 7, 'd'], one_month_ago: [tt('1 month ago'), -1, 'm'],
  one_month_from_now: [tt('1 month from now'), 1, 'm'], one_year_ago: [tt('1 year ago'), -12, 'm'], one_year_from_now: [tt('1 year from now'), 12, 'm'] }
const isRelDate = (v) => typeof v === 'string' && Object.hasOwn(DATE_REL, v)
function relDateYmd(v) {
  const [, n, unit] = DATE_REL[v], d = new Date()
  if (unit === 'm') { const day = d.getDate(); d.setDate(1); d.setMonth(d.getMonth() + n); d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate())) }
  else d.setDate(d.getDate() + n)
  return ymd(d)
}
/** Date filter value -> date to compare against (YYYY-MM-DD). Relative dates are relative to today */
const filterDate = (v) => (isRelDate(v) ? relDateYmd(v) : datePart(v))
/** Display text of a date filter value */
const filterDateText = (v) => (isRelDate(v) ? DATE_REL[v][0] : fmtDate(v))
/** Filter operator kind. Takes a property (recommended -- resolves formula/rollup result types) or a type name. */
function opKind(type) {
  if (isObj(type)) type = effType(type)
  return { number: 'number', select: 'option', status: 'option', multi_select: 'multi', person: 'multi', created_by: 'multi', last_edited_by: 'multi', date: 'date', created_time: 'date', last_edited_time: 'date', checkbox: 'checkbox' }[type] || 'text'
}
const opLabel = (type, op) => (FILTER_OPS[opKind(type)].find(([k]) => k === op) || [op, op])[1]
function matchFilter(row, p, f) {
  const kind = opKind(p), v = propVal(row, p)
  const isEmpty = v == null || v === '' || (Array.isArray(v) && !v.length) || (kind === 'checkbox' && !v)
  if (f.op === 'empty') return isEmpty
  if (f.op === 'not_empty') return !isEmpty
  switch (kind) {
    case 'checkbox': return f.op === 'unchecked' ? !v : !!v
    case 'number': {
      if (f.value === '' || f.value == null) return true
      const a = Number(v), b = Number(f.value)
      if (isEmpty || !Number.isFinite(a)) return false
      return { eq: a === b, ne: a !== b, gt: a > b, lt: a < b, ge: a >= b, le: a <= b }[f.op] ?? true
    }
    case 'option': {
      if (!f.value) return true
      const g = str(f.value).startsWith('g:') // Filter by status group: 'g:todo' | 'g:doing' | 'g:done'
      const same = g ? !!optOf(p, v) && statusGroup(optOf(p, v)) === f.value.slice(2) : v === f.value
      return f.op === 'is_not' ? !same : same
    }
    case 'multi': { if (!f.value) return true; const has = Array.isArray(v) && v.includes(f.value); return f.op === 'has_not' ? !has : has }
    case 'date': {
      const b = filterDate(f.value)
      if (!b) return true
      const a = datePart(v), z = dateEndPart(v) // For a period, start a ~ end z
      if (!a) return false
      return { is: a <= b && b <= z, before: a < b, after: z > b, on_before: a <= b, on_after: z >= b }[f.op] ?? true
    }
    default: {
      const b = String(f.value ?? '').toLowerCase()
      if (!b) return true
      const a = valText(row, p).toLowerCase()
      return { contains: a.includes(b), not_contains: !a.includes(b), is: a === b, is_not: a !== b, starts: a.startsWith(b) }[f.op] ?? true
    }
  }
}
function sortKey(row, p) {
  const v = propVal(row, p)
  switch (effType(p)) {
    case 'number': case 'unique_id': { const n = Number(v); return v === '' || v == null || !Number.isFinite(n) ? null : n }
    case 'select': { const i = (p.options || []).findIndex((o) => o.id === v); return i < 0 ? null : i }
    case 'status': { const i = (p.options || []).findIndex((o) => o.id === v); return i < 0 ? null : Object.keys(STATUS_GROUPS).indexOf(statusGroup(p.options[i])) * 10000 + i }
    case 'checkbox': return v ? 1 : 0
    case 'date': case 'created_time': case 'last_edited_time': return v ? str(v) : null
    default: { const t = valText(row, p); return t || null }
  }
}
function cmpKeys(a, b, desc) {
  if (a === null && b === null) return 0
  if (a === null) return 1 // Empty values always go last, regardless of direction
  if (b === null) return -1
  const c = typeof a === 'number' && typeof b === 'number' ? a - b : cmpText(a, b)
  return desc ? -c : c
}
function viewRows(dbp, view, query = '') {
  const props = new Map(dbp.db.props.map((p) => [p.id, p]))
  let rows = dbRows(dbp)
  rows = filterRows(rows, view, props)
  const q = query.trim().toLowerCase()
  if (q) rows = rows.filter((r) => dbp.db.props.some((p) => valText(r, p).toLowerCase().includes(q)))
  if (view.sorts.length) {
    rows = rows.map((r, i) => [r, i]).sort((x, y) => {
      for (const s of view.sorts) { const p = props.get(s.prop); if (!p) continue; const c = cmpKeys(sortKey(x[0], p), sortKey(y[0], p), s.desc); if (c) return c }
      return x[1] - y[1]
    }).map((x) => x[0])
  }
  return subViewRows(dbp, view, rows)
}
const visibleProps = (dbp, view) => orderedProps(dbp, view).filter((p) => p.type === 'title' || !view.hidden.includes(p.id))

// ---- Filter groups (and/or) ------------------------------------------------------
// view.filters = [node...]. Node = condition { prop, op, value } | group { group: 'and'|'or', items: [node...] }.
// The conjunction joining the top-level line is stored as view.filterOp (only when 'or'). A flat 1.3.0 array reads unchanged as an "and of conditions only".
const FILTER_DEPTH = 3 // Number of group levels, including the top
const isFilterGroup = (n) => isObj(n) && Array.isArray(n.items)
function normFilterNodes(list, ids, depth = 1) {
  const out = []
  for (const f of Array.isArray(list) ? list : []) {
    if (!isObj(f)) continue
    if (Array.isArray(f.items)) { if (depth < FILTER_DEPTH) out.push({ group: f.group === 'or' ? 'or' : 'and', items: normFilterNodes(f.items, ids, depth + 1) }) }
    else if (ids.has(f.prop)) out.push({ prop: f.prop, op: str(f.op) || 'contains', value: typeof f.value === 'string' || typeof f.value === 'number' ? f.value : '' })
  }
  return out
}
/** A condition with no value yet counts as absent (so an "or" group does not pass everything) */
const filterActive = (f) => NO_VALUE_OPS.has(f.op) || (f.value !== '' && f.value != null)
/** Whether a node matches a row. Conditions counted as absent and empty groups yield null */
function matchFilterNode(row, n, props) {
  if (isFilterGroup(n)) return matchFilterList(row, n.items, n.group, props)
  const p = props.get(n.prop)
  return p && filterActive(n) ? !!matchFilter(row, p, n) : null
}
function matchFilterList(row, items, op, props) {
  let seen = false
  for (const n of items) {
    const r = matchFilterNode(row, n, props)
    if (r === null) continue
    seen = true
    if (op === 'or' ? r : !r) return op === 'or'
  }
  return seen ? op !== 'or' : null
}
const filterRows = (rows, view, props) => rows.filter((r) => matchFilterList(r, view.filters, view.filterOp, props) !== false)
/** Conditions that must all hold (joined by "and" from the top). Used to prefill a new row's values. */
function filterAndConds(view) {
  const out = []
  const walk = (items, op) => { if (op === 'or' && items.length > 1) return; for (const n of items) { if (isFilterGroup(n)) walk(n.items, n.group); else out.push(n) } }
  walk(view.filters, view.filterOp)
  return out
}
/** path = sequence from the top. filterList is that group's items (empty path = top), filterAt is that node */
const filterList = (view, path) => path.reduce((list, i) => (list && isFilterGroup(list[i]) ? list[i].items : null), view.filters)
function filterAt(view, path) {
  if (typeof path === 'number') return view.filters[path]
  const list = filterList(view, path.slice(0, -1))
  return list ? list[path[path.length - 1]] : undefined
}
/** Remove conditions where keep(condition) is false. Groups emptied this way are removed too (originally empty groups stay). */
const filterPrune = (items, keep) => items.filter((n) => { if (!isFilterGroup(n)) return keep(n); const had = n.items.length; n.items = filterPrune(n.items, keep); return !had || n.items.length > 0 })
function filterNodeText(dbp, n) {
  if (isFilterGroup(n)) {
    const parts = n.items.map((x) => filterNodeText(dbp, x)).filter(Boolean)
    return parts.length ? `(${parts.join(' ' + (n.group === 'or' ? tt('Or', null, 'filterJoin') : tt('And', null, 'filterJoin')) + ' ')})` : ''
  }
  const p = propById(dbp, n.prop)
  if (!p || !filterActive(n)) return ''
  let val = ''
  if (!NO_VALUE_OPS.has(n.op)) {
    if (OPTION_TYPES.has(p.type) || PERSON_TYPES.has(p.type)) val = (optOf(p, n.value) || {}).name || ''
    else if (opKind(p) === 'date') val = filterDateText(n.value)
    else val = String(n.value ?? '')
  }
  return `${p.name}: ${opLabel(p, n.op)}${val ? ' ' + val : ''}`
}
/** Nested and OR filters open the whole expression as one chip. */
function filterGroupChips(dbp, view, edit, box) {
  const title = filterNodeText(dbp, { group: view.filterOp === 'or' ? 'or' : 'and', items: view.filters })
  box.append(h('button', { class: 'db-chip grp', type: 'button', disabled: !edit, title,
    onclick: (e) => openFilterPop(dbp.id, view.id, e.currentTarget) },
  svgIcon('list-filter'), tt('{n} rules', { n: view.filters.length }), svgIcon('chevron-down')))
}
/** One level of the filter editor (recursive). path = this group's position */
function filterListEl(dbId, viewId, path) {
  const dbp = dbPageOf(dbId), view = viewOf(dbId, viewId), V = () => viewOf(dbId, viewId)
  const items = filterList(view, path) || []
  const op = path.length ? filterAt(view, path).group : view.filterOp === 'or' ? 'or' : 'and'
  const setOp = (o) => popCommit(() => { const v = V(); if (path.length) filterAt(v, path).group = o; else if (o === 'or') v.filterOp = 'or'; else delete v.filterOp })
  const canNest = path.length < FILTER_DEPTH - 1
  const tip = (b, t) => { b.title = t; return b }
  const el = h('div', { class: 'flist' })
  items.forEach((n, i) => {
    const at = [...path, i]
    const lead = h('span', { class: 'fj' }, i === 0 ? tt('Where', null, 'filter') : i === 1 ? popSel([['and', tt('And')], ['or', tt('Or')]], op, setOp) : op === 'or' ? tt('Or') : tt('And'))
    const del = tip(popBtn('×', () => popCommit(() => { filterList(V(), path).splice(i, 1) }), 'x'), tt('Delete'))
    if (isFilterGroup(n)) {
      el.append(h('div', { class: 'fnode' }, lead, h('div', { class: 'fgrp' }, filterListEl(dbId, viewId, at)),
        tip(popBtn(tt('Ungroup'), () => popCommit(() => { const list = filterList(V(), path); list.splice(i, 1, ...list[i].items) }), 'x'), tt('Ungroup into separate filters')), del))
      return
    }
    const p = propById(dbp, n.prop)
    if (!p) { el.append(h('div', { class: 'fnode' }, lead, h('div', { class: 'fcond faint' }, tt('(missing property)')), del)); return }
    const propSel = popSel(dbp.db.props.map((x) => [x.id, x.name, DB_TYPES[x.type].icon]), n.prop, (pid) => popCommit(() => {
      const np = propById(dbPageOf(dbId), pid)
      filterList(V(), path)[i] = { prop: pid, op: FILTER_OPS[opKind(np)][0][0], value: '' }
    }))
    const opSel = popSel(FILTER_OPS[opKind(p)], n.op, (o) => popCommit(() => { filterAt(V(), at).op = o }))
    el.append(h('div', { class: 'fnode' }, lead, h('div', { class: 'fcond' }, propSel, opSel, filterValueControl(dbId, viewId, at, p, n)),
      canNest && tip(popBtn('⊞', () => popCommit(() => { const list = filterList(V(), path); list[i] = { group: op === 'or' ? 'and' : 'or', items: [list[i]] } }), 'x'), tt('Turn into filter group')), del))
  })
  const fresh = () => ({ prop: 'title', op: 'contains', value: '' })
  el.append(h('div', { class: 'fadd' },
    popBtn(tt('+ Add filter'), () => popCommit(() => { filterList(V(), path).push(fresh()) }), 'wide'),
    canNest && popBtn(tt('+ Add filter group'), () => popCommit(() => { filterList(V(), path).push({ group: op === 'or' ? 'and' : 'or', items: [fresh()] }) }), 'wide')))
  return el
}

