// ---- AI 채팅 창 (노션 AI 채팅처럼) -------------------------------------------------------
// · 오른쪽 아래 둥근 단추(또는 Ctrl+J)로 연다. 떠 있는 창(오른쪽 아래) ↔ 오른쪽 고정 창(본문이 좁아진다, 끌어서 너비 조절).
// · 머리: 대화 제목(누르면 최근 대화 · 새 채팅 · 삭제) · 새 채팅 · 고정/띄우기 · 닫기.
// · 빈 대화: 인사와 제안(요약 · 질문 · 번역 · 할 일 찾기 · 인사이트). 키가 없으면 프로바이더 설정으로 안내한다.
// · 입력: 맥락 칩(지금 페이지 · @로 더한 페이지, ×로 뺀다) · 여러 줄 입력(Enter 보내기, Shift+Enter 줄바꿈, @ 페이지 추가)
//   · 모델 단추(키가 있는 프로바이더 사이 바꾸기, 설정 열기) · 편집 권한 단추(편집 전 묻기 · 자동 허용 · 읽기만) · 보내기/중지.
// · 에이전트 루프(aiRun): 모델이 도구를 부르면 실행하고(ai-agent.js) 결과를 돌려주며, 도구 없이 답할 때까지 되풀이한다.
//   질문 하나의 답(여러 단계)은 한 덩어리(.ai-a)로 그리고, 도구 호출은 그 안에 단계 줄(.ai-step)로 보인다.
// · 편집 권한: 쓰기 도구는 승인 카드(.ai-ask)로 묻는다 — 허용 · 이 대화에서 모두 허용 · 거부(Esc).
//   묻는 동안 입력칸에 적어 보내면 거부하고 그 말을 모델에 전한다(모델은 그 말대로 이어 간다). 거부만 하면 거기서 멈춘다.
// · 응답: 받는 대로 그린다. 복사 · 다시 생성 · 페이지에 추가(편집 모드, 마지막으로 글을 고치던 블록 뒤 또는 페이지 끝).
// 창을 닫아도 받던 응답 · 작업은 이어 간다(허용을 기다리면 알림). 창 모양(띄움/고정, 너비)만 이 브라우저에 기억한다.
const AC = { fab: null, el: null, open: false, mode: 'float', w: 400, chat: null, cur: true, extra: [], busy: null, lastBlock: null, live: null, frame: 0, pinned: true, perm: 'auto', p: {} }
const AI_NOTOOLS_NOTE = tt("This model doesn't support tool calls, so it can't read or change notes directly. To hand off tasks, switch to a model that supports tools.")
/** 지금 모델이 도구를 못 쓰는 줄 알면(못 씀 · 채팅 불가) 그 판정. 모르거나 쓰면 '' */
const aiNoToolsNow = (p) => { const t = p ? aiToolSupport(p.id, aiModelOf(p)).tools : ''; return t === 'no' || t === 'nochat' ? t : '' }
const AI_PERM_UI = {
  ask: { icon: 'pen-line', label: tt('Ask before editing'), hint: tt('Asks for permission before changing notes') },
  auto: { icon: 'zap', label: tt('Allow edits automatically'), hint: tt('Makes changes in this chat without asking') },
  read: { icon: 'eye', label: tt('Read only'), hint: tt("AI only reads notes and doesn't change them") },
}
const AI_PLACEHOLDER = tt('Ask AI or hand it a task. Type @ to add a note')

