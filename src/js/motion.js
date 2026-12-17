// ---- Motion (liquid-glass principles and values) ------------------------------------------------------
// What moves (all skipped when the reduce-motion setting is on — CSS only changes opacity):
// · Exit: when a menu · popover · format bar · dialog leaves body, briefly draw its appearance
//   as a copy in a closed shadow root so it fades out briefly. The real element leaves at once, so app code (places asking if it exists) and behavior are unchanged.
//   If the same kind newly enters in the same batch (swap), no copy is made.
// · Menu items rise one by one (only on first open; shown at once when refilled after filtering — ui-menu.js fillMenu).
// · On page change, the page rises slightly from below, and the current-page mark in the sidebar slides from the previous row.
// · Database view tab: the underline moves from the previous tab to the new tab. Todo · checkbox cell: the box pops up.
//   Toggle: the marker (▶) spins.
// · FLIP move: when blocks · database rows and cards · sidebar rows are redrawn, remaining ones slide from their previous place
//   and new ones rise in turn (block add · delete · drag · toggle expand · sort · filter · board card move · tree expand).
// · Sidebar open/close slides the sidebar and the body follows the remaining width (moSide). Side pane · photo zoom also disappear as a copy on close.
// · When the edit button name changes, letters emerge from blur one by one. When the theme changes, a circle spreads from the pressed spot.
// As a redrawing app, motion hooks "after drawing, from previous place to new place" (FLIP): renderAll hooks before/after drawing and
// document capture/bubble listeners (the target handler redraws, then bubble finds the new element).
const MO = { peekShut: false, side: null, sideNote: null, sidePeek: null, drawn: new WeakMap(), page: null, mode: null, peek: false, tree: null, sheet: null, sheetKey: '', scrolls: new WeakMap(), x: -1, y: -1, at: 0, tab: null, tick: null, fold: null }
const MO_GONE = [ // Things disappearing as a copy when leaving body
  '.menu', '.dbpop', '.texpop', '.menu-filter', '.fmtbar', '.db-selbar', '.modal-back', '.lightbox', '.db-lightbox', '.fm-full', '.hint-tip', '.drop-cover', '.ch-tip',
]
const moOn = () => !(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches)
/** Damped spring (ω, ζ) to CSS linear() easing and its time (ms). Same formula as liquid-glass springEasing. */
function moSpring(omega, zeta) {
  const time = Math.min(3, Math.max(0.15, Math.log(500) / (Math.min(zeta, 1) * omega)))
  const at = (t) => {
    if (zeta < 1) { const wd = omega * Math.sqrt(1 - zeta * zeta); return 1 - Math.exp(-zeta * omega * t) * (Math.cos(wd * t) + ((zeta * omega) / wd) * Math.sin(wd * t)) }
    return 1 - Math.exp(-omega * t) * (1 + omega * t)
  }
  const pts = []
  for (let i = 0; i <= 24; i++) pts.push(i === 24 ? 1 : +at((time * i) / 24).toFixed(3))
  return { ms: Math.round(time * 1000), easing: `linear(${pts.join(',')})` }
}
const MO_TICK = moSpring(24, 0.48) // Check: one noticeable pop
const MO_POP = moSpring(19, 0.74) // Popup · notification: overshoots 3% and comes back (CSS --spring-pop)
const MO_EASE_OUT = 'cubic-bezier(.23,1,.32,1)', MO_DRAWER = 'cubic-bezier(.32,.72,0,1)'
const moAnim = (el, frames, opts) => { try { return el.animate(frames, opts) } catch { return null } }

function moInit() {
  new MutationObserver(moBodyChanged).observe(document.body, { childList: true })
  // Remember scroll position to transfer to the copy (removed element loses scroll position)
  document.addEventListener('scroll', (e) => { if (e.target instanceof Element) MO.scrolls.set(e.target, e.target.scrollTop) }, { capture: true, passive: true })
  document.addEventListener('pointerdown', (e) => { MO.x = e.clientX; MO.y = e.clientY; MO.at = Date.now() }, { capture: true, passive: true })
  document.addEventListener('click', moClickBefore, true)
  document.addEventListener('click', moClickAfter)
  document.addEventListener('change', moChangeBefore, true)
  document.addEventListener('change', moChangeAfter)
  const idle = window.requestIdleCallback || ((f) => setTimeout(f, 300))
  idle(() => { if (moOn()) moSheet() }) // Prebuild so the first copy is not late
}

