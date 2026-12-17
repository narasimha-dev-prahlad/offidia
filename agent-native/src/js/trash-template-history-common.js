// ---- Trash · page templates · version history: common ---------------------------------------
// All three live in separate top-level fields of the document JSON (written after pages/assets). When empty, the field itself is omitted (as in older documents).
//  - doc.trash     = [{ id, at, root, from, pos, home?, pages: [root, ...subpages/DBs/DB rows] }]  Bundle of deleted pages (newest first)
//  - doc.trashDays = Trash auto-cleanup deadline (days). Absent means 30; 0 disables it.
//  - doc.templates = [{ id, name, icon, created, root, pages: [root, ...subpages] }]              My page templates
//  - doc.history   = [{ id, page, at, kind: auto|manual|restore, title, icon, blocks, props? }]  Page snapshots (oldest first)
// Pages in the trash and templates are not in doc.pages. So the tree, favorites, recents, search, backlinks, mention candidates, move targets, DB views, and export
// never show them without special handling, and links, subpage blocks, and linked views pointing at such a page appear as "Deleted page".
// A trashed page cannot be found via pageById; it opens only via curPage (read-only). Shared helpers for other features: isTrashed(id), livePages().
// (The DB "New row template" (page.tpl, db.defaultTemplate) is a separate feature. Templates here stamp out a whole page: "Page template".)
// Immutability rule: never mutate the trash/templates arrays or their entries; build new ones and swap them in (undo snapshots hold references).
const X_KEYS = ['trash', 'trashDays', 'templates', 'history']
const trashOf = (doc = S.doc) => (doc && doc.trash) || []
const templatesOf = (doc = S.doc) => (doc && doc.templates) || []
const historyOf = (doc = S.doc) => (doc && doc.history) || []
function setExtra(key, list) { if (list.length) S.doc[key] = list; else delete S.doc[key] }
let TIDX = { src: null, map: new Map() }
function trashIndex() {
  const t = (S.doc && S.doc.trash) || null
  if (TIDX.src !== t) {
    const map = new Map()
    for (const e of t || []) for (const p of e.pages) map.set(p.id, [p, e])
    TIDX = { src: t, map }
  }
  return TIDX.map
}
const trashedPage = (id) => { const x = trashIndex().get(id); return x ? x[0] : null }
const trashEntryOf = (id) => { const x = trashIndex().get(id); return x ? x[1] : null }
/** Shared helper: whether the page with this id is in the trash */
const isTrashed = (pageId) => trashIndex().has(pageId)
/** Shared helper: live pages (not in trash/templates). Exactly the document's pages. */
const livePages = () => S.doc.pages
const isLivePage = (p) => !!p && pageById(p.id) === p
/** Whether the currently open page is in the trash (read-only view) */
const isTrashView = () => !!S.doc && !pageById(S.pageId) && isTrashed(S.pageId)
/** In normalizeDoc: find a DB that is in the trash (the source of a linked view) */
const trashedIn = (doc, id) => { for (const e of trashOf(doc)) for (const p of e.pages) if (p.id === id) return p; return null }
function needEdit() {
  if (S.mode === 'edit') return true
  toast(tt('Only available in edit mode'))
  return false
}
const fmtWhen = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : d.toLocaleString(UI_LOCALE) }
const cloneJson = (v) => JSON.parse(JSON.stringify(v))
const titleOf = (p) => (p && p.title) || tt('Untitled')

/** Version history to save: only for live or trashed pages (history of permanently deleted pages is dropped at save time) */
function histForSave(doc) {
  const all = historyOf(doc)
  if (!all.length) return all
  const known = new Set(doc.pages.map((p) => p.id))
  for (const e of trashOf(doc)) for (const p of e.pages) known.add(p.id)
  return all.every((s) => known.has(s.page)) ? all : all.filter((s) => known.has(s.page))
}
/** Tail of docText: the four fields are written after pages/assets. One entry per line. */
function docTextExtras(L, doc) {
  const parts = []
  if (trashOf(doc).length) parts.push(['trash', doc.trash])
  if (doc.trashDays != null) parts.push(['trashDays', doc.trashDays])
  if (templatesOf(doc).length) parts.push(['templates', doc.templates])
  const hist = histForSave(doc)
  if (hist.length) parts.push(['history', hist])
  for (const [k, v] of parts) {
    L[L.length - 1] += ','
    if (!Array.isArray(v)) { L.push(`  ${JSON.stringify(k)}: ${JSON.stringify(v)}`); continue }
    L.push(`  ${JSON.stringify(k)}: [`)
    v.forEach((e, i) => L.push('    ' + JSON.stringify(e) + (i < v.length - 1 ? ',' : '')))
    L.push('  ]')
  }
}
/** usedAssets: assets referenced by trash, templates, and version history also count as used (assets are not re-embedded; doc.assets is written alongside) */
function extraAssetText(doc) {
  return doc.trash || doc.templates || doc.history ? JSON.stringify([doc.trash, doc.templates, histForSave(doc)]) : ''
}
/** Undo snapshots also carry trash, templates, and members (references only — replace with a new array when changing). Version history accumulates independently of undo. */
const extraSnap = () => ({ trash: S.doc.trash, templates: S.doc.templates, people: S.doc.people })
function extraRestore(x) {
  if (!x) return
  setExtra('trash', x.trash || [])
  setExtra('templates', x.templates || [])
  setExtra('people', x.people || []) // Members: undoing an import also removes people added by that import
}
/** Changes not recorded in undo (version history, auto-cleanup, settings): only schedule a save. */
let extraBusy = false
function quietTouch() {
  S.rev++
  S.doc.modified = nowIso()
  extraBusy = true
  try { for (const fn of changeHooks) fn() } finally { extraBusy = false }
}