/** renderAll 끝에서 부른다: 처음이면 단추를 만들고, 열려 있으면 맥락 칩과 "페이지에 추가" 상태를 맞춘다 */
function aiChatSync() {
  if (!AC.fab) aiChatInit()
  if (!AC.el || !AC.open) return
  if (!AC.chat || !AC.chat.messages.length) aiRender() // 빈 대화의 제안은 지금 페이지를 따른다
  else { aiPaintChips(); aiPaintInsert() }
}
function aiChatInit() {
  AC.fab = h('button', { class: 'ai-fab', type: 'button', 'aria-label': tt('Open AI chat'), onclick: () => aiChatOpen() }, svgIcon('sparkles'))
  hoverTip(AC.fab, tt('<b>Ask AI</b><br>Ask about this note or hand off a task · Ctrl+J'))
  document.body.append(AC.fab)
  const u = lsGet(AI_UI_KEY, {})
  AC.mode = isObj(u) && u.mode === 'side' ? 'side' : 'float'
  AC.w = isObj(u) && u.w >= 320 && u.w <= 900 ? u.w : 400
  // "페이지에 추가"의 자리: 마지막으로 글을 고치던 블록
  ui.page.addEventListener('focusin', (e) => { const row = e.target.closest && e.target.closest('.blk[data-id]'); if (row) AC.lastBlock = { page: S.pageId, id: row.dataset.id } })
}
const aiSaveUi = () => lsSet(AI_UI_KEY, { mode: AC.mode, w: Math.round(AC.w) })
function aiChatToggle() { if (AC.open) aiChatClose(); else aiChatOpen() }
function aiChatOpen() {
  if (!AC.fab) aiChatInit()
  if (!AC.el) aiBuildPanel()
  if (!AC.open) { AC.open = true; aiMount() }
  aiRender()
  if (!(matchMedia('(pointer:coarse)').matches || innerWidth <= 760)) AC.p.input.focus() // 모바일 하단 시트: 키보드 자동 오픈 금지
}
function aiChatClose() {
  if (!AC.open) return
  AC.open = false
  closePop(); closeMenu()
  if (moOn()) {
    const rect = AC.el.getBoundingClientRect()
    if (rect.width) moGhost(AC.el, rect)?.classList.add('mo-ai-exit')
    moDrawerSpace(AC.el, ui.main, false)
  }
  AC.el.remove()
  document.body.classList.remove('ai-open', 'ai-docked')
}
/** 지금 모양(띄움/고정)대로 창을 붙인다 */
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

// ---- 창 만들기 ----
function aiBuildPanel() {
  const btn = (icon, title, onclick, cls = '') => h('button', { type: 'button', class: 'ai-ib ' + cls, title, 'aria-label': title, onclick }, icon)
  const P = AC.p
  P.title = h('button', { type: 'button', class: 'ai-title', title: tt('Recent chats'), onclick: (e) => aiHistoryMenu(e.currentTarget) }, h('span', null), svgIcon('chevron-down'))
  P.dock = btn(svgIcon('panel-right'), tt('Dock to the right'), () => aiSetMode(AC.mode === 'side' ? 'float' : 'side'))
  P.list = h('div', { class: 'ai-list', role: 'log', 'aria-live': 'polite' })
  P.list.addEventListener('scroll', () => { AC.pinned = P.list.scrollHeight - P.list.scrollTop - P.list.clientHeight < 40 }, { passive: true })
  P.chips = h('div', { class: 'ai-chips' })
  P.input = h('textarea', { class: 'ai-input', rows: '1', spellcheck: 'false', 'aria-label': tt('Message to AI'), placeholder: AI_PLACEHOLDER })
  P.model = h('button', { type: 'button', class: 'ai-model-btn', title: tt('Provider · model'), onclick: (e) => aiModelMenu(e.currentTarget) })
  P.perm = h('button', { type: 'button', class: 'ai-perm-btn', onclick: (e) => aiPermMenu(e.currentTarget) })
  P.send = h('button', { type: 'button', class: 'ai-send', onclick: () => (AC.busy && !aiFeedbackReady() ? aiStop() : aiSend(P.input.value)) })
  const rz = h('div', { class: 'ai-rz', title: tt('Drag to resize'), onpointerdown: aiResizeStart })
  AC.el = h('section', { class: 'ai-panel', role: 'dialog', 'aria-label': tt('AI chat') }, rz,
    h('header', { class: 'ai-top' }, P.title, h('span', { class: 'ai-grow' }),
      btn(svgIcon('square-pen'), tt('New chat'), () => aiStartChat()), P.dock, btn(svgIcon('x'), tt('Close (Esc)'), aiChatClose)),
    P.list,
    h('div', { class: 'ai-compose', onmousedown: (e) => { if (e.target === e.currentTarget) { e.preventDefault(); P.input.focus() } } },
      P.chips, P.input, h('div', { class: 'ai-cbar' }, P.model, P.perm, h('span', { class: 'ai-grow' }), P.send)))
  P.input.addEventListener('input', (e) => {
    aiAutosize()
    aiPaintSend()
    // 줄 처음이나 빈칸 뒤의 @ → 페이지 고르기. 고르면 그 @는 지운다
    const at = P.input.selectionStart
    if (e.data === '@' && (at < 2 || /\s/.test(P.input.value[at - 2]))) aiPickPage(P.input, at - 1)
  })
  AC.el.addEventListener('keydown', aiPanelKeydown)
  AC.el.addEventListener('focusin', aiPaintModel) // ⋯ 메뉴에서 설정을 바꾼 뒤에도 맞게
  // 맥락 칩의 페이지 이름을 누르면 그 페이지로
  AC.el.addEventListener('click', (e) => {
    const a = e.target.closest && e.target.closest('a[href^="#p/"]')
    if (a && AC.el.contains(a) && !(e.ctrlKey || e.metaKey)) { e.preventDefault(); location.hash = a.getAttribute('href') }
  })
}
function aiPanelKeydown(e) {
  const t = e.target, mod = e.ctrlKey || e.metaKey
  if (menu && menu.keyboard) return // 모델 · 기록 메뉴의 화살표 · Enter · Esc는 메뉴가 받는다
  if (e.key === 'Escape' && !e.isComposing) { // 허용을 기다리는 중이면 거부(창은 그대로)
    e.preventDefault(); e.stopPropagation()
    if (pop) closePop(); else if (AC.busy && AC.busy.wait) aiAnswer({ kind: 'deny' }); else aiChatClose()
    return
  }
  if (t === AC.p.input) {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); aiSend(AC.p.input.value) }
    // 입력칸의 키는 문서 쪽(실행 취소 · 블록 전체 선택 · 행 삭제 …)으로 보내지 않는다. Ctrl 단축키(검색 · 저장 · Ctrl+J)만 통과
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