// ---- Exit: copy --------------------------------------------------------------------------
function moBodyChanged(records) {
  const added = [], removed = []
  for (const r of records) {
    for (const n of r.addedNodes) if (n.nodeType === 1) added.push(n)
    for (const n of r.removedNodes) if (n.nodeType === 1) removed.push(n)
  }
  const on = moOn()
  for (const n of added) {
    if (on && n.isConnected && n.matches('.menu') && !n.classList.contains('mo-in')) {
      n.classList.add('mo-in')
      setTimeout(() => n.classList.remove('mo-in'), 520)
    }
  }
  if (!on) return
  for (const n of removed) {
    if (n.isConnected) continue // Just moved (reattached)
    const sel = MO_GONE.find((s) => n.matches(s))
    if (!sel || added.some((a) => a !== n && a.isConnected && a.matches(sel))) continue
    moGhost(n)
  }
}
/** Sheet applying all app styles to the shadow root. Recreated when the theme changes (media condition swapped in). */
function moSheet() {
  const key = (document.documentElement.dataset.theme || '') + '|' + document.styleSheets.length
  if (MO.sheet && MO.sheetKey === key) return MO.sheet
  try {
    let text = ''
    for (const sh of Array.from(document.styleSheets)) { try { for (const r of Array.from(sh.cssRules)) text += r.cssText + '\n' } catch { /* other origin */ } }
    const s = new CSSStyleSheet()
    s.replaceSync(text)
    MO.sheet = s; MO.sheetKey = key
  } catch { MO.sheet = null }
  return MO.sheet
}
/** Draw a copy of el to fade out briefly. If rect is given (element in flow), draw fixed at that spot. */
function moGhost(el, rect = null) {
  const sheet = moSheet()
  if (!sheet) return
  const host = document.createElement('div')
  host.className = 'mo-ghost'
  host.setAttribute('aria-hidden', 'true')
  host.inert = true
  host.style.cssText = 'display:contents;pointer-events:none'
  const root = host.attachShadow({ mode: 'closed' })
  root.adoptedStyleSheets = [sheet]
  const c = el.cloneNode(true)
  c.classList.remove('mo-in')
  c.classList.add('mo-out')
  if (rect) Object.assign(c.style, { position: 'fixed', left: rect.left + 'px', top: rect.top + 'px', width: rect.width + 'px', height: rect.height + 'px', margin: '0', zIndex: '45', maxWidth: 'none' })
  root.append(c)
  document.body.append(host)
  // Scroll position: match removed element and copy in the same order
  const top = MO.scrolls.get(el)
  if (top) c.scrollTop = top
  const a = el.getElementsByTagName('*'), b = c.getElementsByTagName('*')
  for (let i = 0; i < a.length && i < b.length; i++) { const t = MO.scrolls.get(a[i]); if (t) b[i].scrollTop = t }
  let done = false
  const end = () => { if (!done) { done = true; host.remove() } }
  c.addEventListener('animationend', (e) => { if (e.target === c) end() })
  setTimeout(end, rect ? 520 : 400)
  return host
}

// ---- Popup expansion origin: toward the opened button (or text caret) ---------------------------------------
function moOrigin(el, rect) {
  const x = parseFloat(el.style.left) || 0, y = parseFloat(el.style.top) || 0
  const ox = Math.max(0, Math.min(el.offsetWidth, rect.left + Math.min(rect.width, 48) / 2 - x))
  el.style.setProperty('--mo-ox', Math.round(ox) + 'px')
  el.style.setProperty('--mo-oy', y >= rect.top + rect.height / 2 ? '0px' : el.offsetHeight + 'px')
}

// ---- Notifications ----------------------------------------------------------------------------------
/** Floating notification pops slightly again when new text arrives */
function moBump(el) { if (moOn()) moAnim(el, [{ scale: 0.96 }, { scale: 1 }], { duration: MO_POP.ms, easing: MO_POP.easing }) }
/** Dismiss notification: grows a little, blurs, disappears (0.15s) */
function moHide(el, done) {
  if (!moOn() || el.hidden) { el.hidden = true; if (done) done(); return }
  el.classList.add('mo-leaving')
  let over = false
  const end = () => { if (over || !el.classList.contains('mo-leaving')) return; over = true; el.classList.remove('mo-leaving'); el.hidden = true; if (done) done() }
  el.addEventListener('animationend', end, { once: true })
  setTimeout(end, 260)
}

