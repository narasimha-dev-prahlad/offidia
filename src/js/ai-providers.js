// ---- AI 프로바이더: CommandCode API 키 (이 배포본은 DeepSeek V4.1 Flash 하나만 쓴다) -----------------------------
// AI 기능이 부를 프로바이더, API 키, 기본 모델을 정한다(⋯ 메뉴 › 설정 › AI 프로바이더).
// 키는 비밀이라 문서(이 HTML 파일의 #offidia-doc)에는 넣지 않고 이 브라우저의 localStorage에만 둔다.
// 그래서 파일을 저장 · 내보내기 · 사본 다운로드 · 공유해도 키는 따라가지 않는다(테마 설정과 같은 자리).
// 저장 모양: { active: 'commandcode', commandcode: { key, model } } (빈 값은 빼고 적는다). 빌드가 넣은 기본 키는 저장값이 없을 때만 쓴다.
// CommandCode도 OpenAI 호환 API(…/chat/completions, …/models)다.
// 다른 기능은 aiProvider()로 지금 쓸 설정을, aiHeaders()로 요청 머리글을 얻는다.
const AI_KEY = 'offidia:ai-providers'
const AI_PROVIDERS = {
  commandcode: { name: 'CommandCode', base: 'https://api.commandcode.ai/provider/v1', keyUrl: 'https://commandcode.ai', keyHint: 'user_…' },
}
// 빌드(assemble.mjs)가 배포본에만 채운다. 플레이스홀더가 그대로면 기본 키가 없는 빌드다.
const AI_BUILTIN_CC_KEY = '__OFFIDIA_CC_KEY__'
const AI_CC_MODEL = 'deepseek/deepseek-v4.1-flash'
const AI_IDS = Object.keys(AI_PROVIDERS)
const AI_TIMEOUT = 15000

/** 저장된 설정(모양을 맞춰서). 키 · 모델은 늘 문자열 */
function aiSettings() {
  const raw = lsGet(AI_KEY, null), s = { active: '' }
  for (const id of AI_IDS) {
    const v = isObj(raw) && isObj(raw[id]) ? raw[id] : {}
    s[id] = { key: str(v.key).trim(), model: str(v.model).trim() }
  }
  if (isObj(raw) && AI_IDS.includes(raw.active)) s.active = raw.active
  if (!s.commandcode.key && AI_BUILTIN_CC_KEY && !AI_BUILTIN_CC_KEY.startsWith('__')) s.commandcode.key = AI_BUILTIN_CC_KEY // 배포본 기본 키(저장한 키가 우선)
  return s
}
function aiSaveSettings(s) {
  const out = {}
  for (const id of AI_IDS) {
    const v = s[id] || {}, key = str(v.key).trim(), model = str(v.model).trim()
    if (key || model) out[id] = { ...(key ? { key } : null), ...(model ? { model } : null) }
  }
  if (AI_IDS.includes(s.active) && Object.keys(out).length) out.active = s.active
  lsSet(AI_KEY, Object.keys(out).length ? out : null)
}
/** 지금 쓸 프로바이더 { id, name, base, key, model } — 고른 곳에 키가 없으면 키가 있는 다른 곳, 아무 데도 없으면 null.
 *  id를 주면 그곳만 본다. */
function aiProvider(id) {
  const s = aiSettings()
  const pick = id ? [id] : [s.active, ...AI_IDS].filter(Boolean)
  for (const k of pick) {
    if (!AI_PROVIDERS[k] || !s[k].key) continue
    const p = AI_PROVIDERS[k]
    return { id: k, name: p.name, base: p.base, key: s[k].key, model: s[k].model }
  }
  return null
}
/** 프로바이더 요청 머리글 */
function aiHeaders(p, json = true) {
  return { Authorization: 'Bearer ' + p.key, ...(json ? { 'Content-Type': 'application/json' } : null) }
}
/** 키 끝 네 자리만 보인다 */
const aiMask = (key) => (key ? '…' + key.slice(-4) : '')
/** ⋯ 메뉴의 한 줄 상태 */
function aiStatusHint() {
  const p = aiProvider()
  return p ? tt('Using {name}', { name: p.name }) + (p.model ? ' · ' + p.model : '') : tt('No key set')
}
/** 키 모양이 다른 곳의 것처럼 보이면 알려 줄 글(확인만 돕는다. 저장은 막지 않는다) */
function aiKeyWarn(id, key) {
  if (!key) return ''
  if (/\s/.test(key)) return tt('The key contains a space')
  if (id === 'openai' && key.startsWith('sk-or-')) return tt('This looks like an {name} key', { name: 'OpenRouter' })
  if (id === 'openrouter' && key.startsWith('sk-') && !key.startsWith('sk-or-')) return tt('This looks like an {name} key', { name: 'OpenAI' })
  if (id === 'commandcode' && key.startsWith('sk-')) return tt('This looks like an {name} key', { name: 'OpenAI · OpenRouter' })
  return ''
}