// ---- 그리기 ----
function aiRender() {
  if (!AC.el) return
  const P = AC.p, chat = AC.chat
  const had = AC.el.contains(document.activeElement) // 누른 단추가 다시 그려져 사라지면 초점은 입력칸으로
  P.title.firstChild.textContent = (chat && chat.title) || tt('New AI chat')
  AC.live = null
  if (!chat || !chat.messages.length) P.list.replaceChildren(aiHelloEl())
  else P.list.replaceChildren(...aiTurnEls(chat))
  aiPaintChips(); aiPaintModel(); aiPaintPerm(); aiPaintSend(); aiPaintInsert()
  P.list.scrollTop = P.list.scrollHeight
  AC.pinned = true
  if (had && AC.open && !AC.el.contains(document.activeElement)) {
    const yes = !P.input.value.trim() && P.list.querySelector('.ai-ask .ai-ask-b.primary') // 허용을 물으면 그 단추로(Enter 허용 · Esc 거부)
    if (yes) yes.focus({ preventScroll: true }); else P.input.focus({ preventScroll: true })
  }
}
/** 대화 → 화면 줄들: 사용자 말풍선, 그리고 그 질문에 대한 답(assistant · tool 메시지들)을 한 덩어리로 */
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
  // 한국어 · 영어 화면: 페이지가 대부분 한국어면 영어로, 아니면 한국어로 옮기자고 한다(언어 이름과 요청 문장은 화면 언어로).
  // 중국어 · 일본어 화면: 페이지가 이미 그 글자로 쓰였으면 영어로, 아니면 화면 언어로
  const text = cur ? (cur.title || '') + ' ' + (cur.blocks || []).map(blockPlain).join(' ') : ''
  const own = { zh: [/[\u4e00-\u9fff]/g, tt('Chinese')], ja: [/[\u3040-\u30ff\u4e00-\u9fff]/g, tt('Japanese')] }[UI_LANG]
  const lang = own ? (aiMostlyIn(text, own[0]) ? tt('English') : own[1]) : cur && aiMostlyKorean(text) ? tt('English') : tt('Korean')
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
    // 도구를 못 쓰는 모델이면 미리 알린다(질문에 답만 한다)
    p && aiNoToolsNow(p) ? h('div', { class: 'ai-nokey ai-notools' },
      h('p', null, aiNoToolsNow(p) === 'nochat' ? tt("The current model ({model}) isn't a chat model. Choose another model in settings.", { model: aiModelOf(p) })
        : tt("The current model ({model}) can't use tools, so it only answers questions and can't read or change notes. To hand it tasks, switch to a model that uses tools.", { model: aiModelOf(p) })),
      h('button', { type: 'button', class: 'ai-pill', onclick: aiOpenSettings }, svgIcon('settings'), tt('Change model'))) : null,
    h('div', { class: 'ai-sugs' }, list))
}
const aiMostlyKorean = (t) => { const ko = (t.match(/[가-힯]/g) || []).length, en = (t.match(/[a-z]/gi) || []).length; return ko * 2 >= en }
/** 글이 대부분 re의 글자(중국어 · 일본어)인가: 그 글자가 있고, 한글 · 로마자보다 많다(한 글자가 낱말 하나쯤이라 2배로 센다) */
const aiMostlyIn = (t, re) => { const n = (t.match(re) || []).length, other = (t.match(/[a-z가-힯]/gi) || []).length; return n > 0 && n * 2 >= other }
function aiUserEl(m) {
  const ctx = Array.isArray(m.ctx) && m.ctx.length ? h('div', { class: 'ai-uctx' }, m.ctx.map((c) => h('span', null, svgIcon('file-text'), c.title || tt('Untitled')))) : null
  return h('div', { class: 'ai-u' }, h('div', { class: 'ai-bubble' }, m.content), ctx)
}
/** 질문 하나에 대한 답: 단계(assistant 메시지)마다 글 · 도구 단계 줄, 끝에 동작 단추 */
function aiTurnEl(items, results, last) {
  const busy = !!AC.busy && last && AC.busy.chat === AC.chat
  const el = h('div', { class: 'ai-a' + (busy ? ' busy' : '') }, h('div', { class: 'ai-who' }, svgIcon('sparkles'), h('span', null, items[0].model || 'AI')))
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
      // 오류 글은 기록(localStorage)에 남으므로 예전 한국어 글과 영어 글을 모두 알아본다
      /키가 맞지|권한|모델|API key|permission|model name/i.test(m.error) ? h('button', { type: 'button', class: 'ai-link-btn', onclick: aiOpenSettings }, tt('Open settings')) : null))
    if (m.stopped) el.append(h('div', { class: 'ai-note' }, tt('Response stopped')))
  }
  if (!busy) el.append(aiBotActs(items, last))
  return el
}
const AI_STEP_WORD = { denied: tt('Denied'), skipped: tt('Skipped'), stopped: tt('Stopped') }
/** 도구 호출 한 줄: 아이콘 · 무엇을 했는지 · 열기. 허용을 묻는 중이면 승인 카드 */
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
/** 승인 카드: 무엇을 어디에 바꾸는지와 미리보기(지금 → 바뀐 뒤), 허용 · 이 대화에서 모두 허용 · 거부 */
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
      btn(tt('Allow'), 'allow', 'primary', tt('Allow this time (Enter)')),
      btn(tt('Allow all in this chat'), 'always', '', tt('Makes changes in this chat without asking again')),
      btn(tt('Deny'), 'deny', 'danger', tt('Deny and stop (Esc)'))),
    h('div', { class: 'ai-ask-hint' }, tt('You can undo changes with Ctrl+Z. To do it differently, write what you want below and send it.')))
}
const aiDots = () => h('span', { class: 'ai-dots', 'aria-label': tt('Waiting for response') }, h('i'), h('i'), h('i'))
/** 답 끝의 단추: 복사 · 다시 생성(마지막 답만) · 페이지에 추가. 글은 그 답의 마지막 단계 글 */
function aiBotActs(items, last) {
  const m = [...items].reverse().find((x) => x.content)
  const act = (icon, label, onclick, cls = '') => h('button', { type: 'button', class: 'ai-act ' + cls, title: label, 'aria-label': label, onclick }, icon)
  return h('div', { class: 'ai-acts' },
    m ? act(svgIcon('copy'), tt('Copy'), () => copyText(m.content, tt('Copied response'))) : null,
    last ? act(svgIcon('refresh-cw'), tt('Regenerate'), aiRetry) : null,
    m ? h('button', { type: 'button', class: 'ai-act ai-ins', onclick: () => aiInsert(m) }, svgIcon('list-plus'), h('span', null, tt('Add to note'))) : null)
}
/** 받는 중인 응답만 다시 그린다(한 프레임에 한 번) */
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
  // 키가 없어도 고른(없으면 CommandCode) 프로바이더와 모델을 보인다 — 눌러서 설정으로 간다
  const st = aiSettings(), did = AI_IDS.includes(st.active) ? st.active : 'commandcode', dmodel = st[did].model || AI_DEFAULT_MODEL[did]
  // 그대로면 다시 그리지 않는다: 창에 초점이 들어올 때(focusin)도 부르는데, 누르는 중인 글자를 갈아 끼우면 click이 오지 않는다
  const sig = p ? `${p.id}|${aiModelOf(p)}|${s.tools}|${s.from}` : `|${did}|${dmodel}`
  if (AC.p.model.dataset.sig === sig && AC.p.model.firstChild) return
  AC.p.model.dataset.sig = sig
  AC.p.model.replaceChildren(svgIcon(bad ? 'ban' : 'sparkles'), h('span', null, p ? `${p.name} · ${aiModelOf(p)}` : `${AI_PROVIDERS[did].name} · ${dmodel}`), svgIcon('chevron-down'))
  AC.p.model.classList.toggle('no-tools', !!bad)
  AC.p.model.title = tt('Provider · model') + (s ? ' · ' + AI_TOOLS_UI[s.tools].text : '')
}
/** 허용을 묻는 중에 입력칸에 글이 있으면: 보내기 = 거부하고 그 말을 전하기 */
const aiFeedbackReady = () => !!(AC.busy && AC.busy.wait && AC.p.input && AC.p.input.value.trim())
function aiPaintSend() {
  const P = AC.p
  if (!P.send) return
  const fb = aiFeedbackReady(), stop = !!AC.busy && !fb
  P.send.replaceChildren(stop ? svgIcon('square') : svgIcon('arrow-up'))
  P.send.title = fb ? tt('Deny and say what to do instead (Enter)') : stop ? tt('Stop response') : tt('Send (Enter)')
  P.send.setAttribute('aria-label', P.send.title)
  P.send.classList.toggle('stop', stop)
  P.send.disabled = !AC.busy && !P.input.value.trim()
  P.input.placeholder = AC.busy && AC.busy.wait ? tt('Deny and say what to do instead…') : AI_PLACEHOLDER
}
const aiPerm = () => (AC.chat && AI_PERMS.includes(AC.chat.perm) ? AC.chat.perm : AC.perm)
function aiPaintPerm() {
  const P = AC.p
  if (!P.perm) return
  const u = AI_PERM_UI[aiPerm()]
  P.perm.replaceChildren(svgIcon(u.icon), h('span', null, u.label), svgIcon('chevron-down'))
  P.perm.title = tt('Edit permission') + ' · ' + u.hint
  P.perm.dataset.perm = aiPerm()
}
function aiPaintInsert() {
  if (!AC.el) return
  const why = aiInsertBlocked()
  for (const b of AC.el.querySelectorAll('.ai-ins')) { b.disabled = !!why; b.title = why || tt('Add the response to the note as blocks (can be undone)') }
}

