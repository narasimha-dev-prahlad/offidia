// ---- Sidebar sections: Favorites · Recent · Pages -------------------------------------------------
// Like the Notion sidebar, each section has a header row. Clicking the header folds/unfolds the section, and hovering shows on the right
// ↗ (open in Library) · ••• (section menu) · + (pages section: new page). The section menu has sort (pages section: manual · recently edited),
// show count (on overflow the "See more" row goes to Library), move up · down, hide from sidebar. Hidden sections can be added back from Library.
// Section settings and folding are remembered in this browser, not the document (a per-person sidebar — the file does not change).
const SIDE_SECS = ['fav', 'recent', 'pages', 'archived'] // Favorites, Recent and Archived live in Library only; all stay Library tabs
const SIDE_SEC_KEY = 'offidia:side-secs' // { order: ['pages', 'fav', 'recent'], hide: { recent: true }, show: { pages: 10 }, sort: { pages: 'edited' } }
const SIDE_FOLD_KEY = 'offidia:side-fold' // { fav: true, recent: true, pages: true } = folded
const SIDE_SHOW_DEFAULT = { fav: 0, recent: 5, pages: 0, archived: 0 } // 0 = all
const SIDE_SHOW_CHOICES = [5, 10, 15, 20, 0]
const sideSecName = (key) => (key === 'fav' ? tt('Favorites') : key === 'recent' ? tt('Recent') : key === 'archived' ? tt('Archived') : tt('Notes'))
const sideObj = (o) => (o && typeof o === 'object' && !Array.isArray(o) ? o : {})
function sideSecs() {
  const v = sideObj(lsGet(SIDE_SEC_KEY, null))
  const order = (Array.isArray(v.order) ? v.order : []).filter((k, i, a) => SIDE_SECS.includes(k) && a.indexOf(k) === i)
  for (const k of SIDE_SECS) if (!order.includes(k)) order.push(k)
  return { order, hide: { ...sideObj(v.hide) }, show: { ...sideObj(v.show) }, sort: { ...sideObj(v.sort) } }
}
/** Amend section settings: after fn modifies the settings it received, write them omitting anything equal to the defaults (erase if all are defaults). */
function setSideSecs(fn) {
  const c = sideSecs()
  fn(c)
  const out = {}
  if (c.order.join() !== SIDE_SECS.join()) out.order = c.order
  for (const k of ['hide', 'show', 'sort']) {
    const o = Object.fromEntries(Object.entries(c[k]).filter(([, v]) => v != null && v !== false))
    if (Object.keys(o).length) out[k] = o
  }
  lsSet(SIDE_SEC_KEY, Object.keys(out).length ? out : null)
}
const sideShow = (key, c = sideSecs()) => { const n = c.show[key]; return Number.isInteger(n) && n >= 0 ? n : SIDE_SHOW_DEFAULT[key] }
const sideSort = (c = sideSecs()) => (c.sort.pages === 'edited' ? 'edited' : 'manual')
const sideFolds = () => sideObj(lsGet(SIDE_FOLD_KEY, {}))
/** Pages for the Recent section: excluding the current page · row templates · template edit pages, in recently-viewed order */
function sideRecentPages() {
  const tplEd = tplEditIds(), arch = archivedIds()
  return recentIds().filter((id) => id !== S.pageId && !(pageById(id) || {}).tpl && !tplEd.has(id) && !arch.has(id)).map(pageById)
}
/** Whether a section has anything to show in the sidebar (Favorites · Recent hide entirely, header included, when empty) */
const sideSecHasRows = (key) => (key === 'fav' ? favPages().length > 0 : key === 'recent' ? sideRecentPages().length > 0 : key === 'archived' ? archivedPages().length > 0 : true)

