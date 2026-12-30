// Alexa webhook integration tests (server/src/alexa.ts + al's store/tools/verify):
// loopback server + temp Mongo + local stub for CommandCode chat/completions, Reminders API, Skill Messaging.
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), crypto = require('node:crypto')
const http = require('node:http')
const { spawn, spawnSync } = require('node:child_process')

let pass = 0, fail = 0
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('ok   ' + name) }
  else { fail++; console.log('FAIL ' + name + (extra === undefined ? '' : ' — ' + JSON.stringify(extra))) }
}
function eq(name, got, want) { ok(name, got === want, { got, want }) }

const SERVER_DIR = path.join(__dirname, '..', 'server')
const SKILL_ID = 'amzn1.ask.skill.test-skill'
const USER_ID = 'amzn1.ask.account.testuser'
const SCOPE = 'alexa::alerts:reminders:skill:readwrite'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'offidia-alexa-test-'))
const dbName = 'offidia_alexa_' + process.pid
const htmlPath = path.join(tmpDir, 'shell.html')
fs.writeFileSync(htmlPath, '<html><body>alexa test shell</body></html>')

// ---- throwaway Alexa leaf cert (SAN echo.api.amazon.com) ----
function makeCert() {
  const key = path.join(tmpDir, 'k.pem'), cert = path.join(tmpDir, 'c.pem')
  const r = spawnSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', cert, '-days', '2', '-subj', '/CN=echo.api.amazon.com', '-addext', 'subjectAltName=DNS:echo.api.amazon.com'], { encoding: 'utf8' })
  if (r.status !== 0) throw new Error('openssl failed: ' + (r.stderr || r.stdout))
  return { keyPem: fs.readFileSync(key, 'utf8'), certPem: fs.readFileSync(cert, 'utf8') }
}
const { keyPem: CERT_KEY, certPem: CERT_PEM } = makeCert()
function signBody(raw) { const s = crypto.createSign('RSA-SHA256'); s.update(raw, 'utf8'); return s.sign(CERT_KEY, 'base64') }

const kolkataDate = (offsetDays = 0) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(Date.now() + offsetDays * 86400000))
const tomorrow = kolkataDate(1)

