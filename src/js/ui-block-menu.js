// ---- Block menu (when the ⋮⋮ handle is pressed) — applies to all selected blocks ---------------------------
function openBlockMenu(anchor) {
  const heads = selHeads()
  if (!heads.length) return
  const one = heads.length === 1 ? blockById(heads[0]) : null
  const rect = anchor.getBoundingClientRect()
  const turn = SLASH_ITEMS.filter((it) => TEXT_TYPES.has(it.t) || it.t === 'code')
    .map((it) => ({ label: it.label, icon: it.icon, action: () => { turnInto(selHeads(), it.t); focusSink() } }))
    .concat(TOGGLE_TURNS.map((it) => ({ label: it.label, icon: it.icon, action: () => { turnIntoToggleHeading(selHeads(), it.t); focusSink() } })))
  openMenu(rect, [
    heads.length > 1 && { section: tt('{n} blocks', { n: heads.length }) },
    { label: tt('Delete'), icon: '🗑', hint: 'Delete', danger: true, action: deleteSelection },
    { label: tt('Duplicate'), icon: '⧉', hint: 'Ctrl+D', action: duplicateSelection },
    { label: tt('Move up'), icon: '↑', hint: 'Ctrl+Shift+↑', action: () => moveSelection(-1) },
    { label: tt('Move down'), icon: '↓', hint: 'Ctrl+Shift+↓', action: () => moveSelection(1) },
    { label: tt('Color'), icon: '🎨', hint: tt('Text color · Background color'), action: () => openMenu(rect, colorItems((c) => setBlockColor(selHeads(), c)), { keyboard: true }) },
    { label: tt('Comment'), icon: '💬', hint: 'Ctrl+Shift+M', action: () => cmOpenForBlock(selHeads()[0]) },
    one && { label: tt('Set reminder'), icon: '🔔', hint: cleanRemind(one.remind)?.date ? dateLabel(one.remind.date) : (cleanRemind(one.remind)?.trigger ? (typeof remindTriggerLabel === 'function' ? remindTriggerLabel(cleanRemind(one.remind).trigger.pkg) : cleanRemind(one.remind).trigger.pkg) : ''), action: () => { const pid = S.pageId, bid = one.id; openRemindPop({ getBoundingClientRect: () => rect }, one.remind, (v) => commit(() => { const q = pageById(pid), blk = q && blockById(bid, q); if (!blk) return; if (v) blk.remind = v; else delete blk.remind })) } },
    { label: tt('Copy link to block'), icon: '🔗', action: copyBlockLink },
    { label: tt('Move to'), icon: '↪', hint: tt('To another note'), action: () => openMoveTo(rect) },
    { label: tt('Turn into note'), icon: '📄', hint: tt("Nested blocks become the note's content"), action: () => blocksToPage(selHeads()) },
    one && one.type === 'image' && { label: tt('Replace image'), icon: '🖼', action: () => pickImages((f) => f[0] && setImage(one.id, f[0])) },
    one && one.type === 'image' && !isRemote(one.src) && resolveSrc(one.src) && { label: tt('Extract text'), icon: '📝', action: () => { void scanExtractText(one.id) } },
    one && one.type === 'image' && isRemote(one.src) && { label: tt('Embed in file'), icon: '⬇', hint: tt('Store the external image in this file'), action: () => embedRemoteImages([one.src]) },
    ...imageMenuItems(one), ...codeMenuItems(one),
    ...mediaMenuItems(one),
    one && one.type === 'button' && { label: tt('Button settings'), icon: '⚙', hint: tt('Name · Icon · Actions'), action: () => openButtonConfig(one.id) },
    ...syncMenuItems(one, heads),
    ...(one ? blockMenuExtras(one) : []),
    { section: tt('Turn into') }, ...turn,
    pageTurnItem(selHeads),
  ].filter(Boolean), { keyboard: true })
}

