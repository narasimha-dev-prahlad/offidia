// ---- AI provider: CommandCode API key (this deployment uses only DeepSeek V4.1 Flash) -----------------------------
// Decides provider, API key, default model AI features call (⋯ menu › Settings › AI provider).
// Key is secret: not in document (#offidia-doc in this HTML file), only this browser localStorage.
// So saving · exporting · downloading copy · sharing file does not carry key (same place as theme settings).
// Storage shape: { active: 'commandcode', commandcode: { key, model } } (empty values omitted). Build default key used only when no stored value.
// CommandCode is also OpenAI-compatible API (…/chat/completions, …/models).
// Other features get current settings via aiProvider(), request headers via aiHeaders().
const AI_KEY = 'offidia:ai-providers'
const AI_PROVIDERS = {
  commandcode: { name: 'CommandCode', base: 'https://api.commandcode.ai/provider/v1', keyUrl: 'https://commandcode.ai', keyHint: 'user_…' },
  ollama: { name: 'Ollama', base: 'http://localhost:11434/v1', noKey: true },
  lmstudio: { name: 'LM Studio', base: 'http://localhost:1234/v1', noKey: true },
}
// Build (assemble.mjs) fills only in deployment. Placeholder unchanged = build without default key.
const AI_BUILTIN_CC_KEY = '__OFFIDIA_CC_KEY__'
const AI_CC_MODEL = 'deepseek/deepseek-v4.1-flash'
const AI_IDS = Object.keys(AI_PROVIDERS)
const AI_TIMEOUT = 15000

/** Stored settings (shape normalized). Key · model always strings */
function aiSettings() {
  const raw = lsGet(AI_KEY, null), s = { active: '' }
  for (const id of AI_IDS) {
    const v = isObj(raw) && isObj(raw[id]) ? raw[id] : {}
    s[id] = { key: str(v.key).trim(), model: str(v.model).trim() }
  }
  if (isObj(raw) && AI_IDS.includes(raw.active)) s.active = raw.active
  if (!s.commandcode.key && AI_BUILTIN_CC_KEY && !AI_BUILTIN_CC_KEY.startsWith('__')) s.commandcode.key = AI_BUILTIN_CC_KEY // Deployment default key (stored key wins)
  return s
}
function aiSaveSettings(s) {
  const out = {}
  for (const id of AI_IDS) {
    const v = s[id] || {}, key = str(v.key).trim(), model = str(v.model).trim()
    if (key || model || AI_PROVIDERS[id].noKey) out[id] = { ...(key ? { key } : null), ...(model ? { model } : null) }
  }
  if (AI_IDS.includes(s.active) && Object.keys(out).length) out.active = s.active
  lsSet(AI_KEY, Object.keys(out).length ? out : null)
}
/** The provider to use now { id, name, base, key, model } — if the chosen one has no key, another one with a key; null if none anywhere.
 *  Given an id, only that one is considered. */
function aiProvider(id) {
  const s = aiSettings()
  const pick = id ? [id] : [s.active, ...AI_IDS].filter(Boolean)
  for (const k of pick) {
    if (!AI_PROVIDERS[k] || (!AI_PROVIDERS[k].noKey && !s[k].key)) continue
    const p = AI_PROVIDERS[k]
    return { id: k, name: p.name, base: p.base, key: s[k].key, model: s[k].model }
  }
  return null
}
/** Provider request headers */
function aiHeaders(p, json = true) {
  return { ...(p.key ? { Authorization: 'Bearer ' + p.key } : null), ...(json ? { 'Content-Type': 'application/json' } : null) }
}
/** Show only last 4 digits of key */
const aiMask = (key) => (key ? '…' + key.slice(-4) : '')
/** One-line status in ⋯ menu */
function aiStatusHint() {
  const p = aiProvider()
  return p ? tt('Using {name}', { name: p.name }) + (p.model ? ' · ' + p.model : '') : tt('No key set')
}
/** Notice text if key shape looks like another provider (helps checking only; does not block saving) */
function aiKeyWarn(id, key) {
  if (!key) return ''
  if (/\s/.test(key)) return tt('The key contains a space')
  if (id === 'openai' && key.startsWith('sk-or-')) return tt('This looks like an {name} key', { name: 'OpenRouter' })
  if (id === 'openrouter' && key.startsWith('sk-') && !key.startsWith('sk-or-')) return tt('This looks like an {name} key', { name: 'OpenAI' })
  if (id === 'commandcode' && key.startsWith('sk-')) return tt('This looks like an {name} key', { name: 'OpenAI · OpenRouter' })
  return ''
}

