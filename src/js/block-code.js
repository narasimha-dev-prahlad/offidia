// ---- Code block: wrap · caption · copy ---------------------------------------------------
// Model: b.wrap (true folds long lines on screen, saved per block) · b.caption (inline-format HTML, field absent if none).
// Tools (copy · caption · wrap) sit top-right of block — top-left is language name and Mermaid view toggle.
const codeCapOpen = new Set() // Block with empty caption field opened (screen state; not saved to document until text entered)
/** Normalize properties added to code and image blocks (documents without them read as-is). */
function normalizeMediaProps(out, b) {
  if (out.type === 'code') {
    if (b.wrap) out.wrap = true; else delete out.wrap
    const cap = sanitizeInline(b.caption)
    if (cap) out.caption = cap; else delete out.caption
  } else {
    const w = Math.round(Number(b.width))
    if (w >= 40) out.width = Math.min(4000, w); else delete out.width
    if (b.align === 'center' || b.align === 'right') out.align = b.align; else delete out.align
  }
}
/** Attach tools and caption to code block drawn by renderBlock. text: renderBlock text-cell maker */
function codeExtras(el, b, edit, text) {
  const body = el.querySelector('.body')
  if (b.wrap) el.classList.add('wrap')
  const btn = (label, title, onclick, on) => h('button', { type: 'button', tabindex: '-1', title, class: on ? 'on' : null, onmousedown: (e) => e.preventDefault(), onclick }, label)
  body.append(h('div', { class: 'code-tools', contenteditable: 'false' },
    btn(tt('Copy'), tt('Copy code'), (e) => copyCode(b.id, e.currentTarget)),
    edit && btn(tt('Caption'), tt('Add caption'), () => openCodeCaption(b.id)),
    edit && btn(tt('Wrap'), b.wrap ? tt('Turn off wrap') : tt('Turn on wrap'), () => toggleCodeWrap(b.id), !!b.wrap)))
  if (b.caption || (edit && codeCapOpen.has(b.id))) {
    const cap = text(b.caption, b.id + ':caption', tt('Caption'))
    cap.classList.add('code-cap')
    // Leaving it empty folds caption field again
    if (edit) cap.addEventListener('blur', () => { if (!cap.textContent.trim() && document.contains(cap)) { codeCapOpen.delete(b.id); const cur = blockById(b.id); if (cur && !cur.caption) cap.remove() } })
    el.append(cap)
  }
}
const codeCapPlain = (b) => (b.caption ? '\n' + htmlToText(b.caption) : '')
function copyCode(id, btn) {
  const b = blockById(id)
  if (!b) return
  copyText(b.text || '', tt('Code copied'))
  if (!btn) return
  btn.textContent = tt('Copied ✓')
  btn.classList.add('done')
  setTimeout(() => { btn.textContent = tt('Copy'); btn.classList.remove('done') }, 1500)
}
function toggleCodeWrap(id) {
  const b = blockById(id)
  if (!b || b.type !== 'code' || S.mode !== 'edit' || pageLocked()) return
  commit(() => { if (b.wrap) delete b.wrap; else b.wrap = true })
}
function openCodeCaption(id) {
  const b = blockById(id)
  if (!b || b.type !== 'code' || S.mode !== 'edit' || pageLocked()) return
  codeCapOpen.add(id)
  refreshRow(b)
  focusEditable(id + ':caption', 'end')
}
function codeMenuItems(b) {
  if (!b || b.type !== 'code') return []
  return [
    { label: tt('Copy code'), icon: '⧉', action: () => copyCode(b.id) },
    { label: b.wrap ? tt('Turn off wrap') : tt('Turn on wrap'), icon: '↵', hint: tt('Wrap long lines'), action: () => { toggleCodeWrap(b.id); if (BS.ids.length) focusSink() } },
    { label: tt('Caption'), icon: '✎', hint: tt('Add a description below the code'), action: () => { clearBlockSel(); openCodeCaption(b.id) } },
  ]
}

