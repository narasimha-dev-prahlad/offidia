// ---- Rendering -------------------------------------------------------------------
const DBUI = { view: new Map(), query: new Map(), month: new Map(), filterChips: new Map(), sortChips: new Map() }
function activeView(dbp, lk = '') {
  const vs = dbViews(dbp, lk), id = DBUI.view.get(lk || dbp.id), b = lk ? linkedBlock(lk) : null
  const mine = b && vs === b.views ? linkedViewsIn(b, dbp.id) : vs // Linked view: among the tabs showing this source
  return mine.find((v) => v.id === id) || mine[0] || vs[0]
}
function dbCommit(fn) { closeMenu(); commit(fn) }

function renderDb(dbp, opts = {}) {
  if (opts.lk) { const b = linkedBlock(opts.lk), d = b && blockDb(b); if (d && d.db) dbp = d } // Linked view: draw the current tab's source (may differ per tab)
  const edit = S.mode === 'edit', view = activeView(dbp, opts.lk)
  const root = h('div', { class: 'db' + (opts.inline ? ' inline' : ''), dataset: { db: dbp.id } })
  root._opts = opts
  if (viewLocked(dbp.id, view.id)) root.classList.add('locked')
  tagDbRoot(root, opts, view)
  if (opts.inline) {
    const head = h('div', { class: 'db-head' })
    if (opts.lk) head.append(linkedTitle(dbp))
    else if (edit && !dbLocked(dbp.id)) {
      const ti = h('input', { class: 'db-title', type: 'text', value: dbp.title, placeholder: tt('Untitled'), spellcheck: 'false', 'aria-label': tt('Database name') })
      ti.addEventListener('keydown', (e) => { if (e.isComposing) return; if (e.key === 'Enter') { e.preventDefault(); ti.blur() } else if (e.key === 'Escape') { ti.value = dbp.title; ti.blur() } })
      ti.addEventListener('change', () => { const v = ti.value, d0 = dbPageOf(dbp.id); if (d0 && v !== d0.title) dbCommit(() => { const d = dbPageOf(dbp.id); if (d) d.title = v }) })
      head.append(ti)
    } else head.append(h('span', { class: 'db-title' }, dbp.title || tt('Untitled')))
    root.append(head)
  }
  root.append(renderDbBar(dbp, view, edit, opts.lk, opts.inline), renderDbChips(dbp, view, edit), renderDbBody(dbp, view, edit))
  return root
}
function renderDbBody(dbp, view, edit) {
  const rows = viewRows(dbp, view, DBUI.query.get(dbp.id) || '')
  return keepBodyScroll(decorateDbBody(VIEW_RENDER[view.type](dbp, view, rows, edit), dbp, view, edit), view.id)
}
/** A horizontally scrolling body (table, board) keeps its horizontal position across redraws (so editing the rightmost cell does not jump left). Screen state, not stored in the document. */
const DB_SCROLL = new Map() // View id -> scrollLeft
function keepBodyScroll(body, viewId) {
  if (!body.classList.contains('db-table') && !body.classList.contains('db-board')) return body
  const left = DB_SCROLL.get(viewId)
  if (left) queueMicrotask(() => { if (body.isConnected) body.scrollLeft = left; else requestAnimationFrame(() => { if (body.isConnected) body.scrollLeft = left }) })
  body.addEventListener('scroll', () => { if (body.isConnected) DB_SCROLL.set(viewId, body.scrollLeft) }, { passive: true })
  return body
}
function refreshDb(dbId, bodyOnly = false) {
  const dbp = dbPageOf(dbId)
  if (!dbp) return
  for (const el of document.querySelectorAll(`.db[data-db="${CSS.escape(dbId)}"]`)) {
    moDbRefresh(el, () => {
      if (bodyOnly) {
        const body = el.querySelector(':scope > .db-body')
        if (body) body.replaceWith(renderDbBody(dbp, activeView(dbp, (el._opts || {}).lk), S.mode === 'edit'))
        return el
      }
      const next = renderDb(dbp, el._opts || {})
      el.replaceWith(next)
      return next
    })
  }
  if (!bodyOnly) markTreeViews() // Also update sidebar view lines when the tab changed
}
function renderDbBar(dbp, view, edit, lk = '', inline = false) {
  const tabs = h('div', { class: 'db-tabs' })
  for (const v of dbViews(dbp, lk)) {
    tabs.append(h('button', { class: 'db-tab' + (v === view ? ' on' : ''), dataset: { view: v.id }, onclick: (e) => {
      if (v !== view) { DBUI.view.set(lk || dbp.id, v.id); refreshDb(dbp.id) } else if (edit) openViewSettings(dbp.id, v.id, e.currentTarget)
    } }, h('span', { class: 'vi' }, uiIcon(VIEW_TYPES[v.type].icon)), v.name))
  }
  if (edit) tabs.append(h('button', { class: 'db-tab add', title: tt('Add view'), onclick: (e) => openAddView(dbp.id, e.currentTarget) }, svgIcon('plus')))
  keepTabScroll(tabs, lk || dbp.id)
  const key = dbChipUiKey(dbp, view)
  const toolButton = (cls, label, icon, on, onclick, extra = {}) => h('button', {
    class: 'db-tool-icon ' + cls + (on ? ' on' : ''), type: 'button', title: label, 'aria-label': label, onclick, ...extra
  }, svgIcon(icon))
  const filtersOpen = DBUI.filterChips.get(key) ?? !!view.filters.length
  const sortsOpen = DBUI.sortChips.get(key) ?? !!view.sorts.length
  const sbox = searchBox(dbp)
  const autoBtn = autoBarButton(dbp, edit)
  const bar = h('div', { class: 'db-bar' + ((DBUI.query.get(dbp.id) || '') ? ' db-searching' : '') })
  const openBarMenu = (btn) => {
    const items = []
    if (edit) {
      items.push({ label: tt('New'), icon: svgIcon('plus'), action: () => newRowFromBar(dbp.id, view.id) })
      items.push({ label: tt('New from template'), icon: svgIcon('file-text'), action: () => openTemplateMenu(dbp.id, view.id, btn) })
    }
    items.push({ label: tt('Search'), icon: svgIcon('search'), action: () => { bar.classList.add('db-searching'); const inp = sbox.querySelector('.db-search'); if (inp) { inp.focus(); inp.select() } } })
    items.push({ label: tt('Count {n}', { n: viewRows(dbp, view, DBUI.query.get(dbp.id) || '').length }), off: true })
    if (edit) {
      items.push({ label: tt('Filter'), icon: svgIcon('list-filter'), action: () => {
        if (!view.filters.length) { DBUI.filterChips.delete(key); openFilterPop(dbp.id, view.id, btn) }
        else { const fb = tools.querySelector('.db-filter'); if (fb) toggleDbChips(fb, '.db-filter-rules', DBUI.filterChips, key) }
      } })
      items.push({ label: tt('Sort'), icon: svgIcon('arrow-left-right'), action: () => {
        const sb = tools.querySelector('.db-sort'); if (sb) toggleDbChips(sb, '.db-sort-rules', DBUI.sortChips, key)
      } })
      if (view.type === 'table') {
        items.push({ label: tt('Add property'), icon: svgIcon('plus'), action: () => addProp(dbp.id, btn, view.id) })
        items.push({ label: tt('Row checkboxes'), icon: svgIcon('list-checks'), checked: !!view.rowChecks, action: () => dbCommit(() => { const v = viewOf(dbp.id, view.id); if (!v) return; if (v.rowChecks) { delete v.rowChecks; clearRowSel() } else v.rowChecks = true }) })
      }
    }
    if (autoBtn) items.push({ label: tt('Automations'), icon: svgIcon('zap'), action: () => openAutomations(dbp.id, btn) })
    items.push({ label: tt('View settings'), icon: svgIcon('settings'), action: () => openViewSettings(dbp.id, view.id, btn) })
    if (inline) items.push({ label: tt('Open as full note'), icon: svgIcon('maximize-2'), action: () => { location.hash = '#p/' + dbp.id } })
    openMenu(btn.getBoundingClientRect(), items)
  }
  const sInput = sbox.querySelector('.db-search')
  if (sInput) sInput.addEventListener('blur', () => { if (!sInput.value) bar.classList.remove('db-searching') })
  const tools = h('div', { class: 'db-tools' },
    edit && toolButton('db-filter', tt('Filter'), 'list-filter', view.filters.length,
      (e) => {
        const button = e.currentTarget
        if (!view.filters.length) { DBUI.filterChips.delete(key); openFilterPop(dbp.id, view.id, button) }
        else toggleDbChips(button, '.db-filter-rules', DBUI.filterChips, key)
      }, { 'aria-expanded': view.filters.length ? String(filtersOpen) : null }),
    edit && toolButton('db-sort', tt('Sort'), 'arrow-left-right', view.sorts.length,
      (e) => toggleDbChips(e.currentTarget, '.db-sort-rules', DBUI.sortChips, key), { 'aria-expanded': String(sortsOpen) }),
    autoBtn,
    sbox,
    inline && h('a', { class: 'db-full db-tool-icon', href: '#p/' + dbp.id, title: tt('Open as full note'), 'aria-label': tt('Open as full note') }, svgIcon('maximize-2')),
    toolButton('db-more', tt('View settings'), 'settings', false, (e) => openViewSettings(dbp.id, view.id, e.currentTarget)),
    toolButton('db-bar-menu', tt('Table options'), 'ellipsis', false, (e) => openBarMenu(e.currentTarget)),
    edit && h('button', { class: 'db-new', onclick: () => newRowFromBar(dbp.id, view.id) }, tt('New')),
    edit && h('button', { class: 'db-new-more', title: tt('Templates'), 'aria-label': tt('Templates'), onclick: (e) => openTemplateMenu(dbp.id, view.id, e.currentTarget) }, svgIcon('chevron-down')))
  bar.append(tabs, tools)
  return bar
}
/** When view tabs overflow: keep the horizontal position across redraws, and scroll the current view's tab into view when hidden. Screen state, not stored in the document. */
const DB_TAB_SCROLL = new Map() // View set key (linked block id or DB id) -> scrollLeft
function keepTabScroll(tabs, key) {
  const place = () => {
    if (!tabs.isConnected) return false
    if (tabs.scrollWidth > tabs.clientWidth + 1) {
      tabs.scrollLeft = DB_TAB_SCROLL.get(key) || 0
      const on = tabs.querySelector('.db-tab.on')
      if (on) {
        const t = tabs.getBoundingClientRect(), o = on.getBoundingClientRect()
        if (o.left < t.left) tabs.scrollLeft -= t.left - o.left + 8
        else if (o.right > t.right) tabs.scrollLeft += Math.max(0, Math.min(o.right - t.right + 8, o.left - t.left))
      }
      DB_TAB_SCROLL.set(key, tabs.scrollLeft)
    }
    tabs.addEventListener('scroll', () => { if (tabs.isConnected) DB_TAB_SCROLL.set(key, tabs.scrollLeft) }, { passive: true })
    return true
  }
  queueMicrotask(() => { if (!place()) requestAnimationFrame(place) })
}
function searchBox(dbp) {
  const q = DBUI.query.get(dbp.id) || ''
  const input = h('input', { class: 'db-search' + (q ? ' on' : ''), type: 'text', placeholder: tt('Search…'), value: q, 'aria-label': tt('Search database') })
  input.addEventListener('input', () => { if (input.value) DBUI.query.set(dbp.id, input.value); else DBUI.query.delete(dbp.id); input.classList.toggle('on', !!input.value); refreshDb(dbp.id, true) })
  input.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); input.value = ''; DBUI.query.delete(dbp.id); refreshDb(dbp.id, true); input.blur() } })
  return h('label', { class: 'db-sbox', title: tt('Search') }, h('span', null, svgIcon('search')), input)
}
const dbChipUiKey = (dbp, view) => JSON.stringify([dbp.id, view.id])
function toggleDbChips(button, selector, state, key) {
  const box = button.closest('.db').querySelector(':scope > .db-chips')
  const group = box.querySelector(selector)
  if (!group) return
  const opening = button.getAttribute('aria-expanded') !== 'true'
  button.setAttribute('aria-expanded', String(opening))
  state.set(key, opening)
  moDbChips(box, group, opening)
}
function renderDbChips(dbp, view, edit) {
  const box = h('div', { class: 'db-chips' })
  const key = dbChipUiKey(dbp, view)
  const sorts = h('div', { class: 'db-sort-rules', hidden: edit && !(DBUI.sortChips.get(key) ?? !!view.sorts.length) })
  const openSort = (e) => openSortPop(dbp.id, view.id, e.currentTarget)
  for (const s of view.sorts) {
    const p = propById(dbp, s.prop)
    if (p) sorts.append(h('button', { class: 'db-chip', type: 'button', disabled: !edit, onclick: openSort }, ico(`${s.desc ? '↓' : '↑'} ${p.name}`)))
  }
  if (edit && !view.sorts.length) sorts.append(h('button', { class: 'db-chip db-sort-add', type: 'button', onclick: openSort }, tt('+ Add a sort')))
  if (sorts.children.length) box.append(sorts)
  const open = (e) => openFilterPop(dbp.id, view.id, e.currentTarget)
  const collapsed = edit && DBUI.filterChips.get(key) === false
  const rules = h('div', { class: 'db-filter-rules', hidden: collapsed })
  const advanced = view.filters.some(isFilterGroup) || (view.filterOp === 'or' && view.filters.length > 1)
  if (advanced) filterGroupChips(dbp, view, edit, rules)
  else for (const f of view.filters) {
    const p = propById(dbp, f.prop)
    if (!p) continue
    let val = ''
    if (!NO_VALUE_OPS.has(f.op)) {
      if (OPTION_TYPES.has(p.type) || PERSON_TYPES.has(p.type)) val = str(f.value).startsWith('g:') ? tt('{name} group', { name: STATUS_GROUPS[f.value.slice(2)] || '' }) : (optOf(p, f.value) || {}).name || ''
      else if (opKind(p) === 'date') val = filterDateText(f.value)
      else val = String(f.value ?? '')
    }
    rules.append(h('button', { class: 'db-chip', type: 'button', disabled: !edit, onclick: open },
      `${p.name}: ${opLabel(p, f.op)}${val ? ' ' + val : ''}`))
  }
  if (edit && view.filters.length) rules.append(h('button', { class: 'db-chip db-filter-add', type: 'button', onclick: open }, tt('+ Add filter')))
  if (rules.children.length) box.append(rules)
  box.hidden = Array.from(box.children).every((el) => el.hidden)
  return box
}