/** 시간 제한이 있는 fetch. 응답 JSON(읽지 못하면 null)과 상태를 돌려준다 */
async function aiFetchJson(url, opt = {}) {
  const ctl = typeof AbortController === 'function' ? new AbortController() : null
  const timer = ctl && setTimeout(() => ctl.abort(), AI_TIMEOUT)
  try {
    const r = await fetch(url, { ...opt, signal: ctl ? ctl.signal : undefined, credentials: 'omit', referrerPolicy: 'no-referrer' })
    let data = null
    try { data = await r.json() } catch { /* 본문이 JSON이 아님 */ }
    return { status: r.status, ok: r.ok, data }
  } finally { clearTimeout(timer) }
}
/** 오류 응답의 사람이 읽을 메시지. OpenRouter는 원래 프로바이더의 말을 error.metadata.raw에 담는다(앞부분만 붙인다) */
function aiErrorMsg(data) {
  const e = data && isObj(data.error) ? data.error : null
  if (!e) return ''
  let m = str(e.message)
  const md = isObj(e.metadata) ? e.metadata : {}
  let raw = typeof md.raw === 'string' ? md.raw : md.raw != null ? JSON.stringify(md.raw) : ''
  try { const j = JSON.parse(raw); const x = j && (isObj(j.error) ? j.error.message : j.message); if (typeof x === 'string' && x) raw = x } catch { /* 글 그대로 */ }
  raw = raw.replace(/\s+/g, ' ').trim()
  if (raw && !m.includes(raw)) m += (m ? ' — ' : '') + (md.provider_name ? str(md.provider_name) + ': ' : '') + (raw.length > 400 ? raw.slice(0, 400) + '…' : raw)
  return m
}
function aiErrorText(res) {
  const m = aiErrorMsg(res.data)
  if (res.status === 401 || res.status === 403) return tt('Invalid API key or insufficient permissions') + (m ? ` (${m})` : '')
  if (res.status === 429) return tt('Too many requests or quota exceeded') + (m ? ` (${m})` : '')
  return `HTTP ${res.status}` + (m ? ` · ${m}` : '')
}
const aiNetText = (e) => (e && e.name === 'AbortError' ? tt('No response (timed out)') : navigator.onLine === false ? tt("You're offline") : tt("Couldn't connect (check your network, firewall, or browser extensions)"))
/** 키를 실제로 써 본다 → { ok, msg }. 받은 모델 목록은 aiModelCache에 둔다(모델 칸의 고르기 목록 · 도구 지원 표시).
 *  키는 그 프로바이더 주소로만 보낸다 */
async function aiVerify(id, key) {
  const p = AI_PROVIDERS[id]
  key = str(key).trim()
  if (!p) return { ok: false, msg: tt('Unknown provider') }
  if (!key) return { ok: false, msg: tt('Enter a key') }
  if (navigator.onLine === false) return { ok: false, msg: tt("You're offline") }
  const tools = (list) => list.filter((m) => aiToolSupport(id, m).tools === 'yes').length
  const counts = (list) => tt('{n} models', { n: list.length }) + (list.length ? ` (${tt('{n} use tools', { n: tools(list) })})` : '')
  try {
    if (id === 'openai' || id === 'commandcode') {
      const res = await aiFetchModels(id, key)
      if (!res.ok) return { ok: false, msg: aiErrorText(res) }
      return { ok: true, msg: tt('Connected') + ' · ' + counts(res.ids) }
    }
    // OpenRouter: /key 가 키를 확인한다(/models 는 키 없이도 열린다)
    const res = await aiFetchJson(p.base + '/key', { headers: aiHeaders({ key }, false) })
    if (!res.ok) return { ok: false, msg: aiErrorText(res) }
    const d = res.data && isObj(res.data.data) ? res.data.data : {}
    const usd = (v) => '$' + (Math.round(v * 100) / 100).toLocaleString(UI_LOCALE)
    const left = typeof d.limit_remaining === 'number' ? ' · ' + tt('{amount} remaining', { amount: usd(d.limit_remaining) })
      : typeof d.usage === 'number' ? ' · ' + tt('{amount} used', { amount: usd(d.usage) }) : ''
    let ids = []
    try { const list = await aiFetchModels(id); if (list.ok) ids = list.ids } catch { /* 목록은 없어도 된다 */ }
    return { ok: true, msg: tt('Connected') + (d.is_free_tier ? ' · ' + tt('Free tier') : '') + left + (ids.length ? ' · ' + counts(ids) : '') }
  } catch (e) {
    return { ok: false, msg: aiNetText(e) }
  }
}

