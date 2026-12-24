// ---- Page ----------------------------------------------------------------
function renderPage() {
  const mo = moPageBefore(ui.page) // Motion: previous positions of blocks, rows, head elements
  const head = headBefore()
  renderPageBody()
  // Attach a key so the box directly below the page (block group, properties, full-page DB, etc.) also slides as one mass.
  // The head (.page-head) and comments (.cm-page) move their inner elements separately, so do not attach it to the box itself.
  for (const el of ui.page.children) if (!el.dataset.mo && !el.matches('.page-head, .cm-page')) el.dataset.mo = 'x:' + (el.classList[0] || el.tagName)
  moPageAfter(ui.page, mo) // On the same page, remaining ones slide and new ones rise
  headIconAfter(head)
}
// Head animation: on the same page, a new/changed icon pops up, and removing it shrinks a copy away.
const HEAD_SEEN = new WeakMap() // Page box → last drawn { doc, id, icon } (no animation after reloading the document)
function headBefore() {
  const old = ui.page.querySelector(':scope > .page-head'), el = old && old.querySelector(':scope > .page-icon')
  return { seen: HEAD_SEEN.get(ui.page), el, rect: el && moOn() ? el.getBoundingClientRect() : null }
}
function headIconAfter(before) {
  const p = curPage()
  if (!p) return
  HEAD_SEEN.set(ui.page, { doc: S.doc, id: p.id, icon: p.icon || '' })
  const was = before.seen
  if (!was || was.doc !== S.doc || was.id !== p.id || was.icon === (p.icon || '') || !moOn()) return
  const el = ui.page.querySelector(':scope > .page-head > .page-icon')
  if (el) moAnim(el, [{ scale: was.icon ? 0.7 : 0.4 }, { scale: 1 }], { duration: MO_TICK.ms, easing: MO_TICK.easing })
  else if (before.el && before.rect && before.rect.width) moGhost(before.el, before.rect)
}
function renderPageBody() {
  const p = curPage(), edit = S.mode === 'edit' && !pageLocked(p)
  mediaStash(ui.page)
  ui.page.textContent = ''
  ui.page.classList.toggle('db-page', !!p.db)
  if (pageHeadExtras(p)) return
  if (CM.compose && CM.compose !== p.id) CM.compose = null
  // Head: icon, title, modified time, backlinks. Opening icon/cover/comments/reminder/backlinks lives in the ⋯ menu (pageToolItems).
  const head = h('div', { class: 'page-head' })
  const pickIcon = (anchor) => openEmojiPicker(anchor, (em) => commit(() => { p.icon = em }), { onRemove: p.icon ? () => commit(() => { p.icon = '' }) : null })
  if (p.icon) head.append(h('div', { class: 'page-icon', dataset: { mo: 'icon' }, title: edit ? tt('Change icon') : null, onclick: edit ? (e) => pickIcon(e.currentTarget) : null }, iconNode(p.icon)))
  ui.page.append(head)
  applyPageLook(p, edit)
  const title = h('h1', { class: 'page-title', dataset: { mo: 'title' }, 'data-edit': 'title', 'data-ph': tt('Untitled'), spellcheck: 'false' })
  title.textContent = p.title
  if (edit) title.contentEditable = 'plaintext-only'
  head.append(title)
  if (p.updated && !p.db) { const ed = pageEditor(p); head.append(h('div', { class: 'page-meta', dataset: { mo: 'meta' } }, tt('Last edited {time}', { time: new Date(p.updated).toLocaleString(UI_LOCALE) }), ed ? [' · ', personChip(ed, 'sm')] : null)) }
  const backlinks = renderBacklinks(p)
  if (backlinks) head.append(backlinks)
  const discussion = cmRenderPageDiscussion(p, edit)
  if (discussion) { ui.page.append(discussion); cmAfterAppend(discussion) }
  ui.blocks = h('div', { class: 'blocks' })
  if (p.db) { // Full-page database: a view instead of blocks
    ui.page.append(renderDb(p, { full: true }))
    ui.blocks.hidden = true
    ui.page.append(ui.blocks)
    hideGutter()
    return
  }
  if (p.folder) { // Pure container: child list instead of blocks
    ui.page.append(folderContents(p, edit))
    ui.blocks.hidden = true
    ui.page.append(ui.blocks)
    hideGutter()
    return
  }
  const owner = isRowPage(p) ? dbPageOf(p.parent) : null
  if (owner && p.tpl) ui.page.append(templateBanner(p, owner))
  if (owner) ui.page.append(renderRowProps(p, owner, edit))
  ui.page.append(ui.blocks)
  renderBlocks()
  if (owner) appendTemplateHint(p, owner, edit)
  if (!p.db) { const sub = subNotesSection(p); if (sub) ui.page.append(sub) }
  renderTplHint(p, edit)
}
const folderKids = (p) => S.doc.pages.filter((q) => q.parent === p.id && !dbPageOf(q.parent) && !q.archived && !(q.tplEdit && tplById(q.tplEdit))) // Tree children (no DB rows · archived · template-editing pages)
const childCounts = () => { const m = new Map(); for (const q of S.doc.pages) if (q.parent && !dbPageOf(q.parent) && !q.archived && !(q.tplEdit && tplById(q.tplEdit))) m.set(q.parent, (m.get(q.parent) || 0) + 1); return m } // Tree-filtered direct-child counts in one pass
function childRow(c, counts) {
  const n = counts.get(c.id) || 0
  return h('div', { class: 'tnode', dataset: { id: c.id }, onclick: () => go(c.id) },
    h('span', { class: 'tw' }),
    h('span', { class: c.icon ? 'ti' : 'ti default-icon' }, pageIcon(c)),
    h('span', { class: 'tt' }, c.title || tt('Untitled')),
    n ? h('span', { class: 'tn-count' }, String(n)) : null,
    h('span', { class: 'ta' }, h('button', { title: tt('Note menu'), onclick: (e) => { e.stopPropagation(); openPageMenu(c.id, e.currentTarget) } }, svgIcon('ellipsis'))))
}
/** Folder body: its child list instead of blocks (pure container). Create buttons only in edit mode. */
function folderContents(p, edit) {
  const box = h('div', { class: 'folder-kids' })
  const kids = folderKids(p), counts = childCounts()
  if (kids.length) box.append(...kids.map((c) => childRow(c, counts)))
  else box.append(h('div', { class: 'folder-empty' }, tt('No notes yet')))
  if (edit) {
    const newDb = () => { const pages = createDbPages(p.id, 'table', tt('New database')); commit(() => S.doc.pages.push(...pages), { render: false }); go(pages[0].id, { focusTitle: 'select' }) }
    box.append(h('div', { class: 'folder-new' },
      h('button', { type: 'button', class: 'folder-new-btn', onclick: () => addPage(p.id) }, svgIcon('file-text'), ' ', tt('New note')),
      h('button', { type: 'button', class: 'folder-new-btn', onclick: () => addPage(p.id, { folder: true }) }, svgIcon('folder'), ' ', tt('New folder')),
      h('button', { type: 'button', class: 'folder-new-btn', onclick: newDb }, svgIcon('table'), ' ', tt('New database'))))
  }
  return box
}
/** Derived sub-notes list for a normal page: direct children not already linked by a page/database block on it. */
function subNotesSection(p) {
  const held = new Set()
  for (const b of p.blocks) { if (b.type === 'page') held.add(b.page); else if (b.type === 'database' && !Array.isArray(b.views)) held.add(b.db) }
  const kids = folderKids(p).filter((c) => !held.has(c.id))
  if (!kids.length) return null
  const box = h('div', { class: 'sub-notes' })
  box.append(h('div', { class: 'sub-notes-head' }, tt('{n} sub-notes', { n: kids.length })))
  const counts = childCounts()
  box.append(...kids.map((c) => childRow(c, counts)))
  return box
}
/** ⋯ menu items: add icon, add cover, add comment, page reminder, backlinks (instead of a button row above the title).
 *  If an icon exists, remove it via the picker's 'Remove'. anchor is the ⋯ button that opened the menu (a row element disappears when the menu closes). */
