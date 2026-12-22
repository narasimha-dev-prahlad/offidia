// ---- Page operations --------------------------------------------------------------
function addPage(parentId, { link = false, afterBlock = null, folder = false } = {}) {
  if (folder && parentId) { const par = pageById(parentId); if (!par || par.db || isRowPage(par)) return }
  const np = newPage(folder ? tt('New folder') : tt('New note'), parentId)
  if (folder) np.folder = true
  commit(() => {
    const pages = S.doc.pages
    let at = pages.length
    if (parentId) { const desc = pageDescendants(parentId); const last = desc.length ? desc[desc.length - 1] : pageById(parentId); at = pages.indexOf(last) + 1 }
    pages.splice(at, 0, np)
    if (parentId) { S.expanded.add(parentId); lsSet(expandKey(), [...S.expanded]) }
    if (link && afterBlock) insertAfter(afterBlock, newBlock('page', { page: np.id }))
  }, { render: false })
  go(np.id, { focusTitle: 'select' })
}
async function deletePage(id) {
  const p = pageById(id)
  if (!p) return
  const name = p.title || tt('Untitled')
  if (pageLocked(p)) { // Ask once for a locked page
    const ok = await modal({ title: tt('Delete locked note'),
      body: p.db ? tt('“{name}” is a locked database. Move it to the trash? If you restore it from the trash, it will still be locked.', { name })
        : tt('“{name}” is a locked note. Move it to the trash? If you restore it from the trash, it will still be locked.', { name }),
      actions: [{ label: tt('Cancel') }, { label: tt('Move to trash'), value: true, danger: true }] })
    if (!ok) return
  } else { // Every other note asks too: this menu action is Move to trash, never a permanent delete
    const n = pageDescendants(id).length
    const ok = await modal({ title: tt('Move “{name}” to trash?', { name }),
      body: n ? tt('“{name}” and {n} more will move to the trash. You can restore them from the trash.', { name, n })
        : tt('“{name}” will move to the trash. You can restore it from the trash.', { name }),
      actions: [{ label: tt('Cancel') }, { label: tt('Move to trash'), value: true, danger: true }] })
    if (!ok) return
  }
  trashPage(id) // To the trash (restore via the notification's "Undo" or the trash)
}
/** Archive or unarchive one page. Archiving hides the page and its subtree from tree·search·favorites·recent·reminders; the note stays in the document, listed in the Library Archived tab. */
function setArchived(id, on) {
  const p = pageById(id)
  if (!p) return
  commit(() => { if (on) p.archived = true; else delete p.archived; p.updated = nowIso() })
  if (on && (S.pageId === id || pageDescendants(id).some((d) => d.id === S.pageId))) { const arch = archivedIds(); go(p.parent && pageById(p.parent) && !arch.has(p.parent) ? p.parent : (S.doc.pages.find((q) => !arch.has(q.id)) || {}).id || S.doc.home, { replace: true }) }
  if (on) toastAction(tt('Archived “{title}”', { title: p.title || tt('Untitled') }), tt('Undo'), () => setArchived(id, false))
  else toast(tt('Unarchived “{title}”', { title: p.title || tt('Untitled') }))
}
function movePage(id, dir) {
  const pages = S.doc.pages, p = pageById(id)
  const sibs = pages.filter((q) => q.parent === p.parent)
  const k = sibs.indexOf(p), other = sibs[k + dir]
  if (!other) return
  commit(() => { const a = pages.indexOf(p), b = pages.indexOf(other); pages[a] = other; pages[b] = p })
}
function duplicatePage(id) {
  const src = pageById(id)
  const clone = (p, parent, extra = {}) => {
    const c = { ...JSON.parse(JSON.stringify(p)), id: uid('p'), parent, created: nowIso(), ...extra }
    c.blocks = (c.blocks || []).map((b) => ({ ...b, id: uid('b') }))
    cmStripPage(c)
    delete c.fav // A copy is not a favorite
    delete c.archived // A copy starts live, never archived away
    idMap.set(p.id, c.id)
    return c
  }
  const idMap = new Map() // Original id -> copy id (used to fix up a database's relation and ID properties)
  const copy = clone(src, src.parent, { title: tt('{name} (copy)', { name: src.title || tt('Untitled') }) })
  const extra = []
  const copyRows = (from, to) => { for (const r of dbRows(from)) extra.push(clone(r, to.id)) }
  if (src.db) copyRows(src, copy)
  for (const b of copy.blocks) { // Inline databases attached to this page are duplicated too
    const d = b.type === 'database' && dbPageOf(b.db)
    if (!d || d.parent !== src.id) continue
    const dc = clone(d, copy.id)
    extra.push(dc)
    copyRows(d, dc)
    b.db = dc.id
  }
  commit(() => { S.doc.pages.splice(S.doc.pages.indexOf(src) + 1, 0, copy, ...extra); dbFixCopies(idMap) }, { render: false })
  go(copy.id)
}

