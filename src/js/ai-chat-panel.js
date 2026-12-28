// ---- AI chat window (like Notion AI chat) -------------------------------------------------------
// · Opens with round button bottom-right (or Ctrl+J). Floating window (bottom-right) ↔ pinned right (body narrows, drag to resize).
// · Header: conversation title (click: recent chats · new chat · delete) · new chat · pin/float · close.
// · Empty chat: greeting and suggestions (summary · questions · translation · find tasks · insights). Without a key, guides to provider settings.
// · Input: context chips (current page · pages added with @, × to remove) · multiline input (Enter newline, send via button, @ adds page)
//   · Attachments: paperclip picks images (sent to the vision model) and audio (transcribed right away with the transcribe model, text goes into the box)
//   · model button (switch between providers with keys, open settings) · edit permission button (ask before editing · auto-allow · read-only) · send/stop.
// · Agent loop (aiRun): when model calls a tool, execute it (ai-agent.js), return result, repeat until it answers without a tool.
//   One question answer (multiple steps) drawn as one block (.ai-a); tool calls shown as step lines (.ai-step) inside.
// · Edit permission: write tools ask with approval card (.ai-ask) — allow · allow all in this conversation · deny (Esc).
//   Typing and sending in input while asking denies and relays your words to model (model continues accordingly). Deny-only stops there.
// · Response: drawn as it arrives. Copy · regenerate · Add to page (edit mode, after last-edited block or at page end).
// Closing window keeps in-flight response · work going (notifies while waiting for approval). Only window shape (floating/pinned, width) remembered in this browser.
const AC = { fab: null, el: null, open: false, mode: 'float', w: 400, chat: null, cur: true, extra: [], busy: null, lastBlock: null, live: null, frame: 0, pinned: true, perm: 'auto', atts: [], tr: [], loading: 0, gen: 0, p: {} }
const AI_MAX_IMAGES = 4, AI_IMAGE_MAX = 1024, AI_AUDIO_MAX_MB = 12
const AI_AUDIO_MIME = { mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', ogg: 'audio/ogg', oga: 'audio/ogg', webm: 'audio/webm', aac: 'audio/aac', flac: 'audio/flac' }
const AI_NOTOOLS_NOTE = tt("This model doesn't support tool calls, so it can't read or change notes directly. To hand off tasks, switch to a model that supports tools.")
/** Verdict if current model is known to not support tools (no tools · chat impossible). Empty if unknown or supported */
const aiNoToolsNow = (p) => { const t = p ? aiToolSupport(p.id, aiModelOf(p)).tools : ''; return t === 'no' || t === 'nochat' ? t : '' }
const AI_PERM_UI = {
  ask: { icon: 'pen-line', label: tt('Ask before editing'), hint: tt('Asks for permission before changing notes') },
  auto: { icon: 'zap', label: tt('Allow edits automatically'), hint: tt('Makes changes in this chat without asking') },
  read: { icon: 'eye', label: tt('Read only'), hint: tt("AI only reads notes and doesn't change them") },
}
const AI_PLACEHOLDER = tt('Ask AI or hand it a task. Type @ to add a note')

/** Called at end of renderAll: first time create button; if open, sync context chips and Add-to-page state */
function aiChatSync() {
  if (!AC.fab) aiChatInit()
  for (const b of [ui.aiBtn, ui.sideAiBtn]) if (b) b.setAttribute('aria-pressed', String(!!AC.open))
  if (!AC.el || !AC.open) return
  if (!AC.chat || !AC.chat.messages.length) aiRender() // Suggestions for empty chat follow current page
  else { aiPaintChips(); aiPaintInsert() }
}
function aiChatInit() {
  AC.fab = h('button', { class: 'ai-fab', type: 'button', 'aria-label': tt('Open AI chat'), onclick: () => aiChatOpen() }, svgIcon('sparkles'))
  hoverTip(AC.fab, tt('<b>Ask AI</b><br>Ask about this note or hand off a task · Ctrl+J'))
  document.body.append(AC.fab)
  const u = lsGet(AI_UI_KEY, {})
  AC.mode = isObj(u) && u.mode === 'side' ? 'side' : 'float'
  AC.w = isObj(u) && u.w >= 320 && u.w <= 900 ? u.w : 400
  // Slot for Add to page: last block you typed in
  ui.page.addEventListener('focusin', (e) => { const row = e.target.closest && e.target.closest('.blk[data-id]'); if (row) AC.lastBlock = { page: S.pageId, id: row.dataset.id } })
}
const aiSaveUi = () => lsSet(AI_UI_KEY, { mode: AC.mode, w: Math.round(AC.w) })
function aiChatToggle() { if (AC.open) aiChatClose(); else aiChatOpen() }
function aiChatOpen() {
  if (!AC.fab) aiChatInit()
  if (innerWidth <= 900) AC.mode = 'side' // Phone: always opens full screen; floating does not persist
  if (!AC.el) aiBuildPanel()
  if (!AC.open) { AC.open = true; aiMount() }
  aiRender()
  aiChatSync()
  if (!(matchMedia('(pointer:coarse)').matches || innerWidth <= 900)) AC.p.input.focus() // Mobile bottom sheet: no keyboard auto-open
}
function aiChatClose() {
  if (!AC.open) return
  if (AC.dict) AC.dict.stop() // Dictation: endStream now; final/error callback only cleans state (panel gone)
  AC.open = false
  aiChatSync()
  closePop(); closeMenu()
  if (moOn()) {
    const rect = AC.el.getBoundingClientRect()
    if (rect.width) moGhost(AC.el, rect)?.classList.add('mo-ai-exit')
    moDrawerSpace(AC.el, ui.main, false)
  }
  AC.el.remove()
  document.body.classList.remove('ai-open', 'ai-docked')
}
/** Attach window as it is now (floating/pinned) */
function aiMount() {
  $('.mo-ai-exit')?.remove()
  const wasDocked = AC.el.isConnected && AC.el.classList.contains('ai-side')
  if (wasDocked && AC.mode === 'float') moDrawerSpace(AC.el, ui.main, false)
  const side = AC.mode === 'side'
  AC.el.classList.toggle('ai-side', side)
  AC.el.classList.toggle('ai-float', !side)
  AC.el.style.setProperty('--ai-w', AC.w + 'px')
  if (side) $('#app').append(AC.el); else document.body.append(AC.el)
  if (side && !wasDocked) moDrawerSpace(AC.el, ui.main, true)
  document.body.classList.add('ai-open')
  document.body.classList.toggle('ai-docked', side)
  AC.p.dock.replaceChildren(side ? svgIcon('picture-in-picture-2') : svgIcon('panel-right'))
  AC.p.dock.title = side ? tt('Switch to floating window') : tt('Dock to the right')
}
function aiSetMode(mode) {
  AC.mode = mode
  aiSaveUi()
  const focused = document.activeElement
  aiMount()
  if (AC.el.contains(focused)) focused.focus({ preventScroll: true })
}

// ---- Build window ----
function aiBuildPanel() {
  const btn = (icon, title, onclick, cls = '') => h('button', { type: 'button', class: 'ai-ib ' + cls, title, 'aria-label': title, onclick }, icon)
  const P = AC.p
  P.title = h('button', { type: 'button', class: 'ai-title', title: tt('Recent chats'), onclick: (e) => aiHistoryMenu(e.currentTarget) }, h('span', null), svgIcon('chevron-down'))
  P.dock = btn(svgIcon('panel-right'), tt('Dock to the right'), () => aiSetMode(AC.mode === 'side' ? 'float' : 'side'))
  P.list = h('div', { class: 'ai-list', role: 'log', 'aria-live': 'polite' })
  P.list.addEventListener('scroll', () => { AC.pinned = P.list.scrollHeight - P.list.scrollTop - P.list.clientHeight < 40 }, { passive: true })
  P.chips = h('div', { class: 'ai-chips' })
  P.input = h('textarea', { class: 'ai-input', rows: '1', spellcheck: 'false', 'aria-label': tt('Message to AI'), placeholder: AI_PLACEHOLDER })
  P.model = h('button', { type: 'button', class: 'ai-model-btn', title: tt('Model'), onclick: (e) => aiModelMenu(e.currentTarget) })
  P.perm = h('button', { type: 'button', class: 'ai-perm-btn', onclick: (e) => aiPermMenu(e.currentTarget) })
  P.mic = h('button', { type: 'button', class: 'ai-ib ai-mic', 'aria-label': tt('Dictate'), 'aria-pressed': 'false', onclick: aiDictToggle }, svgIcon('mic'))
  P.file = h('input', { type: 'file', accept: 'image/*,audio/*', multiple: true, style: 'display:none', onchange: (e) => { const fs = Array.from(e.target.files || []); e.target.value = ''; aiAttachFiles(fs) } })
  P.attach = btn(svgIcon('paperclip'), tt('Attach image or audio'), () => P.file.click(), 'ai-attach')
  P.atts = h('div', { class: 'ai-atts' })
  P.send = h('button', { type: 'button', class: 'ai-send', onclick: () => (AC.busy && !aiFeedbackReady() ? aiStop() : aiSend(P.input.value)) })
  const rz = h('div', { class: 'ai-rz', title: tt('Drag to resize'), onpointerdown: aiResizeStart })
  AC.el = h('section', { class: 'ai-panel', role: 'dialog', 'aria-label': tt('AI chat') }, rz,
    h('header', { class: 'ai-top' }, P.title, h('span', { class: 'ai-grow' }),
      btn(svgIcon('square-pen'), tt('New chat'), () => aiStartChat()), P.dock, btn(svgIcon('x'), tt('Close (Esc)'), aiChatClose)),
    P.list,
    h('div', { class: 'ai-compose', onmousedown: (e) => { if (e.target === e.currentTarget) { e.preventDefault(); P.input.focus() } } },
      P.chips, P.atts, P.input, P.file, h('div', { class: 'ai-cbar' }, P.model, P.perm, h('span', { class: 'ai-grow' }), P.attach, P.mic, P.send)))
  P.input.addEventListener('input', (e) => {
    aiAutosize()
    aiPaintSend()
    // @ at line start or after space → pick page. Picking deletes that @
    const at = P.input.selectionStart
    if (e.data === '@' && (at < 2 || /\s/.test(P.input.value[at - 2]))) aiPickPage(P.input, at - 1)
  })
  aiPaintAtts()
  AC.el.addEventListener('keydown', aiPanelKeydown)
  AC.el.addEventListener('focusin', aiPaintModel) // Stay correct after changing settings in ⋯ menu too
  // Clicking a context-chip page name goes to that page
  AC.el.addEventListener('click', (e) => {
    const a = e.target.closest && e.target.closest('a[href^="#p/"]')
    if (a && AC.el.contains(a) && !(e.ctrlKey || e.metaKey)) { e.preventDefault(); location.hash = a.getAttribute('href') }
  })
}
function aiPanelKeydown(e) {
  const t = e.target, mod = e.ctrlKey || e.metaKey
  if (menu && menu.keyboard) return // Arrow · Enter · Esc in model · history menus handled by menu
  if (e.key === 'Escape' && !e.isComposing) { // Deny while waiting for approval (window stays as-is)
    e.preventDefault(); e.stopPropagation()
    if (pop) closePop(); else if (AC.busy && AC.busy.wait) aiAnswer({ kind: 'deny' }); else aiChatClose()
    return
  }
  if (t === AC.p.input) {
    // Input keys not sent to document side (undo · select all blocks · delete rows …). Only Ctrl shortcuts (search · save · Ctrl+J) pass
    if (!mod || /^[zya]$/i.test(e.key)) e.stopPropagation()
  }
}
function aiAutosize() {
  const el = AC.p.input
  el.style.height = 'auto'
  el.style.height = Math.min(el.scrollHeight, 200) + 'px'
}
function aiResizeStart(e) {
  if (e.button !== 0 || AC.mode !== 'side') return
  e.preventDefault()
  const x0 = e.clientX, w0 = AC.el.offsetWidth, max = Math.max(320, Math.min(900, innerWidth - 360))
  const move = (ev) => { AC.w = Math.max(320, Math.min(max, w0 + x0 - ev.clientX)); AC.el.style.setProperty('--ai-w', AC.w + 'px') }
  const up = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); document.body.classList.remove('db-resizing'); aiSaveUi() }
  document.body.classList.add('db-resizing')
  addEventListener('pointermove', move); addEventListener('pointerup', up)
}

