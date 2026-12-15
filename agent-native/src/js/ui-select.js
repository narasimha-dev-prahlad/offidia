// ---- Select field (<select>): expand as an app menu instead of the OS list -------------------------
// The <select> still owns the value and change events (arrow-key changes and automation's selectOption still work).
// Only the expanded list's appearance changes: OS lists had uneven symbol/emoji widths, so text looked jagged.
// The app menu has a fixed icon-column width and a ✓ on the current value. Option icons come via data-ic (icon name).
let selMenu = null // { s, m } select field currently expanded as a menu
let selSkip = false // pressed the expanded field again: only close
const selUsable = (s) => s instanceof HTMLSelectElement && !s.multiple && !(s.size > 1) && !s.disabled && !s.classList.contains('native')
function selInit() {
  document.addEventListener('mousedown', (e) => {
    const s = e.target
    if (e.button !== 0 || !selUsable(s)) return
    e.preventDefault() // do not open the OS list
    s.focus({ preventScroll: true })
    selSkip = !!(menu && selMenu && selMenu.m === menu && selMenu.s === s) // outside-press handling (events.js) already closes it
  }, true)
  document.addEventListener('click', (e) => {
    const s = e.target
    if (!selUsable(s)) return
    if (selSkip) { selSkip = false; return }
    openSelMenu(s)
  }, true)
  // If a dialog (.modal-back) is up, global key handling never reaches the menu, so handle it here first
  window.addEventListener('keydown', (e) => {
    if (selMenu && menu && selMenu.m === menu) {
      const n = menu.items.length
      const stop = () => { e.preventDefault(); e.stopImmediatePropagation() }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { stop(); if (n) setActive((menu.active + (e.key === 'ArrowDown' ? 1 : n - 1)) % n) }
      else if (e.key === 'Home' || e.key === 'End') { stop(); if (n) setActive(e.key === 'Home' ? 0 : n - 1) }
      else if (e.key === 'Enter' || e.key === ' ') { stop(); pickMenu(menu.active) }
      else if (e.key === 'Escape') { stop(); closeMenu() }
      else if (e.key === 'Tab') closeMenu()
      return
    }
    const s = e.target
    if (!selUsable(s)) return
    if (e.key === ' ' || e.key === 'Enter' || e.key === 'F4' || (e.altKey && (e.key === 'ArrowDown' || e.key === 'ArrowUp'))) {
      e.preventDefault(); e.stopImmediatePropagation(); openSelMenu(s)
    }
  }, true)
  // If the value changes outside the menu (arrow keys · automation), the expanded list is stale
  document.addEventListener('change', (e) => { if (selMenu && menu && selMenu.m === menu && e.target === selMenu.s) closeMenu() }, true)
}
function openSelMenu(s) {
  const items = []
  const add = (o) => {
    if (o.hidden) return
    items.push({ label: o.textContent, icon: o.dataset.ic || '', checked: o.selected, off: o.disabled, action: () => selPick(s, o.value) })
  }
  for (const c of s.children) {
    if (c.tagName === 'OPTGROUP') { items.push({ section: c.label }); for (const o of c.children) add(o) } else if (c.tagName === 'OPTION') add(c)
  }
  if (!items.some((it) => it.icon)) for (const it of items) delete it.icon // if no item has an icon, leave no icon column
  const m = openMenu(s.getBoundingClientRect(), items, { keyboard: true, cls: 'menu-sel', minWidth: s.offsetWidth,
    onClose: () => { if (selMenu && selMenu.m === m) selMenu = null } })
  selMenu = { s, m }
  const cur = m.items.findIndex((it) => it.checked)
  if (cur >= 0) setActive(cur)
}
function selPick(s, v) {
  if (!s.isConnected || s.value === v) return
  s.value = v
  s.dispatchEvent(new Event('input', { bubbles: true }))
  s.dispatchEvent(new Event('change', { bubbles: true }))
}
/** Show the current value's icon on the closed select field too (when the option has data-ic) */
function selShowIcon(s) {
  const o = s.selectedOptions[0], name = o && o.dataset.ic
  s.classList.toggle('has-ic', !!name)
  if (name) s.style.setProperty('--sel-ic', svgIconUrl(name, '#8f8e8a'))
  else s.style.removeProperty('--sel-ic')
}