// ---- 동작 ----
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
  AC.p.input.value = ''; aiAutosize()
  aiRender()
  AC.p.input.focus()
}
function aiSend(text) {
  text = str(text).trim()
  if (!text) return
  if (AC.busy) { // 허용을 묻는 중: 거부하고 그 말을 모델에 전한다
    if (AC.busy.wait) { AC.p.input.value = ''; aiAutosize(); aiAnswer({ kind: 'deny', feedback: text }) }
    return
  }
  const p = aiProvider()
  if (!p) { aiRender(); toast(tt('Set up an AI provider key first')); aiOpenSettings(); return }
  if (!AC.chat) AC.chat = aiNewChat(AC.perm)
  const pages = aiContextPages()
  AC.chat.messages.push({ role: 'user', content: text, at: nowIso(), ...(pages.length ? { ctx: pages.map((q) => ({ id: q.id, title: q.title || tt('Untitled') })) } : null) })
  if (!AC.chat.title) AC.chat.title = text.replace(/\s+/g, ' ').slice(0, 60)
  AC.p.input.value = ''; aiAutosize()
  void aiRun(p, pages)
}
/** 에이전트 루프: 묻고 → 도구를 부르면 실행해 결과를 붙이고 → 다시 묻는다. 도구 없이 답하거나, 실패 · 멈춤 · 거부이거나,
 *  AI_MAX_STEPS번이면 끝. 맥락 페이지는 단계마다 다시 읽는다(도구가 바꿨을 수 있다). */
