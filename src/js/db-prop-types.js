// ---- Extra fields per type (formula, relation, rollup, button, ID) ------------------------------------------------
//  Formula  { expr }                                   the expression is stored as text as-is and computed on each display
//  Relation { db: target DB page id, pair?: paired property id in the target DB }  value = array of target row ids. Paired both ways when pair exists
//  Rollup   { rel: this DB's relation property id, target: property id in the target DB, calc: a ROLLUP_CALCS key }
//  File     value = [{ name, src: 'asset:key' | URL | relative path, type?, size? }]
//  Button   { label?, action: { kind: 'set'|'open'|'url', sets: [{ prop, value }], url } }
//  ID       { prefix, next }                           value = number (unique per row). Text is "prefix-number"
//  Date     value = 'YYYY-MM-DD' | 'YYYY-MM-DDTHH:mm' | 'start/end' (period)
//  Status   each option has group: 'todo' | 'doing' | 'done'
const PROP_EXTRA_KEYS = ['expr', 'db', 'pair', 'rel', 'target', 'calc', 'label', 'action', 'prefix', 'next']
const cleanPrefix = (s) => str(s).replace(/[^\p{L}\p{N}_]/gu, '').slice(0, 12)
function normalizePropExtra(out, p) {
  switch (out.type) {
    case 'formula': out.expr = str(p.expr); break
    case 'relation': out.db = str(p.db); if (str(p.pair)) out.pair = p.pair; else delete out.pair; break
    case 'rollup': out.rel = str(p.rel); out.target = str(p.target) || 'title'; out.calc = ROLLUP_CALCS[p.calc] ? p.calc : 'show'; break
    case 'button': out.label = str(p.label); out.action = normAction(p.action); break
    case 'unique_id': out.prefix = cleanPrefix(p.prefix); out.next = Number.isInteger(p.next) && p.next > 0 ? p.next : 1; break
  }
}
function normAction(a) {
  a = isObj(a) ? a : {}
  return { ...a, kind: ['set', 'open', 'url'].includes(a.kind) ? a.kind : 'set', url: str(a.url),
    sets: (Array.isArray(a.sets) ? a.sets : []).filter((s) => isObj(s) && str(s.prop)).map((s) => ({ prop: s.prop, value: typeof s.value === 'number' ? String(s.value) : str(s.value) })) }
}
/** Extra-field defaults for a newly created property or one whose type just changed */
function initPropExtra(dbp, p) {
  switch (p.type) {
    case 'formula': p.expr = ''; break
    case 'relation': p.db = dbp.id; break
    case 'rollup': { const rel = dbp.db.props.find((x) => x.type === 'relation'); p.rel = rel ? rel.id : ''; p.target = 'title'; p.calc = 'show'; break }
    case 'button': p.label = ''; p.action = normAction(null); break
    case 'unique_id': p.prefix = ''; p.next = 1; break
  }
}
/** Clean up row values of a loaded document (at the end of normalizeDoc): file and relation value shapes, fill missing or duplicated ID numbers. */
function normalizeDbRows(doc) {
  for (const d of doc.pages) {
    if (!d.db) continue
    // Date: old/external shapes ({ start, end } . [start, end]) become 'start/end' text
    for (const p of d.db.props) if (p.type === 'date') for (const r of doc.pages) if (r.parent === d.id && isObj(r.props) && r.props[p.id] != null && typeof r.props[p.id] !== 'string') { const nv = normDateVal(r.props[p.id]); if (nv) r.props[p.id] = nv; else delete r.props[p.id] }
    const special = d.db.props.filter((p) => p.type === 'files' || p.type === 'relation' || p.type === 'unique_id')
    // A default set by an older version is filled only once. A value the user later cleared stays cleared on reopen.
    const defaults = d.db.props.filter((p) => p.type === 'status' && p.defaultOption && p.defaultBackfilled !== p.defaultOption)
    if (!special.length && !defaults.length) continue
    const rows = doc.pages.filter((r) => r.parent === d.id)
    for (const p of defaults) backfillStatusDefault(p, rows)
    for (const p of special) {
      const used = new Set(), todo = []
      for (const r of rows) {
        const v = isObj(r.props) ? r.props[p.id] : undefined
        if (p.type === 'unique_id' && r.tpl) { if (v !== undefined) delete r.props[p.id]; continue } // Row templates have no number
        if (p.type === 'unique_id') {
          if (Number.isInteger(v) && v > 0 && !used.has(v)) used.add(v); else todo.push(r)
          continue
        }
        if (v === undefined) continue
        const nv = p.type === 'files' ? normFiles(v) : [...new Set((Array.isArray(v) ? v : []).filter((x) => typeof x === 'string' && x))]
        if (nv.length) r.props[p.id] = nv; else delete r.props[p.id]
      }
      if (p.type !== 'unique_id') continue
      let next = Math.max(p.next, used.size ? Math.max(...used) + 1 : 1)
      for (const r of todo) { if (!isObj(r.props)) r.props = {}; r.props[p.id] = next++ }
      p.next = next
    }
  }
}

// ---- Computed value cache ---------------------------------------------------------------------
// Formulas and rollups are computed, not stored. Results are kept until the document changes (S.rev); cycles are cut with stack.
const DBC = { rev: -1, doc: null, pages: null, vals: new Map(), kinds: new Map(), map: null, stack: new Set() }
function dbCache() {
  if (DBC.rev !== S.rev || DBC.doc !== S.doc || DBC.pages !== S.doc.pages) Object.assign(DBC, { rev: S.rev, doc: S.doc, pages: S.doc.pages, vals: new Map(), kinds: new Map(), map: null })
  return DBC
}
/** When a computed value must be re-read right after changing the model inside a commit */
const dbCacheClear = () => { DBC.rev = -1 }
function pageMap() { const c = dbCache(); return c.map || (c.map = new Map(S.doc.pages.map((p) => [p.id, p]))) }

