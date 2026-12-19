// ---- Key handling -----------------------------------------------------------------
// Ctrl+Alt+number: the same block-switch shortcuts as Notion
const TURN_KEYS = { 0: 'p', 1: 'h1', 2: 'h2', 3: 'h3', 4: 'todo', 5: 'bullet', 6: 'number', 7: 'toggle', 8: 'code' }
/** Which character of the editing area the selection end (focus) is at. -1 when outside the area. */
function focusOffset(el) {
  const s = getSelection()
  if (!s.rangeCount || !el.contains(s.focusNode)) return -1
  const r = document.createRange()
  r.selectNodeContents(el)
  r.setEnd(s.focusNode, s.focusOffset)
  return r.toString().length
}
function onKeydown(e) {
  if (S.mode !== 'edit' || e.isComposing || e.keyCode === 229) return
  if (pageLocked()) return
  const el = editableOf(e.target)
  if (!el) return
  if (!e.ctrlKey && !e.metaKey) hideGutter() // Hide the handle while typing (it reappears when the mouse moves)
  if (menuKeydown(e)) return
  const key = el.dataset.edit
  const mod = (e.ctrlKey || e.metaKey) && !e.altKey
  if (key === 'title') return titleKeydown(e, el)
  const [id, part] = key.split(':')
  const b = blockById(id)
  if (!b) return
  const stOn = singleTextOn(curPage()) // Single-text mode: no block-selection shortcuts, keys fall through to plain text editing
  if (part === 'caption') {
    if (e.key === 'Backspace' && undoAutoText(el)) { e.preventDefault(); return }
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); const nb = newBlock('p'); commit(() => insertAfter(b.id, nb), { focus: [nb.id, 0] }) }
    else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') arrowNav(e, el)
    else if (e.key === 'Escape' && !stOn) { e.preventDefault(); selectBlocks([b.id]) }
    return
  }
  if (part && (BLOCK_DEFS[b.type] || {}).keydown) return BLOCK_DEFS[b.type].keydown(e, el, b, key)
  if ((e.ctrlKey || e.metaKey) && e.altKey && /^Digit\d$/.test(e.code)) {
    const t = TURN_KEYS[e.code.slice(5)]
    if (t) { e.preventDefault(); turnInto([b.id], t, { focusText: true }) }
    return
  }
  // Shift+Up/Down at a block's first/last line moves into block selection
  if (!stOn && e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey && !slash && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
    const up = e.key === 'ArrowUp'
    if (focusOffset(el) === (up ? 0 : el.textContent.length)) {
      e.preventDefault()
      selectRange(b.id, visibleNeighbor(b.id, up ? -1 : 1) || b.id)
      return
    }
  }
  if (mod) {
    const k = e.key.toLowerCase()
    if (k === 'a') {
      // First Ctrl+A selects this block's text; already fully selected or an empty block selects every block on the page
      const len = el.textContent.length
      if (!len || (!getSelection().isCollapsed && caretOffset(el, 'start') === 0 && caretOffset(el, 'end') === len)) { e.preventDefault(); selectAllBlocks() }
      return
    }
    if (e.key === 'Enter' && (b.type === 'todo' || isToggle(b))) {
      e.preventDefault()
      if (isToggle(b)) toggleOpen(b.id)
      else commit(() => { if (b.checked) delete b.checked; else b.checked = true }, { focus: [b.id, caretOffset(el)], label: b.checked ? tt('Untick to-do') : tt('Tick to-do') })
      return
    }
    if (b.type !== 'code') {
      if (e.shiftKey && k === 'e') { e.preventDefault(); inlineMathCommand(); return }
      if (k === 'e') { e.preventDefault(); toggleInline('code'); return }
      if (k === 'k' && !getSelection().isCollapsed) { e.preventDefault(); e.stopPropagation(); startLink(); return }
      if (e.shiftKey && (k === 's' || k === 'x')) { e.preventDefault(); document.execCommand('strikeThrough'); return }
      if (e.shiftKey && k === 'h') { e.preventDefault(); toggleInline('mark'); return }
    } else if (['b', 'i', 'u'].includes(k)) { e.preventDefault(); return }
    if (k === 'd') { e.preventDefault(); duplicateBlock(b.id); return }
    if (e.shiftKey && k === 'm') { e.preventDefault(); cmShortcut(b.id, el); return }
    if (e.shiftKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); moveBlockBy(b.id, e.key === 'ArrowUp' ? -1 : 1); return }
  }
  if (e.key === 'Backspace' && undoAutoText(el)) { e.preventDefault(); return }
  switch (e.key) {
    case 'Enter': return onEnter(e, el, b)
    case 'Backspace': return onBackspace(e, el, b)
    case 'Delete': return onDelete(e, el, b)
    case 'Tab': return onTab(e, el, b)
    case 'ArrowUp': case 'ArrowDown': return arrowNav(e, el)
    case 'ArrowLeft': case 'ArrowRight': return arrowLR(e, el)
    case 'Escape': e.preventDefault(); if (!stOn) selectBlocks([b.id]); return // Like Notion: Esc selects the current block
  }
}
function titleKeydown(e, el) {
  if (e.key === 'Escape') { el.blur(); return }
  if (curPage().db) { if (e.key === 'Enter') { e.preventDefault(); el.blur() } return }
  if (e.key === 'Enter' || (e.key === 'ArrowDown' && onEdgeLine(el, 1))) {
    e.preventDefault()
    const blocks = curPage().blocks
    if (e.key === 'Enter' || !blocks.length) {
      const first = blocks[0]
      if (first && isRich(first.type) && !htmlToText(first.html)) { focusEditable(first.id, 0); return }
      const nb = newBlock('p')
      commit(() => blocks.unshift(nb), { focus: [nb.id, 0] })
      return
    }
    const list = editables()
    if (list[1]) focusAtX(list[1], null, false)
  }
}
function onEnter(e, el, b) {
  if (b.type === 'code') {
    e.preventDefault()
    if (e.shiftKey || e.ctrlKey || e.metaKey) { const nb = newBlock('p'); commit(() => insertAfter(b.id, nb), { focus: [nb.id, 0] }) }
    else codeInsert(el, b, '\n', { indent: true })
    return true
  }
  if (e.shiftKey) {
    const tail = el.textContent.slice(caretOffset(el))
    if ((tail === '' || tail === '\u200b') && !edgeLineBreak(el, true)) {
      const sel = getSelection()
      if (!sel.rangeCount || !el.contains(sel.focusNode)) return
      e.preventDefault()
      domEdit(el, () => {
        const range = sel.getRangeAt(0)
        if (tail) range.setEnd(el, el.childNodes.length)
        range.deleteContents()
        // The second line break Chromium inserts to set the caret on the last line is replaced with a zero-width space.
        const line = document.createTextNode('\n\u200b')
        range.insertNode(line)
        sel.collapse(line, 1)
      })
    }
    return
  }
  const sel = getSelection()
  if (!sel.rangeCount || !el.contains(sel.focusNode)) return
  e.preventDefault()
  if (slash) closeSlash()
  const text = el.textContent
  // Enter on an empty list item: indent; already at the far left: turn into a paragraph
  if (LIST_TYPES.has(b.type) && !text.trim() && !el.querySelector('br')) {
    if (canShift(b.id, -1)) commit(() => shiftIndent(b.id, -1), { focus: [b.id, 0] })
    else commit(() => convertBlock(b, 'p'), { focus: [b.id, 0] })
    return true
  }
  const cur = sel.getRangeAt(0)
  // Enter at the very start of a non-empty block: insert an empty block above, caret stays
  if (cur.collapsed && caretOffset(el) === 0 && text) {
    const nb = newBlock(LIST_TYPES.has(b.type) && b.type !== 'toggle' ? b.type : 'p')
    setIndent(nb, indentOf(b))
    commit(() => insertBlocksAt(blockIndex(b.id), [nb]), { focus: [b.id, 0] })
    return true
  }
  if (!cur.collapsed) cur.deleteContents()
  const tail = document.createRange()
  tail.setStart(cur.startContainer, cur.startOffset)
  tail.setEnd(el, el.childNodes.length)
  const box = document.createElement('div')
  box.append(tail.extractContents())
  const before = sanitizeInline(el.innerHTML), after = sanitizeInline(box.innerHTML)
  const asChild = isToggle(b) && b.open
  const nextType = asChild ? 'p' : ({ bullet: 'bullet', number: 'number', todo: 'todo', toggle: 'toggle' })[b.type] || 'p'
  const nb = newBlock(nextType, { html: after })
  commit(() => {
    b.html = before
    if (isToggle(b) && !b.open) {
      const blocks = curPage().blocks, end = subtreeEnd(blocks, blockIndex(b.id))
      setIndent(nb, indentOf(b))
      blocks.splice(end, 0, nb)
    } else insertAfter(b.id, nb, { asChild })
  }, { focus: [nb.id, 0] })
  return true
}
function edgeLineBreak(el, end) {
  if (!el.querySelector('br')) return null
  const sel = getSelection()
  if (!el.contains(sel.focusNode)) return null
  const rest = document.createRange()
  rest.selectNodeContents(el)
  if (end) rest.setStart(sel.focusNode, sel.focusOffset)
  else rest.setEnd(sel.focusNode, sel.focusOffset)
  const breaks = [...el.querySelectorAll('br')]
  if (!end) breaks.reverse()
  return breaks.find((br) => {
    const siblings = [...br.parentNode.childNodes]
    return rest.comparePoint(br.parentNode, siblings.indexOf(br) + (end ? 0 : 1)) === 0
  })
}
function onBackspace(e, el, b) {
  const sel = getSelection()
  if (!sel.rangeCount || !sel.isCollapsed || !el.contains(sel.focusNode) || caretOffset(el) !== 0 || (el.innerHTML !== '<br>' && edgeLineBreak(el, false))) return false
  if (b.type === 'code') {
    if (el.textContent) return false
    e.preventDefault()
    commit(() => convertBlock(b, 'p'), { focus: [b.id, 0] })
    return true
  }
  e.preventDefault()
  if (b.type !== 'p' && isRich(b.type)) { commit(() => convertBlock(b, 'p'), { focus: [b.id, 0] }); return true }
  if (canShift(b.id, -1)) { commit(() => shiftIndent(b.id, -1), { focus: [b.id, 0] }); return true }
  const prevId = visibleNeighbor(b.id, -1)
  if (!prevId) {
    if (!el.textContent && curPage().blocks.length > 1) commit(() => removeBlock(b.id), { focus: ['title', 'end'] })
    else focusEditable('title', 'end')
    return true
  }
  const pb = blockById(prevId)
  if (BLOCK_DEFS[pb.type]) { // Blocks like tables and formulas are selected before deleting (press again to delete)
    if (!el.textContent && curPage().blocks.length > 1 && subtreeEnd(curPage().blocks, blockIndex(b.id)) === blockIndex(b.id) + 1) commit(() => removeBlock(b.id))
    selectBlocks([pb.id])
    return true
  }
  if (!isRich(pb.type) && pb.type !== 'code') { commit(() => removeBlock(pb.id), { focus: [b.id, 0] }); return true }
  const prevEl = editableEl(pb.id)
  if (pb.type === 'code') {
    if (!el.textContent) commit(() => removeBlock(b.id), { focus: [pb.id, 'end'] })
    else focusEditable(pb.id, 'end')
    return true
  }
  const off = prevEl ? prevEl.textContent.length : 0
  commit(() => { pb.html = sanitizeInline((pb.html || '') + (b.html || '')); removeBlock(b.id) }, { focus: [pb.id, off] })
  return true
}
function onDelete(e, el, b) {
  const sel = getSelection()
  const off = caretOffset(el)
  if (!sel.rangeCount || !sel.isCollapsed || !el.contains(sel.focusNode) || b.type === 'code' || el.textContent.slice(off).replace(/^\u200b$/, '') !== '') return false
  const br = edgeLineBreak(el, true)
  if (br) { e.preventDefault(); domEdit(el, () => br.remove()); return true }
  const nextId = visibleNeighbor(b.id, 1)
  if (!nextId) return false
  const nb = blockById(nextId)
  e.preventDefault()
  if (BLOCK_DEFS[nb.type]) { selectBlocks([nb.id]); return true }
  if (!isRich(nb.type)) { if (nb.type !== 'code') commit(() => removeBlock(nb.id), { focus: [b.id, off] }); return true }
  commit(() => { b.html = sanitizeInline((b.html || '') + (nb.html || '')); removeBlock(nb.id) }, { focus: [b.id, off] })
  return true
}
/** Soft-keyboard (Android Gboard) fallback: keydown arrives with keyCode 229, so handle block-boundary edits on beforeinput. */
function onBeforeInputKey(e) {
  if (S.mode !== 'edit' || pageLocked()) return false
  const t = e.inputType
  if (t !== 'deleteContentBackward' && t !== 'deleteWordBackward' && t !== 'deleteContentForward' && t !== 'insertParagraph') return false
  const tr = e.getTargetRanges && e.getTargetRanges()
  if (tr && tr.length && !tr[0].collapsed) return false // Let IME delete a non-empty range (e.g. Bengali conjunct)
  const el = editableOf(e.target)
  if (!el || !el.isContentEditable || menu) return false
  const key = el.dataset.edit
  if (!key) return false
  if (key === 'title') {
    if (t === 'insertParagraph') { titleKeydown({ key: 'Enter', preventDefault: () => e.preventDefault() }, el); return e.defaultPrevented }
    return false
  }
  const [id, part] = key.split(':')
  if (part) {
    if (part === 'caption' && t === 'insertParagraph') {
      const b = blockById(id)
      if (b) { e.preventDefault(); const nb = newBlock('p'); commit(() => insertAfter(b.id, nb), { focus: [nb.id, 0] }); return true }
    }
    return false
  }
  const b = blockById(id)
  if (!b) return false
  if (t === 'deleteContentBackward' || t === 'deleteWordBackward') {
    if (undoAutoText(el)) { e.preventDefault(); return true }
    return onBackspace(e, el, b)
  }
  if (t === 'deleteContentForward') return onDelete(e, el, b)
  return !!onEnter({ key: 'Enter', shiftKey: false, ctrlKey: false, metaKey: false, preventDefault: () => e.preventDefault() }, el, b)
}
function onTab(e, el, b) {
  e.preventDefault()
  if (b.type === 'code') { if (!e.shiftKey) codeInsert(el, b, '  '); return }
  const off = caretOffset(el), d = e.shiftKey ? -1 : 1
  if (canShift(b.id, d)) commit(() => shiftIndent(b.id, d), { focus: [b.id, off] })
}
function arrowNav(e, el) {
  if (e.shiftKey || e.altKey || e.ctrlKey || e.metaKey || slash) return
  const up = e.key === 'ArrowUp'
  if (!onEdgeLine(el, up ? -1 : 1)) return
  const list = editables(), i = list.indexOf(el), target = list[i + (up ? -1 : 1)]
  if (!target) return
  e.preventDefault()
  const c = caretRect()
  focusAtX(target, c ? c.left : null, up)
}
function arrowLR(e, el) {
  if (e.shiftKey || e.altKey || e.ctrlKey || e.metaKey || !getSelection().isCollapsed) return
  const left = e.key === 'ArrowLeft', off = caretOffset(el)
  if (left ? off !== 0 : off !== el.textContent.length) return
  const list = editables(), target = list[list.indexOf(el) + (left ? -1 : 1)]
  if (!target) return
  e.preventDefault()
  setCaret(target, left ? 'end' : 0)
}

