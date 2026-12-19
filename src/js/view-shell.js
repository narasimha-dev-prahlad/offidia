// ===================================================================
// C. Rendering: app shell, sidebar tree, paths, pages, blocks / navigation
// ===================================================================
const ui = {}
const PH = { p: tt("Type '/' for commands"), h1: tt('Heading 1'), h2: tt('Heading 2'), h3: tt('Heading 3'), bullet: tt('List'), number: tt('List'),
  todo: tt('To-do'), toggle: tt('Toggle'), quote: tt('Quote'), callout: tt('Type something…') }
const lsGet = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v) } catch { return d } }
const lsSet = (k, v) => {
  try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)) } catch { /* quota exceeded, etc. */ }
  try { prefsEnqueue(k, v) } catch { /* before prefs-sync.js loads */ }
}

function buildShell() {
  ui.wsName = h('div', { class: 'ws-name', spellcheck: 'false', role: 'button', tabindex: '0', 'aria-haspopup': 'menu', 'aria-expanded': 'false' })
  ui.wsIcon = h('button', { class: 'ws-icon', type: 'button', onclick: (e) => pickDocIcon(e.currentTarget) })
  ui.tree = h('div', { class: 'tree' })
  // Sections (favorites, recents, pages) stand in user-chosen order inside one scroll (sidebar-sections.js renderSideSecs)
  ui.sideSec = { fav: sideSecBox('fav'), recent: sideSecBox('recent'), pages: sideSecBox('pages'), archived: sideSecBox('archived') }
  ui.sideScroll = h('div', { class: 'side-scroll' })
  ui.favBtn = h('button', { class: 'tb-btn fav-btn', onclick: () => toggleFav(S.pageId) }, svgIcon('star'))
  ui.remindBadge = h('span', { class: 'remind-count', hidden: true, 'aria-hidden': 'true' })
  ui.remindBtn = h('button', { class: 'tb-btn remind-btn bell-btn', type: 'button', title: tt('Inbox'), 'aria-haspopup': 'dialog',
    onclick: (e) => openReminderList(e.currentTarget) }, svgIcon('bell'), ui.remindBadge)
  ui.sidebar = h('aside', { class: 'sidebar' },
    h('div', { class: 'side-header' },
      h('button', { class: 'tb-btn side-new', type: 'button', title: tt('New'), 'aria-haspopup': 'menu',
        onclick: (e) => openSideNewMenu(e.currentTarget) }, svgIcon('square-pen')),
      h('button', { class: 'tb-btn side-hsearch', type: 'button', title: shortcutLabel(tt('Search (Ctrl+P)')), 'aria-label': tt('Search'),
        onclick: openSearch }, svgIcon('search')),
      (ui.sideAiBtn = h('button', { class: 'tb-btn side-ai', type: 'button', title: tt('Assistant'), 'aria-label': tt('Assistant'), 'aria-pressed': 'false',
        onclick: () => { aiChatToggle(); aiChatSync() } }, svgIcon('sparkles'))),
      h('button', { class: 'tb-btn side-lib', type: 'button', title: tt('Library'), 'aria-label': tt('Library'),
        onclick: () => openLibrary() }, svgIcon('library')),
      h('button', { class: 'tb-btn side-tasks', type: 'button', title: tt('Tasks'), 'aria-label': tt('Tasks'),
        onclick: () => openTasks() }, svgIcon('list-checks')),
      h('button', { class: 'tb-btn side-fav', type: 'button', title: tt('Favorites'), 'aria-label': tt('Favorites'),
        onclick: () => openLibrary('fav') }, svgIcon('star')),
      h('button', { class: 'tb-btn side-hmore', type: 'button', title: tt('Options'), 'aria-label': tt('Options'), 'aria-haspopup': 'menu', hidden: true,
        onclick: (e) => openSideHeadMore(e.currentTarget) }, svgIcon('ellipsis'))),
    ui.sideScroll,
    (ui.sideUpdBtn = h('button', { class: 'side-btn side-upd', type: 'button', hidden: true, onclick: () => void applyMobileOta() },
      h('span', { class: 'si' }, svgIcon('arrow-up')), tt('Update available'), h('span', { class: 'side-upd-ver' }))), // Mobile OTA update (app-update.js)
    h('div', { class: 'ws' }, ui.wsIcon,
      h('div', { class: 'ws-title', onclick: () => openDocumentMenu(ui.wsName) }, ui.wsName, svgIcon('chevron-down', 'ws-caret')),
      h('div', { class: 'ws-actions' },
        h('button', { class: 'tb-btn', type: 'button', title: tt('Settings'), 'aria-label': tt('Settings'), onclick: (e) => openSettingsPop(e.currentTarget) }, svgIcon('settings')),
        h('button', { class: 'tb-btn', type: 'button', title: tt('Trash'), onclick: openTrash }, svgIcon('trash-2')))))
  ui.crumbs = h('nav', { class: 'crumbs' })
  ui.status = h('div', { class: 'status edit-only', onclick: onStatusClick })
  ui.modeBtn = h('button', { class: 'mode-btn', onclick: () => (S.mode === 'edit' ? exitEdit() : enterEdit()) })
  ui.discardBtn = h('button', { class: 'discard-btn', type: 'button', hidden: true, onclick: () => discardCarried() }, tt('Discard')) // Only for a carried-over document (S.carried)
  ui.banner = h('div', { class: 'banner', hidden: true })
  ui.page = h('article', { class: 'page' })
  ui.gutter = h('div', { class: 'gutter', hidden: true },
    h('button', { class: 'g-add', tabindex: '-1', title: tt('Click: add a block below\nAlt+click: add above'), onmousedown: (e) => e.preventDefault(), onclick: onGutterAdd }, svgIcon('plus')),
    h('button', { class: 'g-remind', type: 'button', tabindex: '-1', title: tt('Set reminder'), 'aria-label': tt('Set reminder'), onmousedown: (e) => e.preventDefault(), onclick: onGutterRemind }, svgIcon('bell')),
    h('div', { class: 'g-handle', title: tt('Drag to move\nClick to open menu'), onpointerdown: onHandleDown }, svgIcon('grip-vertical')))
  ui.scroller = h('div', { class: 'scroller' }, ui.page, ui.gutter)
    ui.main = h('main', { class: 'main' },
      h('div', { class: 'topbar' },
        ui.sideToggle = h('button', { class: 'tb-btn side-toggle', title: shortcutLabel(tt('Sidebar (Ctrl+\\)')), onclick: toggleSidebar },
          svgIcon('panel-left', 'st-wide'), svgIcon('arrow-left', 'st-narrow')),
        ui.crumbs,
      (ui.updBadge = h('button', { class: 'upd-badge', type: 'button', hidden: true, onclick: () => updBadgeClick() })), // New-version notice (app-update.js)
      ui.status,
      ui.favBtn,
      ui.remindBtn,
      (ui.undoBtn = h('button', { class: 'tb-btn undo-btn', type: 'button', title: tt('Undo'), 'aria-label': tt('Undo'), disabled: true, onclick: () => undo() }, svgIcon('undo-2'))),
      (ui.redoBtn = h('button', { class: 'tb-btn redo-btn', type: 'button', title: tt('Redo'), 'aria-label': tt('Redo'), disabled: true, onclick: () => redo() }, svgIcon('redo-2'))),
      (ui.aiBtn = h('button', { class: 'tb-btn ai-top-btn', type: 'button', title: tt('Assistant'), 'aria-label': tt('Assistant'), 'aria-pressed': 'false', onclick: () => { aiChatToggle(); aiChatSync() } }, svgIcon('sparkles'))),
      h('button', { class: 'tb-btn', title: tt('More'), onclick: (e) => openMoreMenu(e.currentTarget) }, svgIcon('ellipsis')),
      ui.discardBtn,
      ui.modeBtn),
    ui.banner, ui.scroller)
  applyViewerZoom()
  $('#app').append(ui.sidebar, ui.main)
  ui.banner.after((ui.remindBanner = h('div', { class: 'banner remind-banner', hidden: true })))
  if (lsGet('offidia:side-hidden', false)) document.body.classList.add('side-hidden')
  sideNarrowInit()
  sideRzInit()
  sidePeekInit()
  sideHeadFitInit()

  ui.wsName.addEventListener('keydown', (e) => {
    if (e.isComposing || e.defaultPrevented) return
    if ((e.key === 'Enter' || e.key === ' ') && ui.wsName.getAttribute('aria-expanded') !== 'true') {
      e.preventDefault(); openDocumentMenu(ui.wsName)
    }
  })
}
function openSideNewMenu(anchor) {
  const create = async (action) => {
    if (S.mode !== 'edit') await enterEdit()
    if (S.mode !== 'edit') return
    if (sideNarrow()) setSideHidden(true)
    action()
  }
  openMenu(anchor.getBoundingClientRect(), [
    { label: tt('New note'), icon: 'file-text', action: () => create(() => addPage(null)) },
    { label: tt('New folder'), icon: 'folder', action: () => create(() => addPage(null, { folder: true })) },
    { label: tt('New to-do'), icon: 'square-check', action: () => create(createTodoPage) },
    { label: tt('New chat'), icon: 'message-square', action: () => { if (sideNarrow()) setSideHidden(true); aiChatOpen(); aiStartChat() } },
    { label: tt('New database'), icon: 'table', action: () => create(addRootDatabase) },
  ], { keyboard: true, cls: 'side-new-menu' })
}
async function beginDocRename() {
  if (S.mode !== 'edit') await enterEdit()
  if (S.mode !== 'edit') return
  const input = h('input', { type: 'text', value: S.doc.title, spellcheck: 'false', 'aria-label': tt('New name') })
  let modalEl = null
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); modalEl?.querySelector('.acts .primary')?.click() } })
  const ok = await modal({ title: tt('Rename'), body: h('div', { class: 'x-form' }, input),
    actions: [{ label: tt('Cancel') }, { label: tt('Save'), value: true, primary: true }],
    onOpen: ({ el }) => { modalEl = el; input.focus(); input.select() } })
  if (!ok) return
  const title = input.value.trim()
  if (!title || title === S.doc.title) return
  commit(() => { S.doc.title = title })
  await flush()
  if (!dirty()) toast(tt('Saved'), 3000)
}
/** On narrow windows (≤900px) master-detail runs: the sidebar is the main root page and the note slides over it as a secondary page. */
const sideNarrow = () => innerWidth <= 900
function syncSideToggleLabel() {
  if (!ui.sideToggle) return
  const narrow = sideNarrow()
  ui.sideToggle.title = narrow ? tt('Back to notes') : shortcutLabel(tt('Sidebar (Ctrl+\\)'))
  ui.sideToggle.setAttribute('aria-label', narrow ? tt('Back to notes') : tt('Sidebar'))
}
function popNoteHistory() {
  NAV.poppingToSide = true
  history.back()
  setTimeout(() => { NAV.poppingToSide = false }, 300)
}
function toggleSidebar() { setSideHidden(!document.body.classList.contains('side-hidden')) }
function setSideHidden(hidden, { popHistory = true } = {}) {
  const docking = !hidden && sidePeeking() // Dock a floating sidebar in place (so it does not slide back in)
  sidePeekHide(hidden) // Hiding retracts the floating sidebar; showing removes it immediately
  if (document.body.classList.contains('side-hidden') === hidden) return
  if (hidden && ui.wsName.getAttribute('aria-expanded') === 'true') closeMenu()
  if (hidden) SP.block = true // Even with the mouse over the collapsed slot (sidebar button, left edge), do not open peek until the pointer leaves and returns once
  if (!hidden && sideReopenW) { setSideW(sideReopenW); sideReopenW = 0 }
  const narrow = sideNarrow()
  if (narrow && hidden && !history.state?.offidiaNote) {
    try { history.pushState({ offidiaNote: 1 }, '', '#p/' + S.pageId) } catch {}
  }
  const apply = () => document.body.classList.toggle('side-hidden', hidden)
  if (docking) apply()
  else moSide(apply) // Motion: the sidebar slides and the body widens along
  if (narrow && !hidden && popHistory && history.state?.offidiaNote) popNoteHistory()
  if (!narrow) lsSet('offidia:side-hidden', hidden || null)
}
/** Collapsed-sidebar peek (like Notion): on wide windows with the sidebar collapsed, hovering the left screen edge or the sidebar button
 *  floats the sidebar over the body (body.side-peek). Leaving the sidebar/button retracts it after a moment, but meanwhile, if a menu or
 *  popover is open or width is being dragged, wait until that ends. Expanding while floating (sidebar button or Ctrl+\) docks it in place.
 *  Even while dragging a block or page, moving to the left edge opens it so the item can drop onto a sidebar page. */