// ---- Theme: circle from the pressed spot ---------------------------------------------------------------
function moTurn(apply) {
  if (!moOn() || typeof document.startViewTransition !== 'function' || MO.page === null) return apply()
  const fresh = Date.now() - MO.at < 1500 && MO.x >= 0
  const x = fresh ? MO.x : innerWidth / 2, y = fresh ? MO.y : 0
  const r = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y))
  const de = document.documentElement
  de.style.setProperty('--mo-x', x + 'px'); de.style.setProperty('--mo-y', y + 'px'); de.style.setProperty('--mo-r', Math.ceil(r) + 'px')
  de.classList.add('mo-turn')
  try {
    const t = document.startViewTransition(apply)
    t.finished.finally(() => de.classList.remove('mo-turn'))
  } catch { de.classList.remove('mo-turn'); apply() }
}

// ---- Before/after renderAll ---------------------------------------------------------------------------
function moBeforeRender() {
  MO.peek = !!(PEEK && PEEK.split)
  MO.tree = ui.tree && moOn() ? Array.from(ui.tree.querySelectorAll('.tnode.on'), (r) => r.getBoundingClientRect().top) : null
}
function moAfterRender() {
  const id = S.pageId, first = MO.page === null, moved = !first && MO.page !== id
  MO.page = id
  const label = ui.modeBtn ? ui.modeBtn.textContent : ''
  if (!first && MO.mode !== null && MO.mode !== label && moOn()) moLetters(ui.modeBtn)
  MO.mode = label
  const before = MO.tree
  MO.tree = null
  if (!moved || !moOn()) return
  // Sidebar: current-page mark (::before) slides from the previous row's place
  if (before && before.length) {
    const rows = Array.from(ui.tree.querySelectorAll('.tnode.on'))
    rows.forEach((row, i) => {
      const from = before[Math.min(i, before.length - 1)], dy = from - row.getBoundingClientRect().top
      if (Math.abs(dy) > 1 && Math.abs(dy) < 1600) moAnim(row, [{ translate: `0 ${dy}px` }, { translate: '0 0' }], { duration: 380, easing: MO_DRAWER, pseudoElement: '::before' })
    })
  }
  // Page: just after opening/closing a pane (row preview), the pane moves itself, so skip
  const shut = MO.peekShut
  MO.peekShut = false
  if (shut || MO.peek !== !!(PEEK && PEEK.split) || MO.sideNote) return
  // No blur (filter): a blur animation over a page-size area is heavy for the compositor (only for small text · notifications)
  moAnim(ui.page, [{ opacity: 0, translate: '0 10px' }, { opacity: 1, translate: '0 0' }], { duration: 380, easing: MO_EASE_OUT })
  if (ui.cover && ui.cover.isConnected && !ui.cover.hidden) moAnim(ui.cover, [{ opacity: 0 }, { opacity: 1 }], { duration: 300, easing: MO_EASE_OUT })
}
/** Letters one by one from blur and darkness (GlassSwap letter mode). textContent unchanged. */
function moLetters(el) {
  const text = el.textContent
  const parts = typeof Intl !== 'undefined' && Intl.Segmenter ? Array.from(new Intl.Segmenter('ko', { granularity: 'grapheme' }).segment(text), (s) => s.segment) : Array.from(text)
  el.replaceChildren(...parts.map((ch, i) => h('span', { class: 'mo-ch', style: `--c:${i}` }, ch)))
}

