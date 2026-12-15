// ---- Chart . form . timeline views: shared -------------------------------------------------
// Fields attached to a view (all optional. Defaults applied on read when absent -- compatible with 1.3.0 documents):
//  - chart:     view.chart = { kind, x, xUnit, y, agg, group, sort, omitEmpty, legend, values, grid, palette, height }
//  - form:      view.form = { title, desc, fields: [{ prop, label?, desc?, required? }] }
//  - timeline:  view.date (start date property) . view.group (group, optional) . view.timeline = { end, unit, cols: [property ids], table }
//  View state (form configure/fill mode and in-progress input, timeline scroll position) is not stored in the document.
Object.assign(VIEW_TYPES, { chart: { label: tt('Chart'), icon: 'chart-column' }, form: { label: tt('Form'), icon: 'clipboard-list' }, timeline: { label: tt('Timeline'), icon: 'chart-gantt' } })
/** Properties made together per view kind when a new DB is created from the slash menu */
const DB_SEED_PROPS = {
  chart: () => [{ id: uid('c'), name: tt('Status'), type: 'status', options: statusDefault() }],
  timeline: () => [{ id: uid('c'), name: tt('Date'), type: 'date' }],
}
const VX = { form: new Map(), tl: new Map(), full: null }
const SVGNS = 'http://www.w3.org/2000/svg'
function sv(tag, attrs, ...kids) {
  const el = document.createElementNS(SVGNS, tag)
  if (attrs) for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v)
    else el.setAttribute(k, v)
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid instanceof Node ? kid : String(kid))
  return el
}
/** When an element is attached and sized, and whenever its width changes, call fn(width). Detached elements stop being observed. */
const sizeCbs = new WeakMap()
const sizeObs = typeof ResizeObserver === 'function' ? new ResizeObserver((entries) => {
  for (const en of entries) {
    const el = en.target, rec = sizeCbs.get(el)
    if (!rec) { sizeObs.unobserve(el); continue }
    if (!el.isConnected) { if (rec.seen) { sizeObs.unobserve(el); sizeCbs.delete(el) } continue }
    rec.seen = true
    const w = Math.floor(en.contentRect.width)
    if (w > 0 && w !== rec.w) { rec.w = w; rec.fn(w) }
  }
}) : null
function onSized(el, fn) {
  if (!sizeObs) { setTimeout(() => fn(el.clientWidth || 640), 0); return }
  sizeCbs.set(el, { fn, w: -1, seen: false })
  sizeObs.observe(el)
}
/**
 * Date value -> { start, end }. Views pass only through here even when a date property gains a period (start~end).
 * Accepted shapes: 'YYYY-MM-DD[THH:MM]' . { start, end } . [start, end] . 'start/end' . 'start~end'
 */
