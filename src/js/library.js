// ---- 라이브러리 ---------------------------------------------------------------------------------
// 노션의 라이브러리처럼 사이드바 구획(즐겨찾기 · 최근 · 페이지)의 전체 목록을 한곳에서 본다. 사이드바의 "라이브러리" 단추,
// 구획 머리의 ↗, 표시 개수를 넘은 구획의 "더 보기"로 연다. 탭마다 제목으로 찾고 정렬을 바꾸며(기본 · 최근 수정 · 이름),
// 사이드바에서 숨긴 구획은 여기서 다시 추가한다. 편집 모드에서는 별로 즐겨찾기를 켜고 끈다.
const LIB = { last: 'pages' }
const LIB_MAX = 500 // 한 번에 그리는 줄 수(넘으면 검색으로 좁히게 알린다)
const libDay = (t) => {
  if (!t) return ''
  const d = new Date(t)
  return t >= dayStart() ? d.toLocaleTimeString(UI_LOCALE, { hour: '2-digit', minute: '2-digit' }) : d.toLocaleDateString(UI_LOCALE)
}
function libPages(sec) {
  if (sec === 'fav') return favPages()
  if (sec === 'recent') { const tplEd = tplEditIds(); return recentIds().filter((id) => !(pageById(id) || {}).tpl && !tplEd.has(id)).map(pageById) }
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
      : st.sec === 'fav' ? tt('No favorites yet') : st.sec === 'recent' ? tt('No recently viewed notes') : tt('No notes'))]))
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
