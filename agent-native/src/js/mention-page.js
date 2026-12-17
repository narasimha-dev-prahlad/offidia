// ---- Page mentions ------------------------------------------------------------------
// A page link in text is <a href="#p/ID" data-page="ID">Title</a>. When drawn, show it with the current title·icon,
// and in edit mode handle it as one chunk (contenteditable=false). These attributes are removed by sanitization on save.
function decorateMentions(root, edit = S.mode === 'edit') {
  for (const a of root.querySelectorAll('a[data-page]')) {
    if (a.dataset.block) { decorateBlockMention(a, edit); continue }
    const p = pageById(a.dataset.page)
    if (p && a.textContent !== (p.title || tt('Untitled'))) a.textContent = p.title || tt('Untitled')
    a.classList.add('mention')
    a.classList.toggle('missing', !p)
    setMentionIcon(a, p)
    a.title = p ? tt('Go to note') : tt('Deleted note')
    if (edit) a.contentEditable = 'false'
  }
}
/** Mentions pasted from another document for pages not in this document remain as text */
function unwrapMissingMentions(html) {
  if (!str(html).includes('data-page')) return html
  const d = INERT.createElement('div')
  d.innerHTML = html
  for (const a of d.querySelectorAll('a[data-page]')) if (!pageById(a.getAttribute('data-page'))) a.replaceWith(a.textContent)
  return d.innerHTML
}
const pathHint = (p) => ancestors(p).map((q) => q.title || tt('Untitled')).join(' / ')
let linkCtx = null // { el, id, start, trig, len, miss, block }
/** trig: '[[' · '@' (in-text mention) · '' (block: /page link) */
function openLinkMenu(el, id, start, trig, block = false) {
  const ctx = { el, id, start, trig, len: trig.length, miss: 0, block }
  openMenu(caretRect() || el.getBoundingClientRect(), linkItems('', ctx), { keyboard: true, onClose: () => { if (linkCtx === ctx) linkCtx = null } })
  linkCtx = ctx
}
/** composingNow: while IME composing, do not count even if not found */
function updateLinkMenu(composingNow = false) {
  const ctx = linkCtx
  if (!ctx || !document.contains(ctx.el)) return closeMenu()
  const off = caretOffset(ctx.el), text = ctx.el.textContent
  if (off < ctx.start + ctx.len || text.slice(ctx.start, ctx.start + ctx.len) !== ctx.trig) return closeMenu()
  const q = text.slice(ctx.start + ctx.len, off)
  if (q.length > 40 || /\n/.test(q) || (ctx.trig === '@' && /^\s/.test(q))) return closeMenu()
  const items = linkItems(q, ctx)
  ctx.miss = items.some((it) => it.page || it.date || it.person) ? 0 : composingNow ? ctx.miss : ctx.miss + 1
  if (ctx.trig === '@' && ctx.miss > 2) return closeMenu() // @ in email·plain text
  fillMenu(items)
}
function linkItems(q, ctx) {
  const ql = q.trim().toLowerCase()
  const score = (p) => { const t = (p.title || tt('Untitled')).toLowerCase(); return !ql ? 0 : t === ql ? 3 : t.startsWith(ql) ? 2 : t.includes(ql) ? 1 : -1 }
  const tplEd = tplEditIds(), arch = archivedIds()
  const found = S.doc.pages.filter((p) => !p.tpl && !tplEd.has(p.id) && !arch.has(p.id)).map((p) => [p, score(p)]).filter(([, s]) => s >= 0)
    .sort((a, b) => b[1] - a[1] || str(b[0].updated || b[0].created).localeCompare(str(a[0].updated || a[0].created)))
    .slice(0, 8)
  const out = [{ section: ctx.block ? tt('Link to note block') : tt('Link to note') },
    ...found.map(([p]) => ({ page: p.id, label: p.title || tt('Untitled'), icon: pageIcon(p), hint: pathHint(p) || null, action: () => pickLink(ctx, p.id) }))]
  if (ctx.trig === '@') {
    const days = mentionDateItems(q, ctx)
    if (days.length) out.unshift({ section: tt('Date') }, ...days)
    const people = personLinkItems(q, ctx) // Document members
    if (people.length) out.unshift(...people)
  }
  if (ql) out.push({ section: tt('New') }, { label: tt('New note “{title}”', { title: q.trim() }), icon: '＋', hint: tt('Create inside this note and link to it'), action: () => pickLink(ctx, null, q.trim()) })
  return out
}
function addLinkedPage(np) {
  const pages = S.doc.pages, desc = pageDescendants(S.pageId)
  pages.splice(pages.indexOf(desc.length ? desc[desc.length - 1] : curPage()) + 1, 0, np)
  S.expanded.add(S.pageId)
  lsSet(expandKey(), [...S.expanded])
}
function pickLink(ctx, pageId, newTitle = '') {
  const el = ctx.el, b = blockById(ctx.id)
  if (!b || !document.contains(el)) return
  const end = Math.max(caretOffset(el), ctx.start + ctx.len)
  const np = pageId ? null : newPage(newTitle, S.pageId)
  const id = pageId || np.id
  if (ctx.block) { // Block itself as a page link
    rangeOf(el, ctx.start, end).deleteContents()
    const empty = !el.textContent.trim()
    commit(() => {
      if (np) addLinkedPage(np)
      syncEditable(el)
      if (empty) { convertBlock(b, 'page'); b.page = id } else insertAfter(b.id, newBlock('page', { page: id }))
    })
    return
  }
  domEdit(el, () => {
    if (np) addLinkedPage(np)
    const r = rangeOf(el, ctx.start, end)
    r.deleteContents()
    const a = document.createElement('a')
    a.setAttribute('href', '#p/' + id)
    a.setAttribute('data-page', id)
    a.textContent = (np || pageById(id)).title || tt('Untitled')
    const sp = document.createTextNode(' ') // Place for the caret behind the mention
    r.insertNode(sp)
    r.insertNode(a)
    decorateMentions(el)
    const c = document.createRange()
    c.setStart(sp, 1)
    c.collapse(true)
    getSelection().removeAllRanges()
    getSelection().addRange(c)
  })
  if (np) renderTree()
}


