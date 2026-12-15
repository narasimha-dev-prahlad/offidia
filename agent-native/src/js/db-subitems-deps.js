// ---- Subitems . dependencies ------------------------------------------------------------------
// DB level (optional fields -- off when absent. Compatible with 1.3.0 documents):
//  - db.subitems = { parent: property id, children: property id }   a bidirectional relation pair pointing at this DB (parent item / subitem)
//  - db.deps = { blockedBy: property id (preceding item), blocking: property id (following item), shift: 'overlap' | 'gap' | 'none', weekends: skip weekends when true, date?: date property id }
// View level: view.sub = 'parents' | 'flat' (nested display when absent) . view.subOpen = [expanded row ids] . view.timeline.deps === false hides arrows
// Values stay plain relation values. A subitem has one parent and cycles cannot be made (setRelation -> hierGuard).
// When the property pair the settings point to disappears or its pairing breaks, the feature turns itself off (subCfg and depCfg are null).
const HIER = { key: null, sub: new Map(), open: new Map() } // Computation cache (dropped when the document changes) . expansion state not stored in the document (view mode, locked views)
const SUB_MODES = [['nested', tt('Nested')], ['parents', tt('Parent items only')], ['flat', tt('Flat list')]]
const SUB_NEST_VIEWS = new Set(['table', 'list', 'timeline'])
const SUB_INDENT = 18
const DEP_SHIFTS = [['overlap', tt('Shift only when overlapping')], ['gap', tt('Shift and keep the gap')], ['none', tt("Don't shift")]]
Object.assign(ROLLUP_CALCS, { percent_done: tt('Percent done') })
/** Two relation properties pointing at their own DB and paired with each other -> [a, b]. Else null. */
function hierPair(dbp, aId, bId) {
  const a = dbp && propById(dbp, aId), b = dbp && propById(dbp, bId)
  return a && b && a !== b && a.type === 'relation' && b.type === 'relation' && a.db === dbp.id && b.db === dbp.id && a.pair === b.id && b.pair === a.id ? [a, b] : null
}
/** Subitem settings -> { pp: parent item property, cp: subitem property }. null when off. */
function subCfg(dbp) {
  const s = dbp && dbp.db && dbp.db.subitems, pr = isObj(s) ? hierPair(dbp, s.parent, s.children) : null
  return pr ? { pp: pr[0], cp: pr[1] } : null
}
/** Dependency settings -> { bp: preceding item property, sp: following item property, shift, weekends }. null when off. */
function depCfg(dbp) {
  const s = dbp && dbp.db && dbp.db.deps, pr = isObj(s) ? hierPair(dbp, s.blockedBy, s.blocking) : null
  return pr ? { bp: pr[0], sp: pr[1], shift: DEP_SHIFTS.some(([k]) => k === s.shift) ? s.shift : 'overlap', weekends: !!s.weekends } : null
}
/** In normalizeDb: keep only when the properties the settings point to remain relations (pairing and target are checked on read by subCfg . depCfg). */
function hierNormDb(db) {
  const rel = (id) => typeof id === 'string' && db.props.some((p) => p.id === id && p.type === 'relation')
  const s = db.subitems, d = db.deps
  if (isObj(s) && rel(s.parent) && rel(s.children) && s.parent !== s.children) db.subitems = { ...s }; else delete db.subitems
  if (isObj(d) && rel(d.blockedBy) && rel(d.blocking) && d.blockedBy !== d.blocking) {
    db.deps = { ...d, shift: DEP_SHIFTS.some(([k]) => k === d.shift) ? d.shift : 'overlap', weekends: !!d.weekends }
    if (!db.props.some((p) => p.id === d.date && p.type === 'date')) delete db.deps.date
  } else delete db.deps
  for (const v of db.views) {
    if (v.sub !== 'parents' && v.sub !== 'flat') delete v.sub
    const open = Array.isArray(v.subOpen) ? [...new Set(v.subOpen.filter((x) => typeof x === 'string' && x))] : []
    if (open.length) v.subOpen = open; else delete v.subOpen
  }
  return db
}
/** When a property is deleted or its type changes (inside a commit): turn off settings that used it. */
function hierDropProp(dbp, propId) {
  const db = dbp && dbp.db
  if (!db || (!isObj(db.subitems) && !isObj(db.deps))) return
  if (isObj(db.subitems) && (db.subitems.parent === propId || db.subitems.children === propId)) { delete db.subitems; for (const v of dbAllViews(dbp)) { delete v.sub; delete v.subOpen } }
  if (isObj(db.deps)) {
    if (db.deps.blockedBy === propId || db.deps.blocking === propId) delete db.deps
    else if (db.deps.date === propId) delete db.deps.date
  }
  dbCacheClear()
}
/** Subitem tree -> { cfg, up: Map(row id -> parent row id), kids: Map(row id -> [sub-rows]) }. null when off. Cycles are cut while reading. */
function subTree(dbp) {
  const c = dbCache()
  if (HIER.key !== c.vals) { HIER.key = c.vals; HIER.sub = new Map() }
  if (HIER.sub.has(dbp.id)) return HIER.sub.get(dbp.id)
  const cfg = subCfg(dbp)
  let t = null
  if (cfg) {
    const up = new Map(), kids = new Map(), rows = dbRows(dbp)
    for (const r of rows) { const id = relIds(r, cfg.pp).find((x) => x !== r.id); if (id) up.set(r.id, id) }
    for (const r of rows) { const seen = new Set([r.id]); for (let q = up.get(r.id); q; q = up.get(q)) { if (seen.has(q)) { up.delete(r.id); break } seen.add(q) } }
    for (const r of rows) { const u = up.get(r.id); if (!u) continue; if (!kids.has(u)) kids.set(u, []); kids.get(u).push(r) }
    t = { cfg, up, kids }
  }
  HIER.sub.set(dbp.id, t)
  return t
}
/** Ancestor row ids (nearest first) */
function subAncestors(dbp, rowId) {
  const t = subTree(dbp), out = []
  if (t) for (let u = t.up.get(rowId); u && !out.includes(u); u = t.up.get(u)) out.push(u)
  return out
}
/** Descendant row ids (Set) */
function subDescIds(dbp, rowId) {
  const t = subTree(dbp), out = new Set()
  if (!t) return out
  const walk = (id) => { for (const k of t.kids.get(id) || []) if (!out.has(k.id)) { out.add(k.id); walk(k.id) } }
  walk(rowId)
  return out
}
/** Property "done" is read from: first status property (done group), else first checkbox */
const doneProp = (dbp) => dbp.db.props.find((p) => p.type === 'status') || dbp.db.props.find((p) => p.type === 'checkbox') || null
function valDone(row, p) {
  if (!p || !row) return false
  if (p.type === 'status') { const o = optOf(p, propVal(row, p)); return !!o && statusGroup(o) === 'done' }
  return effType(p) === 'checkbox' ? !!propVal(row, p) : !isEmptyVal(row, p)
}
/** This view's display mode: 'nested' | 'parents' | 'flat' ('' when subitems are off) */
function subMode(dbp, view) {
  if (!subCfg(dbp)) return ''
  return view && (view.sub === 'parents' || view.sub === 'flat') ? view.sub : 'nested'
}
/** At the end of viewRows: "parents only" excludes rows that have a parent (applies to every layout, CSV and the pane's previous/next). */
function subViewRows(dbp, view, rows) {
  if (!view || view.sub !== 'parents') return rows
  const t = subTree(dbp)
  return t ? rows.filter((r) => !t.up.has(r.id)) : rows
}
/** When expansion state is not stored in the document: view mode, locked views */
const subLocal = (dbId, viewId) => S.mode !== 'edit' || viewLocked(dbId, viewId)
function subOpenSet(dbp, view) {
  const set = new Set(Array.isArray(view.subOpen) ? view.subOpen : [])
  if (subLocal(dbp.id, view.id)) { const pre = `${dbp.id}:${view.id}:`; for (const [k, on] of HIER.open) if (k.startsWith(pre)) { if (on) set.add(k.slice(pre.length)); else set.delete(k.slice(pre.length)) } }
  return set
}
/** Expand/collapse. Saved to the view in edit mode; screen-only in view mode or a locked view.
 *  Saved, but creates no undo step (expansion is view state -- so Ctrl+Z does not skip a content change by rewinding expansion).
 *  Ids of rows in the trash stay (they return expanded on restore). Only permanently deleted rows' ids are removed. */
