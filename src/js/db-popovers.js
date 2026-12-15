// ---- 행 페이지의 속성 ----------------------------------------------------------------
function renderRowProps(row, dbp, edit) {
  const box = h('div', { class: 'db-props' })
  if (dbLocked(dbp.id)) box.classList.add('locked')
  for (const p of dbp.db.props) {
    if (p.type === 'title') continue
    const v = h('div', { class: 'v' + (edit && editableProp(p) ? ' ed' : '') + ' t-' + p.type }, renderValue(row, p))
    if (isEmptyVal(row, p) && effType(p) !== 'checkbox') v.append(h('span', { class: 'faint' }, tt('Empty')))
    bindValueCell(v, dbp.id, row.id, p.id)
    box.append(h('div', { class: 'db-prop' },
      h('div', { class: 'k', title: edit ? tt('Click to edit property') : p.name, onclick: edit ? (e) => openPropMenu(dbp.id, p.id, e.currentTarget, null) : null },
        h('span', { class: 'pi' }, typeIcon(p.type)), h('span', { class: 'pn' }, p.name)), v))
  }
  hierRowPanel(box, row, dbp, edit)
  if (edit) box.append(h('div', { class: 'db-prop-add', onclick: (e) => addProp(dbp.id, e.currentTarget, null) }, ico(tt('+ Add a property'))))
  return box
}

// ---- 팝오버 (속성·필터·정렬·옵션·날짜 편집) ---------------------------------------------
let pop = null
/** build()는 매번 모델에서 새로 그린다(실행 취소로 객체가 바뀌어도 id로 다시 찾는다).
 *  여는 단추를 다시 눌러 닫은 것이면 null(열지 않는다 — ui-menu.js popRepress). */
function openPop(anchor, build, { focus = null, onClose = null, cls = '' } = {}) {
  if (popRepress(anchor.getBoundingClientRect())) { closePop(); closeMenu(); return null }
  closePop(); closeMenu()
  const el = h('div', { class: 'dbpop ' + cls })
  pop = { el, build, focus, onClose, cls }
  el.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); e.stopPropagation(); closePop() } })
  const content = build()
  if (!content) { pop = null; return null }
  el.append(content)
  placePop(el, anchor.getBoundingClientRect())
  focusPop()
  return pop
}
/** 기준 칸 아래에 둔다. 아래 공간이 모자라면 높이를 줄여 안에서 스크롤(기준 칸을 가리지 않게). 위가 훨씬 넓으면 위로. */
function placePop(el, rect) {
  el.style.left = '-9999px'; el.style.top = '0px'; el.style.maxHeight = ''
  document.body.append(el)
  const w = el.offsetWidth, ht = el.offsetHeight
  const x = Math.max(8, Math.min(rect.left, innerWidth - w - 8))
  const below = innerHeight - rect.bottom - 14, above = rect.top - 14
  let y
  if (ht <= below || below >= Math.min(ht, 280) || below >= above) {
    y = rect.bottom + 6
    if (ht > below) el.style.maxHeight = Math.max(140, below) + 'px'
  } else {
    const hh = Math.min(ht, above)
    if (hh < ht) el.style.maxHeight = hh + 'px'
    y = rect.top - 6 - hh
  }
  el.style.left = x + 'px'; el.style.top = Math.max(8, y) + 'px'
  moOrigin(el, rect) // 연 자리에서 펼쳐지게
  popOpened(el, rect)
}
function rebuildPop() {
  if (!pop) return
  const content = pop.build()
  if (!content) return closePop()
  const scroll = pop.el.scrollTop
  pop.el.replaceChildren(content)
  pop.el.scrollTop = scroll
  const r = pop.el.getBoundingClientRect()
  if (r.bottom > innerHeight - 8) pop.el.style.top = Math.max(8, innerHeight - 8 - r.height) + 'px'
  focusPop()
}
function focusPop() {
  if (matchMedia('(pointer:coarse)').matches || innerWidth <= 760) return // 모바일 하단 시트: 키보드 자동 오픈 금지
  const f = pop && pop.focus && pop.el.querySelector(pop.focus)
  if (!f) return
  f.focus({ preventScroll: true })
  if (f.type === 'text') { const n = f.value.length; f.setSelectionRange(n, n) }
}
function closePop() { if (!pop) return; const p = pop; pop = null; p.el.remove(); if (p.onClose) p.onClose() }
/** 단추: '🗑 삭제'처럼 기호로 시작하는 글은 고정 폭 아이콘 칸 + 글로 그린다(ico) */
const popBtn = (label, onclick, cls = '') => h('button', { class: 'pb ' + cls, type: 'button', onmousedown: (e) => e.preventDefault(), onclick }, ico(label))
/** 고르기 칸: pairs = [[값, 글, 아이콘?]] — 아이콘(이름이나 기호)은 펼친 목록과 닫힌 칸 왼쪽에 SVG로 보인다(ui-select.js) */
const popSel = (pairs, value, onchange) => {
  const s = h('select', null, pairs.map(([v, l, ic]) => {
    const o = h('option', { value: v }, l)
    const name = iconName(ic)
    if (name) o.dataset.ic = name
    if (v === value) o.selected = true
    return o
  }))
  selShowIcon(s)
  s.addEventListener('change', () => { selShowIcon(s); onchange(s.value) })
  return s
}
/** commit 뒤 팝오버를 다시 그린다 */
const popCommit = (fn) => { commit(fn); rebuildPop() }
/** 글자 입력칸: Enter나 포커스가 떠날 때 한 번 반영한다(값이 같으면 무시). 팝오버는 다시 그리지 않는다
 *  — 이름을 고친 뒤 바로 옆 목록을 누를 때 그 목록이 다시 그려져 사라지지 않게. */
function bindTextCommit(input, cur, apply) {
  const run = () => { if (input.value !== cur()) commit(() => apply(input.value)) }
  input.addEventListener('change', run)
  input.addEventListener('keydown', (e) => { if (e.isComposing || e.keyCode === 229) return; if (e.key === 'Enter') { e.preventDefault(); run() } })
}

/** 칸 편집: 글자류는 칸 안 입력, 선택류·날짜는 팝오버, 체크박스는 바로 바꾸기 */
function editCell(dbId, rowId, propId, cell) {
  const ctx = () => { const dbp = dbPageOf(dbId), row = pageById(rowId), p = dbp && propById(dbp, propId); return dbp && row && p ? { dbp, row, p } : null }
  const c = ctx()
  if (!c || !editableProp(c.p)) return
  if (OPTION_TYPES.has(c.p.type)) return openOptionPop(dbId, rowId, propId, cell)
  if (c.p.type === 'person') return openPersonPop(dbId, rowId, propId, cell)
  if (c.p.type === 'date') return openDatePop(dbId, rowId, propId, cell)
  if (c.p.type === 'relation') return openRelationPop(dbId, rowId, propId, cell)
  if (c.p.type === 'files') return openFilesPop(dbId, rowId, propId, cell)
  if (c.p.type === 'checkbox') { dbCommit(() => { const x = ctx(); if (x) setPropVal(x.row, x.p, !propVal(x.row, x.p)) }); return }
  const old = c.p.type === 'number' ? (propVal(c.row, c.p) ?? '') : str(propVal(c.row, c.p))
  const input = h('input', { type: 'text', class: 'db-cell-input', value: String(old), spellcheck: 'false', inputmode: c.p.type === 'number' ? 'decimal' : null })
  for (const t of ['pointerdown', 'mousedown', 'click', 'dblclick']) input.addEventListener(t, (e) => e.stopPropagation())
  cell.classList.add('editing-cell')
  cell.replaceChildren(input)
  input.focus()
  input.setSelectionRange(input.value.length, input.value.length)
  let done = false
  const onDown = (ev) => {
    if (ev.target === input || ev.button !== 0) return
    const other = ev.target.closest && ev.target.closest('.db [data-prop].ed, .db-props [data-prop].ed')
    if (!other || ev.target.closest('a,button')) return
    ev.preventDefault()
    finish(true, { row: other.dataset.row, prop: other.dataset.prop, props: !!other.closest('.db-props') })
  }
  document.addEventListener('mousedown', onDown, true)
  const finish = (save, next) => {
    if (done) return
    done = true
    document.removeEventListener('mousedown', onDown, true)
    const val = input.value
    if (save && val !== String(old)) {
      dbCommit(() => { const x = ctx(); if (x) setPropVal(x.row, x.p, x.p.type === 'number' ? parseNum(val) : x.p.type === 'title' ? val : val.trim()) })
    } else renderAll()
    if (next) startCellEdit(dbId, next.row, next.prop, next.props)
  }
  input.addEventListener('keydown', (e) => {
    if (e.isComposing || e.keyCode === 229) return
    if (e.key === 'Enter') { e.preventDefault(); finish(true) }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false) }
    else if (e.key === 'Tab') { e.preventDefault(); finish(true, nextCell(cell, e.shiftKey)) }
  })
  input.addEventListener('blur', () => finish(true))
}
function nextCell(cell, back) {
  const row = cell.closest('.db-tr, .db-props')
  if (!row) return null
  const cells = Array.from(row.querySelectorAll('[data-prop].ed'))
  const i = cells.indexOf(cell), n = cells[i + (back ? -1 : 1)]
  return n ? { row: n.dataset.row, prop: n.dataset.prop, props: !!n.closest('.db-props') } : null
}
function startCellEdit(dbId, rowId, propId, inProps = false) {
  const cell = findCell(dbId, rowId, propId, inProps) || document.querySelector(`.db[data-db="${CSS.escape(dbId)}"] [data-row="${CSS.escape(rowId)}"][data-prop="${CSS.escape(propId)}"]`)
    || (S.pageId === rowId ? document.querySelector(`.db-props [data-row="${CSS.escape(rowId)}"][data-prop="${CSS.escape(propId)}"]`) : null)
  if (!cell) return false
  cell.scrollIntoView({ block: 'nearest' })
  editCell(dbId, rowId, propId, cell)
  return true
}

