// ---- Library ---------------------------------------------------------------------------------
// Like Notion's library, see the full list of sections (Favorites · Recent · Pages · Archived) in one place. Open via the sidebar "Library" button,
// the ↗ in a section head, or "Show more" on a section exceeding the shown count. Search by title and change sort per tab (Default · Last edited · Name),
// and sections hidden from the sidebar can be added again here. In edit mode, toggle favorites with the star.
const LIB = { last: 'pages' }
const LIB_MAX = 500 // Rows drawn at once (if exceeded, notice to narrow by search)
const libDay = (t) => {
  if (!t) return ''
  const d = new Date(t)
  return t >= dayStart() ? d.toLocaleTimeString(UI_LOCALE, { hour: '2-digit', minute: '2-digit' }) : d.toLocaleDateString(UI_LOCALE)
}
function libPages(sec) {
  if (sec === 'fav') return favPages()
  if (sec === 'archived') return archivedPages()
  if (sec === 'recent') { const tplEd = tplEditIds(), arch = archivedIds(); return recentIds().filter((id) => !(pageById(id) || {}).tpl && !tplEd.has(id) && !arch.has(id)).map(pageById) }
  return treePages()
}
function openLibrary(sec) {
  const st = { sec: SIDE_SECS.includes(sec) ? sec : LIB.last, sort: 'default', active: 0 }
  const P = openPanel(tt('Library'), 'lib')
  const head = P.body.parentElement.querySelector('.xp-head h2')
  if (head) head.prepend(iconSlot('library'))
  const tabs = h('div', { class: 'lib-tabs', role: 'tablist' })
  const input = h('input', { type: 'search', class: 'xp-in grow', placeholder: tt('Search by title'), spellcheck: 'false', 'aria-label': tt('Search by title') })
  const sort = h('select', { class: 'xp-in', title: tt('Sort') },
    [['default', tt('Default order')], ['edited', tt('Last edited')], ['name', tt('Name')]].map(([v, l]) => h('option', { value: v }, l)))
  const pin = h('button', { class: 'xb lib-pin', type: 'button', onclick: () => { setSideSecHidden(st.sec, !sideSecs().hide[st.sec]); paint() } })
  const note = h('div', { class: 'lib-note', hidden: true })
  const list = h('div', { class: 'xp-list lib-list', role: 'listbox', 'aria-label': tt('Library') })
  let rows = []
  const openPage = (id) => { P.close(); if (sideNarrow()) setSideHidden(true); go(id) }
  const mark = () => rows.forEach((r, i) => r.classList.toggle('active', i === st.active))
  const paint = () => {
    LIB.last = st.sec
    const order = sideSecs().order, hidden = sideSecs().hide
    tabs.replaceChildren(...order.map((key) => h('button', { type: 'button', role: 'tab', 'aria-selected': String(key === st.sec), dataset: { sec: key },
      onclick: () => { st.sec = key; st.active = 0; paint(); input.focus() } },
    sideSecName(key), h('small', null, String(libPages(key).length)))))
    pin.textContent = hidden[st.sec] ? tt('Add to sidebar') : tt('Hide from sidebar')
    pin.classList.toggle('primary', !!hidden[st.sec])
    pin.hidden = st.sec === 'fav' || st.sec === 'recent' || st.sec === 'archived' // Favorites · Recent · Archived have no sidebar section to hide or restore
    pin.title = hidden[st.sec] ? tt('This section is hidden from the sidebar') : ''
    const terms = input.value.trim().toLowerCase().split(/\s+/).filter(Boolean)
    let all = libPages(st.sec).filter((p) => { const t = titleOf(p).toLowerCase(); return terms.every((w) => t.includes(w)) })
    if (st.sort === 'edited') all = [...all].sort((a, b) => pageStamp(b) - pageStamp(a))
    else if (st.sort === 'name') all = [...all].sort((a, b) => titleOf(a).localeCompare(titleOf(b), UI_LOCALE, { numeric: true }))
    const shown = all.slice(0, LIB_MAX)
    note.hidden = shown.length === all.length
    note.textContent = note.hidden ? '' : tt('Showing {shown} of {n}. Search to narrow it down.', { n: all.length, shown: shown.length })
    st.active = Math.max(0, Math.min(st.active, shown.length - 1))
    const edit = S.mode === 'edit'
    rows = shown.map((p) => {
      const path = ancestors(p).map(titleOf).join(' / ') || tt('Top level')
      const fav = isFav(p)
      return h('div', { class: 'xp-row lib-row', role: 'option', dataset: { id: p.id }, onclick: () => openPage(p.id),
        onmousemove: (e) => { const i = rows.indexOf(e.currentTarget); if (i >= 0 && i !== st.active) { st.active = i; mark() } } },
      h('span', { class: 'ic' }, pageIcon(p)),
      h('span', { class: 'main' }, h('b', null, ...markTerms(titleOf(p), terms)), h('small', null, [path, libDay(pageStamp(p))].filter(Boolean).join(' · '))),
      edit && h('button', { type: 'button', class: 'lib-star' + (fav ? ' on' : ''), title: fav ? tt('Remove from favorites') : tt('Add to favorites'),
        onclick: (e) => { e.stopPropagation(); toggleFav(p.id); paint() } }, svgIcon('star')))
    })
    list.replaceChildren(...(rows.length ? rows : [h('div', { class: 'xp-empty' }, terms.length ? tt('No results')
      : st.sec === 'fav' ? tt('No favorites yet') : st.sec === 'recent' ? tt('No recently viewed notes') : st.sec === 'archived' ? tt('No archived notes') : tt('No notes'))]))
    mark()
  }
  input.addEventListener('input', () => { st.active = 0; paint() })
  input.addEventListener('keydown', (e) => {
    if (e.isComposing || e.keyCode === 229) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (!rows.length) return
      st.active = (st.active + (e.key === 'ArrowDown' ? 1 : rows.length - 1)) % rows.length
      mark()
      rows[st.active].scrollIntoView({ block: 'nearest' })
    } else if (e.key === 'Enter' && rows[st.active]) { e.preventDefault(); openPage(rows[st.active].dataset.id) }
  })
  sort.addEventListener('change', () => { st.sort = sort.value; st.active = 0; paint(); input.focus() })
  P.body.append(tabs, h('div', { class: 'xp-bar' }, input, sort, pin), note, list)
  paint()
  input.focus()
  return P
}
