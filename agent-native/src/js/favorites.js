// ---- Favorites ------------------------------------------------------------------
// Stored in document by page "fav" field (positive = order within favorites). Absent means not a favorite.
const isFav = (p) => !!p && Number(p.fav) > 0
const favPages = () => { const tplEd = tplEditIds(), arch = archivedIds(); return S.doc.pages.filter((p) => isFav(p) && !tplEd.has(p.id) && !arch.has(p.id)).sort((a, b) => a.fav - b.fav) }
function toggleFav(id) {
  const p = pageById(id)
  if (!p) return
  if (S.mode !== 'edit') { toast(tt('You can change favorites in edit mode')); return }
  const c = captureCaret()
  const on = !isFav(p)
  commit(() => { if (on) p.fav = favPages().reduce((m, q) => Math.max(m, q.fav), 0) + 1; else delete p.fav }, { focus: c ? [c.key, c.offset] : null })
  toast(on ? tt('Added to favorites') : tt('Removed from favorites'), 1600)
}
/** Move favorite id before k-th spot in list (spot before drag). */
function reorderFav(id, k) {
  const ids = favPages().map((p) => p.id), from = ids.indexOf(id)
  if (from < 0 || k === from || k === from + 1) return
  ids.splice(from, 1)
  ids.splice(k > from ? k - 1 : k, 0, id)
  commit(() => ids.forEach((pid, i) => { pageById(pid).fav = i + 1 }))
}
/** Drag favorite row up/down to change order. */
function onFavPointerDown(e) {
  if (S.mode !== 'edit' || e.button !== 0) return
  const node = e.target.closest('.tnode[data-fav]')
  if (!node || e.target.closest('.ta, .tw')) return
  const st = { id: node.dataset.id, x0: e.clientX, y0: e.clientY, started: false, to: -1, line: null }
  const move = (ev) => {
    if (!st.started) {
      if (Math.hypot(ev.clientX - st.x0, ev.clientY - st.y0) < 5) return
      if (ev.pointerType !== 'mouse' && sideNarrow() && !document.body.classList.contains('side-hidden') && (document.body.classList.contains('side-dragging') || (ev.clientX - st.x0 <= -5 && Math.abs(ev.clientX - st.x0) > Math.abs(ev.clientY - st.y0) * 1.5))) return // Leftward drawer swipe (view-shell.js sideSwipeInit) owns this gesture (side-dragging also covers a finger reversing right after intent))
      st.started = true
      st.line = h('div', { class: 'drop-line' })
      document.body.append(st.line)
      document.body.classList.add('block-dragging')
      closeMenu()
    }
    const rows = $$('.tnode[data-fav]', ui.sideScroll)
    let k = rows.findIndex((r) => { const b = r.getBoundingClientRect(); return ev.clientY < b.top + b.height / 2 })
    if (k < 0) k = rows.length
    st.to = k
    const ref = (rows[k] || rows[rows.length - 1]).getBoundingClientRect()
    Object.assign(st.line.style, { top: (k < rows.length ? ref.top - 2 : ref.bottom - 2) + 'px', left: ref.left + 24 + 'px', width: Math.max(30, ref.width - 24) + 'px' })
  }
  const done = (ok) => {
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', up)
    window.removeEventListener('pointercancel', cancel)
    window.removeEventListener('keydown', key, true)
    if (!st.started) return
    treeDragEnd = Date.now()
    st.line.remove()
    document.body.classList.remove('block-dragging')
    if (ok && st.to >= 0) reorderFav(st.id, st.to)
  }
  const up = () => done(true)
  const cancel = () => done(false)
  const key = (ev) => { if (ev.key === 'Escape' && st.started) { ev.preventDefault(); ev.stopPropagation(); done(false) } }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', up)
  window.addEventListener('pointercancel', cancel)
  window.addEventListener('keydown', key, true)
}
/** Right-click sidebar item: page menu. In view mode, only items that do not change document. */
function onSideContext(e) {
  const node = e.target.closest('.tnode')
  const id = node && node.dataset.id
  if (!id || !pageById(id)) return
  e.preventDefault()
  const at = { getBoundingClientRect: () => ({ left: e.clientX, right: e.clientX, top: e.clientY, bottom: e.clientY, width: 0, height: 0 }) }
  openPageMenu(id, at)
}
function bindSideEvents() {
  ui.sideScroll.addEventListener('pointerdown', onFavPointerDown)
  ui.sidebar.addEventListener('contextmenu', onSideContext)
  window.addEventListener('storage', (e) => { if (e.key === THEME_KEY) applyTheme() })
  if (window.matchMedia) matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme)
}

