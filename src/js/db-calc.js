// ---- Column calculations --------------------------------------------------------------------
// view.calc = { property id: calculation name } (table footer line and per group). view.colCalc = { prop, fn } (board columns, group headers; row count if absent).
const CALCS = {
  count_all: { label: tt('Count all'), short: tt('Count'), sec: tt('Count') },
  count_values: { label: tt('Count values'), short: tt('Value', null, 'calc'), sec: tt('Count') },
  unique: { label: tt('Count unique values'), short: tt('Unique', null, 'calc'), sec: tt('Count') },
  empty: { label: tt('Count empty'), short: tt('Empty'), sec: tt('Count') },
  not_empty: { label: tt('Count not empty'), short: tt('Not empty', null, 'calc'), sec: tt('Count') },
  percent_empty: { label: tt('Percent empty'), short: tt('Empty'), sec: tt('Percent') },
  percent_not_empty: { label: tt('Percent not empty'), short: tt('Not empty', null, 'calc'), sec: tt('Percent') },
  sum: { label: tt('Sum'), sec: tt('Number'), kind: 'number' },
  average: { label: tt('Average'), sec: tt('Number'), kind: 'number' },
  median: { label: tt('Median'), sec: tt('Number'), kind: 'number' },
  min: { label: tt('Min'), sec: tt('Number'), kind: 'number' },
  max: { label: tt('Max'), sec: tt('Number'), kind: 'number' },
  range: { label: tt('Range'), sec: tt('Number'), kind: 'number' },
  earliest: { label: tt('Earliest date'), short: tt('Earliest', null, 'calc'), sec: tt('Date'), kind: 'date' },
  latest: { label: tt('Latest date'), short: tt('Latest', null, 'calc'), sec: tt('Date'), kind: 'date' },
  date_range: { label: tt('Date range'), short: tt('Span', null, 'calc'), sec: tt('Date'), kind: 'date' },
  checked: { label: tt('Count checked'), short: tt('Checked'), sec: tt('Checkbox'), kind: 'checkbox' },
  unchecked: { label: tt('Count unchecked'), short: tt('Unchecked'), sec: tt('Checkbox'), kind: 'checkbox' },
  percent_checked: { label: tt('Percent checked'), short: tt('Checked'), sec: tt('Checkbox'), kind: 'checkbox' },
  percent_unchecked: { label: tt('Percent unchecked'), short: tt('Unchecked'), sec: tt('Checkbox'), kind: 'checkbox' },
}
/** Calculations available for that property. Checkbox gets only its own entry because an empty value means unchecked. */
function calcsFor(p) {
  if (p.type === 'button') return [] // Buttons have no value
  const kind = opKind(p)
  return Object.keys(CALCS).filter((id) => { const k = CALCS[id].kind; return k ? k === kind : kind !== 'checkbox' || id === 'count_all' })
}
const calcDefault = (p) => ({ number: 'sum', checkbox: 'checked' }[opKind(p)] || 'count_values')
const hasCalc = (view) => isObj(view.calc) && Object.keys(view.calc).length > 0
function calcValue(p, rows, fn) {
  const n = rows.length
  const pct = (a) => (n ? Math.round((a / n) * 1000) / 10 : 0) + '%'
  const filled = () => rows.filter((r) => !isEmptyVal(r, p))
  const num = (x) => fmtNumber(+x.toPrecision(12), p.format)
  switch (fn) {
    case 'count_all': return String(n)
    case 'count_values': return String(filled().reduce((a, r) => { const v = propVal(r, p); return a + (Array.isArray(v) ? v.length : 1) }, 0))
    case 'unique': {
      const set = new Set()
      for (const r of filled()) { const v = propVal(r, p); if (Array.isArray(v)) for (const x of v) set.add(isObj(x) ? JSON.stringify(x) : String(x)); else set.add(valText(r, p)) }
      return String(set.size)
    }
    case 'empty': return String(n - filled().length)
    case 'not_empty': return String(filled().length)
    case 'percent_empty': return pct(n - filled().length)
    case 'percent_not_empty': return pct(filled().length)
    case 'checked': return String(rows.filter((r) => !!propVal(r, p)).length)
    case 'unchecked': return String(rows.filter((r) => !propVal(r, p)).length)
    case 'percent_checked': return pct(rows.filter((r) => !!propVal(r, p)).length)
    case 'percent_unchecked': return pct(rows.filter((r) => !propVal(r, p)).length)
    case 'earliest': case 'latest': case 'date_range': {
      const ds = rows.map((r) => dateOf(r, p)).filter(Boolean).sort(), de = rows.map((r) => dateEndOf(r, p)).filter(Boolean).sort() // A period is start ~ end
      if (!ds.length) return ''
      if (fn !== 'date_range') return fmtDate(fn === 'earliest' ? ds[0] : de[de.length - 1])
      const t = (d) => { const [y, m, dd] = datePart(d).slice(0, 10).split('-').map(Number); return [y, m, dd].every(Number.isFinite) ? Date.UTC(y, m - 1, dd) : NaN }
      const span = Math.round((t(de[de.length - 1]) - t(ds[0])) / 864e5)
      return Number.isFinite(span) ? tt('{n} days', { n: Math.max(0, span) }) : ''
    }
    default: {
      const xs = rows.map((r) => numOf(r, p)).filter((x) => x !== null).sort((a, b) => a - b)
      if (!xs.length) return ''
      const sum = xs.reduce((a, b) => a + b, 0), mid = xs.length >> 1
      switch (fn) {
        case 'sum': return num(sum)
        case 'average': return num(Math.round((sum / xs.length) * 1e4) / 1e4)
        case 'median': return num(xs.length % 2 ? xs[mid] : (xs[mid - 1] + xs[mid]) / 2)
        case 'min': return num(xs[0])
        case 'max': return num(xs[xs.length - 1])
        case 'range': return num(xs[xs.length - 1] - xs[0])
        default: return ''
      }
    }
  }
}
/** Number for a board column or group header: row count when no calculation is chosen */
function groupCalcText(dbp, view, rows) {
  const cc = view.colCalc, p = cc && propById(dbp, cc.prop), def = p && CALCS[cc.fn]
  return def ? `${def.short || def.label} ${calcValue(p, rows, cc.fn) || '–'}` : String(rows.length)
}
/** The table's totals row (very bottom = all visible rows, group end = that group's rows) */
function calcRow(dbp, view, props, rows, edit, cls = '') {
  const tr = h('div', { class: 'db-tr db-calc' + (cls ? ' ' + cls : '') }, h('div', { class: 'db-gut' }))
  for (const p of props) {
    const fn = (view.calc || {})[p.id], def = fn && CALCS[fn]
    tr.append(h('div', { class: 'db-tf' + (edit ? ' ed' : ''), style: `width:${colW(view, p)}px`, dataset: { prop: p.id }, title: def ? `${p.name}: ${def.label}` : edit ? tt('Click to choose a calculation') : null,
      onclick: edit ? (e) => openCalcMenu(dbp.id, view.id, p.id, e.currentTarget) : null },
    def ? [h('span', { class: 'cl' }, def.short || def.label), h('b', null, calcValue(p, rows, fn) || '–')] : edit ? h('span', { class: 'ch' }, tt('Calculate')) : null))
  }
  return tr
}
function openCalcMenu(dbId, viewId, propId, anchor) {
  const dbp = dbPageOf(dbId), view = viewOf(dbId, viewId), p = dbp && propById(dbp, propId)
  if (!p || !view || viewLockGuard(dbId, viewId)) return
  const cur = (view.calc || {})[propId] || ''
  const set = (fn) => dbCommit(() => {
    const v = viewOf(dbId, viewId)
    if (!v) return
    if (!isObj(v.calc)) v.calc = {}
    if (fn) v.calc[propId] = fn; else delete v.calc[propId]
    if (!Object.keys(v.calc).length) delete v.calc
  })
  const items = [{ label: tt('None'), icon: cur ? '' : '✓', action: () => set('') }]
  let sec = ''
  for (const id of calcsFor(p)) {
    if (CALCS[id].sec !== sec) { sec = CALCS[id].sec; items.push({ section: sec }) }
    items.push({ label: CALCS[id].label, icon: cur === id ? '✓' : '', action: () => set(id) })
  }
  openMenu(anchor.getBoundingClientRect(), items, { keyboard: true })
}
/** Clean up when the properties/options a view's filters, groups and calculations point to have vanished or changed type (called inside a commit or during normalization) */
function dbViewFix(db, v) {
  const byId = new Map(db.props.map((p) => [p.id, p]))
  if (!byId.has(v.freezeCol)) delete v.freezeCol
  if (v.wrapCols) {
    v.wrapCols = v.wrapCols.filter((id) => byId.has(id))
    if (!v.wrapCols.length) delete v.wrapCols
  }
  if (v.pinnedCols) {
    v.pinnedCols = v.pinnedCols.filter((id) => byId.has(id))
    if (!v.pinnedCols.length) delete v.pinnedCols
  }
  // A formula/rollup result type is known only by computing a row's value. While the document is loading (a DB not yet in S.doc) it cannot be known, so that property's conditions and calculations are left as-is.
  const live = !!(S.doc && Array.isArray(S.doc.pages) && S.doc.pages.some((d) => d.db && d.db.props === db.props))
  const unsure = (p) => !live && (p.type === 'formula' || p.type === 'rollup')
  v.filters = filterPrune(Array.isArray(v.filters) ? v.filters : [], (f) => {
    const p = byId.get(f.prop)
    if (!p) return false
    if (unsure(p)) return true
    const kind = opKind(p), ops = FILTER_OPS[kind]
    if (ops && !ops.some(([k]) => k === f.op)) return false
    if (p.type === 'status' && /^g:(todo|doing|done)$/.test(str(f.value))) return true // Filter by status group
    if (PERSON_TYPES.has(p.type)) return true // Members are per document (while loading, S.doc is another document): an unknown person simply matches no row
    return !((kind === 'option' || kind === 'multi') && f.value && !optOf(p, f.value))
  })
  if (!byId.has(v.group)) delete v.group
  if (!v.group || v.subGroup === v.group || !byId.has(v.subGroup)) delete v.subGroup
  if (!v.group) delete v.groupCfg
  if (!v.subGroup) delete v.subGroupCfg
  if (isObj(v.calc)) {
    for (const [k, fn] of Object.entries(v.calc)) { const p = byId.get(k); if (!p || (unsure(p) ? !CALCS[fn] : !calcsFor(p).includes(fn))) delete v.calc[k] }
    if (!Object.keys(v.calc).length) delete v.calc
  } else delete v.calc
  const cp = isObj(v.colCalc) && byId.get(v.colCalc.prop)
  if (!cp || !calcsFor(cp).includes(v.colCalc.fn)) delete v.colCalc
}
function normGroupCfg(c) {
  if (!isObj(c)) return null
  const out = {}
  if (typeof c.by === 'string' && c.by) out.by = c.by
  if (Number.isFinite(c.step) && c.step > 0) out.step = c.step
  if (c.sort === 'asc' || c.sort === 'desc') out.sort = c.sort
  if (c.hideEmpty) out.hideEmpty = true
  for (const k of ['collapsed', 'hidden']) { const a = (Array.isArray(c[k]) ? c[k] : []).filter((x) => typeof x === 'string'); if (a.length) out[k] = a }
  return Object.keys(out).length ? out : null
}
/** Normalize: group, subgroup and calculation fields (filters go through normFilterNodes) */
function normViewGroupCalc(v, props) {
  for (const k of ['groupCfg', 'subGroupCfg']) { const c = normGroupCfg(v[k]); if (c) v[k] = c; else delete v[k] }
  if (typeof v.subGroup !== 'string') delete v.subGroup
  if (isObj(v.calc)) v.calc = Object.fromEntries(Object.entries(v.calc).filter(([, fn]) => typeof fn === 'string')); else delete v.calc
  if (isObj(v.colCalc)) v.colCalc = { prop: str(v.colCalc.prop), fn: str(v.colCalc.fn) }; else delete v.colCalc
  dbViewFix({ props }, v)
}

