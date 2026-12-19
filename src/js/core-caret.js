// ---- Caret ------------------------------------------------------------------
// Offsets counted in text-node characters (<br> is 0). caretOffset and pointAt use same rules.
function textNodes(el) {
  const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  const out = []
  while (w.nextNode()) out.push(w.currentNode)
  return out
}
function editableOf(node) {
  const el = node && (node.nodeType === 1 ? node : node.parentElement)
  return el ? el.closest('[data-edit]') : null
}
function caretOffset(el, which = 'end') {
  const sel = getSelection()
  if (!sel.rangeCount) return 0
  const r = sel.getRangeAt(0)
  const node = which === 'start' ? r.startContainer : r.endContainer
  const off = which === 'start' ? r.startOffset : r.endOffset
  if (!el.contains(node)) return 0
  const pre = document.createRange()
  pre.selectNodeContents(el)
  pre.setEnd(node, off)
  return pre.toString().length
}
function pointAt(el, offset) {
  let left = offset
  for (const t of textNodes(el)) { if (left <= t.length) return [t, left]; left -= t.length }
  return [el, el.childNodes.length]
}
function rangeOf(el, a, b) {
  const r = document.createRange()
  const [n1, o1] = pointAt(el, a), [n2, o2] = pointAt(el, b)
  r.setStart(n1, o1)
  r.setEnd(n2, o2)
  return r
}
/** Visible box: scroller intersected with the visual viewport (a soft keyboard shrinks the latter, not the scroller). */
function visibleBox() {
  const box = ui.scroller.getBoundingClientRect(), vv = visualViewport
  if (!vv) return box
  return { top: Math.max(box.top, vv.offsetTop), bottom: Math.min(box.bottom, vv.offsetTop + vv.height), left: box.left, right: box.right }
}
/** Keep the active caret (or focused editable) visible inside the scroller above any soft keyboard. */
function ensureCaretVisible(el = null, pad = 44) {
  if (!ui.scroller) return
  const box = visibleBox()
  if (!box || box.bottom <= box.top) return
  const c = caretRect()
  let r = c && (c.height || c.top || c.bottom) ? c : null
  if (!r) {
    const t = el || editableOf(document.activeElement)
    if (!t || !ui.page.contains(t)) return
    r = t.getBoundingClientRect()
  }
  if (r.top < box.top + pad) ui.scroller.scrollTop -= (box.top + pad - r.top)
  else if (r.bottom > box.bottom - pad) ui.scroller.scrollTop += (r.bottom - (box.bottom - pad))
}
function setCaret(el, offset) {
  el.focus({ preventScroll: true })
  const sel = getSelection()
  const r = document.createRange()
  const [n, o] = offset == null || offset === 'end' ? [el, el.childNodes.length] : pointAt(el, offset)
  r.setStart(n, o)
  r.collapse(true)
  sel.removeAllRanges()
  sel.addRange(r)
  ensureCaretVisible(el, 40)
}
function captureCaret() {
  const sel = getSelection()
  if (!sel.rangeCount) return null
  const el = editableOf(sel.anchorNode)
  if (!el || !ui.page.contains(el)) return null
  return { key: el.dataset.edit, offset: caretOffset(el) }
}
function editableEl(key) { return $$('[data-edit]', ui.page).find((el) => el.dataset.edit === key) || null }
function focusEditable(key, offset) {
  const el = editableEl(key)
  if (el && el.isContentEditable) setCaret(el, offset)
}
function caretRect() {
  const sel = getSelection()
  if (!sel.rangeCount) return null
  const r = sel.getRangeAt(0).cloneRange()
  r.collapse(true)
  return r.getClientRects()[0] || null
}
/** Is caret on first line (dir<0) or last line (dir>0). true if unmeasurable. */
function onEdgeLine(el, dir) {
  const c = caretRect()
  if (!c) return true
  const all = document.createRange()
  all.selectNodeContents(el)
  const rects = all.getClientRects()
  if (!rects.length) return true
  const lh = parseFloat(getComputedStyle(el).lineHeight) || 22
  return dir < 0 ? c.top - rects[0].top < lh / 2 : rects[rects.length - 1].bottom - c.bottom < lh / 2
}
/** Keep horizontal position when moving to block above/below. */
function focusAtX(el, x, fromBelow) {
  el.focus({ preventScroll: true })
  const all = document.createRange()
  all.selectNodeContents(el)
  const rects = all.getClientRects()
  if (x != null && rects.length) {
    const line = fromBelow ? rects[rects.length - 1] : rects[0]
    const y = line.top + line.height / 2
    let node = null, off = 0
    if (document.caretPositionFromPoint) { const p = document.caretPositionFromPoint(x, y); if (p) { node = p.offsetNode; off = p.offset } }
    else if (document.caretRangeFromPoint) { const r = document.caretRangeFromPoint(x, y); if (r) { node = r.startContainer; off = r.startOffset } }
    if (node && el.contains(node)) {
      const r = document.createRange()
      r.setStart(node, off); r.collapse(true)
      const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r)
      el.scrollIntoView({ block: 'nearest' })
      return
    }
  }
  setCaret(el, fromBelow ? 'end' : 0)
}
const editables = () => $$('[data-edit]', ui.page).filter((el) => el.isContentEditable)
