// ---- Block type registry ---------------------------------------------------------
// Basic blocks (text · code · image…) live directly in functions below; other block types register via defineBlock (see E4).
// Registered types hook automatically into model defaults · sanitizing · type conversion · rendering · search · export · slash menu · block menu.
//   init(b)            fill default fields of new block
//   fields             field names only this type uses (deleted on type change)
//   normalize(b, out)  sanitize untrusted input b into out
//   render(b, el, ctx) .blk element el filled. ctx = { edit, text(html, edit keys, placeholders, tags) }
//                      for multiple edit areas in block, give edit keys as "blockId:part…" and define sync·keydown together (table cells)
//   sync(b, key, el)   DOM of such edit areas → model
//   keydown(e, el, b, key)  key handling in such edit areas
//   plain(b)           plain text for search
//   md(b, pad, list)   one Markdown chunk (null skips). list: blocks exported together
//   html(b, list)      HTML to paste into other apps
//   live, sig(b)       if live true, redraw only lines whose sig(b) changed when document changes (blocks reflecting other contents, like TOC · breadcrumb).
//                      write same value to el.dataset.sig in render
//   container, renderKids(b, el, blocks, i, end, edit)  if container true, place children (deeper-indented blocks) itself (columns)
//   menu(b)            items to add to block menu (⋮⋮)
//   slash              slash-menu items [{ t, label, hint, icon, kw, and one of:
//                        make (current block) → new block(s) [+ after (made blocks)] | convert (block) replaces that block | run (block, edit area) handles directly }]
// To prevent rubber-band selection starting when block is clicked with mouse, give element data-norubber attribute.
const BLOCK_DEFS = {}
const MORE_SLASH = []
function defineBlock(type, def) {
  BLOCK_DEFS[type] = def
  KNOWN_TYPES.add(type)
  for (const it of def.slash || []) MORE_SLASH.push(it)
}
const isHeading = (t) => t === 'h1' || t === 'h2' || t === 'h3'
/** Foldable block?: toggle lists, toggle headings (heading block + toggle:true). Children are following deeper-indented blocks. */
const isToggle = (b) => !!b && (b.type === 'toggle' || (!!b.toggle && isHeading(b.type)))

function newBlock(type = 'p', extra = {}) {
  const b = { id: uid('b'), type }
  if (BLOCK_DEFS[type]) { if (BLOCK_DEFS[type].init) BLOCK_DEFS[type].init(b) }
  else if (type === 'code') b.text = ''
  else if (type === 'image') { b.src = ''; b.caption = '' }
  else if (type === 'page') b.page = ''
  else if (type === 'database') b.db = ''
  else if (MEDIA_TYPES.has(type)) mediaDefaults(b, type)
  else if (XTYPE_INIT[type]) XTYPE_INIT[type](b)
  else if (type !== 'divider') b.html = ''
  if (type === 'callout') b.icon = '💡'
  return Object.assign(b, extra)
}
function newPage(title = '', parent = null) {
  return { id: uid('p'), title: str(title), icon: '', parent, created: nowIso(), blocks: [newBlock('p')] }
}

function normalizeBlock(b, id) {
  const type = str(b.type) || 'p'
  const out = { ...b, id, type }
  const ind = Math.floor(Number(b.indent) || 0)
  if (ind > 0) out.indent = Math.min(8, ind); else delete out.indent
  if (BLOCK_DEFS[type]) { delete out.html; if (BLOCK_DEFS[type].normalize) BLOCK_DEFS[type].normalize(b, out) }
  else if (type === 'code') { out.text = typeof b.text === 'string' ? b.text : htmlToText(b.html); delete out.html; out.lang = str(b.lang) }
  else if (type === 'image') { out.src = safeSrc(b.src); out.caption = sanitizeInline(b.caption) }
  else if (type === 'page') out.page = str(b.page)
  else if (type === 'database') { out.db = str(b.db); delete out.html }
  else if (MEDIA_TYPES.has(type)) normalizeMedia(out, b)
  else if (type === 'button') normalizeButton(out)
  else if (type === 'synced') normalizeSynced(out)
  else if (type !== 'divider') out.html = sanitizeInline(b.html)
  if (type === 'code' || type === 'image') normalizeMediaProps(out, b)
  if (type === 'todo') { if (b.checked) out.checked = true; else delete out.checked }
  // Reminders (todo-remind.js): any block may carry {date, rm, txt?, speak?}.
  const rm = typeof cleanRemind === 'function' ? cleanRemind(b.remind) : null; if (rm) out.remind = rm; else delete out.remind
  if (type === 'toggle') { if (b.open) out.open = true; else delete out.open }
  if (isHeading(type)) { if (b.toggle) { out.toggle = true; if (b.open) out.open = true; else delete out.open } else delete out.toggle }
  if (type === 'callout') out.icon = str(b.icon) || '💡'
  const color = validColor(b.color)
  if (color) out.color = color; else delete out.color
  return out
}

