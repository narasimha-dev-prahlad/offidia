// ---- Relation ---------------------------------------------------------------------------
/** Linked row ids (only rows that exist in the target DB, no duplicates) */
function relIds(row, p) {
  const v = row.props && row.props[p.id]
  if (!Array.isArray(v) || !v.length) return []
  const pm = pageMap(), out = []
  for (const id of v) { const q = pm.get(id); if (q && q.parent === p.db && !q.tpl && !out.includes(id)) out.push(id) }
  return out
}
const relRows = (row, p) => { const pm = pageMap(); return relIds(row, p).map((id) => pm.get(id)) }
/** Relation chip click: open the target row per that row's database setting (side pane by default). Ctrl/Cmd/Shift+click keeps the browser default. */
function relChipClick(e, rowId) {
  if (e.ctrlKey || e.metaKey || e.shiftKey || e.button) return
  const row = pageById(rowId)
  if (!row) return
  e.preventDefault(); e.stopPropagation()
  closePop()
  openRow(rowId, { dbId: row.parent, viewId: '' })
}
/** Paired property in the target DB when bidirectional */
function pairOf(p) {
  const t = dbPageOf(p.db), q = t && p.pair ? propById(t, p.pair) : null
  return q && q.type === 'relation' ? q : null
}
function relListEdit(row, p, id, add) {
  if (!isObj(row.props)) row.props = {}
  const cur = Array.isArray(row.props[p.id]) ? row.props[p.id] : []
  const nv = add ? (cur.includes(id) ? cur : [...cur, id]) : cur.filter((x) => x !== id)
  if (nv.length) row.props[p.id] = nv; else delete row.props[p.id]
}
/** Change a relation value, and mirror the paired property on the other row when bidirectional */
function setRelation(row, p, ids) {
  ids = [...new Set((Array.isArray(ids) ? ids : []).filter((id) => { const q = typeof id === 'string' && pageById(id); return q && q.parent === p.db }))]
  if (!isObj(row.props)) row.props = {}
  ids = hierGuard(row, p, ids) // Subitems (one parent, no cycles) . dependencies (no cycles)
  const old = Array.isArray(row.props[p.id]) ? row.props[p.id] : []
  const single = ids.length > 0 && subParentProp(row, p) // A subitem has exactly one "parent": choosing a new parent drops the link to a former parent in the trash
  const kept = single ? [] : old.filter((id) => !ids.includes(id) && isTrashed(id)) // A link to a row in the trash is merely invisible and kept (restoring revives it)
  if (ids.length + kept.length) row.props[p.id] = [...ids, ...kept]; else delete row.props[p.id]
  const q = pairOf(p)
  if (q) {
    for (const id of old) if (!ids.includes(id)) { const o = pageById(id); if (o) relListEdit(o, q, row.id, false) }
    for (const id of ids) if (!old.includes(id)) relListEdit(pageById(id), q, row.id, true)
  }
  dbCacheClear()
}
/** Bidirectional: create the paired property in the target DB and mirror existing links in reverse too */
function pairRelation(dbp, p) {
  const t = dbPageOf(p.db)
  if (!t || pairOf(p)) return
  const names = new Set(t.db.props.map((x) => x.name))
  const base = t === dbp ? tt('{name} (reverse)', { name: p.name }) : dbp.title || tt('Relation')
  let name = base
  for (let n = 2; names.has(name); n++) name = `${base} ${n}`
  const q = { id: uid('c'), name, type: 'relation', db: dbp.id, pair: p.id }
  t.db.props.push(q)
  p.pair = q.id
  for (const r of dbRows(dbp)) for (const id of Array.isArray(r.props && r.props[p.id]) ? r.props[p.id] : []) { const o = pageById(id); if (o && o.parent === t.id) relListEdit(o, q, r.id, true) }
  dbCacheClear()
}
/** Break a bidirectional link. removeOther deletes the paired property; otherwise it stays a one-directional relation. */
function unpairRelation(dbp, p, removeOther) {
  const q = pairOf(p), t = dbPageOf(p.db)
  delete p.pair
  if (!q || q === p) return
  delete q.pair
  if (removeOther) deleteProp(t.id, q.id)
}
function setRelationTarget(dbp, p, targetId) {
  if (p.db === targetId || !dbPageOf(targetId)) return
  unpairRelation(dbp, p, true)
  for (const r of dbRows(dbp)) if (r.props) delete r.props[p.id]
  p.db = targetId
  dbCacheClear()
}
/** Clear relation values pointing at pages being deleted (doomed: id Set) (called inside a commit) */
function purgeRelations(doomed) {
  const rel = new Map()
  for (const d of S.doc.pages) { if (!d.db || doomed.has(d.id)) continue; const ps = d.db.props.filter((p) => p.type === 'relation'); if (ps.length) rel.set(d.id, ps) }
  if (!rel.size) return
  for (const r of S.doc.pages) {
    const ps = isObj(r.props) && rel.get(r.parent)
    if (!ps || doomed.has(r.id)) continue
    for (const p of ps) {
      const v = r.props[p.id]
      if (!Array.isArray(v) || !v.some((id) => doomed.has(id))) continue
      const nv = v.filter((id) => !doomed.has(id))
      if (nv.length) r.props[p.id] = nv; else delete r.props[p.id]
    }
  }
}
/** Is this property the subitems' "parent item" property in that row's DB (a single-value relation) */
function subParentProp(row, p) {
  const d = dbPageOf(row.parent), s = d && isObj(d.db.subitems) ? subCfg(d) : null
  return !!s && s.pp === p
}
/** Pages returning from the trash (inside a commit): rows keep their ID numbers (only missing ones assigned) and are written back to the other side of bidirectional relations.
 *  Subitems: a parent is single, so a row that gained another parent meanwhile is not returned under the returning row. */
