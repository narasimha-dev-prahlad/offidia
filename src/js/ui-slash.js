// ---- Slash commands -------------------------------------------------------------
const SLASH_ITEMS = [
  { t: 'p', label: tt('Text'), hint: tt('Plain paragraph'), icon: 'T', kw: 'text paragraph Text Paragraph Body text' },
  { t: 'h1', label: tt('Heading 1'), hint: tt('Large section heading'), icon: 'H1', kw: 'h1 heading title Title heading' },
  { t: 'h2', label: tt('Heading 2'), hint: tt('Medium section heading'), icon: 'H2', kw: 'h2 heading title Title heading' },
  { t: 'h3', label: tt('Heading 3'), hint: tt('Small section heading'), icon: 'H3', kw: 'h3 heading title Title heading' },
  { t: 'bullet', label: tt('Bulleted list'), hint: tt('Shortcut: -'), icon: '•', kw: 'bullet list ul Bullet list' },
  { t: 'number', label: tt('Numbered list'), hint: tt('Shortcut: 1.'), icon: '1.', kw: 'number numbered ordered ol Numbered list' },
  { t: 'todo', label: tt('To-do list'), hint: tt('Shortcut: []'), icon: '☑', kw: 'todo check task checkbox To-do check' },
  { t: 'toggle', label: tt('Toggle list'), hint: tt('Shortcut: >>'), icon: '▶', kw: 'toggle collapse Toggle collapse' },
  { t: 'quote', label: tt('Quote'), hint: tt('Shortcut: >'), icon: '❝', kw: 'quote blockquote Quote' },
  { t: 'callout', label: tt('Callout'), hint: tt('A box that stands out'), icon: '💡', kw: 'callout note Callout Highlight box' },
  { t: 'code', label: tt('Code'), hint: tt('Shortcut: ```'), icon: '{ }', kw: 'code snippet Code' },
  { t: 'divider', label: tt('Divider'), hint: tt('Shortcut: ---'), icon: '—', kw: 'divider hr line separator Divider line' },
  { t: 'image', label: tt('Image'), hint: tt('Upload from a file (paste or drag and drop also work)'), icon: '🖼', kw: 'image picture photo img Image Photo Picture' },
  { t: 'photo', label: tt('Photo scan'), hint: tt('Take a photo and extract its text with AI'), icon: '📷', kw: 'photo scan camera picture image ocr text' },
  { t: 'bookmark', label: tt('Web bookmark'), hint: tt('Turn a URL into a card with title, description, and thumbnail'), icon: '🔖', kw: 'bookmark web link url Bookmark Link Address Web' },
  { t: 'video', label: tt('Video'), hint: tt('File or URL (YouTube links are embedded)'), icon: '🎬', kw: 'video movie mp4 youtube Video Video Video' },
  { t: 'audio', label: tt('Audio'), hint: tt('File or URL'), icon: '🎵', kw: 'audio sound music mp3 Audio Sound Music Recording' },
  { t: 'file', label: tt('File'), hint: tt('Attachment card with download'), icon: '📎', kw: 'file attach attachment upload File attachment' },
  { t: 'pdf', label: 'PDF', hint: tt('View a PDF inside the note'), icon: '📄', kw: 'pdf document Document PDF' },
  { t: 'embed', label: tt('Embed'), hint: tt('YouTube · Vimeo · Figma · Google Maps · CodePen · Web page'), icon: '🌐', kw: 'embed iframe youtube vimeo figma google maps map codepen Embed YouTube Vimeo Figma Map Google CodePen Insert' },
  { t: 'page', label: tt('Sub-note'), hint: tt('New note inside this note'), icon: '📄', kw: 'page subpage Page Subpage' },
  { t: 'link', label: tt('Link to note'), hint: tt('Link to an existing note'), icon: '↗', kw: 'link page mention Link Page Connection Shortcut Mention' },
  { t: 'template', label: tt('Templates'), hint: tt("Insert a note template's content here"), icon: '🧩', kw: 'template page Template Format Form Template Meeting notes Diary' },
  { t: 'button', label: tt('Button'), hint: tt('Runs preset actions when clicked (insert blocks, open a note…)'), icon: '🔘', kw: 'button template action Button Template Action Automation' },
  { t: 'synced', label: tt('Synced block'), hint: tt('Blocks that stay in sync wherever they appear'), icon: '🔄', kw: 'synced sync block Sync Sync Block' },
]
const DB_SLASH = [
  { t: 'db-table', label: tt('Table view'), hint: tt('Inline database'), icon: '▦', kw: 'database table db Database Table Table DB' },
  { t: 'db-board', label: tt('Board view'), hint: tt('Kanban board by status'), icon: '▥', kw: 'database board kanban db Database Board Kanban' },
  { t: 'db-list', label: tt('List view'), hint: tt('Database as a list of notes'), icon: '☰', kw: 'database list db Database List List' },
  { t: 'db-gallery', label: tt('Gallery view'), hint: tt('Database shown as cards'), icon: '▣', kw: 'database gallery card db Database Gallery Card' },
  { t: 'db-calendar', label: tt('Calendar view'), hint: tt('Calendar by date'), icon: '🗓', kw: 'database calendar db Database Calendar Calendar Schedule' },
  { t: 'db-timeline', label: tt('Timeline view'), hint: tt('Date bars (Gantt)'), icon: '▤', kw: 'database timeline gantt db Database Timeline Gantt Schedule' },
  { t: 'db-chart', label: tt('Chart view'), hint: tt('Bar, line, and donut charts'), icon: '◔', kw: 'database chart graph bar line donut db Database Chart Chart Bar Donut' },
  { t: 'db-form', label: tt('Form view'), hint: tt('Add rows through a form'), icon: '✎', kw: 'database form survey db Database Form Form Survey' },
  { t: 'db-page', label: tt('Database - Full note'), hint: tt('A table on a new note'), icon: '🗂️', kw: 'database full page db Database Full page Table' },
  { t: 'db-csv', label: tt('Import CSV'), hint: tt('Create a table from a CSV file'), icon: '⤒', kw: 'csv import Import Database Table' },
  { t: 'db-linked', label: tt('Linked view of database'), hint: tt('Show an existing database here with its own filters and sorts'), icon: '↗', kw: 'linked database view db Linked database View Connection Link DB' },
]
const SLASH_MEDIA = new Set(['image', 'photo', 'bookmark', 'video', 'audio', 'file', 'pdf', 'embed'])
const SLASH_ADV = new Set(['button', 'synced', 'template'])
let slash = null // { el, id, start, miss }
function openSlash(el, id, start, fromPlus = false) {
  const ctx = { el, id, start, miss: 0 }
  openMenu(caretRect() || el.getBoundingClientRect(), slashItems('', ctx), { keyboard: true, cls: 'menu-slash', onClose: () => {
    if (slash === ctx) slash = null
    // If a menu opened with ＋ is closed without picking, remove the temporary "/"
    if (fromPlus && document.contains(el) && el.textContent === '/') {
      el.textContent = ''
      syncEditable(el)
      touched()
      if (document.activeElement === el) setCaret(el, 0)
    }
  } })
  slash = ctx
}
function closeSlash() { if (slash) closeMenu() }
function slashItems(q, ctx) {
  q = q.trim().toLowerCase()
  const pick = (items) => items.filter((it) => !q || (it.label + ' ' + it.kw + ' ' + it.t).toLowerCase().includes(q))
    .map((it) => ({ label: it.label, hint: it.hint, icon: it.icon, action: () => applySlash(it.t, ctx) }))
  const list = pick(SLASH_ITEMS), more = pick(MORE_SLASH), dbs = pick(DB_SLASH)
  if (q) return withColorSlash(q, ctx, [...list, ...more, ...dbs])
  // When not filtering, split into sections: basic blocks · media · advanced blocks (table · columns · equation · button · synced…) · database
  const part = (set) => pick(SLASH_ITEMS.filter((it) => set.has(it.t)))
  return withColorSlash(q, ctx, [{ section: tt('Basic blocks') }, ...pick(SLASH_ITEMS.filter((it) => !SLASH_MEDIA.has(it.t) && !SLASH_ADV.has(it.t))),
    { section: tt('Media') }, ...part(SLASH_MEDIA), { section: tt('Advanced blocks') }, ...more, ...part(SLASH_ADV), { section: tt('Database') }, ...dbs])
}
function updateSlash() {
  const ctx = slash
  if (!ctx || !document.contains(ctx.el)) return closeMenu()
  const off = caretOffset(ctx.el), text = ctx.el.textContent
  if (off <= ctx.start || text[ctx.start] !== '/') return closeMenu()
  const q = text.slice(ctx.start + 1, off)
  if (q.length > 24) return closeMenu()
  const items = slashItems(q, ctx)
  ctx.miss = items.length ? 0 : ctx.miss + 1
  if (ctx.miss > 3) return closeMenu()
  fillMenu(items)
}
function applySlash(t, ctx) {
  const b = blockById(ctx.id), el = ctx.el
  if (!b || !document.contains(el)) return
  const end = Math.max(caretOffset(el), ctx.start + 1)
  rangeOf(el, ctx.start, end).deleteContents()
  const empty = !el.textContent.trim()
  if (t.startsWith('db-')) { createDbFromSlash(t.slice(3), b, el, empty); return }
  if (XTYPE_INIT[t]) { slashExtra(t, b, el, empty); return }
  if (t === 'link') { syncEditable(el); touched(); openLinkMenu(el, b.id, caretOffset(el), '', true); return }
  if (t === 'template') { commit(() => syncEditable(el), { render: false }); openTemplates({ mode: 'insert', blockId: b.id }); return }
  if (t === 'photo') { syncEditable(el); touched(); void scanPhoto(b.id); return }
  const more = MORE_SLASH.find((it) => it.t === t)
  if (more) { runSlashItem(more, b, el, empty); return }
  if (t === 'page') {
    const np = newPage(tt('New note'), S.pageId)
    commit(() => {
      syncEditable(el)
      const pages = S.doc.pages, desc = pageDescendants(S.pageId)
      pages.splice(pages.indexOf(desc.length ? desc[desc.length - 1] : curPage()) + 1, 0, np)
      if (empty) { convertBlock(b, 'page'); b.page = np.id } else insertAfter(b.id, newBlock('page', { page: np.id }))
    }, { render: false })
    go(np.id, { focusTitle: 'select' })
    return
  }
  let focusId = null
  commit(() => {
    syncEditable(el)
    if (t === 'divider') {
      if (empty) convertBlock(b, 'divider'); else insertAfter(b.id, newBlock('divider'))
      const dv = empty ? b : curPage().blocks[blockIndex(b.id) + 1]
      const np = insertAfter(dv.id, newBlock('p'))
      focusId = np.id
    } else if (empty) { convertBlock(b, t); focusId = b.id }
    else { const nb = insertAfter(b.id, convertBlock(newBlock('p'), t)); focusId = nb.id }
  })
  if (MEDIA_TYPES.has(t)) { openMediaDialog(focusId); return }
  if (t === 'image') pickImages((files) => files[0] && setImage(focusId, files[0]))
  else focusEditable(focusId, 'end')
}

