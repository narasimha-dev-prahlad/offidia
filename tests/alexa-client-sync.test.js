// Alexa server -> open Offidia client sync (headless Chromium + real Bun server + Mongo):
// server-created page appears live via SSE, dirty client save never deletes server-added pages,
// and Alexa Done (YesIntent) ticks the todo checked live in the open client.
const H = require('./lib/harness'), { ok, eq } = H
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), crypto = require('node:crypto'), http = require('node:http')
const { spawn, spawnSync } = require('node:child_process')

const SERVER_DIR = path.join(H.ROOT, 'server')
const DB_NAME = 'offidia_alexa_sync_' + process.pid
const SKILL_ID = 'amzn1.ask.skill.sync-test'
const USER_ID = 'amzn1.ask.account.syncuser'
const SCOPE = 'alexa::alerts:reminders:skill:readwrite'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
async function until(fn, ms = 12000) { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { if (await fn()) return true } catch { /* retry */ } await sleep(80) } return false }

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'offidia-alexa-sync-'))
function makeCert() {
  const key = path.join(tmpDir, 'k.pem'), cert = path.join(tmpDir, 'c.pem')
  const r = spawnSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', cert, '-days', '2', '-subj', '/CN=echo.api.amazon.com', '-addext', 'subjectAltName=DNS:echo.api.amazon.com'], { encoding: 'utf8' })
  if (r.status !== 0) throw new Error('openssl failed')
  return { keyPem: fs.readFileSync(key, 'utf8'), certPem: fs.readFileSync(cert, 'utf8') }
}
const { keyPem: CERT_KEY, certPem: CERT_PEM } = makeCert()
function signBody(raw) { const s = crypto.createSign('RSA-SHA256'); s.update(raw, 'utf8'); return s.sign(CERT_KEY, 'base64') }

// Local stub for the CommandCode chat/completions endpoint used by AddReminderIntent.
const stubCalls = []
const stubServer = http.createServer((req, res) => {
  let raw = ''
  req.on('data', (c) => { raw += c })
  req.on('end', () => {
    let body = null
    try { body = raw ? JSON.parse(raw) : null } catch { /* ignore */ }
    stubCalls.push({ method: req.method, url: req.url, body })
    const send = (status, obj) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)) }
    if (req.method === 'POST' && req.url === '/chat/completions') {
      const messages = Array.isArray(body?.messages) ? body.messages : []
      const toolMsgs = messages.filter((m) => m.role === 'tool')
      if (toolMsgs.length) return send(200, { choices: [{ message: { role: 'assistant', content: 'Reminder set.' } }] })
      const pastLocal = pastLocalKolkata()
      return send(200, { choices: [{ message: { role: 'assistant', content: '', tool_calls: [{ id: 'call_past', type: 'function', function: { name: 'add_reminder', arguments: JSON.stringify({ text: 'Scheduled check', date_local: pastLocal, rm: '0' }) } }] } }] })
    }
    send(404, {})
  })
})
function pastLocalKolkata() {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(Date.now() - 120000))
  const get = (t) => parts.find((p) => p.type === t)?.value || ''
  return `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}`
}

let base = '', STUB_BASE = ''
let bot = null
let reqSeq = 0
function envelope(request, opts = {}) {
  const scopes = opts.scopes === undefined ? { [SCOPE]: { status: 'GRANTED' } } : opts.scopes
  const type = request.type
  const out = {
    version: '1.0',
    context: { System: {
      application: { applicationId: SKILL_ID },
      user: { userId: USER_ID, accessToken: 'tok', permissions: { consentToken: 'ct', scopes } },
      apiEndpoint: opts.apiEndpoint || STUB_BASE,
      apiAccessToken: 'test-api-token',
    } },
    request: { requestId: 'req-' + (++reqSeq), timestamp: new Date().toISOString(), locale: 'en-IN', ...request },
  }
  if (type === 'LaunchRequest' || type === 'IntentRequest' || type === 'SessionEndedRequest') out.session = { new: true, sessionId: 'sess-' + reqSeq, attributes: {} }
  return out
}
function intentReq(name, slots = {}) {
  const s = {}
  for (const [k, v] of Object.entries(slots)) s[k] = { name: k, value: v }
  return { type: 'IntentRequest', intent: { name, slots: s } }
}
async function alexaPost(env) {
  const raw = JSON.stringify(env)
  const r = await fetch(base + '/api/alexa', { method: 'POST', headers: { 'content-type': 'application/json', signaturecertchainurl: 'https://s3.amazonaws.com/echo.api/test.pem', 'signature-256': signBody(raw) }, body: raw })
  return { status: r.status, body: await r.json().catch(() => null) }
}
const api = async (p, opt) => { const r = await fetch(base + p, opt); return r.json().catch(() => null) }
const jsonOpt = (method, obj) => ({ method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(obj) })

