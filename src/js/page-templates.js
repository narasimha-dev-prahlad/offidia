// ---- Page templates ----------------------------------------------------------------
// A mold that stamps out a whole page (with subpages·DB·rows). A different feature from the DB's "New row template".
// My templates are stored as copies in doc.templates; to edit one, take an edit page (page.tplEdit = template id) out into the document
// edit it like a normal page, then put it back with "Save to template" (the edit page disappears then).
/**
 * Deep-clone a page bundle: issue fresh ids for pages·blocks·sync bundles, and re-link to the new ids the parent·child-page blocks pointing inside the bundle,
 * database blocks·in-text links (mentions·block links)·button actions·default row templates·property values.
 * Links pointing outside the bundle and asset references ('asset:key') are left as-is. Comments·favorites are not carried over.
 * If rootAs is given, the root means the (already existing) page with that id — when only the root's blocks are to be reused.
 * Returns: { root, pages: [root, ...rest] }
 */
function clonePageTree(pages, rootId, rootAs = null) {
  const pmap = new Map(pages.map((p) => [p.id, p.id === rootId && rootAs ? rootAs : uid('p')]))
  const bmap = new Map(), smap = new Map()
  for (const p of pages) for (const b of p.blocks || []) bmap.set(b.id, uid('b'))
  const ref = (v) => (typeof v === 'string' && pmap.has(v) ? pmap.get(v) : v)
  const fix = (html) => {
    if (!str(html).includes('data-page')) return html
    const d = INERT.createElement('div')
    d.innerHTML = html
    for (const a of d.querySelectorAll('a[data-page]')) {
      const old = a.getAttribute('data-page'), id = pmap.get(old) || old, blk = a.getAttribute('data-block')
      if (blk != null) {
        const nb = bmap.get(blk) || blk
        if (id === old && nb === blk) continue
        a.setAttribute('href', `#p/${id}/b/${nb}`); a.setAttribute('data-page', id); a.setAttribute('data-block', nb)
      } else if (id !== old) { a.setAttribute('href', '#p/' + id); a.setAttribute('data-page', id) }
    }
    return d.innerHTML
  }
  const block = (b) => {
    const c = { ...b, id: bmap.get(b.id) || uid('b') }
    if (c.type === 'page') c.page = ref(c.page)
    if (c.type === 'database') { c.db = ref(c.db); if (Array.isArray(c.views)) for (const v of c.views) { if (isObj(v) && v.db) v.db = ref(v.db); if (isObj(v) && Array.isArray(v.subOpen)) v.subOpen = v.subOpen.map(ref) } } // Expanded state of subitems in linked views
    if (c.type === 'synced') { if (!smap.has(c.sync)) smap.set(c.sync, 's-' + uid('b')); c.sync = smap.get(c.sync) }
    if (c.type === 'button' && Array.isArray(c.actions)) for (const x of c.actions) {
      if (!isObj(x)) continue
      for (const k of ['page', 'parent', 'db']) if (k in x) x[k] = ref(x[k])
      if (Array.isArray(x.blocks)) for (const u of x.blocks) if (isObj(u)) mapBlockHtml(u, fix)
    }
    return mapBlockHtml(c, fix) // Text · captions · table cells (already a deep copy, so fix in place)
  }
  const now = nowIso()
  const out = pages.map((p) => {
    const c = cloneJson(p)
    c.id = pmap.get(p.id)
    c.parent = pmap.get(p.parent) || null
    c.created = now
    for (const k of ['updated', 'fav', 'tplEdit', 'locked', 'archived']) delete c[k] // Lock·archive state is not carried over: so pages created from a template·edit pages are not created locked·archived
    if (isObj(c.db) && pmap.has(c.db.defaultTemplate)) c.db.defaultTemplate = pmap.get(c.db.defaultTemplate)
    if (isObj(c.db) && Array.isArray(c.db.views)) for (const v of c.db.views) if (isObj(v) && Array.isArray(v.subOpen)) v.subOpen = v.subOpen.map(ref) // Subitem expanded state also maps to the copy's rows (subitems·deps settings still match as-is, being property ids)
    // Relations: DBs cloned together link copy-to-copy; to a DB outside the bundle the link stays one-way (the outside pair property does not know the copy)
    if (isObj(c.db) && Array.isArray(c.db.props)) for (const x of c.db.props) if (x.type === 'relation') { if (pmap.has(x.db)) x.db = pmap.get(x.db); else delete x.pair }
    if (isObj(c.props)) for (const [k, v] of Object.entries(c.props)) c.props[k] = Array.isArray(v) ? v.map(ref) : ref(v)
    c.blocks = (c.blocks || []).map(block)
    cmStripPage(c)
    return c
  })
  const root = out[Math.max(0, pages.findIndex((p) => p.id === rootId))]
  return { root, pages: [root, ...out.filter((p) => p !== root)] }
}
/** Insert pages after parentId's last descendant (at the very end if none) (inside a commit). */
function addPagesUnder(parentId, list) {
  if (!list.length) return
  const all = S.doc.pages
  let at = all.length
  if (parentId && pageById(parentId)) { const d = pageDescendants(parentId); at = all.indexOf(d.length ? d[d.length - 1] : pageById(parentId)) + 1 }
  all.splice(at, 0, ...list)
}
/** Remove pages without going through trash (inside a commit). When putting away an edit page. */
function removePagesHard(ids) {
  S.doc.pages = S.doc.pages.filter((q) => !ids.has(q.id))
  if (!S.doc.pages.length) S.doc.pages.push(newPage(tt('New note')))
  if (ids.has(S.doc.home)) S.doc.home = S.doc.pages[0].id
}

