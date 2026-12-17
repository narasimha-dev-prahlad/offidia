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
  ui.remindBtn = h('button', { class: 'tb-btn remind-btn bell-btn', type: 'button', title: tt('Inbox'), 'aria-haspopup': 'menu',
    onclick: (e) => openReminderList(e.currentTarget) }, svgIcon('bell'), ui.remindBadge)
  ui.sidebar = h('aside', { class: 'sidebar' },
    h('div', { class: 'side-header' },
      h('button', { class: 'tb-btn side-new', type: 'button', title: tt('New'), 'aria-haspopup': 'menu',
        onclick: (e) => openSideNewMenu(e.currentTarget) }, svgIcon('square-pen')),
      h('button', { class: 'tb-btn side-hsearch', type: 'button', title: shortcutLabel(tt('Search (Ctrl+P)')), 'aria-label': tt('Search'),
        onclick: openSearch }, svgIcon('search')),
      h('button', { class: 'tb-btn side-lib', type: 'button', title: tt('Library'), 'aria-label': tt('Library'),
        onclick: () => openLibrary() }, svgIcon('library')),
      h('button', { class: 'tb-btn side-recent', type: 'button', title: tt('Recent'), 'aria-label': tt('Recent'),
        onclick: () => openLibrary('recent') }, svgIcon('history'))),
    ui.sideScroll,
    (ui.sideUpdBtn = h('button', { class: 'side-btn side-upd', type: 'button', hidden: true, onclick: () => void applyMobileOta() },
      h('span', { class: 'si' }, svgIcon('arrow-up')), tt('Update available'), h('span', { class: 'side-upd-ver' }))), // Mobile OTA update (app-update.js)
    h('div', { class: 'ws' }, ui.wsIcon,
      h('div', { class: 'ws-title', onclick: () => { if (!ui.wsName.isContentEditable) openDocumentMenu(ui.wsName) } }, ui.wsName, svgIcon('chevron-down', 'ws-caret')),
      h('div', { class: 'ws-actions' },
        h('button', { class: 'tb-btn', type: 'button', title: tt('Trash'), onclick: openTrash }, svgIcon('trash-2')),
        h('button', { class: 'tb-btn', type: 'button', title: tt('Import'), onclick: openImportDialog }, svgIcon('download')))))
  ui.crumbs = h('nav', { class: 'crumbs' })
  ui.status = h('div', { class: 'status edit-only', onclick: onStatusClick })
  ui.modeBtn = h('button', { class: 'mode-btn', onclick: () => (S.mode === 'edit' ? exitEdit() : enterEdit()) })
  ui.discardBtn = h('button', { class: 'discard-btn', type: 'button', hidden: true, onclick: () => discardCarried() }, tt('Discard')) // Only for a carried-over document (S.carried)
  ui.banner = h('div', { class: 'banner', hidden: true })
  ui.page = h('article', { class: 'page' })
  ui.gutter = h('div', { class: 'gutter', hidden: true },
    h('button', { class: 'g-add', tabindex: '-1', title: tt('Click: add a block below\nAlt+click: add above'), onmousedown: (e) => e.preventDefault(), onclick: onGutterAdd }, svgIcon('plus')),
    h('div', { class: 'g-handle', title: tt('Drag to move\nClick to open menu'), onpointerdown: onHandleDown }, svgIcon('grip-vertical')))
  ui.scroller = h('div', { class: 'scroller' }, ui.page, ui.gutter)
  ui.main = h('main', { class: 'main' },
    h('div', { class: 'topbar' },
      h('button', { class: 'tb-btn side-toggle', title: shortcutLabel(tt('Sidebar (Ctrl+\\)')), onclick: toggleSidebar }, svgIcon('panel-left')),
      ui.crumbs,
      (ui.updBadge = h('button', { class: 'upd-badge', type: 'button', hidden: true, onclick: () => updBadgeClick() })), // New-version notice (app-update.js)
      ui.status,
      ui.favBtn,
      ui.remindBtn,
      (ui.aiBtn = h('button', { class: 'tb-btn ai-top-btn', type: 'button', title: tt('Assistant'), 'aria-label': tt('Assistant'), 'aria-pressed': 'false', onclick: () => { aiChatToggle(); ui.aiBtn.setAttribute('aria-pressed', String(!!AC.open)) } }, svgIcon('sparkles'))),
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

  ui.wsName.addEventListener('input', () => { beginRun('ws'); S.doc.title = ui.wsName.textContent.replace(/\n/g, ' '); noteInput('ws'); updateDocTitle() })
  ui.wsName.addEventListener('keydown', (e) => {
    if (e.isComposing || e.defaultPrevented) return
    if (ui.wsName.isContentEditable) {
      if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); ui.wsName.blur() }
    } else if ((e.key === 'Enter' || e.key === ' ') && ui.wsName.getAttribute('aria-expanded') !== 'true') {
      e.preventDefault(); openDocumentMenu(ui.wsName)
    }
  })
  ui.wsName.addEventListener('blur', () => { if (ui.wsName.isContentEditable) endDocRename() })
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
  setSideHidden(false)
  const name = ui.wsName
  name.textContent = S.doc.title
  name.contentEditable = 'plaintext-only'
  name.removeAttribute('role')
  name.removeAttribute('aria-haspopup')
  name.removeAttribute('aria-expanded')
  name.focus()
  const selection = getSelection()
  selection.selectAllChildren(name)
}
function endDocRename() {
  const name = ui.wsName
  if (name.isContentEditable) endRun()
  name.contentEditable = 'false'
  name.setAttribute('role', 'button')
  name.setAttribute('aria-haspopup', 'menu')
  if (!name.hasAttribute('aria-expanded')) name.setAttribute('aria-expanded', 'false')
  name.textContent = S.doc.title || tt('Untitled')
}
/** Sidebar button icon: fixes the slot so glyphs of differing widths still align on one line */
const sideIcon = (ch) => h('span', { class: 'si' }, uiIcon(ch))
/** On narrow windows (≤760px) the sidebar covers the body: start collapsed, and close when the body is pressed or a page is chosen. */
const sideNarrow = () => innerWidth <= 760
function toggleSidebar() { setSideHidden(!document.body.classList.contains('side-hidden')) }
function setSideHidden(hidden) {
  const docking = !hidden && sidePeeking() // Dock a floating sidebar in place (so it does not slide back in)
  sidePeekHide(hidden) // Hiding retracts the floating sidebar; showing removes it immediately
  if (document.body.classList.contains('side-hidden') === hidden) return
  if (hidden && ui.wsName.getAttribute('aria-expanded') === 'true') closeMenu()
  if (hidden) SP.block = true // Even with the mouse over the collapsed slot (sidebar button, left edge), do not open peek until the pointer leaves and returns once
  if (!hidden && sideReopenW) { setSideW(sideReopenW); sideReopenW = 0 }
  const apply = () => document.body.classList.toggle('side-hidden', hidden)
  if (docking) apply()
  else moSide(apply) // Motion: the sidebar slides and the body widens along
  if (!sideNarrow()) lsSet('offidia:side-hidden', hidden || null)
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
  if (sideNarrow()) document.body.classList.remove('side-hidden') // Full-screen drawer starts open (mobile app landing) — overrides any stored desktop preference
  const shut = () => { if (sideNarrow()) moSide(() => document.body.classList.add('side-hidden')) }
  ui.main.addEventListener('pointerdown', (e) => {
    if (!sideNarrow() || document.body.classList.contains('side-hidden') || e.target.closest('.side-toggle')) return
    e.preventDefault(); e.stopPropagation(); shut()
  }, true)
  ui.sidebar.addEventListener('click', (e) => { if (e.target.closest('.tnode') && !e.target.closest('.tw, .ta')) shut() })
  sideSwipeInit()
}
/** Drawer swipe (mobile width only): swipe right from the screen edge opens the sidebar drawer, following the finger; swipe left on the open drawer collapses it the same way. */
const SIDE_EDGE = 28
function sideSwipeInit() {
  let st = null, finishing = false, suppressClick = false
  document.addEventListener('click', (e) => { if (!suppressClick) return; suppressClick = false; const t = e.target instanceof Element ? e.target : null; if (!t || !ui.sidebar.contains(t)) return; e.preventDefault(); e.stopPropagation() }, { capture: true }) // A finished close-swipe must not also click the row it started on (clicks elsewhere, e.g. the toggle, pass through)
  document.addEventListener('pointerdown', (e) => {
    if (st || finishing || e.pointerType === 'mouse' || !sideNarrow()) return
    const t = e.target instanceof Element ? e.target : null
    if (!t || menu || pop || document.body.classList.contains('block-dragging') || document.body.classList.contains('side-resizing')) return
    const close = !document.body.classList.contains('side-hidden')
    if (close) {
      if (!ui.sidebar.contains(t) || t.closest('.side-toggle,.side-rz,input,textarea,select,[contenteditable]')) return
    } else if (e.clientX > SIDE_EDGE || t.closest('.side-toggle,.side-rz,.g-handle,.gutter,input,textarea,select,button,a,[contenteditable]')) return
    st = { id: e.pointerId, x0: e.clientX, y0: e.clientY, dx: 0, intent: false, close, samples: [{ t: performance.now(), x: e.clientX }] }
  }, { capture: true, passive: true })
  addEventListener('pointermove', (e) => {
    if (!st || e.pointerId !== st.id || st.dead) return
    const dx = e.clientX - st.x0, dy = e.clientY - st.y0
    st.dx = dx
    st.samples.push({ t: performance.now(), x: e.clientX })
    if (st.samples.length > 32) st.samples.shift()
    if (!st.intent) {
      if (st.close) {
        if (document.body.classList.contains('block-dragging')) { st.dead = true; return } // Row drag already owns this gesture
        if (dx > -10 || Math.abs(dx) <= Math.abs(dy) * 1.5) return
        st.intent = true
        document.body.classList.add('side-dragging')
      } else {
        if (Math.abs(dx) < 10 || Math.abs(dx) < Math.abs(dy) * 1.5) return
        st.intent = true
        MO.sidePeek?.cancel(); MO.sidePeek = null
        document.body.classList.add('side-peek', 'side-dragging')
      }
    }
    e.preventDefault()
    const w = ui.sidebar.getBoundingClientRect().width
    if (st.close) {
      ui.sidebar.style.translate = `${Math.round(Math.min(0, Math.max(-w, dx)))}px 0`
      document.body.style.setProperty('--side-ov', String(Math.max(0, Math.min(1, 1 + dx / w))))
    } else {
      ui.sidebar.style.translate = `${Math.round(Math.min(0, dx - w))}px 0`
      document.body.style.setProperty('--side-ov', String(Math.max(0, Math.min(1, dx / w))))
    }
  }, { passive: false })
  const end = (e) => {
    if (!st || e.pointerId !== st.id) return
    const s = st; st = null
    if (!s.intent) return
    const sb = ui.sidebar, w = sb.getBoundingClientRect().width
    document.body.classList.remove('side-dragging')
    if (!s.close) document.body.style.removeProperty('--side-ov') // Close mode keeps the faded scrim through its finish animation (below), else it flashes back to full dark
    s.samples.push({ t: performance.now(), x: e.clientX || s.samples[s.samples.length - 1].x })
    const near = s.samples.filter((p) => p.t >= performance.now() - 100)
    const last = s.samples[s.samples.length - 1], first = near[0] || last
    const vel = last.t > first.t ? (last.x - first.x) / (last.t - first.t) : 0
    s.dx = last.x - s.x0 // Release position, not last move (throttled moves + fast flick would jump the drawer)
    const clearT = () => { sb.style.translate = '' }
    if (s.close) {
      if (e.type === 'pointerup') { suppressClick = true; setTimeout(() => { suppressClick = false }, 700) } // Click follows pointerup at once; timeout only guards a swallowed click sequence eating the next tap
      const from = Math.round(Math.min(0, Math.max(-w, s.dx)))
      if (e.type === 'pointercancel' || !(s.dx < -w * 0.4 || vel < -0.5)) { // Short swipe or cancelled touch: snap back open from finger position
        finishing = true
        const done = () => { finishing = false; clearT(); document.body.style.removeProperty('--side-ov') }
        const a = moAnim(sb, [{ translate: `${from}px 0` }, { translate: '0 0' }], { duration: 180, easing: MO_EASE_OUT })
        if (a) { a.onfinish = done; a.oncancel = done } else done()
        return
      }
      finishing = true
      const swap = () => { finishing = false; sb.style.translate = ''; document.body.style.removeProperty('--side-ov'); document.body.classList.add('side-hidden') }
      const a = moAnim(sb, [{ translate: `${from}px 0` }, { translate: `${-w}px 0` }], { duration: 180, easing: MO_DRAWER })
      if (a) { a.onfinish = swap; a.oncancel = () => { finishing = false; clearT() } } else swap() // Close: finish from finger position, then hide drawer in same frame
      return
    }
    if (e.type === 'pointercancel' || (s.dx <= w * 0.4 && vel <= 0.5)) { // Short swipe or cancelled touch: snap back from finger position
      sidePeekHide(true)
      const a2 = MO.sidePeek
      if (a2) a2.finished.then(clearT).catch(clearT); else clearT()
      return
    }
    finishing = true
    const swap = () => { finishing = false; sb.style.translate = ''; document.body.classList.remove('side-peek', 'side-hidden') }
    const a = moAnim(sb, [{ translate: `${Math.round(s.dx - w)}px 0` }, { translate: '0 0' }], { duration: 180, easing: MO_DRAWER })
    if (a) { a.onfinish = swap; a.oncancel = () => { finishing = false; clearT(); sidePeekHide(false) } } else swap() // Open: finish from finger position, then dock drawer in same frame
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
  if (sideNarrow() && !document.body.classList.contains('side-hidden')) { setSideHidden(true); return true }
  return false
}
/** Flush before Back-at-root exits the app: debounce timers cannot fire once the activity finishes, so await the flush, then the Mongo draft chain. false = stay (draft put failed). */
async function appExitFlush() {
  endRun()
  if (!dirty()) return true
  const race = (p, ms) => Promise.race([p, new Promise((r) => setTimeout(r, ms))])
  try { await race(flush(), 3000) } catch { /* fall through to the draft */ }
  if (dirty()) {
    try { await race(mongoDraftPut(), 3000) } catch { toast(tt('Could not save, so the notebook was not switched'), 4000); return false }
  }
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
  if (S.mode !== 'edit' || !ui.wsName.isContentEditable) endDocRename()
  else ui.wsName.textContent = S.doc.title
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