function openOptionPop(dbId, rowId, propId, anchor) {
  let q = '', active = 0, items = []
  const ctx = () => { const dbp = dbPageOf(dbId), row = pageById(rowId), p = dbp && propById(dbp, propId); return dbp && row && p ? { dbp, row, p } : null }
  const pick = (it) => {
    if (!it) return
    const x = ctx()
    if (!x) return
    const multi = x.p.type === 'multi_select'
    commit(() => {
      const y = ctx()
      const o = it.create ? optionByName(y.p, it.create, true) : optOf(y.p, it.o.id)
      if (!o) return
      if (multi) { const cur = Array.isArray(propVal(y.row, y.p)) ? propVal(y.row, y.p) : []; setPropVal(y.row, y.p, cur.includes(o.id) ? cur.filter((k) => k !== o.id) : [...cur, o.id]) }
      else setPropVal(y.row, y.p, propVal(y.row, y.p) === o.id ? null : o.id)
    })
    q = ''; active = 0
    if (multi) rebuildPop(); else closePop()
  }
  openPop(anchor, () => {
    const x = ctx()
    if (!x) return null
    const { p, row } = x, multi = p.type === 'multi_select'
    const v = propVal(row, p), cur = multi ? (Array.isArray(v) ? v : []) : v ? [v] : []
    const input = h('input', { type: 'text', class: 'oq', placeholder: tt('Search for an option or create one'), value: q })
    const curBox = h('div', { class: 'cur' }, cur.map((id) => optOf(p, id)).filter(Boolean).map((o) =>
      h('span', { class: pillCls(o, p.type === 'status'), dataset: { c: o.color } }, o.name || ' ', h('b', { class: 'x', title: tt('Remove'), onmousedown: (e) => e.preventDefault(), onclick: () => pick({ o }) }, svgIcon('x')))))
    const ql = q.trim().toLowerCase()
    items = p.options.filter((o) => !ql || o.name.toLowerCase().includes(ql)).map((o) => ({ o }))
    if (p.type === 'status') { const gi = (o) => Object.keys(STATUS_GROUPS).indexOf(statusGroup(o)); items.sort((a, b) => gi(a.o) - gi(b.o)) } // 할 일 → 진행 중 → 완료 순
    if (q.trim() && !p.options.some((o) => o.name === q.trim())) items.push({ create: q.trim() })
    if (active >= items.length) active = Math.max(0, items.length - 1)
    const list = h('div', { class: 'olist' }, items.map((it, i) => h('div', { class: 'oi' + (i === active ? ' active' : ''), onmousedown: (e) => e.preventDefault(), onclick: () => pick(it), onmousemove: () => { if (active !== i) { active = i; for (const [k, el] of Array.from(list.children).entries()) el.classList.toggle('active', k === i) } } },
      it.o ? [h('span', { class: pillCls(it.o, p.type === 'status'), dataset: { c: it.o.color } }, it.o.name || ' '), p.type === 'status' ? h('span', { class: 'faint og' }, STATUS_GROUPS[statusGroup(it.o)]) : null, cur.includes(it.o.id) ? h('span', { class: 'ck' }, svgIcon('check')) : null,
        h('button', { class: 'oe', title: tt('Edit option'), onmousedown: (e) => e.preventDefault(), onclick: (e) => { e.stopPropagation(); openOptionEdit(dbId, propId, it.o.id, e.currentTarget) } }, svgIcon('ellipsis'))]
        : [h('span', { class: 'faint' }, tt('Create') + ' '), h('span', { class: 'pill', dataset: { c: nextOptColor(p) } }, it.create)])))
    if (!items.length) list.append(h('div', { class: 'faint pad' }, tt('Type to create an option')))
    input.addEventListener('input', () => { q = input.value; active = 0; rebuildPop() })
    input.addEventListener('keydown', (e) => {
      if (e.isComposing || e.keyCode === 229) return
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (items.length) { active = (active + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length; rebuildPop() } }
      else if (e.key === 'Enter') { e.preventDefault(); pick(items[active]) }
      else if (e.key === 'Backspace' && !input.value && cur.length && multi) { e.preventDefault(); pick({ o: optOf(p, cur[cur.length - 1]) }) }
    })
    return h('div', { class: 'opop' }, curBox, input, h('div', { class: 'sec' }, multi ? tt('Select or create options (multiple)') : tt('Select an option or create one')), list)
  }, { focus: '.oq', cls: 'wide' })
}
/** 옵션 하나: 이름·색·삭제 */
function openOptionEdit(dbId, propId, optId, anchor) {
  if (dbLockGuard(dbId)) return
  const P = () => { const d = dbPageOf(dbId); return d && propById(d, propId) }
  const back = pop && pop.build
  const backFocus = pop && pop.focus, backCls = pop ? pop.cls : ''
  const r = anchor.getBoundingClientRect()
  const p0 = P(), o0 = p0 && optOf(p0, optId)
  if (!o0) return
  const items = [
    { section: tt('Option: {name}', { name: o0.name || ' ' }) },
    { label: tt('Rename'), icon: '✎', action: () => promptPop(r, tt('Option name'), o0.name, (name) => { commit(() => { const o = optOf(P(), optId); if (o && name.trim()) o.name = name.trim() }); reopen() }) },
    ...(p0.type === 'status' ? [{
      label: p0.defaultOption === optId ? tt('Clear default') : tt('Set as default'),
      icon: p0.defaultOption === optId ? '✓' : '',
      action: () => {
        commit(() => toggleStatusDefault(dbPageOf(dbId), P(), optId))
        reopen()
      }
    }] : []),
    { section: tt('Color') },
    ...OPT_COLORS.map((c) => ({ label: optColorLabel(c) + (c === o0.color ? ' ✓' : ''), icon: h('span', { class: 'pill sw', dataset: { c } }, ' '), action: () => { commit(() => { const o = optOf(P(), optId); if (o) o.color = c }); reopen() } })),
    ...(p0.type === 'status' ? [{ section: tt('Group') }, ...Object.entries(STATUS_GROUPS).map(([g, name]) => ({ label: name, icon: statusGroup(o0) === g ? '✓' : ' ', action: () => { commit(() => { const o = optOf(P(), optId); if (o) o.group = g }); reopen() } }))] : []),
    { label: tt('Delete option'), icon: '🗑', danger: true, action: () => { commit(() => deleteOption(dbId, propId, optId)); reopen() } },
  ]
  const reopen = () => { if (back) openPop({ getBoundingClientRect: () => r }, back, { focus: backFocus, cls: backCls }) }
  closePop()
  openMenu(r, items, { keyboard: true })
}
function deleteOption(dbId, propId, optId) {
  const dbp = dbPageOf(dbId), p = dbp && propById(dbp, propId)
  if (!p) return
  p.options = p.options.filter((o) => o.id !== optId)
  if (p.defaultOption === optId) { delete p.defaultOption; delete p.defaultBackfilled }
  for (const r of dbRows(dbp)) {
    const v = propVal(r, p)
    if (Array.isArray(v)) { if (v.includes(optId)) setPropVal(r, p, v.filter((k) => k !== optId)) } else if (v === optId) setPropVal(r, p, null)
  }
  for (const v of dbAllViews(dbp)) v.filters = v.filters.filter((f) => !(f.prop === propId && f.value === optId))
  for (const v of dbAllViews(dbp)) dbViewFix(dbp.db, v)
}
/** 글자 하나 묻기 (작은 팝오버) */
function promptPop(rect, label, value, onDone) {
  const anchor = { getBoundingClientRect: () => rect }
  openPop(anchor, () => {
    const input = h('input', { type: 'text', class: 'pq', value, 'aria-label': label })
    input.addEventListener('keydown', (e) => {
      if (e.isComposing || e.keyCode === 229) return
      if (e.key === 'Enter') { e.preventDefault(); const v = input.value; closePop(); onDone(v) }
    })
    return h('div', null, h('div', { class: 'sec' }, label), input)
  }, { focus: '.pq' })
}