function pageToolItems(p, edit, anchor) {
  if (!p) return []
  let arCaret = null // Capture before the menu steals focus; scrubbed at insert time
  try { arCaret = captureCaret() } catch { /* No caret (touch/view): insert at page end */ }
  return [
    !p.folder && !dbPageOf(p.id) && !isRowPage(p) && !pageLocked(p) && { label: tt('Record audio'), icon: 'mic', action: async () => { if (S.mode !== 'edit') await enterEdit(); openAudioRecorder(arCaret && arCaret.key !== 'title' ? arCaret.key.split(':')[0] : '') } },
    edit && !p.icon && { label: tt('Add icon'), icon: 'smile-plus', action: () => openEmojiPicker(anchor, (em) => commit(() => { const q = pageById(p.id); if (q) q.icon = em })) },
    edit && !p.cover && { label: tt('Add cover'), icon: 'image', action: () => commit(() => { const q = pageById(p.id); if (q) q.cover = randomCover() }) },
    edit && cmPageComposeOn(p) && { label: tt('Add comment'), icon: 'message-square', action: () => cmOpenPageCompose(p.id) },
    !p.folder && pageRemindItem(p, edit, anchor),
    blToolItem(p),
    sideNarrow() && { label: isFav(p) ? tt('Remove from favorites') : tt('Add to favorites'), icon: isFav(p) ? '★' : '☆', action: () => toggleFav(p.id) }, // Narrow: topbar icon buttons live in the ⋯ menu instead (responsive-print.css hides them)
    sideNarrow() && { label: tt('Inbox'), icon: 'bell', hint: ui.remindBadge && !ui.remindBadge.hidden ? ui.remindBadge.textContent : '', action: () => openReminderList(anchor) },
    sideNarrow() && { label: tt('Assistant'), icon: 'sparkles', action: () => { aiChatToggle(); aiChatSync() } },
  ].filter(Boolean)
}