// ---- Before/after pressed thing: view tab · check cell · toggle ---------------------------------------------------
const moDbKey = (db) => { const b = db.closest('.blk[data-id]'); return [db.dataset.lk ? '' : db.dataset.db, b ? b.dataset.id : '', db.closest('.peek') ? 'peek' : ''].join('|') } // Linked view's source can differ per tab
const moFindDb = (key) => Array.from(document.querySelectorAll('.db')).find((d) => moDbKey(d) === key) || null
function moClickBefore(e) {
  MO.tab = MO.tick = MO.fold = null
  if (!moOn() || !(e.target instanceof Element)) return
  const tab = e.target.closest('.db-tab[data-view]')
  if (tab && !tab.classList.contains('on')) {
    const db = tab.closest('.db'), on = db && db.querySelector('.db-tab.on')
    if (on) MO.tab = { key: moDbKey(db), rect: on.getBoundingClientRect() }
    return
  }
  const cell = e.target.closest('[data-row][data-prop]')
  const box = cell && cell.querySelector('input[type=checkbox]')
  if (box) { MO.tick = { sel: `[data-row="${CSS.escape(cell.dataset.row)}"][data-prop="${CSS.escape(cell.dataset.prop)}"] input[type=checkbox]`, was: box.checked, rect: cell.getBoundingClientRect() }; return }
  const marker = e.target.closest('.blk > .marker')
  const blk = marker && marker.parentElement
  if (blk && (blk.dataset.type === 'toggle' || 'toggle' in blk.dataset)) MO.fold = { id: blk.dataset.id, open: blk.classList.contains('open') }
}
function moClickAfter() {
  const tab = MO.tab, tick = MO.tick, fold = MO.fold
  MO.tab = MO.tick = MO.fold = null
  if (tab) {
    const db = moFindDb(tab.key), on = db && db.querySelector('.db-tab.on')
    if (on) {
      const r = on.getBoundingClientRect(), dx = tab.rect.left - r.left, k = Math.max(0.1, (tab.rect.width - 12) / Math.max(1, r.width - 12))
      if (Math.abs(dx) > 1) moAnim(on, [{ transform: `translateX(${dx}px) scaleX(${k})` }, { transform: 'none' }], { duration: 380, easing: MO_DRAWER, pseudoElement: '::after' })
      const body = db.querySelector(':scope > .db-body') || db.querySelector('.db-body')
      if (body && !body.querySelector(MO_ROWS)) moAnim(body, [{ opacity: 0, translate: '0 6px' }, { opacity: 1, translate: '0 0' }], { duration: 280, easing: MO_EASE_OUT })
    }
  }
  if (tick) {
    // Find the cell at the same spot (even if redrawn)
    const box = Array.from(document.querySelectorAll(tick.sel)).find((x) => { const r = x.getBoundingClientRect(); return r.top >= tick.rect.top - 2 && r.bottom <= tick.rect.bottom + 2 })
    if (box && box.checked !== tick.was) moPop(box)
  }
  if (fold) moUnfold(fold.id, fold.open)
}
function moChangeBefore(e) {
  if (!moOn() || !(e.target instanceof HTMLInputElement) || e.target.type !== 'checkbox') return
  const blk = e.target.closest('.blk[data-type=todo]')
  if (blk) MO.tick = { todo: blk.dataset.id }
}
function moChangeAfter() {
  const t = MO.tick
  if (!t || !t.todo) return
  MO.tick = null
  const box = document.querySelector(`.blk[data-id="${CSS.escape(t.todo)}"] > .marker input[type=checkbox]`)
  if (box) moPop(box)
}
const moPop = (el) => moAnim(el, [{ scale: 0.6 }, { scale: 1 }], { duration: MO_TICK.ms, easing: MO_TICK.easing })
function moUnfold(id, wasOpen) {
  const blk = document.querySelector(`.blk[data-id="${CSS.escape(id)}"]`)
  if (!blk) return
  const nowOpen = blk.classList.contains('open')
  if (nowOpen === wasOpen) return
  const marker = blk.querySelector(':scope > .marker')
  if (marker) moAnim(marker, [{ transform: `rotate(${nowOpen ? 0 : 90}deg)` }, { transform: `rotate(${nowOpen ? 90 : 0}deg)` }], { duration: 260, easing: MO_EASE_OUT })
  // Inner blocks rising and lower blocks descending are handled by the FLIP move (moFlipTo in renderBlocks)
}