// ---- Paint ----
function aiRender() {
  if (!AC.el) return
  const P = AC.p, chat = AC.chat
  const had = AC.el.contains(document.activeElement) // If clicked button redrawn and gone, focus goes to input
  P.title.firstChild.textContent = (chat && chat.title) || tt('New AI chat')
  AC.live = null
  if (!chat || !chat.messages.length) P.list.replaceChildren(aiHelloEl())
  else P.list.replaceChildren(...aiTurnEls(chat))
  aiPaintChips(); aiPaintModel(); aiPaintPerm(); aiPaintSend(); aiPaintInsert()
  P.list.scrollTop = P.list.scrollHeight
  AC.pinned = true
  if (had && AC.open && !AC.el.contains(document.activeElement)) {
    const yes = !P.input.value.trim() && P.list.querySelector('.ai-ask .ai-ask-b.primary') // When asked to allow, focus that button (Enter allows · Esc denies)
    if (yes) yes.focus({ preventScroll: true }); else P.input.focus({ preventScroll: true })
  }
}
/** Conversation → screen lines: user bubble, and answer to that question (assistant · tool messages) as one block */
function aiTurnEls(chat) {
  const out = [], results = new Map()
  for (const m of chat.messages) if (m.role === 'tool') results.set(m.tool_call_id, m)
  let turn = null
  chat.messages.forEach((m, i) => {
    if (m.role === 'user') { turn = null; out.push(aiUserEl(m)); return }
    if (m.role !== 'assistant') return
    if (!turn) { turn = []; out.push(turn) }
    turn.push(m)
  })
  const lastTurn = out[out.length - 1]
  return out.map((x) => (Array.isArray(x) ? aiTurnEl(x, results, x === lastTurn) : x))
}
function aiHelloEl() {
  const p = aiProvider(), cur = AC.cur && curPage()
  const hasText = !!cur && (cur.db || (cur.blocks || []).some((b) => blockPlain(b).trim()))
  const sug = (icon, label, run) => h('button', { type: 'button', class: 'ai-sug', onclick: run }, icon, h('span', null, label))
  const ask = (q) => () => aiSend(q)
  const fill = (q) => () => { AC.p.input.value = q; aiAutosize(); aiPaintSend(); AC.p.input.focus(); AC.p.input.setSelectionRange(q.length, q.length) }
  const lang = tt('English')
  const list = hasText ? [
    sug(svgIcon('text'), tt('Summarize this note'), ask(tt('Summarize this note.'))),
    sug(svgIcon('message-circle-question-mark'), tt('Ask about this note'), () => AC.p.input.focus()),
    sug(svgIcon('languages'), tt('Translate this note into {lang}', { lang }), ask(tt('Translate this note into {lang}.', { lang }))),
    sug(svgIcon('list-checks'), tt('Find action items'), ask(tt('Find the action items on this note and list them as a checklist, with owners and due dates if there are any.'))),
    sug(svgIcon('lightbulb'), tt('Analyze insights'), ask(tt("Analyze this note's key insights, gaps, and next steps."))),
  ] : [
    sug(svgIcon('pen-line'), tt('Write a draft'), fill(tt('Write a draft on this note about: '))),
    sug(svgIcon('lightbulb'), tt('Brainstorm ideas'), fill(tt('Put 10 ideas on this note about: '))),
    sug(svgIcon('list-checks'), tt('Make a plan'), fill(tt('Write a step-by-step plan on this note for this goal: '))),
    sug(svgIcon('plus'), tt('Create sub-notes'), fill(tt('Create these sub-notes under this note: '))),
  ]
  return h('div', { class: 'ai-hello' },
    h('div', { class: 'ai-avatar' }, svgIcon('sparkles')),
    h('h3', null, tt('How can I help?')),
    p ? null : h('div', { class: 'ai-nokey' },
      h('p', null, tt('To use AI, you need an OpenAI, OpenRouter or CommandCode API key. The default is CommandCode {model}. Keys are stored only in this browser.', { model: AI_DEFAULT_MODEL.commandcode })),
      h('button', { type: 'button', class: 'ai-pill', onclick: aiOpenSettings }, svgIcon('key-round'), tt('AI provider settings'))),
    // Warn early if model cannot use tools (answers questions only)
    p && aiNoToolsNow(p) ? h('div', { class: 'ai-nokey ai-notools' },
      h('p', null, aiNoToolsNow(p) === 'nochat' ? tt("The current model ({model}) isn't a chat model. Choose another model in settings.", { model: aiModelLabel(aiModelOf(p)) })
        : tt("The current model ({model}) can't use tools, so it only answers questions and can't read or change notes. To hand it tasks, switch to a model that uses tools.", { model: aiModelLabel(aiModelOf(p)) })),
      h('button', { type: 'button', class: 'ai-pill', onclick: aiOpenSettings }, svgIcon('settings'), tt('Change model'))) : null,
    h('div', { class: 'ai-sugs' }, list))
}
function aiUserEl(m) {
  const ctx = Array.isArray(m.ctx) && m.ctx.length ? h('div', { class: 'ai-uctx' }, m.ctx.map((c) => h('span', null, svgIcon('file-text'), c.title || tt('Untitled')))) : null
  const imgs = Array.isArray(m.images) && m.images.length ? h('div', { class: 'ai-uimgs' }, m.images.map((u) => h('img', { src: u, alt: tt('Attached image'), loading: 'lazy' }))) : null
  return h('div', { class: 'ai-u' }, imgs, m.content ? h('div', { class: 'ai-bubble' }, m.content) : null, ctx)
}
/** Answer to one question: per step (assistant message), text · tool step lines; action buttons at end */
function aiTurnEl(items, results, last) {
  const busy = !!AC.busy && last && AC.busy.chat === AC.chat
  const el = h('div', { class: 'ai-a' + (busy ? ' busy' : '') }, h('div', { class: 'ai-who' }, svgIcon('sparkles'), h('span', null, aiModelLabel(items[0].model) || 'AI')))
  for (const m of items) {
    const live = busy && AC.busy.msg === m && AC.busy.phase === 'stream'
    if (m.content || live) {
      const md = h('div', { class: 'ai-md' })
      if (m.content) aiFillMd(md, m.content)
      if (live) { AC.live = { el, md, msg: m }; if (!m.content) md.append(aiDots()) }
      el.append(md)
    }
    const calls = Array.isArray(m.tool_calls) ? m.tool_calls : []
    if (calls.length) el.append(h('div', { class: 'ai-steps' }, calls.map((c) => aiStepEl(c, results.get(c.id), busy))))
    if (m.note) el.append(h('div', { class: 'ai-note' }, m.note))
    if (m.error) el.append(h('div', { class: 'ai-err', role: 'alert' }, svgIcon('triangle-alert'), h('span', null, m.error),
      // Error text stays in history (localStorage), so recognize both old Korean and English texts
      /Key mismatch|Permission|Model|API key|permission|model name/i.test(m.error) ? h('button', { type: 'button', class: 'ai-link-btn', onclick: aiOpenSettings }, tt('Open settings')) : null))
    if (m.stopped) el.append(h('div', { class: 'ai-note' }, tt('Response stopped')))
  }
  if (!busy) el.append(aiBotActs(items, last))
  return el
}
const AI_STEP_WORD = { denied: tt('Denied'), skipped: tt('Skipped'), stopped: tt('Stopped') }
/** One line for a tool call: icon · what it did · open. Approval card while asking allow */
function aiStepEl(call, res, busy) {
  const name = call.function.name, def = AI_TOOL[name], label = def ? def.label : name
  if (res && res.status === 'ask' && res.ask) return aiAskEl(res.ask)
  const st = res && res.status !== 'ask' && res.status !== 'run' ? res.status : busy ? 'run' : 'stopped'
  const word = AI_STEP_WORD[st]
  const text = (word ? word + ' · ' : '') + ((res && res.summary) || label)
  const open = res && res.page && st === 'done' && pageById(res.page) ? h('a', { class: 'ai-step-open', href: '#p/' + res.page }, tt('Open')) : null
  return h('div', { class: 'ai-step ' + st + (def && def.write ? ' w' : ''), dataset: { tool: name } },
    h('div', { class: 'ai-step-r' }, st === 'run' ? h('span', { class: 'ai-spin', 'aria-hidden': 'true' }) : svgIcon(st === 'error' ? 'triangle-alert' : st === 'denied' ? 'ban' : aiToolIcon(name)),
      h('span', { class: 'ai-step-t' }, text), open),
    res && res.detail && st === 'error' ? h('div', { class: 'ai-step-d' }, res.detail) : null,
    res && res.feedback ? h('div', { class: 'ai-step-fb' }, res.feedback) : null)
}
/** Approval card: what changes where, with preview (now → after), allow · allow all in this conversation · deny */
function aiAskEl(a) {
  const box = (cls, label, blocks) => { const md = h('div', { class: 'ai-md' }); aiFillBlocks(md, blocks); return h('div', { class: 'ai-prev ' + cls }, h('div', { class: 'ai-prev-l' }, label), md) }
  const btn = (label, kind, cls, title) => h('button', { type: 'button', class: 'ai-ask-b ' + cls, title, onclick: () => aiAnswer({ kind }) }, label)
  const old = a.old && a.old.length ? a.old : null, add = a.blocks && a.blocks.length ? a.blocks : null
  return h('div', { class: 'ai-ask', role: 'group', 'aria-label': tt('AI edit permission request'), dataset: { tool: a.name } },
    h('div', { class: 'ai-ask-h' }, svgIcon(a.icon || 'pencil'), h('b', null, a.title)),
    h('div', { class: 'ai-ask-t' }, a.target),
    a.note ? h('div', { class: 'ai-ask-n' }, a.note) : null,
    a.view ? h('div', { class: 'ai-ask-n warn' }, tt("You're in view mode. Allowing switches to edit mode.")) : null,
    old ? box('old', add ? tt('Now', null, 'before') : tt('To be deleted'), old) : null,
    add ? box('new', old ? tt('After') : tt('To be added'), add) : null,
    h('div', { class: 'ai-ask-q' }, tt('AI wants to change the document. Allow it?')),
    h('div', { class: 'ai-ask-bs' },
      btn(tt('Allow'), 'allow', 'primary', tt('Allow this time')),
      btn(tt('Allow all in this chat'), 'always', '', tt('Makes changes in this chat without asking again')),
      btn(tt('Deny'), 'deny', 'danger', tt('Deny and stop (Esc)'))),
    h('div', { class: 'ai-ask-hint' }, tt('You can undo changes with Ctrl+Z. To do it differently, write what you want below and send it.')))
}
const aiDots = () => h('span', { class: 'ai-dots', 'aria-label': tt('Waiting for response') }, h('i'), h('i'), h('i'))
/** Buttons at end of answer: copy · regenerate (last answer only) · Add to page. Text is last step text of that answer */
function aiBotActs(items, last) {
  const m = [...items].reverse().find((x) => x.content)
  const act = (icon, label, onclick, cls = '') => h('button', { type: 'button', class: 'ai-act ' + cls, title: label, 'aria-label': label, onclick }, icon)
  return h('div', { class: 'ai-acts' },
    m ? act(svgIcon('copy'), tt('Copy'), () => copyText(m.content, tt('Copied response'))) : null,
    last ? act(svgIcon('refresh-cw'), tt('Regenerate'), aiRetry) : null,
    m ? h('button', { type: 'button', class: 'ai-act ai-ins', onclick: () => aiInsert(m) }, svgIcon('list-plus'), h('span', null, tt('Add to note'))) : null)
}
/** Repaint only in-flight response (once per frame) */
function aiPaintLive() {
  if (AC.frame) return
  AC.frame = requestAnimationFrame(() => {
    AC.frame = 0
    const L = AC.live
    if (!L || !L.md.isConnected) return
    aiFillMd(L.md, L.msg.content)
    if (!L.msg.content) L.md.append(aiDots())
    if (AC.pinned) AC.p.list.scrollTop = AC.p.list.scrollHeight
  })
}
function aiPaintChips() {
  const P = AC.p
  if (!P.chips) return
  const cur = curPage()
  const chip = (p, onx, isCur) => h('span', { class: 'ai-chip' + (isCur ? ' cur' : ''), title: isCur ? tt('Current note (follows you as you switch notes)') : pathHint(p) || p.title || '' },
    h('a', { href: '#p/' + p.id }, h('span', { class: 'ai-pi' }, pageIcon(p)), h('span', { class: 'ai-pt' }, p.title || tt('Untitled'))),
    h('button', { type: 'button', class: 'ai-x', title: tt('Remove from context'), 'aria-label': tt('Remove from context'), onclick: onx }, svgIcon('x')))
  AC.extra = AC.extra.filter((id) => pageById(id) && !(AC.cur && cur && id === cur.id))
  P.chips.replaceChildren(
    ...(AC.cur && cur ? [chip(cur, () => { AC.cur = false; aiPaintChips(); P.input.focus() }, true)] : []),
    ...AC.extra.map((id) => chip(pageById(id), () => { AC.extra = AC.extra.filter((x) => x !== id); aiPaintChips(); P.input.focus() })),
    h('button', { type: 'button', class: 'ai-add', title: tt('Add note to context (@)'), onclick: (e) => aiPickPage(e.currentTarget) }, svgIcon('at-sign'),
      AC.cur || AC.extra.length ? null : h('span', null, tt('Add note'))))
}
function aiPaintModel() {
  const p = aiProvider(), s = p && aiToolSupport(p.id, aiModelOf(p)), bad = aiNoToolsNow(p)
  // Show chosen model (default if none chosen) even without key — click goes to settings
  const st = aiSettings(), did = AI_IDS.includes(st.active) ? st.active : 'commandcode', dmodel = st[did].model || AI_DEFAULT_MODEL[did]
  // Do not repaint if unchanged: also called on focusin, and swapping pressed text would swallow click
  const sig = p ? `${p.id}|${aiModelOf(p)}|${s.tools}|${s.from}` : `|${did}|${dmodel}`
  if (AC.p.model.dataset.sig === sig && AC.p.model.firstChild) return
  AC.p.model.dataset.sig = sig
  const mlabel = aiModelLabel(p ? aiModelOf(p) : dmodel)
  AC.p.model.replaceChildren(svgIcon(bad ? 'ban' : 'sparkles'), h('span', null, mlabel), svgIcon('chevron-down'))
  AC.p.model.classList.toggle('no-tools', !!bad)
  AC.p.model.title = mlabel + (s ? ' · ' + AI_TOOLS_UI[s.tools].text : '')
  AC.p.model.setAttribute('aria-label', AC.p.model.title)
}
/** Asking with input text: send=deny+relay    */
const aiFeedbackReady = () => !!(AC.busy && AC.busy.wait && AC.p.input && AC.p.input.value.trim())
function aiPaintSend() {
  const P = AC.p
  if (!P.send) return
  const fb = aiFeedbackReady(), stop = !!AC.busy && !fb
  P.send.replaceChildren(stop ? svgIcon('square') : svgIcon('arrow-up'))
  P.send.title = fb ? tt('Deny and say what to do instead…') : stop ? tt('Stop response') : tt('Send')
  P.send.setAttribute('aria-label', P.send.title)
  P.send.classList.toggle('stop', stop)
  P.send.disabled = !AC.busy && !P.input.value.trim() && !AC.atts.length
  P.input.placeholder = AC.busy && AC.busy.wait ? tt('Deny and say what to do instead…') : AI_PLACEHOLDER
}
/** Dictation (meta-asr.js): anchored at caret; partials replace interim text, final commits, never auto-sends */
function aiPaintMic(on) {
  const b = AC.p.mic
  if (!b) return
  b.setAttribute('aria-pressed', String(!!on))
  b.setAttribute('aria-label', on ? tt('Stop dictation') : tt('Dictate'))
  b.title = on ? tt('Stop dictation') : tt('Dictate')
  b.classList.toggle('on', !!on)
  b.classList.remove('busy')
  b.style.removeProperty('--mic-lvl')
  b.style.color = on ? 'var(--accent)' : ''
}
function aiDictEnd() { AC.dict = null; aiPaintMic(false) }
async function aiDictToggle() {
  if (AC.dict && AC.dictAt && Date.now() - AC.dictAt < 300) return // accidental double-tap right after start (start is synchronous now): never start+stop in one gesture
  if (AC.dict) { AC.p.mic.classList.add('busy'); AC.dict.stop(); return } // endStream sent; final/error restores button + commits text
  if (AC.dictStarting) return // second click while key load/start in flight: no-op
  AC.dictStarting = true
  try {
    const pref = geminiTranscribePref()
    let startEngine = null
    if (pref === 'meta') {
      startEngine = (cbs) => metaAsrStart(cbs) // server holds key; missing key surfaces via onError
    } else {
      const batchModel = geminiBatchSibling(pref) // mic records first, batch-transcribes on stop; mode toggle picks server vs browser call
      startEngine = (cbs) => geminiAsrStart({ model: batchModel, ...cbs })
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { toast(tt('Could not start the microphone')); return }
    const P = AC.p, inp = P.input
    const s0 = inp.selectionStart == null ? inp.value.length : inp.selectionStart
    const s1 = inp.selectionEnd == null ? inp.value.length : inp.selectionEnd
    const dict = { prefix: inp.value.slice(0, s0), suffix: inp.value.slice(s1), lastPainted: inp.value }
    const paint = (t) => {
      if (inp.value !== dict.lastPainted) { const a = inp.selectionStart == null ? inp.value.length : inp.selectionStart, bi = inp.selectionEnd == null ? a : inp.selectionEnd; dict.prefix = inp.value.slice(0, a); dict.suffix = inp.value.slice(bi) } // user typed during dictation: re-anchor, never wipe
      inp.value = dict.prefix + t + dict.suffix
      dict.lastPainted = inp.value
      const pos = dict.prefix.length + t.length
      try { inp.setSelectionRange(pos, pos) } catch { /* detached/not focusable */ }
      aiAutosize(); aiPaintSend()
    }
    let syncDone = false
    dict.stop = startEngine({
      onPartial: (t) => { if (AC.open) paint(t) },
      onFinal: (t) => { syncDone = true; const was = AC.dict === dict || !AC.dict; aiDictEnd(); if (was) { paint(t || ''); if (AC.open) inp.focus() } },
      onError: (m) => { syncDone = true; const was = AC.dict === dict || !AC.dict; aiDictEnd(); if (was && m) toast(m, 6000) },
      onLevel: (v) => { if (AC.dict === dict) P.mic.style.setProperty('--mic-lvl', v.toFixed(3)) }, // live level → CSS fill
    })
    AC.dict = dict; AC.dictAt = Date.now()
    if (syncDone) { AC.dict = null; aiPaintMic(false) } else aiPaintMic(true)
  } finally { AC.dictStarting = false }
}
const aiPerm = () => (AC.chat && AI_PERMS.includes(AC.chat.perm) ? AC.chat.perm : AC.perm)
function aiPaintPerm() {
  const P = AC.p
  if (!P.perm) return
  const u = AI_PERM_UI[aiPerm()]
  P.perm.replaceChildren(svgIcon(u.icon), h('span', null, u.label), svgIcon('chevron-down'))
  P.perm.title = tt('Edit permission') + ' · ' + u.hint
  P.perm.setAttribute('aria-label', P.perm.title)
  P.perm.dataset.perm = aiPerm()
}
function aiPaintInsert() {
  if (!AC.el) return
  const why = aiInsertBlocked()
  for (const b of AC.el.querySelectorAll('.ai-ins')) { b.disabled = !!why; b.title = why || tt('Add the response to the note as blocks (can be undone)') }
}

// -- Action --
function aiContextPages() {
  const cur = curPage(), out = []
  if (AC.cur && cur) out.push(cur)
  for (const id of AC.extra) { const p = pageById(id); if (p && !out.includes(p)) out.push(p) }
  return out
}
function aiStartChat() {
  aiStop()
  AC.chat = null
  AC.cur = true; AC.extra = []; AC.perm = 'auto'
  AC.gen++; AC.atts = []; AC.tr = []; aiPaintAtts()
  AC.p.input.value = ''; aiAutosize()
  aiRender()
  AC.p.input.focus()
}
function aiSend(text) {
  text = str(text).trim()
  if (AC.busy) { // Asking: deny+relay words   
    if (AC.busy.wait && text) { AC.p.input.value = ''; aiAutosize(); aiAnswer({ kind: 'deny', feedback: text }) }
    return
  }
  const imgs = AC.atts.map((a) => a.url)
  if (!text && !imgs.length) return
  const p = aiProvider()
  if (!p) { aiRender(); toast(tt('Set up an AI provider key first')); aiOpenSettings(); return }
  if (!AC.chat) AC.chat = aiNewChat(AC.perm)
  const pages = aiContextPages()
  AC.chat.messages.push({ role: 'user', content: text, at: nowIso(), ...(imgs.length ? { images: imgs } : null), ...(pages.length ? { ctx: pages.map((q) => ({ id: q.id, title: q.title || tt('Untitled') })) } : null) })
  if (!AC.chat.title) AC.chat.title = (text || tt('Image')).replace(/\s+/g, ' ').slice(0, 60)
  AC.atts = []; aiPaintAtts()
  AC.p.input.value = ''; aiAutosize()
  void aiRun(p, pages)
}
/** Attachment bar: pending image thumbnails (remove ×) and audio files being transcribed */
function aiPaintAtts() {
  const P = AC.p
  if (!P.atts) return
  const thumb = (a) => h('div', { class: 'ai-att', title: a.name }, h('img', { src: a.url, alt: a.name || tt('Attached image') }),
    h('button', { type: 'button', class: 'ai-x', title: tt('Remove'), 'aria-label': tt('Remove'), onclick: () => { AC.atts = AC.atts.filter((x) => x.id !== a.id); aiPaintAtts(); aiPaintSend() } }, svgIcon('x')))
  const busy = (a) => h('div', { class: 'ai-att ai-att-tr', title: a.name }, svgIcon('file-text'), h('span', null, tt('Transcribing…')))
  P.atts.replaceChildren(...AC.atts.map(thumb), ...AC.tr.map(busy))
  P.atts.style.display = AC.atts.length || AC.tr.length ? '' : 'none'
}
/** Shrink an image file to a data URL the chat can send and keep */
async function aiImageUrl(file) {
  const raw = await readAsDataURL(file)
  const img = new Image()
  img.src = raw
  await img.decode()
  const scale = Math.min(1, AI_IMAGE_MAX / Math.max(img.naturalWidth, img.naturalHeight))
  if (scale === 1 && raw.length < 8e5 && /^image\/(png|jpeg|webp)$/.test(file.type)) return raw
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(img.naturalWidth * scale)); c.height = Math.max(1, Math.round(img.naturalHeight * scale))
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height)
  return c.toDataURL('image/jpeg', 0.85)
}
/** Paperclip: images join the message, audio files are transcribed now and the text goes into the input */
function aiAttachFiles(files) {
  for (const f of files) {
    if (/^image\//.test(f.type)) {
      if (AC.atts.length + (AC.loading || 0) >= AI_MAX_IMAGES) { toast(tt('Up to {n} images per message', { n: AI_MAX_IMAGES })); continue }
      AC.loading++
      const id = uid('att'), gen = AC.gen
      aiImageUrl(f).then((url) => { if (gen !== AC.gen) return; AC.atts.push({ id, name: f.name, url }); aiPaintAtts(); aiPaintSend() })
        .catch(() => toast(tt("Couldn't read ‘{name}’", { name: f.name })))
        .finally(() => { AC.loading = Math.max(0, (AC.loading || 1) - 1) })
    } else if (/^audio\//.test(f.type) || /\.(mp3|wav|m4a|ogg|oga|webm|aac|flac)$/i.test(f.name)) {
      if (f.size > AI_AUDIO_MAX_MB * 1024 * 1024) { toast(tt('Audio file is too large (max {n} MB)', { n: AI_AUDIO_MAX_MB })); continue }
      void aiTranscribeFile(f)
    } else toast(tt('Only images and audio files are supported'))
  }
}
async function aiTranscribeFile(file) {
  const id = uid('tr'), gen = AC.gen
  AC.tr.push({ id, name: file.name }); aiPaintAtts()
  try {
    const dataUrl = await readAsDataURL(file)
    const b64 = String(dataUrl).split(',')[1] || ''
    const mime = file.type || AI_AUDIO_MIME[(file.name.split('.').pop() || '').toLowerCase()] || 'audio/mpeg'
    const text = await geminiTranscribeData({ data: b64, mimeType: mime, durationSec: 0 })
    if (text && gen === AC.gen) {
      const cur = AC.p.input.value
      AC.p.input.value = (cur && !/\s$/.test(cur) ? cur + '\n' : cur) + text
      aiAutosize(); aiPaintSend()
    }
  } catch (e) {
    toast(tt("Couldn't transcribe audio") + ': ' + ((e && e.message) || ''))
  } finally {
    AC.tr = AC.tr.filter((x) => x.id !== id); aiPaintAtts()
  }
}
/** Agent loop: ask → if a tool is called, run it and attach the result → ask again. Ends on a tool-free answer, failure · stop · denial,
 *  or AI_MAX_STEPS. Context pages are re-read each step (a tool may have changed them). */
