// ---- Color ---------------------------------------------------------------------
// Keys (gray…) are color names stored in the document; values are display names
const COLOR_LABEL = { gray: tt('Gray'), brown: tt('Brown'), orange: tt('Orange'), yellow: tt('Yellow'), green: tt('Green'), blue: tt('Blue'), purple: tt('Purple'), pink: tt('Pink'), red: tt('Red') }
function colorItems(apply) {
  const swatch = (style) => h('span', { style: 'font-weight:600;border-radius:3px;padding:0 5px;' + style }, 'A')
  return [
    { section: tt('Text color') },
    { label: tt('Default'), icon: swatch(''), action: () => apply('') },
    ...COLOR_NAMES.map((c) => ({ label: COLOR_LABEL[c], icon: swatch(`color:var(--t-${c})`), action: () => apply(c) })),
    { section: tt('Background color') },
    ...COLOR_NAMES.map((c) => ({ label: tt('{color} background', { color: COLOR_LABEL[c] }), icon: swatch(`background:var(--b-${c})`), action: () => apply(c + '_bg') })),
  ]
}
function setBlockColor(ids, c) {
  commit(() => { for (const id of ids) { const b = blockById(id); if (!b) continue; if (c) b.color = c; else delete b.color } })
  if (BS.ids.length) focusSink()
}
/** Lift node out of ancestor anc: split anc into front/back pieces and unwrap only the middle shell wrapping node. */
function liftOut(node, anc) {
  const r = document.createRange()
  r.setStart(anc, 0)
  r.setEndBefore(node)
  const before = r.extractContents()
  r.setStartAfter(node)
  r.setEnd(anc, anc.childNodes.length)
  const after = r.extractContents()
  const keep = (f) => f.textContent || f.querySelector('br')
  if (keep(before)) { const x = anc.cloneNode(false); x.append(before); anc.before(x) }
  if (keep(after)) { const x = anc.cloneNode(false); x.append(after); anc.after(x) }
  anc.replaceWith(...anc.childNodes)
}
/** Apply a color to the selected text. One color per character: strip other colors inside and outside. '' clears the color. */
function applyInlineColor(c) {
  const el = selectionEditable(), sel = getSelection()
  if (!el || !sel.rangeCount || sel.isCollapsed) return
  const r = sel.getRangeAt(0)
  domEdit(el, () => {
    const w = document.createElement('span')
    w.append(r.extractContents())
    for (const x of w.querySelectorAll('span[data-color]')) x.replaceWith(...x.childNodes)
    r.insertNode(w)
    for (let a = w.parentElement.closest('span[data-color]'); a && el.contains(a); a = w.parentElement.closest('span[data-color]')) liftOut(w, a)
    const nr = document.createRange()
    if (c) { w.setAttribute('data-color', c); nr.selectNodeContents(w) }
    else {
      const first = w.firstChild, last = w.lastChild
      w.replaceWith(...w.childNodes)
      if (!first) return
      nr.setStartBefore(first)
      nr.setEndAfter(last)
    }
    sel.removeAllRanges()
    sel.addRange(nr)
  })
  updateFmt()
}
function openTurnMenu(id, anchor) {
  const b = blockById(id)
  if (!b) return
  openMenu(anchor.getBoundingClientRect(), [{ section: tt('Turn into') }, ...SLASH_ITEMS.filter((it) => TEXT_TYPES.has(it.t) || it.t === 'code')
    .map((it) => ({ label: it.label + (it.t === b.type && !b.toggle ? '  ✓' : ''), icon: it.icon, action: () => turnInto([id], it.t, { focusText: true }) })),
  ...TOGGLE_TURNS.map((it) => ({ label: it.label + (it.t === b.type && b.toggle ? '  ✓' : ''), icon: it.icon, action: () => turnIntoToggleHeading([id], it.t, { focusText: true }) })), pageTurnItem(() => [id])], { keyboard: true })
}
/** Change block type. Only when changing one block while editing its text, keep the caret in that block. */
function turnInto(ids, t, { focusText = false } = {}) {
  const list = ids.map((id) => blockById(id)).filter((b) => b && b.type !== t)
  if (!list.length) return
  commit(() => { for (const b of list) convertBlock(b, t) },
    { focus: focusText && ids.length === 1 && (isRich(t) || t === 'code') ? [ids[0], 'end'] : null })
}
/** Types added to the turn list (block menu · Ctrl+/ · turn menu): toggle headings 1-3 */
const TOGGLE_TURNS = [1, 2, 3].map((n) => ({ t: 'h' + n, label: tt('Toggle heading {n}', { n }), icon: '▸H' + n, kw: `toggle heading h${n} Toggle title heading collapse` }))
function turnIntoToggleHeading(ids, t, { focusText = false } = {}) {
  const list = ids.map((id) => blockById(id)).filter((b) => b && (isRich(b.type) || b.type === 'code') && !(b.type === t && b.toggle))
  if (!list.length) return
  commit(() => { for (const b of list) { if (b.type !== t) convertBlock(b, t); b.toggle = true; b.open = true } },
    { focus: focusText && ids.length === 1 ? [ids[0], 'end'] : null })
}