const tb = (type, html = '', extra) => Object.assign(newBlock(type), type === 'code' ? { text: html } : type === 'divider' ? {} : type === 'page' ? { page: html } : type === 'database' ? { db: html } : { html }, extra)
const tplDb = (id, parent, title, props, views, rows) => [
  { id, title, icon: '', parent, blocks: [], db: normalizeDb({ props, views: views.map((v) => makeView(v, props)) }) },
  ...rows.map(([rt, rp], i) => ({ id: `${id}-r${i}`, title: rt, icon: '', parent: id, blocks: [], props: rp })),
]
const tplToday = () => fmtDate(ymd(new Date()))
/** Built-in templates. make() creates a fresh [root, ...children] page bundle (ids are reissued on use). */
const BUILTIN_TEMPLATES = [
  { id: 'builtin:meeting', name: tt('Meeting notes'), icon: '📝', desc: tt('Agenda · Discussion · Decisions · Action items'), make: () => [{ id: 'r', title: tt('Meeting notes'), icon: '📝', parent: null, blocks: [
    tb('p', tt('<b>Date</b> {date}', { date: tplToday() })), tb('p', tt('<b>Attendees</b> ')), tb('p', tt('<b>Location</b> ')),
    tb('h2', tt('Agenda')), tb('number', tt('First topic')), tb('number', tt('Second topic')),
    tb('h2', tt('Discussion')), tb('bullet', ''),
    tb('h2', tt('Decisions')), tb('bullet', ''),
    tb('h2', tt('To-do')), tb('todo', tt('Owner — task (due date)')), tb('todo', ''),
    tb('callout', tt('Next meeting: '), { icon: '🗓️' }),
  ] }] },
  { id: 'builtin:todo', name: tt('To-do list'), icon: '✅', desc: tt('Today · This week · Later'), make: () => [{ id: 'r', title: tt('To-do list'), icon: '✅', parent: null, blocks: [
    tb('h2', tt('Today')), tb('todo', tt('The one most important thing')), tb('todo', ''), tb('todo', ''),
    tb('h2', tt('This week')), tb('todo', ''), tb('todo', ''),
    tb('h2', tt('Later')), tb('todo', ''),
    tb('divider'), tb('callout', tt("Check off what you finish, and move what's left to tomorrow at the end of the day."), { icon: '💡' }),
  ] }] },
  { id: 'builtin:diary', name: tt('Journal'), icon: '📔', desc: tt("What happened today · Highlights · Tomorrow's to-dos"), make: () => [{ id: 'r', title: tt('Journal — {date}', { date: tplToday() }), icon: '📔', parent: null, blocks: [
    tb('quote', tt('Today in one line: ')),
    tb('h3', tt('What happened today')), tb('p', ''),
    tb('h3', tt('Highlights')), tb('bullet', ''),
    tb('h3', tt('What could have gone better')), tb('bullet', ''),
    tb('h3', tt("Tomorrow's to-dos")), tb('todo', ''),
  ] }] },
  { id: 'builtin:project', name: tt('Project plan'), icon: '🚀', desc: tt('Goal · Timeline · Task board · Meeting log (sub-note)'), make: () => [
    { id: 'r', title: tt('Project plan'), icon: '🚀', parent: null, blocks: [
      tb('callout', tt('<b>Goal</b> What will be different when this project is done? Sum it up in one sentence.'), { icon: '🎯' }),
      tb('h2', tt('Overview')), tb('bullet', tt('<b>Background</b> ')), tb('bullet', tt('<b>Scope</b> ')), tb('bullet', tt('<b>People</b> ')),
      tb('h2', tt('Timeline')), tb('number', tt('Prepare — ')), tb('number', tt('Execute — ')), tb('number', tt('Wrap up — ')),
      tb('h2', tt('Tasks')), tb('database', 'tasks'),
      tb('h2', tt('Related notes')), tb('page', 'notes'),
      tb('h2', tt('Risks')), tb('toggle', tt('What if the schedule slips?'), { open: true }), tb('p', tt("Write down how you'll respond."), { indent: 1 }),
    ] },
    ...tplDb('tasks', 'r', tt('Tasks'), [
      { id: 'title', name: tt('Tasks', null, 'prop'), type: 'title' },
      { id: 'c-state', name: tt('Status'), type: 'status', options: [{ id: 'o-todo', name: tt('Not started'), color: 'default' }, { id: 'o-doing', name: tt('In progress'), color: 'blue' }, { id: 'o-done', name: tt('Done'), color: 'green' }] },
      { id: 'c-who', name: tt('Owner'), type: 'text' }, { id: 'c-due', name: tt('Due'), type: 'date' },
    ], ['board', 'table'], [[tt('Gather requirements'), { 'c-state': 'o-doing' }], [tt('Set the schedule'), { 'c-state': 'o-todo' }], [tt('Kickoff meeting'), { 'c-state': 'o-todo' }]]),
    { id: 'notes', title: tt('Meeting log'), icon: '🗒️', parent: 'r', blocks: [
      tb('p', tt('Notes from <a href="#p/r" data-page="r">Project plan</a> meetings, by date.')),
      tb('h3', tplToday()), tb('bullet', ''),
    ] },
  ] },
  { id: 'builtin:reading', name: tt('Reading list'), icon: '📚', desc: tt('Track what to read in a table and a board'), make: () => [
    { id: 'r', title: tt('Reading list'), icon: '📚', parent: null, blocks: [
      tb('p', tt('Collect the books, articles, and videos you want to get to, and track them by status. Open a row to leave notes.')),
      tb('database', 'list'),
    ] },
    ...tplDb('list', 'r', tt('Reading list'), [
      { id: 'title', name: tt('Title'), type: 'title' },
      { id: 'c-state', name: tt('Status'), type: 'status', options: [{ id: 'o-todo', name: tt('To read'), color: 'default' }, { id: 'o-doing', name: tt('Reading'), color: 'blue' }, { id: 'o-done', name: tt('Finished'), color: 'green' }] },
      { id: 'c-kind', name: tt('Type'), type: 'select', options: [{ id: 'o-book', name: tt('Book'), color: 'brown' }, { id: 'o-article', name: tt('Article'), color: 'purple' }, { id: 'o-video', name: tt('Video'), color: 'red' }] },
      { id: 'c-url', name: tt('Link'), type: 'url' }, { id: 'c-score', name: tt('Rating'), type: 'number' }, { id: 'c-done', name: tt('Finished on'), type: 'date' },
    ], ['table', 'board'], [[tt('First thing to read'), { 'c-state': 'o-todo', 'c-kind': 'o-book' }], ['', { 'c-state': 'o-todo' }]]),
  ] },
  { id: 'builtin:weekly', name: tt('Weekly plan'), icon: '🗓️', desc: tt("This week's goals and daily to-dos"), make: () => [{ id: 'r', title: tt('Weekly plan'), icon: '🗓️', parent: null, blocks: [
    tb('callout', tt("<b>This week's goals</b> "), { icon: '🎯' }),
    ...[1, 2, 3, 4, 5].flatMap((i) => [tb('h3', fmtDow(i, 'long')), tb('todo', '')]),
    tb('h3', tt('Weekend')), tb('bullet', ''),
    tb('h2', tt('Reflection')), tb('bullet', tt('What went well: ')), tb('bullet', tt('What to change next week: ')),
  ] }] },
]
const allTemplates = () => [...templatesOf(), ...BUILTIN_TEMPLATES]
const tplById = (id) => templatesOf().find((t) => t.id === id) || null
function tplSource(t) {
  if (!t.make) return { pages: t.pages, root: t.root }
  const pages = t.make()
  for (const p of pages) p.blocks = p.blocks.map((b) => normalizeBlock(b, b.id))
  return { pages, root: pages[0].id }
}

