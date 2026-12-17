// ---- AI agent: other tools (comments · trash · duplicate · favorites · page templates · version history) ------------------------
// Adds to the tool list in ai-agent.js (aiAddTools). Writes use the app's functions (cmAdd · cmSetResolved · restoreTrash …) as they are.
// Hard-to-undo things (empty trash · permanent delete · revert a version) always ask via plan.ask, even when edit auto-allow is on.

// ---- Comments ----
/** Comment threads to attach to read_page (only those whose position is still alive) */
function aiComments(p) {
  return cmThreads(p).map((t) => ({ id: t.id, kind: cmKind(t), ...(t.block ? { block_id: t.block } : null), ...(t.quote ? { quote: t.quote } : null),
    ...(t.resolved ? { resolved: true } : null), comments: t.items.map((c) => ({ id: c.id, text: c.text, created: c.created, ...(c.edited ? { edited: true } : null) })) }))
}
/** Find the quote text in block html and wrap it in html marked as a comment. null if not found */
function aiWrapQuote(html, quote, id) {
  const d = INERT.createElement('div')
  d.innerHTML = html
  const at = d.textContent.indexOf(quote)
  if (at < 0) return null
  cmWrapRange(d, at, at + quote.length, id)
  return d.innerHTML
}
const aiThread = (p, tid) => { const t = cmThreads(p).find((x) => x.id === str(tid)); if (!t) throw aiErr(`No comment thread ${JSON.stringify(str(tid))} on note "${titleOf(p)}". read_page lists them.`); return t }

aiAddTools([
  {
    name: 'add_comment', label: tt('Add comment'), icon: 'message-square', write: true,
    description: 'Comment on a note, on a block, or on a phrase inside a block (give quote: the exact text). With thread_id it replies to an existing thread. read_page lists comment threads.',
    parameters: { type: 'object', required: ['page_id', 'text'], properties: {
      page_id: { type: 'string' }, text: { type: 'string' },
      block_id: { type: 'string', description: 'Comment on this block.' },
      quote: { type: 'string', description: 'With block_id: the exact text in that block to attach the comment to.' },
      thread_id: { type: 'string', description: 'Reply to this thread instead of starting one.' } } },
    prep(a) {
      const p = aiEditablePage(a.page_id, { title: true }), text = str(a.text).trim().slice(0, 5000)
      if (!text) throw aiErr('text is empty.')
      let thread = null, block = null, quote = ''
      if (str(a.thread_id)) thread = aiThread(p, a.thread_id)
      else if (str(a.block_id)) {
        const i = blockIndex(str(a.block_id), p)
        if (i < 0) throw aiErr(`No block ${str(a.block_id)} on note "${titleOf(p)}".`)
        block = p.blocks[i]
        quote = str(a.quote).trim()
        if (quote && typeof block.html !== 'string') throw aiErr('quote works only on text blocks; comment on the block instead.')
        if (quote && !htmlToText(block.html).includes(quote)) throw aiErr(`The block does not contain the text ${JSON.stringify(aiClip(quote, 60))}.`)
      } else if (str(a.quote)) throw aiErr('quote needs block_id.')
      const where = thread ? tt('Reply') : block ? (quote ? tt('on {text}', { text: `“${aiClip(quote, 30)}”` }) : tt('on block {block}', { block: aiClip(`“${blockPlain(block).trim() || block.type}”`, 30) })) : tt('on the note')
      return {
        title: tt('Add comment'), target: `${aiQuote(p)} · ${where}`, blocks: [{ id: 'x', type: 'quote', html: escapeHtml(text) }],
        apply() {
          let tid = null
          aiCommit(() => {
            if (thread) { const t = cmFind(p, thread.id); t.items.push({ id: uid('ci'), text, created: nowIso() }); if (t.resolved) cmSetResolved(p, t, false); tid = t.id; return }
            if (block && quote) {
              const t = cmAdd(p, { block: block.id, inline: true, quote }, text), b = p.blocks.find((x) => x.id === block.id)
              const html = b && aiWrapQuote(b.html, quote, t.id)
              if (!html) throw aiErr('Could not find the quoted text any more.')
              b.html = html
              tid = t.id
            } else tid = cmAdd(p, block ? { block: block.id } : {}, text).id
          })
          return { ok: true, page_id: p.id, thread_id: tid }
        },
        done: () => (thread ? tt('Replied in {page}', { page: aiQuote(p) }) : tt('Commented on {page}', { page: aiQuote(p) })),
        page: () => p.id,
      }
    },
  },
  {
    name: 'update_comment', label: tt('Manage comments'), icon: 'message-square', write: true,
    description: 'Resolve or reopen a comment thread, edit a comment, or delete a comment (deleting the only comment deletes the thread) or a whole thread.',
    parameters: { type: 'object', required: ['page_id', 'thread_id', 'action'], properties: {
      page_id: { type: 'string' }, thread_id: { type: 'string' },
      action: { type: 'string', enum: ['resolve', 'reopen', 'edit', 'delete'] },
      comment_id: { type: 'string', description: 'For edit, and for delete of a single comment.' },
      text: { type: 'string', description: 'New text for edit.' } } },
    prep(a) {
      const p = aiEditablePage(a.page_id, { title: true }), t = aiThread(p, a.thread_id), act = str(a.action)
      const item = str(a.comment_id) ? t.items.find((c) => c.id === str(a.comment_id)) : null
      if (str(a.comment_id) && !item) throw aiErr(`No comment ${str(a.comment_id)} in this thread.`)
      if (act === 'edit' && (!item || !str(a.text).trim())) throw aiErr('edit needs comment_id and text.')
      if (!['resolve', 'reopen', 'edit', 'delete'].includes(act)) throw aiErr('action must be resolve, reopen, edit or delete.')
      const label = { resolve: tt('Resolve'), reopen: tt('Reopen'), edit: tt('Edit'), delete: item && t.items.length > 1 ? tt('Delete comment') : tt('Delete thread') }[act]
      return {
        title: tt('Manage comments'), target: `${aiQuote(p)} · ${label} · “${aiClip((item || t.items[0]).text, 40)}”`,
        ...(act === 'edit' ? { blocks: [{ id: 'x', type: 'quote', html: escapeHtml(str(a.text).trim()) }] } : null),
        apply() {
          aiCommit(() => {
            const th = cmFind(p, t.id)
            if (!th) throw aiErr('The thread is gone.')
            if (act === 'resolve' || act === 'reopen') cmSetResolved(p, th, act === 'resolve')
            else if (act === 'edit') { const c = th.items.find((x) => x.id === item.id); c.text = str(a.text).trim().slice(0, 5000); c.edited = nowIso() }
            else if (item && th.items.length > 1) th.items = th.items.filter((x) => x.id !== item.id)
            else cmRemoveThread(p, th)
          })
          return { ok: true, page_id: p.id, thread_id: t.id }
        },
        done: () => tt('Comment in {page} · {action}', { page: aiQuote(p), action: label }),
        page: () => p.id,
      }
    },
  },
])