// ---- FLIP move --------------------------------------------------------------------------
// Measure item places before drawing (moFlipFrom); after redrawing (moFlipTo), slide same-key items from previous place to current place
// and rise new items in turn. Places are relative to root (scrolling box) content, independent of scroll.
const MO_ROWS = '.db-tr[data-row], .db-li[data-row], .db-fcard[data-row], .db-card[data-row], .db-gcard[data-row], .tl-row[data-row]'
const MO_ITEMS = '.blk[data-id], ' + MO_ROWS
// Page-unit measurement also adds elements with a data-mo key: head (icon · buttons in the button row · title · modified time · backlinks),
// page comments, box directly below the page (block group · row properties · whole-page DB — added by renderPage).
// Adding a cover or icon changes head height; title and body then slide together from their previous place.
const MO_PAGE_ITEMS = MO_ITEMS + ', [data-mo]'
const MO_FLIP_MAX = 600 // Do not measure more than this (avoid slow drawing in large documents)
/** Blocks by id, database items by (database · view · row). A view change changes the key, so it rises as a new item. */
function moItemKey(el) {
  if (el.dataset.mo) return 'h:' + el.dataset.mo
  if (el.classList.contains('blk')) return 'b:' + el.dataset.id
  const db = el.closest('.db'), tab = db && db.querySelector('.db-tab.on')
  return 'r:' + (db ? moDbKey(db) : '') + ':' + (tab ? tab.dataset.view : '') + ':' + el.dataset.row
}
const moRel = (el, root, rr) => { const r = el.getBoundingClientRect(); return { x: r.left - rr.left + root.scrollLeft, y: r.top - rr.top + root.scrollTop, r } }
function moFlipFrom(roots, sel, keyOf) {
  if (!moOn()) return null
  const m = new Map()
  for (const root of roots) {
    if (!root || !root.isConnected) continue
    const els = root.querySelectorAll(sel)
    if (els.length > MO_FLIP_MAX) return null
    const rr = root.getBoundingClientRect()
    for (const el of els) { const k = keyOf(el); if (!m.has(k)) { const p = moRel(el, root, rr); if (p.r.width || p.r.height) m.set(k, p) } }
  }
  return m
}
function moFlipTo(from, roots, sel, keyOf) {
  if (!from || !moOn()) return
  const moved = new Map(), fresh = new Set(), vh = innerHeight
  for (const root of roots) {
    if (!root || !root.isConnected) continue
    const els = root.querySelectorAll(sel)
    if (els.length > MO_FLIP_MAX) return
    const rr = root.getBoundingClientRect(), seen = new Set()
    for (const el of els) {
      const k = keyOf(el)
      if (seen.has(k)) continue
      seen.add(k)
      const p = moRel(el, root, rr)
      if (!p.r.width && !p.r.height) continue
      const was = from.get(k)
      if (!was) { if (p.r.bottom > -40 && p.r.top < vh + 40) fresh.add(el); continue }
      const dx = was.x - p.x, dy = was.y - p.y
      if (Math.abs(dx) < 1.5 && Math.abs(dy) < 1.5) continue
      if (Math.abs(dy) > vh * 1.5) continue // Leave far-away origins alone
      if (Math.max(p.r.top, p.r.top + dy) > vh + 40 || Math.min(p.r.bottom, p.r.bottom + dy) < -40) continue // From off-screen to off-screen
      moved.set(el, [dx, dy])
    }
  }
  // Things moving with an ancestor, or newly created with one, are left to the ancestor
  const under = (el, test) => { for (let a = el.parentElement; a; a = a.parentElement) if (test(a)) return true; return false }
  for (const [el, [dx, dy]] of Array.from(moved)) if (under(el, (a) => fresh.has(a) || (moved.has(a) && Math.abs(moved.get(a)[0] - dx) < 2 && Math.abs(moved.get(a)[1] - dy) < 2))) moved.delete(el)
  for (const el of Array.from(fresh)) if (under(el, (a) => fresh.has(a) || moved.has(a))) fresh.delete(el)
  if (fresh.size > 40) fresh.clear() // Do not pop when many change at once (large undo etc.)
  for (const [el, [dx, dy]] of moved) moAnim(el, [{ translate: `${Math.round(dx)}px ${Math.round(dy)}px` }, { translate: '0 0' }], { duration: 300, easing: MO_EASE_OUT })
  let k = 0
  for (const el of fresh) moAnim(el, [{ opacity: 0, translate: '0 6px' }, { opacity: 1, translate: '0 0' }], { duration: 260, delay: Math.min(k++, 10) * 22, easing: MO_EASE_OUT, fill: 'backwards' })
}
/** Before/after renderPage (measure per page, block boxes recreated each time) and before/after renderBlocks (blocks only redrawn).
 *  Only when redrawing the same page — page change has separate page-enter motion. Remember the last drawn page per box. */
function moPageBefore(box) { return box && box.firstChild ? moFlipFrom([box], MO_PAGE_ITEMS, moItemKey) : null }
function moPageAfter(box, from) {
  const p = curPage(), id = p ? p.id : '', was = MO.drawn.get(box)
  MO.drawn.set(box, id)
  if (was === id) moFlipTo(from, [box], MO_PAGE_ITEMS, moItemKey)
}
const moBlocksBefore = moPageBefore, moBlocksAfter = moPageAfter
/** When fixing part of a page without redrawing (change): remaining ones slide by the changed amount, new ones rise */
function moPageShift(box, change) {
  const from = moOn() && box && box.isConnected ? moFlipFrom([box], MO_PAGE_ITEMS, moItemKey) : null
  change()
  if (from) moFlipTo(from, [box], MO_PAGE_ITEMS, moItemKey)
}
/** Before/after refreshDb: when only one database is redrawn (view change · sort · filter · group · subitem expand) */
function moDbRefresh(el, redraw) {
  if (!moOn()) return redraw()
  const view = el.dataset.view
  const from = moFlipFrom([el], MO_ROWS, moItemKey)
  const next = redraw()
  const body = next.querySelector(':scope > .db-body')
  // Views without rows (chart, form, empty result) transition the whole body.
  if (view !== next.dataset.view && body && (!from || !body.querySelector(MO_ROWS))) moEnter(body)
  else moFlipTo(from, [next], MO_ROWS, moItemKey)
}