/** fetch with timeout. Returns response JSON (null if unreadable) and status */
async function aiFetchJson(url, opt = {}) {
  const ctl = typeof AbortController === 'function' ? new AbortController() : null
  const timer = ctl && setTimeout(() => ctl.abort(), AI_TIMEOUT)
  try {
    const r = await fetch(url, { ...opt, signal: ctl ? ctl.signal : undefined, credentials: 'omit', referrerPolicy: 'no-referrer' })
    let data = null
    try { data = await r.json() } catch { /* Body is not JSON */ }
    return { status: r.status, ok: r.ok, data }
  } finally { clearTimeout(timer) }
}
/** Human-readable message of error response. OpenRouter puts original provider words in error.metadata.raw (front part only) */
function aiErrorMsg(data) {
  const e = data && isObj(data.error) ? data.error : null
  if (!e) return ''
  let m = str(e.message)
  const md = isObj(e.metadata) ? e.metadata : {}
  let raw = typeof md.raw === 'string' ? md.raw : md.raw != null ? JSON.stringify(md.raw) : ''
  try { const j = JSON.parse(raw); const x = j && (isObj(j.error) ? j.error.message : j.message); if (typeof x === 'string' && x) raw = x } catch { /* As-is text */ }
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
/** Actually try the key → { ok, msg }. The fetched model list goes to aiModelCache (model-field choices · tool-support marks).
 *  The key is sent only to that provider's address */
async function aiVerify(id, key) {
  const p = AI_PROVIDERS[id]
  key = str(key).trim()
  if (!p) return { ok: false, msg: tt('Unknown provider') }
  if (!key && !p.noKey) return { ok: false, msg: tt('Enter a key') }
  if (navigator.onLine === false) return { ok: false, msg: tt("You're offline") }
  const tools = (list) => list.filter((m) => aiToolSupport(id, m).tools === 'yes').length
  const counts = (list) => tt('{n} models', { n: list.length }) + (list.length ? ` (${tt('{n} use tools', { n: tools(list) })})` : '')
  try {
    if (id === 'openai' || id === 'commandcode' || p.noKey) {
      const res = await aiFetchModels(id, key)
      if (!res.ok) return { ok: false, msg: aiErrorText(res) }
      return { ok: true, msg: tt('Connected') + ' · ' + counts(res.ids) }
    }
    // OpenRouter:/key checks key(/models needs none) 
    const res = await aiFetchJson(p.base + '/key', { headers: aiHeaders({ key }, false) })
    if (!res.ok) return { ok: false, msg: aiErrorText(res) }
    const d = res.data && isObj(res.data.data) ? res.data.data : {}
    const usd = (v) => '$' + (Math.round(v * 100) / 100).toLocaleString(UI_LOCALE)
    const left = typeof d.limit_remaining === 'number' ? ' · ' + tt('{amount} remaining', { amount: usd(d.limit_remaining) })
      : typeof d.usage === 'number' ? ' · ' + tt('{amount} used', { amount: usd(d.usage) }) : ''
    let ids = []
    try { const list = await aiFetchModels(id); if (list.ok) ids = list.ids } catch { /* No list req*/ }
    return { ok: true, msg: tt('Connected') + (d.is_free_tier ? ' · ' + tt('Free tier') : '') + left + (ids.length ? ' · ' + counts(ids) : '') }
  } catch (e) {
    return { ok: false, msg: aiNetText(e) }
  }
}

// Model uses tools? ----      
// AI chat uses tools for pages: no-tool models answer(shown at pick)
// In order: 
//  1. Trial: chat took/refused tools; manual test (short req), browser-kept            
//  2. OpenRouter list says supported_parameters tools
//  3. OpenAI: guess by model name (certain only;rest manual)  
const AI_MODELS_KEY = 'offidia:ai-models' // {openai:{at,ids}, openrouter:{at,ids,notools}} fetched lists(not secret) 
const AI_TOOLS_KEY = 'offidia:ai-tool-support' // {openai:gpt-x: 1=tools|0=no|-1=not chat} learned by test  
const AI_MODELS_TTL = 7 * 864e5 // Stale: refetch on open       
// No-tool error: only when it clearly says tools unsupported:          
// schema/thought-sig errors also mention tools—broad match misreads them as no-tool
const AI_NOTOOLS_RE = /no endpoints found that support tool|\b(tools?|tool[ _-]?(use|calls?|calling|choice)|function[ _-]?call\w*)['"]?\s+(is |are )?(not supported|unsupported)|\b(does not|doesn't|do not|cannot|can't) (support|use) (the )?['"]?(tools?|tool[ _-]?(use|calls?|calling)|function[ _-]?call\w*)|unsupported parameter:?\s*['"]?tools\b/i
const AI_NOCHAT_RE = /not a chat model|v1\/responses|only supported in|not supported in the v1\/chat/i // Unusable for chat            
const AI_NO_RESPONSES_RE = /responses api|not supported (with|by|in|for) (the )?(v1\/)?responses|(use|only supported in|supported only in) (the )?(v1\/)?chat[ /]completions/i // OpenAI model w/o Responses API
const AI_TOOLS_UI = {
  yes: { icon: 'check', short: tt('Uses tools'), text: tt('Uses tools · can read and change your notes') },
  no: { icon: 'ban', short: tt('No tools'), text: tt("No tools · only answers questions and can't read or change notes") },
  nochat: { icon: 'ban', short: tt('Not for chat'), text: tt('Not a chat model (audio, image, embeddings, etc.)') },
  '': { icon: 'triangle-alert', short: tt('Tools unknown'), text: tt('Not known yet whether it uses tools') },
}
const AI_TOOLS_FROM = { tried: tt('Checked by trying'), list: tt("From the provider's model info"), name: tt('Guessed from the model name') }

/** Model list cache {at,ids,notools}|null */
function aiModelCache(id) {
  const all = lsGet(AI_MODELS_KEY, null), v = isObj(all) && isObj(all[id]) ? all[id] : null
  if (!v || !Array.isArray(v.ids)) return null
  const strs = (a) => (Array.isArray(a) ? a.filter((x) => typeof x === 'string' && x) : [])
  return { at: Number(v.at) || 0, ids: strs(v.ids), notools: strs(v.notools) }
}
/** Fetch model list → {ok,status,data,ids}. OpenAI·CommandCode need key, OpenRouter list w/o key      */
async function aiFetchModels(id, key) {
  const p = AI_PROVIDERS[id]
  const res = await aiFetchJson(p.base + '/models', id === 'openrouter' ? {} : { headers: aiHeaders({ key }, false) })
  if (!res.ok) return { ...res, ids: [] }
  // Build CommandCode DeepSeek V4.1 Flash-only    
  const list = res.data && Array.isArray(res.data.data) ? res.data.data.filter((m) => isObj(m) && typeof m.id === 'string' && m.id
    && !(id === 'commandcode' && m.id !== AI_CC_MODEL)) : []
  const ids = list.map((m) => m.id).sort()
  // OpenRouter per-model params(absent=unknown,unassumed tools)
  const notools = id === 'openrouter' ? list.filter((m) => !Array.isArray(m.supported_parameters) || !m.supported_parameters.includes('tools')).map((m) => m.id).sort() : []
  const all = lsGet(AI_MODELS_KEY, null)
  lsSet(AI_MODELS_KEY, { ...(isObj(all) ? all : null), [id]: { at: Date.now(), ids, ...(notools.length ? { notools } : null) } })
  return { ...res, ids }
}
/** OpenAI name guess → yes|no|nochat|empty(unknown). ft:base models by base name       */
function aiGuessOpenAi(model) {
  const m = model.toLowerCase().replace(/^ft:/, '').split(':')[0]
  // deep-research: web-search only; computer-use: computer only 
  if (/embedding|whisper|tts|transcribe|dall-e|image|moderation|^davinci|^babbage|instruct|realtime|^sora|computer-use|deep-research/.test(m)) return 'nochat'
  if (/^(o1-mini|o1-preview|chatgpt-4o)/.test(m)) return 'no'
  if (/search|audio|chat-latest/.test(m)) return '' // Split: tools? (-pro·codex via Responses use tools)  
  return /^(gpt-\d|o\d)/.test(m) ? 'yes' : ''
}
/** Model tool use → {tools:yes|no|nochat|empty, from:tried|list|name|empty}        */
function aiToolSupport(id, model) {
  model = str(model).trim()
  if (!model || !AI_PROVIDERS[id]) return { tools: '', from: '' }
  const tried = lsGet(AI_TOOLS_KEY, null), v = isObj(tried) ? tried[id + ':' + model] : undefined
  if (v === 1 || v === 0 || v === -1) return { tools: v === 1 ? 'yes' : v === 0 ? 'no' : 'nochat', from: 'tried' }
  if (id === 'openrouter') {
    const c = aiModelCache(id)
    // Unlisted variant (model:free,etc.)→base model 
    if (c) for (const m of [model, model.replace(/:[^/]*$/, '')]) if (c.ids.includes(m)) return { tools: c.notools.includes(m) ? 'no' : 'yes', from: 'list' }
    return { tools: '', from: '' }
  }
  // CommandCode DeepSeek V4:tools (manual test overrides)
  if (id === 'commandcode') return /^deepseek\/deepseek-v4/.test(model) ? { tools: 'yes', from: 'name' } : { tools: '', from: '' }
  const g = aiGuessOpenAi(model)
  return { tools: g, from: g ? 'name' : '' }
}
/** Remember trial: tools yes|no|nochat            */
function aiLearnTools(id, model, tools) {
  const k = id + ':' + str(model).trim(), v = tools === 'yes' ? 1 : tools === 'no' ? 0 : tools === 'nochat' ? -1 : null
  const all = lsGet(AI_TOOLS_KEY, null), next = isObj(all) ? { ...all } : {}
  if (v == null || next[k] === v) return
  next[k] = v
  const keys = Object.keys(next)
  if (keys.length > 200) for (const x of keys.slice(0, keys.length - 200)) delete next[x] // Drop oldest  
  lsSet(AI_TOOLS_KEY, next)
}
/** Send a short tool-attached request to see whether the model accepts tools → { tools: 'yes'|'no'|'nochat'|'', msg }.
 *  Sent the same way as chat (OpenAI uses the Responses API; models that reject it use Chat Completions).
 *  On accept (200) disconnect at once (it is a stream; do not wait for the answer). The result is remembered in aiLearnTools */
async function aiProbeTools(id, key, model) {
  const p = AI_PROVIDERS[id]
  key = str(key).trim(); model = str(model).trim()
  if (!p || (!key && !p.noKey) || !model) return { tools: '', msg: tt('Enter a key and a model') }
  if (navigator.onLine === false) return { tools: '', msg: tt("You're offline") }
  // Empty-schema refusals: keep optional arg  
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
      try { data = await r.json() } catch { /* Body not JSON*/ }
      const m = aiErrorMsg(data)
      if ((r.status === 400 || r.status === 404) && AI_NOTOOLS_RE.test(m)) return learn('no', tt("{model} can't use tools", { model }) + ` (${m})`)
      if (stream && r.status === 400 && /stream/i.test(m)) { stream = false; continue } // No streaming 
      if (api === 'responses' && (r.status === 400 || r.status === 404) && AI_NO_RESPONSES_RE.test(m)) { api = 'chat'; continue } // No Responses API model 
      if ((r.status === 400 || r.status === 404) && AI_NOCHAT_RE.test(m)) return learn('nochat', tt("{model} can't be used for chat", { model }) + ` (${m})`)
      return { tools: '', msg: aiErrorText({ status: r.status, data }) }
    } catch (e) {
      return { tools: '', msg: aiNetText(e) }
    } finally { clearTimeout(timer) }
  }
  return { tools: '', msg: tt("Couldn't check") }
}