/** Fold empty trigger-only reminder blocks into the previous block's trigger list: one compact reminder row instead of stacked sub-lines. */
function mergeTriggerReminders(blocks) {
  if (!Array.isArray(blocks) || blocks.length < 2 || typeof cleanRemind !== 'function') return
  for (let i = 1; i < blocks.length; i++) {
    const b = blocks[i], rm = b && b.remind
    if (!rm || !rm.trigger || rm.date) continue
    const txt = (typeof htmlToText === 'function' ? htmlToText(b.html || '') : str(b.html || '')).trim()
    const cap = (typeof htmlToText === 'function' ? htmlToText(b.caption || '') : str(b.caption || '')).trim()
    if (txt || cap || (b.text && str(b.text).trim())) continue
    const ind = b.indent || 0
    const next = blocks[i + 1]
    if (next && (next.indent || 0) > ind) continue // has child blocks: not a bare reminder line
    let j = i - 1
    while (j >= 0 && (blocks[j].indent || 0) > ind) j--
    if (j < 0) continue
    const prev = blocks[j]
    if (!(typeof isRich === 'function' ? isRich(prev.type) : true)) continue
    if (prev.remind && prev.remind.date) continue // previous has its own timed reminder
    const prevPkgs = prev.remind && prev.remind.trigger ? String(prev.remind.trigger.pkgs != null ? prev.remind.trigger.pkgs : prev.remind.trigger.pkg || '').split(/[,\s;]+/) : []
    const pkgs = [...prevPkgs, ...String(rm.trigger.pkg || '').split(/[,\s;]+/)].map((x) => x.trim()).filter(Boolean)
    const merged = cleanRemind({ ...(prev.remind || {}), trigger: { pkg: pkgs.join(','), when: 'open' }, ...(rm.txt && !(prev.remind && prev.remind.txt) ? { txt: rm.txt } : {}), ...(rm.action && !(prev.remind && prev.remind.action) ? { action: rm.action } : {}), ...(rm.force && !(prev.remind && prev.remind.force) ? { force: true } : {}) })
    if (!merged) continue
    prev.remind = merged
    blocks.splice(i, 1)
    i--
  }
}
/** Inline html fragments of a block: text, captions, table cells. (Used to find comment marks · mentions · links) */
function blockHtmls(b) {
  const out = []
  if (typeof b.html === 'string') out.push(b.html)
  if (typeof b.caption === 'string') out.push(b.caption)
  if (b.type === 'table' && Array.isArray(b.rows)) for (const r of b.rows) if (Array.isArray(r)) for (const c of r) if (typeof c === 'string' && c) out.push(c)
  return out
}
/** Replace those fragments with fn(html) results (non-string results ignored). */
function mapBlockHtml(b, fn) {
  const put = (o, k) => { if (typeof o[k] === 'string' && o[k]) { const v = fn(o[k]); if (typeof v === 'string' && v !== o[k]) o[k] = v } }
  put(b, 'html'); put(b, 'caption')
  if (b.type === 'table' && Array.isArray(b.rows)) for (const r of b.rows) if (Array.isArray(r)) for (let i = 0; i < r.length; i++) put(r, i)
  return b
}
const DOC_ICON_DEFAULT = '📒'
/** Untrusted JSON → document. Unknown fields preserved (format only appended to). null if not document. */
function normalizeDoc(raw) {
  if (!isObj(raw) || !Array.isArray(raw.pages)) return null
  if (raw.format && raw.format !== FORMAT) return null
  const doc = { ...raw, format: FORMAT, version: Number.isInteger(raw.version) ? raw.version : 1 }
  doc.docId = str(raw.docId) || uuid()
  doc.title = str(raw.title) || tt('My notes')
  // Document icon: same format as page icons (emoji | 'asset:key' | address). No field (new · old documents) → default icon, "" → no icon
  doc.icon = typeof raw.icon === 'string' ? raw.icon : DOC_ICON_DEFAULT
  doc.assets = {}
  // Assets: images · media, and files in database file properties (data: addresses)
  if (isObj(raw.assets)) for (const [k, v] of Object.entries(raw.assets)) if (validAssetData(str(v))) doc.assets[k] = v
  // ids unique across pages and blocks. Duplicates fixed deterministically from bytes.
  const seen = new Set()
  const fixId = (id, fallback) => {
    let v = str(id) || fallback
    if (seen.has(v)) { let n = 1; while (seen.has(`${v}~${n}`)) n++; v = `${v}~${n}` }
    seen.add(v)
    return v
  }
  doc.pages = raw.pages.filter(isObj).map((p, i) => {
    const page = { ...p, id: fixId(p.id, `p${i}`), title: str(p.title), icon: str(p.icon), parent: str(p.parent) || null }
    page.blocks = (Array.isArray(p.blocks) ? p.blocks : []).filter(isObj).map((b, j) => normalizeBlock(b, fixId(b.id, `${page.id}-b${j}`)))
    tidyColumns(page.blocks)
    mergeTriggerReminders(page.blocks)
    if ('db' in p) { const db = normalizeDb(p.db); if (db) page.db = db; else delete page.db }
    if ('props' in p) { if (isObj(p.props)) page.props = { ...p.props }; else delete page.props }
    if ('comments' in p) { const cm = normalizeComments(p.comments); if (cm) page.comments = cm; else delete page.comments }
    normalizePageLook(page)
    const prm = typeof cleanRemind === 'function' ? cleanRemind(page.remind) : null; if (prm) page.remind = prm; else delete page.remind // Page remind (todo)
    if (page.folder) delete page.remind // Folders are containers, no reminder    
    return page
  })
  const byId = new Map(doc.pages.map((p) => [p.id, p]))
  for (const p of doc.pages) if (p.parent && (!byId.has(p.parent) || p.parent === p.id)) p.parent = null
  const dbIdSet = new Set(doc.pages.filter((p) => p.db).map((p) => p.id))
  const rowIdSet = new Set(doc.pages.filter((p) => dbIdSet.has(p.parent)).map((p) => p.id))
  for (const p of doc.pages) if (p.folder && (dbIdSet.has(p.parent) || rowIdSet.has(p.parent))) delete p.folder // A database row cannot be a folder
  for (const p of doc.pages) { // Uncycle 
    const chain = new Set([p.id])
    for (let q = byId.get(p.parent); q; q = byId.get(q.parent)) {
      if (chain.has(q.id)) { p.parent = null; break }
      chain.add(q.id)
    }
  }
  normalizeExtras(doc, raw, fixId) // Trash·tpl·history    
  normalizeEmojis(doc) // Emoji  
  normalizePeople(doc) // People (authors·mentions·commenters)    
  normalizeDbExtras(doc, byId) // Linked views, new row tpl 
  if (!doc.pages.length) doc.pages.push(newPage(tt('New note')))
  syncEnforce(doc, syncState(doc)) // Synced: orig→copies   
  linkedFix(doc) // Linked views:fix dup ids
  if (!byId.has(doc.home)) doc.home = doc.pages[0].id
  normalizeDbRows(doc)
  return doc
}
/** Document JSON text → document. The starter document is English (doc.json), so no separate migration.
 *  assets: assets read from asset blocks outside the document block (large documents — core-fileformat.js). A same key in the document JSON wins. */
