// ===================================================================
// E. Popups: menus, slash commands, format toolbar, block menu, drag move, images, emoji
// ===================================================================
let menu = null

// ---- Pressing the opener button of an expanded popup again only closes it ---------------------------------------------
// Popups (menu · popover · icon picker · equation window) close on an outside mousedown, and the opener button opens on click (handle on pointerup)
// So pressing the opener again while open closed it, then immediately reopened it, repeating only the expand motion.
// A popup opened by a press records that button's rect (popOpened); while the popup is up, pressing that spot again,
// at the end of that press, prevents opening at the same spot (popRepress — outside-press handling already closed it, or the opener closes it).
// Select and date fields handle themselves (ui-select.js selSkip · ui-datetime.js dtSkip), so presses on input fields are ignored.
const POP_OPENED = [] // { el: popup, rect: opener button spot, layer: popup containing the button (null for body) }
const POP_LAYER = '.menu, .dbpop, .texpop, .fmtbar, .modal-back'
let popDown = null // start of this press: { layer }
let popEnd = null // end of the press being handled (pointerup · click): { x, y, layer }
let popPress = null // this press re-pressed the opener of the visible popup: { rect, x, y }
const popIn = (r, x, y) => x >= r.left - 1 && x <= r.right + 1 && y >= r.top - 1 && y <= r.bottom + 1
const popSame = (a, b) => Math.abs(a.left - b.left) < 3 && Math.abs(a.top - b.top) < 3 && Math.abs(a.width - b.width) < 3 && Math.abs(a.height - b.height) < 3
function popInit() {
  // window capture: look before the document's outside-press handling (popup closing)
  addEventListener('pointerdown', (e) => {
    popPress = null
    for (let i = POP_OPENED.length - 1; i >= 0; i--) if (!POP_OPENED[i].el.isConnected) POP_OPENED.splice(i, 1)
    const t = e.target instanceof Element ? e.target : null
    const layer = t && t.closest(POP_LAYER)
    popDown = { layer }
    if (!t || e.button !== 0 || t.closest('input, select, textarea')) return
    const hit = POP_OPENED.find((o) => !o.el.contains(t) && o.layer === layer && popIn(o.rect, e.clientX, e.clientY))
    if (hit) popPress = { rect: hit.rect, x: e.clientX, y: e.clientY }
  }, true)
  const end = (e) => {
    const t = e.target instanceof Element ? e.target : null
    let x = e.clientX, y = e.clientY, layer = popDown ? popDown.layer : null
    if (e.type === 'click' && e.detail === 0 && t) { // button pressed by keyboard (Enter · Space): treat as a press at the button's center
      const b = t.getBoundingClientRect()
      x = b.left + b.width / 2; y = b.top + b.height / 2; layer = t.closest(POP_LAYER)
    }
    const cur = popEnd = { x, y, layer }
    setTimeout(() => { if (popEnd === cur) popEnd = null; if (e.type === 'click') popPress = null }, 0)
  }
  addEventListener('pointerup', end, true)
  addEventListener('click', end, true)
}
/** Open popup el at rect: if opened by a press (press inside rect), record it as the opener button.
 *  Reopening at the same spot via an item inside the popup (e.g. reopening the menu after a toggle item) continues the previous entry. */
function popOpened(el, rect) {
  const i = POP_OPENED.findIndex((o) => o.el === el)
  if (i >= 0) POP_OPENED.splice(i, 1)
  const r = { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height }
  const e = popEnd
  if (!e || !(r.width || r.height)) return
  let layer = e.layer
  if (!popIn(r, e.x, e.y)) { const prev = POP_OPENED.find((o) => !o.el.isConnected && popSame(o.rect, r)); if (!prev) return; layer = prev.layer }
  POP_OPENED.push({ el, rect: r, layer })
}
/** Is this opening a re-press of the visible popup's opener? If so, do not open (the caller closes the remaining popup and returns). */
function popRepress(rect) {
  const p = popPress
  if (!p || !popEnd || !rect || !popIn(rect, p.x, p.y) || !popSame(rect, p.rect)) return false
  popPress = null
  return true
}