function subToggle(dbId, viewId, rowId, force = null) {
  const dbp = dbPageOf(dbId), view = viewOf(dbId, viewId)
  if (!dbp || !view) return
  const open = force != null ? !!force : !subOpenSet(dbp, view).has(rowId)
  if (subLocal(dbId, viewId)) { HIER.open.set(`${dbId}:${viewId}:${rowId}`, open); refreshDb(dbId, true); return }
  closeMenu(); endRun()
  subOpenWrite(view, (set) => { if (open) set.add(rowId); else set.delete(rowId) })
  touched()
  refreshDb(dbId, true)
}
/** Fix a view's subOpen: keep only ids of rows alive or in the trash. */
function subOpenWrite(v, fn) {
  const set = new Set((Array.isArray(v.subOpen) ? v.subOpen : []).filter((id) => pageById(id) || isTrashed(id)))
  fn(set)
  if (set.size) v.subOpen = [...set]; else delete v.subOpen
}
/** Order to place in a view body. Nesting views: [{ r, depth, kids, open, ghost, canAdd } | { add: parent row id, depth }], else [{ r, plain: true }].
 *  rows: rows after filter and sort. Sibling order follows rows (sorting applies at every level).
 *  ghostOk: ancestors missing the filter are inserted as context (faded) -- never inside groups, and a row whose parent is in another group goes at that group's top level.
 *  o.add: a "+ new subitem" line under an expanded row. o.all: expand all (export). */