async function aiRun(p, pages) {
  const chat = AC.chat, model = aiModelOf(p)
  const ctl = typeof AbortController === 'function' ? new AbortController() : null
  const busy = AC.busy = { ctl, chat, msg: null, phase: 'stream', wait: null }
  try {
    for (let step = 1; ; step++) {
      const perm = AI_PERMS.includes(chat.perm) ? chat.perm : 'auto'
      const tools = aiNoToolsNow(p) ? null : aiToolSpecs(perm) // 도구를 못 쓰는 줄 아는 모델에는 보내지 않는다
      const history = aiApiMessages(chat.messages, { reasoning: p.id })
      const msg = { role: 'assistant', content: '', at: nowIso(), model: `${p.name} · ${model}` }
      chat.messages.push(msg)
      busy.msg = msg; busy.phase = 'stream'
      if (AC.chat === chat) aiRender()
      let r
      try {
        r = await aiChatStream(p, model, [{ role: 'system', content: aiSystemPrompt(pages, tools ? perm : null) }, ...history],
          { signal: ctl ? ctl.signal : undefined, tools, onDelta: (t) => { msg.content += t; if (AC.chat === chat) aiPaintLive() } })
      } catch (e) {
        if (ctl && ctl.signal.aborted) msg.stopped = true
        else msg.error = (e && e.message) || tt("Didn't receive a response")
        break
      }
      // 써 본 결과를 기억한다(모델을 고를 때 보인다). 도구 없이 답하면 대화마다 한 번 알린다
      if (r.noTools) aiLearnTools(p.id, model, 'no')
      else if (r.toolsOk && aiToolSupport(p.id, model).from !== 'tried') aiLearnTools(p.id, model, 'yes')
      if ((r.noTools || !tools) && !chat.messages.some((m) => m.note === AI_NOTOOLS_NOTE)) msg.note = AI_NOTOOLS_NOTE
      if (r.noTools && AC.chat === chat) aiPaintModel()
      if (!r.toolCalls.length) { if (!msg.content.trim()) msg.error = tt('Received an empty response'); break }
      msg.tool_calls = r.toolCalls
      if (r.reasoning) msg.reasoning_details = r.reasoning // 이 질문이 끝날 때까지만 둔다(다음 단계 요청에 돌려준다)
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
    for (const m of chat.messages) { delete m.reasoning_details; delete m.resp_items } // 다음 질문부터는 필요 없고, 크기만 차지한다
    chat.updated = nowIso()
    aiSaveChat(chat)
    if (AC.chat === chat) aiRender(); else aiPaintSend()
  }
}
/** 한 단계의 도구 호출들을 실행하고 결과(tool 메시지)를 붙인다. 이어서 모델에 물을지(true) 돌려준다.
 *  읽기 호출은 연속 구간끼리 모아 한꺼번에 실행한다(최대 10개씩). 쓰기 호출은 구간을 끊고 하나씩 순서대로 실행한다
 *  (미리보기에서 잡은 자리와 실행 취소가 호출끼리 얽히지 않게; 묻지도 하나씩). 거부되면 나머지는 건너뛴다
 *  (거부하며 남긴 말이 있으면 이어서 묻고, 없으면 멈춘다). 멈추면 나머지는 중단됨으로 채운다. */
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
  } finally { // 실행이 끝나기 전에 죽어도 빈 결과·빠진 결과로 두지 않는다(호출과 결과의 짝을 맞춘다)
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
/** 허용을 묻는다: 승인 카드를 그리고 답(aiAnswer) 또는 멈춤을 기다린다 */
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
      // 채팅에 있던 초점은 허용 단추로(Enter 허용 · Esc 거부). 입력칸에 쓰던 글이 있으면 그대로 둔다
      const yes = AC.p.list.querySelector('.ai-ask .ai-ask-b.primary')
      if (yes && AC.el.contains(document.activeElement) && !AC.p.input.value.trim()) yes.focus({ preventScroll: true })
    } else toastAction(tt('AI is waiting for permission to change the document'), tt('View'), () => { if (AC.chat !== chat) { AC.chat = chat; AC.perm = chat.perm } aiChatOpen() }, 10000)
  })
}
/** 승인 카드의 답: allow · always(이 대화는 이제 묻지 않는다) · deny(feedback이 있으면 모델에 전하고 이어 간다) */
function aiAnswer(d) {
  const busy = AC.busy, w = busy && busy.wait
  if (!w) return
  if (d.kind === 'always') { busy.chat.perm = 'auto'; if (AC.chat === busy.chat) AC.perm = 'auto'; aiPaintPerm() }
  w.finish(d)
}
function aiStop() { if (AC.busy && AC.busy.ctl) AC.busy.ctl.abort() }
/** 마지막 답(단계 · 도구 결과 모두)을 지우고 그 질문을 그때의 맥락으로 다시 보낸다. 이미 바꾼 문서는 그대로다(Ctrl+Z로 되돌린다) */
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
  AC.lastBlock = { page: r.page, id: r.id } // 이어서 넣으면 그 아래로
  toast(tt('Added {n} blocks to the note (Ctrl+Z to undo)', { n: r.count }))
}
function aiOpenSettings() {
  Promise.resolve(openAiSettings()).then(() => { if (AC.el) aiRender() })
}
function aiLoadChat(id) {
  const c = aiLoadChats().find((x) => x.id === id)
  if (!c) return
  if (!(AC.chat && AC.chat.id === id)) { aiStop(); AC.chat = c; AC.perm = c.perm } // 다른 대화로 가면 받던 응답은 멈춘다(멈춘 데까지 저장)
  aiRender()
  AC.p.input.focus()
}