/** Section box: holds the header row and the rows below it. Created once and reused because it is the root grabbed by the fold animation (moTreeFold) */
function sideSecBox(key) {
  return h('div', { class: 'side-sec' + (key === 'pages' ? '' : ' side-top'), dataset: { sec: key } })
}
/** Section header row: name (+ fold arrow) · buttons that appear on hover */
function sideHead(key) {
  const shut = !!sideFolds()[key]
  const btn = (icon, title, fn, cls) => h('button', { type: 'button', class: cls, title, 'aria-label': title, 'aria-haspopup': cls === 'sl-menu' ? 'menu' : null,
    onclick: (e) => { e.stopPropagation(); fn(e.currentTarget) } }, svgIcon(icon))
  return h('div', { class: 'side-label', dataset: { sec: key }, onclick: (e) => toggleSideFold(key, e.currentTarget) },
    h('button', { type: 'button', class: 'sl-name', 'aria-expanded': String(!shut), title: shut ? tt('Expand') : tt('Collapse') },
      sideSecName(key), h('span', { class: 'fold' + (shut ? ' shut' : '') }, svgIcon('chevron-down'))),
    h('span', { class: 'sl-a' },
      btn('arrow-up-right', tt('Open in Library'), () => openLibrary(key)),
      btn('ellipsis', tt('Section options'), (b) => openSideSecMenu(key, b), 'sl-menu'),
      key === 'pages' && btn('plus', tt('New note'), () => sideNewPage(), 'edit-only')))
}
/** Row at the end of a section when rows are hidden beyond the show count: clicking views the whole section in Library */
function sideMore(key, n) {
  return h('div', { class: 'side-more', role: 'button', tabindex: '0', title: tt('View all in Library'),
    onclick: () => openLibrary(key), onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openLibrary(key) } } },
  h('span', { class: 'tw' }), h('span', { class: 'ti' }, svgIcon('ellipsis')), h('span', { class: 'tt' }, tt('{n} more', { n })))
}
function toggleSideFold(key, anchor) {
  const f = sideFolds()
  if (f[key]) delete f[key]; else f[key] = true
  lsSet(SIDE_FOLD_KEY, Object.keys(f).length ? f : null)
  moTreeFold(anchor, renderSideSecs)
}
/** The + in the Pages section header: a new page at top level (entering edit mode first if in view mode). Unfolds if folded */
async function sideNewPage() {
  if (S.mode !== 'edit') await enterEdit()
  if (S.mode !== 'edit') return
  const f = sideFolds()
  if (f.pages) { delete f.pages; lsSet(SIDE_FOLD_KEY, Object.keys(f).length ? f : null) }
  if (sideNarrow()) setSideHidden(true)
  addPage(null)
}
function moveSideSec(key, d) {
  setSideSecs((c) => {
    const shown = c.order.filter((k) => k !== 'fav' && k !== 'recent' && k !== 'archived' && !c.hide[k] && sideSecHasRows(k)) // One step among the visible sidebar sections
    const other = shown[shown.indexOf(key) + d]
    if (!other) return
    c.order.splice(c.order.indexOf(key), 1)
    c.order.splice(c.order.indexOf(other) + (d > 0 ? 1 : 0), 0, key)
  })
  renderSideSecs()
}
function setSideSecHidden(key, hidden) {
  setSideSecs((c) => { c.hide[key] = hidden || null })
  renderSideSecs()
}
function hideSideSec(key) {
  setSideSecHidden(key, true)
  toastAction(tt('Hid the “{name}” section from the sidebar. You can add it back from Library.', { name: sideSecName(key) }), tt('Undo'), () => setSideSecHidden(key, false))
}
const sideShowLabel = (n) => (n ? tt('{n} items', { n }) : tt('All'))
/** Section menu (•••). Sort · Show reopen a picker menu in the same place */
function openSideSecMenu(key, anchor) {
  const rect = anchor.getBoundingClientRect()
  const c = sideSecs(), shown = c.order.filter((k) => k !== 'fav' && k !== 'recent' && k !== 'archived' && !c.hide[k] && sideSecHasRows(k)), i = shown.indexOf(key)
  // Keep the header row lit while the menu is open (even when it becomes a picker menu · on the new buttons if the header was redrawn)
  const btn = () => $(`.side-label[data-sec="${key}"] .sl-menu`, ui.sideScroll)
  const sub = (items) => {
    const m = openMenu(rect, items, { keyboard: true, cls: 'side-sec-menu', onClose: () => { const b = btn(); if (b) b.setAttribute('aria-expanded', 'false') } })
    const b = m && btn()
    if (b) b.setAttribute('aria-expanded', 'true')
  }
  const sorts = [['manual', tt('Manual')], ['edited', tt('Last edited')]]
  const sortMenu = () => sub(sorts.map(([v, label]) => ({ label, checked: sideSort() === v,
    action: () => { setSideSecs((s) => { s.sort.pages = v === 'manual' ? null : v }); renderTree() } })))
  const showMenu = () => sub(SIDE_SHOW_CHOICES.map((n) => ({ label: sideShowLabel(n), checked: sideShow(key) === n,
    action: () => { setSideSecs((s) => { s.show[key] = n === SIDE_SHOW_DEFAULT[key] ? null : n }); renderTree() } })))
  sub([
    key === 'pages' && { label: tt('Sort'), icon: 'arrow-up-down', hint: sorts.find(([v]) => v === sideSort(c))[1], action: sortMenu },
    { label: tt('Show', null, 'count'), icon: 'list', hint: sideShowLabel(sideShow(key, c)), action: showMenu },
    { label: tt('Move up'), icon: 'arrow-up', off: i <= 0, action: () => moveSideSec(key, -1) },
    { label: tt('Move down'), icon: 'arrow-down', off: i < 0 || i >= shown.length - 1, action: () => moveSideSec(key, 1) },
    { label: tt('Hide from sidebar'), icon: 'eye-off', action: () => hideSideSec(key) },
  ].filter(Boolean))
}

