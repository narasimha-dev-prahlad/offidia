// ---- Date/time fields: expand in the app's window instead of the browser's calendar/time window ---------------------------
// <input type=date|time> stays as is: value, editing as text (year/month/day/hour/minute fields), input/change events, automation fill.
// Only the expanded window changes. The browser window (blue field, bold-bordered time list) looked different from the app's menus and popovers.
// Dates use a calendar (month navigation · Today · Clear); times use a 15-minute list (AM/PM, ✓ on the current value) shown at the menu spot.
// It uses the menu spot, so an outside press closes it, and a press inside does not close the popover below (.dbpop).
// Pressing the field or Alt+↓ · F4 opens it (hide the browser calendar icon and draw the app icon in the same spot).
let dtMenu = null // { inp, m, view: 1st of the viewed month, at: keyboard-pointed day 'YYYY-MM-DD' } while the calendar is open
let dtSkip = false // pressed the open field again: only close
const dtKind = (el) => (el instanceof HTMLInputElement && (el.type === 'date' || el.type === 'time') && !el.disabled && !el.readOnly && !el.classList.contains('native') ? el.type : null)
const dtOpenFor = (inp) => !!(menu && ((dtMenu && dtMenu.m === menu && dtMenu.inp === inp) || (selMenu && selMenu.m === menu && selMenu.s === inp)))
function dtInit() {
  // Digits come via keypress, arrows/Backspace via keydown: note them so typed changes are recognized (dtTyped)
  document.addEventListener('keydown', dtKeyNote, true)
  document.addEventListener('keypress', dtKeyNote, true)
  document.addEventListener('input', dtKeyNote, true) // Segment commits can lag the keypress (IME): input events extend the typed window
  // Chromium only: other browsers open their own window when the field is pressed, overlapping this one
  if (!(window.CSS && CSS.supports && CSS.supports('selector(::-webkit-calendar-picker-indicator)'))) return
  document.documentElement.classList.add('dt-app')
  const root = document.documentElement.style
  root.setProperty('--ic-calendar', svgIconUrl('calendar', '#8f8e8a'))
  root.setProperty('--ic-clock', svgIconUrl('clock', '#8f8e8a'))
  document.addEventListener('mousedown', (e) => {
    if (e.button !== 0 || !dtKind(e.target)) return
    dtSkip = dtOpenFor(e.target) // outside-press handling (events.js) already closes it
  }, true)
  document.addEventListener('click', (e) => {
    const inp = e.target
    if (!dtKind(inp)) return
    if (dtSkip) { dtSkip = false; return }
    if (!dtOpenFor(inp)) openDtPicker(inp)
  }, true)
  window.addEventListener('keydown', (e) => {
    if (dtMenu && menu && dtMenu.m === menu) { calKeydown(e); return }
    const inp = e.target
    if (!dtKind(inp) || dtOpenFor(inp)) return
    if (e.key === 'F4' || (e.altKey && (e.key === 'ArrowDown' || e.key === 'ArrowUp'))) { // key that opens the browser window
      e.preventDefault(); e.stopImmediatePropagation(); openDtPicker(inp)
    }
  }, true)
  // if edited as text in the field, the expanded window is stale
  document.addEventListener('input', (e) => { if (e.isTrusted && dtKind(e.target) && dtOpenFor(e.target)) closeMenu() }, true)
}
function openDtPicker(inp) {
  if (dtKind(inp) === 'time') openTimeMenu(inp); else openCalendar(inp)
}
function dtSet(inp, v) {
  if (!inp.isConnected || inp.value === v) return
  inp.value = v
  inp.dispatchEvent(new Event('input', { bubbles: true }))
  inp.dispatchEvent(new Event('change', { bubbles: true }))
}

// ---- Typing into a date/time field ----
// The browser fires change for every typed segment (year "2026" arrives as several changes). Rebuilding the popover on each
// recreates the field and loses focus/caret mid-typing. Typed changes therefore only update the value (and the header line),
// and consecutive typing in one field collapses into a single undo step. Picker/calendar picks (dtSet, untrusted=false) rebuild as before.
let dtRun = null // { inp, rev, top } last typed field, doc rev after it, its undo top
let dtKey = null // { el, at } last date/time field keyed in, with event timeStamp
/** Was this change typed into the field? Focus cannot tell (it is briefly empty between segments), so use the recent keypress in that field. */
const dtTyped = (e) => !!(e && e.isTrusted && dtKey && dtKey.el === e.target && e.timeStamp - dtKey.at < 1000)
const dtKeyNote = (e) => { if (dtKind(e.target)) dtKey = { el: e.target, at: e.timeStamp } }
/** Run fn (one undo checkpoint); if the previous typed edit in this field is still the undo top's predecessor, merge into it. */
function dtTypedEdit(inp, fn) {
  const prev = dtRun && dtRun.inp === inp && dtRun.rev === S.rev ? dtRun.top : null
  fn()
  const u = S.undo
  if (prev && u.length >= 2 && u[u.length - 2] === prev) u.pop()
  dtRun = { inp, rev: S.rev, top: u[u.length - 1] }
}
/** Like popCommit, but a typed change (e) does not rebuild the popover. */
const popCommitDt = (e, fn) => { if (dtTyped(e)) dtTypedEdit(e.target, () => commit(fn)); else popCommit(fn) }

