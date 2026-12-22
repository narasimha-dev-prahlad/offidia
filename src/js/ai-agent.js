// ---- AI agent: tools · permissions · execution (like Claude Code · Codex) ------------------------------------
// Chat (aiRun in ai-chat-panel.js) does not ask once and stop; it loops: when the model calls a tool, execute it here and return the result,
//   and ask again until the model answers without a tool (or AI_MAX_STEPS times).
// · Read tools (list_pages · search_pages · read_page) run without asking.
// · Write tools change the document, so ask the user first (approval card: allow · allow all in this conversation · deny). Permission mode is per conversation:
//   auto (edit auto-allow, default: run without asking) · ask (ask before editing) · read (read-only: write tools are not given to the model).
//   In view mode, ask even in auto (allowing switches to edit mode).
// · One write = one commit = one undo (aiCommit: rolls back after a failure part-way). Locked pages · templates are not changed.
//   Database (create · properties · rows · views) tools are added by ai-agent-db.js (loaded after the DB modules).
// · A tool is first checked with prep(args) to build a preview; if allowed, apply() makes the change. The document may have changed while asking, so
//   prep runs once more after approval.
// · External images · videos · embeds · bookmark thumbnails in Markdown written by the model are kept as-is only when the user typed that address directly in this conversation or it already exists in the document;
//   the rest become links (so hidden instructions in page text cannot carry note contents to outside addresses).
const AI_MAX_STEPS = 25 // Max number of times the model is called for one question
const AI_RESULT_CHARS = 60000 // Character limit for one tool result
const AI_READ_CHARS = 30000 // Character limit for block Markdown returned by one read_page (next_offset if more)
const AI_PERMS = ['ask', 'auto', 'read']
const aiErr = (msg) => Object.assign(new Error(msg), { aiTool: true })
/** One change = one undo. On failure part-way, roll back so no half-changed document remains, then throw the error again */
function aiCommit(fn) {
  let err = null
  commit(() => { try { fn() } catch (e) { err = e } })
  if (err) { undo(); S.redo.pop(); dbCacheClear(); throw err }
}

