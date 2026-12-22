// ---- Page look: cover · font · small text · full width · lock · word count ------------------------
// Model (page fields, all optional; not stored when off)
//  - cover: 'preset:name' (built-in) | 'asset:key' (image in file) | 'https://…' (link) · coverPos: vertical position 0~100 (default 50)
//  - font: 'serif' | 'mono' · smallText · fullWidth · locked: true
//  - Per-page customization: backlinks: 'open' (expanded) | 'off' (hidden) — absent means a collapsed button; discussion: 'off' — hide the comments area at the top of the page
//  - singleText: true (single-text typing) | false (block mode; overrides the global pref) — absent follows Settings
//  - icon: emoji or image ('asset:key' | 'https://…'). iconNode() draws image icons as <img>.
const PAGE_FONTS = [['', tt('Default'), ''], ['serif', tt('Serif'), 'Georgia,"Noto Serif KR","Nanum Myeongjo",Batang,serif'], ['mono', tt('Mono'), 'var(--mono)']]
const COVER_PRESETS = {
  red: '#e16259', orange: '#f0a35e', yellow: '#f5d76e', green: '#6fbf9a', blue: '#5b9bd5', purple: '#9a7fd1', pink: '#e58fb5', gray: '#9b9a97',
  sunrise: 'linear-gradient(120deg,#f6d365,#fda085)', peach: 'linear-gradient(120deg,#ffecd2,#fcb69f)', rose: 'linear-gradient(120deg,#ff9a9e,#fecfef)',
  sunset: 'linear-gradient(135deg,#fa709a,#fee140)', lavender: 'linear-gradient(120deg,#a18cd1,#fbc2eb)', sky: 'linear-gradient(120deg,#a1c4fd,#c2e9fb)',
  ocean: 'linear-gradient(135deg,#2193b0,#6dd5ed)', mint: 'linear-gradient(120deg,#84fab0,#8fd3f4)', forest: 'linear-gradient(135deg,#134e5e,#71b280)',
  aurora: 'linear-gradient(135deg,#43cea2,#185a9d)', dusk: 'linear-gradient(135deg,#2c3e50,#fd746c)', night: 'linear-gradient(135deg,#0f2027,#203a43,#2c5364)',
  grape: 'linear-gradient(135deg,#667eea,#764ba2)', candy: 'linear-gradient(135deg,#ff6a88,#ff99ac,#fcb69f)', sand: 'linear-gradient(120deg,#e6dada,#c9b8a4)', steel: 'linear-gradient(135deg,#bdc3c7,#2c3e50)',
}
const COVER_SOLIDS = ['red', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'gray']
function normalizePageLook(page) {
  page.title = str(page.title); page.icon = str(page.icon) // Null from import/AI/server births must never render as "null"
  const c = str(page.cover)
  const cover = c.startsWith('preset:') ? (COVER_PRESETS[c.slice(7)] ? c : '') : safeSrc(c)
  if (cover) page.cover = cover; else delete page.cover
  const pos = Number(page.coverPos)
  if (cover && Number.isFinite(pos) && Math.round(pos) !== 50) page.coverPos = Math.max(0, Math.min(100, Math.round(pos))); else delete page.coverPos
  if (page.font !== 'serif' && page.font !== 'mono') delete page.font
  for (const k of ['smallText', 'fullWidth', 'locked', 'archived']) { if (page[k]) page[k] = true; else delete page[k] }
  if (page.folder && !page.db) page.folder = true; else delete page.folder // Pure container page (opens as child list, no blocks)
  if (page.singleText !== true && page.singleText !== false) delete page.singleText
  if (page.backlinks !== 'open' && page.backlinks !== 'off') delete page.backlinks
  if (page.discussion !== 'off') delete page.discussion
}
/** Single-text typing for a page: the Settings lock forces it off, then the per-note flag, then the global pref. */
const singleTextOn = (p = curPage()) => !!p && !p.db && !p.folder && !isRowPage(p) && lsGet('offidia:single-text-lock', false) !== true && (p.singleText !== undefined ? p.singleText : lsGet('offidia:single-text', false) === true)
const pageLocked = (p = curPage()) => !!(p && (p.locked || trashedPage(p.id) === p))
/** Ids of archived pages plus everything under them: hidden from tree·search·favorites·recent·reminders, listed in the Library Archived tab instead. The flag itself sits only on the archived root. */
function archivedIds() {
  if (!S.doc.pages.some((p) => p.archived)) return NO_IDS
  const ids = new Set()
  for (const p of S.doc.pages) if (p.archived) { ids.add(p.id); for (const d of pageDescendants(p.id)) ids.add(d.id) }
  return ids
}
/** Archived roots: pages carrying the flag whose parent is not itself effectively archived. */
const archivedPages = () => { const ids = archivedIds(); return S.doc.pages.filter((p) => p.archived && !ids.has(p.parent)) }
/** Database lock: rows (values) stay editable; only view/property structure is blocked. */
const dbLocked = (dbId) => pageLocked(pageById(dbId))
/** View-structure lock: when the DB is locked, or this view is a linked view on a locked page (its settings live in that page's block) */
function viewLocked(dbId, viewId) {
  if (dbLocked(dbId)) return true
  if (!viewId) return false
  for (const p of S.doc.pages) if (p.locked) for (const b of p.blocks) if (b.type === 'database' && Array.isArray(b.views) && b.views.some((v) => v.id === viewId && viewSrc(b, v) === dbId)) return true
  return false
}
function viewLockGuard(dbId, viewId) {
  if (dbLockGuard(dbId)) return true
  if (!viewLocked(dbId, viewId)) return false
  toast(tt('This linked view is on a locked note. Unlock the note to change the view.'))
  return true
}
function dbLockGuard(dbId) {
  if (!dbLocked(dbId)) return false
  toast(tt('This database is locked. Unlock it to change views and properties.'))
  return true
}
function setPageLook(id, key, val) {
  if (key === 'locked' || key === 'singleText') { clearBlockSel(); hideFmt() }
  commit(() => { const q = pageById(id); if (!q) return; if (key === 'singleText') { if (val === true || val === false) q.singleText = val; else delete q.singleText } else if (val) q[key] = val; else delete q[key] })
}