async function aiRun(p, pages) {
  const chat = AC.chat, model = aiModelOf(p)
  const ctl = typeof AbortController === 'function' ? new AbortController() : null
  const busy = AC.busy = { ctl, chat, msg: null, phase: 'stream', wait: null }
  try {
    for (let step = 1; ; step++) {
      const perm = AI_PERMS.includes(chat.perm) ? chat.perm : 'auto'
      const tools = aiNoToolsNow(p) ? null : aiToolSpecs(perm) // Not sent to no-tool models
      const history = aiApiMessages(chat.messages, { reasoning: p.id })
      const msg = { role: 'assistant', content: '', at: nowIso(), model: aiModelLabel(model) }
      chat.messages.push(msg)
      busy.msg = msg; busy.phase = 'stream'
      if (AC.chat === chat) aiRender()
      let r
      try {
        r = await aiChatStream(p, model, [{ role: 'system', content: aiSystemPrompt(pages, tools ? perm : null) }, ...history],
          { signal: ctl ? ctl.signal : undefined, tools, sessionId: chat.id, onDelta: (t) => { msg.content += t; if (AC.chat === chat) aiPaintLive() } })
      } catch (e) {
        if (ctl && ctl.signal.aborted) msg.stopped = true
        else msg.error = (e && e.message) || tt("Didn't receive a response")
        break
      }
      // Trial kept (shown on pick); no-tool: notify once  
      if (r.noTools) aiLearnTools(p.id, model, 'no')
      else if (r.toolsOk && aiToolSupport(p.id, model).from !== 'tried') aiLearnTools(p.id, model, 'yes')
      if ((r.noTools || !tools) && !chat.messages.some((m) => m.note === AI_NOTOOLS_NOTE)) msg.note = AI_NOTOOLS_NOTE
      if (r.noTools && AC.chat === chat) aiPaintModel()
      if (!r.toolCalls.length) { if (!msg.content.trim()) msg.error = tt('Received an empty response'); break }
      msg.tool_calls = r.toolCalls
      if (r.reasoning) msg.reasoning_details = r.reasoning // Till end (sent next step)       
      if (r.items) msg.resp_items = r.items
      busy.phase = 'tools'
      const go = await aiRunTools(chat, msg, ctl)
      chat.updated = nowIso()
      aiSaveChat(chat)
      if (!go) break
      if (step >= AI_MAX_STEPS) { msg.note = tt('It runs at most {n} steps at a time. To keep going, send “continue”.', { n: AI_MAX_STEPS }); break }
    }
  } finally {
    if (AC.busy === busy) AC.busy = null
    for (const m of chat.messages) { delete m.reasoning_details; delete m.resp_items } // Wastes space only       
    chat.updated = nowIso()
    aiSaveChat(chat)
    if (AC.chat === chat) aiRender(); else aiPaintSend()
  }
}
/** Run one step's tool calls and attach the results (tool messages). Returns whether to ask the model again (true).
 *  Read calls run together in consecutive runs (up to 10 at a time). Write calls break the run and execute one by one in order
 *  (so preview positions and undo do not tangle between calls; asking is also one by one). On denial the rest are skipped
 *  (with a leave-behind message, ask again; without one, stop). On stop the rest are filled in as stopped. */