// Trash·Dup·Favorites      
/** Find trash:item/page ids inside */
function aiTrashEntry(key) {
  const k = str(key), e = trashOf().find((t) => t.id === k) || trashEntryOf(k)
  if (!e) throw aiErr(`Nothing in the trash with id ${JSON.stringify(k)}. list_trash shows what is there.`)
  return e
}
/** In commit: duplicate like duplicatePage (page·row·inline DB). with_subpages:+subs */
function aiDuplicate(src, subpages) {
  const idMap = new Map()
  const clone = (p, parent, extra = {}) => {
    const c = { ...cloneJson(p), id: uid('p'), parent, created: nowIso(), ...extra }
    c.blocks = (c.blocks || []).map((b) => ({ ...b, id: uid('b') }))
    cmStripPage(c)
    delete c.fav; delete c.updated; delete c.archived
    idMap.set(p.id, c.id)
    return c
  }
  const out = []
  const walk = (p, parent, extra) => {
    const c = clone(p, parent, extra)
    out.push(c)
    if (p.db) { for (const r of dbRows(p)) out.push(clone(r, c.id)); return c }
    for (const b of c.blocks) {
      const d = b.type === 'database' && dbPageOf(b.db)
      if (!d || d.parent !== p.id) continue
      b.db = walk(d, c.id).id
    }
    if (subpages) for (const k of childPages(p.id)) if (!k.tpl && !idMap.has(k.id)) walk(k, c.id)
    return c
  }
  const copy = walk(src, src.parent, { title: tt('{name} (copy)', { name: src.title || tt('Untitled') }) })
  for (const c of out) for (const b of c.blocks) if (b.type === 'page' && idMap.has(b.page)) b.page = idMap.get(b.page)
  const d = pageDescendants(src.id), last = d.length ? d[d.length - 1] : src
  S.doc.pages.splice(S.doc.pages.indexOf(last) + 1, 0, ...out)
  dbFixCopies(idMap)
  dbCacheClear()
  return copy
}

