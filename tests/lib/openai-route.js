// Fake OpenAI: tests see requests in Chat Completions shape and build replies. The app calls OpenAI via the Responses API (/v1/responses), so
// convert that request to Chat Completions shape and hand it to the same handler, then convert the handler's reply (JSON · SSE) back to Responses shape.
// Requests arriving directly at Chat Completions for a model that does not use the Responses API pass through unchanged.
//   routeOpenAI(page, handler)   handler(route): route.request().postData() is the Chat Completions body, route.fulfill is the Chat Completions reply
//   The request body carries _api: 'responses' | 'chat' (which path it came through)

const textOf = (c) => (typeof c === 'string' ? c : Array.isArray(c) ? c.map((x) => (x && (x.text || '')) || '').join('') : '')

/** Responses request body → Chat Completions body */
function toChat(body) {
  const messages = []
  const input = typeof body.input === 'string' ? [{ role: 'user', content: body.input }] : Array.isArray(body.input) ? body.input : []
  let open = null // assistant message receiving a tool call
  for (const it of input) {
    if (!it || typeof it !== 'object') continue
    if (it.type === 'function_call') {
      if (!open) { open = { role: 'assistant', content: null, tool_calls: [] }; messages.push(open) }
      open.tool_calls.push({ id: it.call_id, type: 'function', function: { name: it.name, arguments: it.arguments } })
      continue
    }
    if (it.type === 'reasoning') continue
    if (it.type === 'function_call_output') { open = null; messages.push({ role: 'tool', tool_call_id: it.call_id, content: it.output }); continue }
    const role = it.role === 'developer' ? 'system' : it.role
    if (role === 'assistant') { open = { role: 'assistant', content: textOf(it.content) || null, tool_calls: [] }; messages.push(open); continue }
    open = null
    messages.push({ role, content: textOf(it.content) })
  }
  for (const m of messages) if (m.tool_calls && !m.tool_calls.length) delete m.tool_calls
  const tools = Array.isArray(body.tools) ? body.tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.parameters } })) : undefined
  return { model: body.model, stream: !!body.stream, messages, ...(tools ? { tools } : null), _api: 'responses', _raw: body }
}

const ev = (o) => `event: ${o.type}\ndata: ${JSON.stringify(o)}\n\n`
/** Chat Completions reply (JSON or SSE text) → Responses reply */
function toResponses(opts) {
  if ((opts.status || 200) !== 200) return opts
  const headers = { ...(opts.headers || {}) }
  const ct = String(headers['content-type'] || '')
  const out = (text, calls) => [
    ...(text ? [{ type: 'message', id: 'msg_1', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text, annotations: [] }] }] : []),
    ...calls.map((c, i) => ({ type: 'function_call', id: 'fc_' + (i + 1), call_id: c.id, name: c.name, arguments: c.args, status: 'completed' })),
  ]
  if (!/event-stream/.test(ct)) {
    const j = JSON.parse(opts.body || '{}')
    if (j.error) return opts
    const m = (j.choices && j.choices[0] && j.choices[0].message) || {}
    const calls = (m.tool_calls || []).map((c) => ({ id: c.id, name: c.function.name, args: c.function.arguments }))
    return { ...opts, body: JSON.stringify({ id: 'resp_1', object: 'response', status: 'completed', output: out(m.content || '', calls) }) }
  }
  let text = '', body = ''
  const calls = []
  for (const line of String(opts.body || '').split('\n')) {
    if (!line.startsWith('data:')) continue
    const d = line.slice(5).trim()
    if (!d || d === '[DONE]') continue
    const j = JSON.parse(d)
    if (j.error) { body += ev({ type: 'error', message: j.error.message || String(j.error) }); continue }
    const delta = j.choices && j.choices[0] && j.choices[0].delta
    if (!delta) continue
    if (typeof delta.content === 'string' && delta.content) { text += delta.content; body += ev({ type: 'response.output_text.delta', item_id: 'msg_1', output_index: 0, content_index: 0, delta: delta.content }) }
    for (const t of delta.tool_calls || []) {
      const i = Number.isInteger(t.index) ? t.index : calls.length
      const c = calls[i] || (calls[i] = { id: '', name: '', args: '' })
      if (t.id) c.id = t.id
      if (t.function && t.function.name) c.name += t.function.name
      if (t.function && typeof t.function.arguments === 'string') c.args += t.function.arguments
    }
  }
  const output = out(text, calls.filter(Boolean))
  output.forEach((item, i) => { body += ev({ type: 'response.output_item.done', output_index: i, item }) })
  body += ev({ type: 'response.completed', response: { id: 'resp_1', object: 'response', status: 'completed', output } })
  return { ...opts, headers, body }
}

