// ---- Comments -------------------------------------------------------------------
// Comments for solo memos. Stored as threads in page comments field (field absent when none — compatible with old documents).
//   comments: [{ id, block?, inline?, quote?, resolved?, items: [{ id, text, created, edited?, by? }] }]
//   · by: author (member id — people.js). Only on comments imported from other apps. This app writes none.
//   · No block: page discussion; block only: block comment.
//   · inline: partial-text comment: <span data-comment="thread id"> in text marks spot (data-resolved when resolved)
//     block follows block containing that mark.
// Thread deleted with vanished block or marked text (cmPrune, on every change). Undo reverts whole page, so comments return with it.
// Copied·pasted blocks do not carry comments; moving to another page carries them. Not in Markdown export.
function commentMark(el) {
  const v = el.getAttribute('data-comment')
  return v && /^[\w~.-]+$/.test(v) ? v : null
}
function normalizeComments(raw) {
  if (!Array.isArray(raw)) return null
  const seen = new Set(), out = []
  for (const t of raw) {
    if (!isObj(t) || !/^[\w~.-]+$/.test(str(t.id)) || seen.has(t.id)) continue
    const items = (Array.isArray(t.items) ? t.items : []).filter((c) => isObj(c) && str(c.text).trim()).map((c, i) => {
      const o = { ...c, id: str(c.id) || `${t.id}-${i}`, text: str(c.text), created: str(c.created) }
      if (str(c.edited)) o.edited = c.edited; else delete o.edited
      return o
    })
    if (!items.length) continue
    seen.add(t.id)
    const th = { ...t, items }
    if (str(t.block)) th.block = t.block; else delete th.block
    if (t.inline) th.inline = true; else delete th.inline
    if ('quote' in t) th.quote = str(t.quote)
    if (t.resolved) th.resolved = typeof t.resolved === 'string' ? t.resolved : true; else delete th.resolved
    out.push(th)
  }
  return out.length ? out : null
}
const cmKind = (t) => (t.inline ? 'inline' : t.block ? 'block' : 'page')
const cmFind = (page, tid) => (page && Array.isArray(page.comments) ? page.comments.find((t) => t.id === tid) : null) || null
function cmTime(iso) {
  const d = new Date(iso)
  return iso && !isNaN(d) ? d.toLocaleString(UI_LOCALE, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : ''
}
/** Anchor→block id (by thread id)        */
function cmMarks(page) {
  const map = new Map()
  for (const b of page.blocks) for (const s of blockHtmls(b)) {
    if (!s.includes('data-comment="')) continue
    for (const m of s.matchAll(/data-comment="([^"]+)"/g)) if (!map.has(m[1])) map.set(m[1], b.id)
  }
  return map
}
/** Live-spot threads only (block+anchor alive)    */
function cmThreads(page) {
  const list = page && Array.isArray(page.comments) ? page.comments : []
  if (!list.length) return []
  const ids = new Set(page.blocks.map((b) => b.id)), marks = cmMarks(page)
  return list.filter((t) => {
    if (!t.inline) return !t.block || ids.has(t.block)
    const at = marks.get(t.id)
    if (at) t.block = at
    return !!at
  })
}
/** Drop anchors from html(drop(id))     */
function cmEditMarks(html, fn) {
  if (typeof html !== 'string' || !html.includes('data-comment')) return html
  const d = INERT.createElement('div')
  d.innerHTML = html
  for (const s of d.querySelectorAll('span[data-comment]')) fn(s, s.getAttribute('data-comment'))
  return d.innerHTML
}
function cmUnmark(s) {
  if (s.hasAttribute('data-color')) { s.removeAttribute('data-comment'); s.removeAttribute('data-resolved') } else s.replaceWith(...s.childNodes)
}
const cmStripMarks = (html, drop = () => true) => cmEditMarks(html, (s, id) => { if (drop(id)) cmUnmark(s) })
function cmStripBlocks(list, drop) {
  for (const b of list) mapBlockHtml(b, (s) => (s.includes('data-comment') ? cmStripMarks(s, drop) : s))
}
function cmStripPage(p) { delete p.comments; cmStripBlocks(p.blocks || []) }
function cmStripPasted(r) { if (r && r.blocks) cmStripBlocks(r.blocks) }
/** Prune dead threads+anchors  */
function cmPrune(page) {
  if (!page || !Array.isArray(page.blocks)) return
  if ('comments' in page) {
    const live = cmThreads(page)
    if (live.length) { if (live.length !== page.comments.length) page.comments = live } else delete page.comments
  }
  const known = new Set((page.comments || []).map((t) => t.id))
  // Synced text=other-page spot text:anchor if thread exists
  // (Strip here erases orig anchor too)    
  let docKnown = null
  const anywhere = (id) => (docKnown || (docKnown = new Set(S.doc.pages.flatMap((q) => (Array.isArray(q.comments) ? q.comments.map((t) => t.id) : []))))).has(id)
  page.blocks.forEach((b, i) => {
    if (!blockHtmls(b).some((s) => s.includes('data-comment'))) return
    const shared = !!syncOwner(page.blocks, i)
    cmStripBlocks([b], (id) => !known.has(id) && !(shared && anywhere(id)))
  })
}
changeHooks.push(() => cmPrune(curPage()))
function cmMoveThreads(from, to, moved) {
  if (!Array.isArray(from.comments) || !from.comments.length) return
  const ids = new Set(moved.map((b) => b.id)), marks = cmMarks({ blocks: moved })
  const gone = from.comments.filter((t) => (t.inline ? marks.has(t.id) : !!t.block && ids.has(t.block)))
  if (!gone.length) return
  from.comments = from.comments.filter((t) => !gone.includes(t))
  if (!from.comments.length) delete from.comments
  to.comments = [...(Array.isArray(to.comments) ? to.comments : []), ...gone]
}
const cmSearchText = (p) => (Array.isArray(p.comments) ? ' ' + p.comments.flatMap((t) => t.items.map((c) => c.text)).join(' ') : '')
function cmCountHint() {
  const n = cmThreads(curPage()).filter((t) => !t.resolved).length
  return n ? tt('{n} open comments', { n }) : tt('Comments on this note')
}

// Model ops: all inside commit;page/thread re-found by id (undo-safe)
function cmAdd(page, target, text) {
  const t = { id: uid('cm'), ...target, items: [{ id: uid('ci'), text, created: nowIso() }] }
  if (!Array.isArray(page.comments)) page.comments = []
  page.comments.push(t)
  return t
}
function cmSetResolved(page, t, on) {
  if (on) t.resolved = nowIso(); else delete t.resolved
  if (!t.inline) return
  for (const b of page.blocks) mapBlockHtml(b, (x) => (x.includes(`data-comment="${t.id}"`) ? cmEditMarks(x, (s, id) => { if (id === t.id) s.toggleAttribute('data-resolved', !!on) }) : x))
}
function cmRemoveThread(page, t) {
  page.comments = page.comments.filter((x) => x !== t)
  if (!page.comments.length) delete page.comments
  if (t.inline) cmStripBlocks(page.blocks, (id) => id === t.id)
}
/** Edit thread fn(page,thread); 1 undo; redraw open popover        */
function cmDo(pageId, tid, fn) {
  const ok = () => { const p = pageById(pageId); return p && (!tid || cmFind(p, tid)) ? p : null }
  if (!ok()) return
  commit(() => { const p = ok(); fn(p, tid ? cmFind(p, tid) : null) })
  if (cmPopOpen()) rebuildPop()
}

// UI
//pop=popover state; editing=thread/comment edited, 
// compose: page id for Add-comment box (⋯ menu); focusNew: focus next draw  
const CM = { pop: null, editing: null, tab: 'open', compose: null, focusNew: false }
const cmPopOpen = () => !!pop && pop.cls.includes('cm-pop')
const cmBtn = (label, onclick, title, cls = '') => h('button', { class: 'cm-btn ' + cls, type: 'button', title, onmousedown: (e) => e.preventDefault(), onclick }, ico(label))
/** Comment box: Enter send, Shift+Enter newline; box input/undo stays here   */
function cmInput(value, ph, onEnter, onEsc) {
  const ta = h('textarea', { class: 'cm-input', rows: '1', placeholder: ph, spellcheck: 'false' })
  ta.value = value
  const grow = () => { ta.style.height = 'auto'; ta.style.height = Math.min(180, ta.scrollHeight + 2) + 'px' }
  ta.addEventListener('input', (e) => { e.stopPropagation(); grow() })
  ta.addEventListener('beforeinput', (e) => e.stopPropagation())
  ta.addEventListener('paste', (e) => e.stopPropagation())
  ta.addEventListener('focus', grow)
  ta.addEventListener('keydown', (e) => {
    if (e.isComposing || e.keyCode === 229) return
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); e.stopPropagation(); onEnter() }
    else if (e.key === 'Escape' && onEsc) { e.preventDefault(); e.stopPropagation(); onEsc() }
    else if ((e.ctrlKey || e.metaKey) && !e.altKey && ['z', 'y'].includes(e.key.toLowerCase())) e.stopPropagation()
  })
  return ta
}
function cmComposer(ph, onSubmit, icon = '') {
  const send = () => { const v = ta.value.trim(); if (!v) return; ta.value = ''; onSubmit(v) }
  const ta = cmInput('', ph, send, () => { if (cmPopOpen() && pop.el.contains(ta)) closePop(); else ta.blur() })
  return h('div', { class: 'cm-compose' + (icon ? ' has-ic' : '') }, icon ? h('span', { class: 'cm-ic' }, svgIcon(icon)) : null, ta, h('div', { class: 'cm-row' }, cmBtn(tt('Send'), send, 'Enter', 'primary')))
}
/** Model-same change: redraw popover+discussion    */
function cmRefresh() {
  if (cmPopOpen()) rebuildPop()
  const old = $('.cm-page', ui.page), p = curPage()
  if (!old || !p) return
  const fresh = cmRenderPageDiscussion(p, S.mode === 'edit')
  // Typed box kept (text+focus stay)    
  const oldC = old.querySelector(':scope > .cm-compose'), newC = fresh && fresh.querySelector(':scope > .cm-compose')
  if (oldC && newC) newC.replaceWith(oldC)
  if (fresh) old.replaceWith(fresh); else old.remove()
}
function cmItemEl(pageId, t, c, edit, first) {
  const key = t.id + '/' + c.id
  if (edit && CM.editing === key) {
    const save = () => {
      const v = ta.value.trim()
      CM.editing = null
      if (!v || v === c.text) return cmRefresh()
      cmDo(pageId, t.id, (p, th) => { const it = th.items.find((x) => x.id === c.id); if (it) { it.text = v; it.edited = nowIso() } })
    }
    const cancel = () => { CM.editing = null; cmRefresh() }
    const ta = cmInput(c.text, tt('Comment'), save, cancel)
    setTimeout(() => { if (document.contains(ta)) { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length) } }, 0)
    return h('div', { class: 'cm-item' }, ta, h('div', { class: 'cm-row' }, cmBtn(tt('Cancel'), cancel, 'Esc'), cmBtn(tt('Save'), save, 'Enter', 'primary')))
  }
  const acts = edit ? h('span', { class: 'cm-acts' },
    first && !t.resolved ? cmBtn(tt('✓ Resolve'), () => {
      const mine = CM.pop && CM.pop.tid === t.id
      cmDo(pageId, t.id, (p, th) => cmSetResolved(p, th, true))
      if (mine && cmPopOpen()) closePop()
    }, tt('Resolve and hide (you can reopen it from View comments)'), 'keep') : null,
    first && t.resolved ? cmBtn(tt('↺ Reopen'), () => cmDo(pageId, t.id, (p, th) => cmSetResolved(p, th, false)), null, 'keep') : null,
    cmBtn(tt('Edit'), () => { CM.editing = key; cmRefresh() }),
    cmBtn(tt('Delete'), () => cmDo(pageId, t.id, (p, th) => {
      th.items = th.items.filter((x) => x.id !== c.id)
      if (!th.items.length) cmRemoveThread(p, th)
    }), t.items.length === 1 ? tt('Delete comment and thread') : tt('Delete comment'), 'danger')) : null
  return h('div', { class: 'cm-item' },
    h('div', { class: 'cm-meta' }, c.by ? personChip(str(c.by), 'cm-by') : null, h('span', null, cmTime(c.created) + (c.edited ? ' · ' + tt('edited') : '')), acts),
    h('div', { class: 'cm-text' }, c.text))
}
function cmThreadEl(pageId, t, edit, { quote = true } = {}) {
  const box = h('div', { class: 'cm-thread' + (t.resolved ? ' resolved' : ''), dataset: { thread: t.id } })
  if (quote && t.inline && t.quote) box.append(h('div', { class: 'cm-quote' }, t.quote))
  t.items.forEach((c, i) => box.append(cmItemEl(pageId, t, c, edit, i === 0)))
  if (t.resolved) box.append(h('div', { class: 'cm-foot' }, ico(tt('✓ Resolved') + (typeof t.resolved === 'string' && cmTime(t.resolved) ? ' · ' + cmTime(t.resolved) : ''))))
  else if (edit) box.append(cmComposer(tt('Reply…'), (text) => cmDo(pageId, t.id, (p, th) => th.items.push({ id: uid('ci'), text, created: nowIso() }))))
  return box
}