// ---- 메뉴 · 고르기 ----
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
  const items = [{ section: tt('Provider · model') }]
  for (const id of AI_IDS) {
    const p = aiProvider(id)
    const model = p ? aiModelOf(p) : (s[id].model || AI_DEFAULT_MODEL[id])
    const t = aiToolSupport(id, model).tools
    items.push({ label: `${p ? p.name : AI_PROVIDERS[id].name} · ${model}`, hint: (p ? (s[id].model ? tt('Your model') : tt('Default model')) : tt('No key')) + ' · ' + AI_TOOLS_UI[t].short, icon: t === 'no' || t === 'nochat' ? 'ban' : 'sparkles', checked: cur ? cur.id === id : (s.active || 'commandcode') === id,
      action: () => { aiSaveSettings({ ...s, active: id }); aiPaintModel(); if (p) { if (!AC.chat || !AC.chat.messages.length) aiRender() } else aiOpenSettings() } })
  }
  items.push({ section: tt('Settings') }, { label: tt('Model & key settings…'), icon: 'key-round', action: aiOpenSettings })
  openMenu(anchor.getBoundingClientRect(), items, { keyboard: true, cls: 'ai-menu' })
}
/** 편집 권한: 편집 자동 허용(기본) · 편집 전 묻기 · 읽기만. 대화마다 기억한다(새 채팅도 자동 허용부터) */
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
  // 묻는 중에 자동 허용으로 바꾸면 그 요청도 허용, 읽기만으로 바꾸면 거부
  if (AC.busy && AC.busy.wait && AC.busy.chat === AC.chat && k !== 'ask') aiAnswer({ kind: k === 'auto' ? 'allow' : 'deny' })
}
/** 맥락에 넣을 페이지 고르기. atPos: 입력칸의 @ 자리(고르면 그 @를 지운다) */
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
    const q = input.value.trim().toLowerCase(), cur = curPage()
    const inCtx = new Set(aiContextPages().map((p) => p.id))
    found = S.doc.pages.filter((p) => !p.tpl && !inCtx.has(p.id) && (!q || (p.title || tt('Untitled')).toLowerCase().includes(q)))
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
