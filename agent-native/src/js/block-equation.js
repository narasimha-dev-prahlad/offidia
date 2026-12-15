// ---- Equations: inline (<span data-tex>) · block (equation) -------------------------------------
// Equations in text stored as <span data-tex="TeX">TeX</span> (sanitizing restores this shape). Drawn as MathML, and
// handled as one lump (contenteditable=false) in edit mode. Click opens TeX edit popover.
function decorateMath(root, edit = S.mode === 'edit') {
  for (const s of root.querySelectorAll('span[data-tex]')) {
    const tex = s.getAttribute('data-tex')
    if (tex) s.innerHTML = texToMathML(tex, false); else s.textContent = tt('Formula', null, 'math')
    s.classList.add('imath')
    s.classList.toggle('empty', !tex)
    if (edit) { s.contentEditable = 'false'; s.title = tt('Click to edit equation') }
  }
}
function mathSpan(tex) {
  const box = document.createElement('div')
  const s = document.createElement('span')
  s.setAttribute('data-tex', tex)
  box.append(s)
  decorateMath(box, true)
  return s
}
/** Extract TeX source from equations in pasted HTML: <span data-tex>, MathML·KaTeX TeX comments. Empty string if not equation. */
function texOfNode(n) {
  if (n.hasAttribute('data-tex')) return n.getAttribute('data-tex').trim()
  if (n.localName !== 'math' && !/\bkatex\b/.test(classOf(n))) return ''
  const a = n.querySelector('annotation[encoding="application/x-tex"]')
  return a ? a.textContent.trim() : ''
}
let texPop = null
/** TeX edit popover. onInput (typing now), onDone (result | null (cancel), finished by keyboard?). Enter: done, Shift+Enter: newline, Esc: cancel. */
function openTexPop(anchor, tex, { block = false, onInput, onDone }) {
  if (popRepress(anchor.getBoundingClientRect())) { closeTexPop(true); return } // Equation clicked again: close only (ui-menu.js)
  closeTexPop(true)
  closeMenu(); hideFmt()
  const ta = h('textarea', { spellcheck: 'false', rows: block ? '3' : '1', placeholder: block ? '\\int_0^1 x^2 \\, dx = \\frac{1}{3}' : 'E = mc^2' })
  ta.value = tex
  const prev = h('div', { class: 'tex-prev' })
  const paint = () => { if (ta.value.trim()) prev.innerHTML = texToMathML(ta.value, false); else prev.textContent = tt('Enter a TeX equation') }
  const el = h('div', { class: 'texpop', 'data-norubber': '' }, ta,
    h('div', { class: 'tex-row' }, prev, h('button', { class: 'tex-ok', title: 'Enter', onclick: () => closeTexPop(true, true) }, tt('Done ↵'))))
  texPop = { el, ta, onDone }
  ta.addEventListener('input', () => { paint(); if (onInput) onInput(ta.value) })
  ta.addEventListener('keydown', (e) => {
    e.stopPropagation() // So document shortcuts (undo etc.) do not hijack input box ones
    if (e.isComposing) return
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); closeTexPop(true, true) }
    else if (e.key === 'Escape') { e.preventDefault(); closeTexPop(false, true) }
  })
  paint()
  placePopup(el, anchor.getBoundingClientRect())
  ta.focus()
  ta.select()
}
function closeTexPop(apply, byKey = false) {
  const p = texPop
  if (!p) return
  texPop = null
  p.el.remove()
  p.onDone(apply ? p.ta.value.trim() : null, byKey)
}
function editInlineMath(span) {
  const el = editableOf(span)
  if (!el || S.mode !== 'edit') return
  const before = span.getAttribute('data-tex') || ''
  const show = (tex) => { span.setAttribute('data-tex', tex); decorateMath(span.parentNode, true) }
  openTexPop(span, before, { onInput: (v) => show(v.trim()), onDone: (tex, byKey) => {
    if (!document.contains(span)) return
    show(before)
    if (tex == null ? !before : !tex) { domEdit(el, () => span.remove()); if (byKey) el.focus({ preventScroll: true }); return } // Delete empty equation
    if (tex != null && tex !== before) domEdit(el, () => show(tex))
    if (!byKey) return
    const r = document.createRange() // Caret just after equation
    r.setStartAfter(span)
    r.collapse(true)
    el.focus({ preventScroll: true })
    getSelection().removeAllRanges()
    getSelection().addRange(r)
  } })
}
/** Toolbar √x · Ctrl+Shift+E · /inline equation: turn selected text into equation. No selection: insert empty equation and open editor. */
function inlineMathCommand() {
  const el = selectionEditable(), sel = getSelection()
  if (!el || !sel.rangeCount || el.dataset.edit === 'title' || el.contentEditable === 'plaintext-only') return
  const r = sel.getRangeAt(0), tex = r.toString().trim()
  let span = null
  domEdit(el, () => {
    span = mathSpan(tex)
    r.deleteContents()
    r.insertNode(span)
    const after = document.createTextNode('​') // Where caret stands after equation (deleted on save)
    span.after(after)
    const c = document.createRange()
    c.setStart(after, 1)
    c.collapse(true)
    sel.removeAllRanges()
    sel.addRange(c)
  })
  hideFmt()
  if (!tex) editInlineMath(span)
}
function editEquation(id) {
  const b = blockById(id), row = rowEl(id), body = row && row.querySelector('.eq')
  if (!b || !body || S.mode !== 'edit') return
  const before = b.tex || ''
  const show = (tex) => {
    body.classList.toggle('empty', !tex.trim())
    if (tex.trim()) body.innerHTML = texToMathML(tex, true); else body.replaceChildren(...withIcon('sigma', tt('Add a TeX equation')))
  }
  selectBlocks([id], { keepFocus: true, scroll: false })
  openTexPop(body, before, { block: true, onInput: show, onDone: (tex, byKey) => {
    const cur = blockById(id)
    if (tex == null || !cur || tex === before) { if (document.contains(body)) show(before) } else {
      const caret = byKey ? null : captureCaret()
      commit(() => { cur.tex = tex })
      if (caret) focusEditable(caret.key, caret.offset)
    }
    if (byKey) selectBlocks([id]); else if (BS.ids.length === 1 && BS.ids[0] === id && document.activeElement !== sink) clearBlockSel()
  } })
}
defineBlock('equation', {
  fields: ['tex'],
  init(b) { b.tex = '' },
  normalize(b, out) { out.tex = str(b.tex).trim() },
  render(b, el, { edit }) {
    const body = h('div', { class: 'body eq' + (b.tex ? '' : ' empty'), 'data-norubber': '', title: edit ? tt('Click to edit equation') : null, onclick: edit ? () => editEquation(b.id) : null })
    if (b.tex) body.innerHTML = texToMathML(b.tex, true); else if (edit) body.replaceChildren(...withIcon('sigma', tt('Add a TeX equation')))
    el.append(body)
  },
  plain: (b) => b.tex || '',
  md: (b) => '$$\n' + (b.tex || '') + '\n$$',
  html: (b) => (b.tex ? `<p>${texToMathML(b.tex, true)}</p>` : ''),
  menu: (b) => [{ label: tt('Edit equation'), icon: '∑', action: () => editEquation(b.id) }],
  slash: [
    { t: 'equation', label: tt('Block equation'), hint: tt('A line of math written in TeX'), icon: '∑', kw: 'equation math tex latex katex formula Formula math formula block', make: () => newBlock('equation'), after: (made) => editEquation(made[0].id) },
    { t: 'imath', label: tt('Inline equation'), hint: tt('An equation inside text · you can also type $$math$$'), icon: '√x', kw: 'inline equation math tex latex Formula math inline', run: (b, el) => { el.focus({ preventScroll: true }); inlineMathCommand() } },
  ],
})
