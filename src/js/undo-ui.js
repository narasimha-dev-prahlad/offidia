// ---- Undo/Redo surfaces: topbar buttons, floating bar, three-dot menu --------------------
// Labels are diff-derived from the snapshot being undone/redone (explicit commit labels win).
// UI refresh rides changeHooks debounced: typing runs must not parse the doc on every keystroke.
const UNDO_BAR = { el: null, undoBtn: null, redoBtn: null, labelEl: null, timer: 0, queued: false }
function undoClip(s) { const t = htmlToText(s || '').replace(/\s+/g, ' ').trim(); return t.length > 24 ? t.slice(0, 24) + '…' : t }
/** Describe the step from pages `from` to pages `to` (first meaningful difference). */
function undoDescribeStep(from, to) {
  try { return undoDescribeStepInner(from, to) } catch { return tt('Change') } // A label must never break the buttons/menu that show it
}
function undoDescribeStepInner(from, to) {
  const byId = (list) => new Map((list || []).filter((p) => p && p.id).map((p) => [p.id, p]))
  const fm = byId(from), tm = byId(to)
  for (const p of to || []) if (!fm.has(p.id)) return tt('Add note “{t}”', { t: (p.title || tt('Untitled')).slice(0, 24) })
  for (const p of from || []) if (!tm.has(p.id)) return tt('Delete note “{t}”', { t: (p.title || tt('Untitled')).slice(0, 24) })
  for (const tp of to || []) {
    const fp = fm.get(tp.id)
    if (!fp) continue
    if ((fp.title || '') !== (tp.title || '')) return tt('Rename note to “{t}”', { t: (tp.title || tt('Untitled')).slice(0, 24) })
    const fb = new Map((fp.blocks || []).filter((b) => b && b.id).map((b) => [b.id, b]))
    for (const b of tp.blocks || []) if (b && b.id && !String(b.id).includes('@') && !fb.has(b.id)) return b.type === 'todo' ? tt('Add to-do “{t}”', { t: undoClip(b.html) }) : tt('Add block “{t}”', { t: undoClip(b.html || b.caption) })
    const tb = new Map((tp.blocks || []).filter((b) => b && b.id).map((b) => [b.id, b]))
    for (const b of fp.blocks || []) if (b && b.id && !String(b.id).includes('@') && !tb.has(b.id)) return b.type === 'todo' ? tt('Delete to-do “{t}”', { t: undoClip(b.html) }) : tt('Delete block “{t}”', { t: undoClip(b.html || b.caption) })
    for (const b of tp.blocks || []) {
      const o = fb.get(b.id)
      if (!o || !b.id || String(b.id).includes('@')) continue // Synced-copy ids differ per place; the head block carries the same edit
      if (b.type === 'todo' && !!b.checked !== !!o.checked) return b.checked ? tt('Tick to-do “{t}”', { t: undoClip(b.html) }) : tt('Untick to-do “{t}”', { t: undoClip(b.html) })
      if (b.type !== o.type) return tt('Change block “{t}”', { t: undoClip(b.html || o.html) })
      if (JSON.stringify(b.props || null) !== JSON.stringify(o.props || null)) return tt('Change properties')
      if (undoClip(b.html) !== undoClip(o.html) || undoClip(b.caption) !== undoClip(o.caption)) return tt('Edit “{t}”', { t: undoClip(b.html || o.html) })
    }
  }
  return tt('Change')
}
function undoSnapLabel(snap, dir) {
  if (!snap) return ''
  if (snap.label && snap.label !== tt('Typing')) return snap.label
  let fromPages, toPages
  try { const snapPages = JSON.parse(snap.pages); fromPages = dir === 'undo' ? snapPages : S.doc.pages; toPages = dir === 'undo' ? S.doc.pages : snapPages } catch { return snap.label || tt('Change') }
  if (dir === 'undo' && (snap.title || '') !== (S.doc.title || '')) return tt('Rename notebook')
  return undoDescribeStep(fromPages, toPages)
}
function undoBarEl() {
  if (UNDO_BAR.el || !ui.main) return UNDO_BAR.el
  const bar = h('div', { class: 'undo-bar', hidden: true },
    (UNDO_BAR.undoBtn = h('button', { class: 'undo-bar-btn', type: 'button', 'aria-label': tt('Undo'), onclick: () => undo() }, svgIcon('undo-2'))),
    (UNDO_BAR.labelEl = h('span', { class: 'undo-bar-label' })),
    (UNDO_BAR.redoBtn = h('button', { class: 'undo-bar-btn', type: 'button', 'aria-label': tt('Redo'), onclick: () => redo() }, svgIcon('redo-2'))))
  ui.main.append(bar)
  UNDO_BAR.el = bar
  return bar
}
function undoUiUpdate() {
  const topU = S.undo[S.undo.length - 1], topR = S.redo[S.redo.length - 1]
  const setBtn = (btn, snap, dir, word) => { if (!btn) return; btn.disabled = !snap; const t = snap ? tt('{w}: {what}', { w: word, what: undoSnapLabel(snap, dir) }) : word; btn.title = t; btn.setAttribute('aria-label', t) }
  setBtn(ui.undoBtn, topU, 'undo', tt('Undo'))
  setBtn(ui.redoBtn, topR, 'redo', tt('Redo'))
  const bar = undoBarEl()
  if (bar) {
    bar.hidden = (!topU && !topR) || !!S.run || !!document.querySelector('.modal-back, .menu, .dbpop') // Typing, open dialog/menu/popover: never cover what is being edited or clicked
    if (UNDO_BAR.labelEl) UNDO_BAR.labelEl.textContent = topU ? undoSnapLabel(topU, 'undo') : topR ? undoSnapLabel(topR, 'redo') : ''
    setBtn(UNDO_BAR.undoBtn, topU, 'undo', tt('Undo'))
    setBtn(UNDO_BAR.redoBtn, topR, 'redo', tt('Redo'))
  }
}
function queueUndoUi() {
  if (UNDO_BAR.queued) return
  UNDO_BAR.queued = true
  clearTimeout(UNDO_BAR.timer)
  UNDO_BAR.timer = setTimeout(() => { UNDO_BAR.queued = false; undoUiUpdate() }, 250)
}
changeHooks.push(queueUndoUi)
if (typeof MutationObserver === 'function' && document.body) new MutationObserver(queueUndoUi).observe(document.body, { childList: true }) // Menus/popovers/dialogs mount on body: bar hides/shows with them
function undoMenuItems() {
  const u = S.undo[S.undo.length - 1], r = S.redo[S.redo.length - 1]
  return [
    { label: u ? tt('Undo: {what}', { what: undoSnapLabel(u, 'undo') }) : tt('Undo'), icon: 'undo-2', hint: 'Ctrl+Z', off: !u, action: () => undo() },
    { label: r ? tt('Redo: {what}', { what: undoSnapLabel(r, 'redo') }) : tt('Redo'), icon: 'redo-2', hint: 'Ctrl+Shift+Z', off: !r, action: () => redo() },
  ]
}