// ---- Helpers ----
const aiLivePage = (id) => {
  const p = pageById(str(id))
  if (p) return p
  throw aiErr(isTrashed(str(id)) ? `Note ${id} is in the trash.` : `No note with id ${JSON.stringify(str(id))}. Use list_pages or search_pages to find note ids.`)
}
const aiPageKind = (p) => (p.db ? 'database' : p.folder ? 'folder' : isRowPage(p) ? 'row' : 'page')
const aiPath = (p) => pathHint(p)
const aiHiddenIds = () => tplEditIds() // Tpl pages: no lists/search  
/** Page to write (blocks edit). Else throw why */
function aiEditablePage(id, { title = false } = {}) {
  const p = aiLivePage(id)
  if (p.tpl && !dbPageOf(p.parent)) throw aiErr('This is not an editable note.')
  if (pageLocked(p)) throw aiErr(`Note "${titleOf(p)}" is locked. Ask the user to unlock it first.`)
  if (p.db && !title) throw aiErr(`Note "${titleOf(p)}" is a database, which has no blocks. Use add_database_rows, update_database_rows, delete_database_rows, update_database_properties or update_database_views.`)
  if (p.folder && !title) throw aiErr(`Note "${titleOf(p)}" is a folder, which has no blocks. Create a note inside it instead.`)
  return p
}
/** 1 block Markdown (no list/indent)   */
function aiBlockMd(b) {
  let md = ''
  try { md = blocksToMarkdown([{ ...b, indent: 0 }]).trim() } catch { md = '' }
  if (!md) { const t = blockPlain(b).trim(); md = t || `(${b.type} block)` }
  return md
}
const aiClip = (s, n) => (s.length > n ? s.slice(0, n) + '…' : s)
const aiQuote = (p) => `“${aiClip(titleOf(p), 40)}”`
/** Marker: in … · after …  */
const aiAtBlock = (q, inside) => (inside ? tt('inside {block}', { block: q }) : tt('after {block}', { block: q }))
const aiStrs = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string' && x) : [])
const aiUrlRe = /https?:\/\/[^\s<>()"'`\]]+/gi
/** External addresses to keep as-is: addresses the user typed in this conversation and image · media addresses already in the document */
function aiAllowedUrls(chat) {
  const set = new Set()
  for (const m of (chat && chat.messages) || []) if (m.role === 'user') for (const u of str(m.content).match(aiUrlRe) || []) set.add(u.replace(/[.,;:!?]+$/, ''))
  for (const p of S.doc.pages) for (const b of p.blocks || []) for (const u of [b.src, b.url, b.thumb]) if (typeof u === 'string' && /^https?:/i.test(u)) set.add(u)
  return set
}
/** Replace disallowed external media in blocks with a link paragraph (including blocks a button will insert) */
function aiTame(list, ctx) {
  let allowed = null
  const ok = (u) => { if (!allowed) allowed = aiAllowedUrls(ctx && ctx.chat); return allowed.has(u) }
  for (const b of list) {
    if (b.type === 'button') for (const a of b.actions || []) if (a.type === 'insert' && Array.isArray(a.blocks)) aiTame(a.blocks, ctx)
    if (b.type !== 'image' && !MEDIA_TYPES.has(b.type)) continue
    const urls = [b.src, b.url, b.thumb].filter((u) => typeof u === 'string' && /^https?:/i.test(u))
    if (urls.every(ok)) continue
    const href = safeHref(str(b.src) || str(b.url)), label = htmlToText(b.caption || '') || str(b.title) || str(b.name) || href || tt('Link')
    for (const k of Object.keys(b)) if (k !== 'id' && k !== 'indent') delete b[k]
    b.type = 'p'
    b.html = href ? `<a href="${escapeHtml(href)}">${escapeHtml(label)}</a>` : escapeHtml(label)
  }
  return list
}
/** Model MD → blocks   */
const aiMdBlocks = (md, ctx) => aiTame(mdToBlocks(str(md), { join: true }), ctx)
/** Block→page·DB exists (norm. b). fresh: linked views+btn blocks get new ids */
function aiBlockRefs(b, where, fresh = true) {
  if (b.type === 'page' && !pageById(b.page)) throw aiErr(`${where}: a page block needs "page": the id of an existing page.`)
  if (b.type === 'database') {
    const d = dbPageOf(b.db)
    if (!d) throw aiErr(`${where}: a database block needs "db": the id of an existing database.`)
    if ('views' in b && fresh) { // Linked views: fit DB props    
      const vs = normLinkedViews({ db: b.db, views: Array.isArray(b.views) ? cloneJson(b.views).filter((v) => !isObj(v) || !v.db || dbPageOf(v.db)) : [] }, (id) => (dbPageOf(id) || { db: { props: [] } }).db.props)
      b.views = vs.map((v) => ({ ...v, id: uid('v') }))
    }
  }
  if (b.type === 'button') for (const a of b.actions || []) {
    if (a.type === 'open' && a.page && !pageById(a.page)) throw aiErr(`${where}: button action "open" needs an existing note id.`)
    if (a.type === 'addrow' && a.db && !dbPageOf(a.db)) throw aiErr(`${where}: button action "addrow" needs an existing database id.`)
    if (a.type === 'insert') for (const k of a.blocks) { if (fresh) k.id = uid('b'); aiBlockRefs(k, where + ' (button)', fresh) }
  }
}
/** Model JSON → clean new blocks (new ids): fields MD cannot show      */
function aiJsonBlocks(list, ctx) {
  if (!Array.isArray(list) || !list.length) throw aiErr('blocks must be a non-empty list of block objects such as {"type": "callout", "icon": "💡", "html": "Note"}.')
  if (list.length > 2000) throw aiErr('At most 2000 blocks per call.')
  const out = list.map((b, i) => {
    if (!isObj(b)) throw aiErr(`blocks[${i}] must be an object such as {"type": "p", "html": "text"}.`)
    const type = str(b.type) || 'p'
    if (!KNOWN_TYPES.has(type)) throw aiErr(`blocks[${i}]: unknown block type ${JSON.stringify(type)}. Block types: ${[...KNOWN_TYPES].join(', ')}.`)
    const raw = cloneJson(b)
    delete raw.id
    const base = newBlock(type)
    if (type === 'synced' && raw.sync) delete base.orig // sync: copy (from orig); else new orig   
    const nb = normalizeBlock({ ...base, ...raw, type }, uid('b'))
    if (b.remind != null && !nb.remind) throw aiErr(`blocks[${i}]: "remind" needs a valid date ("date": "YYYY-MM-DD[THH:MM]", or a relative phrase like "in 5 minutes").`)
    aiBlockRefs(nb, `blocks[${i}]`)
    return nb
  })
  return aiTame(out, ctx)
}
/** Tool args: markdown or blocks JSON  */
function aiContent(a, ctx, { need = true } = {}) {
  const hasMd = typeof a.markdown === 'string' && a.markdown.trim(), hasJson = Array.isArray(a.blocks) && a.blocks.length
  if (hasMd && hasJson) throw aiErr('Give either markdown or blocks, not both.')
  if (hasJson) return aiJsonBlocks(a.blocks, ctx)
  if (hasMd) return aiMdBlocks(a.markdown, ctx)
  if (need) throw aiErr('Give the content as markdown or as blocks.')
  return []
}
/** Block MD cannot show (read_page attaches data)    */
const AI_MD_SAFE = new Set(['p', 'h1', 'h2', 'h3', 'bullet', 'number', 'todo', 'quote', 'code', 'divider'])
const aiNeedsData = (b) => !AI_MD_SAFE.has(b.type) || !!b.color || !!b.toggle || !!b.remind || (b.type === 'code' && (b.caption || b.wrap))
  || /<(span|mark|u|time)\b|data-page|data-tex/i.test(str(b.html))
/** read_page data: JSON minus id/indent (long cut)       */
function aiBlockData(b) {
  const { id: _i, indent: _n, ...rest } = b
  const s = JSON.stringify(rest)
  return s.length > 4000 ? { type: b.type, truncated: true } : rest
}
/** Block delete: DB remains as sub-page              */
const aiDbBlockNote = (list) => (list.some((b) => b.type === 'database') ? ' · ' + tt('the database stays as a note') : '')
/** In commit: page mtime (touched fixes viewed page) */
const aiStamp = (p) => { p.updated = nowIso() }
/** Slot: last under parent (=addPage) */
function aiPageSlot(parentId) {
  const pages = S.doc.pages
  if (!parentId) return pages.length
  const desc = pageDescendants(parentId), last = desc.length ? desc[desc.length - 1] : pageById(parentId)
  return pages.indexOf(last) + 1
}
/** Commit: move page+subs last under new parent */
function aiReparent(p, parent, after = null) {
  const pages = S.doc.pages
  const moving = [p, ...pageDescendants(p.id)].filter((q, i, l) => l.indexOf(q) === i)
  for (const q of moving) pages.splice(pages.indexOf(q), 1)
  p.parent = parent ? parent.id : null
  const sibs = pages.filter((q) => (q.parent || null) === p.parent)
  let at
  if (after) { const d = pageDescendants(after.id); at = pages.indexOf(d.length ? d[d.length - 1] : after) + 1 }
  else if (sibs.length) { const last = sibs[sibs.length - 1], d = pageDescendants(last.id); at = pages.indexOf(d.length ? d[d.length - 1] : last) + 1 }
  else at = parent ? pages.indexOf(parent) + 1 : pages.length
  pages.splice(at, 0, ...moving)
  if (parent) { S.expanded.add(parent.id); lsSet(expandKey(), [...S.expanded]) }
}
/** Page settings (non-defaults only)*/
function aiLookInfo(p) {
  const o = {}
  if (isFav(p)) o.favorite = true
  if (S.doc.home === p.id) o.start_page = true
  if (p.cover) o.cover = p.cover.startsWith('data:') ? 'image' : p.cover
  if (p.coverPos != null) o.cover_position = p.coverPos
  if (p.font) o.font = p.font
  if (p.smallText) o.small_text = true
  if (p.fullWidth) o.full_width = true
  if (p.backlinks) o.backlinks = p.backlinks
  if (p.discussion === 'off') o.comments_box = false
  if (p.tpl) o.row_template_of = p.parent
  if (p.remind) o.reminder = p.remind
  return o
}
const aiIcon = (v) => { const s = str(v).trim(); return s && s.length <= 16 && /\p{Extended_Pictographic}/u.test(s) && !/[<>"'\s]/.test(s) ? s : '' }

// -- Tools -- 
const AI_BLOCKS_DOC = 'Blocks as JSON, for what Markdown cannot express. A page is a flat list: nesting is "indent" (0–8; children follow their parent with a deeper indent). '
  + 'Text blocks p, h1, h2, h3, bullet, number, todo ("checked"), toggle ("open"), quote, callout ("icon": emoji) hold "html": inline HTML with <b> <i> <u> <s> <code> <mark> <br>, <a href="…">, '
  + 'colored text <span data-color="red"> or background <span data-color="red_bg"> (gray, brown, orange, yellow, green, blue, purple, pink, red), a page mention <a href="#p/PAGE_ID" data-page="PAGE_ID">title</a>, '
  + 'inline math <span data-tex="x^2">x^2</span>, a date <time data-date="2026-12-20">. Any block takes "color" (the same names, or NAME_bg for a background), and any block may carry a reminder "remind": {"date": "YYYY-MM-DD" or "YYYY-MM-DDTHH:MM" or a relative phrase like "in 5 minutes" (counted from the local time in the system message and resolved by the app), "rm": "0"|"5m"|"10m"|"15m"|"30m"|"1h"|"2h"|"1d"|"2d", "txt"?: "what the reminder says", "speak"?: false, "loud"?: false (quiet: no repeating heads-up notification), "force"?: true (forceful alarm until Done), "action"?: {"kind": "call"|"email"|"app", "value": "+880…|name@example.com|com.example.app", "label"?: "button label"}}. Headings take "toggle": true to fold their children. '
  + 'Others: code {text, lang, caption?, wrap?}; divider; equation {tex}; table {rows: [[cell html…]…], hrow?: header row, hcol?: header column, bg?: cell colors}; image {src, caption, width?, align?: center|right}; '
  + 'bookmark|embed {url, caption}; video|audio|file|pdf {src, name, caption}; page {page: PAGE_ID} (link to a page); database {db: DATABASE_ID} (shows a database; add "views": [...] for its own linked views); '
  + 'columns (a row of 2–5 columns): a columns block, then for each column a column block (indent +1, optional "w" width ratio) followed by its content (indent +2); '
  + 'toc (table of contents); breadcrumb; synced (a synced block: children follow with indent +1; give "sync": an existing synced block\'s sync id to add a copy); '
  + 'button {label, icon?, actions: [{type: "insert", where: "below"|"above", blocks: [...]} | {type: "open", page} | {type: "newpage", title, parent, open} | {type: "url", url} | {type: "addrow", db, title, open}]}. '
  + 'Remote images and media must be links the user gave in this chat or that already appear in the notes.'
/** Other tools point here for insert_blocks' description (so the same long description is not sent on every request) */
const AI_CONTENT_REF = {
  markdown: { type: 'string', description: 'Content as Markdown.' },
  blocks: { type: 'array', items: { type: 'object' }, description: 'Content as JSON blocks, in the format described for insert_blocks.blocks.' },
}
const AI_CONTENT_PARAMS = {
  markdown: { type: 'string', description: 'Content as Markdown (headings, lists, to-dos, quotes, code, tables, dividers, $math$, links). Use this for ordinary text.' },
  blocks: { type: 'array', items: { type: 'object' }, description: AI_BLOCKS_DOC },
}
// read: run(args, ctx) → result object. write: prep(args, ctx) → { title, target, note?, old?, blocks?, apply() → result, done(result) → summary }
const AI_TOOLS = [
  {
    name: 'list_pages', label: tt('List notes'), icon: 'list',
    description: 'List notes in the workspace (titles, ids and tree position). Without parent_id it lists all notes except database rows; pass a database id as parent_id to list its rows. Use query to filter by title.',
    parameters: { type: 'object', properties: {
      query: { type: 'string', description: 'Only notes whose title contains every word of this text (case-insensitive).' },
      parent_id: { type: 'string', description: 'Only direct children of this note. Use "root" for top-level notes.' },
      limit: { type: 'integer', description: 'Maximum notes to return (default 100, max 300).' } } },
    run(a) {
      const hidden = aiHiddenIds(), terms = str(a.query).toLowerCase().split(/\s+/).filter(Boolean)
      const parent = str(a.parent_id)
      if (parent && parent !== 'root') aiLivePage(parent)
      const limit = Math.max(1, Math.min(300, Math.floor(Number(a.limit)) || 100))
      const all = S.doc.pages.filter((p) => !p.tpl && !hidden.has(p.id)
        && (parent ? (parent === 'root' ? !p.parent : p.parent === parent) : !isRowPage(p))
        && terms.every((t) => (p.title || '').toLowerCase().includes(t)))
      const pages = all.slice(0, limit).map((p) => ({ id: p.id, title: p.title || '', kind: aiPageKind(p), parent_id: p.parent || null, path: aiPath(p) || undefined,
        children: childPages(p.id).length || undefined, locked: pageLocked(p) || undefined, favorite: isFav(p) || undefined }))
      return { total: all.length, pages, ...(all.length > limit ? { truncated: true } : null), current_page_id: pageById(S.pageId) ? S.pageId : null }
    },
    done: (r) => tt('Listed notes · {n}', { n: r.total }),
  },
  {
    name: 'search_pages', label: tt('Search notes'), icon: 'search',
    description: 'Full-text search over note titles and contents. Returns matching notes with the ids and text of matching blocks.',
    parameters: { type: 'object', required: ['query'], properties: {
      query: { type: 'string', description: 'Words to find; a note matches when it contains every word.' },
      limit: { type: 'integer', description: 'Maximum notes to return (default 20, max 50).' } } },
    run(a) {
      const terms = str(a.query).toLowerCase().split(/\s+/).filter(Boolean)
      if (!terms.length) throw aiErr('query is empty.')
      const hidden = aiHiddenIds(), limit = Math.max(1, Math.min(50, Math.floor(Number(a.limit)) || 20))
      const hits = []
      for (const p of S.doc.pages) {
        if (p.tpl || hidden.has(p.id)) continue
        const title = (p.title || '').toLowerCase()
        const blocks = [...(p.blocks || []).map((b) => ({ id: b.id, text: blockPlain(b) })), ...(isRowPage(p) ? [{ id: undefined, text: rowSearchText(p).trim() }] : [])].filter((b) => b.text.trim())
        const body = blocks.map((b) => b.text.toLowerCase()).join('\n')
        if (!terms.every((t) => title.includes(t) || body.includes(t))) continue
        const score = terms.filter((t) => title.includes(t)).length * 10 + terms.reduce((n, t) => n + (body.split(t).length - 1), 0)
        const matches = blocks.filter((b) => terms.some((t) => b.text.toLowerCase().includes(t))).slice(0, 3).map((b) => {
          const low = b.text.toLowerCase(), at = Math.max(0, Math.min(...terms.map((t) => { const k = low.indexOf(t); return k < 0 ? Infinity : k })) - 60)
          return { block_id: b.id, text: (at ? '…' : '') + aiClip(b.text.slice(at).replace(/\s+/g, ' '), 200) }
        })
        hits.push({ score, r: { id: p.id, title: p.title || '', kind: aiPageKind(p), path: aiPath(p) || undefined, matches } })
      }
      hits.sort((x, y) => y.score - x.score)
      return { total: hits.length, results: hits.slice(0, limit).map((h) => h.r) }
    },
    done: (r, a) => tt('Searched “{query}” · {n} notes', { query: aiClip(str(a.query), 30), n: r.total }),
  },
  {
    name: 'read_page', label: tt('Read note'), icon: 'file-text',
    description: 'Read one note. Returns its blocks in order, each with its id, type, indent level and Markdown; blocks that Markdown cannot fully show (colors, callouts, toggles, columns, media, buttons, synced blocks, tables, equations, mentions…) also carry "data", their JSON fields. You need block ids to change, insert after, move or delete blocks. For a database it returns its properties, views and rows with their values; for a database row also its property values. Long results come in parts: call again with offset = next_offset.',
    parameters: { type: 'object', required: ['page_id'], properties: {
      page_id: { type: 'string' },
      offset: { type: 'integer', description: 'Index of the first block (or database row) to return (default 0).' } } },
    run(a) {
      const p = aiLivePage(a.page_id)
      const head = { id: p.id, title: p.title || '', icon: iconText(p.icon) || undefined, kind: aiPageKind(p), parent_id: p.parent || null, path: aiPath(p) || undefined,
        locked: pageLocked(p) || undefined, updated: p.updated || p.created || undefined, ...aiLookInfo(p),
        child_pages: childPages(p.id).filter((c) => !c.tpl).slice(0, 50).map((c) => ({ id: c.id, title: c.title || '' })) }
      if (p.db) return { ...head, ...aiDbInfo(p, a.offset) } // Property · view · row values (ai-agent-db.js)
      if (isRowPage(p)) { head.database_id = p.parent; head.values = aiRowInfo(dbPageOf(p.parent), p).values }
      const blocks = p.blocks || [], from = Math.max(0, Math.floor(Number(a.offset)) || 0)
      const out = []
      let used = 0, i = from
      for (; i < blocks.length; i++) {
        const b = blocks[i], md = aiBlockMd(b)
        if (out.length && used + md.length > AI_READ_CHARS) break
        used += md.length
        out.push({ id: b.id, type: b.type, ...(indentOf(b) ? { indent: indentOf(b) } : null), md: aiClip(md, AI_READ_CHARS), ...(aiNeedsData(b) ? { data: aiBlockData(b) } : null) })
      }
      const comments = from ? [] : aiComments(p)
      return { ...head, block_count: blocks.length, blocks: out, ...(i < blocks.length ? { next_offset: i } : null), ...(comments.length ? { comments } : null) }
    },
    done: (r) => tt('Read {title}', { title: aiClip(`“${r.title || tt('Untitled')}”`, 44) }),
    page: (r) => r.id,
  },
  {
    name: 'create_page', label: tt('Create note'), icon: 'plus', write: true,
    description: 'Create a new note with content (markdown or blocks; do not repeat the title as a heading). Without parent_id it becomes a top-level note. Any blocks may carry "remind" where the user wants a reminder; optionally a note-level "remind".',
    parameters: { type: 'object', required: ['title'], properties: {
      title: { type: 'string' },
      ...AI_CONTENT_REF,
      parent_id: { type: 'string', description: 'Create it as a sub-note of this note.' },
      remind: { type: 'object', description: 'Optional whole-note reminder {"date": "YYYY-MM-DD" or "YYYY-MM-DDTHH:MM", "rm": "0"|"5m"|"10m"|"15m"|"30m"|"1h"|"2h"|"1d"|"2d", "txt"?, "speak"?: false, "loud"?: false, "force"?: true, "action"?: {"kind": "call"|"email"|"app", "value", "label"?}}.', properties: { date: { type: 'string' }, rm: { type: 'string' }, txt: { type: 'string' }, speak: { type: 'boolean' }, loud: { type: 'boolean' }, force: { type: 'boolean' }, action: { type: 'object', properties: { kind: { type: 'string' }, value: { type: 'string' }, label: { type: 'string' } } } } },
      icon: { type: 'string', description: 'Optional single emoji.' } } },
    prep(a, ctx) {
      const title = str(a.title).trim().slice(0, 300)
      const parent = str(a.parent_id) && str(a.parent_id) !== 'root' ? aiLivePage(a.parent_id) : null
      if (parent && parent.db) throw aiErr('Creating database rows is not supported yet; choose a normal note as parent_id.')
      if (parent && parent.tpl) throw aiErr('Cannot create notes inside a template.')
      const blocks = aiContent(a, ctx, { need: false })
      const rm = cleanRemind(a.remind); if (a.remind && !rm) throw aiErr('remind.date must be YYYY-MM-DD or YYYY-MM-DDTHH:MM, or a relative phrase like "in 5 minutes".')
      return {
        title: tt('Create note'), target: `“${aiClip(title || tt('Untitled'), 60)}” · ` + (parent ? tt('under {page}', { page: aiQuote(parent) }) : tt('top level', null, 'place')), blocks,
        apply() {
          const np = newPage(title, parent ? parent.id : null)
          if (blocks.length) np.blocks = cloneJson(blocks)
          const icon = aiIcon(a.icon)
          if (icon) np.icon = icon
          if (rm) np.remind = rm
          np.updated = np.created
          aiCommit(() => {
            S.doc.pages.splice(aiPageSlot(parent && parent.id), 0, np)
            if (parent) { S.expanded.add(parent.id); lsSet(expandKey(), [...S.expanded]) }
          })
          return { ok: true, page_id: np.id, title: np.title, block_count: np.blocks.length }
        },
        done: (r) => tt('Created note · {title}', { title: `“${aiClip(r.title || tt('Untitled'), 40)}”` }),
        page: (r) => r.page_id,
      }
    },
  },
  {
    name: 'insert_blocks', label: tt('Add blocks'), icon: 'list-plus', write: true,
    description: 'Insert content (markdown or blocks) into a note as new blocks: right after a block (and its nested children), as its first children, or at the start or end of the note.',
    parameters: { type: 'object', required: ['page_id'], properties: {
      page_id: { type: 'string' },
      ...AI_CONTENT_PARAMS,
      after_block_id: { type: 'string', description: 'Insert after this block. The new blocks get its indent level.' },
      position: { type: 'string', enum: ['start', 'end', 'inside'], description: 'Where to insert when after_block_id is not given (default end). "inside" with after_block_id puts the blocks as the first children of that block (toggle, column, synced block…).' } } },
    prep(a, ctx) {
      const p = aiEditablePage(a.page_id)
      const list = aiContent(a, ctx)
      if (!list.length) throw aiErr('The content is empty.')
      if (a.position === 'inside' && !str(a.after_block_id)) throw aiErr('position "inside" needs after_block_id.')
      const after = str(a.after_block_id)
      const i = after ? blockIndex(after, p) : -1
      if (after && i < 0) throw aiErr(`No block ${after} on note "${titleOf(p)}". Read the note again to get current block ids.`)
      const inside = i >= 0 && a.position === 'inside'
      const where = i >= 0 ? aiAtBlock(aiClip(`“${blockPlain(p.blocks[i]).trim() || p.blocks[i].type}”`, 32), inside) : a.position === 'start' ? tt('at the start', null, 'place') : tt('at the end', null, 'place')
      return {
        title: tt('Add blocks'), target: `${aiQuote(p)} · ${where}`, blocks: list,
        apply() {
          const blocks = p.blocks, base = i >= 0 ? indentOf(blocks[i]) + (inside ? 1 : 0) : 0
          const add = cloneJson(list)
          for (const b of add) setIndent(b, Math.min(8, indentOf(b) + base))
          const blank = blocks.length === 1 && blocks[0].type === 'p' && !blockPlain(blocks[0]).trim() // Swap empty para   
          aiCommit(() => {
            if (blank && i < 0) blocks.splice(0, 1, ...add)
            else blocks.splice(inside ? i + 1 : i >= 0 ? subtreeEnd(blocks, i) : a.position === 'start' ? 0 : blocks.length, 0, ...add)
            aiStamp(p)
          })
          return { ok: true, page_id: p.id, inserted: add.length, block_ids: add.slice(0, 50).map((b) => b.id) }
        },
        done: (r) => tt('Added {n} blocks to {page}', { page: aiQuote(p), n: r.inserted }),
        page: () => p.id,
      }
    },
  },
  {
    name: 'update_block', label: tt('Edit block'), icon: 'pencil', write: true,
    description: 'Replace one block with new content (markdown or blocks); its nested children are kept. The content may turn into several blocks; the first keeps the block id. To change only some fields (check a to-do, color, callout icon, type…) use update_blocks.',
    parameters: { type: 'object', required: ['page_id', 'block_id'], properties: {
      page_id: { type: 'string' }, block_id: { type: 'string' }, ...AI_CONTENT_REF } },
    prep(a, ctx) {
      const p = aiEditablePage(a.page_id), i = blockIndex(str(a.block_id), p)
      if (i < 0) throw aiErr(`No block ${str(a.block_id)} on note "${titleOf(p)}". Read the note again to get current block ids.`)
      const old = p.blocks[i]
      if ((BLOCK_DEFS[old.type] || {}).container) throw aiErr(`A ${old.type} block holds the columns layout. Change its content blocks, use update_blocks for its fields, or delete_blocks to remove the whole layout.`)
      const list = aiContent(a, ctx)
      if (!list.length) throw aiErr('The content is empty. Use delete_blocks to remove a block.')
      return {
        title: tt('Edit block'), target: aiQuote(p), old: [old], blocks: list,
        apply() {
          const cur = p.blocks[i], base = indentOf(cur), add = cloneJson(list)
          for (const b of add) setIndent(b, indentOf(b) + base)
          add[0].id = cur.id // Keep both link kinds 
          if (add[0].type === cur.type && cur.color && !('color' in add[0])) add[0].color = cur.color
          aiCommit(() => { p.blocks.splice(i, 1, ...add); aiStamp(p) })
          return { ok: true, page_id: p.id, block_ids: add.slice(0, 50).map((b) => b.id) }
        },
        done: () => tt('Edited a block in {page}', { page: aiQuote(p) }),
        page: () => p.id,
      }
    },
  },
  {
    name: 'update_blocks', label: tt('Change block properties'), icon: 'pen-line', write: true,
    description: 'Change some fields of existing blocks without rewriting them: check or uncheck to-dos ("checked"), set or clear a reminder ("remind": {"date", "rm", "txt"?, "speak"?} on any block; null clears), set or remove a color or background, change the type (p → h2, bullet → todo…), a callout icon, open or close toggles, indent (children move along), image width or alignment, code language, table cells, button actions, linked database views… Each change sets only the given fields; null removes a field. Block fields are described under insert_blocks.blocks.',
    parameters: { type: 'object', required: ['page_id', 'changes'], properties: {
      page_id: { type: 'string' },
      changes: { type: 'array', items: { type: 'object', required: ['block_id', 'set'], properties: { block_id: { type: 'string' }, set: { type: 'object', description: 'Fields to set, e.g. {"checked": true}, {"color": "blue_bg"}, {"type": "h2"}, {"indent": 1}.' } } } } } },
    prep(a, ctx) {
      const p = aiEditablePage(a.page_id)
      if (!Array.isArray(a.changes) || !a.changes.length) throw aiErr('changes is empty.')
      const seen = new Set()
      const plan = a.changes.map((c, k) => {
        if (!isObj(c) || !isObj(c.set)) throw aiErr(`changes[${k}] must be {"block_id": "...", "set": {...}}.`)
        const id = str(c.block_id), i = blockIndex(id, p)
        if (i < 0) throw aiErr(`No block ${id} on note "${titleOf(p)}". Read the note again to get current block ids.`)
        if (seen.has(id)) throw aiErr(`Block ${id} appears twice in changes; merge them.`)
        seen.add(id)
        const cur = p.blocks[i], set = cloneJson(c.set), next = cloneJson(cur)
        delete set.id
        const type = set.type != null ? str(set.type) : cur.type
        delete set.type
        if (type !== cur.type) {
          if (!KNOWN_TYPES.has(type)) throw aiErr(`changes[${k}]: unknown block type ${JSON.stringify(type)}.`)
          if ((BLOCK_DEFS[cur.type] || {}).container || (BLOCK_DEFS[type] || {}).container) throw aiErr('A block cannot be turned into or out of a columns layout; insert a new columns layout instead.')
          convertBlock(next, type)
        }
        for (const [key, v] of Object.entries(set)) { if (v === null) delete next[key]; else next[key] = v }
        const nb = normalizeBlock(next, cur.id)
        if ('remind' in set && set.remind !== null && !nb.remind) throw aiErr(`changes[${k}]: "remind" needs a valid date ("date": "YYYY-MM-DD[THH:MM]", or a relative phrase like "in 5 minutes").`)
        aiBlockRefs(nb, `changes[${k}]`, 'views' in set || 'actions' in set)
        aiTame([nb], ctx)
        return { id, old: cur, nb, shift: indentOf(nb) - indentOf(cur), keys: [...(type !== cur.type ? ['type'] : []), ...Object.keys(set)] }
      })
      const keys = [...new Set(plan.flatMap((x) => x.keys))]
      return {
        title: tt('Change block properties'), target: aiQuote(p), note: tt('{n} blocks', { n: plan.length }) + ' · ' + aiClip(keys.join(', '), 80), old: plan.map((x) => x.old).slice(0, 100), blocks: plan.map((x) => x.nb).slice(0, 100),
        apply() {
          aiCommit(() => {
            for (const x of plan) {
              const j = blockIndex(x.id, p)
              if (j < 0) throw aiErr(`Block ${x.id} is gone.`)
              if (x.shift) for (let q = j + 1, end = subtreeEnd(p.blocks, j); q < end; q++) setIndent(p.blocks[q], Math.max(0, Math.min(8, indentOf(p.blocks[q]) + x.shift)))
              p.blocks[j] = cloneJson(x.nb)
            }
            aiStamp(p)
          })
          return { ok: true, page_id: p.id, updated: plan.length }
        },
        done: (r) => tt('Changed {n} blocks in {page}', { page: aiQuote(p), n: r.updated }),
        page: () => p.id,
      }
    },
  },
  {
    name: 'set_reminder', label: tt('Set reminder'), icon: 'bell', write: true,
    description: 'Set or clear a reminder. Without block_id it sets the whole-note reminder of page_id (a note or a to-do note). With block_id it sets that block\'s reminder (any block). Convert the user\'s words in any language ("tomorrow 9am", Bengali/Gujarati sentences) into the ISO date yourself, and put what to remind about in "txt". date format YYYY-MM-DD or YYYY-MM-DDTHH:MM, or a relative phrase such as "in 5 minutes" / "5 minutes later" / "৫ মিনিট পর" that the app resolves against the current time; rm is how long before: 0, 5m, 10m, 15m, 30m, 1h, 2h, 1d, 2d (default 0 = at the date/time). Give date: null to clear (or null + trigger_pkg for a trigger-only app-open reminder). Optional trigger_pkg = Android package (e.g. com.zomato.android), or trigger_pkgs = array of packages for one reminder watching several apps: the reminder fires when any of them is opened instead of at the date (date then is only a not-before gate); never invent a package the user did not name — ask them to pick one. Reminders are loud by default: a heads-up notification repeats every 10 minutes until the user presses Done or Snooze; set "loud": false only when the user wants a quiet reminder. A checked to-do never reminds. Optional repeat ("daily"|"weekly"|"monthly") + repeat_until (YYYY-MM-DD) makes a timed reminder recur; without repeat it fires once at the date. Done on a repeating reminder finishes only the current occurrence.',
    parameters: { type: 'object', required: ['page_id'], properties: {
      page_id: { type: 'string' },
      block_id: { type: 'string', description: 'Any block on that note. Omit for a whole-note reminder.' },
      date: { type: ['string', 'null'], description: 'YYYY-MM-DD or YYYY-MM-DDTHH:MM, or null to clear the reminder.' },
      rm: { type: 'string', description: 'Offset key: 0, 5m, 10m, 15m, 30m, 1h, 2h, 1d or 2d. Default 0.' },
      txt: { type: 'string', description: 'What the reminder says when due, e.g. "Call John".' },
      trigger_pkg: { type: 'string', description: 'Android package for an app-open reminder, e.g. com.zomato.android. Omit for a timed reminder. Never invent one the user did not name.' },
      trigger_pkgs: { type: 'array', items: { type: 'string' }, description: 'Several Android packages for one app-open reminder; opening any of them fires the same reminder. Use together with or instead of trigger_pkg. Never invent packages.' },
      speak: { type: 'boolean', description: 'Speak aloud when due. Omit for the app setting; false = never speak.' },
      loud: { type: 'boolean', description: 'Loud heads-up notification repeating until Done/Snooze. Omit for loud (default); false = quiet.' },
      force: { type: 'boolean', description: 'Forceful alarm: rings and repeats until the user ticks Done; no snooze. Omit for a normal reminder.' },
      action_kind: { type: 'string', description: 'Optional tap action: call, email or app. Omit for no action.' },
      action_value: { type: 'string', description: 'Phone number (call), email address (email) or Android package (app) for the tap action.' },
      action_label: { type: 'string', description: 'Optional button label for the action.' },
      repeat: { type: 'string', description: 'Optional recurrence for a timed reminder: daily, weekly or monthly. Omit for one-time.' },
      repeat_until: { type: 'string', description: 'Optional inclusive end date (YYYY-MM-DD) for a repeating reminder.' } } },
    prep(a) {
      const p = aiEditablePage(a.page_id)
      const bid = str(a.block_id)
      const b = bid ? p.blocks[blockIndex(bid, p)] : null
      if (bid && !b) throw aiErr(`No block ${bid} on note "${titleOf(p)}". Read the note again to get current block ids.`)
      if (a.date === undefined) throw aiErr('date is required: YYYY-MM-DD[THH:MM], or null to clear.')
      if (a.rm != null && !['0', '5m', '10m', '15m', '30m', '1h', '2h', '1d', '2d'].includes(str(a.rm))) throw aiErr('rm must be one of 0, 5m, 10m, 15m, 30m, 1h, 2h, 1d, 2d.')
      if (a.repeat != null && !['daily', 'weekly', 'monthly'].includes(str(a.repeat))) throw aiErr('repeat must be daily, weekly or monthly.')
      const tRaw = [...(Array.isArray(a.trigger_pkgs) ? a.trigger_pkgs : a.trigger_pkgs != null ? [a.trigger_pkgs] : []), ...(a.trigger_pkg != null && a.trigger_pkg !== '' ? [a.trigger_pkg] : [])].map((x) => str(x).trim()).filter(Boolean)
      if (tRaw.some((p) => !validPkg(p))) throw aiErr('trigger_pkg must be an Android package name like com.example.app (letters, digits, _ . -, 1-128 chars).')
      const tPkgs = cleanPkgs(tRaw)
      const aKind = a.action_kind == null ? '' : str(a.action_kind).trim()
      const aVal = a.action_value == null ? '' : str(a.action_value).trim()
      if (aKind && !['call', 'email', 'app'].includes(aKind)) throw aiErr('action_kind must be call, email or app.')
      if (aKind && !aVal) throw aiErr('action_value is required with action_kind.')
      const action = aKind ? cleanRemindAction({ kind: aKind, value: aVal, label: a.action_label }) : null
      if (aKind && !action) throw aiErr('action_value is not a valid phone number, email address or Android package for that action_kind.')
      const trig = tPkgs.length ? { pkg: tPkgs.join(','), when: 'open' } : undefined
      const fx = { force: a.force === true ? true : undefined, action: action || undefined }
      const v = a.date === null ? (trig ? cleanRemind({ trigger: trig, rm: a.rm || '0', txt: a.txt, speak: a.speak === false ? false : undefined, loud: a.loud === false ? false : undefined, ...fx }) : null) : cleanRemind({ date: a.date, rm: a.rm || '0', txt: a.txt, speak: a.speak === false ? false : undefined, loud: a.loud === false ? false : undefined, repeat: a.repeat || undefined, repeatUntil: a.repeat_until || undefined, ...fx, ...(trig ? { trigger: trig } : {}) })
      if ((a.date !== null || trig) && !v) throw aiErr('date must be YYYY-MM-DD or YYYY-MM-DDTHH:MM, or a relative phrase like "in 5 minutes".')
      const target = bid ? `${aiQuote(p)} · “${aiClip(blockPlain(b).trim() || b.type, 32)}”` : aiQuote(p)
      const note = v ? `🔔 ${v.date ? v.date + ' (' + v.rm + ')' : 'on app open'}${v.trigger ? ' · ' + v.trigger.pkg.replace(/,/g, ', ') : ''}${v.repeat ? ' · ' + v.repeat + (v.repeatUntil ? ' until ' + v.repeatUntil : '') : ''}${v.force ? ' · forceful' : ''}${v.action ? ' · ' + v.action.kind + ':' + v.action.value : ''}${v.txt ? ' · ' + v.txt : ''}` : tt('Clear reminder')
      return {
        title: tt('Set reminder'), target, note,
        apply() {
          const cur = pageById(p.id); if (!cur) throw aiErr(`Note "${p.id}" is gone.`)
          const blk = bid ? cur.blocks[blockIndex(bid, cur)] : null; if (bid && !blk) throw aiErr(`Block ${bid} is gone.`)
          aiCommit(() => { const t = bid ? blk : cur; if (v) t.remind = v; else delete t.remind; aiStamp(cur) })
          return { ok: true, page_id: cur.id, ...(bid ? { block_id: bid } : {}), reminder: v }
        },
        done: () => tt('{page} reminder updated', { page: aiQuote(p) }),
        page: () => p.id,
      }
    },
  },
  {
    name: 'move_blocks', label: tt('Move blocks'), icon: 'move-right', write: true,
    description: 'Move blocks (each with its nested children) within a note or to another note: after a block, inside a block (as its first children), or at the start or end of the note. Moving into a columns layout: use position "inside" with a column block id.',
    parameters: { type: 'object', required: ['page_id', 'block_ids'], properties: {
      page_id: { type: 'string', description: 'The note the blocks are on now.' },
      block_ids: { type: 'array', items: { type: 'string' } },
      to_page_id: { type: 'string', description: 'Destination note (default: the same note).' },
      after_block_id: { type: 'string', description: 'Put them after this block (and its children) on the destination note.' },
      position: { type: 'string', enum: ['start', 'end', 'inside'], description: 'Without after_block_id: start or end of the note (default end). With after_block_id, "inside" makes them its first children.' } } },
    prep(a) {
      const p = aiEditablePage(a.page_id), to = str(a.to_page_id) ? aiEditablePage(a.to_page_id) : p
      const ids = [...new Set(aiStrs(a.block_ids))]
      if (!ids.length) throw aiErr('block_ids is empty.')
      const missing = ids.filter((id) => blockIndex(id, p) < 0)
      if (missing.length) throw aiErr(`No block(s) ${missing.join(', ')} on note "${titleOf(p)}". Read the note again to get current block ids.`)
      if (to !== p && ids.some((id) => id.includes('@'))) throw aiErr('These blocks are inside a synced copy; move the synced block itself or edit the original.')
      const moving = new Set(), heads = []
      for (const id of ids.slice().sort((x, y) => blockIndex(x, p) - blockIndex(y, p))) {
        if (moving.has(id)) continue
        const i = blockIndex(id, p)
        heads.push(id)
        for (let j = i, end = subtreeEnd(p.blocks, i); j < end; j++) moving.add(p.blocks[j].id)
      }
      const after = str(a.after_block_id), inside = a.position === 'inside'
      if (inside && !after) throw aiErr('position "inside" needs after_block_id.')
      if (after && blockIndex(after, to) < 0) throw aiErr(`No block ${after} on note "${titleOf(to)}".`)
      if (after && to === p && moving.has(after)) throw aiErr('Cannot move blocks after or inside themselves.')
      const list = p.blocks.filter((b) => moving.has(b.id))
      const where = after ? aiAtBlock(aiClip(`“${blockPlain(to.blocks[blockIndex(after, to)]).trim() || to.blocks[blockIndex(after, to)].type}”`, 32), inside) : a.position === 'start' ? tt('at the start', null, 'place') : tt('at the end', null, 'place')
      return {
        title: tt('Move blocks'), target: `${aiQuote(p)}${to !== p ? ' → ' + aiQuote(to) : ''} · ${where}`, note: tt('{n} blocks', { n: list.length }), old: list.slice(0, 100),
        apply() {
          aiCommit(() => {
            const chunks = heads.map((id) => { const i = blockIndex(id, p); return p.blocks.slice(i, subtreeEnd(p.blocks, i)) })
            p.blocks = p.blocks.filter((b) => !moving.has(b.id))
            const dest = to.blocks, k = after ? blockIndex(after, to) : -1
            const base = k >= 0 ? indentOf(dest[k]) + (inside ? 1 : 0) : 0
            const add = []
            for (const c of chunks) { const d0 = indentOf(c[0]); for (const b of c) { setIndent(b, Math.max(0, Math.min(8, indentOf(b) - d0 + base))); add.push(b) } }
            const blank = to !== p && dest.length === 1 && dest[0].type === 'p' && !blockPlain(dest[0]).trim()
            if (blank && k < 0) dest.splice(0, 1, ...add)
            else dest.splice(inside ? k + 1 : k >= 0 ? subtreeEnd(dest, k) : a.position === 'start' ? 0 : dest.length, 0, ...add)
            if (!p.blocks.length) p.blocks.push(newBlock('p'))
            afterBlocksMoved(p, to, add) // To other page: subs·inline DBs+comments go
            aiStamp(p); aiStamp(to)
            dbCacheClear()
          })
          return { ok: true, page_id: to.id, moved: list.length }
        },
        done: (r) => tt('Moved {n} blocks', { n: r.moved }) + (to !== p ? ` · ${aiQuote(p)} → ${aiQuote(to)}` : ` · ${aiQuote(p)}`),
        page: () => to.id,
      }
    },
  },
  {
    name: 'replace_page_content', label: tt('Replace note content'), icon: 'file-pen-line', write: true,
    description: 'Replace the whole body of a note with new content (markdown or blocks) to rewrite, translate or restructure it. Blocks left out are gone (keep a database, file or button by passing its "data" from read_page in blocks), so prefer update_block / update_blocks for small edits.',
    parameters: { type: 'object', required: ['page_id'], properties: { page_id: { type: 'string' }, ...AI_CONTENT_REF } },
    prep(a, ctx) {
      const p = aiEditablePage(a.page_id)
      const list = aiContent(a, ctx, { need: false })
      const lostDb = aiDbBlockNote(p.blocks.filter((b) => b.type === 'database' && !list.some((n) => n.type === 'database' && n.db === b.db)))
      return {
        title: tt('Replace note content'), target: aiQuote(p), note: tt('Blocks: {from} → {to}', { from: p.blocks.length, to: Math.max(1, list.length) }) + lostDb, old: p.blocks.slice(0, 200), blocks: list,
        apply() {
          const add = list.length ? cloneJson(list) : [newBlock('p')]
          aiCommit(() => { p.blocks = add; aiStamp(p) })
          return { ok: true, page_id: p.id, block_count: add.length }
        },
        done: (r) => tt('Replaced the content of {page} · {n} blocks', { page: aiQuote(p), n: r.block_count }),
        page: () => p.id,
      }
    },
  },
  {
    name: 'delete_blocks', label: tt('Delete blocks'), icon: 'eraser', write: true,
    description: 'Delete blocks from a note. By default a block\'s nested children are deleted with it.',
    parameters: { type: 'object', required: ['page_id', 'block_ids'], properties: {
      page_id: { type: 'string' }, block_ids: { type: 'array', items: { type: 'string' } },
      with_children: { type: 'boolean', description: 'Also delete nested children (default true). If false they move up a level.' } } },
    prep(a) {
      const p = aiEditablePage(a.page_id), ids = aiStrs(a.block_ids), kids = a.with_children !== false
      if (!ids.length) throw aiErr('block_ids is empty.')
      const missing = ids.filter((id) => blockIndex(id, p) < 0)
      if (missing.length) throw aiErr(`No block(s) ${missing.join(', ')} on note "${titleOf(p)}". Read the note again to get current block ids.`)
      const doomed = new Set()
      for (const id of ids) { const i = blockIndex(id, p); for (let j = i, end = kids ? subtreeEnd(p.blocks, i) : i + 1; j < end; j++) doomed.add(p.blocks[j].id) }
      const gone = p.blocks.filter((b) => doomed.has(b.id))
      return {
        title: tt('Delete blocks'), target: aiQuote(p), note: tt('{n} blocks', { n: gone.length }) + aiDbBlockNote(gone), old: gone,
        apply() {
          aiCommit(() => {
            if (!kids) for (const id of ids) { const i = blockIndex(id, p); if (i < 0) continue; for (let j = i + 1, end = subtreeEnd(p.blocks, i); j < end; j++) setIndent(p.blocks[j], indentOf(p.blocks[j]) - 1) }
            p.blocks = p.blocks.filter((b) => !doomed.has(b.id))
            if (!p.blocks.length) p.blocks.push(newBlock('p'))
            aiStamp(p)
          })
          return { ok: true, page_id: p.id, deleted: doomed.size }
        },
        done: (r) => tt('Deleted {n} blocks from {page}', { page: aiQuote(p), n: r.deleted }),
        page: () => p.id,
      }
    },
  },
  {
    name: 'update_page', label: tt('Change note settings'), icon: 'type', write: true,
    description: 'Change a note\'s title, icon, cover and look (works for databases too): font, small text, full width, lock, backlinks and comment box. Only the given fields change. Unlocking always asks the user.',
    parameters: { type: 'object', required: ['page_id'], properties: {
      page_id: { type: 'string' }, title: { type: 'string' },
      icon: { type: 'string', description: 'A single emoji, an image link the user gave, or "" to remove the icon.' },
      cover: { type: 'string', description: `"preset:NAME" (${Object.keys(COVER_PRESETS).join(', ')}), an image link the user gave, or "" to remove the cover.` },
      cover_position: { type: 'integer', description: 'Vertical position of the cover image, 0 (top) to 100 (bottom); default 50.' },
      font: { type: 'string', enum: ['default', 'serif', 'mono'] },
      small_text: { type: 'boolean' }, full_width: { type: 'boolean' },
      locked: { type: 'boolean', description: 'Lock the note against edits, or unlock it.' },
      backlinks: { type: 'string', enum: ['collapsed', 'open', 'off'], description: 'How the list of notes linking here is shown.' },
      comments_box: { type: 'boolean', description: 'Show the comment box at the top of the note.' } } },
    prep(a, ctx) {
      const p = aiLivePage(a.page_id)
      if (p.tpl) throw aiErr('This note is a database template; use update_row_template.')
      const set = {}, bits = []
      if (typeof a.title === 'string') { set.title = a.title.trim().slice(0, 300); if (set.title !== p.title) bits.push(tt('Name → {name}', { name: `“${aiClip(set.title || tt('Untitled'), 40)}”` })) }
      if (typeof a.icon === 'string') {
        const v = a.icon.trim(), img = /^https?:/i.test(v) ? v : v.startsWith('asset:') && S.doc.assets[v.slice(6)] ? v : ''
        if (img && /^https?:/i.test(img) && !aiAllowedUrls(ctx.chat).has(img)) throw aiErr('The icon image must be a link the user gave in this chat or one already in the notes.')
        set.icon = img || aiIcon(v)
        if (v && !set.icon) throw aiErr('icon must be a single emoji or an image link.')
        bits.push(tt('Icon → {icon}', { icon: img ? tt('Image') : set.icon || tt('None') }))
      }
      if (typeof a.cover === 'string') {
        const v = a.cover.trim()
        if (v.startsWith('preset:')) { if (!COVER_PRESETS[v.slice(7)]) throw aiErr(`Unknown cover preset. Presets: ${Object.keys(COVER_PRESETS).join(', ')}.`) }
        else if (/^https?:/i.test(v)) { if (!aiAllowedUrls(ctx.chat).has(v)) throw aiErr('The cover image must be a link the user gave in this chat or one already in the notes; otherwise use a preset.') }
        else if (v.startsWith('asset:')) { if (!S.doc.assets[v.slice(6)]) throw aiErr('No such image in this file.') }
        else if (v) throw aiErr('cover must be "preset:NAME", an image link, or "".')
        set.cover = v
        bits.push(v ? tt('Cover → {cover}', { cover: v.startsWith('preset:') ? v.slice(7) : tt('Image') }) : tt('Remove cover'))
      }
      if (a.cover_position != null) { const n = Number(a.cover_position); if (!Number.isFinite(n)) throw aiErr('cover_position must be 0–100.'); set.coverPos = Math.max(0, Math.min(100, Math.round(n))); bits.push(tt('Cover position {pos}', { pos: set.coverPos })) }
      if (a.font != null) { if (!['default', 'serif', 'mono'].includes(a.font)) throw aiErr('font must be default, serif or mono.'); set.font = a.font === 'default' ? '' : a.font; bits.push(tt('Font → {font}', { font: a.font })) }
      if (a.small_text != null) { set.smallText = !!a.small_text; bits.push(set.smallText ? tt('Small text on') : tt('Small text off')) }
      if (a.full_width != null) { set.fullWidth = !!a.full_width; bits.push(set.fullWidth ? tt('Full width on') : tt('Full width off')) }
      if (a.locked != null) { set.locked = !!a.locked; bits.push(set.locked ? tt('Lock') : tt('Unlock')) }
      if (a.backlinks != null) { if (!['collapsed', 'open', 'off'].includes(a.backlinks)) throw aiErr('backlinks must be collapsed, open or off.'); set.backlinks = a.backlinks === 'collapsed' ? '' : a.backlinks; bits.push(tt('Backlinks → {mode}', { mode: a.backlinks })) }
      if (a.comments_box != null) { set.discussion = a.comments_box ? '' : 'off'; bits.push(a.comments_box ? tt('Show comment box') : tt('Hide comment box')) }
      if (!Object.keys(set).length) throw aiErr('Nothing to change.')
      const unlock = set.locked === false && !!p.locked
      if (pageLocked(p) && !unlock) throw aiErr(`Note "${titleOf(p)}" is locked. Unlock it first (locked: false), which asks the user.`)
      if (trashedPage(p.id) === p) throw aiErr('This note is in the trash.')
      const was = titleOf(p)
      return {
        title: unlock ? tt('Unlock note') : tt('Change note settings'), target: `“${aiClip(was, 40)}” · ${bits.join(' · ')}`, ask: unlock,
        apply() {
          aiCommit(() => {
            for (const [k, v] of Object.entries(set)) { if (v === '' && k !== 'title' && k !== 'icon' || v === false) delete p[k]; else p[k] = v }
            normalizePageLook(p)
            aiStamp(p)
          })
          return { ok: true, page_id: p.id, title: p.title }
        },
        done: (r) => (set.title != null && set.title !== was && bits.length === 1 ? tt('Renamed note · “{from}” → “{to}”', { from: aiClip(was, 30), to: aiClip(r.title || tt('Untitled'), 30) }) : `${aiQuote(p)} · ${aiClip(bits.join(' · '), 60)}`),
        page: () => p.id,
      }
    },
  },
  {
    name: 'move_page', label: tt('Move note'), icon: 'move-right', write: true,
    description: 'Move a note (with its sub-notes) under another note or to the top level, first, last or right after one of the new parent\'s child notes. Moving a note into a database makes it a row of that database; moving a row out makes it a normal note (its property values stay only for properties of a database it returns to).',
    parameters: { type: 'object', required: ['page_id'], properties: {
      page_id: { type: 'string' },
      parent_id: { type: 'string', description: 'New parent note or database id, or "root" for the top level. Can be left out when after_page_id is given.' },
      after_page_id: { type: 'string', description: 'Place it right after this sibling note.' },
      position: { type: 'string', enum: ['first', 'last'], description: 'Without after_page_id: first or last among the new siblings (default last).' } } },
    prep(a) {
      const p = aiLivePage(a.page_id)
      if (p.tpl) throw aiErr('Row templates stay in their database.')
      if (p.db && p.parent && (pageById(p.parent).blocks || []).some((b) => b.type === 'database' && b.db === p.id)) throw aiErr(`Database "${titleOf(p)}" is shown inline on its parent note; move that database block with move_blocks instead (the database follows its block).`)
      const after = str(a.after_page_id) ? aiLivePage(a.after_page_id) : null
      const pid = str(a.parent_id) || (after ? after.parent || 'root' : p.parent ? '' : '')
      if (!pid && !after && !a.position) throw aiErr('Give parent_id (a note id, or "root" for the top level), after_page_id or position.')
      const parent = pid === 'root' || (!pid && !p.parent) ? null : pid ? aiLivePage(pid) : pageById(p.parent)
      if (parent && (parent.id === p.id || pageDescendants(p.id).some((d) => d.id === parent.id))) throw aiErr('Cannot move a note inside itself or its own sub-notes.')
      if (parent && parent.tpl) throw aiErr('Cannot move a note into a template.')
      if (parent && parent.db && p.db) throw aiErr('A database cannot become a row of another database.')
      if (parent && isRowPage(parent)) throw aiErr('Cannot move a note into a database row.')
      if (after && (after.id === p.id || (after.parent || null) !== (parent ? parent.id : null))) throw aiErr('after_page_id must be another child note of the new parent.')
      const from = p.parent ? pageById(p.parent) : null
      const becomes = parent && parent.db && (!from || from.id !== parent.id) ? ' · ' + tt('becomes a row') : from && from.db && (!parent || parent.id !== from.id) ? ' · ' + tt('becomes a normal note') : ''
      return {
        title: tt('Move note'), target: `${aiQuote(p)} · ${from ? aiQuote(from) : tt('top level', null, 'place')} → ${parent ? tt('under {page}', { page: aiQuote(parent) }) : tt('top level', null, 'place')}` + (after ? ' · ' + tt('after {page}', { page: aiQuote(after) }) : a.position === 'first' ? ' · ' + tt('at the start', null, 'place') : '') + becomes,
        apply() {
          aiCommit(() => {
            const was = p.parent
            aiReparent(p, parent, after)
            if (!after && a.position === 'first') {
              const sibs = S.doc.pages.filter((q) => (q.parent || null) === (p.parent || null) && q !== p)
              if (sibs.length) { const moving = [p, ...pageDescendants(p.id)]; const pages = S.doc.pages; for (const q of moving) pages.splice(pages.indexOf(q), 1); pages.splice(pages.indexOf(sibs[0]), 0, ...moving) }
            }
            const d = p.parent !== was && dbPageOf(p.parent)
            if (d) { delete p.folder; if (!isObj(p.props)) p.props = {}; afterRowInsert(d, p) } // Into a DB: becomes row (ID·2-way)
            p.updated = nowIso()
            dbCacheClear()
          })
          return { ok: true, page_id: p.id, parent_id: p.parent, kind: aiPageKind(p) }
        },
        done: () => (parent ? tt('Moved {page} under {parent}', { page: aiQuote(p), parent: aiQuote(parent) }) : tt('Moved {page} to the top level', { page: aiQuote(p) })),
        page: () => p.id,
      }
    },
  },
  {
    name: 'turn_into_page', label: tt('Turn blocks into sub-notes'), icon: 'file-text', write: true,
    description: 'Turn blocks into sub-notes: each block\'s text becomes the title of a new sub-note, its nested children become that note\'s body, and a link to the note is left in its place.',
    parameters: { type: 'object', required: ['page_id', 'block_ids'], properties: { page_id: { type: 'string' }, block_ids: { type: 'array', items: { type: 'string' } } } },
    prep(a) {
      const p = aiEditablePage(a.page_id), ids = [...new Set(aiStrs(a.block_ids))]
      if (!ids.length) throw aiErr('block_ids is empty.')
      const heads = ids.map((id) => { const i = blockIndex(id, p); if (i < 0) throw aiErr(`No block ${id} on note "${titleOf(p)}".`); const b = p.blocks[i]; if (!isRich(b.type) && b.type !== 'code') throw aiErr(`Block ${id} (${b.type}) has no text to become a note title.`); return b })
      return {
        title: tt('Turn blocks into sub-notes'), target: `${aiQuote(p)} · ${heads.slice(0, 4).map((b) => `“${aiClip(blockPlain(b).trim() || tt('Untitled'), 24)}”`).join(', ')}${heads.length > 4 ? ' ' + tt('+{n} more', { n: heads.length - 4 }) : ''}`,
        apply() {
          const made = []
          aiCommit(() => {
            const blocks = p.blocks
            for (const h0 of heads) {
              const b = blocks.find((x) => x.id === h0.id)
              if (!b) continue
              const i = blocks.indexOf(b), ind = indentOf(b)
              const kids = blocks.splice(i + 1, subtreeEnd(blocks, i) - i - 1)
              for (const k of kids) setIndent(k, indentOf(k) - ind - 1)
              const title = (b.type === 'code' ? (b.text || '').split('\n')[0] : htmlToText(b.html || '')).replace(/\s+/g, ' ').trim()
              const np = newPage(title, p.id)
              if (kids.length) np.blocks = kids
              S.doc.pages.splice(aiPageSlot(p.id), 0, np)
              convertBlock(b, 'page')
              b.page = np.id
              afterBlocksMoved(p, np, kids)
              made.push(np.id)
            }
            S.expanded.add(p.id); lsSet(expandKey(), [...S.expanded])
            aiStamp(p)
          })
          return { ok: true, page_id: p.id, new_page_ids: made }
        },
        done: (r) => tt('Turned {n} blocks in {page} into sub-notes', { page: aiQuote(p), n: r.new_page_ids.length }),
        page: () => p.id,
      }
    },
  },
  {
    name: 'delete_page', label: tt('Move note to trash'), icon: 'trash-2', write: true,
    description: 'Move a note and its sub-notes to the trash (the user can restore it from the trash).',
    parameters: { type: 'object', required: ['page_id'], properties: { page_id: { type: 'string' } } },
    prep(a) {
      const p = aiLivePage(a.page_id)
      if (p.tpl) throw aiErr('Cannot delete a template.')
      if (pageLocked(p)) throw aiErr(`Note "${titleOf(p)}" is locked. Ask the user to unlock it first.`)
      const n = pageDescendants(p.id).length
      return {
        title: tt('Move note to trash'), target: aiQuote(p) + (n ? ' · ' + tt('including {n} sub-notes', { n }) : ''),
        apply() {
          const e = trashPage(p.id)
          if (!e) throw aiErr('Could not move the note to the trash.')
          return { ok: true, page_id: p.id, trashed_pages: e.pages.length }
        },
        done: () => tt('Moved {page} to the trash', { page: aiQuote(p) }),
      }
    },
  },
]
const AI_TOOL = Object.fromEntries(AI_TOOLS.map((t) => [t.name, t]))
/** Add tools (ai-agent-db.js) in order   */
function aiAddTools(list) { for (const t of list) { AI_TOOLS.push(t); AI_TOOL[t.name] = t } }
const aiToolIcon = (name) => (AI_TOOL[name] && AI_TOOL[name].icon) || 'sparkles'
/** Model tools(read: read-only) */
function aiToolSpecs(perm) {
  return AI_TOOLS.filter((t) => perm !== 'read' || !t.write).map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.parameters } }))
}