/** Save a page (with subpages·DB·rows) as one of my templates. The original is left as-is. Returns: the template */
function saveAsTemplate(id) {
  const p = pageById(id)
  if (!p || !needEdit()) return null
  endRun()
  const { root, pages } = clonePageTree([p, ...pageDescendants(id)], id)
  root.parent = null
  delete root.props // If it was a DB row, property values are left behind
  delete root.tpl
  const tpl = { id: uid('tpl'), name: p.title || tt('Untitled template'), icon: p.icon || '', created: nowIso(), root: root.id, pages }
  commit(() => setExtra('templates', [...templatesOf(), tpl]), { render: false })
  toastAction(tt('Saved “{name}” as a note template', { name: tpl.name }), tt('View templates'), () => openTemplates(), 5000)
  return tpl
}
/** Create and open a new page (including subpages) from a template. Returns: the new root page id */
function newPageFromTemplate(tpl, parentId = null) {
  if (!needEdit()) return null
  if (parentId && !pageById(parentId)) parentId = null
  const src = tplSource(tpl)
  const { root, pages } = clonePageTree(src.pages, src.root)
  if (root.folder && parentId && (dbPageOf(parentId) || isRowPage(pageById(parentId)))) delete root.folder // Stamped under a database: root becomes a row, not a folder
  root.parent = parentId
  commit(() => {
    addPagesUnder(parentId, pages)
    if (parentId) { S.expanded.add(parentId); lsSet(expandKey(), [...S.expanded]) }
  }, { render: false })
  go(root.id)
  return root.id
}
/** Put a template's body into the current page. With blockId, at that block (replacing it if empty); without, replace the whole body. */
function fillFromTemplate(tpl, pageId, blockId = null) {
  const p = pageById(pageId)
  if (!p || p.db || p.folder || !needEdit()) return false
  if (pageLocked(p)) { toast(tt('This note is locked. Unlock it before inserting a template.')); return false }
  const src = tplSource(tpl)
  const asDb = !!src.pages.find((q) => q.id === src.root).db // A template whose root is a database is inserted as an inline database
  const { root, pages } = clonePageTree(src.pages, src.root, asDb ? null : p.id)
  commit(() => {
    let list = root.blocks
    if (asDb) { root.parent = p.id; list = [newBlock('database', { db: root.id })] }
    if (blockId) {
      const anchor = blockById(blockId, p), i = anchor ? p.blocks.indexOf(anchor) : p.blocks.length - 1
      if (anchor) for (const b of list) setIndent(b, indentOf(b) + indentOf(anchor))
      if (anchor && isRich(anchor.type) && !htmlToText(anchor.html)) p.blocks.splice(i, 1, ...list); else p.blocks.splice(i + 1, 0, ...list)
    } else {
      p.blocks = list
      if ((!p.title || p.title === tt('New note')) && root.title) p.title = root.title // Fresh pages carry the default title: a template fill replaces it
      if (!p.icon) p.icon = root.icon
      if (!asDb) for (const k of ['cover', 'coverPos', 'font', 'smallText', 'fullWidth']) if (root[k] != null && p[k] == null) p[k] = root[k]
    }
    if (!p.blocks.length) p.blocks.push(newBlock('p'))
    addPagesUnder(p.id, asDb ? pages : pages.slice(1))
  })
  return true
}
function renameTemplate(tplId, name) {
  const t = tplById(tplId)
  name = str(name).trim()
  if (!t || !name || name === t.name || !needEdit()) return false
  commit(() => setExtra('templates', templatesOf().map((x) => (x.id === tplId ? { ...x, name } : x))), { render: false })
  renderAll()
  return true
}
function removeTemplate(tplId) {
  if (!tplById(tplId) || !needEdit()) return false
  commit(() => setExtra('templates', templatesOf().filter((x) => x.id !== tplId)), { render: false })
  renderAll()
  return true
}
/** Ids of template edit pages (and their subpages·rows). They are working copies temporarily taken out into the document,
 *  so they are not exposed to search·notifications·export (all)·sidebar·favorites·recent·backlinks·mention candidates (reopened via "Fix" in the template window). */