aiAddTools([
  {
    name: 'list_trash', label: tt('View trash'), icon: 'trash-2',
    description: 'List what is in the trash (deleted notes and database rows), newest first, with the ids to restore or permanently delete them.',
    parameters: { type: 'object', properties: { query: { type: 'string', description: 'Only entries whose title contains this text.' } } },
    run(a) {
      const q = str(a.query).toLowerCase()
      const list = trashOf().filter((t) => !q || t.pages.some((p) => (p.title || '').toLowerCase().includes(q)))
      return { total: list.length, entries: list.slice(0, 100).map((t) => ({ entry_id: t.id, page_id: t.pages[0].id, title: t.pages[0].title || '', kind: t.pages[0].db ? 'database' : t.pages[0].props ? 'row' : 'page',
        pages: t.pages.length, deleted_at: t.at, from: trashFromLabel(t) })), ...(trashDays() ? { auto_delete_after_days: trashDays() } : null) }
    },
    done: (r) => tt('Viewed trash · {n}', { n: r.total }),
  },
  {
    name: 'restore_from_trash', label: tt('Restore from trash'), icon: 'undo-2', write: true,
    description: 'Restore notes or rows from the trash to where they were (entry ids or note ids from list_trash).',
    parameters: { type: 'object', required: ['ids'], properties: { ids: { type: 'array', items: { type: 'string' } } } },
    prep(a) {
      const ids = aiStrs(a.ids)
      if (!ids.length) throw aiErr('ids is empty.')
      const entries = [...new Set(ids.map(aiTrashEntry))]
      return {
        title: tt('Restore from trash'), target: entries.slice(0, 5).map((t) => `“${aiClip(titleOf(t.pages[0]), 30)}”`).join(', ') + (entries.length > 5 ? ' ' + tt('+{n} more', { n: entries.length - 5 }) : ''),
        apply() {
          if (!restoreTrash(entries.map((t) => t.id))) throw aiErr('Could not restore (already restored or deleted).')
          return { ok: true, restored_page_ids: entries.map((t) => t.pages[0].id) }
        },
        done: (r) => tt('Restored {n} items from the trash', { n: r.restored_page_ids.length }),
        page: (r) => r.restored_page_ids[0],
      }
    },
  },
  {
    name: 'delete_permanently', label: tt('Delete permanently'), icon: 'trash-2', write: true,
    description: 'Permanently delete entries from the trash, or empty the whole trash (all: true). This cannot be undone from the trash, so the user is always asked.',
    parameters: { type: 'object', properties: { ids: { type: 'array', items: { type: 'string' } }, all: { type: 'boolean' } } },
    prep(a) {
      const entries = a.all === true ? trashOf().slice() : [...new Set(aiStrs(a.ids).map(aiTrashEntry))]
      if (!entries.length) throw aiErr(a.all ? 'The trash is empty.' : 'Give ids, or all: true.')
      const n = entries.reduce((s, t) => s + t.pages.length, 0)
      return {
        title: a.all ? tt('Empty trash') : tt('Delete permanently'), target: (a.all ? tt('{n} notes', { n }) : entries.slice(0, 5).map((t) => `“${aiClip(titleOf(t.pages[0]), 30)}”`).join(', ') + (entries.length > 5 ? ' ' + tt('+{n} more', { n: entries.length - 5 }) : '')), ask: true,
        note: tt("It's removed from the trash too (only Ctrl+Z can bring it back)"), old: entries.slice(0, 50).map((t) => ({ id: t.id, type: 'bullet', html: escapeHtml(titleOf(t.pages[0])) })),
        apply() {
          if (!purgeTrash(entries.map((t) => t.id))) throw aiErr('Could not delete.')
          return { ok: true, deleted_pages: n }
        },
        done: (r) => tt('Delete permanently') + ' · ' + tt('{n} notes', { n: r.deleted_pages }),
      }
    },
  },
  {
    name: 'duplicate_page', label: tt('Duplicate note'), icon: 'copy', write: true,
    description: 'Make a copy of a note right after it (its inline databases, and a database\'s rows, are copied too). with_subpages also copies its sub-notes.',
    parameters: { type: 'object', required: ['page_id'], properties: { page_id: { type: 'string' }, with_subpages: { type: 'boolean' }, title: { type: 'string', description: `Title of the copy (default: ${JSON.stringify(tt('{name} (copy)', { name: '…' }))}).` } } },
    prep(a) {
      const p = aiLivePage(a.page_id)
      if (p.tpl) throw aiErr('Cannot duplicate a database template here; use the row template tools.')
      return {
        title: tt('Duplicate note'), target: aiQuote(p) + (a.with_subpages ? ' · ' + tt('Includes sub-notes') : ''),
        apply() {
          let c = null
          aiCommit(() => {
            c = isRowPage(p) ? pageById(dupRowTree(p.id)) : aiDuplicate(p, !!a.with_subpages) // Row duplication (sub·ID·rel)  
            if (typeof a.title === 'string' && a.title.trim()) c.title = a.title.trim().slice(0, 300)
            dbCacheClear()
          })
          return { ok: true, page_id: c.id, title: c.title }
        },
        done: (r) => tt('Duplicate note') + ` · “${aiClip(r.title, 40)}”`,
        page: (r) => r.page_id,
      }
    },
  },
  {
    name: 'set_favorite', label: tt('Favorites'), icon: 'star', write: true,
    description: 'Add notes to or remove them from the sidebar favorites (favorite: true/false), or reorder the favorites (favorite: true with order: true puts page_ids first in that order). read_page and list_pages show "favorite".',
    parameters: { type: 'object', required: ['page_ids', 'favorite'], properties: { page_ids: { type: 'array', items: { type: 'string' } }, favorite: { type: 'boolean' }, order: { type: 'boolean' } } },
    prep(a) {
      const pages = [...new Set(aiStrs(a.page_ids))].map(aiLivePage), on = a.favorite !== false
      if (!pages.length) throw aiErr('page_ids is empty.')
      if (a.order && on) return {
        title: tt('Favorites order'), target: pages.slice(0, 6).map(aiQuote).join(' → '),
        apply() {
          aiCommit(() => { const rest = favPages().filter((q) => !pages.includes(q)); [...pages, ...rest].forEach((q, i) => { q.fav = i + 1 }) })
          return { ok: true, favorites: favPages().map((p) => ({ id: p.id, title: p.title || '' })) }
        },
        done: () => tt('Reordered favorites'),
      }
      return {
        title: on ? tt('Add to favorites') : tt('Remove from favorites'), target: pages.slice(0, 5).map(aiQuote).join(', ') + (pages.length > 5 ? ' ' + tt('+{n} more', { n: pages.length - 5 }) : ''),
        apply() {
          aiCommit(() => {
            let top = favPages().reduce((m, q) => Math.max(m, q.fav), 0)
            for (const p of pages) { if (on) { if (!isFav(p)) p.fav = ++top } else delete p.fav }
          })
          return { ok: true, favorites: favPages().map((p) => ({ id: p.id, title: p.title || '' })) }
        },
        done: () => { const what = pages.length === 1 ? aiQuote(pages[0]) : tt('{n} notes', { n: pages.length }); return on ? tt('Added {what} to favorites', { what }) : tt('Removed {what} from favorites', { what }) },
      }
    },
  },
])