// ---- Block links · move to another page · turn into a page ---------------------------------
// A block link extends a page link: #p/page id/b/block id. Opening it scrolls to that block and highlights it briefly.
// A block link (mention) in text is <a href="#p/P/b/B" data-page="P" data-block="B">Block Text</a>.
let pendingJump = null // { page, block }: block read from the hash, not yet visited
function blockLinkFromHash(raw) {
  const m = /^(.+)\/b\/(.+)$/.exec(raw)
  if (!m || !pageById(m[1])) return null
  pendingJump = { page: m[1], block: m[2] }
  return m[1]
}
function flushBlockJump(pageId) {
  const j = pendingJump
  pendingJump = null
  if (!j || j.page !== S.pageId) return
  // Strip the block part from the address: clicking the same link again fires hashchange. While a row is open in a window, the address stays on the previous page (syncPeek)
  if (pageId && !PEEK) setHash(pageId, true)
  jumpToBlock(j.block)
}
/** Scroll to a block on the current page and highlight it briefly. Expand it if inside a closed toggle (display state only). */
function jumpToBlock(id) {
  const p = curPage(), i = p ? blockIndex(id, p) : -1
  if (p && p.db) return false
  if (i < 0) { toast(tt("Couldn't find the linked block.")); return false }
  let ind = indentOf(p.blocks[i]), opened = false
  for (let j = i - 1; j >= 0 && ind > 0; j--) {
    const a = p.blocks[j]
    if (indentOf(a) >= ind) continue
    ind = indentOf(a)
    if (isToggle(a) && !a.open) { a.open = true; opened = true }
  }
  if (opened) renderBlocks()
  const row = rowEl(id)
  if (!row) return false
  row.scrollIntoView({ block: 'center' })
  row.classList.remove('blk-flash')
  void row.offsetWidth
  row.classList.add('blk-flash')
  setTimeout(() => row.classList.remove('blk-flash'), 1700)
  return true
}
const blockLinkUrl = (pageId, blockId) => location.href.split('#')[0] + '#p/' + encodeURIComponent(pageId) + '/b/' + encodeURIComponent(blockId)
function copyBlockLink() {
  const id = selHeads()[0]
  if (id) copyText(blockLinkUrl(S.pageId, id), tt('Copied link to block.'))
}
/** Sanitize: keep a block-link mention only when its attributes match the href. */
function blockLinkAttrs(a, href) {
  const m = /^#p\/(.+)\/b\/(.+)$/.exec(href)
  return m && a.getAttribute('data-page') === m[1] && a.getAttribute('data-block') === m[2] ? { page: m[1], block: m[2] } : null
}
function blockLabel(b) {
  const q = b.type === 'page' || b.type === 'database' ? pageById(b.page || b.db) : null
  const t = (q ? q.title || '' : blockPlain(b)).replace(/\s+/g, ' ').trim()
  return t.length > 60 ? t.slice(0, 60) + '…' : t || tt('Block')
}
function decorateBlockMention(a, edit) {
  const p = pageById(a.dataset.page), b = p ? blockById(a.dataset.block, p) : null
  if (b && a.textContent !== blockLabel(b)) a.textContent = blockLabel(b)
  a.classList.add('mention', 'blockref')
  a.classList.toggle('missing', !b)
  a.dataset.icon = b ? '↗' : '⚠️'
  a.title = b ? tt('Go to block in “{title}”', { title: p.title || tt('Untitled') }) : tt('Deleted block')
  if (edit) a.contentEditable = 'false'
}
/** Pasting a block link from this document into text makes it a block-link mention. True if handled. */
function pasteBlockLink(dt, el, b) {
  if (!isRich(b.type)) return false
  const m = /^(\S*?)#p\/(\S+)\/b\/(\S+)$/.exec(dt.getData('text/plain').trim())
  if (!m || (m[1] && m[1] !== location.href.split('#')[0])) return false
  let pid, bid
  try { pid = decodeURIComponent(m[2]); bid = decodeURIComponent(m[3]) } catch { return false }
  const p = pageById(pid), target = p ? blockById(bid, p) : null
  if (!target) return false
  const sel = getSelection()
  if (!sel.rangeCount) return false
  domEdit(el, () => {
    const r = sel.getRangeAt(0)
    r.deleteContents()
    const a = document.createElement('a')
    a.setAttribute('href', `#p/${pid}/b/${bid}`)
    a.setAttribute('data-page', pid)
    a.setAttribute('data-block', bid)
    a.textContent = blockLabel(target)
    const sp = document.createTextNode(' ') // place for the caret after the mention
    r.insertNode(sp)
    r.insertNode(a)
    decorateMentions(el)
    const c = document.createRange()
    c.setStart(sp, 1)
    c.collapse(true)
    sel.removeAllRanges()
    sel.addRange(c)
  })
  return true
}
/** After blocks move to another page: move attached sub-pages, inline databases, and comments along (called inside commit). */
function afterBlocksMoved(from, to, moved) {
  if (!from || !to || from === to) return
  for (const b of moved) {
    const c = pageById(b.type === 'page' ? b.page : b.type === 'database' && !Array.isArray(b.views) ? b.db : '') // a linked view does not take the original DB
    if (c && c.parent === from.id && c.id !== to.id && !pageDescendants(c.id).includes(to)) c.parent = to.id
  }
  cmMoveThreads(from, to, moved)
}
/** Block menu "Move": pick a page from search, moves the selected blocks (including sub-blocks) to the end of that page. */
function openMoveTo(rect) {
  const ids = selHeads()
  if (!ids.length || pageLocked()) return
  const input = h('input', { type: 'text', class: 'pq', placeholder: tt('Search for a note to move to'), spellcheck: 'false' })
  const listEl = h('div', { class: 'olist' })
  let found = [], active = 0
  const pick = (p) => {
    closePop()
    if (!p || !pageById(p.id)) return
    const blocks = curPage().blocks
    const ranges = ids.map((id) => blockIndex(id)).filter((i) => i >= 0).sort((a, b) => a - b).map((i) => [i, subtreeEnd(blocks, i)])
    if (ranges.length) moveBlocksToPage(ranges, p.id)
  }
  const paint = () => Array.from(listEl.children).forEach((el, i) => el.classList.toggle('active', i === active))
  const fill = () => {
    const q = input.value.trim().toLowerCase(), arch = archivedIds()
    found = S.doc.pages.filter((p) => p.id !== S.pageId && !p.db && !p.tpl && !arch.has(p.id) && !pageLocked(p) && (!q || (p.title || tt('Untitled')).toLowerCase().includes(q)))
      .sort((a, b) => str(b.updated || b.created).localeCompare(str(a.updated || a.created))).slice(0, 30)
    active = 0
    listEl.replaceChildren(...found.map((p, i) => h('div', { class: 'oi', onmousedown: (e) => e.preventDefault(), onclick: () => pick(p), onmousemove: () => { if (active !== i) { active = i; paint() } } },
      h('span', null, pageIcon(p)),
      h('span', { style: 'min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap' }, p.title || tt('Untitled'),
        pathHint(p) ? h('small', { style: 'color:var(--faint);margin-left:6px' }, pathHint(p)) : null))))
    if (!found.length) listEl.append(h('div', { class: 'pad', style: 'color:var(--faint)' }, tt('No notes to move to')))
    paint()
  }
  input.addEventListener('input', fill)
  input.addEventListener('keydown', (e) => {
    if (e.isComposing || e.keyCode === 229) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (!found.length) return
      active = (active + (e.key === 'ArrowDown' ? 1 : -1) + found.length) % found.length
      paint()
      listEl.children[active].scrollIntoView({ block: 'nearest' })
    } else if (e.key === 'Enter') { e.preventDefault(); pick(found[active]) }
  })
  fill()
  const body = h('div', null, h('div', { class: 'sec' }, tt('Move {n} blocks to', { n: ids.length })), input, listEl)
  openPop({ getBoundingClientRect: () => rect }, () => body, { focus: '.pq' })
}
/** Turn a block into a sub-page: the block's text becomes the title, sub-blocks become that page's body, and a sub-page block remains in the original spot. */
function blocksToPage(ids) {
  const page = curPage()
  if (!page || page.db || pageLocked(page)) return
  const blocks = page.blocks
  const heads = ids.map((id) => blockById(id)).filter((b) => b && (isRich(b.type) || b.type === 'code'))
  if (!heads.length) { toast(tt('Only blocks with text can be turned into notes.')); return }
  BS.ids = []
  commit(() => {
    for (const b of heads) {
      const i = blocks.indexOf(b), ind = indentOf(b)
      const kids = blocks.splice(i + 1, subtreeEnd(blocks, i) - i - 1)
      for (const k of kids) setIndent(k, indentOf(k) - ind - 1)
      const np = newPage(blockTitleText(b), page.id)
      if (kids.length) np.blocks = kids
      addLinkedPage(np)
      convertBlock(b, 'page')
      b.page = np.id
      afterBlocksMoved(page, np, kids)
    }
  })
  selectBlocks(heads.map((b) => b.id).filter((id) => rowEl(id)), { scroll: false }) // the block with the caret disappears, so select the changed blocks
  toast(heads.length > 1 ? tt('Turned {n} blocks into notes.', { n: heads.length }) : tt('Turned the block into a note.'))
}
/** Title when a block becomes a page (or DB row): a text block uses its text, code uses the first line */
const blockTitleText = (b) => (b.type === 'code' ? (b.text || '').split('\n')[0] : htmlToText(b.html || '')).replace(/\s+/g, ' ').trim()
const pageTurnItem = (getIds) => ({ label: tt('Note', null, 'turn'), icon: '📄', action: () => blocksToPage(getIds()) })