// Icons: emoji use Twemoji images (emojiNode — literal text if not in the pack), images use <img>, 'icon:name:color' is a Lucide line icon (page-icons.js)
const isIconImg = (s) => /^(asset:|data:image\/|https?:)/i.test(str(s))
function iconNode(icon) {
  if (isPageIcon(icon)) return pageIconNode(icon)
  if (!isIconImg(icon)) return emojiNode(icon)
  const src = safeSrc(resolveSrc(icon))
  return src ? h('img', { class: 'icon-img', src, alt: '', draggable: 'false', referrerpolicy: 'no-referrer' }) : '🖼'
}
/** For text-only places (Markdown, copied text): fallback for images/line icons */
const iconText = (icon, fallback = '') => (isIconImg(icon) || isPageIcon(icon) ? fallback : icon || fallback)
function setMentionIcon(a, p) {
  let icon = p ? p.icon || defaultPageIcon(p) : '' // Default line icon if no icon was chosen
  const img = p && isIconImg(icon) ? safeSrc(resolveSrc(icon)) : ''
  if (p && isIconImg(icon) && !img) icon = defaultPageIcon(p) // Undrawable image URL
  const line = p && isPageIcon(icon)
  a.dataset.icon = !p ? '⚠️' : img || line ? '' : icon
  a.classList.toggle('img-icon', !!img)
  a.classList.remove('emo-icon')
  if (mentionPageIcon(a, line ? icon : '')) return
  if (img) a.style.setProperty('--mi', `url("${img.replace(/["\\\s]/g, (c) => encodeURIComponent(c))}")`)
  else if (!mentionEmoji(a, a.dataset.icon)) a.style.removeProperty('--mi')
}
/** An uploaded icon image is center-cropped to a square, shrunk, and stored. */
async function iconToAsset(file) {
  let data = await readAsDataURL(file)
  if (/^image\/(png|jpeg|webp)$/.test(file.type)) {
    try {
      const img = new Image()
      img.src = data
      await img.decode()
      const side = Math.min(img.naturalWidth, img.naturalHeight), out = Math.min(280, side)
      const c = document.createElement('canvas')
      c.width = c.height = out
      c.getContext('2d').drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, out, out)
      const small = c.toDataURL('image/webp', 0.9)
      if (small.length < data.length || side !== Math.max(img.naturalWidth, img.naturalHeight)) data = small
    } catch { /* unreadable image: keep the original */ }
  }
  const key = 'img-' + cyrb53(data).toString(36)
  S.doc.assets[key] = data
  return 'asset:' + key
}
/** Browser tab icon: the current page's icon, else the document icon, else the app logo. Only changes the live screen; never written to the file. */
function updateFavicon(p) {
  const link = document.querySelector('link[rel="icon"]')
  if (!link) return
  const href = appIconUrl()
  if (link.getAttribute('href') !== href) link.setAttribute('href', href)
}

