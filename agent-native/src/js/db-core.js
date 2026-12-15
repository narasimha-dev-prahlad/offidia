// ===================================================================
// E2. Database: properties, views (table, board, list, gallery, calendar), filter, sort and search, row pages, CSV
// ===================================================================
// Model
//  - DB = a page with a "db" field: { props: [{id, name, type, options?, format?}], views: [{id, name, type, sorts, filters, hidden, widths, group?, date?}] }
//  - Row = a page whose parent is a DB page. Property values live in the row's props[property id]. The title property (id "title") is the page title.
//  - Row order = order in the document pages array (shown in that order when not sorted). Row bodies are blocks, like ordinary pages.
//  - Inline DB = block { type: 'database', db: DB page id }. That DB page's parent is the page holding the block.
// View state (current view, search text, calendar month) is not stored in the document (so changing it does not change the file).
const DB_TYPES = { // label: display name (in the current language). Stored values are keys (type) (label is used only as a new property's default name).
  title: { label: tt('Title'), icon: 'type' }, text: { label: tt('Text'), icon: 'text' }, number: { label: tt('Number'), icon: 'hash' },
  select: { label: tt('Select'), icon: 'circle-chevron-down' }, multi_select: { label: tt('Multi-select'), icon: 'list' }, status: { label: tt('Status'), icon: 'circle-dot-dashed' },
  date: { label: tt('Date'), icon: 'calendar' }, checkbox: { label: tt('Checkbox'), icon: 'square-check' }, url: { label: 'URL', icon: 'link' },
  email: { label: tt('Email'), icon: 'at-sign' }, phone: { label: tt('Phone'), icon: 'phone' }, person: { label: tt('Person'), icon: 'users' },
  created_time: { label: tt('Created time'), icon: 'clock' }, last_edited_time: { label: tt('Last edited time'), icon: 'clock-arrow-up' },
  created_by: { label: tt('Created by'), icon: 'user' }, last_edited_by: { label: tt('Last edited by'), icon: 'user-pen' },
  formula: { label: tt('Formula'), icon: 'sigma' }, relation: { label: tt('Relation'), icon: 'arrow-up-right' }, rollup: { label: tt('Rollup'), icon: 'search' },
  files: { label: tt('Files & media'), icon: 'paperclip' }, button: { label: tt('Button'), icon: 'mouse-pointer-click' }, unique_id: { label: 'ID', icon: 'fingerprint' },
}
const OPTION_TYPES = new Set(['select', 'multi_select', 'status'])
// Types that cannot be edited directly in a cell. Formula, rollup and button have no stored value (computed); ID is assigned when the row is created. Creator and last editor read the row page's by and editor (members -- people.js).
const READONLY_TYPES = new Set(['created_time', 'last_edited_time', 'created_by', 'last_edited_by', 'formula', 'rollup', 'button', 'unique_id'])
const STATUS_GROUPS = { todo: tt('To-do'), doing: tt('In progress'), done: tt('Done') } // Keys (todo, doing, done) are the stored values; values are display names
const statusGroup = (o) => (o && STATUS_GROUPS[o.group] ? o.group : 'todo')
const ROLLUP_CALCS = { show: tt('Show original'), show_unique: tt('Show unique values'), count: tt('Count all'), count_values: tt('Count values'), unique: tt('Count unique values'),
  empty: tt('Count empty'), not_empty: tt('Count not empty'), percent_empty: tt('Percent empty'), percent_not_empty: tt('Percent not empty'),
  sum: tt('Sum'), avg: tt('Average'), median: tt('Median'), min: tt('Min'), max: tt('Max'), range: tt('Range'),
  checked: tt('Checked'), unchecked: tt('Unchecked'), percent_checked: tt('Percent checked'), percent_unchecked: tt('Percent unchecked'),
  earliest: tt('Earliest date'), latest: tt('Latest date'), date_range: tt('Date range (days)') }
/** Property type icons (SVG) */
const typeIcon = (t) => svgIcon((DB_TYPES[t] || {}).icon || 'text')
const VIEW_TYPES = { table: { label: tt('Table'), icon: 'table' }, board: { label: tt('Board'), icon: 'square-kanban' }, list: { label: tt('List'), icon: 'list' },
  gallery: { label: tt('Gallery'), icon: 'layout-grid' }, calendar: { label: tt('Calendar'), icon: 'calendar-days' } }