async function aiRunTools(chat, msg, ctl) {
  let skip = '', go = true
  const runOne = async (call) => {
    const def = AI_TOOL[call.function.name]
    const res = { role: 'tool', tool_call_id: call.id, name: call.function.name, content: '', at: nowIso(), status: 'run' }
    chat.messages.push(res)
    try {
      const stopped = ctl && ctl.signal.aborted
      if (skip || stopped) {
        Object.assign(res, { status: stopped ? 'stopped' : 'skipped', summary: def ? def.label : call.function.name,
          content: JSON.stringify({ ok: false, error: stopped ? 'The user stopped the assistant.' : 'Skipped because the user denied an earlier action.' }) })
        return
      }
      const out = await aiExecTool(call, { chat, perm: AI_PERMS.includes(chat.perm) ? chat.perm : 'auto', ask: (a) => aiAsk(chat, res, a, ctl), signal: ctl && ctl.signal })
      delete res.ask
      Object.assign(res, { status: out.status, content: aiResultText(out.result), summary: out.summary,
        ...(out.detail ? { detail: out.detail } : null), ...(out.page ? { page: out.page } : null), ...(out.feedback ? { feedback: out.feedback } : null) })
      if (out.status === 'denied') { skip = 'denied'; if (!out.feedback) go = false }
      if (out.status === 'stopped') { skip = 'stopped'; go = false }
    } catch (e) {
      delete res.ask
      Object.assign(res, { status: 'error', summary: tt('{tool} failed', { tool: def ? def.label : call.function.name }),
        content: JSON.stringify({ ok: false, error: 'The tool failed: ' + ((e && e.message) || 'unknown error') }) })
    }
  }
  let batch = []
  const flush = async () => {
    const runs = batch; batch = []
    for (let i = 0; i < runs.length; i += 10) await Promise.all(runs.slice(i, i + 10).map(runOne))
    if (runs.length && AC.chat === chat) aiRender()
  }
  try {
    for (const call of msg.tool_calls) {
      const def = AI_TOOL[call.function.name]
      if (def && !def.write && !skip) { batch.push(call); continue }
      await flush()
      await runOne(call)
      if (AC.chat === chat) aiRender()
    }
    await flush()
  } finally { // Death mid-run: no empty result (paired)          
    const have = new Map()
    for (const m of chat.messages.slice(chat.messages.indexOf(msg) + 1)) if (m.role === 'tool') {
      if (m.status === 'run') { delete m.ask; Object.assign(m, { status: 'stopped', content: JSON.stringify({ ok: false, error: 'Interrupted before this tool ran.' }) }) }
      have.set(m.tool_call_id, (have.get(m.tool_call_id) || 0) + 1)
    }
    for (const call of msg.tool_calls) {
      const n = have.get(call.id) || 0
      if (n) { have.set(call.id, n - 1); continue }
      const def = AI_TOOL[call.function.name]
      chat.messages.push({ role: 'tool', tool_call_id: call.id, name: call.function.name, content: JSON.stringify({ ok: false, error: 'Interrupted before this tool ran.' }), at: nowIso(), status: 'stopped', summary: def ? def.label : call.function.name })
    }
  }
  if (ctl && ctl.signal.aborted) { go = false; msg.stopped = true }
  return go
}
/** Ask allow:draw card, wait reply/stop        */
function aiAsk(chat, res, a, ctl) {
  return new Promise((resolve) => {
    const busy = AC.busy
    const w = { res, finish: null }
    const onAbort = () => w.finish({ kind: 'stop' })
    w.finish = (d) => {
      if (!busy || busy.wait !== w) return
      busy.wait = null
      if (ctl) ctl.signal.removeEventListener('abort', onAbort)
      resolve(d)
    }
    res.status = 'ask'; res.ask = a
    busy.wait = w
    if (ctl) ctl.signal.addEventListener('abort', onAbort)
    if (AC.chat === chat && AC.open) {
      aiRender()
      // Chat focus→allow btn (Enter/Esc); typed text kept          
      const yes = AC.p.list.querySelector('.ai-ask .ai-ask-b.primary')
      if (yes && AC.el.contains(document.activeElement) && !AC.p.input.value.trim()) yes.focus({ preventScroll: true })
    } else toastAction(tt('AI is waiting for permission to change the document'), tt('View'), () => { if (AC.chat !== chat) { AC.chat = chat; AC.perm = chat.perm } aiChatOpen() }, 10000)
  })
}
/** Approval reply:allow·always(chat now unasked)·deny(feedback→model, continue)  */
function aiAnswer(d) {
  const busy = AC.busy, w = busy && busy.wait
  if (!w) return
  if (d.kind === 'always') { busy.chat.perm = 'auto'; if (AC.chat === busy.chat) AC.perm = 'auto'; aiPaintPerm() }
  w.finish(d)
}
function aiStop() { if (AC.busy && AC.busy.ctl) AC.busy.ctl.abort() }
/** Drop last answer (steps+results); resend Q in old ctx. Doc edits stay(Ctrl+Z) */
function aiRetry() {
  const chat = AC.chat
  if (!chat || AC.busy) return
  const p = aiProvider()
  if (!p) { aiOpenSettings(); return }
  while (chat.messages.length && chat.messages[chat.messages.length - 1].role !== 'user') chat.messages.pop()
  const q = chat.messages[chat.messages.length - 1]
  if (!q) return
  const pages = (q.ctx || []).map((c) => pageById(c.id)).filter(Boolean)
  void aiRun(p, pages)
}
function aiInsert(m) {
  const r = aiInsertToPage(m.content, AC.lastBlock)
  if (!r) return
  AC.lastBlock = { page: r.page, id: r.id } // Below it     
  toast(tt('Added {n} blocks to the note (Ctrl+Z to undo)', { n: r.count }))
}
function aiOpenSettings() {
  Promise.resolve(openAiSettings()).then(() => { if (AC.el) aiRender() })
}
function aiLoadChat(id) {
  const c = aiLoadChats().find((x) => x.id === id)
  if (!c) return
  if (!(AC.chat && AC.chat.id === id)) { aiStop(); AC.chat = c; AC.perm = c.perm } // Chat switch stops reply (saved)
  aiRender()
  AC.p.input.focus()
}