// ---- Slash color commands ------------------------------------------------------------
// /Red · /Blue background · /red · /red background · /Default · /红色 · /蓝色背景 · /默认 · /赤 · /青の背景 · /デフォルト — change the current block's text/background color.
// Items come from the same colorItems() as the block menu and block command (Ctrl+/); here only lookup by name is added.
// Words the input understands (not translated). English color names are accepted as keys (red…)
const COLOR_ALIAS = { gray: 'Gray Grey grey 灰色 グレー 灰', brown: 'Brown Brown 棕色 褐色 ブラウン 茶色 茶', orange: 'Orange Orange Orange 橙色 オレンジ 橙', // i18n-ignore
  yellow: 'Yellow Yellow Yellow Yellow 黄色 イエロー 黄', green: 'Green Green Green Green 绿色 緑 緑色 グリーン', blue: 'Blue Blue Blue Blue 蓝色 青 青色 ブルー', // i18n-ignore
  purple: 'Purple Purple Purple 紫色 紫 パープル', pink: 'Pink Pink Pink 粉色 粉红色 ピンク 桃色', red: 'Red Red Red Red 红色 赤 赤色 レッド' } // i18n-ignore
/** Attach color commands to slash menu items. If a color name was typed exactly (/Red, /red), put the color first. */
function withColorSlash(q, ctx, base) {
  q = q.trim().toLowerCase().replace(/\s+/g, ' ')
  const all = []
  colorItems((c) => applyColorSlash(c, ctx)).filter((it) => !it.section).forEach((it, i) => {
    // colorItems order: Default, 9 text colors, 9 background colors
    const name = i ? COLOR_NAMES[(i - 1) % COLOR_NAMES.length] : '', bg = i > COLOR_NAMES.length
    const own = name ? [name, ...COLOR_ALIAS[name].split(' ')] : ['Default', 'Default color', 'default', 'none', 'Clear color', 'No color', '默认', '默认颜色', '清除颜色', '无颜色', 'デフォルト', '既定', '色なし', '色をクリア'] // i18n-ignore — input words
    const names = bg ? [...own.flatMap((n) => [n + ' Background', n + 'Background', n + ' background', n + ' bg', n + '背景', n + ' 背景', n + 'の背景', n + '背景色']), name + '_bg'] : own // i18n-ignore — input words
    const hint = name ? (bg ? tt('Background color') : tt('Text color')) : tt('Clear text and background color')
    const generic = bg ? ['Color', 'color', 'Background', 'background', 'bg', '颜色', '背景', '背景色', '色'] : ['Color', 'color', 'Text color', '颜色', '文字颜色', '色', '文字色'] // i18n-ignore — input words
    all.push({ item: { ...it, hint }, names, generic })
  })
  const hit = q ? all.filter((x) => x.names.some((n) => n.includes(q)) || x.generic.some((g) => g.startsWith(q))) : all
  if (!hit.length) return base
  if (!q) return [...base, { section: tt('Color') }, ...hit.map((x) => x.item)]
  const exact = hit.filter((x) => x.names.includes(q))
  return exact.length ? [...exact, ...hit.filter((x) => !exact.includes(x))].map((x) => x.item).concat(base) : [...base, ...hit.map((x) => x.item)]
}
function applyColorSlash(c, ctx) {
  const b = blockById(ctx.id), el = ctx.el
  if (!b || !document.contains(el) || pageLocked()) return
  const end = Math.max(caretOffset(el), ctx.start + 1)
  if (el.textContent[ctx.start] === '/') rangeOf(el, ctx.start, end).deleteContents()
  commit(() => { syncEditable(el); if (c) b.color = c; else delete b.color }, { focus: [b.id, ctx.start] })
}