// Discussion under title: threads shown; box only via⋯ Add comment
// Custom hides top comments: button gone (threads stay)   
const cmPageComposeOn = (p) => p.discussion !== 'off'
function cmRenderPageDiscussion(p, edit) {
  if (!edit && CM.compose === p.id) CM.compose = null
  const list = cmThreads(p).filter((t) => cmKind(t) === 'page' && !t.resolved)
  const compose = edit && CM.compose === p.id
  if (!list.length && !compose) return null
  // editable=false:empty drag starts no rubber-band (NO_RUBBER)    
  const box = h('div', { class: 'cm-page', contenteditable: 'false' })
  for (const t of list) { const el = cmThreadEl(p.id, t, edit); el.dataset.mo = 'cm:' + t.id; box.append(el) }
  if (compose) box.append(cmPageComposer(p.id))
  return box
}
function cmPageComposer(pageId) {
  const el = cmComposer(tt('Add a comment…'), (text) => { CM.compose = null; cmDo(pageId, null, (page) => cmAdd(page, {}, text)) }, 'message-square')
  el.dataset.mo = 'cm-new' // Motion: rise+slide-down     
  const ta = el.querySelector('.cm-input')
  // Focus-out empty folds (delayed: caret first)    
  ta.addEventListener('blur', () => setTimeout(() => {
    if (ta.isConnected && document.activeElement !== ta && !ta.value.trim() && CM.compose === pageId) cmClosePageCompose()
  }, 0))
  return el
}
/** ⋯ Add comment: open box under title+focus(else focus)  */
function cmOpenPageCompose(pageId) {
  const cur = ui.page.querySelector('.cm-page > .cm-compose .cm-input')
  if (CM.compose === pageId && cur) { cur.focus({ preventScroll: true }); return }
  CM.compose = pageId
  CM.focusNew = true // Focus box right after attach (pre-measure; slide incl send row)  
  try { renderPage() } finally { CM.focusNew = false }
}
/** After discussion attach          */
function cmAfterAppend(box) {
  if (!CM.focusNew) return
  CM.focusNew = false
  const ta = box.querySelector(':scope > .cm-compose .cm-input')
  if (ta) ta.focus({ preventScroll: true })
}
function cmClosePageCompose() {
  CM.compose = null
  const el = ui.page.querySelector('.cm-page > .cm-compose')
  if (!el) return
  const box = el.parentElement, rect = moOn() ? el.getBoundingClientRect() : null
  moPageShift(ui.page, () => { el.remove(); if (!box.children.length) box.remove() })
  if (rect && rect.height) moGhost(el, rect) // Box fades as copy; below slides up
}
// Block bubble: open count
function cmDecorateRow(el, b) {
  const p = curPage()
  if (!p || !Array.isArray(p.comments)) return
  let n = 0
  for (const t of p.comments) if (!t.inline && t.block === b.id && !t.resolved) n += t.items.length
  if (!n) return
  el.append(h('button', { class: 'cm-badge', type: 'button', tabindex: '-1', contenteditable: 'false', title: tt('{n} comments', { n }),
    onmousedown: (e) => e.preventDefault(), onclick: (e) => { e.stopPropagation(); cmOpenForBlock(b.id, e.currentTarget) } }, svgIcon('message-square'), h('span', null, String(n))))
}
// Thread popover st:{kind:block|inline,block,tid,start?,end?,quote?}; no tid=new                     
function cmOpenThreadPop(anchor, st, focus) {
  CM.pop = st
  CM.editing = null
  const opened = openPop(anchor, cmBuildPop, { cls: 'cm-pop', focus: focus && S.mode === 'edit' ? '.cm-compose .cm-input' : null,
    onClose: () => { if (CM.pop === st) CM.pop = null; cmClearPending() } })
  if (!opened && CM.pop === st) CM.pop = null
  return opened
}
function cmBuildPop() {
  const st = CM.pop, page = curPage(), edit = S.mode === 'edit'
  if (!st || !page) return null
  const live = cmThreads(page)
  const t = st.tid ? live.find((x) => x.id === st.tid) : st.kind === 'block' ? live.find((x) => cmKind(x) === 'block' && x.block === st.block && !x.resolved) : null
  if (t) { st.tid = t.id; return h('div', null, cmThreadEl(page.id, t, edit)) }
  if (st.tid || !edit || !blockById(st.block, page)) return null // Thread vanished     
  return h('div', null, st.quote ? h('div', { class: 'cm-quote' }, st.quote) : null, cmComposer(tt('Add a comment…'), (text) => cmSubmitNew(st, text)))
}
function cmSubmitNew(st, text) {
  const page = curPage()
  if (!page || !blockById(st.block, page)) return closePop()
  if (st.kind === 'inline') {
    const el = editableEl(st.key || st.block)
    if (!el || el.textContent.length < st.end) { closePop(); toast(tt("Couldn't find the text to comment on")); return }
    cmClearPending()
    commit(() => {
      const t = cmAdd(page, { block: st.block, inline: true, quote: st.quote }, text)
      cmWrapRange(el, st.start, st.end, t.id)
      syncEditable(el)
      st.tid = t.id
    })
  } else commit(() => { st.tid = cmAdd(page, { block: st.block }, text).id })
  if (cmPopOpen()) rebuildPop()
}
/** Wrap edit text [a,b) in anchor (per node; crosses format tags)   */
function cmWrapRange(el, a, b, id) {
  const r = rangeOf(el, a, b), parts = []
  for (const t of textNodes(el)) {
    if (!r.intersectsNode(t)) continue
    const s = t === r.startContainer ? r.startOffset : 0, e = t === r.endContainer ? r.endOffset : t.length
    if (e > s) parts.push([t, s, e])
  }
  for (const [t, s, e] of parts) {
    let mid = t
    if (e < mid.length) mid.splitText(e)
    if (s > 0) mid = mid.splitText(s)
    const w = document.createElement('span')
    w.setAttribute('data-comment', id)
    mid.replaceWith(w)
    w.append(mid)
  }
}
// Partial-comment draft: keep selection lit (Highlight API)  
function cmSetPending(el, a, b) {
  try { if (window.Highlight && CSS.highlights) CSS.highlights.set('cm-pending', new Highlight(rangeOf(el, a, b))) } catch { /* Skip   */ }
}
function cmClearPending() { try { if (window.CSS && CSS.highlights) CSS.highlights.delete('cm-pending') } catch { /* No */ } }
/** Block comment: open thread or new one    */
function cmOpenForBlock(bid, anchor) {
  if (!bid || !blockById(bid)) return
  const row = rowEl(bid)
  anchor = anchor || (row && (row.querySelector(':scope > .cm-badge') || row))
  if (anchor) cmOpenThreadPop(anchor, { kind: 'block', block: bid, tid: null }, true)
}
/** 💬:comment on sel, pre-send no doc change */
function cmStartInline() {
  const el = selectionEditable(), sel = getSelection()
  if (!el || !sel.rangeCount || sel.isCollapsed) return
  const key = el.dataset.edit, b = blockById(key.split(':')[0])
  if (!b || !(key === b.id ? isRich(b.type) : key.includes(':c:'))) return // Text blocks   
  const start = caretOffset(el, 'start'), end = caretOffset(el, 'end')
  if (end <= start) return
  const rect = sel.getRangeAt(0).getBoundingClientRect()
  const quote = sel.toString().replace(/\s+/g, ' ').trim().slice(0, 120)
  hideFmt()
  if (cmOpenThreadPop({ getBoundingClientRect: () => rect }, { kind: 'inline', block: b.id, key, start, end, quote, tid: null }, true)) cmSetPending(el, start, end)
}
/** Ctrl+Shift+M:sel else block comment     */
function cmShortcut(bid, el) {
  const b = blockById(bid)
  if (b && ((isRich(b.type) && el.dataset.edit === bid) || el.dataset.edit.startsWith(bid + ':c:')) && !getSelection().isCollapsed) cmStartInline()
  else cmOpenForBlock(bid)
}
/** Anchor click opens thread; caret/other untouched (false)  */
function cmClick(e) {
  let m = e.target.closest ? e.target.closest('.txt span[data-comment]') : null
  while (m && m.hasAttribute('data-resolved')) m = m.parentElement && m.parentElement.closest('.txt span[data-comment]')
  if (!m || e.target.closest('a[href]') || !getSelection().isCollapsed) return false
  const id = m.getAttribute('data-comment')
  const t = cmThreads(curPage()).find((x) => x.id === id && !x.resolved)
  if (t) cmOpenThreadPop(m, { kind: 'inline', block: t.block, tid: id }, false)
  return false
}
// Panel (More menu): page comments; spot click jumps      
function cmOpenPanel(anchor) {
  CM.pop = null
  CM.editing = null
  openPop(anchor, cmBuildPanel, { cls: 'cm-pop cm-panel' })
}
function cmWhere(page, t) {
  if (cmKind(t) === 'page') return tt('📄 Note discussion')
  const b = blockById(t.block, page)
  if (!t.inline) return '💬 ' + (b ? blockLabel(b) : tt('Block'))
  let cur = ''
  for (const x of page.blocks) for (const part of blockHtmls(x)) cmEditMarks(part, (s, id) => { if (id === t.id && !s.querySelector('span[data-comment="' + t.id + '"]')) cur += s.textContent })
  return '🖍 “' + (cur.replace(/\s+/g, ' ').trim().slice(0, 80) || t.quote || '') + '”'
}
function cmGoTo(t) {
  closePop()
  if (cmKind(t) !== 'page') { jumpToBlock(t.block); return }
  ui.scroller.scrollTop = 0
  const box = $('.cm-page', ui.page)
  if (box) { box.classList.remove('blk-flash'); void box.offsetWidth; box.classList.add('blk-flash'); setTimeout(() => box.classList.remove('blk-flash'), 1700) }
}
function cmBuildPanel() {
  const page = curPage(), edit = S.mode === 'edit'
  if (!page) return null
  const order = (t) => (t.block ? blockIndex(t.block, page) + 1 : 0)
  const all = cmThreads(page).slice().sort((a, b) => order(a) - order(b))
  const open = all.filter((t) => !t.resolved), done = all.filter((t) => t.resolved)
  const list = CM.tab === 'resolved' ? done : open
  const tab = (k, label, n) => h('button', { class: 'cm-tab' + (CM.tab === k ? ' on' : ''), type: 'button', onmousedown: (e) => e.preventDefault(),
    onclick: () => { CM.tab = k; CM.editing = null; rebuildPop() } }, `${label} ${n}`)
  return h('div', null,
    h('div', { class: 'cm-tabs' }, tab('open', tt('Open'), open.length), tab('resolved', tt('Resolved'), done.length)),
    list.length ? list.map((t) => h('div', { class: 'cm-entry' },
      h('button', { class: 'cm-where', type: 'button', title: tt('Go to location'), onclick: () => cmGoTo(t) }, cmWhere(page, t)),
      cmThreadEl(page.id, t, edit, { quote: false })))
      : h('div', { class: 'cm-empty' }, CM.tab === 'resolved' ? tt('No resolved comments') : tt('No open comments. Add one with “Comment” in the block menu (⋮⋮) or with Ctrl+Shift+M.')))
}