const NO_IDS = new Set()
/** Edit pages currently taken out. Exclude ones whose template being edited was deleted (no way back, so they show in the tree like normal pages). */
const tplEditRoots = () => S.doc.pages.filter((p) => p.tplEdit && tplById(p.tplEdit))
function tplEditIds() {
  const roots = tplEditRoots()
  if (!roots.length) return NO_IDS
  const ids = new Set()
  for (const r of roots) { ids.add(r.id); for (const d of pageDescendants(r.id)) ids.add(d.id) }
  return ids
}
/** Edit a template: take its edit page out into the document and open it (there, if one is already out). */
const TPL_BACK = new Map() // Edit page id → page id to return to
function editTemplate(tplId) {
  const t = tplById(tplId)
  if (!t || !needEdit()) return null
  const open = S.doc.pages.find((p) => p.tplEdit === t.id)
  if (open) { go(open.id); return open.id }
  const { root, pages } = clonePageTree(t.pages, t.root)
  root.tplEdit = t.id
  TPL_BACK.set(root.id, S.pageId)
  commit(() => addPagesUnder(null, pages), { render: false })
  go(root.id)
  return root.id
}
/** Put away the edit page and go back. With save, put its contents back into the template (as a new template if the template is gone). */
function closeTplEdit(pageId, save) {
  const p = pageById(pageId)
  if (!p || !p.tplEdit || !needEdit()) return false
  endRun()
  const t = tplById(p.tplEdit)
  const tree = [p, ...pageDescendants(p.id)], ids = new Set(tree.map((q) => q.id))
  const { root, pages } = clonePageTree(tree, p.id)
  root.parent = null
  const back = TPL_BACK.get(p.id)
  commit(() => {
    if (save && t) setExtra('templates', templatesOf().map((x) => (x.id === t.id ? { ...x, icon: p.icon || '', root: root.id, pages } : x)))
    else if (save) setExtra('templates', [...templatesOf(), { id: uid('tpl'), name: p.title || tt('Untitled template'), icon: p.icon || '', created: nowIso(), root: root.id, pages }])
    removePagesHard(ids)
  }, { render: false })
  TPL_BACK.delete(p.id)
  go(back && pageById(back) ? back : S.doc.home, { replace: true })
  if (save) toastAction(tt('Saved template “{name}”', { name: t ? t.name : p.title || tt('Untitled template') }), tt('View templates'), () => openTemplates(), 4000)
  return true
}
function tplEditBanner(p) {
  const t = tplById(p.tplEdit), edit = S.mode === 'edit'
  return h('div', { class: 'x-banner tpl' }, h('span', null, '🧩'),
    h('span', { class: 'grow' }, t ? tt("You're editing the note template “{name}”. Click “Save to template” to use these changes for notes you create from this template from now on; this editing note will then be removed.", { name: t.name })
      : tt('The template this note was editing has been deleted. You can save it as a new template or keep it as a regular note.')),
    edit && h('button', { class: 'primary', onclick: () => closeTplEdit(p.id, true) }, t ? tt('Save to template') : tt('Save as new template')),
    edit && h('button', { onclick: async () => {
      if (await modal({ title: tt('Cancel editing'), body: tt('Discard the changes made on this editing note? The template will stay as it is.'), actions: [{ label: tt('Keep editing') }, { label: tt('Discard'), value: true, danger: true }] })) closeTplEdit(p.id, false)
    } }, tt('Discard changes')),
    edit && h('button', { title: tt('Unlink from the template and keep this as a regular note'), onclick: () => commit(() => { delete p.tplEdit }) }, tt('Keep as regular note')))
}
/** Pick · manage templates. mode: new (new page) · apply (start an empty page from a template) · insert (/Template: insert at the block) */
function openTemplates({ mode = 'new', pageId = null, blockId = null } = {}) {
  if (!needEdit()) return
  const P = openPanel(mode === 'new' ? tt('🧩 Note templates') : mode === 'apply' ? tt('🧩 Start from a template') : tt('🧩 Insert a template'))
  const useLabel = mode === 'new' ? tt('Create note') : mode === 'apply' ? tt('Apply to this note') : tt('Insert here')
  const cur = pageById(S.pageId)
  const under = h('input', { type: 'checkbox' })
  const use = (t) => {
    P.close()
    if (mode === 'new') newPageFromTemplate(t, under.checked && cur ? cur.id : null)
    else fillFromTemplate(t, mode === 'apply' ? pageId : S.pageId, mode === 'insert' ? blockId : null)
  }
  const q = h('input', { type: 'search', class: 'xp-in grow', placeholder: tt('Search templates'), spellcheck: 'false' })
  const list = h('div', { class: 'xp-list' })
  const row = (t) => {
    const mine = !t.make
    let name
    if (mine) {
      name = h('input', { class: 'xp-name', value: t.name, spellcheck: 'false', title: tt('Template name'), 'aria-label': tt('Template name') })
      name.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) name.blur() })
      name.addEventListener('change', () => { if (!renameTemplate(t.id, name.value)) name.value = t.name; else paint() })
    }
    return h('div', { class: 'xp-row', dataset: { tpl: t.id } },
      h('span', { class: 'ic' }, iconNode(t.icon || defaultPageIcon())),
      h('div', { class: 'main' }, mine ? name : h('b', null, t.name),
        h('small', null, mine ? tt('{n} notes · Saved {when}', { n: t.pages.length, when: fmtWhen(t.created) }) : t.desc)),
      h('button', { class: 'xb primary', onclick: () => use(t) }, useLabel),
      mine && h('button', { class: 'xb', title: tt('Rename'), onclick: () => { name.focus(); name.select() } }, tt('Rename')),
      mine && h('button', { class: 'xb', title: tt("Edit the template's content"), onclick: () => { P.close(); editTemplate(t.id) } }, S.doc.pages.some((p) => p.tplEdit === t.id) ? tt('Editing — open') : tt('Edit')),
      mine && h('button', { class: 'xb danger', onclick: async () => {
        const ok = await modal({ title: tt('Delete template'), body: tt('Delete the note template “{name}”? Notes already created from it will stay.', { name: t.name }),
          actions: [{ label: tt('Cancel') }, { label: tt('Delete'), value: true, danger: true }] })
        if (ok) { removeTemplate(t.id); paint() }
      } }, tt('Delete')),
      !mine && h('button', { class: 'xb', title: tt('Copy to my templates and edit'), onclick: () => {
        const src = tplSource(t), c = clonePageTree(src.pages, src.root)
        const nt = { id: uid('tpl'), name: t.name, icon: t.icon || '', created: nowIso(), root: c.root.id, pages: c.pages }
        commit(() => setExtra('templates', [...templatesOf(), nt]), { render: false })
        P.close(); editTemplate(nt.id)
      } }, tt('Copy and edit')))
  }
  const paint = () => {
    const ql = q.value.trim().toLowerCase(), hit = (t) => !ql || (t.name + ' ' + (t.desc || '')).toLowerCase().includes(ql)
    const mine = templatesOf().filter(hit), built = BUILTIN_TEMPLATES.filter(hit)
    list.textContent = ''
    list.append(h('div', { class: 'xp-sec' }, tt('My templates')),
      ...(mine.length ? mine.map(row) : [h('div', { class: 'xp-empty' }, ql ? tt('No results') : tt("None yet. Choose “Save as note template” from a note's ⋯ menu or its menu in the sidebar, and it will show up here."))]),
      h('div', { class: 'xp-sec' }, tt('Built-in templates')), ...(built.length ? built.map(row) : [h('div', { class: 'xp-empty' }, tt('No results'))]))
  }
  q.addEventListener('input', paint)
  P.body.append(h('div', { class: 'xp-bar' }, q,
    mode === 'new' && cur && !cur.db && h('label', { class: 'hist-toggle', title: tt('When off, the note is created at the top level') }, under, tt('Create under “{title}”', { title: titleOf(cur) }))), list)
  paint()
  q.focus()
}
/** Guidance for a new empty page: write directly or start from a template */
let tplHintEl = null
const isBlankPage = (p) => !p.db && isLivePage(p) && !isRowPage(p) && !pageLocked(p) && p.blocks.length <= 1 && p.blocks.every((b) => b.type === 'p' && !b.html && !indentOf(b))
function renderTplHint(p, edit) {
  tplHintEl = null
  if (!edit || !isBlankPage(p)) return
  tplHintEl = h('div', { class: 'tpl-hint' }, tt('This note is empty. Start writing, or start from a template.'),
    h('div', { class: 'tpl-chips' },
      allTemplates().slice(0, 5).map((t) => h('button', { title: t.desc || tt('My templates'), onclick: () => fillFromTemplate(t, p.id) }, iconNode(t.icon || defaultPageIcon()), ' ' + t.name)),
      h('button', { onclick: () => openTemplates({ mode: 'apply', pageId: p.id }) }, tt('More templates…'))))
  ui.page.append(tplHintEl)
}