/** Draw one property value (read-only) */
function renderValue(row, p) {
  const v = propVal(row, p)
  switch (effType(p)) {
    case 'relation': return h('span', { class: 'pills' }, relRows(row, p).map((r) => h('a', { class: 'db-rel', href: '#p/' + r.id, title: tt('Open this row'), onclick: (e) => relChipClick(e, r.id) }, pageIcon(r), ' ', r.title || tt('Untitled'))))
    case 'files': return v.length ? h('span', { class: 'db-files' }, v.map((f) => fileChip(f))) : ''
    case 'button': return h('button', { class: 'db-btn', type: 'button', title: buttonHint(p, dbPageOf(row.parent)), onclick: (e) => { e.stopPropagation(); runDbButton(row.parent, row.id, p.id) } }, str(p.label) || p.name)
    case 'unique_id': return h('span', { class: 'faint' }, valText(row, p))
    case 'date': return v ? h('span', { class: 'db-date' }, valText(row, p)) : ''
    case 'text': if (p.type === 'rollup') { const el = rollupPills(row, p); if (el) return el } return valText(row, p)
    case 'title': return h('span', { class: 'tv' }, row.icon ? [iconNode(row.icon), ' '] : '', row.title || '', hierMarks(row))
    case 'select': case 'status': { const o = optOf(p, v); return o ? pill(o, p.type === 'status') : '' }
    case 'multi_select': return h('span', { class: 'pills' }, (Array.isArray(v) ? v : []).map((id) => optOf(p, id)).filter(Boolean).map((o) => pill(o)))
    case 'checkbox': { const c = h('input', { type: 'checkbox', tabindex: '-1', 'aria-label': p.name, onclick: (e) => e.preventDefault() }); c.checked = !!v; return c }
    case 'number': return h('span', { class: 'num' }, valText(row, p))
    case 'url': { const s = str(v); return s ? h('a', { href: /^(https?:|mailto:)/i.test(s) ? s : 'https://' + s, target: '_blank', rel: 'noopener' }, s) : '' }
    case 'email': { const s = str(v); return s ? h('a', { href: 'mailto:' + s }, s) : '' }
    case 'phone': { const s = str(v); return s ? h('a', { href: 'tel:' + s.replace(/[^\d+]/g, '') }, s) : '' }
    case 'created_time': case 'last_edited_time': return h('span', { class: 'faint' }, valText(row, p))
    case 'person': case 'created_by': case 'last_edited_by': return h('span', { class: 'pills people' }, (Array.isArray(v) ? v : []).map((id) => personChip(id)))
    default: return valText(row, p)
  }
}
/** Status pills get a dot; the done group gets ✓ instead of a dot */
const pillCls = (o, status) => 'pill' + (status ? ' st' + (statusGroup(o) === 'done' ? ' done' : '') : '')
function pill(o, status = false) { return h('span', { class: pillCls(o, status), dataset: { c: o.color } }, o.name || ' ') }
const isEmptyVal = (row, p) => { if (p.type === 'button') return false; const v = propVal(row, p); return v == null || v === '' || v === false || (Array.isArray(v) && !v.length) }

/** Value cell click: in view mode only the title opens the page, in edit mode the per-type editor */
function bindValueCell(cell, dbId, rowId, propId, { openOnTitle = false } = {}) {
  cell.dataset.row = rowId
  cell.dataset.prop = propId
  cell.addEventListener('click', (e) => {
    if (e.target.closest('a,button') || cell.querySelector('.db-cell-input')) return
    const dbp = dbPageOf(dbId), p = dbp && propById(dbp, propId)
    if (!p) return
    if (S.mode !== 'edit') { if (p.type === 'title' || openOnTitle) openRow(rowId, cell); return }
    if (rowId === S.pageId && pageLocked()) return
    e.stopPropagation()
    editCell(dbId, rowId, propId, cell)
  })
}