function subSeq(dbp, view, rows, ghostOk, o = {}) {
  const nest = view && SUB_NEST_VIEWS.has(view.type) && !(view.type === 'timeline' && isObj(view.timeline) && view.timeline.table === false) // A timeline with the left table off has nowhere for a toggle, so it stays flat
  const t = nest && subMode(dbp, view) === 'nested' ? subTree(dbp) : null
  if (!t) return rows.map((r) => ({ r, plain: true }))
  const pm = pageMap(), inSet = new Set(rows.map((r) => r.id)), ord = new Map(rows.map((r, i) => [r.id, i])), ghosts = new Set()
  if (ghostOk) rows.forEach((r, i) => { for (let u = t.up.get(r.id); u && !inSet.has(u); u = t.up.get(u)) { if (!pm.get(u)) break; ghosts.add(u); if (!ord.has(u)) ord.set(u, i - 0.5) } })
  const shown = (id) => inSet.has(id) || ghosts.has(id)
  const byOrd = (a, b) => ord.get(a.id) - ord.get(b.id)
  const openSet = subOpenSet(dbp, view), force = !!o.all || !!(DBUI.query.get(dbp.id) || '').trim()
  const out = []
  const walk = (r, depth, seen) => {
    const ghost = ghosts.has(r.id), kids = (t.kids.get(r.id) || []).filter((k) => shown(k.id) && !seen.has(k.id)).sort(byOrd)
    const open = kids.length ? force || ghost || openSet.has(r.id) : !!o.add && !ghost && openSet.has(r.id)
    out.push({ r, depth, kids: kids.length, open, ghost, canAdd: !!o.add && !ghost })
    if (!open) return
    seen.add(r.id)
    for (const k of kids) walk(k, depth + 1, seen)
    if (o.add && !ghost) out.push({ add: r.id, depth: depth + 1 })
  }
  const roots = [...rows.filter((r) => !shown(t.up.get(r.id))), ...[...ghosts].filter((id) => !shown(t.up.get(id))).map((id) => pm.get(id))].sort(byOrd)
  for (const r of roots) walk(r, 0, new Set())
  return out
}
/** Draw one subSeq item: a row (indent . \u25b8 toggle inserted into the mk-made element) or a "+ new subitem" line */
function subEl(dbp, view, s, mk, edit) {
  if (s.add) return h('div', { class: 'db-sub-add', style: `--sd:${s.depth}`, dataset: { sub: s.add }, onclick: () => subAddChild(dbp.id, view.id, s.add) }, ico(tt('+ New sub-item')))
  const el = mk(s.r)
  if (view.type === 'list') { const m = hierMarks(s.r), lt = m && el.querySelector('.lt'); if (lt) lt.append(m) }
  if (s.plain) return el
  el.dataset.depth = s.depth
  if (s.ghost) { el.classList.add('sub-ghost'); if (!el.title) el.title = tt("Doesn't match the filter, but shown because a sub-item does") }
  const tg = s.kids || (edit && s.canAdd)
    ? h('button', { class: 'db-sub-tg' + (s.kids ? '' : ' none'), type: 'button', title: s.open ? tt('Collapse sub-items') : s.kids ? tt('Expand {n} sub-items', { n: s.kids }) : tt('Add sub-item'), 'aria-expanded': String(!!s.open),
      onpointerdown: (e) => e.stopPropagation(), onclick: (e) => { e.stopPropagation(); e.preventDefault(); subToggle(dbp.id, view.id, s.r.id) } }, svgIcon(s.open ? 'chevron-down' : 'chevron-right'))
    : h('span', { class: 'db-sub-tg' })
  const host = view.type === 'list' ? el : el.querySelector('.db-td.title, .tl-c.title')
  if (host) host.prepend(h('span', { class: 'db-sub-ind', style: `width:${s.depth * SUB_INDENT}px` }), tg)
  return el
}
/** Change parent item (inside a commit). No parentId = top level. Never under itself or a descendant -> false. */
function subSetParent(dbp, row, parentId) {
  const cfg = subCfg(dbp)
  if (!cfg || !row) return false
  if (parentId && (parentId === row.id || subDescIds(dbp, row.id).has(parentId) || !pageById(parentId))) return false
  setRelation(row, cfg.pp, parentId ? [parentId] : [])
  row.updated = nowIso()
  return true
}
/** Create a new subitem row (inside a commit). Placed after siblings (else right behind the parent row). */
function subNewChild(dbId, parentId, title = '') {
  const dbp = dbPageOf(dbId), cfg = subCfg(dbp), parent = pageById(parentId)
  if (!cfg || !parent || parent.parent !== dbId) return null
  const row = newRowPage(dbId), ks = (subTree(dbp).kids.get(parentId) || [])
  row.title = title
  templateForNewRow(dbp, row, null)
  row.props[cfg.pp.id] = [parentId]
  insertRowPage(dbId, row, ks.length ? ks[ks.length - 1].id : parentId)
  return row
}
/** "+ new subitem" in a view: expand the parent and open the new row's title cell (a view's simple filter values are filled too -- addRow). */
function subAddChild(dbId, viewId, parentId) {
  const dbp = dbPageOf(dbId), cfg = subCfg(dbp), view = viewId ? viewOf(dbId, viewId) : null
  if (!cfg || !pageById(parentId)) return null
  if (view && SUB_NEST_VIEWS.has(view.type) && subMode(dbp, view) === 'nested' && !subOpenSet(dbp, view).has(parentId)) subToggle(dbId, viewId, parentId, true)
  return addRow(dbId, viewId, { preset: { [cfg.pp.id]: [parentId] }, edit: true })
}
/** Items added to a row menu (\u22ee) */
function subRowMenu(rowId, anchor) {
  const row = pageById(rowId), dbp = row && dbPageOf(row.parent), t = dbp && subTree(dbp)
  if (!t) return []
  const root = anchor && anchor.closest ? anchor.closest('.db') : null, viewId = root ? root.dataset.view || '' : ''
  const out = [{ label: tt('Add sub-item'), icon: '↳', action: () => subAddChild(dbp.id, viewId, rowId) }]
  if (t.up.has(rowId)) out.push({ label: tt('Move to top level'), icon: '⤒', action: () => dbCommit(() => { const d = dbPageOf(dbp.id), r = pageById(rowId); if (d && r) subSetParent(d, r, null) }) })
  return out
}
/** In setRelation: keep only values allowed in subitem . dependency properties.
 *  One parent (the newly chosen) . self and descendants cannot be parents . a row taken as a child is detached from its old parent . dependencies create no cycles. */
