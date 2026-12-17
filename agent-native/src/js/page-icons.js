// ---- Page icons (all of Lucide) ------------------------------------------------------
// Page · callout · document icon values can be icons, not only emoji or images ('asset:…' · URL).
//   'icon:name' or 'icon:name:color' — the name is a Lucide icon (icon-pack-data.js), the color is a text-color name (COLOR_NAMES). No color means the default color.
// The artwork is compressed and decompressed once on first use (DecompressionStream, same way as emoji artwork). Names in the screen icon bundle (icons-data.js)
// are drawn immediately even before decompression; the rest get an empty same-size placeholder (.pgi-wait), replaced once decompression finishes.
//  - isPageIcon(v)            Is it an icon value
//  - pageIconOf(v)            Value → { name, color } (null if not an icon value). A renamed name (alias) resolves to the current name; an unknown name gives ''
//  - pageIconValue(name, c)   Name · color → value
//  - pageIconNode(v)          <svg class="pgi"> (or a placeholder)
//  - pageIconSvg(v, o)        SVG text (export · tab icon · mention). '' if not yet decompressed
//  - searchPageIcons(q)       Find by name · Lucide search terms (English) · Korean words (Korean is translated via the emoji dictionary and PI_KO into English words)
//  - pageIconFor(name)        Another app's icon name (Notion etc.) → closest icon name ('' = not found). Use after the bundle is decompressed
const PI_NAMES = PAGE_ICON_NAMES.split(/\s+/).filter(Boolean)
const PI_INDEX = new Map(PI_NAMES.map((n, i) => [n, i]))
const PI_ALIAS = new Map(PAGE_ICON_ALIASES.split(/\s+/).filter(Boolean).map((s) => s.split('=')))
/** Current name → previous names (so old names · other apps' names also find it in search) */
const PI_OLD = new Map()
for (const [a, n] of PI_ALIAS) PI_OLD.set(n, [...(PI_OLD.get(n) || []), a])
const PI_RE = /^icon:([a-z0-9]+(?:-[a-z0-9]+)*)(?::([a-z]+))?$/
/** Color name → [light-screen, dark-screen] color. For places that cannot use CSS variables (tab icons). '' is the default color; the rest match --t-* in colors.css */
const PI_HEX = { '': ['#55534e', '#c8c6c1'], gray: ['#787774', '#9b9b9b'], brown: ['#9f6b53', '#ba856f'], orange: ['#d9730d', '#c77d48'], yellow: ['#cb912f', '#ca9849'],
  green: ['#448361', '#529e72'], blue: ['#337ea9', '#5e87c9'], purple: ['#9065b0', '#9d68d3'], pink: ['#c14c8a', '#d15796'], red: ['#d44c47', '#df5452'] }
const PI_RECENT_KEY = 'offidia:icon-recent'
const PI_COLOR_KEY = 'offidia:icon-color'
const piArt = { body: null, words: null, state: 'idle', ready: null } // state: idle → loading → ready | off
/** Top of the picker, "Recommended": commonly used page icons (names absent from the bundle are dropped) */
const PI_FEATURED = `file-text notebook-pen book-open library bookmark calendar clock alarm-clock house building briefcase folder archive inbox
mail message-circle messages-square users user contact star heart flag lightbulb sparkles rocket target trophy medal graduation-cap
list-todo square-check circle-check clipboard-list kanban layout-grid table chart-line chart-pie chart-column database code terminal
bug settings wrench hammer key lock shield bell megaphone link paperclip tag package truck globe map map-pin plane car store
shopping-cart credit-card wallet banknote receipt gift cake coffee utensils eighth-notes camera image video mic headphones palette
pen-tool pencil zap flame leaf sprout tree-deciduous sun moon cloud umbrella heart-pulse dumbbell brain puzzle gamepad-2 dices
flask-conical atom dna paw-print cat dog fish bird`.split(/\s+/).filter((n) => PI_INDEX.has(n))

const isPageIcon = (v) => typeof v === 'string' && PI_RE.test(v)
/** Name → drawable name (aliases resolve to the current name). '' if in neither the bundle nor the screen icons */
function pageIconName(n) {
  if (PI_INDEX.has(n)) return n
  const a = PI_ALIAS.get(n)
  if (a) return a
  return Object.hasOwn(ICONS, n) ? n : ''
}
function pageIconOf(v) {
  const m = typeof v === 'string' ? PI_RE.exec(v) : null
  if (!m) return null
  return { name: pageIconName(m[1]), color: COLOR_NAMES.includes(m[2]) ? m[2] : '' }
}
const pageIconValue = (name, color = '') => 'icon:' + name + (COLOR_NAMES.includes(color) ? ':' + color : '')
/** Line-icon value drawn on pages with no icon chosen (drawn only, never stored).
 *  A database gets an icon of its first view's kind (same shape as the view tab); other pages · rows · templates get the document shape */