function openDatePop(dbId, rowId, propId, anchor) {
  const ctx = () => { const dbp = dbPageOf(dbId), row = pageById(rowId), p = dbp && propById(dbp, propId); return dbp && row && p ? { dbp, row, p } : null }
  const set = (v) => popCommit(() => { const x = ctx(); if (x) setPropVal(x.row, x.p, v || null) })
  openPop(anchor, () => {
    const x = ctx()
    if (!x) return null
    // 값: 'YYYY-MM-DD' | 'YYYY-MM-DDTHH:mm' | '시작/끝'(기간). 시간 포함은 시작과 끝에 함께 적용한다.
    const r = dateRange(propVal(x.row, x.p)) || { start: '', end: '' }
    const v = r.start, hasTime = v.includes('T'), hasEnd = !!r.end
    const put = (s, e) => set(s ? s + (e ? '/' + e : '') : '')
    const now = new Date(), nowStr = () => dateStr(now, hasTime)
    // 날짜 칸 + (시간 포함이면) 시간 칸을 나란히(노션처럼). 어느 쪽이 바뀌든 합쳐서 'YYYY-MM-DD[THH:mm]'.
    // 둘 다 앱의 달력·시간 목록으로 펼친다(ui-datetime.js) — datetime-local 은 브라우저 창 하나에 달력과 시간을 몰아 띄웠다.
    const field = (val, cls, label, min, onSet) => {
      const d = h('input', { type: 'date', class: 'dq' + (cls ? ' ' + cls : ''), value: val.slice(0, 10), min: min ? min.slice(0, 10) : null, 'aria-label': label })
      const t = hasTime ? h('input', { type: 'time', class: 'dq-t', value: val.slice(11, 16) || '09:00', 'aria-label': tt('{label} time', { label }) }) : null
      const fire = () => onSet(d.value ? d.value + (t ? 'T' + (t.value || '09:00') : '') : '')
      d.addEventListener('change', fire)
      if (t) t.addEventListener('change', fire)
      return t ? h('div', { class: 'dq-pair' }, d, t) : d
    }
    const inp = field(v, '', tt('Start date'), null, (s) => put(s, r.end && s > r.end ? s : r.end))
    const endInp = hasEnd ? field(r.end, 'dq2', tt('End date'), v, (e) => put(v, e)) : null
    const ckEnd = h('input', { type: 'checkbox' })
    ckEnd.checked = hasEnd
    ckEnd.addEventListener('change', () => { // 끝의 기본값: 같은 날(시간이 있으면 1시간 뒤)
      const s = v || nowStr()
      put(s, ckEnd.checked ? (hasTime ? dateStr(new Date(fxParseLocal(s).getTime() + 36e5), true) : s) : '')
    })
    const ck = h('input', { type: 'checkbox' })
    ck.checked = hasTime
    ck.addEventListener('change', () => {
      const s = v ? v.slice(0, 10) : ymd(now), e = r.end.slice(0, 10)
      put(ck.checked ? s + 'T09:00' : s, e ? (ck.checked ? e + (e === s ? 'T10:00' : 'T09:00') : e) : '')
    })
    return h('div', { class: 'dpop' },
      h('div', { class: 'cur-date' }, v ? fmtDateRange(propVal(x.row, x.p)) : h('span', { class: 'faint' }, tt('No date'))),
      inp,
      endInp && h('div', { class: 'row to' }, h('span', { class: 'faint' }, svgIcon('arrow-right')), endInp),
      h('label', { class: 'row' }, ckEnd, ' ' + tt('End date')),
      h('label', { class: 'row' }, ck, ' ' + tt('Include time')),
      h('div', { class: 'row' },
        popBtn(tt('Today'), () => put(nowStr(), r.end && r.end >= nowStr() ? r.end : '')),
        popBtn(tt('Clear'), () => set(''))))
  }, { focus: '.dq' })
}