// Settings dialog  
/** Settings dialog;close→promise(saved:true/false);already open→undefined */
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
    if (e.key !== 'Enter' || e.isComposing || !e.target.classList.contains('ai-key')) return // Model Enter picks      
    e.preventDefault()
    const btn = body.closest('.modal') && body.closest('.modal').querySelector('.acts .primary')
    if (btn) btn.click()
  })
  const done = modal({ title: tt('AI provider'), body, actions: [{ label: tt('Cancel') }, { label: tt('Save'), primary: true, run: () => {
    const next = { active: active.value }
    for (const r of rows) next[r.id] = r.value()
    // No key chosen → default other    
    if (!next[next.active].key && !AI_PROVIDERS[next.active].noKey) { const other = AI_IDS.find((id) => next[id].key); if (other) next.active = other }
    aiSaveSettings(next)
    return true
  } }] })
  const modalEl = body.closest('.modal')
  if (modalEl) modalEl.classList.add('ai-modal')
  const first = rows.find((r) => r.id === active.value && !r.value().key) || rows.find((r) => !r.value().key) || rows[0]
  if (!(matchMedia('(pointer:coarse)').matches || innerWidth <= 900)) first.focus() // Mobile sheet:no kbd    
  return done.then((saved) => {
    for (const r of rows) r.dispose()
    if (saved) toast(aiProvider() ? tt('AI provider: {status}', { status: aiStatusHint() }) : tt('Cleared all AI provider keys'))
    return !!saved
  })
}
/** One provider fields→{id,el,value(),focus(),dispose()}   */
function aiProviderRow(id, cur) {
  const p = AI_PROVIDERS[id], dl = 'ai-models-' + id
  let seq = 0 // Key swap mid-check: drop 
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
  // List tags models w/ tool support (no-chat excluded)       
  const fillModels = () => {
    const c = aiModelCache(id)
    models.replaceChildren(...(c ? c.ids : []).map((m) => [m, aiToolSupport(id, m).tools]).filter(([, t]) => t !== 'nochat')
      .map(([m, t]) => h('option', { value: m, label: AI_TOOLS_UI[t].short })))
  }
  // Below model field:support·source·manual test(cur/default)
  let pseq = 0
  const cap = h('div', { class: 'ai-cap' })
  const probe = h('button', { type: 'button', class: 'ai-probe', title: tt('Sends one short request with a tool to this model (may cost a tiny amount)') }, tt('Check now'))
  const modelNow = () => model.value.trim() || AI_DEFAULT_MODEL[id]
  const paintCap = () => {
    const s = aiToolSupport(id, modelNow()), u = AI_TOOLS_UI[s.tools]
    cap.dataset.tools = s.tools || 'unknown'
    cap.replaceChildren(...[svgIcon(u.icon), h('span', { class: 'ai-cap-t' }, u.text), s.from && h('span', { class: 'ai-cap-from' }, AI_TOOLS_FROM[s.from]), probe].filter(Boolean))
    probe.textContent = s.from === 'tried' ? tt('Check again') : tt('Check now')
    probe.disabled = (!key.value.trim() && !p.noKey) || probe.classList.contains('busy')
  }
  const state = h('span', { class: 'ai-state' })
  const msg = h('span', { class: 'ai-msg', role: 'status' })
  const verify = h('button', { type: 'button', class: 'ai-verify' }, tt('Test connection'))
  const clear = h('button', { type: 'button', class: 'ai-clear' }, tt('Clear'))
  const say = (text, kind = '') => { msg.textContent = text; msg.className = 'ai-msg' + (kind ? ' ' + kind : '') }
  const paint = () => {
    const k = key.value.trim()
    state.textContent = p.noKey ? tt('Local provider — no key needed') : k ? (k === cur.key ? tt('Saved key {key}', { key: aiMask(k) }) : tt('New key {key}', { key: aiMask(k) })) : cur.key ? tt('Key will be removed when you save') : tt('No key')
    state.classList.toggle('on', !!k)
    verify.disabled = !k && !p.noKey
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
      ...(p.keyUrl ? [h('a', { href: p.keyUrl, target: '_blank', rel: 'noopener noreferrer', class: 'ai-link' }, tt('Get a key') + ' ', svgIcon('arrow-up-right'))] : [])),
    ...(p.noKey ? [] : [h('label', { class: 'ai-field' }, h('span', null, tt('API key')), h('div', { class: 'ai-keybox' }, key, eye))]),
    h('label', { class: 'ai-field' }, h('span', null, tt('Default model')), model, models), cap,
    h('div', { class: 'ai-tools' }, verify, clear, msg))
  paint(); fillModels(); paintCap()
  // Key present, list stale/absent → silent refetch        
  const c = aiModelCache(id)
  if ((cur.key || p.noKey) && (!c || Date.now() - c.at > AI_MODELS_TTL) && navigator.onLine !== false) {
    const my = seq
    aiFetchModels(id, cur.key).then(() => { if (my === seq && el.isConnected) { fillModels(); paintCap() } }, () => { /* No list req*/ })
  }
  return { id, el, value: () => ({ key: key.value.trim(), model: model.value.trim() }), focus: () => key.focus(), dispose: () => { seq++; pseq++ } }
}