// -- Page tpl · Versions --
function aiTemplate(id) {
  const t = allTemplates().find((x) => x.id === str(id))
  if (!t) throw aiErr(`No note template ${JSON.stringify(str(id))}. list_templates shows them.`)
  return t
}
aiAddTools([
  {
    name: 'list_templates', label: tt('View templates'), icon: 'layout-template',
    description: 'List note templates (the user\'s own and built-in ones). A template stamps out a note with its sub-notes and databases.',
    parameters: { type: 'object', properties: {} },
    run() {
      return { templates: allTemplates().map((t) => ({ id: t.id, name: t.name, icon: iconText(t.icon) || undefined, builtin: !tplById(t.id) || undefined, description: t.desc || t.hint || undefined })) }
    },
    done: (r) => tt('Viewed templates · {n}', { n: r.templates.length }),
  },
  {
    name: 'use_template', label: tt('Create from template'), icon: 'layout-template', write: true,
    description: 'Create a new note from a note template (under parent_id, or top level), or fill an existing empty note with it (page_id).',
    parameters: { type: 'object', required: ['template_id'], properties: { template_id: { type: 'string' }, parent_id: { type: 'string' }, page_id: { type: 'string', description: 'Fill this note instead (its current content is replaced).' }, title: { type: 'string' } } },
    prep(a) {
      const t = aiTemplate(a.template_id)
      const into = str(a.page_id) ? aiEditablePage(a.page_id) : null
      const parent = !into && str(a.parent_id) && str(a.parent_id) !== 'root' ? aiLivePage(a.parent_id) : null
      if (parent && (parent.db || parent.tpl)) throw aiErr('parent_id must be a normal note.')
      return {
        title: tt('Create from template'), target: `“${aiClip(t.name, 30)}” → ${into ? tt('replace the content of {page}', { page: aiQuote(into) }) : parent ? tt('under {page}', { page: aiQuote(parent) }) : tt('top level', null, 'place')}`, old: into ? into.blocks.slice(0, 100) : undefined,
        apply() {
          let id = null
          if (into) {
            if (!fillFromTemplate(t, into.id)) throw aiErr('Could not fill the note.')
            id = into.id
          } else {
            const src = tplSource(t), { root, pages } = clonePageTree(src.pages, src.root)
            root.parent = parent ? parent.id : null
            if (typeof a.title === 'string' && a.title.trim()) root.title = a.title.trim().slice(0, 300)
            aiCommit(() => { addPagesUnder(root.parent, pages); if (parent) { S.expanded.add(parent.id); lsSet(expandKey(), [...S.expanded]) }; dbCacheClear() })
            id = root.id
          }
          return { ok: true, page_id: id, title: pageById(id).title }
        },
        done: (r) => tt('Created {page} from template {template}', { template: `“${aiClip(t.name, 24)}”`, page: `“${aiClip(r.title || tt('Untitled'), 24)}”` }),
        page: (r) => r.page_id,
      }
    },
  },
  {
    name: 'manage_templates', label: tt('Manage templates'), icon: 'layout-template', write: true,
    description: 'Save a note (with its sub-notes and databases) as a new note template, replace one of the user\'s templates with a note\'s current content (update_from_page), or rename or delete one. To change a template: use_template into a new note, edit it, update_from_page, then delete that note.',
    parameters: { type: 'object', required: ['action'], properties: { action: { type: 'string', enum: ['save_page', 'update_from_page', 'rename', 'delete'] }, page_id: { type: 'string' }, template_id: { type: 'string' }, name: { type: 'string' } } },
    prep(a) {
      const act = str(a.action)
      if (act === 'save_page') {
        const p = aiLivePage(a.page_id)
        if (p.tpl) throw aiErr('Cannot save a row template as a note template.')
        return {
          title: tt('Save note as template'), target: aiQuote(p),
          apply() {
            const { root, pages } = clonePageTree([p, ...pageDescendants(p.id)], p.id)
            root.parent = null; delete root.props; delete root.tpl
            const tpl = { id: uid('tpl'), name: str(a.name).trim() || p.title || tt('Untitled template'), icon: p.icon || '', created: nowIso(), root: root.id, pages }
            aiCommit(() => setExtra('templates', [...templatesOf(), tpl]))
            return { ok: true, template_id: tpl.id, name: tpl.name }
          },
          done: (r) => tt('Saved as template') + ` · “${aiClip(r.name, 30)}”`,
        }
      }
      const t = tplById(str(a.template_id))
      if (!t) throw aiErr(allTemplates().some((x) => x.id === str(a.template_id)) ? 'Built-in templates cannot be changed.' : 'No such template.')
      if (act === 'rename') {
        const name = str(a.name).trim().slice(0, 200)
        if (!name) throw aiErr('rename needs name.')
        return { title: tt('Rename template'), target: `“${aiClip(t.name, 30)}” → “${aiClip(name, 30)}”`,
          apply() { aiCommit(() => setExtra('templates', templatesOf().map((x) => (x.id === t.id ? { ...x, name } : x)))); return { ok: true } }, done: () => tt('Renamed template') }
      }
      if (act === 'update_from_page') {
        const p = aiLivePage(a.page_id)
        return { title: tt('Change template content'), target: `“${aiClip(t.name, 30)}” ← ${aiQuote(p)}`,
          apply() {
            const { root, pages } = clonePageTree([p, ...pageDescendants(p.id)], p.id)
            root.parent = null; delete root.props; delete root.tpl
            aiCommit(() => setExtra('templates', templatesOf().map((x) => (x.id === t.id ? { ...x, icon: p.icon || x.icon, root: root.id, pages } : x))))
            return { ok: true, template_id: t.id }
          }, done: () => tt('Changed the content of template {name}', { name: `“${aiClip(t.name, 30)}”` }) }
      }
      if (act === 'delete') return { title: tt('Delete template'), target: `“${aiClip(t.name, 30)}”`, apply() { aiCommit(() => setExtra('templates', templatesOf().filter((x) => x.id !== t.id))); return { ok: true } }, done: () => tt('Delete template') }
      throw aiErr('action must be save_page, update_from_page, rename or delete.')
    },
  },
  {
    name: 'list_versions', label: tt('View version history'), icon: 'history',
    description: 'List the saved versions of a note (newest first). With version_id it returns that version\'s content as Markdown.',
    parameters: { type: 'object', required: ['page_id'], properties: { page_id: { type: 'string' }, version_id: { type: 'string' } } },
    async run(a) {
      const p = aiLivePage(a.page_id), list = histOf(p.id).slice().reverse()
      if (str(a.version_id)) {
        const found = list.find((x) => x.id === str(a.version_id))
        if (!found) throw aiErr('No such version of this note.')
        const s = await mongoEnsureSnapBlocks(found)
        return { version_id: s.id, at: s.at, title: s.title, markdown: aiClip(blocksToMarkdown(s.blocks || []), AI_READ_CHARS) }
      }
      return { page_id: p.id, versions: list.slice(0, 50).map((s) => ({ version_id: s.id, at: s.at, kind: s.kind, title: s.title, blocks: s.blocks ? s.blocks.length : (s.nBlocks || 0) })) }
    },
    done: (r) => (r.versions ? tt('{n} versions', { n: r.versions.length }) : tt('Read the version from {when}', { when: fmtWhen(r.at) })),
  },
  {
    name: 'manage_versions', label: tt('Version history'), icon: 'history', write: true,
    description: 'Save the note as a version now (a restore point before big edits), restore an earlier version (the current state is kept as a version first), or delete versions. Restoring and deleting always ask the user.',
    parameters: { type: 'object', required: ['page_id', 'action'], properties: { page_id: { type: 'string' }, action: { type: 'string', enum: ['save', 'restore', 'delete'] }, version_id: { type: 'string' }, all: { type: 'boolean', description: 'delete: every version of this note.' } } },
    prep(a) {
      const p = aiLivePage(a.page_id)
      if (!histPage(p.id)) throw aiErr('This note has no version history (databases and templates do not).')
      if (a.action === 'save') return {
        title: tt('Save version'), target: aiQuote(p),
        apply() { const s = pushSnapshot(p.id, 'manual', p); if (s) quietTouch(); const last = s || histOf(p.id).pop(); return { ok: true, version_id: last && last.id } },
        done: () => tt('Saved a version of {page}', { page: aiQuote(p) }),
      }
      if (a.action === 'delete') {
        const list = a.all ? histOf(p.id) : histOf(p.id).filter((x) => x.id === str(a.version_id))
        if (!list.length) throw aiErr(a.all ? 'This note has no versions.' : 'No such version of this note.')
        const ids = new Set(list.map((x) => x.id))
        return { title: tt('Delete versions'), target: `${aiQuote(p)} · ${a.all ? tt('all {n}', { n: list.length }) : fmtWhen(list[0].at)}`, ask: true,
          apply() { dropSnapshots((x) => ids.has(x.id)); return { ok: true, deleted: ids.size } }, done: (r) => tt('Deleted {n} versions of {page}', { page: aiQuote(p), n: r.deleted }) }
      }
      if (a.action !== 'restore') throw aiErr('action must be save, restore or delete.')
      if (pageLocked(p)) throw aiErr(`Note "${titleOf(p)}" is locked.`)
      const s = histOf(p.id).find((x) => x.id === str(a.version_id))
      if (!s) throw aiErr('No such version of this note. list_versions shows them.')
      return {
        title: tt('Restore version'), target: `${aiQuote(p)} · ${fmtWhen(s.at)}`, ask: true, old: p.blocks.slice(0, 100), blocks: (s.blocks || []).slice(0, 100),
        async apply() { if (!(await restoreVersion(s.id))) throw aiErr('Could not restore the version.'); return { ok: true, page_id: p.id } },
        done: () => tt('Restored {page} to the version from {when}', { page: aiQuote(p), when: fmtWhen(s.at) }),
        page: () => p.id,
      }
    },
  },
])