// ---- Date periods ------------------------------------------------------------------------
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/
const dateStr = (d, time) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}` + (time ? `T${pad2(d.getHours())}:${pad2(d.getMinutes())}` : '')
function normDatePart(s) {
  s = str(s).trim()
  if (/Z$|[+-]\d\d:\d\d$/.test(s)) { const d = new Date(s); return Number.isNaN(+d) ? '' : dateStr(d, true) }
  const m = s.match(DATE_RE)
  return m ? m[0] : ''
}
/** Date value -> { start, end } (end is '' when not a period). null when not a date. */
function dateRange(v) {
  // Old and external shapes ({ start, end } . [start, end]) are read too. Writing goes through normDateVal, which makes 'start/end' text.
  if (Array.isArray(v)) v = str(v[0]) + (v[1] ? '/' + str(v[1]) : '')
  else if (isObj(v)) { const a = str(v.start) || str(v.from) || str(v.date), b = str(v.end) || str(v.to); v = a + (a && b ? '/' + b : '') }
  const s = str(v), i = s.indexOf('/')
  const start = normDatePart(i < 0 ? s : s.slice(0, i))
  if (!start) return null
  const end = i < 0 ? '' : normDatePart(s.slice(i + 1))
  return end && end < start ? { start: end, end: start } : { start, end }
}
const normDateVal = (v) => { const r = dateRange(v); return r ? r.start + (r.end ? '/' + r.end : '') : '' }
/** Last day of a period (that day when not a period) */
function dateEndPart(v) { const s = str(v), i = s.indexOf('/'); return (i > 0 && datePart(s.slice(i + 1))) || datePart(s) }
function addDays(s, n) { const m = str(s).match(DATE_RE); return m ? ymd(new Date(+m[1], +m[2] - 1, +m[3] + n)) + s.slice(10) : s }
/** Shift a whole period by n days (times and length kept) */
function shiftDateVal(v, n) { const r = dateRange(v); return r ? addDays(r.start, n) + (r.end ? '/' + addDays(r.end, n) : '') : v }
const dayDiff = (a, b) => Math.round((Date.UTC(+a.slice(0, 4), +a.slice(5, 7) - 1, +a.slice(8, 10)) - Date.UTC(+b.slice(0, 4), +b.slice(5, 7) - 1, +b.slice(8, 10))) / 864e5)
/** "2026December 1 → 12Day 5 of the month" (same year drops the end's year; same day drops the end's date) */
function fmtDateRange(v) {
  const r = dateRange(v)
  if (!r) return fmtDate(v)
  if (!r.end) return fmtDate(r.start)
  let b = fmtDate(r.end)
  if (r.start.slice(0, 10) === r.end.slice(0, 10) && r.end.length > 10) b = r.end.slice(11)
  else if (r.start.slice(0, 4) === r.end.slice(0, 4)) b = b.replace(/^\d+\uB144 /, '')
  return `${fmtDate(r.start)} → ${b}`
}
/** Text -> date value. "A -> B", "A ~ B", "A/B" are periods. */
function parseDateRangeLoose(s) {
  s = str(s).trim()
  const m = s.match(/^(.+?)\s*(?:→|->|~|–|—|\/(?=\d{4}-\d{2}-\d{2}))\s*(.+)$/)
  if (m) {
    const a = parseDateTimeLoose(m[1])
    let b = parseDateTimeLoose(m[2])
    if (a && !b) { // Shortened end: "12Day 5 of the month" (same year), "10:30" (same day)
      const md = m[2].match(/^(\d{1,2})\uC6D4\s*(\d{1,2})\uC77C(?:\s+(\d{1,2}):(\d{2}))?/), hm = m[2].match(/^(\d{1,2}):(\d{2})$/)
      if (md) b = `${a.slice(0, 4)}-${pad2(md[1])}-${pad2(md[2])}` + (md[3] ? `T${pad2(md[3])}:${md[4]}` : '')
      else if (hm) b = `${a.slice(0, 10)}T${pad2(hm[1])}:${hm[2]}`
    }
    if (a && b) return normDateVal(a + '/' + b)
  }
  return parseDateTimeLoose(s)
}
/** parseDateLoose + the time of "2026December 1 09:00" */
function parseDateTimeLoose(s) {
  const m = str(s).trim().match(/^(\d{4})\uB144\s*(\d{1,2})\uC6D4\s*(\d{1,2})\uC77C\s+(\d{1,2}):(\d{2})/)
  return m ? `${m[1]}-${pad2(m[2])}-${pad2(m[3])}T${pad2(m[4])}:${m[5]}` : parseDateLoose(s)
}

// ---- ID (auto number) ---------------------------------------------------------------------
/** Assign fresh numbers in rows (existing numbers discarded). only limits it to that ID property. */
function assignUniqueIds(dbp, rows, only = null) {
  const mine = new Set(rows)
  for (const p of dbp.db.props) {
    if (p.type !== 'unique_id' || (only && p !== only)) continue
    let next = Number.isInteger(p.next) && p.next > 0 ? p.next : 1
    for (const r of dbRows(dbp)) { const n = r.props && r.props[p.id]; if (!mine.has(r) && Number.isInteger(n) && n >= next) next = n + 1 }
    for (const e of trashOf()) for (const r of e.pages) { const n = r.parent === dbp.id && r.props && r.props[p.id]; if (Number.isInteger(n) && n >= next) next = n + 1 } // Row numbers in the trash are not written again either
    for (const r of rows) { if (!isObj(r.props)) r.props = {}; r.props[p.id] = next++ }
    p.next = next
  }
}