const SIDE_PEEK_EDGE = 8, SIDE_PEEK_IN = 120, SIDE_PEEK_OUT = 320
const SP = { open: 0, shut: 0, block: false }
const sidePeeking = () => document.body.classList.contains('side-peek')
function sidePeekInit() {
  const cancelOpen = () => { clearTimeout(SP.open); SP.open = 0 }
  document.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse' || !document.body.classList.contains('side-hidden') || sideNarrow()) return
    const t = e.target instanceof Element ? e.target : null
    const onBtn = !!t && !!t.closest('.side-toggle'), edge = e.clientX <= SIDE_PEEK_EDGE
    if (!onBtn && !edge && !(sidePeeking() && t && ui.sidebar.contains(t))) {
      SP.block = false
      cancelOpen()
      if (sidePeeking()) sidePeekLater()
      return
    }
    clearTimeout(SP.shut); SP.shut = 0
    if (sidePeeking() || SP.block || SP.open) return
    if (e.buttons && !document.body.classList.contains('block-dragging')) return // Do not open while selecting text and dragging
    if (onBtn) sidePeekShow()
    else SP.open = setTimeout(() => { SP.open = 0; sidePeekShow() }, SIDE_PEEK_IN) // Do not open when the mouse merely crosses to another surface
  }, { passive: true })
  document.addEventListener('mouseout', (e) => { if (!e.relatedTarget) { cancelOpen(); if (sidePeeking()) sidePeekLater() } }) // Out of the window
  addEventListener('resize', () => { if (sideNarrow()) sidePeekHide(false) })
}
function sidePeekShow() {
  const body = document.body.classList
  if (sidePeeking() || !body.contains('side-hidden') || sideNarrow() || ui.sidebar.classList.contains('mo-side-leaving')) return
  if (sideReopenW) { setSideW(sideReopenW); sideReopenW = 0 }
  moSidePeek(() => body.add('side-peek'))
}
function sidePeekLater() {
  if (SP.shut) return
  const shut = () => {
    SP.shut = 0
    if (!sidePeeking()) return
    if (menu || pop || document.body.classList.contains('side-resizing')) { SP.shut = setTimeout(shut, SIDE_PEEK_OUT); return } // Until the open menu closes
    sidePeekHide(true)
  }
  SP.shut = setTimeout(shut, SIDE_PEEK_OUT)
}
/** Retract the floating sidebar. With animate it slides out left; otherwise it retracts immediately (including any in-progress slide-out). */
function sidePeekHide(animate) {
  clearTimeout(SP.open); clearTimeout(SP.shut); SP.open = SP.shut = 0
  if (animate && !sidePeeking()) return
  moSidePeek(() => document.body.classList.remove('side-peek'), animate)
}
/** Sidebar width: drag the right-edge handle (.side-rz) to change it between SIDE_MIN and sideMax(). The width is remembered in this browser.
 *  A click without dragging collapses it. Dragging left of SIDE_SHUT collapses it, and coming back right in the same drag expands it again.
 *  Releasing while collapsed keeps the pre-drag width (so it does not become the pre-collapse minimum). Restoring the width now
 *  would widen the sidebar during the slide-out animation, so restore it from sideReopenW when reopening (setSideHidden).
 *  Reopen a collapsed sidebar with the top-bar sidebar button or Ctrl+\. */