/** Part of normalizeDoc: sanitize untrusted trash, trashDays, templates, and history. */
function normalizeExtras(doc, raw, fixId) {
  const isoOf = (v) => (Number.isNaN(Date.parse(str(v))) ? nowIso() : str(v))
  const normPages = (list, tag) => (Array.isArray(list) ? list : []).filter(isObj).map((p, i) => {
    const page = { ...p, id: fixId(p.id, `${tag}-p${i}`), title: str(p.title), icon: str(p.icon), parent: str(p.parent) || null }
    page.blocks = (Array.isArray(p.blocks) ? p.blocks : []).filter(isObj).map((b, j) => normalizeBlock(b, fixId(b.id, `${page.id}-b${j}`)))
    if ('db' in p) { const db = normalizeDb(p.db); if (db) page.db = db; else delete page.db }
    if ('props' in p) { if (isObj(p.props)) page.props = { ...p.props }; else delete page.props }
    if ('comments' in p) { const cm = normalizeComments(p.comments); if (cm) page.comments = cm; else delete page.comments }
    normalizePageLook(page)
    if (page.folder) delete page.remind // Folders are containers, no reminder
    return page
  })
  const trash = (Array.isArray(raw.trash) ? raw.trash : []).filter(isObj).map((t, i) => {
    const before = (Array.isArray(t.pages) ? t.pages : []).filter(isObj).map((p) => p.id)
    const pages = normPages(t.pages, `trash${i}`)
    if (!pages.length) return null
    const root = pages[Math.max(0, before.indexOf(t.root))]
    const out = { ...t, id: str(t.id) || `t${i}`, at: isoOf(t.at), root: root.id, from: str(t.from) || null,
      pos: Number.isInteger(t.pos) ? t.pos : -1, pages: [root, ...pages.filter((p) => p !== root)] }
    if (t.home) out.home = true; else delete out.home
    return out
  }).filter(Boolean)
  if (trash.length) doc.trash = trash; else delete doc.trash
  delete doc.trashDays
  if ('trashDays' in raw) {
    const n = Math.floor(Number(raw.trashDays))
    if (Number.isFinite(n) && n >= 0 && n !== TRASH_DAYS_DEFAULT) doc.trashDays = Math.min(3650, n)
  }
  const templates = (Array.isArray(raw.templates) ? raw.templates : []).filter(isObj).map((t, i) => {
    const before = (Array.isArray(t.pages) ? t.pages : []).filter(isObj).map((p) => p.id)
    const pages = normPages(t.pages, `tpl${i}`)
    if (!pages.length) return null
    const root = pages[Math.max(0, before.indexOf(t.root))]
    const ids = new Set(pages.map((p) => p.id))
    root.parent = null
    for (const p of pages) if (p !== root && (!ids.has(p.parent) || p.parent === p.id)) p.parent = root.id
    return { ...t, id: str(t.id) || `tpl${i}`, name: str(t.name) || root.title || tt('Untitled template'), icon: str(t.icon),
      created: isoOf(t.created), root: root.id, pages: [root, ...pages.filter((p) => p !== root)] }
  }).filter(Boolean)
  if (templates.length) doc.templates = templates; else delete doc.templates
  // Version history: only for live or trashed pages. Block ids must stay equal to the originals (for diff comparison), so leave them unchanged.
  const known = new Set(doc.pages.map((p) => p.id))
  for (const t of trash) for (const p of t.pages) known.add(p.id)
  const history = (Array.isArray(raw.history) ? raw.history : []).filter((s) => isObj(s) && known.has(s.page)).map((s, i) => {
    const out = { ...s, id: str(s.id) || `h${i}`, page: s.page, at: isoOf(s.at), kind: HIST_KINDS[s.kind] ? s.kind : 'auto', title: str(s.title), icon: str(s.icon) }
    out.blocks = (Array.isArray(s.blocks) ? s.blocks : []).filter(isObj).map((b, j) => normalizeBlock(b, str(b.id) || `${out.id}-b${j}`))
    if (isObj(s.props)) out.props = { ...s.props }; else delete out.props
    return out
  })
  if (history.length) doc.history = history; else delete doc.history
}