function moEnter(el, offset = 6) {
  if (moOn() && el) moAnim(el, [{ opacity: 0, translate: `${offset}px 0` }, { opacity: 1, translate: '0 0' }], { duration: 240, easing: MO_EASE_OUT })
}

// Keep the badge width; transition only row height and badge position·opacity.
function moDbChips(box, group, opening) {
  const groups = Array.from(box.children)
  const show = new Set(groups.filter((el) => el === group ? opening : !el.hidden && !el.inert))
  const enabled = moOn()
  const bounds = (el, rect) => {
    const style = getComputedStyle(el)
    return { height: rect.height + 'px', paddingTop: el.hidden ? '0px' : style.paddingTop,
      paddingBottom: el.hidden ? '0px' : style.paddingBottom, overflow: 'clip' }
  }
  const origin = box.getBoundingClientRect()
  const before = enabled ? bounds(box, origin) : null
  const previous = new Map()
  if (enabled) for (const el of groups) {
    if (!el.hidden) previous.set(el, { rect: el.getBoundingClientRect(), opacity: getComputedStyle(el).opacity })
  }
  const id = 'db-chips-toggle'
  for (const el of [box, ...groups]) for (const animation of el.getAnimations()) {
    if (animation.id === id) animation.cancel()
  }
  for (const el of groups) {
    el.hidden = !show.has(el)
    el.inert = el.hidden
  }
  box.hidden = !show.size
  if (!enabled) return
  const after = bounds(box, box.getBoundingClientRect())
  const animate = (el, frames, finish) => {
    const animation = moAnim(el, frames, { duration: 200, easing: 'ease-in-out', fill: 'both' })
    if (!animation) { if (finish) finish(); return }
    animation.id = id
    animation.onfinish = () => {
      if (animation.playState !== 'finished') return
      if (finish) finish()
      animation.cancel()
    }
    return animation
  }
  let resize
  if (before.height !== after.height || before.paddingTop !== after.paddingTop) {
    box.hidden = false
    resize = animate(box, [before, after], () => { box.hidden = !show.size })
  }
  const target = box.getBoundingClientRect()
  for (const el of groups) {
    const was = previous.get(el)
    if (show.has(el)) {
      const now = el.getBoundingClientRect()
      const offset = was ? `${was.rect.left - now.left}px ${was.rect.top - now.top}px` : '0 -4px'
      if (!was || offset !== '0px 0px' || was.opacity !== '1') {
        animate(el, [{ opacity: was?.opacity ?? 0, translate: offset }, { opacity: 1, translate: '0 0' }])
      }
    } else if (was) {
      const frame = { position: 'absolute', width: was.rect.width + 'px', height: was.rect.height + 'px',
        left: was.rect.left - origin.left + 'px', top: was.rect.top - target.top + 'px' }
      el.hidden = false
      animate(el, [{ ...frame, opacity: was.opacity, translate: '0 0' }, { ...frame, opacity: 0, translate: '0 -4px' }],
        () => { el.hidden = true })
    }
  }
  return resize
}

// Move the width taken by a fixed pane together with the body. A full-screen pane uses its own animation.
function moDrawerSpace(el, content, opening) {
  if (!moOn() || getComputedStyle(el).position !== 'relative') return
  const width = el.offsetWidth
  if (!width) return
  const current = (node) => {
    const active = node.getAnimations().find((a) => a.id === 'mo-drawer-space')
    if (!active) return 0
    const margin = parseFloat(getComputedStyle(node).marginRight) || 0
    active.cancel()
    return margin
  }
  const remaining = opening ? current(content) : current(el)
  const target = opening ? el : content
  const margin = (remaining + (opening ? -width : width)) + 'px'
  const animation = moAnim(target, [{ marginRight: margin }, { marginRight: '0px' }], { duration: 240, easing: MO_EASE_OUT })
  if (animation) animation.id = 'mo-drawer-space'
}
/** Before/after renderTree: expand/collapse slides rows below and new rows rise */
const moTreeKey = (el) => el.dataset.id
function moTreeBefore() { return ui.tree && ui.tree.firstChild ? moFlipFrom([ui.tree], '.tnode[data-id]', moTreeKey) : null }
function moTreeAfter(from) { if (from) moFlipTo(from, [ui.tree], '.tnode[data-id]', moTreeKey) }