let selSnap = null
let relockId = null // Page unlocked via the lock indicator: keep "Lock again" until moving to another page
function initPageLook() {
  if (ui.lockBadge) return
  ui.lockBadge = h('button', { class: 'lock-badge', hidden: true, onclick: () => {
    const p = pageById(S.pageId) // A trashed page cannot be locked or unlocked
    if (!p) return
    if (S.mode !== 'edit') { toast(p.locked ? tt('You can unlock this in edit mode') : tt('You can lock it in edit mode')); return }
    if (p.locked) {
      relockId = p.id
      setPageLook(p.id, 'locked', false)
      toast(tt('Unlocked'))
    } else {
      setPageLook(p.id, 'locked', true)
      toast(tt('Locked again'))
    }
  } })
  ui.status.before(ui.lockBadge)
  ui.cover = h('figure', { class: 'page-cover', hidden: true })
  ui.page.before(ui.cover)
  // Pressing the ⋯ menu clears the selection (block selection), so capture the selection for word count in advance
  document.addEventListener('mousedown', (e) => { if (e.target.closest && e.target.closest('.topbar')) selSnap = { at: Date.now(), sel: grabSelection() } }, true)
}
/** Called by renderPage: font/width classes, cover, lock indicator ("Add cover" is in the ⋯ menu — view-page.js pageToolItems) */
function applyPageLook(p, edit) {
  initPageLook()
  const cl = ui.page.classList
  cl.toggle('f-serif', p.font === 'serif' && !p.db)
  cl.toggle('f-mono', p.font === 'mono' && !p.db)
  cl.toggle('small-text', !!p.smallText && !p.db)
  cl.toggle('full-width', !!p.fullWidth && !p.db)
  cl.toggle('single-text', singleTextOn(p))
  cl.toggle('has-cover', !!p.cover)
  cl.toggle('has-icon', !!p.icon)
  cl.toggle('locked', !!p.locked)
  renderCover(p, edit)
  if (relockId !== p.id) relockId = null
  const relock = !p.locked && relockId === p.id && S.mode === 'edit'
  ui.lockBadge.hidden = !p.locked && !relock
  ui.lockBadge.title = relock ? tt('Click to lock again') : tt('Click to unlock')
  ui.lockBadge.replaceChildren(...(relock ? withIcon('lock-open', tt('Lock again')) : withIcon('lock', p.db ? tt('Database locked') : tt('Locked'))))
}

