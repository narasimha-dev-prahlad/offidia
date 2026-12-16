// ---- Format toolbar ---------------------------------------------------------------
let fmtEl = null, fmtLink = null, suppressInput = false
function hideFmt() { if (fmtEl) { fmtEl.remove(); fmtEl = null } fmtLink = null }
/** Formatting operation that changes the DOM without (or ignoring) input events: one undo step. */
function domEdit(el, fn) {
  endRun()
  checkpoint()
  suppressInput = true
  try { fn() } finally { suppressInput = false }
  syncEditable(el)
  touched()
}
function selectionEditable() {
  const sel = getSelection()
  if (!sel.rangeCount) return null
  const el = editableOf(sel.getRangeAt(0).commonAncestorContainer)
  return el && ui.page.contains(el) ? el : null
}
function insideTag(tag) {
  const sel = getSelection()
  if (!sel.rangeCount) return null
  const n = sel.getRangeAt(0).commonAncestorContainer
  const e = (n.nodeType === 1 ? n : n.parentElement)
  const hit = e && e.closest(tag)
  return hit && selectionEditable() && selectionEditable().contains(hit) ? hit : null
}
function toggleInline(tag) {
  const el = selectionEditable()
  if (!el) return
  const sel = getSelection(), r = sel.getRangeAt(0)
  const hit = insideTag(tag)
  domEdit(el, () => {
    if (hit) { hit.replaceWith(...hit.childNodes); return }
    if (r.collapsed) return
    const w = document.createElement(tag)
    w.append(r.extractContents())
    for (const x of w.querySelectorAll(tag)) x.replaceWith(...x.childNodes)
    r.insertNode(w)
    sel.selectAllChildren(w)
  })
  updateFmt()
}
function updateFmt() {
  if (fmtLink) return
  const sel = getSelection()
  if (S.mode !== 'edit' || !sel.rangeCount || sel.isCollapsed) return hideFmt()
  if (pageLocked()) return hideFmt()
  const el = selectionEditable()
  if (!el || el.dataset.edit === 'title' || el.contentEditable === 'plaintext-only') return hideFmt()
  const rect = sel.getRangeAt(0).getBoundingClientRect()
  if (!rect.width && !rect.height) return hideFmt()
  if (!fmtEl) {
    fmtEl = h('div', { class: 'fmtbar', onmousedown: (e) => { if (e.target.tagName !== 'INPUT') e.preventDefault() } })
    document.body.append(fmtEl)
  }
  // Block mousedown to preserve the selection; act on click (so a menu-opening button is not closed immediately by the document mousedown)
  // Text buttons (B · I · U · S) as letters, symbols as icons, trailing ' ▾' as an expand-arrow icon
  const face = (label) => {
    const dd = / ▾$/.test(label), l = dd ? label.slice(0, -2) : label
    const body = iconName(l) && !/^[A-Z]$/.test(l) ? svgIcon(iconName(l)) : ico(l)
    return dd ? [body, svgIcon('chevron-down', 'dd')] : body
  }
  const cmd = (label, title, style, on, run) => h('button', { title, style, class: on ? 'on' : null, onmousedown: (e) => e.preventDefault(), onclick: (e) => run(e.currentTarget) }, face(label))
  const exec = (c) => () => { document.execCommand(c); updateFmt() }
  const b = blockById(el.dataset.edit.split(':')[0])
  const turnable = !!b && !el.dataset.edit.includes(':') && isRich(b.type)
  const kind = turnable && SLASH_ITEMS.find((it) => it.t === b.type)
  fmtEl.replaceChildren(...[
    turnable && cmd((kind ? kind.label : tt('Text')) + ' ▾', tt('Turn into (Ctrl+Alt+0~8)'), 'font-size:13px;color:var(--muted)', false, (btn) => openTurnMenu(b.id, btn)),
    turnable && h('span', { class: 'sep' }),
    cmd('B', tt('Bold (Ctrl+B)'), 'font-weight:700', document.queryCommandState('bold'), exec('bold')),
    cmd('I', tt('Italic (Ctrl+I)'), 'font-style:italic;font-family:Georgia,serif', document.queryCommandState('italic'), exec('italic')),
    cmd('U', tt('Underline (Ctrl+U)'), 'text-decoration:underline', document.queryCommandState('underline'), exec('underline')),
    cmd('S', tt('Strikethrough (Ctrl+Shift+S)'), 'text-decoration:line-through', document.queryCommandState('strikeThrough'), exec('strikeThrough')),
    cmd('</>', tt('Code (Ctrl+E)'), 'font-family:var(--mono);font-size:12px', !!insideTag('code'), () => toggleInline('code')),
    cmd('🖍', tt('Highlight (Ctrl+Shift+H)'), null, !!insideTag('mark'), () => toggleInline('mark')),
    cmd(tt('🔗 Link'), tt('Link (Ctrl+K)'), null, !!insideTag('a'), () => startLink()),
    (turnable || (!!b && el.dataset.edit.includes(':c:'))) && cmd('💬', tt('Comment (Ctrl+Shift+M)'), null, false, () => cmStartInline()),
    cmd('√x', tt('Equation (Ctrl+Shift+E) — turn the selected text into a TeX equation'), 'font-family:Georgia,serif;font-style:italic', false, () => inlineMathCommand()),
    h('span', { class: 'sep' }),
    cmd('A ▾', tt('Text color · Background color'), 'font-weight:600', !!insideTag('span[data-color]'),
      (btn) => openMenu(btn.getBoundingClientRect(), colorItems(applyInlineColor), { keyboard: true })),
  ].filter(Boolean))
  const w = fmtEl.offsetWidth, ht = fmtEl.offsetHeight
  const visBottom = visualViewport ? visualViewport.offsetTop + visualViewport.height : innerHeight // Soft keyboard: flipped-below placement must stay above the keyboard, not just the layout viewport
  let y = rect.top - ht - 8
  if (y < 8) y = Math.min(rect.bottom + 8, visBottom - ht - 8)
  fmtEl.style.left = Math.max(8, Math.min(rect.left + rect.width / 2 - w / 2, innerWidth - w - 8)) + 'px'
  fmtEl.style.top = y + 'px'
}
function startLink() {
  const el = selectionEditable(), sel = getSelection()
  if (!el || !sel.rangeCount || sel.isCollapsed) return
  const range = sel.getRangeAt(0).cloneRange()
  const existing = insideTag('a')
  if (!fmtEl) updateFmt()
  if (!fmtEl) return
  fmtLink = { range, el }
  const input = h('input', { placeholder: tt('Link URL (leave empty to remove the link)'), spellcheck: 'false' })
  input.value = existing ? existing.getAttribute('href') || '' : ''
  const back = () => { el.focus({ preventScroll: true }); sel.removeAllRanges(); sel.addRange(range) }
  const apply = () => {
    const url = input.value.trim()
    fmtLink = null
    back()
    domEdit(el, () => {
      if (!url) { if (existing) existing.replaceWith(...existing.childNodes); else document.execCommand('unlink') }
      else { const href = safeHref(url); if (href) document.execCommand('createLink', false, href) }
    })
    hideFmt()
  }
  input.addEventListener('keydown', (e) => {
    if (e.isComposing) return
    if (e.key === 'Enter') { e.preventDefault(); apply() }
    else if (e.key === 'Escape') { e.preventDefault(); fmtLink = null; back(); updateFmt() }
  })
  fmtEl.replaceChildren(input, h('button', { onmousedown: (e) => { e.preventDefault(); apply() } }, tt('Apply')))
  input.focus()
}