// ---- local stub: CommandCode + Alexa Reminders API ----
const stub = { calls: [], reminders: new Map(), tokenSeq: 0 }
const stubServer = http.createServer((req, res) => {
  let raw = ''
  req.on('data', (c) => { raw += c })
  req.on('end', () => {
    let body = null
    try { body = raw ? JSON.parse(raw) : null } catch { body = raw }
    stub.calls.push({ method: req.method, url: req.url, body })
    const send = (status, obj) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj ?? {})) }
    if (req.method === 'POST' && req.url === '/chat/completions') {
      const messages = Array.isArray(body?.messages) ? body.messages : []
      const userMsg = String(messages.find((m) => m.role === 'user')?.content || '')
      const toolMsgs = messages.filter((m) => m.role === 'tool')
      if (toolMsgs.length) {
        const last = String(toolMsgs[toolMsgs.length - 1].content || '')
        if (/"date_local"/.test(last)) {
          return send(200, { choices: [{ message: { role: 'assistant', content: /T20:00/.test(last) ? 'Reminder set for tomorrow at 8 PM.' : 'Reminder set for tomorrow at 9 AM.' } }] })
        }
        if (/"page_id"/.test(last)) return send(200, { choices: [{ message: { role: 'assistant', content: 'Saved your note.' } }] })
        return send(200, { choices: [{ message: { role: 'assistant', content: 'Done.' } }] })
      }
      if (/drink water/i.test(userMsg)) {
        return send(200, { choices: [{ message: { role: 'assistant', content: '', tool_calls: [{ id: 'call_dw', type: 'function', function: { name: 'add_reminder', arguments: JSON.stringify({ text: 'Drink water', date_local: tomorrow + 'T09:00', rm: '0' }) } }] } }] })
      }
      if (/take medicine/i.test(userMsg)) {
        return send(200, { choices: [{ message: { role: 'assistant', content: '', tool_calls: [{ id: 'call_tm', type: 'function', function: { name: 'add_reminder', arguments: JSON.stringify({ text: 'Take medicine', date_local: tomorrow + 'T20:00', rm: '0' }) } }] } }] })
      }
      if (/buy eggs/i.test(userMsg)) {
        return send(200, { choices: [{ message: { role: 'assistant', content: '', tool_calls: [{ id: 'call_be', type: 'function', function: { name: 'add_note', arguments: JSON.stringify({ text: 'buy eggs' }) } }] } }] })
      }
      return send(200, { choices: [{ message: { role: 'assistant', content: 'I am not sure how to help with that.' } }] })
    }
    if (req.url === '/v1/alerts/reminders' && req.method === 'POST') {
      stub.tokenSeq += 1
      const alertToken = 'alert.token.test.' + stub.tokenSeq
      stub.reminders.set(alertToken, {
        alertToken, status: 'ON', trigger: body?.trigger, alertInfo: body?.alertInfo,
        pushNotification: body?.pushNotification || { status: 'ENABLED' },
      })
      return send(201, { alertToken, status: 'ON', createdTime: new Date().toISOString(), updatedTime: new Date().toISOString(), version: '1' })
    }
    const m = /^\/v1\/alerts\/reminders\/([^/]+)$/.exec(req.url)
    if (m) {
      const token = decodeURIComponent(m[1])
      const cur = stub.reminders.get(token) || { alertToken: token, status: 'ON', trigger: { type: 'SCHEDULED_ABSOLUTE', timeZoneId: 'Asia/Kolkata', scheduledTime: new Date().toISOString() }, alertInfo: { title: 'x', spokenInfo: { content: [{ locale: 'en-IN', text: 'x' }] } } }
      if (req.method === 'GET') return send(200, cur)
      if (req.method === 'PUT') {
        const next = { ...cur, trigger: body?.trigger || cur.trigger, alertInfo: body?.alertInfo || cur.alertInfo, pushNotification: body?.pushNotification || cur.pushNotification }
        stub.reminders.set(token, next)
        return send(200, { alertToken: token, status: next.status })
      }
      if (req.method === 'DELETE') { stub.reminders.delete(token); return send(200, {}) }
    }
    const sm = /^\/v1\/skillmessages\/users\/([^/]+)$/.exec(req.url)
    if (sm && req.method === 'POST') return send(202, {})
    return send(404, { code: 'NOT_FOUND', message: 'stub: ' + req.method + ' ' + req.url })
  })
})

