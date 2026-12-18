// ---- Icons ----------------------------------------------------------------
// Small on-screen icons drawn with one SVG set (Lucide, icons-data.js — tools/icons.mjs picks only used ones).
// Same size · weight instead of symbols/emoji varying by font, so menu and button text align on one line.
//  - svgIcon(name)     One <svg class="icn"> by name
//  - uiIcon(v)         icon value from menus · sidebar etc.: node as-is, icon name or known symbol as SVG,
//                      rest (user page emoji icons etc.) via emojiNode(twemoji.js): emoji image or literal text
//  - ico(label)        Button text starting with a symbol, like '🗑 Delete', splits into [icon slot, 'Delete']
//                      (symbols kept in source because also used where only text written — export, notifications)
//  - withIcon(name, …) [icon slot, …text]
const SVG_NS = 'http://www.w3.org/2000/svg'
/** Symbol used on screen → icon name. Used for both button head (ico) and icon value (uiIcon) */
const GLYPH_ICON = {
  '🗑': 'trash-2', '✎': 'pencil', '⧉': 'copy', '🔗': 'link', '▶': 'play', '📄': 'file-text', '🎨': 'palette', '🌐': 'globe',
  '🧩': 'layout-template', '↗': 'arrow-up-right', '↙': 'arrow-down-left', '⬇': 'download', '⤓': 'download', '⤒': 'upload', '🔖': 'bookmark',
  '↑': 'arrow-up', '↓': 'arrow-down', '←': 'arrow-left', '→': 'arrow-right', '⇡': 'move-up', '⇣': 'move-down', '⇠': 'move-left', '⇢': 'move-right',
  '☰': 'list', '◔': 'circle-dot-dashed', '💬': 'message-square', '🗺': 'map', '📝': 'file-pen-line', '💡': 'lightbulb', '🔄': 'refresh-cw', '⟳': 'refresh-cw',
  '⛓': 'unlink', '▦': 'table', '📅': 'calendar', '🗓': 'calendar-days', '↪': 'corner-up-right', '↳': 'corner-down-right', '↰': 'corner-left-up', '∑': 'sigma', 'Σ': 'sigma',
  '🎬': 'video', '🎵': 'music', '🎧': 'headphones', '⌫': 'eraser', '☑': 'square-check', '☐': 'square', '▸': 'chevron-right', '▥': 'square-kanban',
  '▣': 'layout-grid', '▤': 'chart-gantt', '⊘': 'eye-off', '◌': 'eye-off', '★': 'star', '☆': 'star', '◧': 'panel-right', '☷': 'newspaper',
  '+': 'plus', '＋': 'plus', '⌨': 'keyboard', '🕘': 'history', '🕒': 'clock', '🕓': 'clock', '📌': 'pin', '↩': 'undo-2', '↺': 'rotate-ccw',
  '🏠': 'house', '🔍': 'search', '⌕': 'search', '↕': 'move-vertical', '↔': 'move-horizontal', '⤢': 'maximize-2', '⛶': 'maximize', '↵': 'wrap-text',
  '◇': 'workflow', '✒': 'pen-tool', '📁': 'folder', '📦': 'package', '✓': 'check', '✕': 'x', '×': 'x', '⚡': 'zap', '🔔': 'bell', '🖼': 'image',
  '🔒': 'lock', '🔓': 'lock-open', '🌙': 'moon', '☀': 'sun', '🖥': 'monitor', '💾': 'save', '○': 'circle', 'ᴀ': 'a-large-small', '⚠': 'triangle-alert', '🗂': 'database', '⏷': 'list-filter', '⚙': 'settings', '⋯': 'ellipsis', '⇄': 'arrow-left-right',
  '📎': 'paperclip', '🔘': 'mouse-pointer-click', '🖍': 'highlighter', '▔': 'panel-top', '▏': 'panel-left', '▮': 'chart-column', '▬': 'chart-bar',
  '⟋': 'chart-line', '◉': 'circle-chevron-down', '≡': 'text', '#': 'hash', '@': 'at-sign', '☏': 'phone', '№': 'fingerprint', '❝': 'quote',
  '•': 'list', '—': 'minus', '⛔': 'ban', '»': 'chevrons-right', '▾': 'chevron-down', '▼': 'chevron-down', '😀': 'smile', '🎲': 'dices',
}
/** Text icon value (slash menu H1 etc.) → icon name. Used only for icon values (not read as button head) */
const TEXT_ICON = {
  'T': 'type', 'Aa': 'type', 'H1': 'heading-1', 'H2': 'heading-2', 'H3': 'heading-3', '1.': 'list-ordered', '{ }': 'braces', '</>': 'code', 'M': 'clipboard-copy',
  '√x': 'radical', '⋯/': 'chevrons-right', '▯▯': 'columns-2', '▯▯▯': 'columns-3', '▯▯▯▯': 'columns-4',
  '▸H1': 'heading-1', '▸H2': 'heading-2', '▸H3': 'heading-3',
}
const glyphKey = (s) => s.replace(/️/g, '')
const iconTpl = new Map()
function svgIcon(name, cls = '') {
  let t = iconTpl.get(name)
  if (!t) {
    t = document.createElementNS(SVG_NS, 'svg')
    for (const [k, v] of [['viewBox', '0 0 24 24'], ['fill', 'none'], ['stroke', 'currentColor'], ['stroke-width', '2'], ['stroke-linecap', 'round'],
      ['stroke-linejoin', 'round'], ['aria-hidden', 'true'], ['focusable', 'false']]) t.setAttribute(k, v)
    t.innerHTML = ICONS[name] || ''
    iconTpl.set(name, t)
  }
  const s = t.cloneNode(true)
  s.setAttribute('class', 'icn' + (cls ? ' ' + cls : ''))
  if (name) s.dataset.icon = name
  return s
}
/** Icon name of icon value (null if none) */
function iconName(v) {
  if (typeof v !== 'string' || !v) return null
  if (Object.hasOwn(ICONS, v)) return v
  const k = glyphKey(v.trim())
  return GLYPH_ICON[k] || TEXT_ICON[k] || null
}
function uiIcon(v) {
  if (v == null || v === '' || v === false) return null
  if (typeof v !== 'string') return v
  if (isPageIcon(v)) return pageIconNode(v) // Line icon chosen as page icon ('icon:name:color')
  const name = iconName(v)
  return name ? svgIcon(name) : emojiNode(v)
}
/** '🗑 Delete' → ['trash-2', 'Delete'] (null if not starting with symbol) */
function splitGlyph(s) {
  const m = typeof s === 'string' && /^(\S{1,3})\s+(?=\S)/u.exec(s)
  const name = m && GLYPH_ICON[glyphKey(m[1])]
  return name ? [name, s.slice(m[0].length)] : null
}
const iconSlot = (name) => h('span', { class: 'bi' }, svgIcon(name))
function withIcon(name, ...kids) { return [iconSlot(name), ...kids] }
function ico(label) {
  const one = typeof label === 'string' && [...label.trim()].length <= 2 && GLYPH_ICON[glyphKey(label.trim())]
  if (one) return svgIcon(one) // Button with only one symbol
  const sp = splitGlyph(label)
  return sp ? withIcon(sp[0], sp[1]) : label
}
/** data: URL with line color set — used where drawn as CSS background (closed picker slot) */
function svgIconUrl(name, color) {
  const svg = `<svg xmlns="${SVG_NS}" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICONS[name] || ''}</svg>`
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`
}