// Cover
const coverCss = (cover) => (str(cover).startsWith('preset:') && COVER_PRESETS[cover.slice(7)]) || ''
const coverPosOf = (p) => (Number.isFinite(p.coverPos) ? p.coverPos : 50)
function randomCover() {
  const names = Object.keys(COVER_PRESETS).filter((k) => !COVER_SOLIDS.includes(k))
  return 'preset:' + names[Math.floor(Math.random() * names.length)]
}
// Cover animation: on the same page, a new cover unfolds from height 0 (text below slides down), and removing it folds up then hides.
// Switching covers fades the new one in. With reduced motion it changes immediately.
const COVER_SEEN = new WeakMap() // Cover slot → last drawn { doc, id, cover } (no animation after reloading the document)
const COVER_ANIM = new WeakMap() // Cover slot → in-progress animation
function coverStop(el) {
  const run = COVER_ANIM.get(el)
  if (!run) return
  COVER_ANIM.delete(el)
  for (const a of run) if (a) a.cancel()
}
function coverUnfold(el, grow) {
  const img = el.querySelector('img')
  if (!grow) { COVER_ANIM.set(el, [moAnim(el, [{ opacity: 0.3 }, { opacity: 1 }], { duration: 320, easing: MO_EASE_OUT })]); return }
  const ht = el.getBoundingClientRect().height
  if (!ht) return
  COVER_ANIM.set(el, [
    moAnim(el, [{ height: '0px', minHeight: '0px' }, { height: ht + 'px', minHeight: ht + 'px' }], { duration: 460, easing: MO_DRAWER }),
    moAnim(el, [{ opacity: 0 }, { opacity: 1 }], { duration: 300, easing: MO_EASE_OUT }),
    img && moAnim(img, [{ scale: 1.08 }, { scale: 1 }], { duration: 760, easing: MO_EASE_OUT }),
  ])
}
function coverFold(el) {
  const ht = el.getBoundingClientRect().height
  el.onpointerdown = null
  el.classList.remove('moving')
  for (const x of el.querySelectorAll('.cover-tools, .cover-hint')) x.remove()
  const done = () => { el.hidden = true; el.className = 'page-cover'; el.style.background = ''; el.textContent = '' }
  const a = ht ? moAnim(el, [{ height: ht + 'px', minHeight: ht + 'px', opacity: 1 }, { height: '0px', minHeight: '0px', opacity: 0 }], { duration: 360, easing: MO_DRAWER, fill: 'forwards' }) : null
  if (!a) { done(); return }
  COVER_ANIM.set(el, [a])
  a.onfinish = () => {
    const run = COVER_ANIM.get(el)
    if (!run || run[0] !== a) return
    COVER_ANIM.delete(el)
    done()
    a.cancel()
  }
}
function renderCover(p, edit) {
  const el = ui.cover
  const was = COVER_SEEN.get(el), cover = p.cover || ''
  COVER_SEEN.set(el, { doc: S.doc, id: p.id, cover })
  const samePage = !!was && was.doc === S.doc && was.id === p.id, changed = !samePage || was.cover !== cover
  if (!changed && !cover && COVER_ANIM.has(el)) return // Redrawing while folding: let it fold to the end
  if (changed) coverStop(el) // If unchanged, continue the unfolding animation (only redraw the image inside)
  const motion = samePage && changed && moOn()
  if (motion && !cover && !el.hidden) { coverFold(el); return }
  el.className = 'page-cover'
  el.style.background = ''
  el.textContent = ''
  el.onpointerdown = null
  el.hidden = !p.cover
  if (!p.cover) return
  const css = coverCss(p.cover), pos = coverPosOf(p)
  const missing = () => h('div', { class: 'cover-missing' }, tt("🖼 Couldn't load cover image"))
  let img = null
  if (css) el.style.background = css
  else {
    const src = safeSrc(resolveSrc(p.cover))
    if (!src) el.append(missing())
    else {
      img = h('img', { src, alt: '', draggable: 'false', referrerpolicy: 'no-referrer' })
      img.style.objectPosition = `center ${pos}%`
      img.addEventListener('error', () => { img.replaceWith(missing()); img = null })
      el.append(img)
    }
  }
  if (motion) coverUnfold(el, !was.cover)
  if (!edit) return
  const tools = h('div', { class: 'cover-tools' })
  const idle = () => tools.replaceChildren(...[
    h('button', { onclick: (e) => openCoverPicker(e.currentTarget, p.id) }, tt('Change cover')),
    img && h('button', { onclick: startMove }, tt('Reposition')),
    h('button', { onclick: () => setCover(p.id, '') }, tt('Remove')),
  ].filter(Boolean))
  // Position adjustment: drag vertically to fit, then "Save location"
  const startMove = () => {
    if (!img) return
    closeMenu()
    let cur = pos
    const hint = h('div', { class: 'cover-hint' }, tt('Drag the image up or down to reposition'))
    el.classList.add('moving')
    el.append(hint)
    el.onpointerdown = (e) => {
      if (e.button !== 0 || e.target.closest('.cover-tools')) return
      e.preventDefault()
      const y0 = e.clientY, p0 = cur
      const over = el.clientWidth * img.naturalHeight / (img.naturalWidth || 1) - el.clientHeight // Hidden vertical length
      const move = (ev) => {
        if (over <= 0) return
        cur = Math.max(0, Math.min(100, p0 - (ev.clientY - y0) / over * 100))
        img.style.objectPosition = `center ${cur}%`
      }
      const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up) }
      window.addEventListener('pointermove', move)
      window.addEventListener('pointerup', up)
    }
    const stop = () => { el.onpointerdown = null; el.classList.remove('moving'); hint.remove(); idle() }
    tools.replaceChildren(
      h('button', { onclick: () => {
        const v = Math.round(cur)
        stop()
        if (v !== pos) commit(() => { const q = pageById(p.id); if (!q) return; if (v === 50) delete q.coverPos; else q.coverPos = v })
      } }, tt('Save position')),
      h('button', { onclick: () => { img.style.objectPosition = `center ${pos}%`; stop() } }, tt('Cancel')))
  }
  idle()
  el.append(tools)
}
function setCover(pageId, v) {
  closeMenu()
  commit(() => {
    const q = pageById(pageId)
    if (!q) return
    if (!v) { delete q.cover; delete q.coverPos; return }
    if (q.cover !== v) delete q.coverPos
    q.cover = v
  })
}
/** Small tabbed picker window (shared by icons/covers). tabs: [{label, build() → Node, focus?: selector}], start: first visible tab index */
function openPicker(anchor, tabs, { onRemove = null, start = 0 } = {}) {
  if (popRepress(anchor.getBoundingClientRect())) { closeMenu(); return } // Pressed the opening button again: just close (ui-menu.js)
  closeMenu()
  const body = h('div', { class: 'ep-body' })
  const btns = tabs.map((t) => h('button', { class: 'ep-tab', onclick: () => show(t) }, t.label))
  const show = (t) => {
    btns.forEach((b, i) => b.classList.toggle('on', tabs[i] === t))
    body.replaceChildren(t.build())
    const f = t.focus && body.querySelector(t.focus)
    if (f) f.focus({ preventScroll: true })
  }
  const el = h('div', { class: 'menu epick' },
    h('div', { class: 'ep-tabs' }, btns, h('span', { class: 'sp' }), onRemove && h('button', { class: 'ep-x', onclick: () => { closeMenu(); onRemove() } }, tt('Remove'))), body)
  el.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeMenu() } })
  menu = { el, items: [], active: 0, keyboard: false }
  const rect = anchor.getBoundingClientRect()
  placePopup(el, rect)
  const first = tabs[start] || tabs[0]
  show(first)
  placePopup(el, rect)
  // Repositioning moves it into body and drops focus, so refocus the first tab's input
  const f0 = first.focus && body.querySelector(first.focus)
  if (f0) f0.focus({ preventScroll: true })
}
/** Image URL input row. Only http(s) URLs are accepted. */
function urlRow(placeholder, onUrl) {
  const input = h('input', { type: 'text', placeholder, spellcheck: 'false' })
  const go_ = () => {
    const v = safeSrc(input.value)
    if (!isRemote(v)) { toast(tt('Enter an image URL starting with http:// or https://')); return }
    onUrl(v)
  }
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); go_() } })
  return h('div', { class: 'row' }, input, h('button', { class: 'primary', onclick: go_ }, tt('Apply')))
}
function openCoverPicker(anchor, pageId) {
  const sw = (name) => h('button', { title: name, style: 'background:' + COVER_PRESETS[name], onclick: () => setCover(pageId, 'preset:' + name) })
  openPicker(anchor, [
    { label: tt('Gallery'), build: () => h('div', { class: 'ep-scroll' },
      h('div', { class: 'ep-sec' }, tt('Color')), h('div', { class: 'cv-grid' }, COVER_SOLIDS.map(sw)),
      h('div', { class: 'ep-sec' }, tt('Gradient')), h('div', { class: 'cv-grid' }, Object.keys(COVER_PRESETS).filter((k) => !COVER_SOLIDS.includes(k)).map(sw))) },
    { label: tt('Upload'), build: () => h('div', { class: 'ep-up' },
      h('button', { class: 'primary', onclick: () => { closeMenu(); pickImages(async (f) => { const src = f[0] ? await fileToAsset(f[0]) : ''; if (src) setCover(pageId, src) }) } }, tt('Upload image')),
      h('small', null, tt('Images are stored inside this HTML file. Large photos are scaled down. Wide images (1500px or more) work best.'))) },
    { label: tt('Link'), focus: 'input', build: () => h('div', { class: 'ep-up' },
      urlRow(tt('Paste an image URL…'), (v) => setCover(pageId, v)),
      h('small', null, tt("Linked images aren't stored in this file. They only show when you're online."))) },
  ], { onRemove: pageById(pageId) && pageById(pageId).cover ? () => setCover(pageId, '') : null })
}
/** Gallery view card: use the row page's cover as the preview if present. */
function applyCoverPreview(prev, row) {
  if (!row.cover) return
  const css = coverCss(row.cover)
  if (css) { prev.replaceChildren(h('div', { class: 'prev-cover', style: 'background:' + css })); return }
  const src = safeSrc(resolveSrc(row.cover))
  if (!src) return
  const img = h('img', { src, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' })
  img.style.objectPosition = `center ${coverPosOf(row)}%`
  prev.replaceChildren(img)
}

const VIEWER_ZOOM_KEY = 'offidia:viewer-zoom'
const VIEWER_ZOOM_MIN = 25, VIEWER_ZOOM_MAX = 150
const VIEWER_ZOOM_SNAP = 3
const viewerZoomFormat = new Intl.NumberFormat(UI_LOCALE, { style: 'percent' })
function getViewerZoom() {
  const value = lsGet(VIEWER_ZOOM_KEY, 100)
  return Number.isInteger(value) && value >= VIEWER_ZOOM_MIN && value <= VIEWER_ZOOM_MAX ? value : 100
}
function applyViewerZoom(value = getViewerZoom()) {
  ui.main.style.setProperty('--viewer-zoom', value / 100)
}
function viewerZoomControl() {
  const current = getViewerZoom()
  const format = (value) => viewerZoomFormat.format(value / 100)
  const output = h('output', { for: 'viewer-zoom-range' }, format(current))
  let pointer = false
  const selectedZoom = () => {
    const value = slider.valueAsNumber
    return pointer && Math.abs(value - 100) <= VIEWER_ZOOM_SNAP ? 100 : value
  }
  const preview = () => {
    const value = selectedZoom()
    output.value = format(value)
    slider.setAttribute('aria-valuetext', output.value)
    hideGutter()
    applyViewerZoom(value)
  }
  const persist = () => {
    const value = selectedZoom()
    if (value !== slider.valueAsNumber) slider.valueAsNumber = value
    preview()
    if (value !== getViewerZoom()) lsSet(VIEWER_ZOOM_KEY, value)
  }
  const slider = h('input', { id: 'viewer-zoom-range', type: 'range', min: VIEWER_ZOOM_MIN, max: VIEWER_ZOOM_MAX,
    step: 1, value: current, 'aria-label': tt('Viewer zoom'), 'aria-valuetext': format(current),
    oninput: preview,
    onchange: persist,
    onpointerdown: () => { pointer = true; slider.focus({ preventScroll: true }) },
    onkeydown: (e) => {
      if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'].includes(e.key)) {
        pointer = false
        e.stopPropagation()
      }
    },
  })
  return h('div', { class: 'viewer-zoom-control' },
    svgIcon('search', 'viewer-zoom-icon'), h('label', { for: slider.id }, tt('Viewer zoom')), slider, output)
}

// ⋯ menu: viewer zoom and page look stored in the document
function pageLookItems(anchor) {
  const p = curPage()
  const zoom = { control: viewerZoomControl() }
  if (S.mode !== 'edit' || !p) return [zoom]
  const tog = (label, icon, key, hint) => ({ label, icon, hint, toggle: !!p[key], action: () => { setPageLook(p.id, key, !p[key]); openMoreMenu(anchor) } })
  return [
    zoom,
    !p.db && !p.locked && tog(tt('Small text'), 'ᴀ', 'smallText'),
    !p.db && !p.locked && tog(tt('Full width'), '↔', 'fullWidth'),
    !p.db && !p.folder && !p.locked && { label: tt('Single text'), icon: '¶', toggle: singleTextOn(p), hint: lsGet('offidia:single-text-lock', false) === true ? tt('Off in Settings') : undefined, action: () => { if (lsGet('offidia:single-text-lock', false) === true) { toast(tt('Single text is disabled in Settings')); openMoreMenu(anchor); return } setPageLook(p.id, 'singleText', !singleTextOn(p)); openMoreMenu(anchor) } },
    tog(p.db ? tt('Lock database') : tt('Lock note'), p.locked ? '🔒' : '🔓', 'locked', p.db ? tt('Prevent changes to views and properties') : tt('Prevent accidental edits')),
    !p.db && !p.locked && { label: tt('Customize note'), icon: '⚙', hint: tt('Backlinks · Note comments'), action: () => openPageCustomize(anchor) },
  ].filter(Boolean)
}
/** Per-page customization: backlinks (collapsed, expanded, hidden), comments at the top of the page (shown, hidden) */
function openPageCustomize(anchor) {
  const p = curPage()
  if (!p) return
  const mark = (on) => (on ? '  ✓' : '')
  const set = (key, val) => () => { setPageLook(p.id, key, val); openPageCustomize(anchor) }
  openMenu(anchor.getBoundingClientRect(), [
    { section: tt('Backlinks') },
    { label: tt('Show collapsed') + mark(!p.backlinks), icon: '▸', hint: tt('Shows the count; click to expand'), action: set('backlinks', '') },
    { label: tt('Show expanded') + mark(p.backlinks === 'open'), icon: '▾', action: set('backlinks', 'open') },
    { label: tt('Hide') + mark(p.backlinks === 'off'), icon: '⊘', action: set('backlinks', 'off') },
    { section: tt('Top-of-note comments') },
    { label: tt('Show') + mark(p.discussion !== 'off'), icon: '💬', action: set('discussion', '') },
    { label: tt('Hide') + mark(p.discussion === 'off'), icon: '⊘', hint: tt('Still shown while there are open comments'), action: set('discussion', 'off') },
  ], { keyboard: true })
}
function decorateMoreMenu(anchor) {
  const m = menu, p = curPage()
  if (!m || !p) return
  m.el.classList.add('more-menu')
  for (const it of m.items) if ('toggle' in it) it.row.append(h('span', { class: 'tgl' + (it.toggle ? ' on' : '') }))
  if (S.mode === 'edit' && !p.db && !p.locked) {
    m.el.prepend(h('div', { class: 'sec' }, tt('Style')), h('div', { class: 'pl-fonts' }, PAGE_FONTS.map(([k, label, family]) =>
      h('button', { class: (p.font || '') === k ? 'on' : null, title: tt('{font} font', { font: label }), onmousedown: (e) => e.preventDefault(),
        onclick: () => { setPageLook(p.id, 'font', k); openMoreMenu(anchor) } }, h('b', { style: family ? 'font-family:' + family : null }, 'Ag'), label))))
  }
  m.el.append(pageStatsEl(p))
  placePopup(m.el, anchor.getBoundingClientRect())
}
const CJK_RE = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/g
/** Word count (chunks split on whitespace), character count (with/without whitespace, excluding newlines), reading minutes */
function textStats(text) {
  const t = str(text).replace(/\u200b/g, '')
  const words = (t.match(/\S+/g) || []).length
  const chars = [...t.replace(/[\r\n]/g, '')].length
  const noSpace = [...t.replace(/\s/g, '')].length
  const cjk = (t.match(CJK_RE) || []).length
  const latin = (t.replace(CJK_RE, ' ').match(/[^\s\W]+/g) || []).length
  return { words, chars, noSpace, minutes: cjk / 500 + latin / 220 } // Korean: about 500 chars/min, English: about 220 words/min
}
function grabSelection() {
  if (BS.ids.length) { const list = selectedBlocks(); return { text: list.map(blockPlain).join('\n'), blocks: list.length } }
  const sel = getSelection()
  if (sel.rangeCount && !sel.isCollapsed && ui.page.contains(sel.getRangeAt(0).commonAncestorContainer)) return { text: sel.toString(), blocks: 0 }
  return null
}
function pageStatsEl(p) {
  const n = (v) => v.toLocaleString(UI_LOCALE)
  const when = (iso) => { const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleString(UI_LOCALE) }
  // Count phrase: use a thousands-separated number in prose, pick plural form by the original number (n)
  const words = (v) => tt('{words} words', { words: n(v), n: v })
  const blocks = (v) => tt('{blocks} blocks', { blocks: n(v), n: v })
  const chars = (s) => tt('{chars} characters ({noSpace} without spaces)', { chars: n(s.chars), noSpace: n(s.noSpace), n: s.chars })
  const box = h('div', { class: 'pl-stats' })
  const line = (...kids) => box.append(h('div', null, ...kids))
  if (p.db) { const rows = dbRows(p).length; line(h('b', null, tt('{rows} rows', { rows: n(rows), n: rows })), ' · ' + tt('{n} views', { n: p.db.views.length }) + ' · ' + tt('{n} properties', { n: p.db.props.length })) }
  else {
    const s = textStats(p.blocks.map(blockPlain).join('\n')), m = Math.round(s.minutes)
    const mins = !s.noSpace ? tt('0 minutes') : s.minutes < 1 ? tt('less than a minute') : tt('about {min} minutes', { min: n(m), n: m })
    line(h('b', null, words(s.words)), ' · ' + blocks(p.blocks.length))
    line(chars(s))
    line(tt('Reading time: {time}', { time: mins }))
    const sel = grabSelection() || (selSnap && Date.now() - selSnap.at < 1500 ? selSnap.sel : null)
    if (sel && sel.text.trim()) {
      const q = textStats(sel.text)
      line(h('b', null, tt('Selection')), ' · ' + words(q.words) + ' · ' + chars(q) + (sel.blocks ? ' · ' + blocks(sel.blocks) : ''))
    }
  }
  const up = when(p.updated || p.created), cr = when(p.created)
  if (up) line(h('span', { class: 't' }, tt('Last edited {time}', { time: up })))
  if (cr) line(h('span', { class: 't' }, tt('Created {time}', { time: cr })))
  const by = pageCreator(p), ed = pageEditor(p) // Creator of an imported page · last editor
  if (by) line(h('span', { class: 't' }, tt('Created by') + ' '), personChip(by, 'sm'))
  if (ed) line(h('span', { class: 't' }, tt('Last edited by') + ' '), personChip(ed, 'sm'))
  return box
}

