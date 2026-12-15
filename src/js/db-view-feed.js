// ---- Feed view -------------------------------------------------------------------
// One card per row, top to bottom: icon and title, properties that have values, then the row body (read-only).
// A long body is cut off faded below; clicking a card opens the row (following the view's "page open" setting).
// Optional view field: view.feed = { body: false } -- hides the body. Shown when absent.
// The body is drawn with renderRange, then editing marks (data-id, contenteditable) are stripped and it is blocked with inert:
// The editor, gutter and block selection only handle lines with data-id, so lines inside the feed are never taken as blocks of the current page.
Object.assign(VIEW_TYPES, { feed: { label: tt('Feed'), icon: 'newspaper' } })
const FEED_MAX_BLOCKS = 60
function feedView(dbp, view, rows, edit) {
  const body = h('div', { class: 'db-body db-feed' })
  const shown = visibleProps(dbp, view).filter((p) => p.type !== 'title')
  const showBody = !(isObj(view.feed) && view.feed.body === false)
  const mk = (r) => {
    const props = shown.filter((p) => !isEmptyVal(r, p))
    const card = h('div', { class: 'db-fcard', dataset: { row: r.id }, onclick: (e) => rowClick(e, r.id, e.currentTarget) },
      h('div', { class: 'fd-head' }, h('span', { class: 'fd-ic' }, pageIcon(r)),
        h('span', { class: 'fd-t' }, r.title || h('span', { class: 'faint' }, tt('Untitled')))),
      props.length ? h('div', { class: 'fd-props' }, props.map((p) => h('span', { class: 'fd-p t-' + p.type, title: p.name },
        h('span', { class: 'fd-pn' }, p.name), h('span', { class: 'fd-pv' }, renderValue(r, p))))) : null)
    const fb = showBody ? feedBody(r) : null
    if (fb) card.append(fb)
    return card
  }
  groupedBody(dbp, view, rows, edit, body, mk, {})
  if (!rows.length) body.append(h('div', { class: 'db-empty' }, tt('No rows')))
  if (edit) body.append(h('div', { class: 'db-add-row', onclick: () => addRow(dbp.id, view.id, { edit: true }) }, ico(tt('+ New'))))
  return body
}
/** Read-only rendering of a row body (null when empty). Inner databases show only their name (views are not redrawn inside the feed). */
function feedBody(r) {
  const blocks = Array.isArray(r.blocks) ? r.blocks : []
  if (!blocks.some((b) => b.type !== 'p' || htmlToText(b.html || '').trim())) return null
  const list = blocks.slice(0, FEED_MAX_BLOCKS).map((b) => {
    if (b.type !== 'database') return b
    const d = dbPageOf(b.db)
    return { id: b.id, type: 'p', indent: b.indent, html: escapeHtml('🗂 ' + ((d && d.title) || tt('Database'))) }
  })
  const box = h('div', { class: 'fd-body' })
  try { renderRange(box, list, 0, list.length, 0, false) } catch (err) { console.error(err); return null }
  for (const el of box.querySelectorAll('[data-id]')) { el.dataset.fid = el.dataset.id; delete el.dataset.id }
  for (const el of box.querySelectorAll('[contenteditable]')) el.removeAttribute('contenteditable')
  for (const el of box.querySelectorAll('[data-edit]')) el.removeAttribute('data-edit')
  box.inert = true
  const wrap = h('div', { class: 'fd-wrap' + (blocks.length > FEED_MAX_BLOCKS ? ' more' : '') }, box)
  onSized(wrap, () => { if (wrap.scrollHeight > wrap.clientHeight + 4) wrap.classList.add('more') })
  return wrap
}
Object.assign(VIEW_RENDER, { feed: feedView })
/** The feed row in view settings: show body */
function feedSettingsRow(dbId, viewId) {
  const view = viewOf(dbId, viewId)
  const ck = h('input', { type: 'checkbox' })
  ck.checked = !(isObj(view.feed) && view.feed.body === false)
  ck.addEventListener('change', () => popCommit(() => {
    const v = viewOf(dbId, viewId)
    if (ck.checked) delete v.feed; else v.feed = { body: false }
  }))
  return h('label', { class: 'row ptog' }, ck, h('span', null, tt('Show note content')))
}
