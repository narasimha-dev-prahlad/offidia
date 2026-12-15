// ---- Linked database views -------------------------------------------------------------
// Linked view = a database block with a views array: { type: 'database', db: source DB page id, views: [...] }.
// Property structure and rows are shared with the source; only the view set (view type, filter, sort, hidden, column widths, order) belongs to this block.
// Each view may have a different source: a view's db is that tab's source (Notion's "linked view showing several databases as tabs"). Falls back to the block's db.
// View ids must be unique within the same source (viewOf looks up by source + id) -- cloning a block gives linkedFix fresh ids.
/** Source DB id shown by view v of linked view block b */
const viewSrc = (b, v) => (isObj(v) && str(v.db)) || b.db
/** DB page a database block currently shows: for a linked view, the current tab's source (else the block's source -> any remaining tab's source) */
function blockDb(b) {
  if (!Array.isArray(b.views) || !b.views.length) return dbPageOf(b.db)
  const id = DBUI.view.get(b.id), v = b.views.find((x) => x.id === id) || b.views[0]
  return dbPageOf(viewSrc(b, v)) || dbPageOf(b.db) || b.views.map((x) => dbPageOf(viewSrc(b, x))).find(Boolean) || null
}
function linkedBlock(lk) {
  if (!lk) return null
  for (const p of S.doc.pages) for (const b of p.blocks) if (b.id === lk) return b.type === 'database' && Array.isArray(b.views) ? b : null
  return null
}
function linkedBlocksOf(dbId) {
  const out = []
  for (const p of S.doc.pages) for (const b of p.blocks) if (b.type === 'database' && Array.isArray(b.views) && (b.db === dbId || b.views.some((v) => viewSrc(b, v) === dbId))) out.push(b)
  return out
}
/** Views in linked block b that show dbId */
const linkedViewsIn = (b, dbId) => b.views.filter((v) => viewSrc(b, v) === dbId)
function linkedView(dbId, viewId) {
  for (const b of linkedBlocksOf(dbId)) { const v = b.views.find((x) => x.id === viewId && viewSrc(b, x) === dbId); if (v) return v }
  return null
}
/** View list at this spot (lk: linked block id, absent = source) (tabs). A linked view also includes tabs whose source differs */
function dbViews(dbp, lk) {
  const b = linkedBlock(lk)
  return b && b.views.some((v) => viewSrc(b, v) === dbp.id) ? b.views : dbp.db.views
}
/** The source's views plus every linked view showing this source (updated together when a property is deleted or changed) */
const dbAllViews = (dbp) => [...dbp.db.views, ...linkedBlocksOf(dbp.id).flatMap((b) => linkedViewsIn(b, dbp.id))]
/** The view list containing this view (array) */
function viewList(dbId, viewId) {
  const d = dbPageOf(dbId)
  if (!d) return []
  if (d.db.views.some((v) => v.id === viewId)) return d.db.views
  for (const b of linkedBlocksOf(dbId)) if (linkedViewsIn(b, dbId).some((v) => v.id === viewId)) return b.views
  return d.db.views
}
/** Key of that list's "current view" (DBUI.view): linked block id or DB id */
function viewKey(dbId, viewId) {
  const d = dbPageOf(dbId)
  if (d && !d.db.views.some((v) => v.id === viewId)) for (const b of linkedBlocksOf(dbId)) if (linkedViewsIn(b, dbId).some((v) => v.id === viewId)) return b.id
  return dbId
}
/** Selector for the DB screen that drew that view (the same DB may appear in several places as source and linked views) */
const dbRootSel = (dbId, viewId) => `.db[data-db="${CSS.escape(dbId)}"]` + (viewId ? `[data-view="${CSS.escape(viewId)}"]` : '')
const lkOf = (el) => { const r = el && el.closest && el.closest('.db'); return r ? r.dataset.lk || '' : '' }
/** When drawing a database block: block id for a linked view (else ''). Does not change the document (linkedFix tidies view ids on change and normalization). */
const linkedKey = (b) => (Array.isArray(b.views) ? b.id : '')
/**
 * Fix a linked view's view set: empty -> add one table view; when view ids collide with the same DB's source or other linked blocks (block cloning . paste),
 * the later one gets a fresh id. The fresh id is determined from the document content as 'originalId~number' (renormalizing the same document gives the same result).
 * Called not at draw time but when the document changes (changeHooks) and during normalization (normalizeDoc) -- so a read-only screen never changes the document. Returns: whether changed
 */