/** Wide centered window (trash, templates, version history). Closes with Esc or an outside click. */
function openPanel(title, cls = '') {
  closeMenu(); closePop(); hideFmt()
  const body = h('div', { class: 'xp-body' })
  const P = { body, close: () => { back.remove(); document.removeEventListener('keydown', onKey, true) } }
  const back = h('div', { class: 'modal-back', onmousedown: (e) => { if (e.target === back) P.close() } },
    h('div', { class: 'modal xp' + (cls ? ' ' + cls : ''), role: 'dialog', 'aria-modal': 'true' },
      h('div', { class: 'xp-head' }, h('h2', null, ico(title)), h('button', { class: 'xp-x', title: tt('Close (Esc)'), onclick: () => P.close() }, svgIcon('x'))), body))
  const onKey = (e) => { // If a confirm dialog is above, it gets the key first
    if (e.key !== 'Escape' || $$('.modal-back').pop() !== back) return
    e.preventDefault(); e.stopPropagation(); P.close()
  }
  document.body.append(back)
  document.addEventListener('keydown', onKey, true)
  return P
}
/** Read-only block list (trash view, version preview). Toggles are expanded and databases shown as placeholders. Clicking does nothing. */
function roBlocks(blocks, mark) {
  const box = h('div', { class: 'blocks x-ro' })
  const dbRow = (b, ind) => {
    const d = dbPageOf(b.db) || trashedPage(b.db)
    return h('div', { class: 'blk', dataset: { id: b.id, type: 'database' }, style: `--indent:${ind}` },
      h('div', { class: 'body' }, h('div', { class: 'db-missing' }, ...withIcon('database', tt('Database') + (d ? ' — ' + titleOf(d) : '')))))
  }
  try {
    // Draw the same way as the editor (multi-column columns, toggle titles, tables, equations…). Expand all toggles and leave only database placeholders.
    const src = new Map(blocks.map((b) => [b.id, b]))
    if (src.size !== blocks.length) throw new Error('dup')
    const list = blocks.map((b) => (b.type === 'database' ? { id: b.id, type: 'p', html: '', ...(b.indent ? { indent: b.indent } : {}) } : isToggle(b) && !b.open ? { ...b, open: true } : b))
    renderRange(box, list, 0, list.length, 0, false)
    for (const el of $$('.blk', box)) {
      const b = src.get(el.dataset.id)
      if (!b) continue
      let row = el
      if (b.type === 'database') { row = dbRow(b, el.style.getPropertyValue('--indent') || 0); el.replaceWith(row) }
      if (mark) mark(row, b)
    }
  } catch { // If the structure is off (e.g. a mixed list from diff view), draw one line at a time
    box.textContent = ''
    const counters = []
    for (const b of blocks) {
      const ind = indentOf(b)
      counters.length = ind + 1
      counters[ind] = b.type === 'number' ? (counters[ind] || 0) + 1 : 0
      let el
      try { el = b.type === 'database' ? dbRow(b, ind) : renderBlock(isToggle(b) ? { ...b, open: true } : b, counters[ind], false) }
      catch { el = h('div', { class: 'blk', style: `--indent:${ind}` }, h('div', { class: 'txt' }, blockPlain(b))) }
      if (mark) mark(el, b)
      box.append(el)
    }
  }
  box.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation() }, true)
  return box
}
/** Notification with a button */
function toastAction(msg, label, fn, ms = 7000) {
  toast(msg, ms)
  toastEl.append(h('button', { class: 'toast-act', onclick: () => { toastEl.hidden = true; fn() } }, label))
}