/** 속성 메뉴: 이름, 유형, 형식·옵션, 정렬·필터·숨기기, 삽입·복제·삭제 */
function openPropMenu(dbId, propId, anchor, viewId) {
  if (dbLockGuard(dbId)) return
  const rect = anchor.getBoundingClientRect()
  let optionSettingsOpen = !viewId, typePanelOpen = false, selectedOption = ''
  const refresh = (focus) => {
    if (!pop) return
    pop.focus = focus
    rebuildPop()
    if (pop) {
      pop.el.style.left = Math.max(8, Math.min(rect.left, innerWidth - pop.el.offsetWidth - 8)) + 'px'
      if (focus && pop.el.contains(document.activeElement)) document.activeElement.scrollIntoView({ block: 'nearest' })
    }
  }
  const save = (fn, focus) => { commit(fn); refresh(focus) }
  const P = () => { const d = dbPageOf(dbId); return d && propById(d, propId) }
  openPop(anchor, () => {
    const dbp = dbPageOf(dbId), p = dbp && propById(dbp, propId)
    if (!p) return null
    const box = h('div', { class: 'ppop property-main' })
    const panels = h('div', { class: 'property-panels' }, box)
    const name = h('input', { type: 'text', class: 'pname', value: p.name, placeholder: tt('Property name'), 'aria-label': tt('Property name') })
    bindTextCommit(name, () => (P() || {}).name, (v) => { const x = P(); if (x) renameProp(dbPageOf(dbId), x, v.trim() || DB_TYPES[x.type].label) })
    box.append(h('div', { class: 'property-name' }, h('span', { class: 'property-type-icon' }, typeIcon(p.type)), name))
    if (p.type === 'status') {
      box.append(h('button', { type: 'button', class: 'pb property-settings property-status-settings', 'aria-expanded': String(optionSettingsOpen),
        onclick: () => { optionSettingsOpen = !optionSettingsOpen; typePanelOpen = false; selectedOption = ''; refresh('.property-status-settings') } },
      svgIcon('settings'), tt('Edit property'), h('span', { class: 'property-chevron' }, svgIcon('chevron-right'))))
      if (optionSettingsOpen) {
        const select = (id) => {
          const previous = selectedOption
          selectedOption = id
          refresh(id ? '.status-option-name' : previous ? `.status-option[data-opt="${CSS.escape(previous)}"]` : '.property-status-settings')
        }
        panels.append(...statusOptionPanels(dbId, P, p, selectedOption, select, save, (id) => deleteOption(dbId, propId, id)))
      }
    }
    if (p.type !== 'title') {
      box.append(h('button', { class: 'pb property-settings property-type-change', type: 'button', 'aria-expanded': String(typePanelOpen),
        onclick: () => {
          typePanelOpen = !typePanelOpen
          optionSettingsOpen = false
          selectedOption = ''
          refresh(typePanelOpen ? `.property-type-option[data-type="${p.type}"]` : '.property-type-change')
        } },
      svgIcon('refresh-cw'), tt('Change type'), h('span', { class: 'property-chevron' }, svgIcon('chevron-right'))))
      if (typePanelOpen) {
        const types = h('div', { class: 'property-types-list' })
        for (const [type, def] of Object.entries(DB_TYPES)) {
          if (type === 'title') continue
          types.append(h('button', { class: 'pb property-type-option', type: 'button', dataset: { type }, 'aria-pressed': String(type === p.type),
            onclick: () => {
              typePanelOpen = false
              if (type === p.type) { refresh('.property-type-change'); return }
              save(() => {
                const db = dbPageOf(dbId), prop = P()
                if (!prop) return
                if (prop.name === DB_TYPES[prop.type].label) prop.name = def.label
                convertProp(db, prop, type)
                viewsAfterConvert(db, prop)
              }, '.property-type-change')
            } }, typeIcon(type), def.label, type === p.type ? h('span', { class: 'property-chevron' }, svgIcon('check')) : null))
        }
        panels.append(h('div', { class: 'property-types' }, types))
      }
    }
    for (const el of propExtraUI(dbId, propId)) box.append(el)
    if (p.type === 'number' || ((p.type === 'formula' || p.type === 'rollup') && effType(p) === 'number' && !str(p.calc).startsWith('percent'))) box.append(h('label', { class: 'row' }, h('span', { class: 'lb' }, tt('Format')), popSel(Object.entries(NUM_FORMATS), p.format, (f) => popCommit(() => { const x = P(); if (x) x.format = f }))))
    if (OPTION_TYPES.has(p.type) && p.type !== 'status') {
      const ol = h('div', { class: 'oedit' })
      const optRow = (o) => {
        const oi = h('input', { type: 'text', value: o.name, 'aria-label': tt('Option name') })
        bindTextCommit(oi, () => (optOf(P(), o.id) || {}).name, (v) => { const x = optOf(P(), o.id); if (x && v.trim()) x.name = v.trim() })
        return h('div', { class: 'row', dataset: { opt: o.id } },
          h('button', { class: 'sw-btn', type: 'button', title: tt('Change color'), onmousedown: (e) => e.preventDefault(), onclick: (e) => openOptionEdit(dbId, propId, o.id, e.currentTarget) }, h('span', { class: 'pill sw', dataset: { c: o.color } }, ' ')),
          oi, popBtn('×', () => popCommit(() => deleteOption(dbId, propId, o.id)), 'x'))
      }
      const addBtn = popBtn(tt('+ Add an option'), () => {
        const nid = uid('o')
        popCommit(() => { const x = P(); x.options.push({ id: nid, name: tt('Option {n}', { n: x.options.length + 1 }), color: nextOptColor(x) }) })
        const inp = pop && pop.el.querySelector(`.oedit [data-opt="${nid}"] input`)
        if (inp) { inp.focus(); inp.select() }
      }, 'wide')
      ol.append(h('div', { class: 'sec' }, tt('Options')), ...p.options.map(optRow), addBtn)
      box.append(ol)
    }
    const acts = h('div', { class: 'acts' })
    const action = (icon, label, onclick) => {
      const button = popBtn(label, onclick, 'property-action')
      button.prepend(svgIcon(icon))
      return button
    }
    const view = viewId && !viewLocked(dbId, viewId) && viewOf(dbId, viewId) // 잠긴 페이지의 링크된 보기: 보기를 바꾸는 동작은 내지 않는다
    if (view) {
      if (p.type !== 'button') acts.append(popBtn(tt('↑ Sort ascending'), () => { closePop(); dbCommit(() => { const v = viewOf(dbId, viewId); v.sorts = [{ prop: propId, desc: false }] }) }),
        popBtn(tt('↓ Sort descending'), () => { closePop(); dbCommit(() => { const v = viewOf(dbId, viewId); v.sorts = [{ prop: propId, desc: true }] }) }),
        popBtn(tt('⏷ Filter by this property'), () => {
          closePop()
          dbCommit(() => { const v = viewOf(dbId, viewId), x = P(); v.filters.push({ prop: propId, op: FILTER_OPS[opKind(x)][0][0], value: '' }) })
          const btn = document.querySelector(`${dbRootSel(dbId, viewId)} .db-filter`)
          if (btn) openFilterPop(dbId, viewId, btn)
        }))
      if (p.type !== 'title') acts.append(popBtn(tt('◌ Hide in this view'), () => { closePop(); dbCommit(() => { const v = viewOf(dbId, viewId); if (!v.hidden.includes(propId)) v.hidden.push(propId) }) }))
      if (GROUP_VIEWS.has(view.type) && p.type !== 'button') acts.append(action('list', view.group === propId ? tt('Remove grouping') : tt('Group by this property'), () => {
        closePop()
        dbCommit(() => {
          const v = viewOf(dbId, viewId)
          if (v.group === propId) delete v.group
          else v.group = propId
          delete v.groupCfg
          if (!v.group || v.subGroup === v.group) { delete v.subGroup; delete v.subGroupCfg }
        })
      }))
      if (view.type === 'table') {
        acts.append(action('sigma', tt('Calculate'), (e) => {
          const rect = e.currentTarget.getBoundingClientRect()
          closePop()
          openCalcMenu(dbId, viewId, propId, { getBoundingClientRect: () => rect })
        }),
          action('wrap-text', view.wrapCols?.includes(propId) ? tt('Unwrap content') : tt('Wrap content'), () => popCommit(() => {
            const v = viewOf(dbId, viewId), cols = v.wrapCols || []
            v.wrapCols = cols.includes(propId) ? cols.filter((id) => id !== propId) : [...cols, propId]
            if (!v.wrapCols.length) delete v.wrapCols
          })),
          action('pin', view.freezeCol === propId ? tt('Unfreeze column') : tt('Freeze up to this column'), () => popCommit(() => {
            const v = viewOf(dbId, viewId)
            if (v.freezeCol === propId) delete v.freezeCol
            else v.freezeCol = propId
          })))
      }
    }
    acts.append(popBtn(tt('← Insert left'), () => insertProp(dbId, propId, 0, viewId)), popBtn(tt('→ Insert right'), () => insertProp(dbId, propId, 1, viewId)))
    if (p.type !== 'title') {
      acts.append(popBtn(tt('⧉ Duplicate property'), () => { closePop(); dbCommit(() => duplicateProp(dbId, propId)) }),
        popBtn(tt('🗑 Delete property'), () => { closePop(); dbCommit(() => deleteProp(dbId, propId)) }, 'danger'))
    }
    box.append(acts)
    return panels
  }, { focus: '.pname', cls: 'property-pop' })
}
function statusOptionPanels(dbId, P, p, selected, select, save, remove) {
  const list = h('div', { class: 'status-options' })
  for (const [group, label] of Object.entries(STATUS_GROUPS)) {
    const add = h('button', { type: 'button', class: 'pb status-add', title: tt('+ Add an option'), 'aria-label': label + ' · ' + tt('+ Add an option'),
      onclick: () => {
        const id = uid('o')
        save(() => {
          const prop = P()
          prop.options.push({ id, name: tt('Option {n}', { n: prop.options.length + 1 }), color: nextOptColor(prop), group })
        })
        select(id)
        pop?.el.querySelector('.status-option-name')?.select()
      } }, svgIcon('plus'))
    list.append(h('div', { class: 'status-group-title' }, h('span', { class: 'sec' }, label), add))
    for (const o of p.options.filter((o) => statusGroup(o) === group)) {
      list.append(h('button', { type: 'button', class: 'pb status-option', dataset: { opt: o.id }, 'aria-expanded': String(selected === o.id),
        onclick: () => select(selected === o.id ? '' : o.id) },
      pill(o, true), p.defaultOption === o.id ? h('span', { class: 'status-default' }, tt('Default')) : null,
      h('span', { class: 'property-chevron' }, svgIcon('chevron-right'))))
    }
  }
  const o = optOf(p, selected)
  if (!o) return [list]
  const edit = (fn, focus) => save(() => { const prop = P(), option = prop && optOf(prop, o.id); if (option) fn(option, prop) }, focus)
  const currentOption = () => { const prop = P(); return prop && optOf(prop, o.id) }
  const name = h('input', { class: 'status-option-name', type: 'text', value: o.name, 'aria-label': tt('Option name') })
  bindTextCommit(name, () => currentOption()?.name, (v) => {
    const option = currentOption()
    if (option && v.trim()) {
      option.name = v.trim()
      const badge = list.querySelector(`[data-opt="${CSS.escape(o.id)}"] .pill`)
      if (badge) badge.textContent = option.name
    }
  })
  const isDefault = o.id === p.defaultOption
  const group = popSel(Object.entries(STATUS_GROUPS), statusGroup(o), (g) => edit((option) => { option.group = g }, '.status-option-detail select'))
  group.setAttribute('aria-label', tt('Move to group'))
  const colors = h('div', { class: 'status-colors' }, OPT_COLORS.map((c) =>
    h('button', { type: 'button', class: 'pb', 'aria-pressed': String(c === o.color), dataset: { color: c },
      onclick: () => edit((option) => { option.color = c }, `[data-color="${c}"]`) },
    h('span', { class: 'pill sw', dataset: { c } }, ' '), optColorLabel(c), c === o.color ? svgIcon('check') : null)))
  const detail = h('div', { class: 'status-option-detail' },
    name,
    h('div', { class: 'acts' },
      popBtn(isDefault ? tt('Clear default') : tt('Set as default'),
        () => save(() => toggleStatusDefault(dbPageOf(dbId), P(), o.id), '.status-set-default'), 'status-set-default'),
      h('label', { class: 'row' }, h('span', null, tt('Group')), group),
      popBtn(tt('Delete option'), () => { save(() => remove(o.id)); select('') }, 'danger status-delete')),
    h('div', { class: 'sec' }, tt('Color')), colors)
  return [list, detail]
}
/** 속성 메뉴의 유형별 설정: 수식 · 관계형(대상, 양방향) · 롤업(관계·속성·계산) · 버튼(동작) · ID(접두사) */
function propExtraUI(dbId, propId) {
  const D = () => dbPageOf(dbId), P = () => { const d = D(); return d && propById(d, propId) }
  const dbp = D(), p = P(), out = []
  const line = (label, ctl) => h('label', { class: 'row' }, h('span', { class: 'lb' }, label), ctl)
  const hint = (text) => h('div', { class: 'faint pad hint' }, text)
  if (p.type === 'formula') out.push(formulaEditor(dbId, propId))
  if (p.type === 'relation') {
    const t = dbPageOf(p.db), dbs = S.doc.pages.filter((d) => d.db)
    out.push(line(tt('Related to'), popSel([...(t ? [] : [['', tt('— Deleted database —')]]), ...dbs.map((d) => [d.id, (d.id === dbId ? tt('This database') + ' · ' : '') + (iconText(d.icon, '🗂️') + ' ' + (d.title || tt('Untitled')))])], t ? p.db : '',
      (id) => { const x = P(), q = x && pairOf(x); if (q && x.db !== dbId && dbLockGuard(x.db)) { rebuildPop(); return } popCommit(() => setRelationTarget(D(), P(), id)) })))
    if (t) {
      const q = pairOf(p), ck = h('input', { type: 'checkbox' })
      ck.checked = !!q
      ck.addEventListener('change', () => {
        if (p.db !== dbId && dbLockGuard(p.db)) { ck.checked = !ck.checked; return } // 짝 속성은 대상 데이터베이스의 구조다: 잠겨 있으면 만들거나 지우지 않는다
        popCommit(() => { const d = D(), x = P(); if (!x) return; if (ck.checked) pairRelation(d, x); else unpairRelation(d, x, true) })
      })
      out.push(h('label', { class: 'row ptog' }, ck, ' ' + tt('Two-way — also add a paired property to the target')))
      out.push(hint(q ? tt('Paired property: {db} › {prop}. Links made on one side show up on the other.', { db: t.title || tt('Untitled'), prop: q.name }) : tt('Changing the target removes all existing links.')))
    }
  }
  if (p.type === 'rollup') {
    const rels = dbp.db.props.filter((x) => x.type === 'relation')
    if (!rels.length) out.push(hint(tt('A rollup calculates values from rows linked through a relation property. Create a relation property first.')))
    else {
      const parts = rollupParts(dbp, p)
      out.push(line(tt('Relation'), popSel([...(parts ? [] : [['', tt('— Select —')]]), ...rels.map((x) => [x.id, x.name])], parts ? p.rel : '', (v) => popCommit(() => { const x = P(); if (x && v) { x.rel = v; x.target = 'title'; fixViewsOf(D()) } }))))
      if (parts) out.push(line(tt('Property'), popSel(parts.t.db.props.filter((x) => x.type !== 'button').map((x) => [x.id, x.name, DB_TYPES[x.type].icon]), parts.tp.id, (v) => popCommit(() => { const x = P(); if (x) { x.target = v; fixViewsOf(D()) } }))))
      out.push(line(tt('Calculate'), popSel(Object.entries(ROLLUP_CALCS), ROLLUP_CALCS[p.calc] ? p.calc : 'show', (v) => popCommit(() => { const x = P(); if (x) { x.calc = v; fixViewsOf(D()) } }))))
    }
  }
  if (p.type === 'unique_id') {
    const pre = h('input', { type: 'text', value: str(p.prefix), placeholder: tt('None'), maxlength: '12', 'aria-label': tt('ID prefix') })
    bindTextCommit(pre, () => str((P() || {}).prefix), (v) => { const x = P(); if (x) x.prefix = cleanPrefix(v) })
    out.push(line(tt('Prefix'), pre), hint(tt('e.g. TASK → TASK-12. The number goes up by one for each new row; duplicated rows and rows imported from CSV get new numbers too.')))
  }
  if (p.type === 'button') {
    const a = normAction(p.action)
    const A = (fn) => popCommit(() => { const x = P(); if (!x) return; x.action = normAction(x.action); fn(x.action) })
    const lab = h('input', { type: 'text', value: str(p.label), placeholder: p.name, 'aria-label': tt('Text shown on the button') })
    bindTextCommit(lab, () => str((P() || {}).label), (v) => { const x = P(); if (x) x.label = v.trim() })
    out.push(line(tt('Button label'), lab), line(tt('Actions', null, 'button'), popSel(Object.entries(BUTTON_KINDS), a.kind, (k) => A((act) => { act.kind = k }))))
    if (a.kind === 'url') {
      const u = h('input', { type: 'text', value: a.url, placeholder: tt('https://… or {{Property name}}'), 'aria-label': tt('URL to open') })
      bindTextCommit(u, () => normAction((P() || {}).action).url, (v) => { const x = P(); if (x) { x.action = normAction(x.action); x.action.url = v.trim() } })
      out.push(line('URL', u), hint(tt("{{Property name}} is replaced with the clicked row's value. e.g. https://example.com/search?q={{ Name }}")))
    }
    if (a.kind === 'set') {
      const settable = dbp.db.props.filter((x) => BTN_SETTABLE.has(x.type))
      const defVal = (t) => (OPTION_TYPES.has(t.type) ? (t.options[0] || {}).id || '' : t.type === 'checkbox' ? 'true' : t.type === 'date' ? 'today' : '')
      const box = h('div', { class: 'bsets' }, h('div', { class: 'sec' }, tt('On click, set these values on the row')))
      a.sets.forEach((s, i) => {
        const t = propById(dbp, s.prop)
        const ps = popSel([...(t && BTN_SETTABLE.has(t.type) ? [] : [['', tt('— Property —')]]), ...settable.map((x) => [x.id, x.name, DB_TYPES[x.type].icon])], t ? s.prop : '',
          (pid) => A((act) => { const nt = propById(D(), pid); if (nt && act.sets[i]) act.sets[i] = { prop: pid, value: defVal(nt) } }))
        const setV = (v) => A((act) => { if (act.sets[i]) act.sets[i].value = v })
        let vc = null
        if (t && OPTION_TYPES.has(t.type)) vc = popSel([['', tt('— Option —')], ...t.options.map((o) => [o.id, o.name || ' '])], s.value, setV)
        else if (t && t.type === 'checkbox') vc = popSel(BTN_CHECK, BTN_CHECK.some(([k]) => k === s.value) ? s.value : 'true', setV)
        else if (t && t.type === 'date') vc = popSel(BTN_DATE, BTN_DATE.some(([k]) => k === s.value) ? s.value : 'today', setV)
        else if (t) {
          vc = h('input', { type: 'text', class: 'fv', value: s.value, placeholder: t.type === 'number' ? tt('Value or +1') : tt('Value'), 'aria-label': tt('New value') })
          bindTextCommit(vc, () => (normAction((P() || {}).action).sets[i] || {}).value || '', (v) => { const x = P(); if (!x) return; x.action = normAction(x.action); if (x.action.sets[i]) x.action.sets[i].value = v })
        }
        box.append(h('div', { class: 'row frow' }, ps, vc, popBtn('×', () => A((act) => { act.sets.splice(i, 1) }), 'x')))
      })
      if (settable.length) box.append(popBtn(tt('+ Add a property to set'), () => A((act) => { const used = new Set(act.sets.map((s) => s.prop)), t = settable.find((x) => !used.has(x.id) && x.type !== 'title') || settable[0]; act.sets.push({ prop: t.id, value: defVal(t) }) }), 'wide'))
      out.push(box)
    }
  }
  return out
}
/** 수식·롤업의 결과 유형이 바뀌었을 때: 모든 보기(링크된 보기 포함)의 필터·계산을 새 유형에 맞춘다(commit 안에서 부른다). */
function fixViewsOf(dbp) {
  if (!dbp) return
  dbCacheClear()
  for (const v of dbAllViews(dbp)) dbViewFix(dbp.db, v)
}
/** 수식 편집: 식 입력칸, 오류·첫 행 결과, 속성 목록(눌러서 넣기), 함수 목록. 포커스가 떠나거나 Ctrl+Enter, 팝오버가 닫힐 때 반영한다. */
function formulaEditor(dbId, propId) {
  const D = () => dbPageOf(dbId), P = () => { const d = D(); return d && propById(d, propId) }
  const dbp = D(), p = P()
  const ta = h('textarea', { class: 'fx-in', rows: '3', spellcheck: 'false', placeholder: tt('e.g. prop("Price") * prop("Quantity")'), 'aria-label': tt('Formula') })
  ta.value = str(p.expr)
  const msg = h('div', { class: 'fx-msg' })
  const check = () => {
    const d = D(), r = d ? formulaCheck(d, ta.value) : {}
    msg.className = 'fx-msg' + (r.error ? ' err' : '')
    msg.textContent = r.error ? '⚠ ' + r.error : r.sample || tt('Write an expression that calculates from other properties')
  }
  const save = () => { const x = P(); if (x && x.type === 'formula' && ta.value !== str(x.expr)) commit(() => { const y = P(); if (y) { y.expr = ta.value; fixViewsOf(D()) } }) }
  const ins = (text, back = 0) => { ta.focus(); ta.setRangeText(text, ta.selectionStart, ta.selectionEnd, 'end'); if (back) { const at = ta.selectionStart - back; ta.setSelectionRange(at, at) } check() }
  ta.addEventListener('input', check)
  ta.addEventListener('change', save)
  ta.addEventListener('keydown', (e) => {
    if (e.isComposing || e.keyCode === 229) return
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); save(); check() }
  })
  if (pop) pop.onClose = save // 바깥을 눌러 닫을 때도 쓰던 식을 반영
  check()
  const chips = dbp.db.props.filter((x) => x.id !== propId && x.type !== 'button').map((x) => h('button', { class: 'fx-chip', type: 'button', title: tt('Insert into formula'), onmousedown: (e) => e.preventDefault(),
    onclick: () => ins(`prop("${x.name.replace(/(["\\])/g, '\\$1')}")`) }, h('span', { class: 'pi' }, typeIcon(x.type)), x.name))
  const fns = FX_HELP.map(([sig, desc]) => h('button', { class: 'fx-fn', type: 'button', title: tt('Insert into formula'), onmousedown: (e) => e.preventDefault(),
    onclick: () => { const name = sig.slice(0, sig.indexOf('(')); ins(name + '()', sig.endsWith('()') ? 0 : 1) } }, h('code', null, sig), h('span', { class: 'faint' }, desc)))
  return h('div', { class: 'fx-ed' }, h('div', { class: 'sec' }, tt('Formula')), ta, msg,
    h('div', { class: 'sec' }, tt('Properties — click to insert')), h('div', { class: 'fx-chips' }, chips),
    h('details', { class: 'fx-help' }, h('summary', null, tt('Functions and operators')),
      h('div', { class: 'faint pad hint' }, tt('+ − * / % ^ · == != > >= < <= · and or not · condition ? if true : if false · "text" · true false')), fns))
}
/** 관계형 칸: 대상 DB의 행 고르기(검색 · 여러 개 · 새 행 만들기) */
function openRelationPop(dbId, rowId, propId, anchor) {
  return openRelationPicker(dbId, [rowId], propId, anchor)
}
function openRelationPicker(dbId, rowIds, propId, anchor, bulk = false) {
  let q = ''
  const ctx = () => {
    const dbp = dbPageOf(dbId), p = dbp && propById(dbp, propId)
    const sources = rowIds.map(pageById).filter((row) => row && row.parent === dbId)
    return p?.type === 'relation' && sources.length ? { p, sources } : null
  }
  const toggle = (id) => {
    commit(() => {
      const y = ctx()
      if (!y) return
      const values = y.sources.map((row) => relIds(row, y.p))
      const remove = values.every((ids) => ids.includes(id))
      y.sources.forEach((row, i) => {
        const ids = values[i]
        if (ids.includes(id) !== remove) return
        setPropVal(row, y.p, remove ? ids.filter((k) => k !== id) : [...ids, id])
      })
    })
    rebuildPop()
  }
  const create = (title) => {
    q = ''
    commit(() => {
      const y = ctx(), t = y && dbPageOf(y.p.db)
      if (!t) return
      const nr = newRowPage(t.id)
      nr.title = title
      insertRowPage(t.id, nr)
      dbCacheClear()
      for (const row of y.sources) setPropVal(row, y.p, [...relIds(row, y.p), nr.id])
    })
    rebuildPop()
  }
  openPop(anchor, () => {
    const x = ctx()
    if (!x) return null
    const t = dbPageOf(x.p.db)
    if (!t) return h('div', { class: 'faint pad' }, tt('No database to link to. Click the property name to choose a target database.'))
    const counts = new Map()
    for (const row of x.sources) for (const id of relIds(row, x.p)) counts.set(id, (counts.get(id) || 0) + 1)
    const cur = [...counts.keys()].filter((id) => counts.get(id) === x.sources.length), rows = dbRows(t)
    const label = (r) => [h('span', { class: 'li-ic' }, pageIcon(r)), h('span', { class: 'rt' }, r.title || tt('Untitled'))]
    const input = h('input', { type: 'text', class: 'oq', placeholder: tt('Search rows in “{db}”', { db: t.title || tt('Untitled') }), value: q })
    const curBox = h('div', { class: 'cur' }, cur.map(pageById).map((r) => h('span', { class: 'db-rel' }, pageIcon(r), ' ', r.title || tt('Untitled'),
      h('b', { class: 'x', title: tt('Open this row'), onmousedown: (e) => e.preventDefault(), onclick: (e) => relChipClick(e, r.id) }, svgIcon('arrow-up-right')),
      h('b', { class: 'x', title: tt('Unlink'), onmousedown: (e) => e.preventDefault(), onclick: () => toggle(r.id) }, svgIcon('x')))))
    const list = h('div', { class: 'olist rel' })
    const footer = h('div', { class: 'acts' })
    let hits = []
    const paint = () => { // 입력칸은 그대로 두고 목록만 다시 그린다(한글 조합이 끊기지 않게)
      const ql = q.trim().toLowerCase()
      hits = rows.filter((r) => !ql || (r.title || '').toLowerCase().includes(ql))
      list.replaceChildren(...hits.slice(0, 100).map((r) => h('div', { class: 'oi', onmousedown: (e) => e.preventDefault(), onclick: () => toggle(r.id) }, label(r), cur.includes(r.id) ? h('span', { class: 'ck' }, svgIcon('check')) : null)))
      if (hits.length > 100) list.append(h('div', { class: 'faint pad' }, tt('… {n} more — search to narrow down', { n: hits.length - 100 })))
      if (bulk) {
        const title = q.trim()
        const canCreate = title && !hits.some((r) => (r.title || '').trim().toLowerCase() === ql)
        footer.replaceChildren()
        footer.hidden = !canCreate
        if (canCreate) footer.append(popBtn(tt('＋ Create “{name}” in {db}', { db: t.title || tt('Untitled'), name: title }), () => create(title)))
      } else if (q.trim()) list.append(h('div', { class: 'oi', onmousedown: (e) => e.preventDefault(), onclick: () => create(q.trim()) }, h('span', { class: 'faint' }, ico(tt('＋ New row') + ' ')), h('span', { class: 'rt' }, q.trim())))
      else if (!hits.length) list.append(h('div', { class: 'faint pad' }, tt('No rows. Type a name to create one.')))
    }
    paint()
    input.addEventListener('input', () => { q = input.value; paint() })
    input.addEventListener('keydown', (e) => {
      if (e.isComposing || e.keyCode === 229) return
      if (e.key === 'Enter' && q.trim()) {
        e.preventDefault()
        const exact = bulk && hits.find((r) => (r.title || '').trim().toLowerCase() === q.trim().toLowerCase())
        if (exact) toggle(exact.id)
        else if (!bulk && hits.length === 1) toggle(hits[0].id)
        else if (bulk || !hits.length) create(q.trim())
      }
      else if (e.key === 'Backspace' && !input.value && cur.length) { e.preventDefault(); toggle(cur[cur.length - 1]) }
    })
    const clear = bulk && counts.size ? popBtn(tt('Clear value'), () => {
      popCommit(() => {
        const y = ctx()
        if (y) for (const row of y.sources) setPropVal(row, y.p, [])
      })
    }) : null
    return h('div', { class: 'opop' }, curBox, input, h('div', { class: 'sec' }, tt('Select rows to link (multiple)')), list, bulk ? footer : null, clear)
  }, { focus: '.oq', cls: bulk ? 'bulk-rel' : 'wide' })
}
/** 파일 칸: 올리기(이 파일에 담기) · 링크로 추가 · 이름 바꾸기 · 열기 · 내려받기 · 삭제 */
function openFilesPop(dbId, rowId, propId, anchor) {
  const ctx = () => { const dbp = dbPageOf(dbId), row = pageById(rowId), p = dbp && propById(dbp, propId); return dbp && row && p ? { dbp, row, p } : null }
  const edit = (fn) => popCommit(() => { const y = ctx(); if (y) setPropVal(y.row, y.p, fn(fileList(y.row, y.p))) })
  openPop(anchor, () => {
    const x = ctx()
    if (!x) return null
    const files = fileList(x.row, x.p), box = h('div', { class: 'filepop' })
    files.forEach((f, i) => {
      const href = fileHref(f), nm = h('input', { type: 'text', value: f.name, 'aria-label': tt('File name') })
      bindTextCommit(nm, () => { const y = ctx(); return y ? (fileList(y.row, y.p)[i] || {}).name || '' : '' }, (v) => { const y = ctx(); if (!y || !v.trim()) return; const l = fileList(y.row, y.p); if (l[i]) { l[i].name = v.trim(); setPropVal(y.row, y.p, l) } })
      box.append(h('div', { class: 'row fitem' },
        isImageFile(f) && href ? h('img', { class: 'fthumb', src: href, alt: '', referrerpolicy: 'no-referrer' }) : h('span', { class: 'fthumb' }, svgIcon('paperclip')),
        nm, h('span', { class: 'faint fsz', title: f.src.startsWith('asset:') ? tt('Embedded in this file') : f.src }, f.src.startsWith('asset:') ? (f.size != null ? fmtSize(f.size) : tt('Embedded')) : tt('Link')),
        popBtn(tt('Open'), () => openFile(f)), popBtn('⤓', () => downloadFile(f), 'x'), popBtn('×', () => edit((l) => l.filter((_, k) => k !== i)), 'x')))
    })
    if (!files.length) box.append(h('div', { class: 'faint pad' }, tt('No files')))
    const link = h('input', { type: 'text', class: 'pq flink', placeholder: tt('https://… or a path relative to this HTML file'), 'aria-label': tt('Add as link') })
    const addLink = () => { const src = safeFileSrc(link.value); if (!src) { if (link.value.trim()) toast(tt("This address can't be used")); return } edit((l) => [...l, { name: fileNameOf(src), src }]) }
    link.addEventListener('keydown', (e) => { if (e.isComposing || e.keyCode === 229) return; if (e.key === 'Enter') { e.preventDefault(); addLink() } })
    box.append(popBtn(tt('⤒ Upload a file — embed it in this HTML file'), () => pickAnyFiles((fl) => addFiles(dbId, rowId, propId, fl)), 'wide'),
      h('div', { class: 'sec' }, tt('Add as link (not embedded)')), h('div', { class: 'row' }, link, popBtn(tt('Add'), addLink)),
      h('div', { class: 'faint pad hint' }, tt('Embedded files make this HTML file bigger (up to {size} per file). Add large files as links.', { size: fmtSize(FILE_MAX) })))
    return box
  }, { cls: 'wide' })
}
function insertProp(dbId, refId, after, viewId) {
  closePop()
  const np = { id: uid('c'), name: DB_TYPES.text.label, type: 'text' } // 이름이 유형 이름과 같으면 유형을 바꿀 때 이름도 따라 바뀐다
  dbCommit(() => { const d = dbPageOf(dbId); const i = d.db.props.findIndex((p) => p.id === refId); d.db.props.splice(Math.max(1, i + after), 0, np); orderInsert(dbId, viewId, np.id, refId, after) })
  openNewPropMenu(dbId, np.id, viewId)
}
function addProp(dbId, anchor, viewId) {
  if (dbLockGuard(dbId)) return
  const np = { id: uid('c'), name: DB_TYPES.text.label, type: 'text' } // 이름이 유형 이름과 같으면 유형을 바꿀 때 이름도 따라 바뀐다
  dbCommit(() => { dbPageOf(dbId).db.props.push(np) })
  openNewPropMenu(dbId, np.id, viewId)
}
function openNewPropMenu(dbId, propId, viewId) {
  const a = document.querySelector(`.db[data-db="${CSS.escape(dbId)}"] .db-th[data-prop="${CSS.escape(propId)}"]`)
    || Array.from(document.querySelectorAll('.db-props .k')).pop()
  if (a) { a.scrollIntoView({ block: 'nearest', inline: 'nearest' }); openPropMenu(dbId, propId, a, viewId); const n = pop && pop.el.querySelector('.pname'); if (n) n.select() }
}
function duplicateProp(dbId, propId) {
  const d = dbPageOf(dbId), p = propById(d, propId)
  const copy = { ...JSON.parse(JSON.stringify(p)), id: uid('c'), name: tt('{name} (copy)', { name: p.name }) }
  const idMap = new Map()
  if (copy.options) copy.options = copy.options.map((o) => { const nid = uid('o'); idMap.set(o.id, nid); return { ...o, id: nid } })
  if (copy.defaultOption) {
    copy.defaultOption = idMap.get(p.defaultOption)
    if (copy.defaultOption && p.defaultBackfilled === p.defaultOption) copy.defaultBackfilled = copy.defaultOption
    else delete copy.defaultBackfilled
  }
  delete copy.pair // 관계형 사본은 한쪽 방향(짝 속성은 원본의 것)
  d.db.props.splice(d.db.props.indexOf(p) + 1, 0, copy)
  for (const r of dbRows(d)) {
    const v = r.props && r.props[propId]
    if (v == null) continue
    r.props[copy.id] = Array.isArray(v) ? v.map((k) => (isObj(k) ? { ...k } : idMap.get(k) || k)) : idMap.get(v) || v
  }
  dbCacheClear()
}
function deleteProp(dbId, propId) {
  const d = dbPageOf(dbId), gone = propById(d, propId)
  if (gone && gone.type === 'relation') unpairRelation(d, gone, false) // 짝 속성은 한쪽 방향 관계로 남긴다
  hierDropProp(d, propId)
  d.db.props = d.db.props.filter((p) => p.id !== propId)
  for (const r of [...dbRows(d), ...dbTemplates(d)]) if (r.props) delete r.props[propId]
  for (const x of d.db.props) if (x.type === 'button' && isObj(x.action) && Array.isArray(x.action.sets)) x.action.sets = x.action.sets.filter((s) => s.prop !== propId) // 버튼이 바꾸던 속성
  dbCacheClear() // 이 속성을 쓰던 수식·롤업의 결과 유형이 바뀔 수 있다(dbViewFix가 새로 계산해 본다)
  for (const v of dbAllViews(d)) {
    if (v.cover === propId) delete v.cover
    v.sorts = v.sorts.filter((s) => s.prop !== propId)
    v.filters = filterPrune(v.filters, (f) => f.prop !== propId) // 묶음 안의 조건까지
    v.hidden = v.hidden.filter((x) => x !== propId)
    delete v.widths[propId]
    if (Array.isArray(v.order)) { v.order = v.order.filter((x) => x !== propId); if (!v.order.length) delete v.order }
    if (v.group === propId) delete v.group
    if (v.date === propId) delete v.date
    viewDropPropExtra(v, propId)
    viewRepick(d.db, v)
    dbViewFix(d.db, v)
  }
}
/** 보기가 꼭 있어야 하는 속성(보드의 그룹, 캘린더·타임라인의 날짜)이 없어졌으면 남은 속성 가운데서 다시 고른다. 새로 만들지는 않는다(없으면 보기가 안내 문구를 보여 준다). */
function viewRepick(db, v) {
  if (v.type === 'board' && !db.props.some((p) => p.id === v.group)) { const g = db.props.find((p) => p.type === 'status') || db.props.find((p) => p.type === 'select'); if (g) { v.group = g.id; delete v.groupCfg } }
  if ((v.type === 'calendar' || v.type === 'timeline') && !db.props.some((p) => p.id === v.date && p.type === 'date')) {
    const dp = db.props.find((p) => p.type === 'date')
    if (dp) { v.date = dp.id; if (isObj(v.timeline) && v.timeline.end === dp.id) delete v.timeline.end } else delete v.date
  }
}
/** 속성 유형을 바꾼 뒤(commit 안에서): 모든 보기(링크된 보기 포함)에서 그 속성에 걸린 필터·그룹 설정·차트·타임라인·양식·갤러리 설정 가운데 새 유형과 맞지 않는 것을 정리한다. */
function viewsAfterConvert(dbp, p) {
  dbCacheClear() // 이 속성을 쓰는 수식·롤업의 결과 유형도 바뀔 수 있다
  for (const v of dbAllViews(dbp)) {
    v.filters = filterPrune(v.filters, (f) => f.prop !== p.id) // 조건의 연산·값은 유형마다 다르다(묶음 안의 조건까지)
    for (const [gk, ck] of [['group', 'groupCfg'], ['subGroup', 'subGroupCfg']]) { // 묶는 법·구간·접은/숨긴 그룹의 키는 유형마다 다르다
      if (v[gk] !== p.id || !isObj(v[ck])) continue
      for (const k of ['by', 'step', 'collapsed', 'hidden']) delete v[ck][k]
      if (!Object.keys(v[ck]).length) delete v[ck]
    }
    if (v.cover === p.id && p.type !== 'files') delete v.cover
    if (isObj(v.chart) && v.chart.y === p.id && opKind(p) !== 'number') delete v.chart.y
    if (isObj(v.timeline) && v.timeline.end === p.id && p.type !== 'date') delete v.timeline.end
    if (isObj(v.form) && Array.isArray(v.form.fields) && !editableProp(p)) v.form.fields = v.form.fields.filter((q) => q.prop !== p.id)
    if ((v.type === 'calendar' || v.type === 'timeline') && v.date === p.id && p.type !== 'date') viewRepick(dbp.db, v) // 남은 날짜 속성이 있으면 그것으로(없으면 아래에서 새로 만든다)
    ensureViewDeps(dbp.db, v)
  }
}

