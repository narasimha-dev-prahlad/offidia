// ---- New-row templates ---------------------------------------------------------------------
// Template = a page under the DB with tpl: true. Like a row it has property values (props) and a body (blocks), but is hidden from views (dbRows excludes it).
// Edited with the ordinary row page editor. The default template is db.defaultTemplate (template page id) -- applied whenever a new row is created.
const dbTemplates = (dbp) => S.doc.pages.filter((q) => q.parent === dbp.id && q.tpl)
const rowBodyEmpty = (row) => !(row.blocks || []).length || (row.blocks.length === 1 && row.blocks[0].type === 'p' && !htmlToText(row.blocks[0].html))
/** Clone blocks: fresh ids (including linked views' view ids). Synced heads get a fresh bundle id per template copy, so a duplicated template never joins the original's live bundle. */
function cloneRowBlocks(list) {
  const smap = new Map()
  return JSON.parse(JSON.stringify(list || [])).map((b) => {
    b.id = uid('b')
    if (b.type === 'database' && Array.isArray(b.views)) for (const v of b.views) v.id = uid('v')
    if (b.type === 'synced') { if (!smap.has(b.sync)) smap.set(b.sync, 's-' + uid('b')); b.sync = smap.get(b.sync); delete b.orig }
    return b
  })
}
/** Clone into the row the template's icon, property values (not yet on the row) and body (when the row body is empty). */
function applyTemplate(row, tpl) {
  if (tpl.icon && !row.icon) row.icon = tpl.icon
  if (!isObj(row.props)) row.props = {}
  const dbp = dbPageOf(tpl.parent)
  for (const [k, v] of Object.entries(isObj(tpl.props) ? tpl.props : {})) {
    if (row.props[k] != null) continue
    const p = dbp && propById(dbp, k)
    if (p && !editableProp(p)) continue // Read-only values like ID numbers are not cloned
    if (p && p.type === 'relation') setRelation(row, p, v) // Bidirectional: also write to the other side
    else row.props[k] = JSON.parse(JSON.stringify(v))
  }
  if (!rowBodyEmpty(tpl) && rowBodyEmpty(row)) row.blocks = cloneRowBlocks(tpl.blocks)
  row.updated = nowIso()
}
/** In addRow: tpl -- template id, 'none' (empty page), absent = default template */
function templateForNewRow(dbp, row, tpl) {
  if (tpl === 'none') return
  const t = pageById(tpl || dbp.db.defaultTemplate)
  if (t && t.tpl && t.parent === dbp.id) applyTemplate(row, t)
}
/** Next to "New": template list . empty page . new template */
function openTemplateMenu(dbId, viewId, anchor) {
  const rect = anchor.getBoundingClientRect()
  openPop({ getBoundingClientRect: () => rect }, () => {
    const dbp = dbPageOf(dbId)
    if (!dbp) return null
    const box = h('div', { class: 'tpop' }, h('div', { class: 'sec' }, tt('New from template')))
    const list = dbTemplates(dbp)
    for (const t of list) {
      box.append(h('div', { class: 'row' },
        popBtn([h('span', null, iconNode(t.icon || defaultPageIcon())), h('span', { class: 'tn' }, t.title || tt('Untitled template')), dbp.db.defaultTemplate === t.id ? h('span', { class: 'pill' }, tt('Default')) : null],
          () => { closePop(); addRow(dbId, viewId, { tpl: t.id, open: true, soft: barPreset(dbId, viewId) }) }, 'grow'),
        popBtn('⋯', (e) => templateActions(dbId, viewId, t.id, e.currentTarget.getBoundingClientRect(), rect), 'x')))
    }
    if (!list.length) box.append(h('div', { class: 'faint pad' }, tt('No templates yet. Try making one with property values and content filled in.')))
    box.append(h('div', { class: 'acts' },
      popBtn(tt('📄 Empty note'), () => { closePop(); addRow(dbId, viewId, { tpl: 'none', open: true, soft: barPreset(dbId, viewId) }) }),
      popBtn(tt('+ New template'), () => newTemplate(dbId, viewId))))
    return box
  }, { cls: 'wide' })
}
function templateActions(dbId, viewId, tplId, r, back) {
  if (dbLockGuard(dbId)) return
  const reopen = () => openTemplateMenu(dbId, viewId, { getBoundingClientRect: () => back })
  const isDefault = (dbPageOf(dbId) || { db: {} }).db.defaultTemplate === tplId
  closePop()
  openMenu(r, [
    { label: tt('Edit'), icon: '✎', action: () => openRow(tplId, { dbId, viewId }) },
    { label: tt('Duplicate'), icon: '⧉', action: () => {
      const src = pageById(tplId)
      if (!src) return
      const copy = { ...JSON.parse(JSON.stringify(src)), id: uid('p'), title: tt('{name} (copy)', { name: src.title || tt('Untitled template') }), created: nowIso(), updated: nowIso() }
      copy.blocks = cloneRowBlocks(copy.blocks)
      dbCommit(() => insertRowPage(dbId, copy, tplId))
      reopen()
    } },
    { label: isDefault ? tt('Unset as default') : tt('Set as default'), icon: '★', hint: isDefault ? null : tt('Applied to every new row'), action: () => {
      dbCommit(() => { const d = dbPageOf(dbId); if (!d) return; if (isDefault) delete d.db.defaultTemplate; else d.db.defaultTemplate = tplId })
      reopen()
    } },
    { label: tt('Delete'), icon: '🗑', danger: true, action: () => {
      const doomed = new Set([tplId, ...pageDescendants(tplId).map((p) => p.id)])
      dbCommit(() => {
        purgeRelations(doomed)
        S.doc.pages = S.doc.pages.filter((p) => !doomed.has(p.id))
        const d = dbPageOf(dbId)
        if (d && d.db.defaultTemplate === tplId) delete d.db.defaultTemplate
      })
      reopen()
    } },
  ], { keyboard: true })
}
function newTemplate(dbId, viewId) {
  if (dbLockGuard(dbId)) return
  const t = newRowPage(dbId)
  t.tpl = true
  t.title = tt('New template')
  closePop()
  dbCommit(() => insertRowPage(dbId, t))
  openRow(t.id, { dbId, viewId, focusTitle: true })
}
/** Notice at the top of a template page */
function templateBanner(p, dbp) {
  // The database link sits mid-sentence: split the translated text at the {db} slot and insert the link between (the slot position differs per language)
  const [pre, post] = tt("This is a template in the {db} database. Rows created from it start with a copy of these property values and content. The title is the template's name.").split('{db}')
  return h('div', { class: 'db-tpl-banner' }, svgIcon('layout-template'), ' ', pre || null, h('a', { href: '#p/' + dbp.id }, dbp.title || tt('Untitled')),
    post || null)
}
/** Body slot of an empty row page: pick a template */
function appendTemplateHint(p, dbp, edit) {
  if (!edit || p.tpl || !rowBodyEmpty(p)) return
  const list = dbTemplates(dbp)
  if (!list.length) return
  ui.page.append(h('div', { class: 'db-tpl-hint' }, h('div', { class: 'faint' }, tt('This note is empty. Start typing or choose a template.')),
    list.map((t) => h('button', { type: 'button', onclick: () => commit(() => { const r = pageById(p.id), x = pageById(t.id); if (r && x) applyTemplate(r, x) }) },
      h('span', null, iconNode(t.icon || defaultPageIcon())), t.title || tt('Untitled template')))))
}