// Shrink the height taken by the folding row so rows below do not pop into empty space.
const MO_TREE_FOLD = new WeakMap()
function moTreeFold(anchor, redraw) {
  if (!moOn() || !anchor) return redraw()
  const root = anchor.closest('.tree, .side-sec') // Page tree, or section box (head row + rows · page section is head row + tree)
  if (!root) return redraw()
  const section = anchor.classList.contains('side-label')
  const level = (row) => Number(row.style.getPropertyValue('--d'))
  const branch = (head) => {
    const rows = []
    for (let row = head.nextElementSibling; row?.matches(section ? '.tnode, .tree, .side-more' : '.tnode') && (section || level(row) > level(head)); row = row.nextElementSibling) rows.push(row)
    return rows
  }
  const arrow = (head) => head.querySelector(section ? '.fold .icn' : '.tw .icn')
  const before = arrow(anchor)
  const angle = before && getComputedStyle(before).transform
  const pending = MO_TREE_FOLD.get(root)
  const reversing = pending?.anchor === anchor
  const height = reversing ? pending.box.getBoundingClientRect().height : null
  const opacity = reversing ? Number(getComputedStyle(pending.box).opacity) : null
  const scroller = root.closest('.side-scroll') || root, scroll = scroller.scrollTop
  pending?.finish()
  const index = Array.from(root.children).indexOf(anchor)
  const old = branch(anchor)
  redraw()
  const head = root.children[index]
  if (!head) return
  const icon = arrow(head)
  if (icon && angle) {
    const transform = getComputedStyle(icon).transform
    if (angle !== transform) moAnim(icon, [{ transform: angle }, { transform }], { duration: 240, easing: MO_EASE_OUT })
  }
  const opening = old.length === 0
  const rows = opening ? branch(head) : old
  if (!rows.length) return
  const box = h('div', { class: 'mo-tree-branch' })
  if (!opening) {
    box.inert = true
    box.setAttribute('aria-hidden', 'true')
    for (const row of rows) { delete row.dataset.id; delete row.dataset.fav }
  }
  head.after(box)
  box.append(...rows)
  const size = box.offsetHeight + 'px'
  const from = height === null ? (opening ? '0px' : size) : height + 'px'
  const animation = moAnim(box, [
    { height: from, opacity: opacity ?? (opening ? 0 : 1) },
    { height: opening ? size : '0px', opacity: opening ? 1 : 0 },
  ], { duration: 240, easing: MO_EASE_OUT })
  const finish = () => {
    if (MO_TREE_FOLD.get(root)?.box !== box) return
    MO_TREE_FOLD.delete(root)
    if (opening) box.replaceWith(...rows); else box.remove()
    animation?.cancel()
  }
  MO_TREE_FOLD.set(root, { anchor: head, box, finish })
  if (animation) animation.onfinish = animation.oncancel = finish
  else finish()
  scroller.scrollTop = scroll
}