// -- Run --   
const aiResultText = (r) => { const s = JSON.stringify(r); return s.length > AI_RESULT_CHARS ? s.slice(0, AI_RESULT_CHARS) + '…(truncated)' : s }
/** Run one tool call. ask(preview) → Promise<{ kind: 'allow'|'always'|'deny'|'stop', feedback? }> is called when asking is needed.
 *  Return value: { status: 'done'|'error'|'denied'|'stopped', result(to give back to the model), summary(screen), detail?, page?, feedback? } */
async function aiExecTool(call, { chat, perm, ask, signal = null }) {
  const name = str(call && call.function && call.function.name), def = AI_TOOL[name]
  const fail = (msg) => ({ status: 'error', result: { ok: false, error: msg }, summary: tt('{tool} failed', { tool: def ? def.label : name || tt('Tool') }), detail: msg })
  if (!def) return fail(`Unknown tool ${JSON.stringify(name)}.`)
  let args = {}
  const raw = str(call.function.arguments).trim()
  if (raw) { try { args = JSON.parse(raw) } catch { return fail('The tool arguments are not valid JSON.') } }
  if (!isObj(args)) args = {}
  const ctx = { chat }
  try {
    if (!def.write) {
      const r = await def.run(args, ctx) // await: bridge tools settle async before snapshotting (assistant-bridge.js)
      return { status: 'done', result: r, summary: def.done ? def.done(r, args) : name, page: def.page ? def.page(r) : undefined }
    }
    if (perm === 'read') return fail('This chat is read-only. The user can allow edits from the permission button under the message box.')
    let plan = def.prep(args, ctx)
    if (perm !== 'auto' || S.mode !== 'edit' || plan.ask) { // plan.ask: unlock·perm-delete etc
      const d = await ask({ name, icon: def.icon, title: plan.title, target: plan.target, note: plan.note, old: plan.old, blocks: plan.blocks, view: S.mode !== 'edit' })
      if (d.kind === 'stop') return { status: 'stopped', summary: `${plan.title} · ${plan.target}`, result: { ok: false, error: 'The user stopped the assistant before answering. Nothing was changed.' } }
      if (d.kind === 'deny') {
        const fb = str(d.feedback).trim()
        return { status: 'denied', feedback: fb || undefined, summary: `${plan.title} · ${plan.target}`,
          result: { ok: false, denied: true, message: 'The user denied this action. Do not retry it.' + (fb ? ' The user said: ' + fb : ' Stop and wait for the user.') } }
      }
      if (S.mode !== 'edit') {
        await enterEdit()
        if (signal && signal.aborted) return { status: 'stopped', summary: `${plan.title} · ${plan.target}`, result: { ok: false, error: 'The user stopped the assistant. Nothing was changed.' } }
        if (S.mode !== 'edit') return fail('Edit mode is off and could not be turned on, so nothing was changed.')
      }
      plan = def.prep(args, ctx) // Doc may change     
    }
    const r = plan.apply()
    return { status: 'done', result: r, summary: plan.done ? plan.done(r) : name, page: plan.page ? plan.page(r) : undefined }
  } catch (e) {
    if (e && e.aiTool) return fail(e.message)
    console.error(e)
    return fail('The tool failed: ' + ((e && e.message) || 'unknown error'))
  }
}
