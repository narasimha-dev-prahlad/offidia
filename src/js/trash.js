// ---- Trash --------------------------------------------------------------------
const TRASH_DAYS_DEFAULT = 30
let trashSweepAt = 0
const trashDays = () => { const n = S.doc.trashDays; return Number.isFinite(n) && n >= 0 ? n : TRASH_DAYS_DEFAULT }
function setTrashDays(n) {
  n = Math.max(0, Math.min(3650, Math.floor(Number(n)) || 0))
  if (n === TRASH_DAYS_DEFAULT) delete S.doc.trashDays; else S.doc.trashDays = n
  quietTouch()
  return n
}
/** Called inside commit. Moves a page and everything under it (subpages, DBs, DB rows) wholly into the trash and returns the entry. */
function trashPages(id) {
  const p = pageById(id)
  if (!p) return null
  const doomed = [p, ...pageDescendants(id)]
  const ids = new Set(doomed.map((q) => q.id))
  const entry = { id: uid('t'), at: nowIso(), root: id, from: p.parent || null,
    pos: S.doc.pages.filter((q) => q.parent === p.parent).indexOf(p), pages: doomed }
  S.doc.pages = S.doc.pages.filter((q) => !ids.has(q.id))
  if (!S.doc.pages.length) S.doc.pages.push(newPage(tt('New note')))
  if (ids.has(S.doc.home)) { S.doc.home = S.doc.pages[0].id; entry.home = true }
  setExtra('trash', [entry, ...trashOf()])
  for (const q of doomed) { clearTimeout(H.dirty.get(q.id)); H.dirty.delete(q.id) }
  return entry
}
function trashToast(entries) {
  entries = entries.filter(Boolean)
  if (!entries.length) return
  const first = entries[0].pages[0], n = entries.length === 1 ? entries[0].pages.length - 1 : 0
  const what = entries.length > 1 ? tt('{n} rows', { n: entries.length }) : n ? tt('“{title}” and {n} more', { title: titleOf(first), n }) : `“${titleOf(first)}”`
  toastAction(tt('Moved {what} to trash', { what }), tt('Undo'), () => restoreTrash(entries.map((e) => e.id)))
}
/** Move one page to the trash (no confirmation — it can be restored). If it is the open page, go to its parent (or the start page if none). */
function trashPage(id) {
  const p = pageById(id)
  if (!p) return null
  const doomed = new Set([id, ...pageDescendants(id).map((d) => d.id)])
  let entry
  commit(() => { entry = trashPages(id) }, { render: false })
  go(doomed.has(S.pageId) ? (p.parent && pageById(p.parent) ? p.parent : S.doc.home) : S.pageId, { replace: true })
  trashToast([entry])
  return entry
}
/** Move several DB rows to the trash (one entry per row — so each can be restored separately). One commit. */
function trashRows(ids) {
  const entries = []
  const keep = []
  for (const id of ids) { const p = pageById(id), db = p && dbPageOf(p.parent); if (db && dbLocked(db.id)) continue; keep.push(id) } // Rows of a locked database stay: bulk trash obeys the lock
  if (keep.length !== ids.length) toast(tt('This database is locked. Unlock it to change views and properties.'))
  if (!keep.length) return entries
  dbCommit(() => { for (const id of keep) { const e = trashPages(id); if (e) entries.push(e) } })
  trashToast(entries)
  return entries
}
/** Restore to the original place. If the original parent is gone (deleted or in the trash), restore to the top level. One undo. */
function restoreTrash(entryIds, { open = false } = {}) {
  const set = new Set(entryIds)
  const entries = trashOf().filter((t) => set.has(t.id)) // Newest first: restoring later-deleted entries first keeps sibling positions correct
  if (!entries.length) { toast(tt('This item was already restored or permanently deleted')); return false }
  if (!needEdit()) return false
  const viewing = entries.some((t) => t.pages.some((p) => p.id === S.pageId))
  let lost = 0
  depHold = true // A restored row keeps its deletion-time date: dependency auto-move must not push other rows
  try { commit(() => {
    for (const entry of entries) {
      const list = cloneJson(entry.pages), root = list[0] // Insert a copy (the trash entry is held by the undo snapshot)
      const parent = entry.from && pageById(entry.from) ? entry.from : null
      if (entry.from && !parent) lost++
      root.parent = parent
      const pages = S.doc.pages, sibs = pages.filter((q) => q.parent === parent)
      let at
      if (parent === entry.from && entry.pos >= 0 && sibs[entry.pos]) at = pages.indexOf(sibs[entry.pos])
      else if (sibs.length) { const last = sibs[sibs.length - 1], d = pageDescendants(last.id); at = pages.indexOf(d.length ? d[d.length - 1] : last) + 1 }
      else at = parent ? pages.indexOf(pageById(parent)) + 1 : pages.length
      pages.splice(at, 0, ...list)
      if (parent && !dbPageOf(parent)) S.expanded.add(parent)
      dbCacheClear()
      afterRowsRestored(list)
    }
    setExtra('trash', trashOf().filter((t) => !set.has(t.id)))
    lsSet(expandKey(), [...S.expanded])
  }, { render: false }) } finally { depHold = false }
  const root = entries[0].pages[0]
  if (open && !viewing && entries.length === 1) go(root.id); else renderAll()
  const what = entries.length > 1 ? tt('{n} items', { n: entries.length }) : `“${titleOf(root)}”`
  toast(lost ? tt('Restored {what}. Its original location no longer exists, so it was placed at the top level.', { what }) : tt('Restored {what}', { what }), 3500)
  return true
}
/** Delete a trash entry (saving/undo handling is the caller's). Attached comments go with the page; assets and version history are dropped at save time. */
function dropTrashEntries(ids) {
  const set = new Set(ids)
  const gone = trashOf().filter((t) => set.has(t.id)), n = gone.length
  if (n) {
    setExtra('trash', trashOf().filter((t) => !set.has(t.id)))
    purgeRelations(new Set(gone.flatMap((t) => t.pages.map((p) => p.id)))) // It can no longer be revived: clear relation values pointing at that row
    dbCacheClear()
  }
  return n
}
/** Permanent deletion (the user's selection). */
function purgeTrash(ids) {
  if (!needEdit()) return false
  commit(() => dropTrashEntries(ids), { render: false })
  if (!curPage()) go(S.doc.home, { replace: true }); else renderAll()
  return true
}
/** Quietly delete expired entries. Returns the count deleted (saving is scheduled by the caller). */
function autoPurgeTrash() {
  const days = trashDays()
  if (!days || !S.doc.trash) return 0
  const limit = Date.now() - days * 864e5
  const old = trashOf().filter((t) => Date.parse(t.at) < limit && !t.pages.some((p) => p.id === S.pageId))
  const ids = new Set(old.flatMap((t) => t.pages.map((p) => p.id)))
  const n = dropTrashEntries(old.map((t) => t.id))
  if (n && S.doc.history) setExtra('history', historyOf().filter((s) => !ids.has(s.page)))
  return n
}
function trashFromLabel(entry) {
  if (!entry.from) return tt('Top level')
  const q = pageById(entry.from)
  if (q) return [...ancestors(q), q].map(titleOf).join(' / ')
  const t = trashedPage(entry.from)
  return t ? tt('{title} (in trash)', { title: titleOf(t) }) : tt('Missing note')
}
function confirmPurge(entries) {
  const one = entries.length === 1 ? entries[0] : null
  const n = entries.reduce((a, t) => a + t.pages.length, 0)
  const body = !one ? tt("Permanently delete all {n} notes in the trash? Their comments and version history will be deleted too, and they can't be recovered from the trash.", { n })
    : one.pages.length > 1 ? tt("Permanently delete “{title}” and its {n} sub-notes? Their comments and version history will be deleted too, and they can't be recovered from the trash.", { title: titleOf(one.pages[0]), n: one.pages.length - 1 })
      : tt("Permanently delete “{title}”? Its comments and version history will be deleted too, and it can't be recovered from the trash.", { title: titleOf(one.pages[0]) })
  return modal({ title: one ? tt('Delete permanently') : tt('Empty trash'), body,
    actions: [{ label: tt('Cancel') }, { label: tt('Delete permanently'), value: true, danger: true }] })
}
function openTrash() {
  if (S.mode === 'edit' && autoPurgeTrash()) { quietTouch(); renderAll() }
  const P = openPanel(tt('🗑 Trash'))
  const q = h('input', { type: 'search', class: 'xp-in grow', placeholder: tt('Search deleted notes (title · content)'), spellcheck: 'false' })
  const after = (n) => tt('Auto-delete after {n} days', { n })
  const opts = [[0, tt('Never auto-delete')], [7, after(7)], [30, after(30)], [90, after(90)], [365, tt('Auto-delete after 1 year')]]
  if (!opts.some(([v]) => v === trashDays())) opts.push([trashDays(), after(trashDays())])
  const days = h('select', { class: 'xp-in', title: tt('Notes that have been in the trash this long are permanently deleted') }, opts.map(([v, l]) => h('option', { value: String(v) }, l)))
  days.value = String(trashDays())
  days.addEventListener('change', () => {
    if (!needEdit()) { days.value = String(trashDays()); return }
    setTrashDays(Number(days.value))
    if (autoPurgeTrash()) { quietTouch(); renderAll() }
    paint()
  })
  const list = h('div', { class: 'xp-list' })
  const empty = h('button', { class: 'xb danger', onclick: async () => {
    const all = trashOf()
    if (!all.length || !needEdit() || !(await confirmPurge(all))) return
    purgeTrash(all.map((t) => t.id)); paint()
  } }, tt('Empty trash'))
  const paint = () => {
    const ql = q.value.trim().toLowerCase(), keep = trashDays()
    const all = trashOf()
    const hits = all.filter((t) => !ql || t.pages.some((p) => titleOf(p).toLowerCase().includes(ql) || p.blocks.some((b) => blockPlain(b).toLowerCase().includes(ql))))
    empty.disabled = !all.length
    list.textContent = ''
    if (!hits.length) { list.append(h('div', { class: 'xp-empty' }, all.length ? tt('No results') : tt('Trash is empty'))); return }
    for (const t of hits) {
      const root = t.pages[0], n = t.pages.length - 1
      const left = keep ? Math.ceil((Date.parse(t.at) + keep * 864e5 - Date.now()) / 864e5) : null
      const kind = root.db ? tt('Database') : dbPageOf(t.from) || (trashedPage(t.from) || {}).db ? tt('Row') : ''
      list.append(h('div', { class: 'xp-row' },
        h('span', { class: 'ic' }, pageIcon(root)),
        h('a', { class: 'main', href: '#p/' + root.id, title: tt('Open (read-only)'), onclick: () => P.close() },
          h('b', null, titleOf(root) + (kind ? ` · ${kind}` : '') + (n ? ' · ' + tt('{n} sub-notes', { n }) : '')),
          h('small', null, tt('Originally in: {from} · Deleted: {when}', { from: trashFromLabel(t), when: fmtWhen(t.at) }) + (left == null ? '' : ' · ' + (left > 0 ? tt('Auto-deletes in {n} days', { n: left }) : tt('Auto-deletes soon'))))),
        h('button', { class: 'xb', onclick: () => { restoreTrash([t.id]); paint() } }, tt('Restore')),
        h('button', { class: 'xb danger', onclick: async () => { if (needEdit() && (await confirmPurge([t]))) { purgeTrash([t.id]); paint() } } }, tt('Delete permanently'))))
    }
  }
  q.addEventListener('input', paint)
  P.body.append(h('div', { class: 'xp-bar' }, q, days, empty), list)
  paint()
  q.focus()
}
/** When a trashed page is opened by URL: notice strip + read-only body */
function renderTrashView(p) {
  const entry = trashEntryOf(p.id), edit = S.mode === 'edit'
  const root = entry.pages[0]
  ui.page.classList.remove('db-page')
  ui.page.append(h('div', { class: 'x-banner' }, h('span', null, svgIcon('trash-2')),
    h('span', { class: 'grow' }, tt('This note is in the trash (deleted {when}).', { when: fmtWhen(entry.at) }) + (root !== p ? ' ' + tt('It was deleted along with its parent note “{title}”.', { title: titleOf(root) }) : '') + (edit ? '' : ' ' + tt('You can restore or permanently delete it in edit mode.'))),
    edit && h('button', { class: 'primary', onclick: () => restoreTrash([entry.id]) }, root !== p ? tt('Restore with parent') : tt('Restore')),
    edit && h('button', { class: 'danger', onclick: async () => { if (await confirmPurge([entry])) purgeTrash([entry.id]) } }, tt('Delete permanently')),
    h('button', { onclick: openTrash }, tt('Trash'))))
  if (p.icon) ui.page.append(h('div', { class: 'page-icon' }, iconNode(p.icon)))
  ui.page.append(h('h1', { class: 'page-title', 'data-ph': tt('Untitled') }, p.title))
  if (p.db) {
    const rows = entry.pages.filter((q) => q.parent === p.id && !q.tpl)
    ui.page.append(h('div', { class: 'db-missing' }, ...withIcon('database', tt('Database — {n} rows are in the trash with it. Restore it to see the rows in views again.', { n: rows.length }))),
      h('div', { class: 'blocks' }, rows.map((r) => h('div', { class: 'blk', dataset: { type: 'page' } },
        h('div', { class: 'body' }, h('a', { class: 'plink', href: '#p/' + r.id }, h('span', null, pageIcon(r)), h('span', null, titleOf(r))))))))
  } else ui.page.append(roBlocks(p.blocks))
  ui.blocks = h('div', { class: 'blocks', hidden: true }) // Leave empty so editing tools (handles/selection) touch no blocks
  ui.page.append(ui.blocks)
  hideGutter()
}