// ---- Time: 15-minute list (insert the current value in place if it is off-interval) ----
function openTimeMenu(inp) {
  const cur = /^\d{2}:\d{2}/.test(inp.value) ? inp.value.slice(0, 5) : ''
  const times = []
  for (let m = 0; m < 24 * 60; m += 15) times.push(pad2(Math.floor(m / 60)) + ':' + pad2(m % 60))
  if (cur && !times.includes(cur)) { times.push(cur); times.sort() }
  const items = times.map((t) => ({ label: timeLabel(t), checked: t === cur, action: () => dtSet(inp, t) }))
  const m = openMenu(inp.getBoundingClientRect(), items, { keyboard: true, cls: 'menu-sel menu-time', minWidth: inp.offsetWidth,
    onClose: () => { if (selMenu && selMenu.m === m) selMenu = null } })
  selMenu = { s: inp, m } // if the value changes by keyboard (↑↓ · Enter · Esc) or from outside, closing follows the select field (ui-select.js)
  // current value (or near 9:00 if none) in the middle
  let at = m.items.findIndex((it) => it.checked)
  if (at < 0) { const now = new Date(), q = pad2(now.getHours()) + ':' + pad2(Math.floor(now.getMinutes() / 15) * 15); at = Math.max(0, times.indexOf(q)) }
  setActive(at)
  const row = m.items[at] && m.items[at].row
  if (row) m.el.scrollTop = row.offsetTop - (m.el.clientHeight - row.offsetHeight) / 2
}

// ---- Date: calendar ----
function openCalendar(inp) {
  closeMenu()
  const v = /^\d{4}-\d{2}-\d{2}$/.test(inp.value) ? inp.value : ''
  const base = v ? isoToDate(v) : new Date()
  const el = h('div', { class: 'menu menu-cal', role: 'dialog', 'aria-label': tt('Pick a date'), onmousedown: (e) => e.preventDefault() }) // keep the caret in the field
  const m = { el, items: [], active: 0, keyboard: false, onClose: () => { if (dtMenu && dtMenu.m === m) dtMenu = null } }
  menu = m
  dtMenu = { inp, m, view: new Date(base.getFullYear(), base.getMonth(), 1), at: v || ymd(new Date()) }
  calRender()
  placePopup(el, inp.getBoundingClientRect())
}
const calOk = (inp, k) => !((inp.min && k < inp.min) || (inp.max && k > inp.max))
function calRender(direction = 0) {
  const st = dtMenu, inp = st.inp, view = st.view, today = ymd(new Date()), cur = inp.value
  const nav = (n) => { st.view = new Date(view.getFullYear(), view.getMonth() + n, 1); calRender(n) }
  const grid = h('div', { class: 'dc-grid' }, [0, 1, 2, 3, 4, 5, 6].map((i) => h('span', { class: 'dc-w' }, fmtDow(i))))
  const first = plusDays(view, -view.getDay())
  for (let i = 0; i < 42; i++) {
    const d = plusDays(first, i), k = ymd(d)
    grid.append(h('button', { type: 'button', tabindex: '-1', disabled: !calOk(inp, k), 'data-day': k,
      class: 'dc-day' + (d.getMonth() !== view.getMonth() ? ' out' : '') + (k === today ? ' today' : '') + (k === cur ? ' on' : '') + (k === st.at ? ' kb' : ''),
      onclick: () => calPick(k) }, String(d.getDate())))
  }
  const btn = (label, title, onclick, cls = '') => h('button', { type: 'button', tabindex: '-1', class: 'cal-b ' + cls, title, 'aria-label': title, onclick }, label)
  st.m.el.replaceChildren(
    h('div', { class: 'dc-head' },
      btn(svgIcon('chevron-left'), tt('Previous month'), () => nav(-1), 'x'),
      h('span', null, fmtYM(view.getFullYear(), view.getMonth() + 1)),
      btn(svgIcon('chevron-right'), tt('Next month'), () => nav(1), 'x')),
    grid,
    h('div', { class: 'cal-foot' },
      calOk(inp, today) ? btn(tt('Today'), tt('Set to today'), () => calPick(today)) : h('span'),
      !inp.required && cur ? btn(tt('Clear'), tt('Clear date'), () => { closeMenu(); dtSet(inp, '') }) : null))
  if (direction) moEnter(grid, direction * 10)
}
function calPick(k) {
  const inp = dtMenu && dtMenu.inp
  if (!inp || !calOk(inp, k)) return
  closeMenu()
  dtSet(inp, k)
}
/** While the calendar is open: ←→ one day, ↑↓ one week, PageUp/Down one month, Home/End week start/end, Enter pick, Esc close */
function calKeydown(e) {
  const st = dtMenu, step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key]
  const stop = () => { e.preventDefault(); e.stopImmediatePropagation() }
  const move = (d) => {
    st.at = ymd(d)
    const next = new Date(d.getFullYear(), d.getMonth(), 1)
    const direction = Math.sign(next - st.view)
    st.view = next
    calRender(direction)
  }
  const at = isoToDate(st.at)
  if (step) { stop(); move(plusDays(at, step)) }
  else if (e.key === 'PageUp' || e.key === 'PageDown') {
    stop()
    const n = e.key === 'PageUp' ? -1 : 1, d = new Date(at.getFullYear(), at.getMonth() + n, 1)
    d.setDate(Math.min(at.getDate(), new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()))
    move(d)
  } else if (e.key === 'Home' || e.key === 'End') { stop(); move(plusDays(at, e.key === 'Home' ? -at.getDay() : 6 - at.getDay())) }
  else if (e.key === 'Enter' || e.key === ' ') { stop(); calPick(st.at) }
  else if (e.key === 'Escape') { stop(); closeMenu() }
  else if (e.key === 'Tab') closeMenu()
}