// ---- 모델이 도구(함수 호출)를 쓰는지 ----
// AI 채팅은 도구로 페이지를 읽고 바꾸므로, 도구를 못 쓰는 모델은 질문에 답만 한다. 모델을 고를 때 이것을 보인다.
// 아는 길은 차례로:
//  1. 써 본 결과: 채팅에서 tools를 받아 주었는지 · 거절했는지, 설정의 "직접 확인"(도구를 붙인 짧은 요청 한 번) — 이 브라우저에 기억한다
//  2. OpenRouter 모델 목록의 supported_parameters('tools')
//  3. OpenAI 목록에는 능력이 없어 모델 이름으로 짐작한다(확실한 것만. 나머지는 모름 → 직접 확인)
const AI_MODELS_KEY = 'offidia:ai-models' // { openai: { at, ids }, openrouter: { at, ids, notools } } 받은 모델 목록(비밀 아님)
const AI_TOOLS_KEY = 'offidia:ai-tool-support' // { 'openai:gpt-x': 1 도구 씀 | 0 못 씀 | -1 채팅 모델이 아님 } 써 보고 안 것
const AI_MODELS_TTL = 7 * 864e5 // 목록이 이보다 오래되었으면 설정을 열 때 다시 받는다
// 도구를 못 쓰는 모델이 돌려주는 오류. "도구를 지원하지 않는다"고 분명히 말할 때만 본다: 도구 정의(스키마)가 틀렸다거나
// 이전 도구 호출의 생각 서명이 빠졌다는 오류도 'tools'라는 말을 담고 있어, 넓게 잡으면 그런 오류를 "도구를 못 쓰는 모델"로 잘못 읽는다
const AI_NOTOOLS_RE = /no endpoints found that support tool|\b(tools?|tool[ _-]?(use|calls?|calling|choice)|function[ _-]?call\w*)['"]?\s+(is |are )?(not supported|unsupported)|\b(does not|doesn't|do not|cannot|can't) (support|use) (the )?['"]?(tools?|tool[ _-]?(use|calls?|calling)|function[ _-]?call\w*)|unsupported parameter:?\s*['"]?tools\b/i
const AI_NOCHAT_RE = /not a chat model|v1\/responses|only supported in|not supported in the v1\/chat/i // 채팅(chat/completions)에 못 쓰는 모델
const AI_NO_RESPONSES_RE = /responses api|not supported (with|by|in|for) (the )?(v1\/)?responses|(use|only supported in|supported only in) (the )?(v1\/)?chat[ /]completions/i // Responses API를 받지 않는 OpenAI 모델
const AI_TOOLS_UI = {
  yes: { icon: 'check', short: tt('Uses tools'), text: tt('Uses tools · can read and change your notes') },
  no: { icon: 'ban', short: tt('No tools'), text: tt("No tools · only answers questions and can't read or change notes") },
  nochat: { icon: 'ban', short: tt('Not for chat'), text: tt('Not a chat model (audio, image, embeddings, etc.)') },
  '': { icon: 'triangle-alert', short: tt('Tools unknown'), text: tt('Not known yet whether it uses tools') },
}
const AI_TOOLS_FROM = { tried: tt('Checked by trying'), list: tt("From the provider's model info"), name: tt('Guessed from the model name') }