async function routeOpenAI(page, handler) {
  await page.route('https://api.openai.com/v1/chat/completions', async (route) => {
    const req = route.request()
    if (req.method() !== 'POST') return handler(route)
    const body = JSON.parse(req.postData() || '{}')
    const fake = { method: () => req.method(), headers: () => req.headers(), url: () => req.url(), postData: () => JSON.stringify({ ...body, _api: 'chat' }) }
    return handler({ request: () => fake, fulfill: (o) => route.fulfill(o), abort: (e) => route.abort(e) })
  })
  await page.route('https://api.openai.com/v1/responses', async (route) => {
    const req = route.request()
    if (req.method() !== 'POST') return handler(route)
    const body = toChat(JSON.parse(req.postData() || '{}'))
    const fake = { method: () => req.method(), headers: () => req.headers(), url: () => req.url(), postData: () => JSON.stringify(body) }
    return handler({ request: () => fake, fulfill: (o) => route.fulfill(toResponses(o)), abort: (e) => route.abort(e) })
  })
}

/** CommandCode is plain Chat Completions: pass the request through in Chat shape (handler sees _api: 'chat').
 *  App calls own-server proxy /api/ai/cc/chat/completions; on file:// harness pages a relative fetch
 *  never reaches page.route, so also wrap window.fetch and bridge to the same handler. */
async function routeCommandCode(page, handler) {
  const handle = async (route) => {
    const req = route.request()
    if (req.method() !== 'POST') return handler(route)
    const body = JSON.parse(req.postData() || '{}')
    const fake = { method: () => req.method(), headers: () => req.headers(), url: () => req.url(), postData: () => JSON.stringify({ ...body, _api: 'chat' }) }
    return handler({ request: () => fake, fulfill: (o) => route.fulfill(o), abort: (e) => route.abort(e) })
  }
  await page.exposeFunction('__ccStubHandle', async (req) => {
    let captured = null
    const fakeRoute = { request: () => ({ method: () => req.method, headers: () => req.headers || {}, url: () => req.url, postData: () => req.body }), fulfill: (o) => { captured = { status: o.status || 200, headers: o.headers || {}, body: o.body || '' } }, abort: () => { captured = { abort: true } } }
    await handle(fakeRoute)
    return captured || { status: 200, headers: {}, body: '' }
  })
  await page.evaluate(() => {
    const orig = window.fetch.bind(window)
    window.fetch = async (u, o) => {
      const url = typeof u === 'string' ? u : (u && u.url) || ''
      if (!url.includes('/api/ai/cc/chat/completions')) return orig(u, o)
      const method = (o && o.method) || 'GET'
      if (method === 'OPTIONS') return new Response(null, { status: 204 })
      const r = await new Promise((res, rej) => { let settled = false; const onAbort = () => { if (!settled) { settled = true; rej(new DOMException('Aborted', 'AbortError')) } }; if (o && o.signal) { if (o.signal.aborted) return onAbort(); o.signal.addEventListener('abort', onAbort, { once: true }) } window.__ccStubHandle({ url, method, body: (o && o.body) || '', headers: (o && o.headers) || {} }).then((v) => { if (!settled) { settled = true; res(v) } }, rej) })
      if (r && r.abort) throw new TypeError('Failed to fetch')
      return new Response(r.body, { status: r.status, headers: r.headers })
    }
  })
  await page.route('**/api/ai/cc/chat/completions', handle)
}

module.exports = { routeOpenAI, routeCommandCode, toChat, toResponses }
