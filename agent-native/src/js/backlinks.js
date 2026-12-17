// ---- Backlinks ----------------------------------------------------------------------
/** Other pages pointing at this page: links · mentions in text, page-link blocks (excluding sub-page blocks held by parent) */
function backlinksOf(id) {
  const target = pageById(id)
  if (!target) return []
  const needle = `href="#p/${id}"`
  const tplEd = tplEditIds(), arch = archivedIds() // Tpl page·archived source pages skipped
  return S.doc.pages.filter((p) => p.id !== id && !tplEd.has(p.id) && !arch.has(p.id) && (p.blocks || []).some((b) =>
    (b.type === 'page' && b.page === id && target.parent !== p.id) ||
    blockHtmls(b).some((s) => s.includes(needle) || s.includes(`href="#p/${id}/b/`))))
}
// Folded: ⋯ menu only (blToolItem); expanded: button heads title list 
// Only head button uses motion key bl-btn(motion.js); menu none  
const BL_OPEN = new Set()
let blTurn = null // Toggled {id, open} draw spins › list rises in turn    
function blToggle(p) {
  const list = moOn() ? ui.page.querySelector('.backlinks .bl-list') : null
  const rect = list ? list.getBoundingClientRect() : null
  const open = !BL_OPEN.has(p.id)
  if (open) BL_OPEN.add(p.id); else BL_OPEN.delete(p.id)
  blTurn = { id: p.id, open }
  try { renderPage() } finally { blTurn = null }
  if (!open && rect && rect.height) moGhost(list, rect) // Folded: fade copy out 
}
function blButton(p, n, { open = false, fixed = false, cls }) {
  const tw = fixed ? null : h('span', { class: 'bl-tw' }, svgIcon(open ? 'chevron-down' : 'chevron-right'))
  if (tw && blTurn && blTurn.id === p.id && moOn()) moAnim(tw, [{ rotate: open ? '-90deg' : '90deg' }, { rotate: '0deg' }], { duration: 320, easing: MO_EASE_OUT })
  return h('button', { class: cls, type: 'button', dataset: { mo: 'bl-btn' }, title: tt('Notes that link to this note'), onclick: fixed ? null : () => blToggle(p) },
    h('span', { class: 'bl-ic' }, svgIcon('arrow-down-left')), tt('{n} backlinks', { n }), tw)
}
/** ⋯ menu backlinks(folded) */
function blToolItem(p) {
  if (p.backlinks === 'off' || p.backlinks === 'open' || BL_OPEN.has(p.id)) return null
  const n = backlinksOf(p.id).length
  return n ? { label: tt('{n} backlinks', { n }), icon: 'arrow-down-left', action: () => blToggle(p) } : null
}
/** Open list under title              */
function renderBacklinks(p) {
  if (p.backlinks === 'off') return null
  const fixed = p.backlinks === 'open'
  if (!fixed && !BL_OPEN.has(p.id)) return null
  const list = backlinksOf(p.id)
  if (!list.length) return null
  const fresh = !!blTurn && blTurn.id === p.id && blTurn.open
  return h('div', { class: 'backlinks open' + (fresh ? ' bl-in' : '') },
    blButton(p, list.length, { open: true, fixed, cls: 'bl-toggle' + (fixed ? ' fixed' : '') }),
    h('div', { class: 'bl-list', dataset: { mo: 'bl-list' } }, list.map((q, i) => h('a', { class: 'bl', href: '#p/' + q.id, style: `--i:${Math.min(i, 12)}` },
      h('span', { class: 'bl-i' }, pageIcon(q)), h('span', { class: 'bl-t' }, q.title || tt('Untitled')),
      pathHint(q) ? h('small', null, pathHint(q)) : null))))
}