/** i = 맨 위 순번 또는 묶음 안까지의 경로(filterAt) */
function filterValueControl(dbId, viewId, i, p, f) {
  if (NO_VALUE_OPS.has(f.op)) return null
  const setV = (val) => popCommit(() => { const v = viewOf(dbId, viewId), x = v && filterAt(v, i); if (x) x.value = val })
  const kind = opKind(p)
  if (kind === 'option' || kind === 'multi') return popSel([['', PERSON_TYPES.has(p.type) ? tt('— Person —') : tt('— Option —')], ...(p.type === 'status' ? Object.entries(STATUS_GROUPS).map(([g, name]) => ['g:' + g, tt('Group: {name}', { name })]) : []), ...propOpts(p).map((o) => [o.id, o.name || ' '])], f.value, setV)
  if (kind === 'date') {
    if (isRelDate(f.value)) return h('span', { class: 'row' }, h('span', { class: 'pill' }, DATE_REL[f.value][0]), popBtn('×', () => setV(''), 'x'))
    const d = h('input', { type: 'date', value: datePart(f.value) })
    d.addEventListener('change', () => setV(d.value))
    // 상대 날짜(오늘 · 1주 전 …): 거를 때마다 오늘을 기준으로 푼다
    const rel = popSel([['', tt('Relative…', null, 'date')], ...Object.entries(DATE_REL).map(([k, r]) => [k, r[0]])], '', (k) => { if (k) setV(k) })
    rel.classList.add('rel')
    rel.title = tt('A date counted from today')
    return h('span', { class: 'row' }, d, rel)
  }
  const t = h('input', { type: 'text', class: 'fv', value: String(f.value ?? ''), placeholder: tt('Value'), inputmode: kind === 'number' ? 'decimal' : null })
  bindTextCommit(t, () => { const v = viewOf(dbId, viewId); return String(((v && filterAt(v, i)) || {}).value ?? '') }, (val) => {
    const v = viewOf(dbId, viewId), x = v && filterAt(v, i)
    if (x) x.value = kind === 'number' ? (parseNum(val) ?? '') : val
  })
  return t
}
function openFilterPop(dbId, viewId, anchor) {
  if (viewLockGuard(dbId, viewId)) return
  openPop(anchor, () => {
    const view = viewOf(dbId, viewId)
    if (!view) return null
    const box = h('div', { class: 'fpop' })
    if (!view.filters.length) box.append(h('div', { class: 'faint pad' }, tt('No filters. All rows are shown.')))
    box.append(filterListEl(dbId, viewId, []))
    if (view.filters.length) box.append(h('div', { class: 'acts' }, popBtn(tt('Remove all filters'), () => {
      popCommit(() => {
        const v = viewOf(dbId, viewId)
        v.filters = []
        delete v.filterOp
        DBUI.filterChips.delete(dbChipUiKey({ id: dbId }, v))
      })
    })))
    return box
  }, { cls: 'wide fwide' })
}
function openSortPop(dbId, viewId, anchor) {
  if (viewLockGuard(dbId, viewId)) return
  openPop(anchor, () => {
    const dbp = dbPageOf(dbId), view = viewOf(dbId, viewId)
    if (!view) return null
    const box = h('div', { class: 'spop' })
    if (!view.sorts.length) box.append(h('div', { class: 'faint pad' }, tt('No sorts. Rows appear in manual order.')))
    view.sorts.forEach((s, i) => {
      box.append(h('div', { class: 'row' },
        popSel(dbp.db.props.filter((x) => x.type !== 'button' || x.id === s.prop).map((x) => [x.id, x.name, DB_TYPES[x.type].icon]), s.prop, (pid) => popCommit(() => { viewOf(dbId, viewId).sorts[i].prop = pid })),
        popSel([['asc', tt('Ascending')], ['desc', tt('Descending')]], s.desc ? 'desc' : 'asc', (d) => popCommit(() => { viewOf(dbId, viewId).sorts[i].desc = d === 'desc' })),
        popBtn('×', () => popCommit(() => { viewOf(dbId, viewId).sorts.splice(i, 1) }), 'x')))
    })
    const unused = dbp.db.props.find((x) => !view.sorts.some((s) => s.prop === x.id))
    if (unused) box.append(popBtn(tt('+ Add a sort'), () => popCommit(() => { const v = viewOf(dbId, viewId); const u = dbPageOf(dbId).db.props.find((x) => !v.sorts.some((s) => s.prop === x.id)); if (u) v.sorts.push({ prop: u.id, desc: false }) }), 'wide'))
    return box
  }, { cls: 'wide' })
}