function afterRowsRestored(pages) {
  for (const r of pages) {
    const d = !r.tpl && dbPageOf(r.parent)
    if (!d) continue
    if (!isObj(r.props)) r.props = {}
    const sub = isObj(d.db.subitems) ? subCfg(d) : null
    const liveRow = (id) => { const o = pageById(id); return o && o.parent === d.id && !o.tpl ? o : null }
    if (sub && Array.isArray(r.props[sub.pp.id])) { // Returning row's parent: first living row only (a parent in the trash stays)
      const v = r.props[sub.pp.id], one = v.filter((id) => id !== r.id && liveRow(id)).slice(0, 1)
      const nv = one.length ? one : v.filter((id) => isTrashed(id)).slice(0, 1)
      if (nv.length) r.props[sub.pp.id] = nv; else delete r.props[sub.pp.id]
    }
    if (sub && Array.isArray(r.props[sub.cp.id])) { // Returning row's children: exclude rows with another (living) parent
      const nv = r.props[sub.cp.id].filter((id) => {
        const c = liveRow(id)
        if (!c) return isTrashed(id)
        const ups = isObj(c.props) && Array.isArray(c.props[sub.pp.id]) ? c.props[sub.pp.id] : []
        if (ups.some((u) => u !== r.id && liveRow(u))) { relListEdit(c, sub.pp, r.id, false); return false }
        c.props = isObj(c.props) ? c.props : {}
        c.props[sub.pp.id] = [r.id]
        return true
      })
      if (nv.length) r.props[sub.cp.id] = nv; else delete r.props[sub.cp.id]
    }
    for (const p of d.db.props) {
      if (p.type === 'unique_id' && !Number.isInteger(r.props[p.id])) assignUniqueIds(d, [r], p)
      if (p.type !== 'relation' || !Array.isArray(r.props[p.id]) || (sub && p === sub.cp)) continue
      const q = pairOf(p)
      if (q) for (const id of r.props[p.id]) { const o = pageById(id); if (o && o.parent === p.db && !o.tpl) relListEdit(o, q, r.id, true) }
    }
  }
  dbCacheClear()
}
/** A newly arrived row (add . duplicate . CSV): assign a fresh ID number and write this row on the other side of bidirectional relations */
function afterRowInsert(dbp, row, { fillDefaults = true } = {}) {
  if (!isObj(row.props)) row.props = {}
  if (row.tpl) { for (const p of dbp.db.props) if (p.type === 'unique_id') delete row.props[p.id]; return } // Row template: assign no number and write nothing on the other side
  assignUniqueIds(dbp, [row])
  hierOnInsert(dbp, row)
  for (const p of dbp.db.props) {
    if (fillDefaults && p.type === 'status' && p.defaultOption) fillStatusDefault(row, p)
    if (p.type !== 'relation' || !Array.isArray(row.props[p.id])) continue
    const q = pairOf(p)
    if (q) for (const id of row.props[p.id]) { const o = pageById(id); if (o && o.parent === p.db) relListEdit(o, q, row.id, true) }
  }
  dbCacheClear()
}
/** duplicatePage post-processing -- inside a commit, after copies are in the document. idMap: original page id -> copy id.
 *  Relations between jointly duplicated DBs link copy to copy; bidirectional links to non-duplicated DBs stay one-directional. Rows duplicated alone get fresh IDs. */
function dbFixCopies(idMap) {
  const copies = [...idMap.values()].map((id) => pageById(id)).filter(Boolean)
  const fresh = new Set(copies.map((c) => c.id))
  for (const c of copies) {
    if (!c.db) continue
    for (const v of c.db.views) if (Array.isArray(v.subOpen)) v.subOpen = v.subOpen.map((id) => idMap.get(id) || id) // Subitem expansion state carried to copy rows too
  }
  for (const c of copies) { // Expansion state of linked views (views in blocks): only when the target DB was duplicated too
    if (Array.isArray(c.blocks)) for (const b of c.blocks) if (b.type === 'database' && Array.isArray(b.views)) for (const v of b.views) if (isObj(v) && fresh.has(viewSrc(b, v)) && Array.isArray(v.subOpen)) v.subOpen = v.subOpen.map((id) => idMap.get(id) || id)
  }
  for (const c of copies) {
    if (!c.db) continue
    for (const p of c.db.props) {
      if (p.type !== 'relation') continue
      if (idMap.has(p.db)) p.db = idMap.get(p.db); else delete p.pair
    }
  }
  for (const c of copies) {
    const d = dbPageOf(c.parent)
    if (!d || !isObj(c.props)) continue
    for (const p of d.db.props) if (p.type === 'relation' && Array.isArray(c.props[p.id])) c.props[p.id] = c.props[p.id].map((id) => (fresh.has(d.id) && idMap.get(id)) || id)
    if (!fresh.has(d.id)) afterRowInsert(d, c, { fillDefaults: false }) // Only rows duplicated inside the same DB
  }
  dbCacheClear()
}