function renderBlocks() {
  const p = curPage(), edit = S.mode === 'edit' && !pageLocked(p)
  const live = !(PEEK && p.id === PEEK.hostId) && !pageLocked(p) // Main page surface (view mode included, peek pane included): todo checkboxes tick here; peek host/previews pass no live flag
  const mo = moBlocksBefore(ui.blocks) // Motion: positions before drawing
  mediaStash(ui.blocks)
  ui.blocks.textContent = ''
  if (edit && !p.blocks.length) p.blocks.push(newBlock('p'))
  renderRange(ui.blocks, p.blocks, 0, p.blocks.length, 0, edit, live)
  decorateGroups()
  paintBlockSel()
  hideGutter()
  moBlocksAfter(ui.blocks, mo) // Motion: surviving blocks slide, new blocks rise in
}
/** Draw blocks[i, end) inside box. base: the indentation corresponding to this box's far left (non-zero inside multi-column columns).
 *  Draw synced-block content at the same depth as its head block (like Notion, surrounding text/lines align. In the model it is the head's child). */
function renderRange(box, blocks, i, end, base, edit, live = false) {
  let hideBelow = -1 // Indentation of a closed toggle. Deeper blocks are hidden.
  let syncAt = -1 // Indentation of the open synced head block
  const counters = []
  while (i < end) {
    const b = blocks[i], ind = indentOf(b)
    if (syncAt >= 0 && ind <= syncAt) { counters.length = Math.min(counters.length, Math.max(0, syncAt - base)); syncAt = -1 }
    const vis = Math.max(0, ind - base - (syncAt >= 0 ? 1 : 0))
    if (hideBelow >= 0) { if (ind > hideBelow) { i++; continue } hideBelow = -1 }
    counters.length = vis + 1
    counters[vis] = b.type === 'number' ? (counters[vis] || 0) + 1 : 0
    const el = renderBlock(b, counters[vis], edit, vis, live)
    box.append(el)
    const def = BLOCK_DEFS[b.type]
    if (def && def.container) { // Blocks that lay out their own children (multi-column)
      const stop = Math.min(end, subtreeEnd(blocks, i))
      def.renderKids(b, el, blocks, i + 1, stop, edit, live)
      i = stop
      continue
    }
    if (isToggle(b) && !b.open) hideBelow = ind
    if (tplHidden(b, edit)) hideBelow = ind
    if (b.type === 'synced') syncAt = ind
    i++
  }
}
/** Indentation inside a box: inside a multi-column column, count from that column (editing rules use this value too). */
function visIndentOf(b, blocks = curPage().blocks) {
  return boxIndentOf(b, blocks, false)
}
/** On-screen indentation: visIndentOf indents one level less inside a synced block (same rule as renderRange). */
function drawIndentOf(b, blocks = curPage().blocks) {
  return boxIndentOf(b, blocks, true)
}
function boxIndentOf(b, blocks, draw) {
  let ind = indentOf(b), shift = 0
  const all = ind
  for (let j = blocks.indexOf(b) - 1; j >= 0 && ind > 0; j--) {
    const x = blocks[j], ix = indentOf(x)
    if (ix >= ind) continue
    if (x.type === 'column') return all - ix - 1 - shift
    if (draw && x.type === 'synced') shift++
    ind = ix
  }
  return all - shift
}