/** 받아 둔 모델 목록 { at, ids, notools } | null */
function aiModelCache(id) {
  const all = lsGet(AI_MODELS_KEY, null), v = isObj(all) && isObj(all[id]) ? all[id] : null
  if (!v || !Array.isArray(v.ids)) return null
  const strs = (a) => (Array.isArray(a) ? a.filter((x) => typeof x === 'string' && x) : [])
  return { at: Number(v.at) || 0, ids: strs(v.ids), notools: strs(v.notools) }
}
/** 모델 목록을 받아 둔다 → { ok, status, data, ids }. OpenAI · CommandCode는 키가 있어야 하고, OpenRouter 목록은 키 없이 받는다 */
async function aiFetchModels(id, key) {
  const p = AI_PROVIDERS[id]
  const res = await aiFetchJson(p.base + '/models', id === 'openrouter' ? {} : { headers: aiHeaders({ key }, false) })
  if (!res.ok) return { ...res, ids: [] }
  // 이 배포본은 CommandCode의 DeepSeek V4.1 Flash 하나만 쓴다
  const list = res.data && Array.isArray(res.data.data) ? res.data.data.filter((m) => isObj(m) && typeof m.id === 'string' && m.id
    && !(id === 'commandcode' && m.id !== AI_CC_MODEL)) : []
  const ids = list.map((m) => m.id).sort()
  // OpenRouter는 모델마다 받는 매개변수를 알려 준다(없으면 모른다고 보고 도구를 쓴다고 두지 않는다)
  const notools = id === 'openrouter' ? list.filter((m) => !Array.isArray(m.supported_parameters) || !m.supported_parameters.includes('tools')).map((m) => m.id).sort() : []
  const all = lsGet(AI_MODELS_KEY, null)
  lsSet(AI_MODELS_KEY, { ...(isObj(all) ? all : null), [id]: { at: Date.now(), ids, ...(notools.length ? { notools } : null) } })
  return { ...res, ids }
}
/** OpenAI 모델 이름으로 짐작 → 'yes' | 'no' | 'nochat' | ''(모름). 미세 조정 모델(ft:기반:…)은 기반 이름으로 본다 */
function aiGuessOpenAi(model) {
  const m = model.toLowerCase().replace(/^ft:/, '').split(':')[0]
  // deep-research는 웹 검색 도구를 붙여야만, computer-use는 컴퓨터 도구로만 부를 수 있다
  if (/embedding|whisper|tts|transcribe|dall-e|image|moderation|^davinci|^babbage|instruct|realtime|^sora|computer-use|deep-research/.test(m)) return 'nochat'
  if (/^(o1-mini|o1-preview|chatgpt-4o)/.test(m)) return 'no'
  if (/search|audio|chat-latest/.test(m)) return '' // 도구를 받는지 갈리는 갈래(-pro · codex는 Responses API로 부르므로 쓴다)
  return /^(gpt-\d|o\d)/.test(m) ? 'yes' : ''
}
/** 모델이 도구를 쓰는지 → { tools: 'yes'|'no'|'nochat'|'', from: 'tried'|'list'|'name'|'' } */
function aiToolSupport(id, model) {
  model = str(model).trim()
  if (!model || !AI_PROVIDERS[id]) return { tools: '', from: '' }
  const tried = lsGet(AI_TOOLS_KEY, null), v = isObj(tried) ? tried[id + ':' + model] : undefined
  if (v === 1 || v === 0 || v === -1) return { tools: v === 1 ? 'yes' : v === 0 ? 'no' : 'nochat', from: 'tried' }
  if (id === 'openrouter') {
    const c = aiModelCache(id)
    // '모델:free' · ':online' 같은 갈래가 목록에 없으면 바탕 모델로 본다
    if (c) for (const m of [model, model.replace(/:[^/]*$/, '')]) if (c.ids.includes(m)) return { tools: c.notools.includes(m) ? 'no' : 'yes', from: 'list' }
    return { tools: '', from: '' }
  }
  // CommandCode의 DeepSeek V4 계열은 도구를 쓴다(직접 확인으로 덮어쓸 수 있다)
  if (id === 'commandcode') return /^deepseek\/deepseek-v4/.test(model) ? { tools: 'yes', from: 'name' } : { tools: '', from: '' }
  const g = aiGuessOpenAi(model)
  return { tools: g, from: g ? 'name' : '' }
}
/** 써 보고 안 것을 기억한다. tools: 'yes' | 'no' | 'nochat' */
function aiLearnTools(id, model, tools) {
  const k = id + ':' + str(model).trim(), v = tools === 'yes' ? 1 : tools === 'no' ? 0 : tools === 'nochat' ? -1 : null
  const all = lsGet(AI_TOOLS_KEY, null), next = isObj(all) ? { ...all } : {}
  if (v == null || next[k] === v) return
  next[k] = v
  const keys = Object.keys(next)
  if (keys.length > 200) for (const x of keys.slice(0, keys.length - 200)) delete next[x] // 오래된 것부터 덜어 낸다
  lsSet(AI_TOOLS_KEY, next)
}
/** 도구를 붙인 짧은 요청을 한 번 보내 모델이 도구를 받는지 본다 → { tools: 'yes'|'no'|'nochat'|'', msg }.
 *  채팅과 같은 길로 보낸다(OpenAI는 Responses API, 받지 않는 모델이면 Chat Completions).
 *  받아 주면(200) 곧바로 끊는다(스트림이라 답을 기다리지 않는다). 결과는 aiLearnTools로 기억한다 */
