// ---- Board ----------------------------------------------------------------------
function boardView(dbp, view, rows, edit) {
  const body = h('div', { class: 'db-body db-board' })
  const gp = propById(dbp, view.group)
  if (!gp) {
    body.append(h('div', { class: 'db-empty' }, tt('No property to group by. Choose one from the Group menu.')))
    return body
  }
  const sp = propById(dbp, view.subGroup)
  const cols = buildGroups(gp, view.groupCfg || {}, rows, { none: true, emptyFirst: true }).filter((c) => !c.empty || c.rows.length || edit) // "None" first, like Notion
  const shown = visibleProps(dbp, view).filter((p) => p.type !== 'title' && (p.id !== gp.id || byStatusGroup(gp, view.groupCfg))) // Grouping by status group shows the status (option) on cards
  const colHead = (c) => h('div', { class: 'db-col-h' }, groupLabel(gp, c, true), h('span', { class: 'cnt' }, groupCalcText(dbp, view, c.rows)))
  const colEl = (c, rs, lane) => {
    const col = h('div', { class: 'db-col', dataset: lane ? { col: c.key, sub: lane.key } : { col: c.key } }, !lane && colHead(c))
    for (const r of rs) col.append(card(dbp, view, r, shown, edit, 'db-card'))
    if (edit) col.append(h('div', { class: 'db-add-row', onclick: () => addRow(dbp.id, view.id, { preset: groupPreset(dbp, view, c.key, lane ? lane.key : undefined), edit: true }) }, ico(tt('+ New'))))
    return col
  }
  if (!sp) { for (const c of cols) body.append(colEl(c, c.rows, null)); return body }
  // Subgroup = a horizontal lane (swimlane): column headers once at the top, the same columns per lane
  body.classList.add('lanes')
  body.append(h('div', { class: 'db-lane-cols hd' }, cols.map((c) => h('div', { class: 'db-col hd' }, colHead(c)))))
  for (const lane of buildGroups(sp, view.subGroupCfg || {}, rows)) {
    const folded = groupFolded(dbp, view, true, lane.key), mine = new Set(lane.rows)
    const le = h('div', { class: 'db-lane' + (folded ? ' folded' : '') }, groupHead(dbp, view, sp, lane, true, lane.key, edit, folded, undefined, lane.key))
    if (!folded) le.append(h('div', { class: 'db-lane-cols' }, cols.map((c) => colEl(c, c.rows.filter((r) => mine.has(r)), lane))))
    body.append(le)
  }
  return body
}
/** Board column id -> value of the rows in that column (option id). A group column ('g:...') stays when already that group, else the group's first option. */
function boardColValue(gp, colId, cur = null) {
  if (!colId) return null
  if (!colId.startsWith('g:')) return colId
  const g = colId.slice(2), o = optOf(gp, cur)
  if (o && statusGroup(o) === g) return cur
  return ((gp.options || []).find((x) => statusGroup(x) === g) || {}).id || null
}
function card(dbp, view, r, shown, edit, cls) {
  const t = h('div', { class: 'ct' }, renderValue(r, propById(dbp, 'title')))
  if (!r.title) t.append(h('span', { class: 'faint' }, tt('Untitled')))
  const el = h('div', { class: cls, dataset: { row: r.id } }, t)
  for (const p of shown) {
    if (isEmptyVal(r, p)) continue
    el.append(h('div', { class: 'cp t-' + p.type, title: p.name }, renderValue(r, p)))
  }
  hierBadge(dbp, r, el)
  if (edit && cls === 'db-card') el.addEventListener('pointerdown', (e) => onCardDown(e, dbp.id, view.id, r.id, el))
  else el.addEventListener('click', (e) => rowClick(e, r.id, el))
  return el
}