// Workspace·user emoji·button press·unsync    
const aiDocIcon = (v, ctx) => {
  const s = str(v).trim()
  if (!s) return ''
  if (/^https?:/i.test(s)) { if (!aiAllowedUrls(ctx.chat).has(s)) throw aiErr('The image must be a link the user gave in this chat or one already in the notes.'); return s }
  if (s.startsWith('asset:')) { if (!S.doc.assets[s.slice(6)]) throw aiErr('No such image in this file.'); return s }
  const e = aiIcon(s)
  if (!e) throw aiErr('icon must be a single emoji or an image link.')
  return e
}
aiAddTools([
  {
    name: 'get_workspace', label: tt('View workspace'), icon: 'settings',
    description: 'Workspace-wide state: name, icon, start note, favorites, custom emojis, trash and template counts.',
    parameters: { type: 'object', properties: {} },
    run() {
      const home = pageById(S.doc.home)
      return { name: S.doc.title, icon: iconText(S.doc.icon) || (S.doc.icon ? 'image' : ''), start_page: home ? { id: home.id, title: home.title || '' } : null,
        favorites: favPages().map((p) => ({ id: p.id, title: p.title || '' })), custom_emojis: customEmojis().map((e) => e.name),
        pages: S.doc.pages.filter((p) => !p.tpl && !isRowPage(p)).length, trash_entries: trashOf().length, trash_days: trashDays(), page_templates: templatesOf().length,
        current_page_id: pageById(S.pageId) ? S.pageId : null, mode: S.mode }
    },
    done: () => tt('View workspace'),
  },
  {
    name: 'update_workspace', label: tt('Workspace settings'), icon: 'settings', write: true,
    description: 'Change workspace-wide settings: its name and icon (top of the sidebar), the start note that opens first, and how many days deleted notes stay in the trash (0 = keep forever).',
    parameters: { type: 'object', properties: { name: { type: 'string' }, icon: { type: 'string', description: 'Emoji, an image link the user gave, or "" for none.' }, home_page_id: { type: 'string' }, trash_days: { type: 'integer' } } },
    prep(a, ctx) {
      const set = {}, bits = []
      if (typeof a.name === 'string') { set.title = a.name.trim().slice(0, 200) || tt('My notes'); bits.push(tt('Name → {name}', { name: `“${aiClip(set.title, 30)}”` })) }
      if (typeof a.icon === 'string') { set.icon = aiDocIcon(a.icon, ctx); bits.push(tt('Icon → {icon}', { icon: set.icon ? (/^(https?|asset):/.test(set.icon) ? tt('Image') : set.icon) : tt('None') })) }
      if (str(a.home_page_id)) { const p = aiLivePage(a.home_page_id); if (p.tpl || isRowPage(p)) throw aiErr('The start note must be a normal note or database.'); set.home = p.id; bits.push(tt('Start note → {page}', { page: aiQuote(p) })) }
      if (a.trash_days != null) { const n = Math.floor(Number(a.trash_days)); if (!Number.isFinite(n) || n < 0) throw aiErr('trash_days must be 0 or more.'); set.trash = Math.min(3650, n); bits.push(tt('Trash retention: {period}', { period: set.trash ? tt('{n} days', { n: set.trash }) : tt('no limit') })) }
      if (!bits.length) throw aiErr('Nothing to change.')
      return {
        title: tt('Workspace settings'), target: bits.join(' · '),
        apply() {
          if (set.trash != null) setTrashDays(set.trash)
          if (set.title != null || set.icon != null || set.home) aiCommit(() => { if (set.title != null) S.doc.title = set.title; if (set.icon != null) S.doc.icon = set.icon; if (set.home) S.doc.home = set.home })
          return { ok: true, name: S.doc.title, home_page_id: S.doc.home, trash_days: trashDays() }
        },
        done: () => tt('Workspace') + ` · ${aiClip(bits.join(' · '), 60)}`,
      }
    },
  },
  {
    name: 'manage_custom_emoji', label: tt('Custom emoji'), icon: 'smile-plus', write: true,
    description: 'Add a custom emoji (:name:) from an image link the user gave or an image already in the file, or rename or delete one. get_workspace lists them.',
    parameters: { type: 'object', required: ['action', 'name'], properties: { action: { type: 'string', enum: ['add', 'rename', 'delete'] }, name: { type: 'string' }, new_name: { type: 'string' }, image: { type: 'string', description: 'add: image link or asset:key.' } } },
    prep(a, ctx) {
      const name = str(a.name).trim().toLowerCase().replace(/^:|:$/g, ''), cur = customEmojis().find((e) => e.name === name)
      if (!emojiNameOk(name)) throw aiErr('Emoji names use letters, digits, _ + - (up to 32).')
      let title = '', apply
      if (a.action === 'add') {
        const src = aiDocIcon(a.image, ctx)
        if (!/^(https?|asset):/.test(src)) throw aiErr('add needs image: an image link or asset:key.')
        title = tt('Add {emoji}', { emoji: `:${name}:` })
        apply = () => { S.doc.emojis = [...customEmojis().filter((e) => e.name !== name), { name, src }]; quietTouch() }
      } else if (a.action === 'rename') {
        const nn = str(a.new_name).trim().toLowerCase().replace(/^:|:$/g, '')
        if (!cur) throw aiErr(`No custom emoji :${name}:.`)
        if (!emojiNameOk(nn) || customEmojis().some((e) => e.name === nn)) throw aiErr('new_name is invalid or already used.')
        title = `:${name}: → :${nn}:`
        apply = () => { S.doc.emojis = customEmojis().map((e) => (e.name === name ? { ...e, name: nn } : e)); quietTouch() }
      } else if (a.action === 'delete') {
        if (!cur) throw aiErr(`No custom emoji :${name}:.`)
        title = tt('Delete {emoji}', { emoji: `:${name}:` })
        apply = () => { S.doc.emojis = customEmojis().filter((e) => e.name !== name); if (!S.doc.emojis.length) delete S.doc.emojis; quietTouch() }
      } else throw aiErr('action must be add, rename or delete.')
      return { title: tt('Custom emoji'), target: title, apply() { apply(); renderAll(); return { ok: true, emojis: customEmojis().map((e) => e.name) } }, done: () => tt('Custom emoji: {action}', { action: title }) }
    },
  },
  {
    name: 'press_button', label: tt('Press button'), icon: 'mouse-pointer-click', write: true,
    description: 'Run a button as if the user clicked it: a button block on a note (page_id + block_id: its insert / new note / add row steps) or a button property of a database row (database_id + row_id + property: its "set values" action). Steps that open notes or links are not run; they are reported back.',
    parameters: { type: 'object', properties: { page_id: { type: 'string' }, block_id: { type: 'string' }, database_id: { type: 'string' }, row_id: { type: 'string' }, property: { type: 'string' } } },
    prep(a, ctx) {
      if (str(a.database_id)) {
        const dbp = aiDb(a.database_id), row = pageById(str(a.row_id)), p = aiProp(dbp, a.property)
        if (!row || row.parent !== dbp.id) throw aiErr('row_id must be a row of this database.')
        if (pageLocked(row)) throw aiErr(`Row "${titleOf(row)}" is locked.`)
        if (p.type !== 'button') throw aiErr(`"${p.name}" is not a button property.`)
        const act = normAction(p.action)
        if (act.kind !== 'set') throw aiErr(`This button ${act.kind === 'url' ? 'opens a link' : 'opens the row'}; nothing to run. Tell the user instead.`)
        if (!act.sets.length) throw aiErr('This button has no steps.')
        return {
          title: tt('Press button'), target: `${aiQuote(row)} · ${p.label || p.name}`,
          apply() {
            aiCommit(() => { for (const x of act.sets) { const t = propById(dbp, x.prop); if (t && BTN_SETTABLE.has(t.type)) applyButtonSet(row, t, x.value) } dbCacheClear() })
            return { ok: true, row: aiRowInfo(dbp, row) }
          },
          done: () => tt('Pressed the {button} button in {page}', { page: aiQuote(row), button: `“${aiClip(p.label || p.name, 20)}”` }),
          page: () => dbp.id,
        }
      }
      const pg = aiEditablePage(a.page_id), i = blockIndex(str(a.block_id), pg)
      if (i < 0 || pg.blocks[i].type !== 'button') throw aiErr('block_id must be a button block on that note.')
      const b = pg.blocks[i], acts = b.actions || []
      if (!acts.length) throw aiErr('This button has no steps.')
      const skipped = acts.filter((x) => x.type === 'open' || x.type === 'url').map((x) => (x.type === 'url' ? `open link ${x.url}` : `open note ${x.page}`))
      return {
        title: tt('Press button'), target: `${aiQuote(pg)} · “${aiClip(b.label || tt('Button'), 30)}”`, note: skipped.length ? tt('Skips {n} open steps', { n: skipped.length }) : undefined,
        apply() {
          const made = []
          aiCommit(() => {
            let below = 0
            for (const x of acts) {
              const blocks = pg.blocks, at = blocks.findIndex((q) => q.id === b.id), cur = blocks[at]
              if (x.type === 'insert') {
                const list = (x.blocks || []).map((q) => ({ ...cloneJson(q), id: uid('b') }))
                aiTame(list, ctx)
                for (const nb of list) setIndent(nb, indentOf(nb) + indentOf(cur))
                if (x.where === 'above') blocks.splice(at, 0, ...list)
                else { blocks.splice(subtreeEnd(blocks, at) + below, 0, ...list); below += list.length }
              } else if (x.type === 'newpage') {
                const parentId = x.parent && pageById(x.parent) ? x.parent : pg.id
                const np = dbPageOf(parentId) ? newRowPage(parentId) : newPage('', parentId)
                np.title = btnFill(x.title)
                insertRowPage(parentId, np)
                if (parentId === pg.id) { const lb = newBlock('page', { page: np.id }); setIndent(lb, indentOf(cur)); blocks.splice(subtreeEnd(blocks, at) + below++, 0, lb) }
                made.push(np.id)
              } else if (x.type === 'addrow' && dbPageOf(x.db)) {
                const row = newRowPage(x.db)
                row.title = btnFill(x.title)
                insertRowPage(x.db, row)
                autoOnAdd(x.db, row)
                made.push(row.id)
              }
            }
            aiStamp(pg)
            dbCacheClear()
          })
          return { ok: true, page_id: pg.id, ...(made.length ? { created_page_ids: made } : null), ...(skipped.length ? { not_run: skipped } : null) }
        },
        done: () => tt('Pressed the {button} button', { button: `“${aiClip(b.label || tt('Button'), 20)}”` }),
        page: () => pg.id,
      }
    },
  },
  {
    name: 'unsync_block', label: tt('Unsync'), icon: 'unlink', write: true,
    description: 'Turn a synced block into normal blocks (it keeps its current content but stops syncing). all_copies: dissolve every copy of that synced block everywhere.',
    parameters: { type: 'object', required: ['page_id', 'block_id'], properties: { page_id: { type: 'string' }, block_id: { type: 'string' }, all_copies: { type: 'boolean' } } },
    prep(a) {
      const p = aiEditablePage(a.page_id), i = blockIndex(str(a.block_id), p)
      if (i < 0 || p.blocks[i].type !== 'synced') throw aiErr('block_id must be a synced block on that note.')
      const head = p.blocks[i], places = syncFind(S.doc, head.sync)
      if (a.all_copies) { const locked = places.find((x) => pageLocked(x.page)); if (locked) throw aiErr(`A copy is on locked note "${titleOf(locked.page)}".`) }
      return {
        title: tt('Unsync'), target: `${aiQuote(p)}${a.all_copies ? ' · ' + tt('all {n} places', { n: places.length }) : ''}`,
        apply() {
          aiCommit(() => { for (const x of a.all_copies ? syncFind(S.doc, head.sync) : [{ page: p, head: p.blocks.find((q) => q.id === head.id) }]) if (x.head) syncDissolve(x.page, x.head); aiStamp(p) })
          return { ok: true, page_id: p.id }
        },
        done: () => tt('Unsynced {page}', { page: aiQuote(p) }),
        page: () => p.id,
      }
    },
  },
])
