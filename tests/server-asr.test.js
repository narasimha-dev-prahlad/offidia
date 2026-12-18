// Server-side ASR (server/src/asr.ts + /api/asr/* routes): status-only key endpoints,
// ticket mint/reject/single-use, WS proxy error frames with no key configured, and a bun
// unit for proxy handshake/setup injection, Gemini slot advance, batch chain. Loopback
// mode only; no real provider keys or network to providers.
const H = require('./lib/harness'), { ok, eq } = H
const fs = require('node:fs'), { spawn, spawnSync } = require('node:child_process'), path = require('node:path')
const SERVER_DIR = path.join(H.ROOT, 'server')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const bots = [], dbs = []
function spawnServer(suffix) {
  const dbName = 'offidia_asr_' + process.pid + '_' + suffix
  dbs.push(dbName)
  const htmlPath = H.tmp('asr-shell-' + suffix + '.html')
  fs.mkdirSync(path.dirname(htmlPath), { recursive: true })
  fs.writeFileSync(htmlPath, H.targetHtml({ hook: true }))
  const bot = spawn(process.env.HOME + '/.bun/bin/bun', ['--smol', 'run', 'src/index.ts'], {
    cwd: SERVER_DIR,
    env: { ...process.env, PORT: '0', HOST: '127.0.0.1', MONGODB_URI: `mongodb://127.0.0.1:27017/${dbName}`, OFFIDIA_HTML_PATH: htmlPath, FIREBASE_PROJECT_ID: '', ALLOWED_EMAILS: '', OFFIDIA_SECRET_KEY: 'test-secret-asr', OFFIDIA_META_ASR_KEY: '', OFFIDIA_GEMINI_KEYS: '' },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  bots.push(bot)
  const ready = new Promise((resolve) => {
    const timer = setTimeout(() => resolve({}), 20000)
    let out = ''
    bot.stdout.on('data', (d) => { out += d; const m = out.match(/OFFIDIA_READY (\d+)/); if (m) { clearTimeout(timer); resolve({ base: 'http://127.0.0.1:' + m[1] }) } })
    bot.stderr.on('data', (d) => process.stderr.write('[server] ' + d))
    bot.once('exit', (code) => { clearTimeout(timer); resolve({ exited: code }) })
  })
  const api = async (p, opt) => { const r = await fetch(p.startsWith('http') ? p : '', opt).catch(() => null); return r }
  return { bot, ready }
}
function wsTrial(url, waitMs = 4000) {
  return new Promise((resolve) => {
    const out = { opened: false, messages: [], closed: null, rejected: false }
    let ws, settled = false
    const done = () => { if (settled) return; settled = true; clearTimeout(timer); resolve(out) }
    const timer = setTimeout(() => { try { ws.close() } catch { /* gone */ } done() }, waitMs)
    try { ws = new WebSocket(url) } catch { out.rejected = true; done(); return }
    ws.onopen = () => { out.opened = true }
    ws.onmessage = (e) => out.messages.push(String(e.data))
    // Node/undici never fires close on a non-101 handshake (stays CONNECTING): error is the only signal.
    ws.onerror = () => { if (!out.opened) { out.rejected = true; setTimeout(done, 50) } }
    ws.onclose = (e) => { out.closed = e.code; done() }
  })
}

;(async () => {
  // ---- bun unit: proxy injection/advance + batch chain (fake upstream, fake fetch) ----
  const unitPath = H.tmp('asr-unit.ts')
  const asrAbs = path.join(SERVER_DIR, 'src', 'asr.ts')
  fs.writeFileSync(unitPath, `
import { asrProxySession, transcribeWithGemini, mintAsrTicket, peekAsrTicket, consumeAsrTicket } from ${JSON.stringify(asrAbs)}
const die = (m) => { console.error('UNIT FAIL ' + m); process.exit(1) }
const t = (c, m) => { if (!c) die(m) }
const ups = []
class FakeUp {
  constructor(url) { this.url = url; this.sent = []; this.readyState = 1; ups.push(this) }
  send(d) { this.sent.push(d) }
  close(c) { this.readyState = 3; if (this.onclose) this.onclose({ code: c === undefined ? 1000 : c }) }
  open() { if (this.onopen) this.onopen({}) }
  msg(o) { if (this.onmessage) this.onmessage({ data: typeof o === 'string' ? o : JSON.stringify(o) }) }
}
const mkClient = () => ({ sent: [], closed: null, send(d) { this.sent.push(d) }, close(c) { this.closed = c } })
// Gemini: slot advance pre-transcript (1011), setup injected, audio held until setupComplete
const client = mkClient()
const s = asrProxySession(client, { provider: 'gemini', geminiModel: 'gemini-transcribe-live-1', geminiKeys: ['k1', 'k2'], upstreamFactory: (u) => new FakeUp(u) })
t(ups.length === 1 && ups[0].url.includes('key=k1'), 'slot1 dials key1')
ups[0].open()
t(JSON.parse(ups[0].sent[0]).setup.model === 'models/gemini-transcribe-live-1', 'setup injected slot1')
s.clientMessage('AUDIO1')
t(ups[0].sent.length === 1, 'audio held before setupComplete')
ups[0].close(1011)
t(ups.length === 2 && ups[1].url.includes('key=k1'), 'advance keeps key1')
ups[1].open()
t(JSON.parse(ups[1].sent[0]).setup.model === 'models/gemini-3.5-transcribe-live', 'setup injected slot2 other model')
t(!ups[1].sent.includes('AUDIO1'), 'audio still held on slot2')
ups[1].msg({ setupComplete: {} })
t(ups[1].sent.includes('AUDIO1'), 'buffered audio flushed after setupComplete')
ups[1].msg({ serverContent: { inputTranscription: { text: 'hi' } } })
t(client.sent.some((x) => String(x).includes('hi')), 'transcript forwarded to client')
s.clientClose()
t(client.closed === 1000, 'client closed 1000')
// Meta: handshake injected with server key + bias, frames forwarded
const client2 = mkClient()
const before = ups.length
const s2 = asrProxySession(client2, { provider: 'meta', metaKey: 'sekret', lang: 'en-IN', upstreamFactory: (u) => new FakeUp(u) })
const up2 = ups[before]
t(up2.url.startsWith('wss://api.meta.ai/v1/asr/realtime?sessionId='), 'meta upstream url')
up2.open()
const hs = JSON.parse(up2.sent[0])
t(hs.authorization.accessToken === 'Bearer sekret' && hs.model === 'muse-voice-transcribe-1.0', 'meta handshake injected')
t(JSON.stringify(hs.languageBias) === JSON.stringify(['English']), 'meta bias en-IN')
s2.clientMessage('PCM')
t(up2.sent.includes('PCM'), 'meta audio forwarded')
up2.msg({ type: 'transcript', transcript: 'yo', final: false })
t(client2.sent.some((x) => String(x).includes('yo')), 'meta transcript forwarded')
// Tickets: peek reusable, consume single-use
const m1 = mintAsrTicket({ owner: 'o', provider: 'meta', model: '', lang: '' })
t(!!peekAsrTicket(m1.ticket) && !!peekAsrTicket(m1.ticket), 'peek reusable')
t(!!consumeAsrTicket(m1.ticket) && !consumeAsrTicket(m1.ticket), 'consume single-use')
// Batch chain: 429 advances model then key
const calls = []
const fetchFn = (url, o) => {
  const key = (String(url).match(/[?&]key=([^&]+)/) || [])[1] || ''
  calls.push(url + '|' + decodeURIComponent(key))
  if (calls.length < 3) return Promise.resolve(new Response('quota', { status: 429 }))
  // Real endpoint answers :streamGenerateContent?alt=sse — one JSON chunk per data: line
  const NL = String.fromCharCode(10) + String.fromCharCode(10) // avoid literal newlines inside the generated TS string
  const sse = 'data: ' + JSON.stringify({ candidates: [{ content: { parts: [{ text: 'ok ' }] } }] }) + NL + 'data: ' + JSON.stringify({ candidates: [{ content: { parts: [{ text: 'text' }] } }] }) + NL
  return Promise.resolve(new Response(sse, { headers: { 'Content-Type': 'text/event-stream' } }))
}
const text = await transcribeWithGemini({ keys: ['k1', 'k2'], pref: 'gemini-transcribe-1', durationSec: 10, data: 'AA', mimeType: 'audio/webm', fetchFn })
t(text === 'ok text', 'batch chain returns text')
t(calls[0].includes('gemini-transcribe-1:streamGenerateContent') && calls[0].endsWith('|k1'), 'batch call1 t1/k1 ' + calls[0])
t(calls[1].includes('gemini-3.5-transcribe:streamGenerateContent') && calls[1].endsWith('|k1'), 'batch call2 3.5/k1 ' + calls[1])
t(calls[2].includes('gemini-transcribe-1:streamGenerateContent') && calls[2].endsWith('|k2'), 'batch call3 t1/k2 ' + calls[2])
console.log('UNIT_OK')
`)
  const unit = spawnSync(process.env.HOME + '/.bun/bin/bun', ['run', unitPath], { encoding: 'utf8', timeout: 60000 })
  ok(unit.status === 0 && String(unit.stdout).includes('UNIT_OK'), 'bun unit: inject/advance/chain/tickets', String(unit.stderr || unit.stdout).slice(0, 400))

  // ---- integration: loopback server ----
  const srv = spawnServer('main')
  const r = await srv.ready
  ok(!!r.base, 'server starts (loopback)')
  if (r.base) {
    const base = r.base
    const api = async (p, opt) => { const resp = await fetch(base + p, opt); return { status: resp.status, body: await resp.json().catch(() => null) } }
    const mint = async (body) => api('/api/asr/ticket', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })

    const mt = await mint({ provider: 'meta' })
    eq('ticket meta status', mt.status, 200)
    ok(!!(mt.body && mt.body.ticket), 'ticket meta issued')
    eq('ticket bad provider rejected', (await mint({ provider: 'bogus' })).status, 400)
    eq('ticket bad gemini model rejected', (await mint({ provider: 'gemini', model: 'bogus' })).status, 400)
    const gt = await mint({ provider: 'gemini', model: 'gemini-transcribe-live-1' })
    ok(!!(gt.body && gt.body.ticket), 'ticket gemini issued')

    // status-only key endpoints
    let vk = await api('/api/settings/voice-key')
    eq('voice-key GET hasKey false initially', vk.body && vk.body.hasKey, false)
    ok(vk.body && vk.body.key === undefined, 'voice-key GET never returns key plaintext')
    const put = await api('/api/settings/voice-key', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key: 'stored-meta-key' }) })
    eq('voice-key PUT ok', put.status, 200)
    vk = await api('/api/settings/voice-key')
    eq('voice-key GET hasKey true after PUT', vk.body && vk.body.hasKey, true)
    ok(vk.body && vk.body.key === undefined, 'voice-key GET still no plaintext after PUT')
    await api('/api/settings/voice-key', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key: '' }) })
    eq('voice-key empty PUT clears', (await api('/api/settings/voice-key')).body.hasKey, false)

    let gk = await api('/api/settings/gemini-keys')
    eq('gemini-keys GET count 0 initially', gk.body && gk.body.count, 0)
    ok(gk.body && gk.body.keys === undefined, 'gemini-keys GET never returns keys')
    eq('gemini-key temp issue no-key status 400', (await api('/api/asr/gemini-key')).status, 400)
    const add = await api('/api/settings/gemini-keys/add', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key: 'gk1', index: 0 }) })
    eq('gemini-keys add ok count 1', add.body && add.body.count, 1)
    eq('gemini-keys GET count 1 after add', (await api('/api/settings/gemini-keys')).body.count, 1)
    const gkResp = await fetch(base + '/api/asr/gemini-key')
    const gkBody = await gkResp.json().catch(() => null)
    eq('gemini-key temp issue returns stored key (browser mode)', gkBody && gkBody.key, 'gk1')
    ok(String(gkResp.headers.get('cache-control') || '').includes('no-store'), 'gemini-key temp issue no-store', gkResp.headers.get('cache-control'))
    await api('/api/settings/gemini-keys', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ keys: [] }) })

    // WS: good ticket, no key configured (env empty, stored cleared) -> error frame then close
    const wsBase = base.replace('http', 'ws')
    const m1 = await wsTrial(wsBase + '/api/asr/meta?ticket=' + encodeURIComponent(mt.body.ticket))
    ok(m1.opened, 'meta WS opens with ticket')
    ok(m1.messages.some((x) => x.includes('Voice key not configured')), 'meta WS error frame when no key', m1.messages.join(' ').slice(0, 200))
    const mReuse = await wsTrial(wsBase + '/api/asr/meta?ticket=' + encodeURIComponent(mt.body.ticket), 2500)
    ok(!mReuse.opened && (mReuse.rejected || mReuse.closed !== null), 'meta ticket single-use: reuse rejected', JSON.stringify(mReuse).slice(0, 120))
    const mBad = await wsTrial(wsBase + '/api/asr/meta?ticket=bogus', 2500)
    ok(!mBad.opened, 'meta WS bad ticket rejected', JSON.stringify(mBad).slice(0, 120))
    const g1t = await mint({ provider: 'gemini', model: 'gemini-transcribe-live-1' })
    const g1 = await wsTrial(wsBase + '/api/asr/gemini?ticket=' + encodeURIComponent(g1t.body.ticket))
    ok(g1.opened, 'gemini WS opens with ticket')
    ok(g1.messages.some((x) => x.includes('Gemini API key not set')), 'gemini WS error frame when no key', g1.messages.join(' ').slice(0, 200))

    // CommandCode: status-only endpoint + no-key proxy errors (env cleared in spawn env)
    let cc = await api('/api/settings/cc-key')
    eq('cc-key GET hasKey false initially', cc.body && cc.body.hasKey, false)
    ok(cc.body && cc.body.key === undefined, 'cc-key GET never returns key plaintext')
    const ccModels = await api('/api/ai/cc/models', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({}) })
    eq('cc models no-key status 400', ccModels.status, 400)
    ok(String((ccModels.body && ccModels.body.error && ccModels.body.error.message) || '').includes('not configured'), 'cc models no-key message', JSON.stringify(ccModels.body).slice(0, 160))
    const ccChat = await api('/api/ai/cc/chat/completions', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: 'deepseek/deepseek-v4.1-flash', messages: [{ role: 'user', content: 'hi' }], stream: true }) })
    eq('cc chat no-key status 400', ccChat.status, 400)
    const ccPut = await api('/api/settings/cc-key', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key: 'stored-cc-key' }) })
    eq('cc-key PUT ok hasKey true', ccPut.body && ccPut.body.hasKey, true)
    eq('cc-key GET hasKey true after PUT', (await api('/api/settings/cc-key')).body.hasKey, true)
    await api('/api/settings/cc-key', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key: '' }) })
    eq('cc-key empty PUT clears', (await api('/api/settings/cc-key')).body.hasKey, false)

    // Notion: status-only + no-token proxy error + path traversal rejected
    const nt = await api('/api/settings/notion-token')
    eq('notion-token GET hasKey false initially', nt.body && nt.body.hasKey, false)
    ok(nt.body && nt.body.token === undefined, 'notion-token GET never returns token')
    const ni = await api('/api/import/notion', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ path: '/users/me', method: 'GET', body: null }) })
    eq('notion proxy no-token status 400', ni.status, 400)
    eq('notion proxy traversal rejected', (await api('/api/import/notion', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ path: '/../admin', method: 'GET' }) })).status, 400)

    // transcribe-audio with no key -> 400 labelled message, no provider call needed
    const ta = await api('/api/asr/transcribe-audio', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ data: 'AA==', mimeType: 'audio/webm', durationSec: 1, model: 'meta' }) })
    eq('transcribe no-key status 400', ta.status, 400)
    ok(String((ta.body && ta.body.error && ta.body.error.message) || '').includes('Gemini API key not set'), 'transcribe no-key message', JSON.stringify(ta.body).slice(0, 200))
  }
})().catch((e) => { H.bump('exception: ' + (e && e.stack || e)) }).finally(async () => {
  for (const b of bots) { try { b.kill('SIGTERM') } catch { /* ignore */ } }
  await sleep(400)
  for (const dbName of dbs) { try { spawnSync(process.env.HOME + '/.bun/bin/bun', ['run', 'src/drop.ts'], { cwd: SERVER_DIR, env: { ...process.env, MONGODB_URI: `mongodb://127.0.0.1:27017/${dbName}`, OFFIDIA_CONFIRM_DROP: dbName }, stdio: 'ignore' }) } catch { /* ignore */ } }
  await H.closeAll()
  process.exit(H.fails() ? 1 : 0)
})
