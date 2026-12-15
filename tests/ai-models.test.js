// Visible when picking whether a model uses tools (function calling): a guess from the model name (OpenAI) · model info (OpenRouter supported_parameters) ·
// a result actually tried (chat · "Check now"). Settings pick list · line under the model field · model button in the chat window · empty-conversation notice · whether to send tools.
// The provider address is intercepted and given fake responses (no network).
const H = require('./lib/harness'), { ok, eq } = H
const OPENAI_KEY = 'sk-test-openai-1234567890abcd'
const OR_KEY = 'sk-or-v1-test-openrouter-wxyz'
;(async () => {
  const { page, errs } = await H.open({ kind: 'empty+hook', edit: true, ignore: /ERR_NAME_NOT_RESOLVED|ERR_INTERNET_DISCONNECTED|ERR_FILE_NOT_FOUND|status of 40[014]/ })
  const ev = (s) => page.evaluate((x) => window.__ev(x), s)

  // ---- Fake provider ----
  const chats = [] // chat request { api: 'responses'|'chat', host, model, tools, stream } — OpenAI uses the Responses API, OpenRouter uses Chat Completions
  let probeReply = null // replaces the next chat/completions response [status, message]
  const script = [] // functions returning chat responses in turn (route, body, api) => fulfill
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, OPTIONS' }
  const json = (route, status, body) => route.fulfill({ status, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify(body) })
  const noTools = new Set(['acme/no-tools', 'acme/legacy', 'o1-mini'])
  await page.route(/^https:\/\/(api\.openai\.com|openrouter\.ai)\//, (route) => {
    const req = route.request(), url = req.url()
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
    const auth = req.headers().authorization || ''
    if (url === 'https://api.openai.com/v1/models') {
      if (auth !== 'Bearer ' + OPENAI_KEY) return json(route, 401, { error: { message: 'Incorrect API key provided' } })
      return json(route, 200, { data: ['gpt-5.2', 'gpt-4o-mini-tts', 'o1-mini', 'gpt-5-search-api', 'text-embedding-3-small'].map((id) => ({ id, object: 'model' })) })
    }
    if (url === 'https://openrouter.ai/api/v1/key') return json(route, 200, { data: { usage: 1, is_free_tier: false } })
    if (url === 'https://openrouter.ai/api/v1/models') return json(route, 200, { data: [
      { id: 'google/gemini-x', supported_parameters: ['max_tokens', 'tools', 'tool_choice'] },
      { id: 'acme/no-tools', supported_parameters: ['max_tokens'] },
      { id: 'acme/legacy' },
    ] })
    if (url.endsWith('/chat/completions') || url.endsWith('/responses')) {
      const b = JSON.parse(req.postData() || '{}'), api = url.endsWith('/responses') ? 'responses' : 'chat'
      chats.push({ api, host: new URL(url).host, model: b.model, tools: !!b.tools, stream: !!b.stream, auth })
      if (script.length) return script.shift()(route, b, api)
      if (probeReply) { const [st, m] = probeReply; probeReply = null; return json(route, st, { error: { message: m } }) }
      if (b.tools && noTools.has(b.model)) return json(route, 404, { error: { message: 'No endpoints found that support tool use.' } })
      if (api === 'responses') return json(route, 200, { id: 'resp_1', status: 'completed', output: [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Yes, I answer.' }] }] })
      return json(route, 200, { choices: [{ index: 0, message: { role: 'assistant', content: 'Yes, I answer.' } }] })
    }
    return json(route, 404, { error: { message: 'not found' } })
  })

  // ---- 1. Guess from the OpenAI model name (the models shown in the on-screen list) ----
  const guess = await ev(`(${JSON.stringify(['gpt-4.1-mini', 'gpt-4o-2024-11-20', 'gpt-5.1', 'gpt-5.2-2025-12-11', 'gpt-4o-mini-tts', 'gpt-4o-mini-transcribe-2025-12-15', 'gpt-4o-transcribe-diarize',
    'text-embedding-3-small', 'dall-e-3', 'gpt-image-1', 'gpt-realtime', 'gpt-3.5-turbo-instruct', 'o1-mini', 'chatgpt-4o-latest', 'gpt-5-search-api', 'gpt-5.2-pro', 'gpt-5-codex', 'o3', 'o4-mini', 'ft:gpt-4o-mini-2024-07-18:acme::x1', 'mystery'])}).map((m) => aiGuessOpenAi(m))`)
  eq('guess: openai names (-pro · codex via the Responses API)', guess, ['yes', 'yes', 'yes', 'yes', 'nochat', 'nochat', 'nochat', 'nochat', 'nochat', 'nochat', 'nochat', 'nochat', 'no', 'no', '', 'yes', 'yes', 'yes', 'yes', 'yes', ''])

  // ---- 2. Settings: with a saved key, fetch the list on open and mark tool support in the pick list ----
  await page.evaluate(([a, b]) => localStorage.setItem('offidia:ai-providers', JSON.stringify({ active: 'openai', openai: { key: a }, openrouter: { key: b, model: 'acme/no-tools' } })), [OPENAI_KEY, OR_KEY])
  await page.click('.ws-name'); await page.waitForSelector('.menu')
  await page.click('.menu .item:has-text("AI provider")'); await page.waitForSelector('.modal.ai-modal')
  const sec = (id) => `.ai-prov[data-provider="${id}"]`
  const opts = (id) => page.evaluate((s) => [...document.querySelectorAll(s + ' datalist option')].map((o) => [o.value, o.label]), sec(id))
  await page.waitForFunction(() => document.querySelectorAll('.ai-prov datalist option').length >= 6)
  eq('list openai: chat models with tool labels (tts · embeddings left out)', await opts('openai'), [['gpt-5-search-api', 'Tools unknown'], ['gpt-5.2', 'Uses tools'], ['o1-mini', 'No tools']])
  eq('list openrouter: from supported_parameters', await opts('openrouter'), [['acme/legacy', 'No tools'], ['acme/no-tools', 'No tools'], ['google/gemini-x', 'Uses tools']])
  const cap = async (id) => page.evaluate((s) => { const c = document.querySelector(s + ' .ai-cap'); return { tools: c.dataset.tools, text: c.textContent } }, sec(id))
  let c = await cap('openai')
  ok(c.tools === 'yes' && /Uses tools/.test(c.text) && /Guessed from the model name/.test(c.text), 'cap: empty model = default gpt-5-mini, uses tools (guessed from the name)', c)
  ok(/If left empty gpt-5-mini/.test(await page.getAttribute(`${sec('openai')} .ai-model`, 'placeholder')), 'placeholder names the default model')
  c = await cap('openrouter')
  ok(c.tools === 'no' && /Cannot write/.test(c.text) && /From the provider's model info/.test(c.text), 'cap: saved OpenRouter model without tools', c)
  await page.fill(`${sec('openrouter')} .ai-model`, 'google/gemini-x:free')
  ok((await cap('openrouter')).tools === 'yes', 'cap: ":free" variant falls back to the base model')
  await page.fill(`${sec('openai')} .ai-model`, 'o1-mini')
  ok((await cap('openai')).tools === 'no', 'cap: follows what is typed')
  await page.screenshot({ path: H.tmp('shot-models-dialog.png') })

  // ---- 3. Check directly: one request with tools attached ----
  await page.fill(`${sec('openai')} .ai-model`, 'gpt-5-search-api')
  c = await cap('openai')
  ok(c.tools === 'unknown' && !/null/.test(c.text) && /I don't know yet/.test(c.text), 'cap: unknown for an uncertain family', c)
  let n0 = chats.length
  await page.click(`${sec('openai')} .ai-probe`)
  await page.waitForFunction((s) => document.querySelector(s + ' .ai-cap').dataset.tools !== 'unknown', sec('openai'))
  c = await cap('openai')
  ok(c.tools === 'yes' && /Checked by trying/.test(c.text) && /Check again/.test(c.text), 'probe: accepted → uses tools (tried)', c)
  ok(chats.length === n0 + 1 && chats[n0].api === 'responses' && chats[n0].tools && chats[n0].stream && chats[n0].model === 'gpt-5-search-api' && chats[n0].host === 'api.openai.com' && chats[n0].auth === 'Bearer ' + OPENAI_KEY,
    'probe: one streamed Responses request with a tool, to that provider only', chats.slice(n0))
  ok(/Uses tools/.test(await page.locator(`${sec('openai')} .ai-msg`).textContent()), 'probe: message')
  // If the model does not accept the Responses API, check with Chat Completions instead
  const noResp = (m) => (route) => json(route, 400, { error: { message: `The model ${m} is not supported with the Responses API.` } })
  await page.fill(`${sec('openai')} .ai-model`, 'gpt-4o-audio-preview')
  script.push(noResp('gpt-4o-audio-preview'))
  n0 = chats.length
  await page.click(`${sec('openai')} .ai-probe`)
  await page.waitForFunction((s) => document.querySelector(s + ' .ai-cap').dataset.tools !== 'unknown', sec('openai'))
  ok((await cap('openai')).tools === 'yes' && chats.slice(n0).map((x) => x.api).join() === 'responses,chat', 'probe: no Responses API → checked with Chat Completions', chats.slice(n0))
  // If told it is not a chat model
  await page.fill(`${sec('openai')} .ai-model`, 'mystery-speech')
  script.push(noResp('mystery-speech'), (route) => json(route, 404, { error: { message: 'This is not a chat model and thus not supported in the v1/chat/completions endpoint. Did you mean to use v1/completions?' } }))
  await page.click(`${sec('openai')} .ai-probe`)
  await page.waitForFunction((s) => document.querySelector(s + ' .ai-cap').dataset.tools !== 'unknown', sec('openai'))
  eq('probe: not a chat model → not for chat', (await cap('openai')).tools, 'nochat')
  // On a key error, leave it unknown and show the error
  await page.fill(`${sec('openai')} .ai-model`, 'gpt-4o-search-preview')
  probeReply = [401, 'Incorrect API key provided']
  await page.click(`${sec('openai')} .ai-probe`)
  await page.waitForFunction((s) => /Key does not match/.test(document.querySelector(s + ' .ai-msg').textContent), sec('openai'))
  ok((await cap('openai')).tools === 'unknown' && (await page.locator(`${sec('openai')} .ai-msg.err`).count()) === 1, 'probe: auth error keeps it unknown and shows the error')
  // A model that rejects tools
  await page.fill(`${sec('openrouter')} .ai-model`, 'acme/legacy')
  await page.click(`${sec('openrouter')} .ai-probe`)
  await page.waitForFunction((s) => /Cannot write/.test(document.querySelector(s + ' .ai-msg').textContent), sec('openrouter'))
  c = await cap('openrouter')
  ok(c.tools === 'no' && /Checked by trying/.test(c.text), 'probe: rejected → no tools (tried)', c)
  // Connection check: how many models use tools
  await page.click(`${sec('openai')} .ai-verify`)
  await page.waitForFunction((s) => /Connected/.test(document.querySelector(s + ' .ai-msg').textContent), sec('openai'))
  ok(/5 models \(Tool2 models using it\)/.test(await page.locator(`${sec('openai')} .ai-msg`).textContent()), 'verify: counts models that use tools', await page.locator(`${sec('openai')} .ai-msg`).textContent())
  eq('list: tried results show in the list too', (await opts('openai')).find((o) => o[0] === 'gpt-5-search-api'), ['gpt-5-search-api', 'Uses tools'])
  await page.screenshot({ path: H.tmp('shot-models-probe.png') })
  await page.keyboard.press('Escape')
  await page.waitForSelector('.modal.ai-modal', { state: 'detached' })

  // ---- 4. Chat window: a model that cannot use tools is flagged beforehand and tools are not sent ----
  await page.evaluate(([a, b]) => localStorage.setItem('offidia:ai-providers', JSON.stringify({ active: 'openrouter', openai: { key: a }, openrouter: { key: b, model: 'acme/no-tools' } })), [OPENAI_KEY, OR_KEY])
  await page.keyboard.press('Control+j')
  await page.waitForSelector('.ai-panel')
  ok(await page.locator('.ai-model-btn.no-tools').count() === 1 && /ToolCannot use it/.test(await page.getAttribute('.ai-model-btn', 'title')), 'panel: model button marked')
  ok(/acme\/no-tools.*ToolBecause I cannot use it/.test(await page.locator('.ai-notools').textContent()), 'panel: empty chat warns before asking', await page.locator('.ai-hello').textContent())
  const idle = () => page.waitForFunction(() => !document.querySelector('.ai-a.busy'))
  const send = async (t) => { await page.fill('.ai-input', t); await page.press('.ai-input', 'Enter'); await idle() }
  n0 = chats.length
  await send('Page Make it')
  ok(chats.length === n0 + 1 && !chats[n0].tools, 'panel: known no-tools model gets no tools (no failed request first)', chats.slice(n0))
  ok(/Tool does not support calls/.test(await page.locator('.ai-a:last-child .ai-note').textContent()), 'panel: note on the answer')
  await send('Again')
  ok(await page.locator('.ai-a:last-child .ai-note').count() === 0, 'panel: note shown once per chat')
  await page.click('.ai-model-btn'); await page.waitForSelector('.menu.ai-menu')
  const hints = await page.evaluate(() => [...document.querySelectorAll('.menu.ai-menu .item')].map((e) => e.textContent))
  ok(hints.some((t) => /OpenRouter · acme\/no-tools.*No tools/.test(t)) && hints.some((t) => /OpenAI · gpt-5-mini.*Uses tools/.test(t)), 'model menu: each provider shows tool support', hints)
  await page.screenshot({ path: H.tmp('shot-models-panel.png') })
  // Switching to a tool-capable OpenAI model clears the warning and sends tools. If accepted, remember it as a tried result
  await page.click('.menu.ai-menu .item:has-text("OpenAI · gpt-5-mini")')
  ok(await page.locator('.ai-model-btn.no-tools').count() === 0, 'switch: warning gone')
  n0 = chats.length
  await send('Summarize it')
  ok(chats[n0].tools && chats[n0].model === 'gpt-5-mini' && chats[n0].api === 'responses', 'switch: tools sent (OpenAI via the Responses API)')
  eq('learned: accepted tools remembered', await ev('aiToolSupport("openai", "gpt-5-mini")'), { tools: 'yes', from: 'tried' })
  // If a model missing from the list rejects tools in chat, remember it and do not send tools from the start next time
  noTools.add('acme/new')
  await page.evaluate(([a, b]) => localStorage.setItem('offidia:ai-providers', JSON.stringify({ active: 'openrouter', openai: { key: a }, openrouter: { key: b, model: 'acme/new' } })), [OPENAI_KEY, OR_KEY])
  await page.click('.ai-ib[title="New chat"]')
  ok(await page.locator('.ai-notools').count() === 0, 'unknown model: no warning yet')
  n0 = chats.length
  await send('Hello')
  ok(chats.length === n0 + 2 && chats[n0].tools && !chats[n0 + 1].tools, 'unknown model: tried with tools, resent without')
  eq('learned: rejection remembered', await ev('aiToolSupport("openrouter", "acme/new")'), { tools: 'no', from: 'tried' })
  ok(await page.locator('.ai-model-btn.no-tools').count() === 1, 'learned: model button marked right away')
  await page.click('.ai-ib[title="New chat"]')
  ok(await page.locator('.ai-notools').count() === 1, 'learned: next chat warns before asking')
  await page.evaluate(() => document.querySelectorAll('.toast').forEach((t) => t.remove()))
  await page.screenshot({ path: H.tmp('shot-models-hello.png') })

  // ---- 5. A different error containing the word 'tools' is not read as "a model that cannot use tools" ----
  const re = (t) => ev(`AI_NOTOOLS_RE.test(${JSON.stringify(t)})`)
  for (const t of ['No endpoints found that support tool use.', "'tools' is not supported with this model.", 'tools is not supported in this model', 'Unsupported parameter: \'tools\' is not supported with this model.',
    'This model does not support tools', 'Function calling is not supported for this model', 'tool use is not supported', 'model X does not support function calling']) ok(await re(t), 'no-tools message: ' + t)
  for (const t of ['Function call is missing a thought_signature in functionCall parts. This is required for tools to work correctly.', "Invalid 'tools[3].function.parameters': schema must be an object",
    'tools[0].function_declarations[1].parameters.properties[values]: should be non-empty for OBJECT type', "messages with role 'tool' must be a response to a preceding message with 'tool_calls'",
    'Expected `thinking` or `redacted_thinking`, but found `tool_use`.', 'Invalid schema for function \'read_page\'']) ok(!(await re(t)), 'other error, not no-tools: ' + t)

  // ---- 6. A model that must return its thinking block (reasoning_details) to continue tool calls (e.g. a Gemini thinking signature) ----
  await page.evaluate(([a, b]) => localStorage.setItem('offidia:ai-providers', JSON.stringify({ active: 'openrouter', openai: { key: a }, openrouter: { key: b, model: 'google/gemini-x' } })), [OPENAI_KEY, OR_KEY])
  await page.click('.ai-ib[title="New chat"]')
  const sse = (route, chunks) => route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'text/event-stream' }, body: chunks.map((c) => 'data: ' + JSON.stringify(c) + '\n\n').join('') + 'data: [DONE]\n\n' })
  const delta = (d) => ({ choices: [{ index: 0, delta: d }] })
  const SIG = 'Function call is missing a thought_signature in functionCall parts. This is required for tools to work correctly, and missing thought_signature may lead to degraded model performance.'
  const want = [{ type: 'reasoning.text', index: 0, text: 'PageI need to look at it first' }, { type: 'reasoning.encrypted', index: 1, data: 'U0lHLTEyMw==', id: 'call_r1' }]
  let sent = null
  const firstStep = (route) => sse(route, [
    delta({ reasoning_details: [{ type: 'reasoning.text', index: 0, text: 'Page ' }] }),
    delta({ reasoning_details: [{ type: 'reasoning.text', index: 0, text: 'I need to look first' }] }),
    delta({ reasoning_details: [{ type: 'reasoning.encrypted', index: 1, data: 'U0lHLTEyMw==', id: 'call_r1' }], tool_calls: [{ index: 0, id: 'call_r1', type: 'function', function: { name: 'list_pages', arguments: '' } }] }),
    delta({ tool_calls: [{ index: 0, function: { arguments: '{}' } }] }),
  ])
  script.push(firstStep, (route, b) => {
    const a = b.messages.find((m) => m.role === 'assistant' && m.tool_calls)
    sent = a && a.reasoning_details
    if (JSON.stringify(sent) !== JSON.stringify(want)) return json(route, 400, { error: { message: SIG } })
    return sse(route, [delta({ content: 'Page Listsaw.' })])
  })
  n0 = chats.length
  await send('Page List Show')
  eq('reasoning: sent back with the tool call (fragments joined)', sent, want)
  ok(chats.length === n0 + 2 && chats.every((c, i) => i < n0 || c.tools), 'reasoning: both steps with tools, no retry without them', chats.slice(n0))
  ok(/Page Listsaw/.test(await page.locator('.ai-a:last-child').textContent()) && await page.locator('.ai-a:last-child .ai-note').count() === 0, 'reasoning: answer, no no-tools note')
  ok(!(await ev('JSON.stringify(aiLoadChats())')).includes('reasoning_details'), 'reasoning: dropped from the saved chat once the turn ends')
  // Still rejected: show the error as-is (do not resend without tools) and do not remember it as tool-incapable
  script.push(firstStep, (route) => json(route, 400, { error: { message: SIG } }))
  n0 = chats.length
  await send('Show it again')
  ok(chats.length === n0 + 2 && chats[n0 + 1].tools, 'other tools error: not resent without tools', chats.slice(n0))
  ok(/thought_signature/.test(await page.locator('.ai-a:last-child .ai-err').textContent()) && await page.locator('.ai-a:last-child .ai-note').count() === 0, 'other tools error: shown as the error itself', await page.locator('.ai-a:last-child').textContent())
  ok(!/model Name OK/.test(await page.locator('.ai-a:last-child .ai-err').textContent()), 'other tools error: no "check the model name" hint')
  eq('other tools error: not learned as no tools', (await ev('aiToolSupport("openrouter", "google/gemini-x")')).tools, 'yes')
  // When OpenRouter puts the original provider's words in metadata.raw, that is shown too
  script.push((route) => json(route, 400, { error: { message: 'Provider returned error', code: 400, metadata: { provider_name: 'Google AI Studio',
    raw: JSON.stringify({ error: { code: 400, message: 'tools[0].function_declarations[1].parameters.properties[values]: should be non-empty for OBJECT type' } }) } } }))
  await send('Again')
  const errText = await page.locator('.ai-a:last-child .ai-err').textContent()
  ok(/Provider returned error — Google AI Studio: tools\[0\]\.function_declarations.*non-empty/.test(errText), 'upstream error: provider and its message shown', errText)
  await page.evaluate(() => document.querySelectorAll('.toast').forEach((t) => t.remove()))
  await page.screenshot({ path: H.tmp('shot-models-error.png') })

  // ---- 7. OpenAI (Responses API): an item received (encrypted) is sent back unchanged with the next step's tool calls of the same question ----
  await page.evaluate(([a, b]) => localStorage.setItem('offidia:ai-providers', JSON.stringify({ active: 'openai', openai: { key: a, model: 'gpt-6.2-sol' }, openrouter: { key: b } })), [OPENAI_KEY, OR_KEY])
  await page.click('.ai-ib[title="New chat"]')
  const evs = (route, list) => route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'text/event-stream' }, body: list.map((o) => `event: ${o.type}\ndata: ${JSON.stringify(o)}\n\n`).join('') })
  const RS = { type: 'reasoning', id: 'rs_1', summary: [], encrypted_content: 'ENC-ABC' }
  const FC = { type: 'function_call', id: 'fc_1', call_id: 'call_o1', name: 'list_pages', arguments: '{}', status: 'completed' }
  let second = null
  script.push((route, b) => { second = null; return evs(route, [
    { type: 'response.output_item.done', output_index: 0, item: RS },
    { type: 'response.function_call_arguments.delta', item_id: 'fc_1', output_index: 1, delta: '{}' },
    { type: 'response.output_item.done', output_index: 1, item: FC },
    { type: 'response.completed', response: { id: 'resp_a', status: 'completed', output: [RS, FC] } },
  ]) }, (route, b) => { second = b; return evs(route, [
    { type: 'response.output_text.delta', item_id: 'msg_1', output_index: 0, content_index: 0, delta: 'Page ' },
    { type: 'response.output_text.delta', item_id: 'msg_1', output_index: 0, content_index: 0, delta: 'There are two.' },
    { type: 'response.completed', response: { id: 'resp_b', status: 'completed', output: [{ type: 'message', id: 'msg_1', role: 'assistant', content: [{ type: 'output_text', text: 'Page There are two.' }] }] } },
  ]) })
  n0 = chats.length
  await send('Page How many are there??')
  ok(chats.slice(n0).every((x) => x.api === 'responses' && x.tools && x.model === 'gpt-6.2-sol') && chats.length === n0 + 2, 'responses: both steps to /v1/responses with tools', chats.slice(n0))
  const inp = second ? second.input : []
  const at = (pred) => inp.findIndex(pred)
  const iR = at((x) => x.type === 'reasoning'), iF = at((x) => x.type === 'function_call'), iO = at((x) => x.type === 'function_call_output')
  ok(second && second.store === false && (second.include || []).includes('reasoning.encrypted_content') && inp[0].role === 'developer' && /careful agent/.test(inp[0].content), 'responses: store false, asks for encrypted reasoning, instructions as a developer message', second && { store: second.store, include: second.include })
  ok(iR >= 0 && inp[iR].encrypted_content === 'ENC-ABC' && iR < iF && inp[iF].call_id === 'call_o1' && iF < iO && inp[iO].call_id === 'call_o1' && JSON.parse(inp[iO].output).pages,
    'responses: reasoning item sent back before its function call, then the tool result', inp.map((x) => x.type || x.role))
  ok(/Page There are two/.test(await page.locator('.ai-a:last-child').textContent()) && await page.locator('.ai-a:last-child .ai-note').count() === 0, 'responses: streamed answer shown')
  ok(!(await ev('JSON.stringify(aiLoadChats())')).includes('ENC-ABC'), 'responses: reasoning items dropped from the saved chat once the turn ends')
  // The previous question's tool calls are sent without the thinking item (calls · results only)
  script.push((route, b) => { second = b; return json(route, 200, { id: 'resp_c', status: 'completed', output: [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Yes.' }] }] }) })
  await send('Thank you')
  ok(!second.input.some((x) => x.type === 'reasoning') && second.input.some((x) => x.type === 'function_call' && x.call_id === 'call_o1' && !x.id), 'responses: earlier turns resend calls without reasoning or item ids', second.input.map((x) => x.type || x.role))
  // A model that does not accept the Responses API: resend with Chat Completions and use that from the start afterwards
  await page.evaluate(([a, b]) => localStorage.setItem('offidia:ai-providers', JSON.stringify({ active: 'openai', openai: { key: a, model: 'gpt-4o-audio-preview' }, openrouter: { key: b } })), [OPENAI_KEY, OR_KEY])
  await page.click('.ai-ib[title="New chat"]')
  script.push(noResp('gpt-4o-audio-preview'))
  n0 = chats.length
  await send('Hello')
  await send('Hello again')
  eq('fallback: Responses refused → Chat Completions, then straight there', chats.slice(n0).map((x) => x.api), ['responses', 'chat', 'chat'])
  ok(/Yes, I answer/.test(await page.locator('.ai-a:last-child').textContent()), 'fallback: answer shown')

  ok(!errs.length, 'no console errors', errs.slice(0, 5))
  await H.closeAll(); process.exit(H.fails() ? 1 : 0)
})()