function placePopup(el, rect) {
  el.style.left = '-9999px'; el.style.top = '0px'
  document.body.append(el)
  const w = el.offsetWidth, ht = el.offsetHeight
  const x = Math.max(8, Math.min(rect.left, innerWidth - w - 8))
  let y = rect.bottom + 6
  if (y + ht > innerHeight - 8) y = Math.max(8, rect.top - ht - 6)
  el.style.left = x + 'px'; el.style.top = y + 'px'
  moOrigin(el, rect) // expand from the opening spot
  popOpened(el, rect)
}
/** Null if closed by re-pressing the opener (do not open the menu) */
function openMenu(rect, items, { onClose, keyboard = false, cls = '', minWidth = 0 } = {}) {
  if (popRepress(rect)) { closeMenu(); return null }
  closeMenu()
  menu = { el: h('div', { class: 'menu' + (cls ? ' ' + cls : ''), role: 'menu' }), items: [], active: 0, onClose, keyboard }
  if (minWidth) menu.el.style.minWidth = Math.round(minWidth) + 'px'
  fillMenu(items)
  placePopup(menu.el, rect)
  return menu
}
function fillMenu(items) {
  const m = menu
  if (m.items.length) m.el.classList.remove('mo-in') // when re-filled after filtering, show immediately without staggered appearance
  m.el.textContent = ''
  m.items = []
  for (const it of items) {
    if (it.section) {
      const sec = h('div', { class: 'sec' }, it.section)
      if (it.sectionRight) sec.append(h('button', { class: 'sec-btn', type: 'button', title: it.sectionRight.title || '', 'aria-label': it.sectionRight.title || '',
        onmousedown: (e) => e.preventDefault(), onclick: (e) => { e.stopPropagation(); closeMenu(); if (it.sectionRight.action) it.sectionRight.action() } }, svgIcon(it.sectionRight.icon || 'plus')))
      m.el.append(sec); continue
    }
    const idx = m.items.length
    if (it.control) {
      it.control.addEventListener('focusin', () => setActive(idx))
      m.items.push({ ...it, row: it.control })
      m.el.append(it.control)
      continue
    }
    // Checked state is the right-side ✓ icon: it.checked, or '  ✓' at the end of the label (old notation)
    let label = it.label, checked = !!it.checked
    if (typeof label === 'string' && /\s+✓$/.test(label)) { label = label.replace(/\s+✓$/, ''); checked = true }
    const hint = it.hint && shortcutLabel(it.hint)
    const row = h('div', { class: 'item' + (it.danger ? ' danger' : '') + (it.off ? ' off' : ''), role: 'menuitem', 'aria-checked': checked ? 'true' : null,
      onmousedown: (e) => e.preventDefault(), onclick: () => { if (!it.off) pickMenu(idx) }, onmousemove: () => { if (m.active !== idx) setActive(idx) } },
    it.icon != null ? h('span', { class: 'ic' }, uiIcon(it.icon)) : null,
    h('span', { class: 'lb' }, label, hint ? h('small', { title: typeof hint === 'string' ? hint : null }, hint) : null),
    checked ? h('span', { class: 'mk' }, svgIcon('check')) : null)
    m.items.push({ ...it, row })
    m.el.append(row)
  }
  if (!m.items.length) m.el.append(h('div', { class: 'empty' }, tt('No results')))
  setActive(0)
}
function setActive(i) {
  if (!menu) return
  menu.items.forEach((it, k) => it.row.classList.toggle('active', k === i))
  menu.active = i
  const row = menu.items[i] && menu.items[i].row
  if (row) row.scrollIntoView({ block: 'nearest' })
}
function pickMenu(i) {
  const it = menu && menu.items[i]
  if (!it || it.off) return
  if (it.control) { it.control.querySelector('input')?.focus(); return }
  closeMenu()
  if (it.action) it.action()
}
function closeMenu() {
  if (!menu) return
  const m = menu
  menu = null
  m.el.remove()
  if (m.onClose) m.onClose()
}
function menuKeydown(e) {
  if (!menu || !menu.keyboard) return false
  if (e.key === 'Tab' && menu.items[menu.active]?.control?.contains(e.target)) {
    e.preventDefault()
    e.target.blur()
    setActive((menu.active + (e.shiftKey ? menu.items.length - 1 : 1)) % menu.items.length)
    return true
  }
  const n = menu.items.length
  if (e.key === 'ArrowDown') { e.preventDefault(); if (n) setActive((menu.active + 1) % n); return true }
  if (e.key === 'ArrowUp') { e.preventDefault(); if (n) setActive((menu.active - 1 + n) % n); return true }
  if (e.key === 'Enter' && menu.items[menu.active]?.control?.contains(e.target) && e.target.closest('button')) return false // focused strip button keeps native Enter click
  if (e.key === 'Enter' || e.key === 'Tab') { if (!n) { closeMenu(); return false } e.preventDefault(); pickMenu(menu.active); return true }
  if (e.key === 'Escape') { e.preventDefault(); closeMenu(); return true }
  return false
}