const NUM_FORMATS = { number: tt('Number'), comma: tt('Number with commas'), percent: tt('Percent'), won: tt('Won (₩)'), dollar: tt('Dollar ($)') }
const OPT_COLORS = ['default', ...COLOR_NAMES]
const optColorLabel = (c) => (c === 'default' ? tt('Default') : COLOR_LABEL[c] || c)
// A new property or option's default name is coined in the display language at creation time. Code finds properties and options by id, type and group, not by name.
const statusDefault = () => [{ id: uid('o'), name: tt('Not started'), color: 'default', group: 'todo' }, { id: uid('o'), name: tt('In progress'), color: 'blue', group: 'doing' }, { id: uid('o'), name: tt('Done'), color: 'green', group: 'done' }]
/** When a status property has no group on any option (1.3.0 document): fixed by position: first = to do, last = done, middle = in progress. */
function fixStatusGroups(options) {
  const any = options.some((o) => STATUS_GROUPS[o.group])
  options.forEach((o, i) => { if (!STATUS_GROUPS[o.group]) o.group = any || i === 0 ? 'todo' : i === options.length - 1 ? 'done' : 'doing' })
}

/** Untrusted db field -> normalize. Unknown fields are preserved. Exactly one title property, first. */
function normalizeDb(raw) {
  if (!isObj(raw)) return null
  const seen = new Set()
  let hasTitle = false
  const props = (Array.isArray(raw.props) ? raw.props : []).filter(isObj).map((p, i) => {
    let type = DB_TYPES[p.type] ? p.type : 'text'
    if (type === 'title' && hasTitle) type = 'text'
    if (type === 'title') hasTitle = true
    let id = type === 'title' ? 'title' : str(p.id) || `c${i}`
    if (id === 'title' && type !== 'title') id = `c${i}`
    while (seen.has(id)) id += '~'
    seen.add(id)
    const out = { ...p, id, name: str(p.name) || DB_TYPES[type].label, type }
    if (OPTION_TYPES.has(type)) {
      const oseen = new Set()
      out.options = (Array.isArray(p.options) ? p.options : []).filter(isObj).map((o, k) => {
        let oid = str(o.id) || `${id}-o${k}`
        while (oseen.has(oid)) oid += '~'
        oseen.add(oid)
        return { ...o, id: oid, name: str(o.name), color: OPT_COLORS.includes(o.color) ? o.color : 'default' }
      })
      if (type === 'status') fixStatusGroups(out.options)
    } else delete out.options
    if (type !== 'status' || !out.options.some((o) => o.id === p.defaultOption)) delete out.defaultOption
    if (!out.defaultOption || p.defaultBackfilled !== out.defaultOption) delete out.defaultBackfilled
    if (type === 'number' || type === 'formula' || type === 'rollup') out.format = NUM_FORMATS[p.format] ? p.format : 'number'; else delete out.format
    normalizePropExtra(out, p)
    return out
  })
  if (!hasTitle) props.unshift({ id: 'title', name: tt('Name'), type: 'title' })
  else props.sort((a, b) => (a.type === 'title' ? -1 : b.type === 'title' ? 1 : 0))
  const ids = new Set(props.map((p) => p.id))
  const vseen = new Set()
  const views = (Array.isArray(raw.views) ? raw.views : []).filter(isObj).map((v, i) => {
    let id = str(v.id) || `v${i}`
    while (vseen.has(id)) id += '~'
    vseen.add(id)
    const type = VIEW_TYPES[v.type] ? v.type : 'table'
    const out = { ...v, id, type, name: str(v.name) || VIEW_TYPES[type].label }
    out.sorts = (Array.isArray(v.sorts) ? v.sorts : []).filter((s) => isObj(s) && ids.has(s.prop)).map((s) => ({ prop: s.prop, desc: !!s.desc }))
    out.filters = (Array.isArray(v.filters) ? v.filters : []).filter((f) => isObj(f) && ids.has(f.prop))
      .map((f) => ({ prop: f.prop, op: str(f.op) || 'contains', value: typeof f.value === 'string' || typeof f.value === 'number' ? f.value : '' }))
    out.filters = normFilterNodes(v.filters, ids); if (v.filterOp === 'or') out.filterOp = 'or'; else delete out.filterOp // Also reads groups (and/or)
    out.hidden = (Array.isArray(v.hidden) ? v.hidden : []).filter((x) => ids.has(x) && x !== 'title')
    out.widths = {}
    if (isObj(v.widths)) for (const [k, n] of Object.entries(v.widths)) if (ids.has(k) && Number.isFinite(n)) out.widths[k] = Math.max(60, Math.min(800, Math.round(n)))
    if (ids.has(v.group)) out.group = v.group; else delete out.group
    if (ids.has(v.date)) out.date = v.date; else delete out.date
    normalizeViewExtra(out, ids)
    normalizeViewExtras(out, ids) // order (column order), open (page-open mode)
    if (v.byGroup && out.group) out.groupCfg = { ...(isObj(v.groupCfg) ? v.groupCfg : {}), by: 'group' } // (old byGroup format) status-group grouping sets groupCfg.by = 'group'
    delete out.byGroup
    if (v.cover === 'none' || ids.has(v.cover)) out.cover = v.cover; else delete out.cover // Gallery: card preview (none | file property. Default is the page cover . body)
    if (v.card === 'small' || v.card === 'large') out.card = v.card; else delete out.card // Gallery: card size (default medium)
    if (isObj(v.feed) && v.feed.body === false) out.feed = { body: false }; else delete out.feed // Feed: hide the body
    return out
  })
  for (const v of views) normViewGroupCalc(v, props)
  if (!views.length) views.push(makeView('table', props, 'v0'))
  return normAutomations(hierNormDb({ ...raw, props, views })) // Subitem . dependency settings, automations
}
function makeView(type, props, id = uid('v')) {
  const v = { id, name: VIEW_TYPES[type].label, type, sorts: [], filters: [], hidden: [], widths: {} }
  if (type === 'board') { const g = props.find((p) => p.type === 'status') || props.find((p) => p.type === 'select'); if (g) v.group = g.id }
  if (type === 'calendar') { const d = props.find((p) => p.type === 'date'); if (d) v.date = d.id }
  initViewExtra(v, props)
  return v
}
/** A board needs a group property (else select/status) and a calendar a date property. Create one when missing (called inside a commit). */
function ensureViewDeps(db, v) {
  if (v.type === 'board' && !db.props.some((p) => p.id === v.group)) {
    let g = db.props.find((p) => p.type === 'status') || db.props.find((p) => p.type === 'select')
    if (!g) { g = { id: uid('c'), name: tt('Status'), type: 'status', options: statusDefault() }; db.props.push(g) }
    v.group = g.id
  }
  if (v.type === 'calendar' && !db.props.some((p) => p.id === v.date && p.type === 'date')) {
    let d = db.props.find((p) => p.type === 'date')
    if (!d) { d = { id: uid('c'), name: tt('Date'), type: 'date' }; db.props.push(d) }
    v.date = d.id
  }
  ensureViewDepsExtra(db, v)
  dbViewFix(db, v)
}
/** New DB page (+ 3 empty rows for a table). Returns: [DB page, ...rows] */
function createDbPages(parent, viewType = 'table', title = '') {
  const page = newPage(title, parent)
  page.blocks = []
  const props = [{ id: 'title', name: tt('Name'), type: 'title' }]
  if (viewType === 'board') props.push({ id: uid('c'), name: tt('Status'), type: 'status', options: statusDefault() })
  else if (viewType === 'calendar') props.push({ id: uid('c'), name: tt('Date'), type: 'date' })
  else if (DB_SEED_PROPS[viewType]) props.push(...DB_SEED_PROPS[viewType]())
  else props.push({ id: uid('c'), name: tt('Tags'), type: 'multi_select', options: [] })
  page.db = normalizeDb({ props, views: [makeView(viewType, props)] })
  const rows = viewType === 'table' || viewType === 'list' ? [0, 1, 2].map(() => newRowPage(page.id)) : []
  return [page, ...rows]
}
function newRowPage(dbId) { const r = newPage('', dbId); r.blocks = []; r.props = {}; return r }

const dbPageOf = (id) => { const p = id && pageById(id); return p && p.db ? p : null }
const isRowPage = (p) => !!(p && p.parent && dbPageOf(p.parent))
const dbRows = (dbp) => S.doc.pages.filter((q) => q.parent === dbp.id && !q.tpl)
const propById = (dbp, id) => dbp.db.props.find((p) => p.id === id)
const viewOf = (dbId, viewId) => { const d = dbPageOf(dbId); return d ? d.db.views.find((v) => v.id === viewId) || linkedView(dbId, viewId) : null }
const editableProp = (p) => !READONLY_TYPES.has(p.type)
const optOf = (p, id) => (PERSON_TYPES.has(p.type) ? personOpt(id) : (p.options || []).find((o) => o.id === id) || null) // Person properties treat members like options
const nextOptColor = (p) => COLOR_NAMES[(p.options || []).length % COLOR_NAMES.length]