function parseDocText(text, assets) {
  try {
    const raw = JSON.parse(text)
    if (assets && isObj(raw) && Object.keys(assets).length) raw.assets = { ...assets, ...(isObj(raw.assets) ? raw.assets : null) }
    return normalizeDoc(raw)
  } catch { return null }
}
/** Doc held by this HTML on open (doc+assets); null if empty/bad   */
const bootDoc = () => (BOOT_BLOCK ? parseDocText(BOOT_BLOCK, BOOT_ASSETS) : null)

/** Creates a fresh one when no docId is given. The empty shell gets an id from the file location so a refresh before saving
 *  still recognizes the same document (temporary copy; the remembered file handle is found by docId). */
function starterDoc(docId = uuid()) {
  const home = 'p-start', demo = 'p-demo'
  const B = (type, html, extra) => Object.assign(newBlock(type), type === 'code' ? { text: html } : type === 'page' ? { page: html } : { html }, extra)
  return normalizeDoc({
    format: FORMAT, version: 1, docId, title: tt('My notes'), home, modified: nowIso(),
    pages: [
      { id: home, title: tt('Getting started'), icon: '👋', parent: null, created: nowIso(), blocks: [
        B('p', tt('offidia is a note app in <b>a single HTML file</b>. Your document, the viewer, and the editor all live inside this file.')),
        B('callout', tt('Click <b>Edit</b> in the top right and choose this HTML file you have open. From then on, every change is saved to this file in real time. (Chrome · Edge)'), { icon: '✏️' }),
        B('h2', tt('In edit mode')),
        B('bullet', tt('Type <code>/</code> to open the block menu.')),
        B('bullet', tt('At the start of a line, type <code>#</code> <code>-</code> <code>1.</code> <code>[]</code> <code>&gt;</code> <code>```</code> <code>---</code> to format it like Markdown.')),
        B('bullet', tt('Select text to bring up the formatting toolbar. <code>Ctrl+B</code> <code>Ctrl+I</code> <code>Ctrl+U</code> <code>Ctrl+E</code> (code) <code>Ctrl+K</code> (link)')),
        B('bullet', tt('Indent with <code>Tab</code> · <code>Shift+Tab</code>, and drag the ⋮⋮ handle to the left of a line to move a block. Click the handle to open its menu (delete, duplicate, turn into, color).')),
        B('bullet', tt('Press <code>Esc</code> to select the current block. Drag from an empty area, or drag across text into other blocks, to select several blocks. You can move, copy, or delete selected blocks all at once.')),
        B('bullet', tt('Link to other notes with <code>[[</code> or <code>@</code>. On the linked note, open <b>Backlinks</b> from the ⋯ menu to see the list below its title.')),
        B('bullet', tt('Create a database with <code>/table</code> <code>/board</code> <code>/calendar</code>. Each row is a note with its own properties (select, date, number…).')),
        B('bullet', tt('<code>Ctrl+Z</code> undo · <code>Ctrl+Shift+Z</code> redo · <code>Ctrl+P</code> search notes · <code>Ctrl+S</code> save now')),
        B('h2', tt('Real-time file saving')),
        B('number', tt('The first time you enter edit mode, choose this HTML file once to grant write access.')),
        B('number', tt('Shortly after each edit, <b>only the document block</b> of the file is rewritten. The app code stays byte-for-byte the same.')),
        B('number', tt("If another program changes the file, it's detected and reloaded. If both sides changed, you're asked which version to keep.")),
        B('todo', tt('Take notes in a single HTML file'), { checked: true }),
        B('todo', tt('Try creating a sub-note')),
        B('toggle', tt('What about Firefox · Safari?')),
        B('p', tt('They lack the API for writing files directly (File System Access), so <code>Ctrl+S</code> downloads a new file. Unsaved changes are kept temporarily in this browser.'), { indent: 1 }),
        B('page', demo),
      ] },
      { id: demo, title: tt('Block tour'), icon: '🧩', parent: home, created: nowIso(), blocks: [
        B('p', tt('<b>Bold</b>, <i>italic</i>, <u>underline</u>, <s>strikethrough</s>, <code>code</code>, <mark>highlight</mark>, <a href="https://example.com">link</a>.')),
        B('quote', tt('Simple things last.')),
        B('divider'),
        B('h3', tt('List')),
        B('bullet', tt('An item')),
        B('bullet', tt('A nested item'), { indent: 1 }),
        B('bullet', tt('Even deeper'), { indent: 2 }),
        B('number', tt('First')),
        B('number', tt('Second')),
        B('h3', tt('Code')),
        B('code', tt('function hello(name) {\n  return `Hello, ${name}!`\n}'), { lang: 'javascript' }),
        B('callout', tt('Callouts hold content that should stand out.'), { icon: '💡' }),
        B('h3', tt('Database')),
        Object.assign(newBlock('database'), { db: 'p-books' }),
      ] },
      { id: 'p-books', title: tt('Books to read'), icon: '', parent: demo, created: nowIso(), blocks: [], db: {
        props: [
          { id: 'title', name: tt('Name'), type: 'title' },
          { id: 'c-state', name: tt('Status'), type: 'status', options: [{ id: 'o-todo', name: tt('To read'), color: 'default' }, { id: 'o-doing', name: tt('Reading'), color: 'blue' }, { id: 'o-done', name: tt('Finished'), color: 'green' }] },
          { id: 'c-tags', name: tt('Genre'), type: 'multi_select', options: [{ id: 'o-sci', name: tt('Science'), color: 'purple' }, { id: 'o-essay', name: tt('Essay'), color: 'orange' }, { id: 'o-dev', name: tt('Programming'), color: 'blue' }] },
          { id: 'c-score', name: tt('Rating'), type: 'number' },
          { id: 'c-date', name: tt('Started'), type: 'date' },
        ],
        views: [{ id: 'v-table', name: tt('Table'), type: 'table' }, { id: 'v-board', name: tt('Board'), type: 'board', group: 'c-state' }, { id: 'v-cal', name: tt('Calendar'), type: 'calendar', date: 'c-date' }],
      } },
      { id: 'p-book1', title: tt('The Science of Cooking'), icon: '🍳', parent: 'p-books', created: nowIso(), props: { 'c-state': 'o-doing', 'c-tags': ['o-sci'], 'c-score': 4, 'c-date': new Date().toISOString().slice(0, 10) },
        blocks: [B('p', tt('Each row is a note. Leave your notes here.'))] },
      { id: 'p-book2', title: tt('Walking Slowly'), icon: '', parent: 'p-books', created: nowIso(), props: { 'c-state': 'o-done', 'c-tags': ['o-essay'], 'c-score': 5 }, blocks: [] },
      { id: 'p-book3', title: tt('Designing Small Programs'), icon: '', parent: 'p-books', created: nowIso(), props: { 'c-state': 'o-todo', 'c-tags': ['o-dev', 'o-sci'] }, blocks: [] },
    ],
  })
}