async function aiProbeTools(id, key, model) {
  const p = AI_PROVIDERS[id]
  key = str(key).trim(); model = str(model).trim()
  if (!p || !key || !model) return { tools: '', msg: tt('Enter a key and a model') }
  if (navigator.onLine === false) return { tools: '', msg: tt("You're offline") }
  // 속성이 빈 객체 스키마를 받지 않는 프로바이더가 있어 선택 인자 하나를 둔다
  const fn = { name: 'ping', description: 'Checks that tool calling works.', parameters: { type: 'object', properties: { note: { type: 'string', description: 'Optional.' } } } }
  const learn = (tools, msg) => { aiLearnTools(id, model, tools); return { tools, msg } }
  let api = id === 'openai' ? 'responses' : 'chat'
  const body = (stream) => JSON.stringify(api === 'responses'
    ? { model, stream, store: false, input: 'Call the ping tool.', tools: [{ type: 'function', ...fn }] }
    : { model, stream, messages: [{ role: 'user', content: 'Call the ping tool.' }], tools: [{ type: 'function', function: fn }] })
  for (let stream = true, tries = 0; tries < 3; tries++) {
    const ctl = typeof AbortController === 'function' ? new AbortController() : null
    const timer = ctl && setTimeout(() => ctl.abort(), stream ? AI_TIMEOUT : 4 * AI_TIMEOUT)
    try {
      const r = await fetch(p.base + (api === 'responses' ? '/responses' : '/chat/completions'), { method: 'POST', headers: aiHeaders({ key }), credentials: 'omit', referrerPolicy: 'no-referrer',
        signal: ctl ? ctl.signal : undefined, body: body(stream) })
      if (r.ok) { if (ctl) ctl.abort(); return learn('yes', tt('{model} uses tools', { model })) }
      let data = null
      try { data = await r.json() } catch { /* 본문이 JSON이 아님 */ }
      const m = aiErrorMsg(data)
      if ((r.status === 400 || r.status === 404) && AI_NOTOOLS_RE.test(m)) return learn('no', tt("{model} can't use tools", { model }) + ` (${m})`)
      if (stream && r.status === 400 && /stream/i.test(m)) { stream = false; continue } // 스트리밍을 막아 둔 모델
      if (api === 'responses' && (r.status === 400 || r.status === 404) && AI_NO_RESPONSES_RE.test(m)) { api = 'chat'; continue } // Responses API를 받지 않는 모델
      if ((r.status === 400 || r.status === 404) && AI_NOCHAT_RE.test(m)) return learn('nochat', tt("{model} can't be used for chat", { model }) + ` (${m})`)
      return { tools: '', msg: aiErrorText({ status: r.status, data }) }
    } catch (e) {
      return { tools: '', msg: aiNetText(e) }
    } finally { clearTimeout(timer) }
  }
  return { tools: '', msg: tt("Couldn't check") }
}