/** 보기 설정: 이름·레이아웃·그룹/날짜 기준·속성 표시·복제·삭제·CSV */
function openViewSettings(dbId, viewId, anchor, initialSection = '') {
  const edit = S.mode === 'edit' && !viewLocked(dbId, viewId), at = anchor.getBoundingClientRect()
  const origin = { getBoundingClientRect: () => at }
  const labels = { layout: tt('Layout'), visibility: tt('Property visibility'), properties: tt('Edit property') }
  let section = edit ? initialSection : ''
  const select = (next, focus) => {
    section = next
    pop.focus = focus
    pop.el.scrollTop = 0
    rebuildPop()
  }
  openPop(anchor, () => {
    const dbp = dbPageOf(dbId), view = viewOf(dbId, viewId)
    if (!dbp || !view) return null
    const box = h('div', { class: 'vpop' })
    const entry = (id, icon, label, value, onclick, submenu = true) => h('button', {
      class: 'pb vsetting', type: 'button', dataset: { setting: id }, onclick
    }, h('span', { class: 'vsetting-icon' }, svgIcon(icon)), h('span', { class: 'vsetting-label' }, label),
    value === '' ? null : h('span', { class: 'vsetting-value' }, value),
    submenu ? h('span', { class: 'vsetting-chevron' }, svgIcon('chevron-right')) : null)
    const headerButton = (cls, label, icon, onclick) => h('button', { type: 'button', class: cls, title: label, 'aria-label': label, onclick }, svgIcon(icon))
    box.append(h('div', { class: 'vsettings-head' },
      section ? headerButton('vsettings-back', tt('Previous'), 'arrow-left', () => select('', `[data-setting="${section}"]`)) : null,
      h('span', null, labels[section] || tt('View settings')),
      headerButton('vsettings-close', tt('Close'), 'x', closePop)))
    if (edit && section === 'layout') {
      box.append(h('div', { class: 'layouts' }, Object.entries(VIEW_TYPES).map(([t, d]) => h('button', { class: 'lay' + (t === view.type ? ' on' : ''), type: 'button', onmousedown: (e) => e.preventDefault(),
        onclick: () => popCommit(() => { const v = viewOf(dbId, viewId); if (v.name === VIEW_TYPES[v.type].label) v.name = d.label; v.type = t; ensureViewDeps(dbPageOf(dbId).db, v) }) }, h('span', null, uiIcon(d.icon)), d.label))))
      if (view.type === 'gallery') {
        const fs = dbp.db.props.filter((p) => p.type === 'files')
        box.append(h('label', { class: 'row' }, h('span', { class: 'lb' }, tt('Preview')), popSel([['', tt('Note cover · content')], ...fs.map((p) => [p.id, `📎 ${p.name}`]), ['none', tt('None')]], view.cover || '',
          (c) => popCommit(() => { const v = viewOf(dbId, viewId); if (c) v.cover = c; else delete v.cover }))))
        box.append(h('label', { class: 'row' }, h('span', { class: 'lb' }, tt('Card size')), popSel([['small', tt('Small')], ['', tt('Medium')], ['large', tt('Large')]], view.card || '',
          (c) => popCommit(() => { const v = viewOf(dbId, viewId); if (c) v.card = c; else delete v.card }))))
      }
      if (view.type === 'feed') box.append(feedSettingsRow(dbId, viewId))
      if (view.type === 'calendar') {
        const ds = dbp.db.props.filter((p) => p.type === 'date')
        box.append(h('label', { class: 'row' }, h('span', { class: 'lb' }, tt('Date field')), popSel(ds.map((p) => [p.id, p.name]), view.date, (d) => popCommit(() => { viewOf(dbId, viewId).date = d }))))
      }
      box.append(openModeRow(dbId, viewId))
      viewSettingsExtra(box, dbId, viewId)
      return box
    }
    const props = orderedProps(dbp, view).filter((p) => p.type !== 'title')
    if (edit && section === 'visibility') {
      for (const p of props) {
        const ck = h('input', { type: 'checkbox' })
        ck.checked = !view.hidden.includes(p.id)
        ck.addEventListener('change', () => popCommit(() => { const v = viewOf(dbId, viewId); v.hidden = v.hidden.filter((x) => x !== p.id); if (!ck.checked) v.hidden.push(p.id) }))
        box.append(propOrderRow(h('label', { class: 'row ptog' }, ck, h('span', { class: 'pi' }, typeIcon(p.type)), p.name), dbId, viewId, p.id))
      }
      return box
    }
    if (edit && section === 'properties') {
      for (const p of orderedProps(dbp, view)) {
        box.append(entry(p.id, DB_TYPES[p.type].icon, p.name, '', () => openPropMenu(dbId, p.id, origin, viewId)))
      }
      return box
    }
    if (edit) {
      const name = h('input', { type: 'text', class: 'vname', value: view.name, 'aria-label': tt('View name') })
      bindTextCommit(name, () => (viewOf(dbId, viewId) || {}).name, (val) => { const v = viewOf(dbId, viewId); if (v) v.name = val.trim() || VIEW_TYPES[v.type].label })
      box.append(h('div', { class: 'vsettings-name' }, uiIcon(VIEW_TYPES[view.type].icon), name),
        entry('layout', 'layout-grid', labels.layout, VIEW_TYPES[view.type].label, () => select('layout', '.vsettings-back')))
      if (props.length && !VIEW_SETTINGS[view.type]) {
        box.append(entry('visibility', 'eye', labels.visibility, String(props.filter((p) => !view.hidden.includes(p.id)).length),
          () => select('visibility', '.vsettings-back')))
      }
      box.append(entry('filter', 'list-filter', tt('Filter'), view.filters.length || '', () => openFilterPop(dbId, viewId, origin)),
        entry('sort', 'arrow-left-right', tt('Sort'), view.sorts.map((s) => propById(dbp, s.prop)?.name).filter(Boolean).join(', '),
          () => openSortPop(dbId, viewId, origin)))
      if (GROUP_VIEWS.has(view.type)) {
        const gp = propById(dbp, view.group), sp = propById(dbp, view.subGroup)
        box.append(entry('group', 'rows-3', tt('Group'), gp ? gp.name + (sp ? ' › ' + sp.name : '') : '',
          () => openGroupPop(dbId, viewId, origin)))
      }
      box.append(h('div', { class: 'sec vsettings-section' }, tt('Data source settings')),
        S.pageId !== dbId ? entry('source', 'database', tt('Database'), dbp.title, () => { closePop(); go(dbId) }, false) : null,
        entry('properties', 'list', labels.properties, '', () => select('properties', '.vsettings-back')),
        entry('automation', 'zap', tt('Automations'), '', () => openAutomations(dbId, origin)))
      hierSettingsRows(box, dbId, viewId, at) // 하위 항목 · 종속성
    }
    const acts = h('div', { class: 'acts' })
    if (edit) {
      acts.append(popBtn(tt('⧉ Duplicate view'), () => { closePop(); const nv = { ...JSON.parse(JSON.stringify(view)), id: uid('v'), name: tt('{name} (copy)', { name: view.name }) }; const key = viewKey(dbId, viewId); dbCommit(() => { const l = viewList(dbId, viewId); l.splice(l.findIndex((v) => v.id === viewId) + 1, 0, nv) }); DBUI.view.set(key, nv.id); refreshDb(dbId) }))
      if (viewList(dbId, viewId).length > 1) acts.append(popBtn(tt('🗑 Delete view'), () => { closePop(); dbCommit(() => { const l = viewList(dbId, viewId), i = l.findIndex((v) => v.id === viewId); if (i >= 0 && l.length > 1) l.splice(i, 1) }) }, 'danger'))
    }
    acts.append(popBtn(tt('⤓ Export as CSV'), () => { closePop(); exportCsv(dbId, viewId) }))
    if (edit) acts.append(popBtn(tt('⤒ Import CSV (add rows)'), () => { closePop(); pickFile('.csv,.tsv,text/csv,text/plain', (text) => importCsv(dbId, text)) }))
    if (edit) acts.append(popBtn(tt('⇄ Merge CSV (map columns · update)'), () => { closePop(); pickFile('.csv,.tsv,text/csv,text/plain', (text) => mergeCsv(dbId, text)) }))
    if (!edit && S.pageId !== dbId) acts.append(popBtn(tt('↗ Open as full note'), () => { closePop(); go(dbId) }))
    box.append(acts)
    if (S.mode === 'edit') box.append(entry('lock', 'lock', dbp.locked ? tt('Unlock database') : tt('Lock database'), '',
      () => { closePop(); setPageLook(dbId, 'locked', !dbp.locked) }, false))
    return box
  }, { cls: 'view-settings' })
}
function openAddView(dbId, anchor) {
  const lk = lkOf(anchor)
  if (viewLockGuard(dbId, lk ? ((linkedBlock(lk) || { views: [] }).views[0] || {}).id : '')) return
  openMenu(anchor.getBoundingClientRect(), [{ section: tt('Add view') }, ...Object.entries(VIEW_TYPES).map(([t, d]) => ({ label: d.label, icon: d.icon, action: () => {
    const nv = makeView(t, dbPageOf(dbId).db.props)
    dbCommit(() => { const d = dbPageOf(dbId), b = lk ? linkedBlock(lk) : null; ensureViewDeps(d.db, nv); if (b && b.db !== d.id) nv.db = d.id; dbViews(d, lk).push(nv) }) // 원본이 여러 개인 링크된 보기: 지금 탭의 원본으로
    DBUI.view.set(lk || dbId, nv.id)
    refreshDb(dbId)
  } }))], { keyboard: true })
}