// Things called from the connection points -----------------------------------------------------------
/** ⋯ menu "Page" group */
function moreMenuPageX() {
  const p = curPage(), edit = S.mode === 'edit', ok = isLivePage(p)
  return [
    ok && !p.db && { label: tt('Version history'), icon: '🕘', hint: tt('{n} items', { n: histOf(p.id).length }, 'version') + ' · Ctrl+Alt+H', action: () => openHistory(p.id) },
    ok && !p.db && edit && { label: tt('Save version now'), icon: '📌', hint: 'Ctrl+Alt+S', action: () => saveVersionNow(p.id) },
    ok && edit && { label: tt('Save as note template'), icon: '🧩', hint: tt('Includes sub-notes'), action: () => saveAsTemplate(p.id) },
  ].filter(Boolean)
}
/** Sidebar document menu */
function moreMenuDocX() {
  const n = trashOf().length
  const editing = S.mode === 'edit' ? tplEditRoots().length : 0
  return [
    S.mode === 'edit' && { label: tt('Note templates…'), icon: '🧩', hint: editing ? tt('Editing {n}', { n: editing }) : tt('New note from template · Manage'), action: () => openTemplates() },
    { label: tt('Trash…'), icon: '🗑', hint: n ? tt('{n} items', { n }) : tt('Empty'), action: openTrash },
  ].filter(Boolean)
}
/** Sidebar page menu */
function pageMenuTplX(id) {
  return [{ label: tt('Save as note template'), icon: '🧩', action: () => saveAsTemplate(id) }]
}
/** ⋯ menu while viewing a trashed page. Returns true if opened. */
function trashMoreMenu(anchor) {
  if (!isTrashView()) return false
  const entry = trashEntryOf(S.pageId), edit = S.mode === 'edit'
  openMenu(anchor.getBoundingClientRect(), [
    { section: tt('Note in trash') },
    edit && { label: tt('Restore'), icon: '↩', action: () => restoreTrash([entry.id]) },
    edit && { label: tt('Delete permanently'), icon: '🗑', danger: true, action: async () => { if (await confirmPurge([entry])) purgeTrash([entry.id]) } },
    { label: tt('Trash…'), icon: '🗑', action: openTrash },
    { label: tt('Search notes'), icon: '🔍', hint: 'Ctrl+P', action: openSearch },
    hiddenDocumentMenuItem(anchor),
  ].filter(Boolean), { keyboard: true })
  return true
}
/** Head of renderPage: if the page is in the trash, draw it read-only and return true. If editing a template, attach a notice strip. */
function pageHeadExtras(p) {
  histOnOpen(p)
  if (!pageById(p.id)) { renderTrashView(p); return true }
  if (p.tplEdit) ui.page.append(tplEditBanner(p))
  return false
}
const X_SHORTCUT = { KeyH: () => openHistory(), KeyS: () => saveVersionNow() } // Ctrl+Alt+H · Ctrl+Alt+S
changeHooks.push(() => {
  if (extraBusy || !S.doc) return
  if (S.mode === 'edit' && Date.now() - trashSweepAt > 6e5) { trashSweepAt = Date.now(); if (autoPurgeTrash()) setTimeout(quietTouch, 0) }
  histOnChange()
  if (tplHintEl && !(curPage() && isBlankPage(curPage()))) { tplHintEl.remove(); tplHintEl = null }
})
/** Additions to the script API (window.offidia) */
function xApi() {
  const tpl = (id) => allTemplates().find((t) => t.id === id) || null
  return {
    isTrashed: (id) => isTrashed(id),
    livePages: () => livePages().map((p) => p.id),
    trash: Object.freeze({
      list: () => cloneJson(trashOf()),
      /** Move a page (with subpages/rows) to the trash. Returns: trash entry id */
      add: (pageId) => { const e = trashPage(pageId); return e ? e.id : null },
      restore: (entryId) => restoreTrash([entryId]),
      purge: (entryIds) => purgeTrash([].concat(entryIds)),
      empty: () => purgeTrash(trashOf().map((t) => t.id)),
      days: (n) => (n === undefined ? trashDays() : setTrashDays(n)),
    }),
    templates: Object.freeze({
      list: () => allTemplates().map((t) => ({ id: t.id, name: t.name, icon: t.icon || '', builtin: !!t.make, pages: t.make ? null : t.pages.length })),
      saveFrom: (pageId) => { const t = saveAsTemplate(pageId); return t ? t.id : null },
      /** Create a new page (including subpages) from a template. Returns: new root page id */
      create: (tplId, parentId = null) => { const t = tpl(tplId); return t ? newPageFromTemplate(t, parentId) : null },
      apply: (tplId, pageId, blockId = null) => { const t = tpl(tplId); return !!t && fillFromTemplate(t, pageId, blockId) },
      rename: (tplId, name) => renameTemplate(tplId, name),
      remove: (tplId) => removeTemplate(tplId),
    }),
    history: Object.freeze({
      list: (pageId = S.pageId) => cloneJson(histOf(pageId)),
      save: (pageId = S.pageId) => { const s = saveVersionNow(pageId); return s ? s.id : null },
      restore: (snapId) => restoreVersion(snapId),
      remove: (snapId) => dropSnapshots((s) => s.id === snapId),
      clear: (pageId = null) => dropSnapshots(pageId ? (s) => s.page === pageId : () => true),
      bytes: () => histBytes(),
    }),
  }
}