// ---- Sidebar open/close ---------------------------------------------------------------------------
// Move the sidebar's own left margin (margin-left) 0 ↔ -width. The body is repositioned each frame to the remaining width, so
// centered text (moves only half the sidebar width) · full-width text · top bar · cover each follow at their own speed.
// (Moving the whole body by the sidebar width would jump half on the first frame when centered.)
// While closing, defer hiding (display:none) with mo-side-leaving drawn. A sidebar covering the body in a narrow window leaves the same way.
function moSide(apply) {
  if (!moOn() || !ui.sidebar) return apply()
  const sb = ui.sidebar, main = ui.main, wasHidden = document.body.classList.contains('side-hidden')
  if (sideNarrow()) {
    const sbFrom = MO.side ? getComputedStyle(sb).translate : null
    const mainFrom = MO.sideNote ? getComputedStyle(main).translate : null
    if (MO.side) { MO.side.cancel(); MO.side = null }
    if (MO.sideNote) { MO.sideNote.cancel(); MO.sideNote = null }
    sb.classList.remove('mo-side-leaving')
    main.classList.remove('mo-note-leaving')
    apply()
    const nowHidden = document.body.classList.contains('side-hidden')
    if (nowHidden === wasHidden) return
    const opts = { duration: nowHidden ? 320 : 300, easing: MO_DRAWER }
    let a, b
    if (nowHidden) {
      sb.classList.add('mo-side-leaving')
      b = moAnim(main, [{ translate: mainFrom && mainFrom !== 'none' ? mainFrom : '100% 0' }, { translate: '0 0' }], opts)
      a = moAnim(sb, [{ translate: sbFrom && sbFrom !== 'none' ? sbFrom : '0 0' }, { translate: '-20% 0' }], opts)
    } else {
      main.classList.add('mo-note-leaving')
      b = moAnim(main, [{ translate: mainFrom && mainFrom !== 'none' ? mainFrom : '0 0' }, { translate: '100% 0' }], opts)
      a = moAnim(sb, [{ translate: sbFrom && sbFrom !== 'none' ? sbFrom : '-20% 0' }, { translate: '0 0' }], opts)
    }
    if (!a) sb.classList.remove('mo-side-leaving')
    else { MO.side = a; a.onfinish = () => { if (MO.side === a) MO.side = null; sb.classList.remove('mo-side-leaving') } }
    if (!b) main.classList.remove('mo-note-leaving')
    else { MO.sideNote = b; b.onfinish = () => { if (MO.sideNote === b) MO.sideNote = null; main.classList.remove('mo-note-leaving') } }
    return
  }
  const from = MO.side ? getComputedStyle(sb).marginLeft : null // Pressed again mid-motion: from current place
  if (MO.side) { MO.side.cancel(); MO.side = null }
  sb.classList.remove('mo-side-leaving')
  const w = wasHidden ? 0 : sb.getBoundingClientRect().width
  apply()
  const nowHidden = document.body.classList.contains('side-hidden')
  if (nowHidden === wasHidden) return
  const opts = { duration: 340, easing: MO_DRAWER }
  let a
  if (nowHidden) {
    if (!w) return
    sb.classList.add('mo-side-leaving')
    a = moAnim(sb, [{ marginLeft: from || '0px' }, { marginLeft: -w + 'px' }], opts)
  } else {
    a = moAnim(sb, [{ marginLeft: from || -sb.getBoundingClientRect().width + 'px' }, { marginLeft: '0px' }], opts)
  }
  if (!a) { sb.classList.remove('mo-side-leaving'); return }
  MO.side = a
  a.onfinish = () => { if (MO.side === a) MO.side = null; sb.classList.remove('mo-side-leaving') }
}
// ---- Peek at folded sidebar ---------------------------------------------------------------------------
// A sidebar floating over the body (body.side-peek) slides in from the left like a drawer, and leaves quickly.
// While leaving, defer hiding with mo-peek-leaving drawn. Reopening/closing mid-motion continues from the current place.
// If animate is false (pin in place · narrow window), stop the motion and switch at once.
function moSidePeek(apply, animate = true) {
  const sb = ui.sidebar, was = document.body.classList.contains('side-peek')
  const from = MO.sidePeek ? getComputedStyle(sb).translate : 'none'
  if (MO.sidePeek) { MO.sidePeek.cancel(); MO.sidePeek = null }
  sb.classList.remove('mo-peek-leaving')
  apply()
  const now = document.body.classList.contains('side-peek')
  if (now === was || !animate || !moOn()) return
  const away = 'calc(-100% - 16px) 0', here = from === 'none' ? null : from
  if (!now) sb.classList.add('mo-peek-leaving')
  const a = now ? moAnim(sb, [{ translate: here || away }, { translate: '0 0' }], { duration: 300, easing: MO_DRAWER })
    : moAnim(sb, [{ translate: here || '0 0' }, { translate: away }], { duration: 180, easing: MO_EASE_OUT })
  if (!a) { sb.classList.remove('mo-peek-leaving'); return }
  MO.sidePeek = a
  a.onfinish = () => { if (MO.sidePeek === a) MO.sidePeek = null; sb.classList.remove('mo-peek-leaving') }
}
/** On closing a side pane · center pane: leave a copy in place to disappear (db-peek.js dropPeek) */
function moPeekOut(el) {
  MO.peekShut = true // Page behind already visible — no 'page enter' on next draw
  if (moOn() && el && el.isConnected) { const r = el.getBoundingClientRect(); if (r.width) moGhost(el, r) }
}
