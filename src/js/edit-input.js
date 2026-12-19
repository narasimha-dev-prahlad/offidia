// ---- Input -> model ---------------------------------------------------------------
function readCodeText(el) {
  let out = ''
  const walk = (n) => {
    for (const c of n.childNodes) {
      if (c.nodeType === 3) out += c.data
      else if (c.nodeName === 'BR') out += '\n'
      else { if (/^(DIV|P)$/.test(c.nodeName) && out && !out.endsWith('\n')) out += '\n'; walk(c) }
    }
  }
  walk(el)
  if (el.lastChild && el.lastChild.nodeName === 'BR' && out.endsWith('\n')) out = out.slice(0, -1) // <br> marking the last empty line (one stuck alone after text still shows no line on screen)
  return out
}
/** Editing area DOM -> model. Also called after changing the DOM without an input event (formatting etc.). */
function syncEditable(el) {
  const key = el.dataset.edit
  if (key === 'title') { curPage().title = el.textContent.replace(/\n/g, ' '); renderTree(); renderCrumbs(); updateDocTitle(); return }
  const [id, part] = key.split(':')
  const b = blockById(id)
  if (!b) return
  if (part === 'caption') { b.caption = sanitizeInline(el.innerHTML); if (b.type === 'code' && !b.caption) delete b.caption; return } // An empty code caption leaves no field (same as normalization on read)
  if (part && (BLOCK_DEFS[b.type] || {}).sync) { BLOCK_DEFS[b.type].sync(b, key, el); return } // An editing area inside a block, like a table cell
  if (b.type === 'code') { b.text = readCodeText(el); return }
  if (el.innerHTML === '<br>') el.innerHTML = ''
  b.html = sanitizeInline(el.innerHTML)
}
function onInput(e) {
  if (S.mode !== 'edit' || suppressInput) return
  if (pageLocked()) return
  const el = editableOf(e.target)
  if (!el) return
  if ((e.inputType === 'deleteContentBackward' || e.inputType === 'deleteWordBackward') && !menu && preInput && preInput.key === el.dataset.edit && preInput.offset === 0 && !el.textContent) {
    const key = el.dataset.edit
    if (key && key !== 'title' && !key.includes(':')) {
      const b0 = blockById(key)
      if (b0 && onBackspace(e, el, b0)) { preInput = null; return }
    }
  }
  const fmt = /^format/.test(e.inputType || '') // Formatting operations like Ctrl+B are undone separately, not mixed into the typing batch
  if (fmt) endRun()
  beginRun(el.dataset.edit) // The undo point is before this input entered the model
  syncEditable(el)
  noteInput(el.dataset.edit)
  if (fmt) endRun()
  if (el.querySelector('span[data-tex]:not(.imath)')) decorateMath(el) // Draw a formula pasted as text
  if (slash) { updateSlash(); return }
  if (linkCtx) { updateLinkMenu(e.isComposing); return }
  if (emojiCtx && updateEmojiMenu(e.isComposing)) return
  if (e.isComposing) return
  dropZwsp()
  const b = blockById(el.dataset.edit)
  if (!b) { // Editing areas inside blocks (table cells) and captions: only inline formatting while typing (`code` **bold** $$formula$$ ...)
    if (!(el.dataset.edit.includes(':c:') || el.dataset.edit.endsWith(':caption')) || e.inputType !== 'insertText') return
    const tb = blockById(el.dataset.edit.split(':')[0])
    if (!tb) return
    if (inputAssist(e, el, tb, true)) return // Auto-replace . :emoji:
    if (/^[`*~$]$/.test(e.data || '')) { inlineShortcut(el); return }
    if (e.data === '[' || e.data === '@') { // Page mentions and date chips inside a cell
      const off = caretOffset(el), text = el.textContent
      if (e.data === '[' && text.slice(off - 2, off) === '[[') openLinkMenu(el, tb.id, off - 2, '[[')
      else if (e.data === '@' && (off === 1 || /\s/.test(text[off - 2] || ''))) openLinkMenu(el, tb.id, off - 1, '@')
    }
    return
  }
  if (b.type === 'code') { if (!composing) highlightLive(el, b); return }
  if (markdownShortcut(b, el)) return
  if (inputAssist(e, el, b)) return
  if (e.inputType === 'insertText' && /^[`*~$]$/.test(e.data || '') && isRich(b.type)) { inlineShortcut(el); return }
  if (e.inputType === 'insertText' && e.data === '/' && isRich(b.type)) {
    const off = caretOffset(el), before = el.textContent[off - 2]
    if (off === 1 || /\s/.test(before || '')) openSlash(el, b.id, off - 1)
  }
  // [[ or @ (at line start or after whitespace) -> page link
  if (e.inputType === 'insertText' && isRich(b.type) && (e.data === '[' || e.data === '@')) {
    const off = caretOffset(el), text = el.textContent
    if (e.data === '[' && text.slice(off - 2, off) === '[[') openLinkMenu(el, b.id, off - 2, '[[')
    else if (e.data === '@' && (off === 1 || /\s/.test(text[off - 2] || ''))) openLinkMenu(el, b.id, off - 1, '@')
  }
}

// ---- Markdown shortcuts (at line start) -------------------------------------------------
const MD_RULES = [
  [/^#\s/, 'h1'], [/^##\s/, 'h2'], [/^###\s/, 'h3'], [/^[-*+]\s/, 'bullet'], [/^\d+[.)]\s/, 'number'],
  [/^\[\s?\]\s/, 'todo'], [/^\[[xX]\]\s/, 'todo', { checked: true }], [/^>>\s/, 'toggle'], [/^>\s/, 'quote'],
  [/^"\s/, 'quote'], [/^```$/, 'code'], [/^(---|\*\*\*)$/, 'divider'],
]
function markdownShortcut(b, el) {
  if (b.type !== 'p') return false
  const text = el.textContent.replace(/ /g, ' ')
  const off = caretOffset(el)
  for (const [re, type, extra] of MD_RULES) {
    const m = text.match(re)
    if (!m || off !== m[0].length) continue
    commit(() => {
      rangeOf(el, 0, m[0].length).deleteContents()
      b.html = sanitizeInline(el.innerHTML)
      convertBlock(b, type)
      Object.assign(b, extra || {})
      if (type === 'divider') insertAfter(b.id, newBlock('p'))
    }, { focus: type === 'divider' ? null : [b.id, 0] })
    if (type === 'divider') { const next = visibleNeighbor(b.id, 1); if (next) focusEditable(next, 0) }
    return true
  }
  return false
}

/** Remove a zero-width space placed temporarily after inline formatting once the node gains real text. Not called during composition. */
function dropZwsp() {
  const sel = getSelection(), n = sel.focusNode
  if (!sel.isCollapsed || !n || n.nodeType !== 3 || n.data === '​' || !n.data.includes('​')) return
  const off = sel.focusOffset, i = n.data.indexOf('​')
  n.deleteData(i, 1)
  const c = document.createRange()
  c.setStart(n, Math.min(n.length, off - (i < off ? 1 : 0)))
  c.collapse(true)
  sel.removeAllRanges()
  sel.addRange(c)
}
// Inline markdown while typing: `code` **bold** *italic* ~~strike~~ (changes when the closing marker is typed)
const INLINE_RULES = [[/`([^`]+)`$/, 'code'], [/\*\*([^*]+)\*\*$/, 'b'], [/~~([^~]+)~~$/, 's'], [/(?:^|[^*])\*([^*\s][^*]*)\*$/, 'i'],
  [/\$\$([^$]+)\$\$$/, 'tex']] // $$expr$$ -> inline formula
function inlineShortcut(el) {
  const sel = getSelection()
  const node = sel.focusNode
  if (!sel.isCollapsed || !node || node.nodeType !== 3 || !el.contains(node)) return
  if (node.parentElement.closest('code')) return
  const before = node.data.slice(0, sel.focusOffset)
  for (const [re, tag] of INLINE_RULES) {
    const m = before.match(re)
    if (!m) continue
    const inner = m[1], len = m[0].length - (tag === 'i' && m[0].length > inner.length + 2 ? 1 : 0)
    const start = sel.focusOffset - len
    domEdit(el, () => {
      const r = document.createRange()
      r.setStart(node, start)
      r.setEnd(node, sel.focusOffset)
      const w = tag === 'tex' ? mathSpan(inner.trim()) : document.createElement(tag)
      if (tag !== 'tex') w.textContent = inner
      r.deleteContents()
      r.insertNode(w)
      // Caret outside the element. Placed right behind the element (including an empty text node), Chrome
      // normalizes the caret back inside, so a zero-width space node is placed and the caret goes after it (the space is removed on save).
      const after = document.createTextNode('​')
      w.after(after)
      const c = document.createRange()
      c.setStart(after, 1)
      c.collapse(true)
      sel.removeAllRanges()
      sel.addRange(c)
    })
    return
  }
}

