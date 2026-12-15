// ---- Calendar ----------------------------------------------------------------------
function calendarView(dbp, view, rows, edit) {
  const body = h('div', { class: 'db-body db-calbox' })
  const dp = propById(dbp, view.date)
  if (!dp || dp.type !== 'date') { body.append(h('div', { class: 'db-empty' }, tt('No date property. Choose one in ⋯ View settings.'))); return body }
  const key = dbp.id + ':' + view.id, now = new Date()
  const [Y, M] = DBUI.month.get(key) || [now.getFullYear(), now.getMonth()]
  const go_ = (y, m) => {
    const next = new Date(y, m, 1)
    const delta = (next.getFullYear() - Y) * 12 + next.getMonth() - M
    if (!delta) return
    const root = body.closest('.db')
    DBUI.month.set(key, [next.getFullYear(), next.getMonth()])
    refreshDb(dbp.id, true)
    moEnter(root?.querySelector('.db-cal'), Math.sign(delta) * 12)
  }
  body.append(h('div', { class: 'db-cal-h' }, h('b', { class: 'ym' }, fmtYM(Y, M + 1)),
    h('span', { class: 'sp' }),
    h('button', { title: tt('Previous month'), onclick: () => go_(Y, M - 1) }, '‹'),
    h('button', { onclick: () => go_(now.getFullYear(), now.getMonth()) }, tt('Today')),
    h('button', { title: tt('Next month'), onclick: () => go_(Y, M + 1) }, '›')))
  const byDay = new Map()
  for (const r of rows) { // Periods (start~end) are added on every day they span
    const v = propVal(r, dp), d0 = datePart(v), d1 = dateEndPart(v)
    if (!d0) continue
    for (let d = d0, n = 0; d <= d1 && n < 370; d = addDays(d, 1), n++) { if (!byDay.has(d)) byDay.set(d, []); byDay.get(d).push(r) }
  }
  const spanKey = (r) => { const v = propVal(r, dp), a = datePart(v); return a === dateEndPart(v) ? '9' : '0' + a } // Period events above, earliest start first (so a bar lands on the same line every day)
  for (const list of byDay.values()) list.sort((x, y) => spanKey(x).localeCompare(spanKey(y)))
  const first = new Date(Y, M, 1), start = new Date(Y, M, 1 - first.getDay())
  const weeks = Math.ceil((first.getDay() + new Date(Y, M + 1, 0).getDate()) / 7)
  const grid = h('div', { class: 'db-cal' }, [0, 1, 2, 3, 4, 5, 6].map((i) => h('div', { class: 'dow' }, fmtDow(i))))
  const today = ymd(now)
  for (let i = 0; i < weeks * 7; i++) {
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i), k = ymd(d)
    const cell = h('div', { class: 'day' + (d.getMonth() !== M ? ' out' : '') + (k === today ? ' today' : ''), dataset: { date: k } },
      h('div', { class: 'dh' }, h('span', { class: 'dn' }, String(d.getDate())),
        edit && h('button', { class: 'dadd', title: tt('New on this date'), onclick: () => addRow(dbp.id, view.id, { preset: { [dp.id]: k }, edit: true }) }, svgIcon('plus'))))
    for (const r of byDay.get(k) || []) {
      const dv = propVal(r, dp), d0 = datePart(dv), d1 = dateEndPart(dv), span = d0 !== d1
      // Period events as a continuous bar: title only on the first day and the week's first cell, side cells joined left/right
      const head = !span || k === d0 || i % 7 === 0
      const ev = h('div', { class: 'ev' + (span ? ' span' + (k === d0 ? ' s0' : '') + (k === d1 ? ' s1' : '') : ''), dataset: { row: r.id }, title: (r.title || tt('Untitled')) + (span ? `\n${fmtDateRange(dv)}` : '') },
        head ? [...(r.icon ? [iconNode(r.icon), ' '] : []), r.title || h('span', { class: 'faint' }, tt('Untitled'))] : ' ') // h() expands only one level
      if (edit) ev.addEventListener('pointerdown', (e) => onEventDown(e, dbp.id, view.id, r.id, ev))
      else ev.addEventListener('click', () => openRow(r.id, ev))
      cell.append(ev)
    }
    grid.append(cell)
  }
  body.append(grid)
  const undated = rows.filter((r) => !datePart(propVal(r, dp))).length
  if (undated) body.append(h('div', { class: 'db-count' }, tt('{n} rows without a date (see table view)', { n: undated })))
  return body
}
const VIEW_RENDER = { table: tableView, board: boardView, list: listView, gallery: galleryView, calendar: calendarView }