function dateRangeOf(v) {
  let s = '', e = ''
  if (isObj(v)) { s = str(v.start) || str(v.from) || str(v.date); e = str(v.end) || str(v.to) }
  else if (Array.isArray(v)) { s = str(v[0]); e = str(v[1]) }
  else { const r = /^\d{4}-\d{2}-\d{2}[^\s~/→]*(\/\d{4}-\d{2}-\d{2}\S*)?$/.test(str(v)) ? dateRange(v) : null // A date property's period value ('start/end') follows the same rules as dateRange
    if (r) return r
    const m = str(v).match(/^(\d{4}-\d{2}-\d{2}[^\s~/]*)\s*(?:~|\/|→)\s*(\d{4}-\d{2}-\d{2}\S*)$/); if (m) { s = m[1]; e = m[2] } else s = str(v) }
  if (e && datePart(e) < datePart(s)) e = ''
  return { start: s, end: e }
}
/** Value with start/end replaced, keeping the original value's shape */
function withDateRange(old, start, end) {
  if (isObj(old)) { const o = { ...old, start }; if (end) o.end = end; else delete o.end; return o }
  if (Array.isArray(old)) return end ? [start, end] : [start]
  const m = str(old).match(/^\d{4}-\d{2}-\d{2}[^\s~/]*(\s*(?:~|\/|→)\s*)\d{4}-/)
  return end ? start + (m ? m[1] : '/') + end : start // A date property's period is 'start/end'
}
const dayNum = (s) => { const m = str(s).match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? Math.round(Date.UTC(+m[1], +m[2] - 1, +m[3]) / 864e5) : null }
const dayDate = (n) => new Date(n * 864e5)
const dayStr = (n) => { const d = dayDate(n); return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}` }
/** Keep the time part ('T09:00') when moving a date */
const keepTime = (old, d) => { const m = str(old).match(/^\d{4}-\d{2}-\d{2}(T[\d:.]+)$/); return d + (m ? m[1] : '') }
const hasOptions = (p) => !!p && Array.isArray(p.options)
const groupableProp = (p) => hasOptions(p) && p.type !== 'multi_select'

function normalizeViewExtra(v, ids) {
  if (isObj(v.chart)) {
    const c = { ...v.chart }
    for (const k of ['x', 'group']) if (c[k] && !ids.has(c[k])) delete c[k]
    if (c.y && c.y !== 'count' && !ids.has(c.y)) delete c.y
    v.chart = c
  } else delete v.chart
  if (isObj(v.form)) {
    const f = { ...v.form }
    if (Array.isArray(f.fields)) {
      const seen = new Set()
      f.fields = f.fields.filter((q) => isObj(q) && ids.has(q.prop) && !seen.has(q.prop) && seen.add(q.prop)).map((q) => ({ ...q, prop: q.prop }))
    } else delete f.fields
    v.form = f
  } else delete v.form
  if (isObj(v.timeline)) {
    const t = { ...v.timeline }
    if (t.end && !ids.has(t.end)) delete t.end
    t.cols = (Array.isArray(t.cols) ? t.cols : []).filter((x) => ids.has(x) && x !== 'title')
    v.timeline = t
  } else delete v.timeline
}
function initViewExtra(v, props) {
  if (v.type === 'timeline') {
    const ds = props.filter((p) => p.type === 'date')
    if (ds[0]) v.date = ds[0].id
    v.timeline = { unit: 'month', cols: [] }
    if (ds[1]) v.timeline.end = ds[1].id
  }
}
function ensureViewDepsExtra(db, v) {
  if (v.type === 'timeline' && !db.props.some((p) => p.id === v.date && p.type === 'date')) {
    let d = db.props.find((p) => p.type === 'date')
    if (!d) { d = { id: uid('c'), name: tt('Date'), type: 'date' }; db.props.push(d) }
    v.date = d.id
  }
}
function viewDropPropExtra(v, propId) {
  if (v.chart) { if (v.chart.x === propId) delete v.chart.x; if (v.chart.y === propId) delete v.chart.y; if (v.chart.group === propId) delete v.chart.group }
  if (v.form && Array.isArray(v.form.fields)) v.form.fields = v.form.fields.filter((q) => q.prop !== propId)
  if (v.timeline) { if (v.timeline.end === propId) delete v.timeline.end; if (Array.isArray(v.timeline.cols)) v.timeline.cols = v.timeline.cols.filter((x) => x !== propId) }
}
/** "New" in the view bar: true when handled */
function newRowExtra(dbId, viewId, view) {
  if (view.type === 'timeline') {
    const dp = propById(dbPageOf(dbId), view.date)
    addRow(dbId, viewId, { preset: dp ? { [dp.id]: ymd(new Date()) } : {}, edit: true })
    return true
  }
  if (view.type === 'form') { const st = formState(dbId, viewId); st.mode = 'fill'; st.done = false; refreshDb(dbId, true); focusForm(document.querySelector(`${dbRootSel(dbId, viewId)} .fm-card`)); return true }
  return false
}
/** View settings popover: setting rows per new view kind. The "property display" list means nothing in these views and is omitted. */
function viewSettingsExtra(box, dbId, viewId) {
  const dbp = dbPageOf(dbId), view = viewOf(dbId, viewId)
  if (!dbp || !view || !VIEW_SETTINGS[view.type]) return
  for (const el of Array.from(box.children)) if (el.classList.contains('ptog') || (el.classList.contains('sec') && el.textContent === tt('Property visibility'))) el.remove()
  VIEW_SETTINGS[view.type](box, dbp, view, dbId, viewId)
}
const setRow = (label, control) => h('label', { class: 'row' }, h('span', { class: 'lb' }, label), control)
function setToggle(label, on, onchange) {
  const ck = h('input', { type: 'checkbox' })
  ck.checked = !!on
  ck.addEventListener('change', () => onchange(ck.checked))
  return h('label', { class: 'row xtog' }, ck, label)
}
const propPairs = (props) => props.map((p) => [p.id, p.name, (DB_TYPES[p.type] || {}).icon])