;(async () => {
  await new Promise((resolve) => stubServer.listen(0, '127.0.0.1', resolve))
  STUB_BASE = 'http://127.0.0.1:' + stubServer.address().port
  const htmlPath = H.tmp('alexa-sync-shell.html')
  fs.mkdirSync(path.dirname(htmlPath), { recursive: true })
  fs.writeFileSync(htmlPath, H.targetHtml({ hook: true }))
  bot = spawn(process.env.HOME + '/.bun/bin/bun', ['--smol', 'run', 'src/index.ts'], {
    cwd: SERVER_DIR,
    env: {
      ...process.env, PORT: '0', HOST: '127.0.0.1', MONGODB_URI: `mongodb://127.0.0.1:27017/${DB_NAME}`, OFFIDIA_HTML_PATH: htmlPath,
      FIREBASE_PROJECT_ID: '', ALLOWED_EMAILS: '', OFFIDIA_DEMO_MODE: '0', R2_ACCESS_KEY_ID: '',
      FCM_SERVICE_ACCOUNT_PATH: '/nonexistent/offidia/firebase-service-account.json',
      NODE_ENV: 'test', ALEXA_SKILL_ID: SKILL_ID, ALEXA_TEST_CERT_PEM_B64: Buffer.from(CERT_PEM).toString('base64'),
      ALEXA_CC_BASE: STUB_BASE, OFFIDIA_CC_KEY: 'test-key', OFFIDIA_SECRET_KEY: '', ALEXA_CLIENT_ID: '', ALEXA_CLIENT_SECRET: '',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  base = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('server start timeout')), 20000)
    let out = ''
    bot.stdout.on('data', (d) => { out += d; const m = out.match(/OFFIDIA_READY (\d+)/); if (m) { clearTimeout(timer); resolve('http://127.0.0.1:' + m[1]) } })
    bot.stderr.on('data', (d) => process.stderr.write('[server] ' + d))
    bot.on('exit', (c) => { clearTimeout(timer); reject(new Error('server exited ' + c)) })
  })

  const browser = await H.chromium.launch()
  const ctx = await browser.newContext({ viewport: { width: 1300, height: 900 } })
  await ctx.addInitScript(H.noPicker)
  const page = await ctx.newPage(); page.setDefaultTimeout(15000)
  const errs = H.watchErrors(page, { ignore: /ERR_NAME_NOT_RESOLVED|ERR_INTERNET_DISCONNECTED|ERR_FILE_NOT_FOUND|favicon/ })
  const x = (s) => page.evaluate((args) => window.__x(args.s), { s })
  const doc = () => page.evaluate(() => window.offidia.doc())
  const status = () => page.evaluate(() => window.offidia.status())
  await page.goto(base + '/')
  await page.waitForFunction(() => !!window.offidia && !!window.__x)
  ok(await until(async () => (await status()).mongo && !!(await x('!!S.doc'))), 'client: mongo connected')
  ok(await until(async () => (((await doc()).pages || []).length >= 1)), 'client: initial blank notebook loaded')
  const docId = (await doc()).docId
  const homeId = (await doc()).home || (await doc()).pages[0].id

  // link the Alexa user to this notebook via a pair code
  const pair = await api('/api/alexa/pair-code', jsonOpt('POST', { docId }))
  ok(pair && /^\d{6}$/.test(String(pair.code || '')), 'pair: code generated for client notebook')
  const codeWords = String(pair.code).split('').map((d) => ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'][Number(d)]).join(' ')
  const linked = await alexaPost(envelope(intentReq('LinkAccountIntent', { code: codeWords })))
  eq('pair: linked via signed intent', linked.status, 200)

  // ---- 1. server-created note appears live in the open client (SSE rev -> poll -> reload) ----
  const n1 = await alexaPost(envelope(intentReq('CaptureNoteIntent', { text: 'from alexa live' })))
  eq('note1: webhook 200', n1.status, 200)
  ok(await until(async () => (((await doc()).pages || []).some((p) => p.title === 'from alexa live'))), 'note1: server-created page appears live in open client')
  ok(await until(async () => !(await status()).dirty), 'note1: client clean after reload')

  // ---- 2. dirty client edits the home page; server adds a second page; dirty client save must not delete it ----
  await x(`(async () => { await window.offidia.setMode('edit'); const p = pageById('${homeId}'); if (p) { p.blocks.unshift({ id: 'b-local-dirty', type: 'p', html: 'LOCAL-DIRTY-MARK' }); touched() } return true })()`)
  ok(await until(async () => (await status()).dirty), 'dirty: local edit marks client dirty')
  const n2 = await alexaPost(envelope(intentReq('CaptureNoteIntent', { text: 'second from alexa' })))
  eq('note2: webhook 200', n2.status, 200)
  await sleep(900) // let SSE rev arrive while client is dirty (reload deferred)
  await x('flush()')
  ok(await until(async () => !(await status()).dirty), 'dirty: client clean after flush')
  const serverDoc = await api('/api/docs/' + encodeURIComponent(docId))
  const srvTitles = (serverDoc.doc.pages || []).map((p) => p.title)
  ok(srvTitles.includes('from alexa live') && srvTitles.includes('second from alexa'), 'dirty save: server-added pages survive client flush', srvTitles)
  ok(JSON.stringify(serverDoc.doc).includes('LOCAL-DIRTY-MARK'), 'dirty save: local edit reached server after flush')
  // now clean: a new server change triggers reload and the client adopts every server page
  const n3 = await alexaPost(envelope(intentReq('CaptureNoteIntent', { text: 'third from alexa' })))
  eq('note3: webhook 200', n3.status, 200)
  ok(await until(async () => { const t = ((await doc()).pages || []).map((p) => p.title); return t.includes('second from alexa') && t.includes('third from alexa') }), 'clean reload: client adopts all server pages')

  // ---- 3. Alexa reminder todo + YesIntent Done ticks checked live in the open client ----
  const rem = await alexaPost(envelope(intentReq('AddReminderIntent', { query: 'remind me to drink water' }), { scopes: {} }))
  eq('reminder: webhook 200', rem.status, 200)
  ok(await until(async () => {
    const pages = (await doc()).pages || []
    const inbox = pages.find((p) => p.title === 'Alexa Inbox')
    return !!inbox && inbox.blocks.some((b) => b.type === 'todo' && b.remind && b.remind.txt === 'Scheduled check' && b.checked !== true && b.checked !== 1 && b.checked !== 0)
  }), 'reminder: Alexa Inbox todo appears live unchecked in open client', ((await doc()).pages || []).map((p) => p.title))
  const yes = await alexaPost(envelope(intentReq('AMAZON.YesIntent')))
  eq('done: YesIntent 200', yes.status, 200)
  ok(await until(async () => {
    const pages = (await doc()).pages || []
    const inbox = pages.find((p) => p.title === 'Alexa Inbox')
    const b = inbox && inbox.blocks.find((q) => q.type === 'todo' && q.remind && q.remind.txt === 'Scheduled check')
    return !!b && b.checked === true
  }), 'done: todo checked live in open client after YesIntent')
  ok(await until(async () => {
    const d = await api('/api/docs/' + encodeURIComponent(docId))
    const inbox = (d.doc.pages || []).find((p) => p.title === 'Alexa Inbox')
    const b = inbox && inbox.blocks.find((q) => q.type === 'todo' && q.remind && q.remind.txt === 'Scheduled check')
    return !!b && b.checked === true
  }), 'done: todo checked persisted on server')
  const prefs = await api('/api/prefs/' + encodeURIComponent(docId))
  ok(prefs && prefs.data && Object.keys(prefs.data['offidia:remind-seen:' + docId] || {}).some((k) => k.endsWith('|todo')), 'done: prefs seen written in jsAcked format')
  ok(!errs.length, 'client: no console errors', errs.slice(0, 3))
  await browser.close()
  console.log('alexa client sync tests complete')
})().catch((e) => { ok('exception: ' + (e && e.stack || e), false) }).finally(async () => {
  try { if (bot) bot.kill('SIGTERM') } catch { /* ignore */ }
  try { await H.closeAll() } catch { /* ignore */ }
  try { stubServer.close() } catch { /* ignore */ }
  await sleep(400)
  try { spawnSync(process.env.HOME + '/.bun/bin/bun', ['run', 'src/drop.ts'], { cwd: SERVER_DIR, env: { ...process.env, MONGODB_URI: `mongodb://127.0.0.1:27017/${DB_NAME}`, OFFIDIA_CONFIRM_DROP: DB_NAME }, stdio: 'ignore' }) } catch { /* ignore */ }
  process.exit(H.fails && H.fails() ? 1 : 0)
})