const roman = (n) => [[10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']].reduce((s, [v, r]) => { while (n >= v) { s += r; n -= v } return s }, '')
const numLabel = (n, ind) => (ind % 3 === 1 ? String.fromCharCode(96 + ((n - 1) % 26) + 1) : ind % 3 === 2 ? roman(n) : n) + '.'
let EXTRA_ASSETS = null // Import preview: assets not yet in the document (key → data)
const assetData = (key) => S.doc.assets[key] || (EXTRA_ASSETS && EXTRA_ASSETS[key]) || MONGO.assetUrls[key] || ''
function resolveSrc(src) {
  if (!src) return ''
  if (src.startsWith('asset:')) return assetData(src.slice(6))
  return src
}

function renderBlock(b, num, edit, vis, live = false) {
  const ind = vis == null ? drawIndentOf(b) : vis
  const el = h('div', { class: 'blk', dataset: { id: b.id, type: b.type }, style: `--indent:${ind}` })
  if (b.color) {
    const bg = b.color.endsWith('_bg'), name = bg ? b.color.slice(0, -3) : b.color
    if (bg) { el.dataset.bg = name; el.style.setProperty('--bgc', `var(--b-${name})`) }
    else { el.dataset.fg = name; el.style.setProperty('--tc', `var(--t-${name})`) }
  }
  const text =(html, key, ph, tag = 'div') => {
    const t = h(tag, { class: 'txt', 'data-edit': key, 'data-ph': ph || '' })
    t.innerHTML = html || ''
    if (edit) t.contentEditable = 'true'
    if (html && html.includes('data-page')) decorateMentions(t, edit)
    if (html && html.includes('data-tex')) decorateMath(t, edit)
    if (html && html.includes('data-date')) decorateDates(t, edit)
    if (html && html.includes('data-person')) decoratePeople(t, edit)
    return t
  }
  switch (b.type) {
    case 'bullet':
      el.append(h('div', { class: 'marker' }, ['•', '◦', '▪'][ind % 3]), text(b.html, b.id, PH.bullet)); break
    case 'number':
      el.append(h('div', { class: 'marker' }, numLabel(num || 1, ind)), text(b.html, b.id, PH.number)); break
    case 'todo': {
      const tick = edit || live // View mode on the main page still ticks (no mode switch for a tap); locked/preview renders pass neither flag
      const cb = h('input', { type: 'checkbox', disabled: !tick, 'aria-label': tt('Done') })
      cb.checked = !!b.checked
      cb.addEventListener('change', () => {
        if (!tick || pageLocked()) { cb.checked = !!b.checked; return }
        const wasFocus = document.activeElement === cb
        commit(() => { if (cb.checked) b.checked = true; else delete b.checked }, { label: cb.checked ? tt('Tick to-do') : tt('Untick to-do') })
        if (wasFocus) document.querySelector(`.blk[data-id="${CSS.escape(b.id)}"] > .marker input`)?.focus({ preventScroll: true })
      })
      el.append(h('div', { class: 'marker' }, cb), text(b.html, b.id, PH.todo))
      const badge = todoRemindBadge(b, edit); if (badge) el.append(badge)
      if (b.checked) el.classList.add('done')
      break
    }
    case 'toggle':
      el.append(h('div', { class: 'marker', title: tt('Expand/collapse'), onclick: () => toggleOpen(b.id) }, svgIcon('play', 'tri')), text(b.html, b.id, PH.toggle))
      if (b.open) el.classList.add('open')
      break
    case 'callout':
      el.append(h('div', { class: 'body' },
        h('div', { class: 'c-icon', onclick: edit ? (e) => openEmojiPicker(e.currentTarget, (em) => commit(() => { b.icon = em })) : null }, iconNode(b.icon || '💡')),
        text(b.html, b.id, PH.callout)))
      break
    case 'code': {
      const t = h('div', { class: 'txt', 'data-edit': b.id, spellcheck: 'false' })
      t.innerHTML = hlHtml(b.text || '', b.lang)
      if (edit) t.contentEditable = 'plaintext-only'
      el.append(h('div', { class: 'body' },
        h('button', { class: 'lang', tabindex: '-1', onclick: edit ? (e) => openLangMenu(b.id, e.currentTarget) : null }, b.lang || 'plain text'), t))
      codeExtras(el, b, edit, text)
      if (isMermaid(b)) mermaidAttach(el, b, edit)
      break
    }
    case 'button': buttonRender(el, b, edit); break
    case 'synced': syncRender(el, b, edit); break
    case 'divider':
      el.append(h('div', { class: 'body' }, h('hr'))); break
    case 'image': {
      const src = resolveSrc(b.src)
      if (!src) {
        if (edit) el.append(h('div', { class: 'body add-hint', style: 'background:var(--callout);border-radius:6px;padding:14px;cursor:pointer',
          onclick: (e) => { if (!(e.target.closest && e.target.closest('.scan-hint-btn'))) pickImages((files) => files[0] && setImage(b.id, files[0])) } },
          ico(tt('🖼 Add an image — click to choose a file')),
          h('button', { type: 'button', class: 'scan-hint-btn', onclick: () => { void scanPhoto(b.id) } }, tt('Take photo'))))
        break
      }
      const img = h('img', { src, alt: htmlToText(b.caption), loading: 'lazy', referrerpolicy: 'no-referrer' })
      const fig = h('figure', null, img)
      if (isRemote(b.src)) {
        // Image from another site: not stored in this file. It disappears if the original is gone or expires.
        img.addEventListener('error', () => img.replaceWith(h('div', { class: 'img-missing' }, tt("🖼 Couldn't load image"), h('small', null, b.src))))
        if (edit) fig.append(h('div', { class: 'img-remote' }, h('span', null, isSignedUrl(b.src) ? tt('⏳ Temporary image URL — it will expire soon and stop showing. Copy and paste the original image, or choose a file') : tt('🔗 Linked image — not stored in this file')),
          h('button', { onclick: () => embedRemoteImages([b.src]) }, tt('Embed in file')),
          h('button', { onclick: () => pickImages((f) => f[0] && setImage(b.id, f[0])) }, tt('Choose file'))))
      }
      if (edit || b.caption) fig.append(text(b.caption, b.id + ':caption', tt('Caption'), 'figcaption'))
      imageExtras(el, fig, img, b, edit)
      el.append(fig)
      break
    }
    case 'bookmark': case 'video': case 'audio': case 'file': case 'pdf': case 'embed': renderMedia(el, b, edit, text); break
    case 'database': {
      const d = blockDb(b)
      el.append(h('div', { class: 'body' }, d ? renderDb(d, { inline: true, lk: linkedKey(b) }) : h('div', { class: 'db-missing' }, Array.isArray(b.views) ? tt("⚠️ The source database was deleted, so this linked view can't be shown. Delete this block, or undo to bring the source back.") : tt('⚠️ Deleted database'))))
      break
    }
    case 'page': {
      const target = pageById(b.page)
      el.append(h('div', { class: 'body' }, h('a', { class: 'plink', href: '#p/' + b.page },
        h('span', null, target ? pageIcon(target) : '⚠️'),
        h('span', null, target ? target.title || tt('Untitled') : isTrashed(b.page) ? tt('Deleted note — {title} (in trash)', { title: titleOf(trashedPage(b.page)) }) : tt('Deleted note')))))
      break
    }
    default: {
      const def = BLOCK_DEFS[b.type]
      if (def && def.render) { def.render(b, el, { edit, text }); break }
      if (isToggle(b)) { // Toggle title
        el.dataset.toggle = ''
        el.append(h('div', { class: 'marker', title: tt('Expand/collapse'), onclick: () => toggleOpen(b.id) }, svgIcon('play', 'tri')))
        if (b.open) el.classList.add('open')
      }
      el.append(text(b.html, b.id, PH[b.type] || ''))
    }
  }
  if (b.type !== 'todo') { const badge = todoRemindBadge(b, edit); if (badge) el.append(badge) } // Any-block reminder badge (todo appends its own above)
  cmDecorateRow(el, b)
  return el
}

function toggleOpen(id) {
  const b = blockById(id)
  if (!b) return
  if (pageLocked()) { if (b.open) delete b.open; else b.open = true; renderBlocks(); return } // Locked page: view state only
  if (S.mode === 'edit') commit(() => { if (b.open) delete b.open; else b.open = true }, { focus: [id, 'end'] })
  else { if (b.open) delete b.open; else b.open = true; renderBlocks() } // View mode: view state only
}

