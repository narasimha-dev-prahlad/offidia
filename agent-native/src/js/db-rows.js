// ---- Adding, deleting, duplicating and ordering rows ------------------------------------------------------------
function insertRowPage(dbId, row, afterId = null, options) {
  const pages = S.doc.pages
  let at
  if (afterId) at = pages.findIndex((p) => p.id === afterId) + 1
  else { const desc = pageDescendants(dbId); at = pages.indexOf(desc.length ? desc[desc.length - 1] : pageById(dbId)) + 1 }
  pages.splice(at, 0, row)
  const dbp = dbPageOf(dbId)
  if (dbp) afterRowInsert(dbp, row, options)
}
/** New row. A view's simple filters (equals, contains, checked) are filled in as values so the new row shows immediately.
 *  preset: values that must be set (clicked group, date). soft: values used only when neither template nor filter set them (the view's default date). */
function addRow(dbId, viewId, { preset = {}, soft = null, edit = false, open = false, tpl = null } = {}) {
  const dbp = dbPageOf(dbId), view = viewOf(dbId, viewId)
  if (!dbp) return null
  const row = newRowPage(dbId)
  templateForNewRow(dbp, row, tpl)
  fillRowFromFilters(dbp, view, row)
  Object.assign(row.props, preset)
  if (soft) for (const [k, v] of Object.entries(soft)) if (row.props[k] == null) row.props[k] = v
  if (DBUI.query.get(dbId)) { DBUI.query.delete(dbId) }
  dbCommit(() => { insertRowPage(dbId, row); autoOnAdd(dbId, row) })
  // A table opens the new row's title cell; views without cells (board, gallery, list) open the new row page
  if (open || (edit && !startCellEdit(dbId, row.id, 'title'))) openRow(row.id, { dbId, viewId, focusTitle: true })
  return row
}
/** Fill a view's simple filters (equals, contains, checked) into row values: so a newly added row shows in that view at once. Conditions joined by "or" are not filled. */
function fillRowFromFilters(dbp, view, row) {
  for (const f of view ? filterAndConds(view) : []) {
    const p = propById(dbp, f.prop)
    if (!p || !f.value && !NO_VALUE_OPS.has(f.op)) continue
    if (f.op === 'is' && (p.type === 'select' || p.type === 'status')) { const ov = str(f.value).startsWith('g:') ? boardColValue(p, f.value) : f.value; if (ov) row.props[p.id] = ov }
    else if (f.op === 'has' && (p.type === 'multi_select' || p.type === 'person')) row.props[p.id] = [f.value]
    else if (f.op === 'checked' && p.type === 'checkbox') row.props[p.id] = true
    else if (f.op === 'is' && p.type === 'date') row.props[p.id] = isRelDate(f.value) ? relDateYmd(f.value) : f.value
    else if ((f.op === 'is' || f.op === 'contains') && (p.type === 'text' || p.type === 'url' || p.type === 'email' || p.type === 'phone')) row.props[p.id] = String(f.value)
  }
}
/** Context defaults for a row created from the view bar: calendar and timeline use today's date (so it shows in that view immediately). */
function barPreset(dbId, viewId) {
  const dbp = dbPageOf(dbId), view = viewOf(dbId, viewId)
  const dp = dbp && view && (view.type === 'calendar' || view.type === 'timeline') ? propById(dbp, view.date) : null
  return dp && dp.type === 'date' ? { [dp.id]: ymd(new Date()) } : {}
}
function newRowFromBar(dbId, viewId) {
  const view = viewOf(dbId, viewId)
  if (view && newRowExtra(dbId, viewId, view)) return null
  if (view && view.type === 'calendar') { const dp = propById(dbPageOf(dbId), view.date); return addRow(dbId, viewId, { preset: dp ? { [dp.id]: ymd(new Date()) } : {}, open: true }) }
  return addRow(dbId, viewId, { edit: true })
}
function deleteRow(rowId) {
  trashRows([rowId]) // Rows go to the trash too
}
function duplicateRow(rowId) {
  if (!pageById(rowId)) return
  dbCommit(() => dupRowTree(rowId))
}
/** Duplicate a row (inside a commit). With subitems on, descendant rows are duplicated too and joined under the copy in the same shape (like Notion).
 *  Each copy sits right behind its original. Relations among duplicated rows (parent, subitem, dependency) link copy to copy; other relations point at the same rows as the original.
 *  Returns: id of the top-level copy (null if none). */
function dupRowTree(rowId) {
  const src = pageById(rowId), dbp = src && dbPageOf(src.parent)
  if (!src) return null
  const t = dbp && !src.tpl ? subTree(dbp) : null, desc = t ? subDescIds(dbp, rowId) : new Set()
  const srcs = [src, ...S.doc.pages.filter((p) => desc.has(p.id))], idMap = new Map(srcs.map((p) => [p.id, uid('p')])), now = nowIso()
  const self = dbp ? dbp.db.props.filter((p) => p.type === 'relation' && p.db === dbp.id) : []
  const copies = srcs.map((p) => {
    const c = { ...JSON.parse(JSON.stringify(p)), id: idMap.get(p.id), created: now, updated: now }
    c.blocks = cloneRowBlocks(c.blocks)
    cmStripPage(c)
    delete c.archived // A copy starts live, never archived away
    if (srcs.length > 1 && isObj(c.props)) for (const q of self) if (Array.isArray(c.props[q.id])) c.props[q.id] = c.props[q.id].map((id) => idMap.get(id) || id)
    return c
  })
  if (!dbp || copies.length === 1) { insertRowPage(src.parent, copies[0], rowId, { fillDefaults: false }); return copies[0].id }
  // They reference each other, so insert everything into the document first, then fix numbers and bidirectional relations
  srcs.forEach((p, i) => { S.doc.pages.splice(S.doc.pages.indexOf(p) + 1, 0, copies[i]) })
  dbCacheClear()
  for (const c of copies) afterRowInsert(dbp, c, { fillDefaults: false })
  for (const v of dbAllViews(dbp)) if (Array.isArray(v.subOpen)) { const add = v.subOpen.filter((id) => idMap.has(id)).map((id) => idMap.get(id)); if (add.length) v.subOpen = [...v.subOpen, ...add] } // Expansion state carried to copies too
  return copies[0].id
}
function moveRowPage(rowId, refId, after) {
  const pages = S.doc.pages, i = pages.findIndex((p) => p.id === rowId)
  if (i < 0 || rowId === refId) return
  const [row] = pages.splice(i, 1)
  const j = pages.findIndex((p) => p.id === refId)
  if (j < 0) { pages.splice(i, 0, row); return }
  pages.splice(after ? j + 1 : j, 0, row)
}
function rowMenu(rowId, anchor) {
  openMenu(anchor.getBoundingClientRect(), [
    { label: tt('Open'), icon: '◧', action: () => openRow(rowId, anchor) },
    { label: tt('Open as full note'), icon: '↗', action: () => { dropPeek(); go(rowId) } },
    { label: tt('Duplicate'), icon: '⧉', action: () => duplicateRow(rowId) },
    ...subRowMenu(rowId, anchor),
    { label: tt('Delete'), icon: '🗑', danger: true, action: () => deleteRow(rowId) },
  ], { keyboard: true })
}