function hierGuard(row, p, ids) {
  const dbp = dbPageOf(row.parent)
  if (!dbp || p.db !== dbp.id || !ids.length || (!isObj(dbp.db.subitems) && !isObj(dbp.db.deps))) return ids
  const old = Array.isArray(row.props[p.id]) ? row.props[p.id] : [], sub = subCfg(dbp), dep = depCfg(dbp)
  if (sub && p === sub.pp) {
    const ban = subDescIds(dbp, row.id)
    ids = ids.filter((id) => id !== row.id && !ban.has(id))
    const fresh = ids.filter((id) => !old.includes(id))
    return ids.length > 1 ? [fresh.length ? fresh[fresh.length - 1] : ids[0]] : ids
  }
  if (sub && p === sub.cp) {
    const ban = new Set([row.id, ...subAncestors(dbp, row.id)])
    ids = ids.filter((id) => !ban.has(id))
    for (const id of ids) {
      if (old.includes(id)) continue
      const c = pageById(id), ups = c && isObj(c.props) && Array.isArray(c.props[sub.pp.id]) ? c.props[sub.pp.id] : []
      for (const u of ups) { const o = u !== row.id && pageById(u); if (o) relListEdit(o, sub.cp, id, false) }
      if (ups.length) delete c.props[sub.pp.id]
    }
    return ids
  }
  if (dep && (p === dep.bp || p === dep.sp)) return ids.filter((id) => id !== row.id && (old.includes(id) || !(p === dep.bp ? depReaches(dbp, dep, row.id, id) : depReaches(dbp, dep, id, row.id))))
  return ids
}
/** In afterRowInsert (rows arriving by duplication . import): one parent only; never take a row that already has another parent as a child (so a copy does not steal the original's subitems). */
function hierOnInsert(dbp, row) {
  const sub = isObj(dbp.db.subitems) ? subCfg(dbp) : null
  if (!sub) return
  const ups = row.props[sub.pp.id], ks = row.props[sub.cp.id]
  if (Array.isArray(ups)) { const one = ups.filter((id) => id !== row.id && pageById(id)).slice(0, 1); if (one.length) row.props[sub.pp.id] = one; else delete row.props[sub.pp.id] }
  if (Array.isArray(ks)) {
    const keep = ks.filter((id) => { const c = id !== row.id && pageById(id); return c && !(isObj(c.props) && Array.isArray(c.props[sub.pp.id]) && c.props[sub.pp.id].some((x) => x !== row.id && pageById(x))) })
    if (keep.length) row.props[sub.cp.id] = keep; else delete row.props[sub.cp.id]
  }
}
/** Does this table with subitems on handle row dragging */
function subDragOn(dbId, viewId) {
  const d = dbPageOf(dbId), v = viewOf(dbId, viewId)
  return !!d && !!v && v.type === 'table' && subMode(d, v) === 'nested'
}
/** Table row dragging (subitems): center of a row = its subitem; top/bottom edges = same level as that row (and order when unsorted). Never onto its own descendant. */
function onSubRowDrag(e, dbId, viewId, rowId, tr) {
  const table = tr.closest('.db-table'), src = tr.closest('.db-grp.leaf'), from = src ? { g: src.dataset.g, s: src.dataset.s } : null
  let moved = false
  if (src) window.addEventListener('pointerup', () => { if (moved) DBG.dragAt = Date.now() }, { once: true, capture: true })
  const clear = () => { for (const c of table.querySelectorAll('.sub-drop')) c.classList.remove('sub-drop') }
  window.addEventListener('pointerup', clear, { once: true })
  dbDrag(e, {
    ghost: () => (pageById(rowId) || {}).title || tt('Untitled'),
    click: () => rowMenu(rowId, tr.querySelector('.db-rh')),
    locate: (x, y, line) => {
      moved = true
      clear()
      line.hidden = true
      const dbp = dbPageOf(dbId), view = viewOf(dbId, viewId)
      if (!dbp || !view) return null
      const rows = Array.from(table.querySelectorAll('.db-tr[data-row]'))
      if (!rows.length) return null
      let i = rows.findIndex((r) => { const b = r.getBoundingClientRect(); return y >= b.top && y < b.bottom }), zone = 'into'
      if (i < 0) { if (y < rows[rows.length - 1].getBoundingClientRect().bottom) return null; i = rows.length - 1; zone = 'root' } // Bottom empty space: top level, at the very end
      else { const b = rows[i].getBoundingClientRect(), f = (y - b.top) / b.height; zone = f < 0.28 ? 'before' : f > 0.72 ? 'after' : 'into' }
      let ref = rows[i]
      const next = rows[i + 1]
      if (zone === 'after' && next && +next.dataset.depth > +ref.dataset.depth) { ref = next; zone = 'before' } // Bottom edge of an expanded row = before its first subitem
      const refId = ref.dataset.row
      if (zone !== 'root' && (refId === rowId || subDescIds(dbp, rowId).has(refId))) return null
      const b = ref.getBoundingClientRect(), tb = table.getBoundingClientRect(), tc = ref.querySelector('.db-td.title')
      if (zone === 'into') ref.classList.add('sub-drop')
      else { const left = Math.max(tb.left, (tc ? tc.getBoundingClientRect().left : b.left) + (zone === 'root' ? 0 : (+ref.dataset.depth || 0) * SUB_INDENT)); showLine(line, { left, width: Math.max(40, Math.min(tb.right, b.right) - left) }, zone === 'before' ? b.top : b.bottom) }
      const grp = ref.closest('.db-grp.leaf')
      return { ref: refId, zone, g: grp ? grp.dataset.g : undefined, s: grp ? grp.dataset.s : undefined, grouped: !!grp }
    },
    drop: (t) => dbCommit(() => subDrop(dbId, viewId, rowId, t, from)),
  })
}
function subDrop(dbId, viewId, rowId, t, from) {
  const dbp = dbPageOf(dbId), view = viewOf(dbId, viewId), row = pageById(rowId), ref = pageById(t.ref), tree = dbp && subTree(dbp)
  if (!tree || !view || !row || !ref) return
  if (t.grouped && from) groupDrop(dbp, view, row, t, from)
  const parent = t.zone === 'into' ? ref.id : t.zone === 'root' ? null : tree.up.get(ref.id) || null
  if (!subSetParent(dbp, row, parent)) return
  if (!view.sorts.length) {
    if (t.zone === 'into') { const ks = (subTree(dbp).kids.get(ref.id) || []).filter((k) => k.id !== rowId); moveRowPage(rowId, ks.length ? ks[ks.length - 1].id : ref.id, true) }
    else if (t.zone === 'root') { const all = dbRows(dbp).filter((r) => r.id !== rowId); if (all.length) moveRowPage(rowId, all[all.length - 1].id, true) }
    else moveRowPage(rowId, ref.id, t.zone === 'after')
  }
  if (t.zone === 'into' && !subLocal(dbId, viewId)) subOpenWrite(view, (set) => set.add(ref.id))
  dbCacheClear()
}
/** Mark beside the title: \u26d4 blocked (an unfinished preceding item exists) */
function hierMarks(row) {
  const dbp = row && row.parent ? dbPageOf(row.parent) : null
  if (!dbp || !isObj(dbp.db.deps)) return null
  const bl = depBlockers(dbp, row)
  return bl.length ? h('span', { class: 'db-blocked', title: tt('Blocked — waiting on: {items}', { items: bl.map((r) => r.title || tt('Untitled')).join(', ') }) }, svgIcon('ban')) : null
}
/** Subitem badge on board . gallery cards: "\u21b3 done/total" with a progress bar (count only when no property reads done) */
function hierBadge(dbp, r, el) {
  const t = isObj(dbp.db.subitems) ? subTree(dbp) : null, ks = t && t.kids.get(r.id)
  if (!ks || !ks.length) return
  const dp = doneProp(dbp), done = dp ? ks.filter((k) => valDone(k, dp)).length : 0
  el.append(h('div', { class: 'cp sub-badge', title: dp ? tt('{done} of {total} sub-items done', { total: ks.length, done }) : tt('{n} sub-items', { n: ks.length }) }, '↳ ', dp ? `${done}/${ks.length}` : String(ks.length),
    dp ? h('i', { class: 'bar' }, h('b', { style: `width:${Math.round((done / ks.length) * 100)}%` })) : null))
}
/** Property area of a row page (including the pane): parent path . subitems (progress, add) . blocked */
function hierRowPanel(box, row, dbp, edit) {
  if (row.tpl || (!isObj(dbp.db.subitems) && !isObj(dbp.db.deps))) return
  const pm = pageMap(), t = subTree(dbp)
  const chip = (r, mark) => h('a', { class: 'db-rel', href: '#p/' + r.id, title: tt('Open this row'), onclick: (e) => relChipClick(e, r.id) }, mark || '', pageIcon(r), ' ', r.title || tt('Untitled'))
  const line = (cls, icon, name, kids) => h('div', { class: 'db-prop db-hier ' + cls }, h('div', { class: 'k' }, h('span', { class: 'pi' }, uiIcon(icon)), h('span', { class: 'pn' }, name)), h('div', { class: 'v' }, [kids].flat(3)))
  if (t) {
    const ups = subAncestors(dbp, row.id).reverse().map((id) => pm.get(id)).filter(Boolean)
    if (ups.length) box.append(line('up', '↰', tt('Parent path'), ups.flatMap((r, i) => [i ? h('span', { class: 'faint' }, '›') : null, chip(r)])))
    const ks = t.kids.get(row.id) || [], dp = doneProp(dbp), done = dp ? ks.filter((k) => valDone(k, dp)).length : 0
    if (ks.length || edit) box.append(line('kids', '↳', tt('Sub-item progress'), [
      ks.length ? h('span', { class: 'faint sum' }, dp ? tt('{done}/{total} done ({pct}%)', { done, total: ks.length, pct: Math.round((done / ks.length) * 100) }) : tt('{n} items', { n: ks.length })) : null,
      ks.map((k) => chip(k, dp ? h('span', { class: 'dn' }, svgIcon(valDone(k, dp) ? 'circle-check' : 'circle')) : null)),
      edit ? h('button', { class: 'db-sub-new', type: 'button', onclick: (e) => subAddFromPage(dbp.id, row.id, e.currentTarget) }, ico(tt('+ Add sub-item'))) : null]))
  }
  const bl = depBlockers(dbp, row)
  if (bl.length) box.append(line('blocked', '⛔', tt('Blocked'), [h('span', { class: 'faint' }, tt('Waiting on')), bl.map((r) => chip(r))]))
}
function subAddFromPage(dbId, parentId, anchor) {
  promptPop(anchor.getBoundingClientRect(), tt('New sub-item name'), '', (name) => commit(() => subNewChild(dbId, parentId, name.trim())))
}
/** Make a progress rollup (subitems' completion rate) (inside a commit). Creates a checkbox "done" when no status . checkbox property reads done. */
function subAddProgress(dbp) {
  const cfg = subCfg(dbp)
  if (!cfg) return null
  let dp = doneProp(dbp)
  if (!dp) { dp = { id: uid('c'), name: hierName(dbp, tt('Done')), type: 'checkbox' }; dbp.db.props.push(dp) }
  const p = { id: uid('c'), name: hierName(dbp, tt('Progress')), type: 'rollup', rel: cfg.cp.id, target: dp.id, calc: 'percent_done', format: 'number' }
  dbp.db.props.push(p)
  dbCacheClear()
  return p
}
function hierName(dbp, base) {
  const names = new Set(dbp.db.props.map((p) => p.name))
  let n = base
  for (let i = 2; names.has(n); i++) n = `${base} ${i}`
  return n
}
/** Existing properties choosable when enabling: relations pointing at this DB (unpaired, or paired with another property of this DB) that the other feature does not use */
function hierCandidates(dbp, kind) {
  const other = kind === 'subitems' ? depCfg(dbp) : subCfg(dbp), used = new Set(other ? Object.values(other).filter(isObj).map((p) => p.id) : [])
  return dbp.db.props.filter((p) => { if (p.type !== 'relation' || p.db !== dbp.id || used.has(p.id)) return false; const q = pairOf(p); return !p.pair || (!!q && q !== p && q.db === dbp.id && q.pair === p.id && !used.has(q.id)) })
}
/** Enable (inside a commit). kind: 'subitems' | 'deps'. pick: existing relation property id (used as parent item / preceding item). Creates a fresh property pair when absent. */
function hierEnable(dbp, kind, pick = '') {
  if (!dbp) return
  const sub = kind === 'subitems', names = sub ? [tt('Parent item'), tt('Sub-items')] : [tt('Blocked by'), tt('Blocking')]
  let a = (pick && hierCandidates(dbp, kind).find((p) => p.id === pick)) || null, b = a ? pairOf(a) : null
  if (a && !b) { delete a.pair; pairRelation(dbp, a); b = pairOf(a) }
  if (!a || !b) {
    a = { id: uid('c'), name: hierName(dbp, names[0]), type: 'relation', db: dbp.id }
    b = { id: uid('c'), name: hierName(dbp, names[1]), type: 'relation', db: dbp.id, pair: a.id }
    a.pair = b.id
    dbp.db.props.push(a, b)
    if (sub) for (const v of dbAllViews(dbp)) v.hidden = [...v.hidden, a.id, b.id] // Columns hidden because nesting shows them (can be turned on in view settings)
  }
  if (sub) {
    dbp.db.subitems = { parent: a.id, children: b.id }
    dbCacheClear()
    for (const r of dbRows(dbp)) { const ids = relIds(r, a); if (ids.length > 1 || ids.includes(r.id)) setRelation(r, a, ids.filter((x) => x !== r.id).slice(0, 1)) } // One parent only
  } else dbp.db.deps = { blockedBy: a.id, blocking: b.id, shift: 'overlap', weekends: false }
  dbCacheClear()
}
/** Disable (inside a commit). remove also deletes the property pair. */
function hierDisable(dbp, kind, remove) {
  if (!dbp) return
  const sub = kind === 'subitems', cfg = sub ? subCfg(dbp) : depCfg(dbp), ids = cfg ? (sub ? [cfg.pp.id, cfg.cp.id] : [cfg.bp.id, cfg.sp.id]) : []
  delete dbp.db[kind]
  if (sub) for (const v of dbAllViews(dbp)) { delete v.sub; delete v.subOpen }
  if (remove) for (const id of ids) if (propById(dbp, id)) deleteProp(dbp.id, id)
  dbCacheClear()
}
/** Two lines in the view settings popover: subitems . dependencies */
function hierSettingsRows(box, dbId, viewId, at) {
  const dbp = dbPageOf(dbId), view = viewOf(dbId, viewId)
  if (!dbp || !view) return
  const anchor = { getBoundingClientRect: () => at }, sub = subCfg(dbp), dep = depCfg(dbp)
  const lab = (pairs, k) => (pairs.find(([x]) => x === k) || ['', ''])[1]
  box.append(popBtn(tt('↳ Sub-items: {mode}', { mode: sub ? lab(SUB_MODES, subMode(dbp, view)) : tt('Off') }), () => openSubPop(dbId, viewId, anchor), 'hier-sub'),
    popBtn(withIcon('route', tt('Dependencies: {mode}', { mode: dep ? lab(DEP_SHIFTS, dep.shift) : tt('Off') })), () => openDepPop(dbId, viewId, anchor), 'hier-dep'))
}
function hierOffUI(box, dbId, kind, hint, label, pickLabel) {
  const cands = hierCandidates(dbPageOf(dbId), kind)
  let pick = ''
  box.append(h('div', { class: 'faint pad hint' }, hint))
  if (cands.length) box.append(setRow(pickLabel, popSel([['', tt('Create a new property pair')], ...cands.map((p) => [p.id, p.name, 'arrow-left-right'])], '', (v) => { pick = v })))
  box.append(popBtn(label, () => { if (dbLockGuard(dbId)) return; popCommit(() => hierEnable(dbPageOf(dbId), kind, pick)) }, 'wide hier-on'))
}
function hierOffBtns(dbId, kind) {
  const off = (remove) => { if (dbLockGuard(dbId)) return; popCommit(() => hierDisable(dbPageOf(dbId), kind, remove)) }
  return h('div', { class: 'acts' }, popBtn(tt('Turn off (keep properties)'), () => off(false), 'hier-off'), popBtn(tt('🗑 Turn off and delete property pair'), () => off(true), 'danger hier-del'))
}
function openSubPop(dbId, viewId, anchor) {
  openPop(anchor, () => {
    const dbp = dbPageOf(dbId), view = viewOf(dbId, viewId)
    if (!dbp || !view) return null
    const box = h('div', { class: 'hpop' }, h('div', { class: 'sec' }, tt('Sub-items'))), cfg = subCfg(dbp)
    if (!cfg) { hierOffUI(box, dbId, 'subitems', tt('Nest rows under other rows. Stored as a pair of two-way relation properties to this database (Parent item / Sub-items).'), tt('Turn on sub-items'), tt('Parent item property')); return box }
    const V = (fn) => { if (viewLockGuard(dbId, viewId)) { rebuildPop(); return } popCommit(() => { const v = viewOf(dbId, viewId); if (v) fn(v) }) }
    box.append(setRow(tt('In this view'), popSel(SUB_MODES, subMode(dbp, view), (m) => V((v) => { if (m === 'nested') delete v.sub; else v.sub = m }))))
    if (subMode(dbp, view) === 'nested') {
      if (SUB_NEST_VIEWS.has(view.type)) box.append(h('div', { class: 'row' },
        popBtn(tt('Expand all'), () => V((v) => subOpenWrite(v, (set) => { for (const id of subTree(dbPageOf(dbId)).kids.keys()) set.add(id) })), 'hier-open'),
        popBtn(tt('Collapse all'), () => V((v) => { delete v.subOpen }), 'hier-close')))
      else box.append(h('div', { class: 'faint pad hint' }, tt('This layout shows sub-items separately instead of nesting them (board and gallery cards get a sub-item count and progress badge).')))
    }
    box.append(h('div', { class: 'faint pad hint' }, tt("Properties: {parent} (parent) · {child} (sub-items). In a table, drag a row onto another row to make it a sub-item. Parents of sub-items that match the filter are shown dimmed even if they don't match.", { parent: cfg.pp.name, child: cfg.cp.name })))
    const has = dbp.db.props.some((p) => p.type === 'rollup' && p.rel === cfg.cp.id && p.calc === 'percent_done')
    box.append(popBtn(has ? tt('◔ Progress rollup already added') : tt('◔ Add progress rollup (percent of sub-items done)'), () => { if (has || dbLockGuard(dbId)) return; popCommit(() => subAddProgress(dbPageOf(dbId))) }, 'wide hier-prog'))
    box.append(hierOffBtns(dbId, 'subitems'))
    return box
  }, { cls: 'wide' })
}
function openDepPop(dbId, viewId, anchor) {
  openPop(anchor, () => {
    const dbp = dbPageOf(dbId), view = viewOf(dbId, viewId)
    if (!dbp || !view) return null
    const box = h('div', { class: 'hpop' }, h('div', { class: 'sec' }, tt('Dependencies'))), cfg = depCfg(dbp)
    if (!cfg) { hierOffUI(box, dbId, 'deps', tt('Link items so one must finish before the next can start. Stored as a pair of two-way relation properties to this database (Blocked by / Blocking) and drawn as arrows in timeline views.'), tt('Turn on dependencies'), tt('"Blocked by" property')); return box }
    const D = (fn) => { if (dbLockGuard(dbId)) { rebuildPop(); return } popCommit(() => { const d = dbPageOf(dbId); if (d && isObj(d.db.deps)) fn(d.db.deps) }) }
    const dates = dbp.db.props.filter((p) => p.type === 'date'), dd = depDates(dbp)
    box.append(setRow(tt('Auto-shift dates'), popSel(DEP_SHIFTS, cfg.shift, (m) => D((d) => { d.shift = m }))),
      setToggle(tt('Skip weekends'), cfg.weekends, (on) => D((d) => { d.weekends = !!on })),
      setRow(tt('Date field'), popSel([['', dd ? tt('Auto ({name})', { name: dd.dp.name }) : tt('Auto')], ...dates.map((p) => [p.id, p.name])], propById(dbp, dbp.db.deps.date) ? dbp.db.deps.date : '', (id) => D((d) => { if (id) d.date = id; else delete d.date }))))
    if (view.type === 'timeline') box.append(setToggle(tt('Show arrows in this view'), !(isObj(view.timeline) && view.timeline.deps === false), (on) => {
      if (viewLockGuard(dbId, viewId)) { rebuildPop(); return }
      popCommit(() => { const v = viewOf(dbId, viewId); if (!v) return; v.timeline = { ...(isObj(v.timeline) ? v.timeline : {}) }; if (on) delete v.timeline.deps; else v.timeline.deps = false })
    }))
    box.append(h('div', { class: 'faint pad hint' }, tt("Properties: {pred} (blocked by) · {succ} (blocking). In a timeline, drag the dot at the end of a bar onto another row to link them; click an arrow to unlink. When a blocking item's dates change, the items it blocks move along (one undo step). An arrow turns red when an item starts before its blocker ends.", { pred: cfg.bp.name, succ: cfg.sp.name })
      + (doneProp(dbp) ? '' : ' ' + tt('With a status or checkbox property, rows still waiting on unfinished items get ⛔.'))))
    box.append(hierOffBtns(dbId, 'deps'))
    return box
  }, { cls: 'wide' })
}
// Dependencies ------------------------------------------------------------------------------------
/** Does 'to' follow from 'from' (cycle check) */
function depReaches(dbp, cfg, from, to) {
  const pm = pageMap(), seen = new Set(), stack = [from]
  while (stack.length) {
    const id = stack.pop()
    if (id === to) return true
    if (seen.has(id)) continue
    seen.add(id)
    const r = pm.get(id)
    if (r) for (const n of relIds(r, cfg.sp)) stack.push(n)
  }
  return false
}
/** Unfinished preceding items ([] when this row is already done, or no property reads done) */
function depBlockers(dbp, row) {
  const cfg = depCfg(dbp), dp = cfg && doneProp(dbp)
  if (!dp || valDone(row, dp)) return []
  return relRows(row, cfg.bp).filter((r) => r && !valDone(r, dp))
}
/** Dates used for auto-shift: { dp: start (period) date property, ep: end date property | null }. db.deps.date -> first timeline view's date -> first date property. */
function depDates(dbp) {
  const isDate = (p) => !!p && p.type === 'date'
  const tls = dbAllViews(dbp).filter((v) => v.type === 'timeline' && isDate(propById(dbp, v.date)))
  let dp = propById(dbp, str((dbp.db.deps || {}).date))
  if (!isDate(dp)) dp = tls.length ? propById(dbp, tls[0].date) : dbp.db.props.find(isDate)
  if (!dp) return null
  const tv = tls.find((v) => v.date === dp.id), c = tv ? tlCfg(dbp, tv) : null
  return { dp, ep: c && c.end ? propById(dbp, c.end) : null }
}
/** Before a commit: note each auto-shift DB row's period (day numbers). null when that DB is absent. */
function depWatch() {
  let out = null
  if (!S.doc || !Array.isArray(S.doc.pages)) return out
  for (const d of S.doc.pages) {
    if (!d.db || !isObj(d.db.deps)) continue
    const cfg = depCfg(d), dd = cfg && cfg.shift !== 'none' ? depDates(d) : null
    if (!dd) continue
    const spans = new Map(), preds = new Map(), bid = cfg.bp.id
    for (const r of dbRows(d)) {
      const sp = tlSpan(r, dd.dp, dd.ep); if (sp) spans.set(r.id, sp)
      const bv = r.props && r.props[bid]; preds.set(r.id, Array.isArray(bv) && bv.length ? bv.slice() : null) // Preceding items (to tell newly linked ones apart)
    }
    if (!out) out = new Map()
    out.set(d.id, { dp: dd.dp.id, ep: dd.ep ? dd.ep.id : '', spans, preds })
  }
  return out
}
/** After a commit: move following items of rows whose period changed, per settings (same undo step). */
let depHold = false // Changes that must restore dates as-is, like a trash restore: do not move following items
function depSettle(before) {
  if (!before || depHold) return
  dbCacheClear()
  for (const [dbId, b] of before) {
    const d = dbPageOf(dbId), cfg = d && depCfg(d), dd = cfg && cfg.shift !== 'none' ? depDates(d) : null
    if (!dd || dd.dp.id !== b.dp || (dd.ep ? dd.ep.id : '') !== b.ep) continue
    const delta = new Map() // Directly changed row -> how many days its end date moved
    for (const r of dbRows(d)) {
      const sp = tlSpan(r, dd.dp, dd.ep), o = b.spans.get(r.id)
      if (!sp) continue
      if (!o) delta.set(r.id, 0)
      else if (sp.s !== o.s || sp.e !== o.e) delta.set(r.id, sp.e - o.e)
    }
    if (delta.size) depCascade(d, cfg, dd, delta)
    // Newly linked dependencies (timeline dot dragging . relation cell picking . bulk edit): when a follower overlaps its predecessor, move it after the predecessor.
    // Only newly linked followers move -- other followers already on that predecessor stay (skip). Brand-new rows (duplication . import) are untouched.
    const link = new Map(), fresh = new Set()
    for (const r of dbRows(d)) {
      if (!b.preds.has(r.id)) continue
      const was = b.preds.get(r.id)
      for (const pid of relIds(r, cfg.bp)) if (!(was && was.includes(pid))) { link.set(pid, 0); fresh.add(r.id) }
    }
    if (!link.size) continue
    const pm = pageMap(), skip = new Set()
    for (const pid of link.keys()) { const pr = pm.get(pid); if (pr) for (const sid of relIds(pr, cfg.sp)) if (!fresh.has(sid)) skip.add(sid) }
    depCascade(d, cfg, dd, link, skip)
  }
}
const depWorkday = (n) => { const w = dayDate(n).getUTCDay(); return w !== 0 && w !== 6 }
/** Starting from delta (moved row -> end date change), move followers in predecessor -> follower order. Directly changed rows and skip rows are untouched. Returns the number moved. */
function depCascade(dbp, cfg, dd, delta, skip = null) {
  const user = new Set(delta.keys()), pm = pageMap(), order = [], seen = new Set()
  const visit = (id) => { if (seen.has(id)) return; seen.add(id); const r = pm.get(id); if (r) for (const n of relIds(r, cfg.sp)) visit(n); order.push(id) }
  for (const id of user) visit(id)
  order.reverse() // topological order (a cycle is cut where first met)
  let moved = 0
  for (const id of order) {
    if (user.has(id) || (skip && skip.has(id))) continue
    const row = pm.get(id), sq = row && tlSpan(row, dd.dp, dd.ep)
    if (!sq) continue
    const preds = relRows(row, cfg.bp).map((p) => ({ p, sp: p && tlSpan(p, dd.dp, dd.ep) })).filter((x) => x.sp)
    const hot = preds.filter((x) => delta.has(x.p.id))
    if (!hot.length) continue
    let ns = sq.s
    if (cfg.shift === 'gap') ns += Math.max(...preds.map((x) => delta.get(x.p.id) || 0)) // Keep the gap: by how much the predecessor moved (the latest pusher when several)
    for (const x of hot) if (ns <= x.sp.e) ns = x.sp.e + 1 // On overlap, the day after the predecessor finishes
    if (cfg.weekends) while (!depWorkday(ns)) ns++
    if (ns === sq.s) continue
    let ne = ns + (sq.e - sq.s)
    if (cfg.weekends) { // Keep the count of working days
      let work = 0
      for (let n = sq.s + 1; n <= sq.e; n++) if (depWorkday(n)) work++
      for (ne = ns; work > 0;) { ne++; if (depWorkday(ne)) work-- }
    }
    tlSetSpan(row, dd.dp, dd.ep, ns, ne)
    delta.set(id, ne - sq.e)
    moved++
  }
  if (moved) { dbCacheClear(); toast(tt('Moved the dates of {n} items to follow dependencies', { n: moved }), 2200) }
  return moved
}
/** Link a dependency: succ starts only after pred ends. On overlap (with auto-shift on), succ moves after pred. */
function depLink(dbId, predId, succId) {
  const dbp = dbPageOf(dbId), cfg = dbp && depCfg(dbp), a = pageById(predId), b = pageById(succId)
  if (!cfg || !a || !b || a === b || a.parent !== dbId || b.parent !== dbId) return false
  if (relIds(b, cfg.bp).includes(predId)) { toast(tt('Already linked')); return false }
  if (depReaches(dbp, cfg, succId, predId)) { toast(tt("Circular dependencies aren't allowed")); return false }
  dbCommit(() => {
    const d = dbPageOf(dbId), c = d && depCfg(d), x = pageById(predId), y = pageById(succId)
    if (!c || !x || !y) return
    setRelation(y, c.bp, [...relIds(y, c.bp), predId])
    y.updated = nowIso() // Moving an overlapping follower after its predecessor and the chain after it are commit's depSettle's job (newly linked dependencies)
  })
  return true
}
function depUnlink(dbId, predId, succId) {
  dbCommit(() => {
    const d = dbPageOf(dbId), c = d && depCfg(d), y = pageById(succId)
    if (!c || !y) return
    setRelation(y, c.bp, relIds(y, c.bp).filter((id) => id !== predId))
    y.updated = nowIso()
  })
  toast(tt('Dependency removed (Ctrl+Z to undo)'), 1800)
}
/** Arrow path: right end of the predecessor bar -> left end of the follower bar (right-angle bend) */
function depPath(x1, y1, x2, y2) {
  const k = 10, r = (n) => Math.round(n * 10) / 10
  if (x2 - k >= x1 + k) return `M${r(x1)},${r(y1)}H${r(x1 + k)}V${r(y2)}H${r(x2)}`
  const my = y1 + (y2 >= y1 ? 1 : -1) * (TL_ROW / 2)
  return `M${r(x1)},${r(y1)}H${r(x1 + k)}V${r(my)}H${r(x2 - k)}V${r(y2)}H${r(x2)}`
}
/** After drawing the timeline: dependency arrows (SVG) and, in edit mode, dots at bar ends (drag to link). g: { edit, sideW, W, dp, ep } */
function depDecorate(dbp, view, inner, g) {
  const cfg = depCfg(dbp)
  if (!cfg || (isObj(view.timeline) && view.timeline.deps === false)) return
  const dbId = dbp.id, svg = sv('svg', { class: 'tl-deps', style: `left:${g.sideW}px;width:${g.W}px;height:0` })
  inner.append(svg)
  const draw = () => {
    if (!inner.isConnected) return
    const d = dbPageOf(dbId), c = d && depCfg(d), ib = inner.getBoundingClientRect(), geo = new Map(), pm = pageMap()
    if (!c) return
    for (const bar of inner.querySelectorAll('.tl-barx[data-row]')) {
      const r = bar.getBoundingClientRect()
      geo.set(bar.dataset.row, { x1: r.left - ib.left - g.sideW, x2: r.right - ib.left - g.sideW, y: r.top - ib.top + r.height / 2, bar })
    }
    svg.style.height = inner.offsetHeight + 'px'
    svg.replaceChildren()
    for (const el of inner.querySelectorAll('.tl-dot')) el.remove()
    for (const [id, a] of geo) {
      const row = pm.get(id)
      if (!row) continue
      const sa = tlSpan(row, g.dp, g.ep)
      for (const sid of relIds(row, c.sp)) {
        const b = geo.get(sid), nx = pm.get(sid)
        if (!b || !nx) continue
        const sb = tlSpan(nx, g.dp, g.ep), bad = !!sa && !!sb && sb.s <= sa.e, path = depPath(a.x2, a.y, b.x1, b.y)
        const grp = sv('g', { class: 'tl-dep' + (bad ? ' bad' : ''), 'data-from': id, 'data-to': sid },
          sv('title', null, `${row.title || tt('Untitled')} → ${nx.title || tt('Untitled')}` + (bad ? '\n' + tt('This item starts before its blocker ends') : '') + (g.edit ? '\n' + tt('Click to remove dependency') : '')),
          sv('path', { class: 'hit', d: path }), sv('path', { class: 'ln', d: path }), sv('path', { class: 'hd', d: `M${Math.round(b.x1 * 10) / 10},${Math.round(b.y * 10) / 10}l-6,-4v8z` }))
        if (g.edit) grp.addEventListener('click', (e) => { e.stopPropagation(); depUnlink(dbId, id, sid) })
        svg.append(grp)
      }
      if (g.edit) {
        const dot = h('i', { class: 'tl-dot', title: tt('Drag onto another row to add a dependency (this item → that item)'), dataset: { row: id }, style: `left:${Math.round(a.x2 + 3)}px` })
        dot.addEventListener('pointerdown', (e) => depDotDrag(e, dbId, id, inner, svg, a))
        a.bar.parentNode.append(dot)
      }
    }
  }
  inner._depDraw = draw // Redraw while a bar is being dragged (tlDrag)
  onSized(inner, draw)
}
/** Drag a bar-end dot: dropping on another row makes a dependency (this row -> dropped row). Esc cancels. */
function depDotDrag(e, dbId, rowId, inner, svg, a) {
  if (e.button !== 0) return
  e.preventDefault(); e.stopPropagation()
  closePop(); closeMenu()
  const line = sv('path', { class: 'tl-dep-new' })
  svg.append(line)
  let target = null
  const clear = () => { for (const el of inner.querySelectorAll('.tl-row.dep-on')) el.classList.remove('dep-on') }
  const move = (ev) => {
    const r = svg.getBoundingClientRect()
    line.setAttribute('d', `M${a.x2},${a.y}L${ev.clientX - r.left},${ev.clientY - r.top}`)
    clear()
    const el = document.elementFromPoint(ev.clientX, ev.clientY), row = el && el.closest ? el.closest('.tl-row[data-row]') : null
    target = row && inner.contains(row) && row.dataset.row !== rowId ? row.dataset.row : null
    if (target) row.classList.add('dep-on')
  }
  const end = () => {
    window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('keydown', key, true)
    document.body.classList.remove('db-dragging')
    line.remove(); clear()
  }
  const up = () => { end(); if (target) depLink(dbId, rowId, target) }
  const key = (ev) => { if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); target = null; end() } }
  document.body.classList.add('db-dragging')
  window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('keydown', key, true)
}