// ---- spawned Offidia server ----
const bots = []
function spawnServer(extraEnv, db) {
  const bot = spawn(process.env.HOME + '/.bun/bin/bun', ['--smol', 'run', 'src/index.ts'], {
    cwd: SERVER_DIR,
    env: {
      ...process.env, PORT: '0', HOST: '127.0.0.1', MONGODB_URI: `mongodb://127.0.0.1:27017/${db}`,
      OFFIDIA_HTML_PATH: htmlPath, FIREBASE_PROJECT_ID: '', ALLOWED_EMAILS: '', OFFIDIA_DEMO_MODE: '0',
      FCM_SERVICE_ACCOUNT_PATH: '/nonexistent/offidia/firebase-service-account.json', FCM_PROJECT_ID: '',
      NODE_ENV: 'test', ALEXA_SKILL_ID: SKILL_ID,
      ALEXA_TEST_CERT_PEM_B64: Buffer.from(CERT_PEM).toString('base64'),
      ...extraEnv,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  bots.push(bot)
  const ready = new Promise((resolve) => {
    const timer = setTimeout(() => resolve({ exited: null }), 20000)
    let out = ''
    bot.stdout.on('data', (d) => { out += d; const m = out.match(/OFFIDIA_READY (\d+)/); if (m) { clearTimeout(timer); resolve({ base: 'http://127.0.0.1:' + m[1] }) } })
    bot.stderr.on('data', (d) => process.stderr.write('[server] ' + d))
    bot.once('exit', (code) => { clearTimeout(timer); resolve({ exited: code }) })
  })
  return { bot, ready }
}
async function api(base, p, opt) {
  const r = await fetch(base + p, opt)
  return { status: r.status, body: await r.json().catch(() => null) }
}
const jsonOpt = (method, obj) => ({ method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(obj) })

let reqSeq = 0
let STUB_BASE = ''
function envelope(request, opts = {}) {
  const scopes = opts.scopes === undefined ? { [SCOPE]: { status: 'GRANTED' } } : opts.scopes
  const type = request.type
  const out = {
    version: '1.0',
    context: {
      System: {
        application: { applicationId: SKILL_ID },
        user: { userId: opts.userId || USER_ID, accessToken: 'test-access-token', permissions: { consentToken: 'test-consent', scopes } },
        apiEndpoint: opts.apiEndpoint || STUB_BASE,
        apiAccessToken: opts.apiToken === undefined ? 'test-api-token' : opts.apiToken,
      },
    },
    request: { requestId: 'req-' + (++reqSeq), timestamp: new Date().toISOString(), locale: 'en-IN', ...request },
  }
  if (type === 'LaunchRequest' || type === 'IntentRequest' || type === 'SessionEndedRequest') {
    out.session = { new: true, sessionId: 'sess-' + reqSeq, attributes: {} }
  }
  return out
}
function intentReq(name, slots = {}) {
  const s = {}
  for (const [k, v] of Object.entries(slots)) s[k] = { name: k, value: v }
  return { type: 'IntentRequest', intent: { name, slots: s } }
}
async function alexaPost(base, env, opts = {}) {
  const raw = JSON.stringify(env)
  const headers = {
    'content-type': 'application/json',
    signaturecertchainurl: 'https://s3.amazonaws.com/echo.api/test-chain.pem',
    'signature-256': opts.badSig ? Buffer.from('bad').toString('base64') : signBody(raw),
  }
  const r = await fetch(base + '/api/alexa', { method: 'POST', headers, body: opts.tamper ? raw.replace(SKILL_ID, 'amzn1.ask.skill.tampered') : raw })
  const body = await r.json().catch(() => null)
  return { status: r.status, body, speech: body?.response?.outputSpeech?.text || '', directives: body?.response?.directives || [], response: body?.response || {} }
}
const digitsToWords = (code) => String(code).split('').map((d) => ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'][Number(d)]).join(' ')

;(async () => {
  await new Promise((resolve) => stubServer.listen(0, '127.0.0.1', resolve))
  STUB_BASE = 'http://127.0.0.1:' + stubServer.address().port
  const srv = spawnServer({ ALEXA_CC_BASE: STUB_BASE, OFFIDIA_CC_KEY: 'test-key', OFFIDIA_SECRET_KEY: '', ALEXA_CLIENT_ID: '', ALEXA_CLIENT_SECRET: '' }, dbName)
  const r = await srv.ready
  ok('alexa test: server starts', !!r.base)
  if (!r.base) throw new Error('server did not start')
  const base = r.base

  // ---- unsigned / tampered requests rejected ----
  const unsigned = await fetch(base + '/api/alexa', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
  ok('unsigned webhook rejected 4xx', unsigned.status === 400 || unsigned.status === 401, unsigned.status)
  const tampered = await alexaPost(base, envelope({ type: 'SessionEndedRequest' }), { tamper: true })
  ok('tampered signed body rejected 401', tampered.status === 401, tampered.status)
  const badSig = await alexaPost(base, envelope({ type: 'SessionEndedRequest' }), { badSig: true })
  eq('bad signature rejected 401', badSig.status, 401)

  // ---- seed notebook + pair code ----
  const nowIso = new Date().toISOString()
  const imp = await api(base, '/api/docs/test-doc/import', jsonOpt('POST', { doc: {
    format: 'offidia/notes', version: 1, docId: 'test-doc', title: 'Test Notebook', home: 'p-home', modified: nowIso,
    pages: [{ id: 'p-home', title: 'Home', icon: '', parent: null, created: nowIso, blocks: [{ id: 'b-blank', type: 'p', html: '' }] }],
  } }))
  eq('import fixture notebook 200', imp.status, 200)
  const link0 = await api(base, '/api/alexa/link')
  eq('link status initially unlinked', link0.body && link0.body.linked, false)
  const pair = await api(base, '/api/alexa/pair-code', jsonOpt('POST', { docId: 'test-doc' }))
  eq('pair-code 200', pair.status, 200)
  ok('pair-code returns 6 digits', /^\d{6}$/.test(String(pair.body && pair.body.code || '')), pair.body)
  eq('pair-code docTitle', pair.body && pair.body.docTitle, 'Test Notebook')

  // unlinked launch asks for linking first
  const unlinkedLaunch = await alexaPost(base, envelope({ type: 'LaunchRequest' }))
  ok('unlinked launch asks to link', /link your Offidia account/i.test(unlinkedLaunch.speech), unlinkedLaunch.speech)

  // ---- voice link with spoken digit words ----
  const linkRes = await alexaPost(base, envelope(intentReq('LinkAccountIntent', { code: digitsToWords(pair.body.code) })))
  eq('LinkAccountIntent 200', linkRes.status, 200)
  ok('LinkAccountIntent speaks linked', /Linked to your Offidia notebook/i.test(linkRes.speech), linkRes.speech)
  const link1 = await api(base, '/api/alexa/link')
  eq('link status linked after code', link1.body && link1.body.linked, true)
  eq('link status docTitle', link1.body && link1.body.docTitle, 'Test Notebook')
  const codeReuse = await alexaPost(base, envelope(intentReq('LinkAccountIntent', { code: digitsToWords(pair.body.code) }), { userId: 'amzn1.ask.account.other' }))
  ok('pair code is single-use', /didn't work/i.test(codeReuse.speech), codeReuse.speech)

  // ---- CaptureNoteIntent ----
  const docBefore = await api(base, '/api/docs/test-doc')
  const cap = await alexaPost(base, envelope(intentReq('CaptureNoteIntent', { text: 'buy milk' })))
  ok('CaptureNoteIntent saved', /Saved your note/i.test(cap.speech), cap.speech)
  const docAfterCap = await api(base, '/api/docs/test-doc')
  const notePage = (docAfterCap.body.doc.pages || []).find((p) => p.title === 'buy milk')
  ok('note page created with paragraph', !!notePage && Array.isArray(notePage.blocks) && notePage.blocks.some((b) => b.type === 'p' && /buy milk/.test(b.html)), notePage)
  ok('doc rev incremented after note', docAfterCap.body.rev > docBefore.body.rev, [docBefore.body.rev, docAfterCap.body.rev])

  // ---- AskOffidiaIntent via AI ("buy eggs" -> add_note) ----
  const ask = await alexaPost(base, envelope(intentReq('AskOffidiaIntent', { query: 'buy eggs' })))
  ok('AskOffidiaIntent AI reply', /Saved your note/i.test(ask.speech), ask.speech)
  const docEggs = await api(base, '/api/docs/test-doc')
  ok('AI-created note exists', (docEggs.body.doc.pages || []).some((p) => p.title === 'buy eggs'), null)

  // ---- AddReminderIntent: Offidia todo + Alexa Reminder created ----
  stub.calls.length = 0
  const rem1 = await alexaPost(base, envelope(intentReq('AddReminderIntent', { query: 'take medicine tomorrow at 8 PM' })))
  ok('AddReminderIntent speech', /Reminder set for tomorrow at 8 PM/i.test(rem1.speech), rem1.speech)
  const remPost = stub.calls.find((c) => c.method === 'POST' && c.url === '/v1/alerts/reminders')
  ok('Reminders API POST captured', !!remPost, stub.calls.map((c) => c.method + ' ' + c.url))
  const expected20 = new Date(tomorrow + 'T20:00:00+05:30').getTime()
  eq('Alexa reminder triggers absolute time with timeZoneId', remPost && remPost.body.trigger.type, 'SCHEDULED_ABSOLUTE')
  eq('Alexa reminder scheduledTime absolute instant', remPost && new Date(remPost.body.trigger.scheduledTime).getTime(), expected20)
  eq('Alexa reminder timeZoneId', remPost && remPost.body.trigger.timeZoneId, 'Asia/Kolkata')
  ok('Alexa reminder spokenInfo custom text', /Take medicine/.test(String(remPost && remPost.body.alertInfo.spokenInfo.content[0].text)) && /Alexa, ask Offidia notes yes/.test(String(remPost && remPost.body.alertInfo?.spokenInfo?.content?.[0]?.text)), remPost && remPost.body.alertInfo)
  eq('Alexa reminder locale', remPost && remPost.body.alertInfo.spokenInfo.content[0].locale, 'en-IN')
  const docAfterRem = await api(base, '/api/docs/test-doc')
  const inbox = (docAfterRem.body.doc.pages || []).find((p) => p.title === 'Alexa Inbox')
  ok('Alexa Inbox page created', !!inbox, null)
  const todo1 = inbox && inbox.blocks.find((b) => b.type === 'todo' && b.remind && b.remind.txt === 'Take medicine')
  ok('todo block with remind created', !!todo1 && todo1.remind.date === tomorrow + 'T20:00' && todo1.remind.rm === '0', todo1)
  ok('todo not checked initially', !!todo1 && todo1.checked !== true, todo1)

  // ---- ReminderStarted event -> pending confirm -> Launch asks question -> Yes marks done ----
  const started = await alexaPost(base, envelope({ type: 'Reminders.ReminderStarted', body: { alertToken: 'alert.token.test.1' } }))
  eq('ReminderStarted acked 200', started.status, 200)
  const launch = await alexaPost(base, envelope({ type: 'LaunchRequest' }))
  ok('Launch asks pending confirmation', /Take medicine\. Have you completed it\?/i.test(launch.speech), launch.speech)
  eq('Launch keeps session open', launch.response.shouldEndSession, false)
  ok('Launch includes reprompt', !!launch.response.reprompt?.outputSpeech?.text, launch.response.reprompt)
  const yes = await alexaPost(base, envelope(intentReq('AMAZON.YesIntent')))
  ok('YesIntent marks done', /Marked Take medicine as completed in Offidia/i.test(yes.speech), yes.speech)
  const docDone = await api(base, '/api/docs/test-doc')
  const todo1Done = (docDone.body.doc.pages || []).find((p) => p.title === 'Alexa Inbox')?.blocks.find((b) => b.id === todo1.id)
  eq('todo block checked true after Yes', todo1Done && todo1Done.checked, true)
  const prefs1 = await api(base, '/api/prefs/test-doc')
  const seen1 = prefs1.body.data['offidia:remind-seen:test-doc'] || {}
  const key1 = `${todo1.id}|${tomorrow}T20:00|0|todo`
  eq('prefs seen has todo key', seen1[key1], 'a')
  eq('prefs seen has base key (Android jsAcked)', seen1[`${todo1.id}|${tomorrow}T20:00|0`], 'a')

  // ---- second reminder: snooze ----
  stub.calls.length = 0
  const rem2 = await alexaPost(base, envelope(intentReq('AddReminderIntent', { query: 'remind me to drink water tomorrow at 9 am' })))
  ok('second reminder speech', /Reminder set for tomorrow at 9 AM/i.test(rem2.speech), rem2.speech)
  const doc2 = await api(base, '/api/docs/test-doc')
  const inbox2 = (doc2.body.doc.pages || []).find((p) => p.title === 'Alexa Inbox')
  const todo2 = inbox2.blocks.find((b) => b.type === 'todo' && b.remind && b.remind.txt === 'Drink water')
  ok('second todo block exists', !!todo2, null)
  await alexaPost(base, envelope({ type: 'Reminders.ReminderStarted', body: { alertToken: 'alert.token.test.2' } }))
  stub.calls.length = 0
  const snooze = await alexaPost(base, envelope(intentReq('SnoozeReminderIntent', { minutes: '10' })))
  ok('SnoozeIntent speech', /Snoozed for 10 minutes/i.test(snooze.speech), snooze.speech)
  const pref2 = await api(base, '/api/prefs/test-doc')
  const sn2 = pref2.body.data['offidia:remind-snooze:test-doc'] || {}
  const base2 = `${todo2.id}|${tomorrow}T09:00|0`
  ok('prefs snooze set in future', typeof sn2[base2] === 'number' && sn2[base2] > Date.now(), sn2)
  const putCall = stub.calls.find((c) => c.method === 'PUT' && c.url === '/v1/alerts/reminders/alert.token.test.2')
  ok('Alexa reminder rescheduled via PUT', !!putCall && Math.abs(new Date(putCall.body.trigger.scheduledTime).getTime() - (Date.now() + 600000)) < 30000, putCall && putCall.body.trigger)

  // ---- out-of-order ReminderStatusChanged: stale ignored, fresh applied ----
  const staleTs = new Date(Date.now() - 60000).toISOString()
  const stale = await alexaPost(base, envelope({ type: 'Reminders.ReminderStatusChanged', timestamp: staleTs, body: { alertToken: 'alert.token.test.2', status: 'COMPLETED' } }))
  eq('stale status event acked', stale.status, 200)
  const docStale = await api(base, '/api/docs/test-doc')
  const todo2Stale = (docStale.body.doc.pages || []).find((p) => p.title === 'Alexa Inbox')?.blocks.find((b) => b.id === todo2.id)
  ok('stale COMPLETED ignored (todo still unchecked)', todo2Stale && todo2Stale.checked !== true, todo2Stale)
  const freshTs = new Date(Date.now() + 2000).toISOString()
  const fresh = await alexaPost(base, envelope({ type: 'Reminders.ReminderStatusChanged', timestamp: freshTs, body: { alertToken: 'alert.token.test.2', status: 'COMPLETED' } }))
  eq('fresh status event acked', fresh.status, 200)
  const docFresh = await api(base, '/api/docs/test-doc')
  const todo2Fresh = (docFresh.body.doc.pages || []).find((p) => p.title === 'Alexa Inbox')?.blocks.find((b) => b.id === todo2.id)
  eq('fresh COMPLETED marks todo checked', todo2Fresh && todo2Fresh.checked, true)

  // ---- voice permission consent round-trip (no scope granted) ----
  stub.calls.length = 0
  const unGranted = await alexaPost(base, envelope(intentReq('AddReminderIntent', { query: 'take medicine tomorrow at 8 PM' }), { scopes: {} }))
  const dir = unGranted.directives[0]
  eq('consent directive type', dir && dir.type, 'Connections.SendRequest')
  eq('consent directive name', dir && dir.name, 'AskFor')
  eq('consent directive payload type', dir && dir.payload?.['@type'], 'AskForPermissionsConsentRequest')
  eq('consent scope value', dir && dir.payload?.permissionScopes?.[0]?.permissionScope, SCOPE)
  eq('consent level account', dir && dir.payload?.permissionScopes?.[0]?.consentLevel, 'ACCOUNT')
  ok('consent response has no outputSpeech', !unGranted.response.outputSpeech, unGranted.response)
  const consent = await alexaPost(base, envelope({
    type: 'Connections.Response', name: 'AskFor', status: { code: 'SUCCESS' }, token: 'remind-consent',
    payload: { permissionScopes: [{ permissionScope: SCOPE, consentLevel: 'ACCOUNT', status: 'ACCEPTED' }] },
  }))
  ok('Connections.Response ACCEPTED creates reminder', /Alexa will remind you/i.test(consent.speech), consent.speech)
  const consentPost = stub.calls.find((c) => c.method === 'POST' && c.url === '/v1/alerts/reminders')
  ok('Alexa reminder created after consent', !!consentPost, stub.calls.map((c) => c.method + ' ' + c.url))

  // ---- Messaging.MessageReceived delete (no System.application in payload) ----
  stub.calls.length = 0
  const msgEnv = envelope({ type: 'Messaging.MessageReceived', message: { kind: 'delete', alertToken: 'alert.token.test.2' } })
  delete msgEnv.context.System.application
  const msg = await alexaPost(base, msgEnv)
  eq('Messaging.MessageReceived acked 200', msg.status, 200)
  const delCall = stub.calls.find((c) => c.method === 'DELETE' && c.url === '/v1/alerts/reminders/alert.token.test.2')
  ok('Skill Messaging delete called Reminders DELETE', !!delCall, stub.calls.map((c) => c.method + ' ' + c.url))

  // ---- SessionEndedRequest acked ----
  const ended = await alexaPost(base, envelope({ type: 'SessionEndedRequest' }))
  eq('SessionEndedRequest 200', ended.status, 200)

  // ---- firebase mode: pair-code/link stay authenticated, webhook stays signature-gated ----
  srv.bot.kill('SIGTERM'); await sleep(300)
  const fbDb = dbName + '_fb'
  const fb = spawnServer({ FIREBASE_PROJECT_ID: 'test-project', ALLOWED_EMAILS: 'alice@example.com' }, fbDb)
  const fr = await fb.ready
  ok('firebase mode server starts', !!fr.base, fr)
  if (fr.base) {
    eq('firebase: pair-code without token is 401', (await api(fr.base, '/api/alexa/pair-code', jsonOpt('POST', { docId: 'x' }))).status, 401)
    eq('firebase: link GET without token is 401', (await api(fr.base, '/api/alexa/link')).status, 401)
    eq('firebase: link DELETE without token is 401', (await api(fr.base, '/api/alexa/link', jsonOpt('DELETE', {}))).status, 401)
    const signedUnlinked = await alexaPost(fr.base, envelope({ type: 'LaunchRequest' }))
    eq('firebase: signed webhook bypasses firebase gate (200)', signedUnlinked.status, 200)
    ok('firebase: signed unlinked launch asks to link', /link your Offidia account/i.test(signedUnlinked.speech), signedUnlinked.speech)
  }
  for (const b of bots) { try { b.kill('SIGTERM') } catch { /* ignore */ } }
  await sleep(300)
  for (const db of [dbName, fbDb]) {
    try { spawnSync(process.env.HOME + '/.bun/bin/bun', ['run', 'src/drop.ts'], { cwd: SERVER_DIR, env: { ...process.env, MONGODB_URI: `mongodb://127.0.0.1:27017/${db}`, OFFIDIA_CONFIRM_DROP: db }, stdio: 'ignore' }) } catch { /* ignore */ }
  }
  console.log(`\n${pass} passed, ${fail} failed`)
})().catch((e) => { fail++; console.log('FAIL exception: ' + (e && e.stack || e)) }).finally(async () => {
  for (const b of bots) { try { b.kill('SIGTERM') } catch { /* ignore */ } }
  try { stubServer.close() } catch { /* ignore */ }
  await sleep(300)
  process.exit(fail ? 1 : 0)
})