function defaultPageIcon(p) {
  if (p && p.folder && !p.db) return 'icon:folder'
  if (!p || !p.db) return 'icon:file-text'
  const v = Array.isArray(p.db.views) ? p.db.views[0] : null
  return 'icon:' + ((v && VIEW_TYPES[v.type]) || VIEW_TYPES.table).icon
}

/** Decompress the bundle (once only). A promise that resolves when decompression finishes or fails */
function loadPageIcons() {
  if (piArt.ready) return piArt.ready
  if (typeof DecompressionStream !== 'function' || typeof atob !== 'function') { piArt.state = 'off'; piArt.ready = Promise.resolve(); return piArt.ready }
  piArt.state = 'loading'
  piArt.ready = (async () => {
    const b64 = atob(PAGE_ICON_PACK) // atob skips line breaks
    const bin = new Uint8Array(b64.length)
    for (let i = 0; i < b64.length; i++) bin[i] = b64.charCodeAt(i)
    const lines = new TextDecoder().decode(await pipeBytes(bin, new DecompressionStream('deflate-raw'))).split('\n')
    if (lines.length !== PI_NAMES.length) throw new Error(`icons ${lines.length}, names ${PI_NAMES.length}`) // i18n-ignore — for developers (console only)
    piArt.body = new Array(lines.length)
    piArt.words = new Array(lines.length)
    lines.forEach((ln, i) => {
      const tab = ln.indexOf('\t')
      piArt.body[i] = ln.slice(0, tab)
      const tags = ln.slice(tab + 1).split(',').filter(Boolean)
      // Search terms: as-is (the whole phrase if it has several words) and each word separately
      piArt.words[i] = [...new Set([...tags, ...tags.flatMap((t) => (t.includes(' ') ? t.split(' ') : []))])]
    })
    piArt.state = 'ready'
  })().catch((e) => {
    piArt.state = 'off'
    console.warn('offidia: Failed to decompress the page icon bundle', e)
  }).finally(upgradePageIcons)
  return piArt.ready
}
/** SVG inner content for an icon name. null if the bundle is not yet decompressed (decompression is started), '' if in neither the bundle nor the screen icons */
function pageIconBody(name) {
  if (!name) return ''
  if (piArt.state === 'ready' && PI_INDEX.has(name)) return piArt.body[PI_INDEX.get(name)]
  if (Object.hasOwn(ICONS, name)) return ICONS[name]
  if (piArt.state === 'off' || !PI_INDEX.has(name)) return ''
  loadPageIcons()
  return null
}
const PI_SVG_ATTRS = [['viewBox', '0 0 24 24'], ['fill', 'none'], ['stroke', 'currentColor'], ['stroke-width', '2'], ['stroke-linecap', 'round'], ['stroke-linejoin', 'round']]
function pageIconNode(v) {
  const ic = pageIconOf(v)
  if (!ic) return emojiNode(str(v))
  const body = pageIconBody(ic.name)
  if (body === null) return h('span', { class: 'pgi-wait', dataset: { pgi: v } })
  const s = document.createElementNS(SVG_NS, 'svg')
  for (const [k, val] of PI_SVG_ATTRS) s.setAttribute(k, val)
  s.setAttribute('aria-hidden', 'true')
  s.setAttribute('focusable', 'false')
  s.setAttribute('class', 'pgi')
  if (ic.color) s.dataset.c = ic.color
  s.innerHTML = body || ICONS['file-text'] // Unknown name: document shape
  return s
}
/** SVG text. o.stroke: stroke color (default currentColor), o.attrs: attribute text to add to <svg>. '' if the bundle is not yet decompressed */
function pageIconSvg(v, o = {}) {
  const ic = pageIconOf(v)
  const body = ic ? pageIconBody(ic.name) : ''
  if (body === null || !ic) return ''
  const attrs = PI_SVG_ATTRS.map(([k, val]) => `${k}="${k === 'stroke' && o.stroke ? escapeHtml(o.stroke) : val}"`).join(' ')
  return `<svg xmlns="${SVG_NS}" ${attrs}${o.attrs ? ' ' + o.attrs : ''}>${body || ICONS['file-text']}</svg>`
}
const pageIconUrl = (v, stroke) => { const s = pageIconSvg(v, { stroke }); return s ? 'data:image/svg+xml,' + encodeURIComponent(s) : '' }
/** CSS value of an icon's color */
const pageIconCss = (v) => { const ic = pageIconOf(v); return ic && ic.color ? `var(--t-${ic.color})` : 'var(--pgi-def)' }
/** Actual color of an icon's color (light screen 0, dark screen 1) */
const pageIconHex = (v, dark) => { const ic = pageIconOf(v); return PI_HEX[(ic && ic.color) || ''][dark ? 1 : 0] }
/** Icon before a mention: uses the line shape as a mask and fills it with the text-color variable (a correct color even on dark screens). false if not an icon value */
function mentionPageIcon(a, v) {
  a.classList.remove('pgi-icon', 'pgi-pending')
  if (!isPageIcon(v)) return false
  const url = pageIconUrl(v, '#000')
  if (!url) { a.classList.add('pgi-pending'); a.style.removeProperty('--mi'); return true } // upgradePageIcons runs again once decompression finishes
  a.classList.add('img-icon', 'pgi-icon')
  a.style.setProperty('--mi', `url("${url}")`)
  a.style.setProperty('--mic', pageIconCss(v))
  return true
}
/** After decompression (or if it failed): replace placeholders with artwork, and refresh mention and tab icons too */
function upgradePageIcons() {
  for (const el of document.querySelectorAll('.pgi-wait')) el.replaceWith(pageIconNode(el.dataset.pgi))
  for (const a of document.querySelectorAll('a.mention.pgi-pending')) {
    const p = typeof pageById === 'function' && pageById(a.dataset.page)
    if (p) setMentionIcon(a, p); else a.classList.remove('pgi-pending')
  }
  if (S.doc) updateFavicon(pageById(S.pageId))
}
/** Whether a document uses icon values (whether to decompress the bundle before export) */
function docUsesPageIcons(doc = S.doc) {
  if (!doc) return false
  if (isPageIcon(doc.icon)) return true
  return (doc.pages || []).some((p) => isPageIcon(p.icon) || (p.blocks || []).some((b) => b.type === 'callout' && isPageIcon(b.icon)))
}
/** If the document uses icon values, decompress the bundle (before work that needs SVG text on the spot, such as export) */
const pageIconsReady = () => (docUsesPageIcons() ? loadPageIcons() : Promise.resolve())

