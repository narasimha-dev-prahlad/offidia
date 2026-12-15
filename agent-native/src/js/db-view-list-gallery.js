// ---- List . gallery ----------------------------------------------------------------
function listView(dbp, view, rows, edit) {
  const body = h('div', { class: 'db-body db-list' })
  const shown = visibleProps(dbp, view).filter((p) => p.type !== 'title')
  const mkRow = (r) => {
    const t = h('span', { class: 'lt' }, r.title || h('span', { class: 'faint' }, tt('Untitled')))
    const li = h('div', { class: 'db-li', dataset: { row: r.id }, onclick: (e) => rowClick(e, r.id, e.currentTarget) },
      h('span', { class: 'li-ic' }, pageIcon(r)), t,
      h('span', { class: 'lp' }, shown.filter((p) => !isEmptyVal(r, p)).map((p) => h('span', { class: 'cp t-' + p.type, title: p.name }, renderValue(r, p)))))
    return li
  }
  const grouped = groupedBody(dbp, view, rows, edit, body, mkRow, { drag: true })
  if (!rows.length) body.append(h('div', { class: 'db-empty' }, tt('No rows')))
  if (edit && !groupHasAdd(body, grouped)) body.append(h('div', { class: 'db-add-row', onclick: () => addRow(dbp.id, view.id, { edit: true }) }, ico(tt('+ New'))))
  return body
}
function firstImage(row) {
  const b = (row.blocks || []).find((x) => x.type === 'image' && x.src)
  return b ? resolveSrc(b.src) : ''
}
function galleryView(dbp, view, rows, edit) {
  const body = h('div', { class: 'db-body db-gallery' + (view.card === 'small' || view.card === 'large' ? ' cs-' + view.card : '') })
  const shown = visibleProps(dbp, view).filter((p) => p.type !== 'title')
  // Card preview: page cover by default (else first image or leading text), view.cover as a file property id uses that property's first image, 'none' = none
  const cp = view.cover && view.cover !== 'none' ? propById(dbp, view.cover) : null
  const cover = cp && cp.type === 'files' ? cp : null
  const mkRow = (r) => {
    const src = cover ? firstFileImage(r, cover) : firstImage(r)
    const prev = h('div', { class: 'prev' }, src ? h('img', { src, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' })
      : h('div', { class: 'ptxt' }, cover ? '' : (r.blocks || []).filter((b) => isRich(b.type)).slice(0, 4).map((b) => htmlToText(b.html)).filter(Boolean).join('\n')))
    const c = card(dbp, view, r, shown.filter((p) => p !== cover), edit, 'db-gcard')
    if (view.cover !== 'none') { c.prepend(prev); if (!cover) applyCoverPreview(prev, r) }
    return c
  }
  const grouped = groupedBody(dbp, view, rows, edit, body, mkRow, { drag: true, itemsClass: 'db-gallery' })
  if (edit) { if (!groupHasAdd(body, grouped)) body.append(h('div', { class: 'db-gcard add', onclick: () => addRow(dbp.id, view.id, { edit: true }) }, ico(tt('+ New')))) }
  else if (!rows.length) body.append(h('div', { class: 'db-empty' }, tt('No rows')))
  return body
}