// ---- Drawing ---------------------------------------------------------------------------------------
const favOpenKey = () => 'offidia:fav-open:' + S.doc.docId
let favOpen = null // Pages expanded inside the Favorites · Recent sections
/** Redraw the sections: Favorites · Recent rebuild their rows, the Pages section only replaces its header and attaches/detaches the tree (drawn by renderTree).
 *  Called at the end of renderTree, and when folding/unfolding a section or changing settings. */
function renderSideSecs() {
  if (!ui.sideScroll) return
  if (!favOpen || favOpen.doc !== S.doc.docId) { favOpen = new Set(lsGet(favOpenKey(), [])); favOpen.doc = S.doc.docId }
  const c = sideSecs(), fold = sideFolds()
  const node = (out, p, depth, top) => {
    const views = p.db ? p.db.views : null, kids = p.db ? [] : folderKids(p) // A database expands views instead of rows (same as the tree)
    const has = top !== null && (views ? views.length : kids.length) > 0, open = has && favOpen.has(p.id)
    out.push(h('div', { class: 'tnode' + (p.id === S.pageId && !(views && open) ? ' on' : ''), style: `--d:${depth}`, dataset: top ? { id: p.id, fav: '1' } : { id: p.id },
      onclick: () => { if (Date.now() - treeDragEnd > 300) go(p.id) } },
      h('span', { class: 'tw' + (open ? ' open' : ''), onclick: (e) => {
        if (!has) return
        e.stopPropagation()
        if (favOpen.has(p.id)) favOpen.delete(p.id); else favOpen.add(p.id)
        lsSet(favOpenKey(), favOpen.size ? [...favOpen] : null)
        moTreeFold(e.currentTarget.parentElement, renderSideSecs)
      } }, has ? svgIcon('chevron-right') : ''),
      h('span', { class: 'ti' }, pageIcon(p)),
      h('span', { class: 'tt' }, p.title || tt('Untitled')),
      kids.length ? h('span', { class: 'tn-count' }, String(kids.length)) : null,
      h('span', { class: 'ta' },
        h('button', { title: tt('Note menu'), onclick: (e) => { e.stopPropagation(); openPageMenu(p.id, e.currentTarget) } }, svgIcon('ellipsis')))))
    if (open && views) out.push(...treeViewRows(p, depth + 1))
    else if (open && depth < 12) for (const k of kids) node(out, k, depth + 1, false)
  }
  const shown = []
  for (const key of c.order) {
    if (c.hide[key] || key === 'fav' || key === 'recent' || key === 'archived') continue // Favorites · Recent · Archived live in Library, no sidebar section
    const box = ui.sideSec[key]
    if (key === 'pages') {
      const head = sideHead('pages'), old = box.firstElementChild
      if (old && old.matches('.side-label')) old.replaceWith(head); else box.prepend(head)
      // Leave the tree in place and only attach/detach it (unchanged if inside the fold-animation box)
      if (fold.pages) { if (ui.tree.parentNode === box) ui.tree.remove() } else if (!box.contains(ui.tree)) box.append(ui.tree)
      shown.push(box)
      continue
    }
    const all = key === 'fav' ? favPages() : key === 'archived' ? archivedPages() : sideRecentPages()
    if (!all.length) continue
    const n = sideShow(key, c), list = n ? all.slice(0, n) : all, out = [sideHead(key)]
    if (!fold[key]) {
      for (const p of list) node(out, p, 0, key === 'fav' ? true : null)
      if (list.length < all.length) out.push(sideMore(key, all.length - list.length))
    }
    box.replaceChildren(...out)
    shown.push(box)
  }
  const sc = ui.sideScroll, top = sc.scrollTop
  if (shown.length !== sc.children.length || shown.some((b, i) => sc.children[i] !== b)) sc.replaceChildren(...shown)
  sc.scrollTop = top
  if (ui.favBtn) {
    const on = isFav(curPage())
    ui.favBtn.classList.toggle('on', on)
    ui.favBtn.title = on ? tt('Remove from favorites') : tt('Add to favorites')
  }
}