// ---- Search ----
// Korean words → English search terms. Adds everyday · document · screen words missing from the emoji dictionary (EMOJI_DATA). One line per 'Korean: English words…'
const PI_KO = new Map(/* i18n-ignore — search keywords */ `
house: house home person: user person people: users star: star heart: heart check: check square-check circle-check
list: list to-do: list-todo check square-check table: table chart: chart chart: chart code: code data: database database: database: database
link: link image: image photo: image camera video: video video: video file: file folder: folder home: house home arrow: arrow
up: up down: down left: left right: right close: x close delete: trash delete edit: pencil edit edit: pencil edit search: search
notification: bell notification mail: mail message: message chat: message chat user: user team: users team meeting: users presentation
schedule: calendar time: clock time goal: target goal idea: lightbulb idea study: book graduation school payment: credit-card wallet
shopping: shopping location: map-pin location security: shield lock favorites: star bookmark share: share copy: copy sync: refresh sync
refresh: refresh weather: cloud sun weather computer: monitor laptop computer game: gamepad building: building company: building briefcase
in progress: loader progress start: play stop: square stop pause: pause filter: filter sort: sort layer: layers grid: grid
kanban: kanban timeline: timeline gantt server: server power: power robot: bot medical: stethoscope hospital health: heart-pulse activity
picture: image palette brush design: palette pen-tool memo: notebook sticky-note note: notebook writing: text type language: languages
translation: languages internet: globe web: globe tool: wrench hammer tool settings: settings information: info question: help question help: help
warning: triangle-alert warning done: check circle-check confirmation: check add: plus plus: plus minus: minus view: eye hide: eye-off
download: download upload: upload send: send receive: inbox save: save print: printer calculation: calculator mathematics: sigma calculator
statistics: chart sales: chart dollar money: dollar wallet banknote bank: landmark contract: file-signature handshake document: file document
project: folder kanban briefcase work: briefcase development: code terminal bug: bug deployment: rocket release: rocket test: flask test
research: microscope flask school: school graduation lecture: presentation presentation: presentation book: book reading: book travel: plane map luggage
food: utensils cooking: chef-hat cooking exercise: dumbbell music: eighth-notes music person: user family: users contact: contact phone address: map-pin
`.split('\n').flatMap((ln) => [...ln.matchAll(/(\S+):\s*([a-z0-9 -]+?)(?=\s+\S+:|$)/g)].map((m) => [m[1], m[2].trim().split(/\s+/)])))
const HANGUL_RE = /[\uAC00-\uD7A3\u3130-\u31CE]/
/** One search term → [[English word, weight]…]. Korean is translated via PI_KO and the emoji dictionary */
function piTermAlts(t) {
  if (!HANGUL_RE.test(t)) return [[t, 1]]
  const out = new Map()
  const add = (w, k) => { w = w.toLowerCase(); if (w.length >= 2 && !HANGUL_RE.test(w) && (out.get(w) || 0) < k) out.set(w, k) }
  for (const [ko, en] of PI_KO) if (ko.startsWith(t)) en.forEach((w) => add(w, ko === t ? 1 : 0.8))
  // Emoji dictionary: English words of the emojis a word fits. A word appearing across many emojis is closer to that meaning ('Heart' → heart, not cat)
  const cnt = new Map()
  const colors = /^(red|orange|yellow|green|blue|purple|pink|brown|black|white|gray|grey)$/ // A color name in an emoji word is not the meaning ('Blue book' → blue)
  for (const e of EMOJI_DATA) {
    const words = e[1].split(' ')
    const exact = words.includes(t)
    if (!exact && !words.some((w) => HANGUL_RE.test(w) && w.startsWith(t))) continue
    for (const w of new Set(words)) if (w.length >= 3 && !HANGUL_RE.test(w) && !colors.test(w)) cnt.set(w, (cnt.get(w) || 0) + (exact ? 1 : 0.5))
  }
  const most = Math.max(0, ...cnt.values())
  for (const [w, c] of cnt) add(w, 0.55 + 0.35 * c / most)
  return [...out]
}
/** How well icon i matches word w (0 = no match) */
function piScore(i, w) {
  const name = PI_NAMES[i]
  if (name === w) return 100
  const old = PI_OLD.get(name)
  if (old && old.includes(w)) return 95 // Previous name (home → house)
  if (w.includes('-')) return name.startsWith(w + '-') ? 70 : name.includes(w) ? 40 : 0
  const toks = name.split('-')
  if (toks[0] === w) return 80
  if (toks.includes(w)) return 70
  if (old && old.some((a) => a.split('-').includes(w))) return 65
  if (w.length >= 2 && name.startsWith(w)) return 60
  if (w.length >= 2 && toks.some((t) => t.startsWith(w))) return 50
  const words = piArt.words[i]
  if (words.includes(w)) return 40
  if (w.length >= 3 && name.includes(w)) return 30
  if (w.length >= 3 && words.some((x) => x.startsWith(w))) return 20
  return 0
}
/** Search: add up the best-fitting meaning per term (for Korean, among the translated English words). Every term must match */
function searchPageIcons(q) {
  if (piArt.state !== 'ready') return []
  const terms = str(q).trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (!terms.length) return []
  const alts = terms.map(piTermAlts)
  if (alts.some((a) => !a.length)) return []
  const hits = []
  for (let i = 0; i < PI_NAMES.length; i++) {
    let total = 0
    for (const alt of alts) {
      let best = 0
      for (const [w, k] of alt) { const s = piScore(i, w) * k; if (s > best) best = s }
      if (!best) { total = 0; break }
      total += best
    }
    if (total) hits.push([i, total])
  }
  hits.sort((a, b) => b[1] - a[1] || PI_NAMES[a[0]].length - PI_NAMES[b[0]].length || a[0] - b[0])
  return hits.map(([i]) => PI_NAMES[i])
}
// Shape words stuck at the end of another app's icon name: strip them and search again
const PI_SHAPE_WORDS = new Set(['alternate', 'alt', 'filled', 'fill', 'heavy', 'solid', 'outline', 'outlined', 'line', 'lines', 'small', 'large', 'simple', 'thin', 'bold', 'variant', 'round', 'rounded', 'sharp'])
/** Another app's icon name → closest icon name: same name · alias → name with shape words stripped → search with all words → search progressively shortening from the front words */
function pageIconFor(raw) {
  const words = str(raw).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean)
  if (!words.length) return ''
  const core = words.filter((w) => !PI_SHAPE_WORDS.has(w) && !/^\d+$/.test(w))
  for (const ws of [words, core]) {
    const n = pageIconName(ws.join('-'))
    if (n && PI_INDEX.has(n)) return n
  }
  if (piArt.state !== 'ready' || !core.length) return ''
  for (let k = core.length; k >= 1; k--) {
    const hit = searchPageIcons(core.slice(0, k).join(' '))[0] || (k < core.length && searchPageIcons(core.slice(-k).join(' '))[0])
    if (hit) return hit
  }
  return ''
}
