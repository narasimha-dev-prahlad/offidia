// ===================================================================
// E2. 데이터베이스: 속성, 보기(표·보드·목록·갤러리·캘린더), 필터·정렬·검색, 행 페이지, CSV
// ===================================================================
// 모델
//  - DB = "db" 필드가 있는 페이지: { props: [{id, name, type, options?, format?}], views: [{id, name, type, sorts, filters, hidden, widths, group?, date?}] }
//  - 행 = parent가 DB 페이지인 페이지. 속성 값은 행의 props[속성 id]. 제목 속성(id "title")은 페이지 제목이다.
//  - 행 순서 = 문서 pages 배열에서의 순서(정렬이 없으면 이 순서로 보인다). 행 본문은 보통 페이지처럼 blocks.
//  - 인라인 DB = 블록 { type: 'database', db: DB 페이지 id }. 그 DB 페이지의 parent는 블록이 있는 페이지.
//  보기 상태(지금 보기, 검색어, 캘린더 달)는 문서에 넣지 않는다(바꿔도 파일이 바뀌지 않게).
const DB_TYPES = { // label: 화면 이름(지금 언어). 저장 값은 키(type)다(label은 새 속성의 기본 이름으로만 쓰인다).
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
// 칸에서 직접 고칠 수 없는 유형. 수식·롤업·버튼은 저장된 값이 없고(계산), ID는 행을 만들 때 매긴다. 생성자·최종 편집자는 행 페이지의 by · editor를 읽는다(구성원 — people.js).
const READONLY_TYPES = new Set(['created_time', 'last_edited_time', 'created_by', 'last_edited_by', 'formula', 'rollup', 'button', 'unique_id'])
const STATUS_GROUPS = { todo: tt('To-do'), doing: tt('In progress'), done: tt('Done') } // 키(todo·doing·done)가 저장 값, 값은 화면 이름
const statusGroup = (o) => (o && STATUS_GROUPS[o.group] ? o.group : 'todo')
const ROLLUP_CALCS = { show: tt('Show original'), show_unique: tt('Show unique values'), count: tt('Count all'), count_values: tt('Count values'), unique: tt('Count unique values'),
  empty: tt('Count empty'), not_empty: tt('Count not empty'), percent_empty: tt('Percent empty'), percent_not_empty: tt('Percent not empty'),
  sum: tt('Sum'), avg: tt('Average'), median: tt('Median'), min: tt('Min'), max: tt('Max'), range: tt('Range'),
  checked: tt('Checked'), unchecked: tt('Unchecked'), percent_checked: tt('Percent checked'), percent_unchecked: tt('Percent unchecked'),
  earliest: tt('Earliest date'), latest: tt('Latest date'), date_range: tt('Date range (days)') }
/** 속성 종류 아이콘(SVG) */
const typeIcon = (t) => svgIcon((DB_TYPES[t] || {}).icon || 'text')
const VIEW_TYPES = { table: { label: tt('Table'), icon: 'table' }, board: { label: tt('Board'), icon: 'square-kanban' }, list: { label: tt('List'), icon: 'list' },
  gallery: { label: tt('Gallery'), icon: 'layout-grid' }, calendar: { label: tt('Calendar'), icon: 'calendar-days' } }
const NUM_FORMATS = { number: tt('Number'), comma: tt('Number with commas'), percent: tt('Percent'), won: tt('Won (₩)'), dollar: tt('Dollar ($)') }
const OPT_COLORS = ['default', ...COLOR_NAMES]
const optColorLabel = (c) => (c === 'default' ? tt('Default') : COLOR_LABEL[c] || c)
// 새 속성·옵션의 기본 이름은 만들 때의 화면 언어로 짓는다. 코드는 속성·옵션을 이름이 아니라 id·type·group으로 찾는다.
const statusDefault = () => [{ id: uid('o'), name: tt('Not started'), color: 'default', group: 'todo' }, { id: uid('o'), name: tt('In progress'), color: 'blue', group: 'doing' }, { id: uid('o'), name: tt('Done'), color: 'green', group: 'done' }]
/** 상태 옵션에 그룹이 하나도 없으면(1.3.0 문서) 자리로 정한다: 첫째 = 할 일, 마지막 = 완료, 사이 = 진행 중. */
function fixStatusGroups(options) {
  const any = options.some((o) => STATUS_GROUPS[o.group])
  options.forEach((o, i) => { if (!STATUS_GROUPS[o.group]) o.group = any || i === 0 ? 'todo' : i === options.length - 1 ? 'done' : 'doing' })
}

/** 신뢰하지 않는 db 필드 → 정규화. 모르는 필드는 보존한다. 제목 속성은 하나, 맨 앞. */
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
    out.filters = normFilterNodes(v.filters, ids); if (v.filterOp === 'or') out.filterOp = 'or'; else delete out.filterOp // 묶음(그리고/또는)까지 읽는다
    out.hidden = (Array.isArray(v.hidden) ? v.hidden : []).filter((x) => ids.has(x) && x !== 'title')
    out.widths = {}
    if (isObj(v.widths)) for (const [k, n] of Object.entries(v.widths)) if (ids.has(k) && Number.isFinite(n)) out.widths[k] = Math.max(60, Math.min(800, Math.round(n)))
    if (ids.has(v.group)) out.group = v.group; else delete out.group
    if (ids.has(v.date)) out.date = v.date; else delete out.date
    normalizeViewExtra(out, ids)
    normalizeViewExtras(out, ids) // order(열 순서), open(페이지 열기 방식)
    if (v.byGroup && out.group) out.groupCfg = { ...(isObj(v.groupCfg) ? v.groupCfg : {}), by: 'group' } // (예전 형식 byGroup) 상태 그룹 묶기는 groupCfg.by = 'group'
    delete out.byGroup
    if (v.cover === 'none' || ids.has(v.cover)) out.cover = v.cover; else delete out.cover // 갤러리: 카드 미리보기(없음 | 파일 속성. 기본은 페이지 커버·내용)
    if (v.card === 'small' || v.card === 'large') out.card = v.card; else delete out.card // 갤러리: 카드 크기(기본 보통)
    if (isObj(v.feed) && v.feed.body === false) out.feed = { body: false }; else delete out.feed // 피드: 본문 숨기기
    return out
  })
  for (const v of views) normViewGroupCalc(v, props)
  if (!views.length) views.push(makeView('table', props, 'v0'))
  return normAutomations(hierNormDb({ ...raw, props, views })) // 하위 항목 · 종속성 설정, 자동화
}
function makeView(type, props, id = uid('v')) {
  const v = { id, name: VIEW_TYPES[type].label, type, sorts: [], filters: [], hidden: [], widths: {} }
  if (type === 'board') { const g = props.find((p) => p.type === 'status') || props.find((p) => p.type === 'select'); if (g) v.group = g.id }
  if (type === 'calendar') { const d = props.find((p) => p.type === 'date'); if (d) v.date = d.id }
  initViewExtra(v, props)
  return v
}
/** 보드는 그룹 속성(없으면 선택·상태), 캘린더는 날짜 속성이 있어야 한다. 없으면 만든다(commit 안에서 부른다). */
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
/** 새 DB 페이지(+ 표라면 빈 행 3개). 반환: [DB 페이지, ...행] */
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
const optOf = (p, id) => (PERSON_TYPES.has(p.type) ? personOpt(id) : (p.options || []).find((o) => o.id === id) || null) // 사람 속성은 구성원을 옵션처럼
const nextOptColor = (p) => COLOR_NAMES[(p.options || []).length % COLOR_NAMES.length]

