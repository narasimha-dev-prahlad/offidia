// ---- Sidebar tree ----------------------------------------------------------
const expandKey = () => 'offidia:expanded:' + S.doc.docId
function expandAncestors(id) {
  const p = pageById(id)
  if (!p) return
  for (const a of ancestors(p)) S.expanded.add(a.id)
}
function toggleExpand(id, anchor) {
  if (S.expanded.has(id)) S.expanded.delete(id); else S.expanded.add(id)
  lsSet(expandKey(), [...S.expanded])
  if (anchor) moTreeFold(anchor, () => renderTree(false))
  else renderTree()
}
/** Pages standing in the sidebar tree: parent id ('' for top level) → child list (document order). Database rows and template-editing pages are excluded. */
function treeKids() {
  const dbIds = new Set(S.doc.pages.filter((p) => p.db).map((p) => p.id))
  const kids = new Map()
  for (const p of S.doc.pages) {
    if (dbIds.has(p.parent)) continue // Database rows appear inside the database
    if (p.archived) continue // Archived pages are not put in the tree (their subpages go too; they list in the Library Archived tab instead)
    if (p.tplEdit && tplById(p.tplEdit)) continue // Template-editing pages are not put in the tree (their subpages go too)
    const k = p.parent || ''
    if (!kids.has(k)) kids.set(k, [])
    kids.get(k).push(p)
  }
  return kids
}
/** Tree pages top-to-bottom, fully expanded (regardless of collapsed state). Used by the library's Pages tab */
function treePages() {
  const kids = treeKids(), out = [], seen = new Set()
  const walk = (key) => { for (const p of kids.get(key) || []) { if (seen.has(p.id)) continue; seen.add(p.id); out.push(p); walk(p.id) } }
  walk('')
  return out
}
const pageStamp = (p) => Date.parse(p.updated || p.created) || 0
function renderTree(animate = true) {
  const mo = animate ? moTreeBefore() : null // Motion: previous positions of the rows
  ui.tree.textContent = ''
  const kids = treeKids()
  const cur = curPage(), curDb = cur && cur.parent && dbPageOf(cur.parent) ? cur.parent : null
  // The pages section's sort order (manual, recently edited) and visible count live only on the top row (like Notion). Overflow goes to the library via "See more"
  const secs = sideSecs(), limit = sideShow('pages', secs)
  let top = kids.get('') || []
  if (sideSort(secs) === 'edited') top = [...top].sort((a, b) => pageStamp(b) - pageStamp(a))
  const more = limit && top.length > limit ? top.length - limit : 0
  if (more) top = top.slice(0, limit)
  const walk = (key, depth) => {
    for (const p of key ? kids.get(key) || [] : top) {
      // A database expands its views instead of rows (like the Notion sidebar). When a view is visible, the current marker is on the current-view row, not the database row
      const views = p.db ? p.db.views : null, has = views ? views.length > 0 : kids.has(p.id), open = S.expanded.has(p.id)
      const on = (p.id === S.pageId && !(views && has && open)) || p.id === curDb
      ui.tree.append(h('div', { class: 'tnode' + (on ? ' on' : ''), style: `--d:${depth}`, dataset: { id: p.id },
        onclick: () => { if (Date.now() - treeDragEnd > 300) go(p.id) } },
        h('span', { class: 'tw' + (open ? ' open' : ''), onclick: (e) => { e.stopPropagation(); if (has) toggleExpand(p.id, e.currentTarget.parentElement) } }, has ? svgIcon('chevron-right') : ''),
        h('span', { class: p.icon ? 'ti' : 'ti default-icon' }, pageIcon(p)),
        h('span', { class: 'tt' }, p.title || tt('Untitled')),
        (kids.get(p.id) || []).length ? h('span', { class: 'tn-count' }, String((kids.get(p.id) || []).length)) : null,
        h('span', { class: 'ta' },
          h('button', { class: 'edit-only', title: tt('Add sub-note or folder'), onclick: (e) => { e.stopPropagation(); openAddMenu(p.id, e.currentTarget) } }, svgIcon('plus')),
          h('button', { title: tt('Note menu'), onclick: (e) => { e.stopPropagation(); openPageMenu(p.id, e.currentTarget) } }, svgIcon('ellipsis')))))
      if (has && open) { if (views) ui.tree.append(...treeViewRows(p, depth + 1)); else walk(p.id, depth + 1) }
    }
  }
  walk('', 0)
  if (more) ui.tree.append(sideMore('pages', more))
  renderSideSecs()
  markReminderTree()
  moTreeAfter(mo)
}
/** View rows of database p. Clicking opens that database in that view. While viewing that database, the current-view row is highlighted.
 *  Not a page, so there is no data-id (not a target for drag, page menu, or reminder dots) */
function treeViewRows(p, depth) {
  const cur = p.id === S.pageId ? activeView(p) : null
  return p.db.views.map((v) => h('div', { class: 'tnode tview' + (v === cur ? ' on' : ''), style: `--d:${depth}`, dataset: { db: p.id, view: v.id },
    onclick: () => openDbView(p.id, v.id) },
    h('span', { class: 'tw' }),
    h('span', { class: 'ti' }, h('span', { class: 'tv-dot' })),
    h('span', { class: 'tt' }, v.name || (VIEW_TYPES[v.type] || VIEW_TYPES.table).label)))
}
/** Open a database in that view (sidebar view row). If already viewing it, only switch the tab */
function openDbView(dbId, viewId) {
  if (!dbPageOf(dbId)) return
  DBUI.view.set(dbId, viewId)
  if (S.pageId !== dbId) go(dbId)
  else {
    refreshDb(dbId) // refreshDb syncs the marker via markTreeViews
    if (sideNarrow()) setSideHidden(true)
  }
}
/** Switching tabs on a database screen also moves the sidebar view-row marker (marker only, no redraw) */
function markTreeViews() {
  for (const row of $$('.tnode.tview', ui.sidebar)) {
    const d = row.dataset.db === S.pageId ? dbPageOf(row.dataset.db) : null
    row.classList.toggle('on', !!d && activeView(d).id === row.dataset.view)
  }
}
const pageIcon = (p) => iconNode(p.icon || defaultPageIcon(p))
function renderCrumbs() {
  const p = curPage()
  ui.crumbs.textContent = ''
  const trail = [...ancestors(p), p]
  trail.forEach((q, i) => {
    if (i) ui.crumbs.append(h('span', { class: 'sep' }, '/'))
    ui.crumbs.append(h('a', { href: '#p/' + q.id }, q.icon ? [iconNode(q.icon), ' '] : null, q.title || tt('Untitled')))
  })
}