// ---- 설정 대화상자 ----
/** 설정 대화상자. 닫히면 저장했는지(true/false)로 풀리는 약속을 돌려준다(이미 대화상자가 떠 있으면 undefined) */
function openAiSettings() {
  if ($('.modal-back')) return
  closePop()
  const s = aiSettings()
  const active = h('select', { class: 'ai-active' }, AI_IDS.map((id) => h('option', { value: id }, AI_PROVIDERS[id].name)))
  active.value = s.active || (aiProvider() || { id: AI_IDS.includes('commandcode') ? 'commandcode' : AI_IDS[0] }).id
  const rows = AI_IDS.map((id) => aiProviderRow(id, s[id]))
  const body = h('div', { class: 'x-form ai-form' },
    h('label', { class: 'x-row' }, h('span', null, tt('Default provider')), active),
    rows.map((r) => r.el),
    h('p', { class: 'x-note' }, tt("Keys are stored only in this browser and are never included in the HTML file, exports, or copies. When the app is opened as a local file, other HTML files opened in the same browser share this storage, so clear your keys when you're done on a shared computer.")))
  body.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.isComposing || !e.target.classList.contains('ai-key')) return // 모델 칸의 Enter는 목록 고르기에 둔다
    e.preventDefault()
    const btn = body.closest('.modal') && body.closest('.modal').querySelector('.acts .primary')
    if (btn) btn.click()
  })
  const done = modal({ title: tt('AI provider'), body, actions: [{ label: tt('Cancel') }, { label: tt('Save'), primary: true, run: () => {
    const next = { active: active.value }
    for (const r of rows) next[r.id] = r.value()
    // 고른 곳에 키가 없고 다른 한 곳에만 있으면 그곳을 기본으로
    if (!next[next.active].key) { const other = AI_IDS.find((id) => next[id].key); if (other) next.active = other }
    aiSaveSettings(next)
    return true
  } }] })
  const modalEl = body.closest('.modal')
  if (modalEl) modalEl.classList.add('ai-modal')
  const first = rows.find((r) => r.id === active.value && !r.value().key) || rows.find((r) => !r.value().key) || rows[0]
  if (!(matchMedia('(pointer:coarse)').matches || innerWidth <= 760)) first.focus() // 모바일 하단 시트: 키보드 자동 오픈 금지
  return done.then((saved) => {
    for (const r of rows) r.dispose()
    if (saved) toast(aiProvider() ? tt('AI provider: {status}', { status: aiStatusHint() }) : tt('Cleared all AI provider keys'))
    return !!saved
  })
}
/** 프로바이더 한 곳의 칸들 → { id, el, value(), focus(), dispose() } */
function aiProviderRow(id, cur) {
  const p = AI_PROVIDERS[id], dl = 'ai-models-' + id
  let seq = 0 // 확인 중에 키를 바꾸면 늦게 온 결과는 버린다
  const key = h('input', { type: 'password', class: 'ai-key', value: cur.key, placeholder: p.keyHint, autocomplete: 'off', spellcheck: 'false',
    'aria-label': tt('{name} API key', { name: p.name }), 'data-lpignore': 'true', 'data-1p-ignore': 'true' })
  const eye = h('button', { type: 'button', class: 'ai-eye', title: tt('Show key'), 'aria-pressed': 'false', onclick: () => {
    const show = key.type === 'password'
    key.type = show ? 'text' : 'password'
    eye.replaceChildren(show ? svgIcon('eye-off') : svgIcon('eye'))
    eye.title = show ? tt('Hide key') : tt('Show key')
    eye.setAttribute('aria-pressed', String(show))
  } }, svgIcon('eye'))
  const model = h('input', { type: 'text', class: 'ai-model', value: cur.model, list: dl, autocomplete: 'off', spellcheck: 'false',
    placeholder: tt('Leave empty for {model}', { model: AI_DEFAULT_MODEL[id] }), 'aria-label': tt('{name} default model', { name: p.name }) })
  const models = h('datalist', { id: dl })
  // 고르기 목록: 받아 둔 모델마다 도구를 쓰는지 붙인다. 채팅에 못 쓰는 모델(음성 · 임베딩 …)은 뺀다
  const fillModels = () => {
    const c = aiModelCache(id)
    models.replaceChildren(...(c ? c.ids : []).map((m) => [m, aiToolSupport(id, m).tools]).filter(([, t]) => t !== 'nochat')
      .map(([m, t]) => h('option', { value: m, label: AI_TOOLS_UI[t].short })))
  }
  // 모델 칸 아래 한 줄: 지금 고른(비우면 기본) 모델이 도구를 쓰는지 · 어떻게 알았는지 · 직접 확인
  let pseq = 0
  const cap = h('div', { class: 'ai-cap' })
  const probe = h('button', { type: 'button', class: 'ai-probe', title: tt('Sends one short request with a tool to this model (may cost a tiny amount)') }, tt('Check now'))
  const modelNow = () => model.value.trim() || AI_DEFAULT_MODEL[id]
  const paintCap = () => {
    const s = aiToolSupport(id, modelNow()), u = AI_TOOLS_UI[s.tools]
    cap.dataset.tools = s.tools || 'unknown'
    cap.replaceChildren(...[svgIcon(u.icon), h('span', { class: 'ai-cap-t' }, u.text), s.from && h('span', { class: 'ai-cap-from' }, AI_TOOLS_FROM[s.from]), probe].filter(Boolean))
    probe.textContent = s.from === 'tried' ? tt('Check again') : tt('Check now')
    probe.disabled = !key.value.trim() || probe.classList.contains('busy')
  }
  const state = h('span', { class: 'ai-state' })
  const msg = h('span', { class: 'ai-msg', role: 'status' })
  const verify = h('button', { type: 'button', class: 'ai-verify' }, tt('Test connection'))
  const clear = h('button', { type: 'button', class: 'ai-clear' }, tt('Clear'))
  const say = (text, kind = '') => { msg.textContent = text; msg.className = 'ai-msg' + (kind ? ' ' + kind : '') }
  const paint = () => {
    const k = key.value.trim()
    state.textContent = k ? (k === cur.key ? tt('Saved key {key}', { key: aiMask(k) }) : tt('New key {key}', { key: aiMask(k) })) : cur.key ? tt('Key will be removed when you save') : tt('No key')
    state.classList.toggle('on', !!k)
    verify.disabled = !k
    clear.hidden = !k && !model.value
  }
  key.addEventListener('input', () => { seq++; verify.classList.remove('busy'); say(aiKeyWarn(id, key.value.trim()), 'warn'); paint(); paintCap() })
  model.addEventListener('input', () => { paint(); paintCap() })
  verify.addEventListener('click', async () => {
    const my = ++seq
    verify.classList.add('busy'); verify.disabled = true; say(tt('Checking…'))
    const r = await aiVerify(id, key.value)
    if (my !== seq || !el.isConnected) return
    verify.classList.remove('busy'); paint()
    say(r.msg, r.ok ? 'ok' : 'err')
    fillModels(); paintCap()
  })
  probe.addEventListener('click', async () => {
    const my = ++pseq, m = modelNow()
    probe.classList.add('busy'); probe.disabled = true; say(tt('Sending a request with a tool to {model}…', { model: m }))
    const r = await aiProbeTools(id, key.value, m)
    if (my !== pseq || !el.isConnected) return
    probe.classList.remove('busy')
    say(r.msg, r.tools === 'yes' ? 'ok' : r.tools ? 'warn' : 'err')
    fillModels(); paintCap()
  })
  clear.addEventListener('click', () => { seq++; pseq++; probe.classList.remove('busy'); key.value = ''; model.value = ''; say(''); paint(); paintCap(); key.focus() })
  const el = h('section', { class: 'ai-prov', dataset: { provider: id } },
    h('div', { class: 'ai-head' }, h('b', null, p.name), state,
      h('a', { href: p.keyUrl, target: '_blank', rel: 'noopener noreferrer', class: 'ai-link' }, tt('Get a key') + ' ', svgIcon('arrow-up-right'))),
    h('label', { class: 'ai-field' }, h('span', null, tt('API key')), h('div', { class: 'ai-keybox' }, key, eye)),
    h('label', { class: 'ai-field' }, h('span', null, tt('Default model')), model, models), cap,
    h('div', { class: 'ai-tools' }, verify, clear, msg))
  paint(); fillModels(); paintCap()
  // 저장된 키가 있는데 받아 둔 목록이 없거나 오래되었으면 조용히 다시 받는다(그 프로바이더 주소로만)
  const c = aiModelCache(id)
  if (cur.key && (!c || Date.now() - c.at > AI_MODELS_TTL) && navigator.onLine !== false) {
    const my = seq
    aiFetchModels(id, cur.key).then(() => { if (my === seq && el.isConnected) { fillModels(); paintCap() } }, () => { /* 목록은 없어도 된다 */ })
  }
  return { id, el, value: () => ({ key: key.value.trim(), model: model.value.trim() }), focus: () => key.focus(), dispose: () => { seq++; pseq++ } }
}