const SIDE_W = 'offidia:side-w', SIDE_DEF = 250, SIDE_MIN = 200, SIDE_MAX = 480, SIDE_SHUT = 120
let sideReopenW = 0
const sideMax = () => Math.max(SIDE_MIN, Math.min(SIDE_MAX, innerWidth - (sideNarrow() ? 48 : 320)))
const setSideW = (w) => { if (w === SIDE_DEF) ui.sidebar.style.removeProperty('--side-w'); else ui.sidebar.style.setProperty('--side-w', w + 'px') }
function sideRzInit() {
  const w = Number(lsGet(SIDE_W, 0))
  if (w) setSideW(Math.round(Math.max(SIDE_MIN, Math.min(SIDE_MAX, w))))
  ui.sidebar.append(h('div', { class: 'side-rz', role: 'separator', 'aria-orientation': 'vertical', 'aria-label': tt('Sidebar width'),
    title: tt('Drag to resize\nClick to collapse'), onpointerdown: sideRzDown }))
}
/** Header fit: when the sidebar is too narrow for the visible icon buttons, Library/Favorites collapse into the ⋯ menu; Search (and Assistant on narrow) always stay visible. */
function sideHeadFit() {
  const head = ui.sidebar.querySelector('.side-header')
  if (!head || !ui.sidebar.clientWidth) return
  const cs = getComputedStyle(head)
  const btnW = head.querySelector('.side-hsearch').offsetWidth || 30
  const gap = parseFloat(cs.columnGap) || 4
  const n = [...head.querySelectorAll('.tb-btn')].filter((b) => !b.classList.contains('side-hmore') && (getComputedStyle(b).display !== 'none' || b.hidden)).length
  const need = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight) + n * btnW + Math.max(0, n - 1) * gap
  const fits = head.clientWidth >= need
  for (const s of ['.side-lib', '.side-fav', '.side-tasks']) head.querySelector(s).hidden = !fits
  head.querySelector('.side-hmore').hidden = fits
}
function sideHeadFitInit() {
  sideHeadFit()
  if (typeof ResizeObserver === 'function') new ResizeObserver(sideHeadFit).observe(ui.sidebar)
}
function openSideHeadMore(btn) {
  openMenu(btn.getBoundingClientRect(), [
    { label: tt('Library'), icon: 'library', action: () => openLibrary() },
    { label: tt('Tasks'), icon: 'list-checks', action: () => openTasks() },
    { label: tt('Favorites'), icon: 'star', action: () => openLibrary('fav') },
  ], { keyboard: true })
}
function sideRzDown(e) {
  if (e.button !== 0) return
  e.preventDefault()
  const x0 = e.clientX, w0 = ui.sidebar.offsetWidth
  let nw = w0, moved = false
  const move = (ev) => {
    const want = w0 + ev.clientX - x0
    if (!moved) { if (Math.abs(want - w0) < 3) return; moved = true; document.body.classList.add('side-resizing') }
    if (want < SIDE_SHUT) return setSideHidden(true)
    setSideHidden(false)
    nw = Math.round(Math.max(SIDE_MIN, Math.min(sideMax(), want)))
    setSideW(nw)
  }
  const up = (ev) => {
    removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up)
    document.body.classList.remove('side-resizing')
    if (!moved) { if (ev.type === 'pointerup') setSideHidden(true); return }
    if (document.body.classList.contains('side-hidden')) { if (nw !== w0) sideReopenW = w0; return }
    if (nw !== w0) lsSet(SIDE_W, nw === SIDE_DEF ? null : nw)
  }
  addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up)
}
function sideNarrowInit() {
  let wasNarrow = sideNarrow()
  if (wasNarrow) document.body.classList.remove('side-hidden') // Sidebar starts open as the main landing page — overrides any stored desktop preference
  syncSideToggleLabel()
  ui.sidebar.addEventListener('click', (e) => {
    if (!sideNarrow()) return
    if (Date.now() - treeDragEnd < 300) return
    if (e.target.closest('.tnode') && !e.target.closest('.tw, .ta')) setSideHidden(true)
  })
  addEventListener('resize', () => {
    const nowNarrow = sideNarrow()
    if (nowNarrow === wasNarrow) return
    wasNarrow = nowNarrow
    MO.side?.cancel(); MO.side = null
    MO.sideNote?.cancel(); MO.sideNote = null
    ui.sidebar.classList.remove('mo-side-leaving')
    ui.main.classList.remove('mo-note-leaving')
    document.body.classList.remove('side-dragging')
    ui.sidebar.style.translate = ''
    ui.main.style.translate = ''
    document.body.style.removeProperty('--side-ov')
    if (nowNarrow) {
      sidePeekHide(false)
      const st = document.body.classList.contains('side-hidden') ? { offidiaNote: 1 } : { offidiaRoot: 1 }
      try { history.replaceState(st, '', '#p/' + S.pageId) } catch {}
    } else {
      document.body.classList.toggle('side-hidden', !!lsGet('offidia:side-hidden', false))
      try { history.replaceState(null, '', '#p/' + S.pageId) } catch {}
    }
    syncSideToggleLabel()
  })
  sideSwipeInit()
}
/** Edge swipe back (narrow width only): swipe right from the left edge of a note reveals the sidebar underneath. */
const SIDE_EDGE = 28
function sideSwipeInit() {
  let st = null, finishing = false
  document.addEventListener('pointerdown', (e) => {
    if (st || finishing || e.pointerType === 'mouse' || !sideNarrow()) return
    if (!document.body.classList.contains('side-hidden')) return // Sidebar is root; swipe back exists only on a note
    const t = e.target instanceof Element ? e.target : null
    if (!t || menu || pop || document.body.classList.contains('block-dragging') || document.body.classList.contains('side-resizing')) return
    if (e.clientX > SIDE_EDGE || t.closest('.side-toggle,.side-rz,.g-handle,.gutter,input,textarea,select,button,a')) return
    st = { id: e.pointerId, x0: e.clientX, y0: e.clientY, dx: 0, intent: false, samples: [{ t: performance.now(), x: e.clientX }] }
  }, { capture: true, passive: true })
  addEventListener('pointermove', (e) => {
    if (!st || e.pointerId !== st.id) return
    const dx = e.clientX - st.x0, dy = e.clientY - st.y0
    st.dx = dx
    st.samples.push({ t: performance.now(), x: e.clientX })
    if (st.samples.length > 32) st.samples.shift()
    if (!st.intent) {
      if (dx < 10 || dx < Math.abs(dy) * 1.5) return
      st.intent = true
      document.body.classList.add('side-dragging')
    }
    e.preventDefault()
    const w = ui.main.getBoundingClientRect().width || innerWidth
    const p = Math.min(1, Math.max(0, dx / w))
    ui.main.style.translate = `${Math.round(Math.max(0, dx))}px 0`
    ui.sidebar.style.translate = `${Math.round(-0.2 * w * (1 - p))}px 0`
    document.body.style.setProperty('--side-ov', String(1 - p))
  }, { passive: false })
  const end = (e) => {
    if (!st || e.pointerId !== st.id) return
    const s = st; st = null
    if (!s.intent) return
    const main = ui.main, sb = ui.sidebar, w = main.getBoundingClientRect().width || innerWidth
    s.samples.push({ t: performance.now(), x: e.clientX || s.samples[s.samples.length - 1].x })
    const near = s.samples.filter((p) => p.t >= performance.now() - 100)
    const last = s.samples[s.samples.length - 1], first = near[0] || last
    const vel = last.t > first.t ? (last.x - first.x) / (last.t - first.t) : 0
    s.dx = last.x - s.x0 // Release position, not last move (throttled moves + fast flick would jump the sheet)
    const from = Math.round(Math.max(0, s.dx))
    const sbFrom = Math.round(-0.2 * w * (1 - Math.min(1, from / w)))
    const clearT = () => { document.body.classList.remove('side-dragging'); main.style.translate = ''; sb.style.translate = ''; document.body.style.removeProperty('--side-ov') }
    if (e.type !== 'pointercancel' && (s.dx > w * 0.35 || vel > 0.5)) {
      finishing = true
      const done = () => {
        finishing = false; clearT(); document.body.classList.remove('side-hidden')
        if (history.state?.offidiaNote) popNoteHistory()
      }
      const a = moAnim(main, [{ translate: `${from}px 0` }, { translate: `${w}px 0` }], { duration: 180, easing: MO_DRAWER })
      moAnim(sb, [{ translate: `${sbFrom}px 0` }, { translate: '0 0' }], { duration: 180, easing: MO_DRAWER })
      if (a) { a.onfinish = done; a.oncancel = () => { finishing = false; clearT() } } else done()
      return
    }
    finishing = true
    const a = moAnim(main, [{ translate: `${from}px 0` }, { translate: '0 0' }], { duration: 180, easing: MO_EASE_OUT })
    moAnim(sb, [{ translate: `${sbFrom}px 0` }, { translate: `${Math.round(-0.2 * w)}px 0` }], { duration: 180, easing: MO_EASE_OUT })
    const back = () => { finishing = false; clearT() }
    if (a) { a.onfinish = back; a.oncancel = back } else back()
  }
  addEventListener('pointerup', end); addEventListener('pointercancel', end)
}
/** Android Back (viewer.js backButton, via the build.mjs bridge): close the topmost layer, true = consumed. Order mirrors the Escape precedences in events.js. Modal closers are closures, so a synthetic Escape reaches their capture handlers; the auth gate registers none, so Back there is a consumed no-op. */
function appBack() {
  if (composing) return true // IME owns Back while composing text
  if (typeof lightbox !== 'undefined' && lightbox) { closeLightbox(); return true }
  const dbLb = $('.db-lightbox')
  if (dbLb) { dbLb.remove(); return true }
  const back = $$('.modal-back').pop()
  if (back) { back.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); return true } // One Escape: the dialog's capture handler closes it (auth gate has none, so Back is consumed and stays)
  if (typeof texPop !== 'undefined' && texPop) { closeTexPop(false, true); return true } // Cancel semantics, never apply on Back
  if (pop) { closePop(); return true }
  if (menu) { closeMenu(); return true } // Slash and block-command close through the menu onClose
  if (typeof AC !== 'undefined' && AC.open && AC.busy?.wait) { aiAnswer({ kind: 'deny' }); return true }
  if (typeof AC !== 'undefined' && AC.open) { aiChatClose(); return true }
  if (typeof VX !== 'undefined' && VX.full) { closeFormFull(); return true }
  if (typeof PEEK !== 'undefined' && PEEK) { closePeek(); return true }
  if (fmtLink) { const inp = fmtEl?.querySelector('input'); if (inp) inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); else hideFmt(); return true }
  if (fmtEl) { hideFmt(); return true }
  if (BS.ids.length) { clearBlockSel(); return true }
  const ae = document.activeElement // Blur ends the typing run (never undo on Back); the next press hits the next layer
  if (ae && (ae.isContentEditable || ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA')) { ae.blur(); endRun(); return true }
  if (sideNarrow() && document.body.classList.contains('side-hidden')) { setSideHidden(false); return true }
  return false
}
/** Flush before Back-at-root exits the app: debounce timers cannot fire once the activity finishes, so await the flush, then the Mongo draft chain. false = stay (draft put failed). */
async function appExitFlush() {
  endRun()
  if (!dirty()) return true
  const race = (p, ms) => Promise.race([p, new Promise((r) => setTimeout(r, ms))])
  try { await race(flush(), 3000) } catch { /* fall through to the draft */ }
  if (dirty() && MONGO.on) {
    const ok = await race(mongoDraftPut(), 3000).catch(() => false)
    if (ok !== true) { toast(tt('Could not save, so the notebook was not switched'), 4000); return false }
  } // Offline (MONGO off): edits already ride the localStorage draft queue (app-mode-save.js), so exiting is safe
  return true
}
/** Document icon (before the workspace name). Same format and picker as page icons. Default is 📒 (normalizeDoc).
 *  When removed (""), leave the slot empty in view mode; in edit mode show an "Add" placeholder on row hover. */
function renderWsIcon() {
  const icon = str(S.doc.icon), edit = S.mode === 'edit', el = ui.wsIcon
  el.hidden = !icon && !edit
  el.disabled = !edit
  el.classList.toggle('empty', !icon)
  el.title = !edit ? '' : icon ? tt('Change workspace icon') : tt('Add workspace icon')
  el.setAttribute('aria-label', el.title || tt('Workspace icon'))
  if (el.dataset.icon === icon && el.firstChild) return // Same icon: do not rebuild the image
  el.dataset.icon = icon
  el.replaceChildren(icon ? docIconNode(icon) : svgIcon('smile-plus'))
}
function pickDocIcon(anchor) {
  if (S.mode !== 'edit') return
  openEmojiPicker(anchor, (em) => commit(() => { S.doc.icon = em }), { onRemove: S.doc.icon ? () => commit(() => { S.doc.icon = '' }) : null }) // Clearing the field would restore the default icon on reload, so leave ""
}
function updateDocTitle() {
  const p = curPage()
  document.title = `${(p && p.title) || tt('Untitled')} — ${S.doc.title}`
  updateFavicon(p)
}

function renderAll() {
  moBeforeRender() // Motion: positions before drawing (sidebar visibility, window state)
  syncPeek() // Sync state for rows opened in side/center windows
  if (!curPage()) S.pageId = S.doc.home
  document.body.classList.toggle('editing', S.mode === 'edit')
  ui.wsName.textContent = S.doc.title || tt('Untitled')
  renderWsIcon()
  ui.modeBtn.textContent = S.mode === 'edit' ? tt('Done') : tt('✏️ Edit')
  ui.modeBtn.title = S.mode === 'edit' ? tt('Switch to view mode (edits are already being saved)') : tt('Edit mode — saves to this file in real time')
  ui.discardBtn.hidden = !S.carried
  ui.discardBtn.title = S.carried ? tt('This document was carried over from {from}. Discard it and go back to this HTML file’s document', { from: S.carried.from }) : ''
  noteVisit()
  renderTree()
  renderCrumbs()
  renderPage()
  renderStatus()
  updateDocTitle()
  moAfterRender() // Motion: page entry, sidebar visibility move, button name
  aiChatSync() // AI chat: bottom-right button, context chip of the open window
}