function linkedFix(doc) {
  let changed = false
  const pages = new Map(doc.pages.map((p) => [p.id, p])), byDb = new Map()
  const base = (id) => str(id).split('@')[0] // A synced copy block's id is 'originalId@headId'
  for (const p of doc.pages) for (const b of p.blocks || []) {
    if (b.type !== 'database' || !Array.isArray(b.views)) continue
    if (!b.views.length) { const d = pages.get(b.db); if (!d || !d.db) continue; b.views.push(makeView('table', d.db.props, 'v0')); changed = true }
    for (const v of b.views) {
      const d = pages.get(viewSrc(b, v)) // View ids are counted per source (tabs may have different sources)
      if (!d || !d.db) continue
      let seen = byDb.get(d.id) // View id -> the linked block that first had that id (null for the source DB's own views)
      if (!seen) { seen = new Map(d.db.views.map((x) => [x.id, null])); byDb.set(d.id, seen) }
      if (!seen.has(v.id)) { seen.set(v.id, b); continue }
      const owner = seen.get(v.id)
      // A synced block's same slot (original . copy) shares its views too: keep the id as-is (regiving ids makes copies swap ids and keep changing)
      if (owner === b || (owner && base(owner.id) === base(b.id))) continue
      let n = 1
      while (seen.has(`${v.id}~${n}`)) n++
      v.id = `${v.id}~${n}`
      seen.set(v.id, b)
      changed = true
    }
  }
  return changed
}
changeHooks.push(() => { linkedFix(S.doc) }) // After sync alignment (first hook), before redrawing
function tagDbRoot(root, opts, view) {
  root.dataset.view = view.id
  if (opts.lk) { root.dataset.lk = opts.lk; root.classList.add('linked') }
}
function linkedTitle(dbp) {
  return h('a', { class: 'db-title db-linked-title', href: '#p/' + dbp.id, title: tt('Go to the source database — this block is a linked view (rows and properties are shared with the source; filters, sorts, and views are its own)') },
    h('span', { class: 'lk' }, svgIcon('arrow-up-right')), dbp.title || tt('Untitled'))
}
/** Slash "linked database view": pick an existing DB and show it here with its own view set. */
function linkedFromSlash(b, el, empty) {
  const blockId = b.id, rect = caretRect() || el.getBoundingClientRect()
  syncEditable(el); touched()
  const dbs = S.doc.pages.filter((p) => p.db)
  if (!dbs.length) { toast(tt('No databases to link. Create one first with /table.')); return }
  openMenu(rect, [{ section: tt('Choose a database to link') }, ...dbs.map((d) => ({
    label: d.title || tt('Untitled'), icon: pageIcon(d), hint: ancestors(d).map((a) => a.title || tt('Untitled')).join(' / ') || null,
    action: () => {
      const blk = blockById(blockId), src = dbPageOf(d.id)
      if (!blk || !src) return
      const views = [makeView('table', src.db.props)]
      commit(() => {
        if (empty && isRich(blk.type) && !htmlToText(blk.html)) { convertBlock(blk, 'database'); blk.db = src.id; blk.views = views }
        else insertAfter(blk.id, newBlock('database', { db: src.id, views }))
      })
    } }))], { keyboard: true })
}
/** A linked view block's views -> new list normalized to each view's source properties (propsOf(source id)). A view's db is removed when its source equals the block's */
function normLinkedViews(b, propsOf) {
  const list = (Array.isArray(b.views) ? b.views : []).filter(isObj)
  if (!list.length) return normalizeDb({ props: propsOf(b.db), views: [] }).views
  const groups = new Map(), out = new Array(list.length), seen = new Set()
  list.forEach((v, i) => { const src = viewSrc(b, v); if (!groups.has(src)) groups.set(src, []); groups.get(src).push(i) })
  for (const [src, idx] of groups) {
    const vs = normalizeDb({ props: propsOf(src), views: idx.map((i) => list[i]) }).views
    idx.forEach((i, k) => { const v = vs[k]; if (src === b.db) delete v.db; else v.db = src; out[i] = v })
  }
  for (const v of out) { while (seen.has(v.id)) v.id += '~'; seen.add(v.id) }
  return out
}
/** In normalizeDoc: normalize linked views (a block's views) and template marks (tpl, defaultTemplate). */
function normalizeDbExtras(doc, byId) {
  for (const p of doc.pages) {
    const owner = byId.get(p.parent)
    if (p.tpl && owner && owner.db) p.tpl = true; else delete p.tpl
    for (const b of p.blocks) {
      if (b.type !== 'database' || !('views' in b)) continue
      if (!Array.isArray(b.views)) { delete b.views; continue }
      b.views = normLinkedViews(b, (id) => { const d = byId.get(id) || trashedIn(doc, id); return d && d.db ? d.db.props : [] }) // Keep view settings even when the source is in the trash
    }
  }
  for (const p of doc.pages) {
    if (!p.db || !('defaultTemplate' in p.db)) continue
    const t = byId.get(p.db.defaultTemplate)
    if (!(t && t.tpl && t.parent === p.id)) delete p.db.defaultTemplate
  }
}