// -- Menu · Pick -- 
function aiHistoryMenu(anchor) {
  const chats = aiLoadChats(), curId = AC.chat && AC.chat.id
  const items = [{ label: tt('New chat'), icon: 'square-pen', action: aiStartChat }]
  if (chats.length) items.push({ section: tt('Recent chats') }, ...chats.map((c) => ({ label: c.title || tt('Untitled chat'), hint: cmTime(c.updated || c.created), checked: c.id === curId, action: () => aiLoadChat(c.id) })))
  if (AC.chat && AC.chat.messages.length) items.push({ section: tt('This chat') }, { label: tt('Delete this chat'), icon: '🗑', danger: true, action: () => {
    const id = AC.chat.id
    aiStop(); aiDeleteChat(id); aiStartChat(); toast(tt('Chat deleted'))
  } })
  openMenu(anchor.getBoundingClientRect(), items, { keyboard: true, cls: 'ai-menu' })
}
function aiModelMenu(anchor) {
  const s = aiSettings(), cur = aiProvider()
  const items = [{ section: tt('Model') }]
  for (const id of AI_IDS) {
    const p = aiProvider(id)
    const model = p ? aiModelOf(p) : (s[id].model || AI_DEFAULT_MODEL[id])
    const t = aiToolSupport(id, model).tools
    items.push({ label: aiModelLabel(model), hint: (p ? (s[id].model ? tt('Your model') : tt('Default model')) : tt('No key')) + ' · ' + AI_TOOLS_UI[t].short, icon: t === 'no' || t === 'nochat' ? 'ban' : 'sparkles', checked: cur ? cur.id === id : (s.active || 'commandcode') === id,
      action: () => { aiSaveSettings({ ...s, active: id }); aiPaintModel(); if (p) { if (!AC.chat || !AC.chat.messages.length) aiRender() } else aiOpenSettings() } })
  }
  items.push({ section: tt('Settings') }, { label: tt('Model & key settings…'), icon: 'key-round', action: aiOpenSettings })
  openMenu(anchor.getBoundingClientRect(), items, { keyboard: true, cls: 'ai-menu' })
}
/** Edit perm: auto(default)·ask·read-only, per chat (new=auto)   */
function aiPermMenu(anchor) {
  const cur = aiPerm()
  const items = [{ section: tt('Edit permission') }, ...AI_PERMS.map((k) => ({ label: AI_PERM_UI[k].label, hint: AI_PERM_UI[k].hint, icon: AI_PERM_UI[k].icon, checked: k === cur, action: () => aiSetPerm(k) }))]
  openMenu(anchor.getBoundingClientRect(), items, { keyboard: true, cls: 'ai-menu ai-perm-menu' })
}
function aiSetPerm(k) {
  if (!AI_PERMS.includes(k)) return
  AC.perm = k
  if (AC.chat) { AC.chat.perm = k; if (AC.chat.messages.length && !AC.busy) aiSaveChat(AC.chat) }
  aiPaintPerm()
  // Mid-ask→auto: allow; →read: deny        
  if (AC.busy && AC.busy.wait && AC.busy.chat === AC.chat && k !== 'ask') aiAnswer({ kind: k === 'auto' ? 'allow' : 'deny' })
}
/** Context page pick. atPos=@spot (pick drops @)  */
function aiPickPage(anchor, atPos = -1) {
  const input = h('input', { type: 'text', class: 'pq', placeholder: tt('Search notes to add to context'), spellcheck: 'false', 'aria-label': tt('Search notes') })
  const listEl = h('div', { class: 'olist' })
  let found = [], active = 0
  const pick = (p) => {
    closePop()
    if (!p) return
    const cur = curPage()
    if (cur && p.id === cur.id) AC.cur = true
    else if (!AC.extra.includes(p.id)) AC.extra.push(p.id)
    const ta = AC.p.input
    if (atPos >= 0 && ta.value[atPos] === '@') { ta.value = ta.value.slice(0, atPos) + ta.value.slice(atPos + 1); ta.setSelectionRange(atPos, atPos) }
    aiPaintChips(); aiPaintSend()
    ta.focus()
  }
  const paint = () => Array.from(listEl.children).forEach((el, i) => el.classList.toggle('active', i === active))
  const fill = () => {
    const q = input.value.trim().toLowerCase(), cur = curPage(), arch = archivedIds()
    const inCtx = new Set(aiContextPages().map((p) => p.id))
    found = S.doc.pages.filter((p) => !p.tpl && !arch.has(p.id) && !inCtx.has(p.id) && (!q || (p.title || tt('Untitled')).toLowerCase().includes(q)))
      .sort((a, b) => (cur && a.id === cur.id ? -1 : cur && b.id === cur.id ? 1 : str(b.updated || b.created).localeCompare(str(a.updated || a.created)))).slice(0, 30)
    active = 0
    listEl.replaceChildren(...found.map((p, i) => h('div', { class: 'oi', onmousedown: (e) => e.preventDefault(), onclick: () => pick(p), onmousemove: () => { if (active !== i) { active = i; paint() } } },
      h('span', null, pageIcon(p)),
      h('span', { style: 'min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap' }, p.title || tt('Untitled'),
        cur && p.id === cur.id ? h('small', { style: 'color:var(--faint);margin-left:6px' }, tt('Current note'))
          : pathHint(p) ? h('small', { style: 'color:var(--faint);margin-left:6px' }, pathHint(p)) : null))))
    if (!found.length) listEl.append(h('div', { class: 'pad', style: 'color:var(--faint)' }, tt('No notes to add')))
    paint()
  }
  input.addEventListener('input', fill)
  input.addEventListener('keydown', (e) => {
    if (e.isComposing || e.keyCode === 229) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (!found.length) return
      active = (active + (e.key === 'ArrowDown' ? 1 : -1) + found.length) % found.length
      paint()
      listEl.children[active].scrollIntoView({ block: 'nearest' })
    } else if (e.key === 'Enter') { e.preventDefault(); pick(found[active]) }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closePop(); AC.p.input.focus() }
  })
  fill()
  const rect = anchor.getBoundingClientRect()
  openPop({ getBoundingClientRect: () => rect }, () => h('div', null, h('div', { class: 'sec' }, tt('Add note to context')), input, listEl), { focus: '.pq', cls: 'ai-pick' })
}