// ---- Rollup ----------------------------------------------------------------------------
const rollupKind = (p) => (p.calc === 'show' || p.calc === 'show_unique' || !ROLLUP_CALCS[p.calc] ? 'text' : p.calc === 'earliest' || p.calc === 'latest' ? 'date' : 'number')
/** What a rollup points to: { rel: relation property, t: target DB page, tp: target property }. null when settings are incomplete. */
function rollupParts(dbp, p) {
  const rel = dbp && propById(dbp, p.rel)
  if (!rel || rel.type !== 'relation') return null
  const t = dbPageOf(rel.db)
  if (!t) return null
  return { rel, t, tp: propById(t, p.target) || propById(t, 'title') }
}
/** Rollup calculation -> { kind: 'list' | 'number' | 'date', value } (list is a text array, null when empty) */
function rollupRaw(row, p, dbp = dbPageOf(row.parent)) {
  const c = dbCache(), key = row.id + '|' + p.id
  if (c.vals.has(key)) return c.vals.get(key)
  const kind = rollupKind(p) === 'text' ? 'list' : rollupKind(p)
  let out = { kind, value: kind === 'list' ? [] : null }
  if (c.stack.has(key)) return out // Circular reference
  c.stack.add(key)
  try { out = { kind, value: rollupCompute(row, p, dbp) } } catch { /* to empty value */ } finally { c.stack.delete(key) }
  c.vals.set(key, out)
  return out
}
function rollupCompute(row, p, dbp) {
  const parts = rollupParts(dbp, p), calc = ROLLUP_CALCS[p.calc] ? p.calc : 'show'
  if (!parts) return calc === 'show' || calc === 'show_unique' ? [] : null
  const { rel, tp } = parts
  const rows = relRows(row, rel), n = rows.length
  const items = () => rows.flatMap((r) => valItems(r, tp))
  const filled = () => rows.filter((r) => !isEmptyVal(r, tp)).length
  const checked = () => rows.filter((r) => (effType(tp) === 'checkbox' ? !!propVal(r, tp) : !isEmptyVal(r, tp))).length
  const pct = (a) => (n ? Math.round((a / n) * 1000) / 10 : null)
  const nums = () => rows.map((r) => valNum(r, tp)).filter((x) => x != null)
  const dates = () => rows.map((r) => valDate(r, tp)).filter(Boolean)
  const tidy = (x) => +x.toFixed(10)
  switch (calc) {
    case 'show': return items()
    case 'show_unique': return [...new Set(items())]
    case 'count': return n
    case 'count_values': return items().length
    case 'unique': return new Set(items()).size
    case 'empty': return n - filled()
    case 'not_empty': return filled()
    case 'percent_empty': return pct(n - filled())
    case 'percent_not_empty': return pct(filled())
    case 'checked': return checked()
    case 'unchecked': return n - checked()
    case 'percent_checked': return pct(checked())
    case 'percent_unchecked': return pct(n - checked())
    case 'percent_done': return pct(rows.filter((r) => valDone(r, tp)).length) // Completion rate (a status property's done group . checkbox)
    case 'earliest': { const d = dates().map((x) => x.start).sort(); return d.length ? d[0] : null }
    case 'latest': { const d = dates().map((x) => x.end || x.start).sort(); return d.length ? d[d.length - 1] : null }
    case 'date_range': { const d = dates(); if (!d.length) return null; const a = d.map((x) => x.start).sort()[0], b = d.map((x) => x.end || x.start).sort().pop(); return dayDiff(b, a) }
  }
  const xs = nums()
  if (calc === 'sum') return n ? tidy(xs.reduce((a, b) => a + b, 0)) : null
  if (!xs.length) return null
  xs.sort((a, b) => a - b)
  switch (calc) {
    case 'avg': return tidy(xs.reduce((a, b) => a + b, 0) / xs.length)
    case 'median': return tidy(xs.length % 2 ? xs[(xs.length - 1) / 2] : (xs[xs.length / 2 - 1] + xs[xs.length / 2]) / 2)
    case 'min': return xs[0]
    case 'max': return xs[xs.length - 1]
    case 'range': return tidy(xs[xs.length - 1] - xs[0])
  }
  return null
}
/** In "source display", a select/status target shows as a pill */
function rollupPills(row, p) {
  const parts = rollupParts(dbPageOf(row.parent), p)
  if (!parts || !OPTION_TYPES.has(parts.tp.type)) return null
  const names = rollupRaw(row, p).value
  return h('span', { class: 'pills' }, names.map((n) => parts.tp.options.find((o) => o.name === n)).filter(Boolean).map((o) => pill(o, parts.tp.type === 'status')))
}

