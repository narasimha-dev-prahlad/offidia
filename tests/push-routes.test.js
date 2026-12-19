// Push routes (server/src/index.ts FR-16/FR-19): loopback no-auth register/test/delete.
// Service account deliberately absent (nonexistent path) -> test endpoint 503 enabled:false.
// Scheduler extraction is covered by code review only (no Mongo page fixtures here).
const H = require('./lib/harness'), { ok, eq } = H
const fs = require('node:fs'), { spawn, spawnSync } = require('node:child_process'), path = require('node:path')
const SERVER_DIR = path.join(H.ROOT, 'server')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const dbName = 'offidia_push_' + process.pid
const htmlPath = H.tmp('push-shell.html')
fs.mkdirSync(path.dirname(htmlPath), { recursive: true })
fs.writeFileSync(htmlPath, H.targetHtml({ hook: true }))
const bot = spawn(process.env.HOME + '/.bun/bin/bun', ['--smol', 'run', 'src/index.ts'], {
  cwd: SERVER_DIR,
  env: { ...process.env, PORT: '0', HOST: '127.0.0.1', MONGODB_URI: `mongodb://127.0.0.1:27017/${dbName}`, OFFIDIA_HTML_PATH: htmlPath, FIREBASE_PROJECT_ID: '', ALLOWED_EMAILS: '', OFFIDIA_DEMO_MODE: '0', FCM_SERVICE_ACCOUNT_PATH: '/nonexistent/offidia/firebase-service-account.json', FCM_PROJECT_ID: '' },
  stdio: ['ignore', 'pipe', 'pipe'],
})
const ready = new Promise((resolve) => {
  const timer = setTimeout(() => resolve({ exited: null }), 20000)
  let out = ''
  bot.stdout.on('data', (d) => { out += d; const m = out.match(/OFFIDIA_READY (\d+)/); if (m) { clearTimeout(timer); resolve({ base: 'http://127.0.0.1:' + m[1] }) } })
  bot.stderr.on('data', (d) => process.stderr.write('[server] ' + d))
  bot.once('exit', (code) => { clearTimeout(timer); resolve({ exited: code }) })
})
const api = async (base, p, opt) => { const r = await fetch(base + p, opt); return { status: r.status, body: await r.json().catch(() => null) } }
const json = (method, obj) => ({ method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(obj) })

;(async () => {
  const r = await ready
  ok(!!r.base, 'push: server starts (loopback)')
  if (r.base) {
    const token = 'test-token-abcdef123456'
    const put = await api(r.base, '/api/push/register', json('PUT', { token, utcOffsetMin: 330, platform: 'web' }))
    eq('push: PUT register 200', put.status, 200)
    eq('push: register owner local', put.body && put.body.owner, 'local')
    eq('push: register offset kept', put.body && put.body.utcOffsetMin, 330)

    const t1 = await api(r.base, '/api/push/test', json('POST', { token }))
    eq('push: POST test without SA is 503', t1.status, 503)
    eq('push: test disabled enabled false', t1.body && t1.body.enabled, false)
    eq('push: test disabled error exact', t1.body && t1.body.error, 'push disabled: service account not configured')

    const tUnknown = await api(r.base, '/api/push/test', json('POST', { token: 'unknown-token-xyz999' }))
    eq('push: POST test unknown token 404', tUnknown.status, 404)

    const del = await api(r.base, '/api/push/register', json('DELETE', { token }))
    eq('push: DELETE register 200', del.status, 200)
    eq('push: DELETE ok', del.body && del.body.ok, true)

    const t2 = await api(r.base, '/api/push/test', json('POST', { token }))
    eq('push: POST test after delete 404', t2.status, 404)

    const mfest = await fetch(r.base + '/manifest.webmanifest')
    eq('push: manifest 200', mfest.status, 200)
    ok((mfest.headers.get('content-type') || '').includes('json'), 'push: manifest content-type json', mfest.headers.get('content-type'))
    const sw = await fetch(r.base + '/sw.js')
    eq('push: sw.js 200', sw.status, 200)
    eq('push: sw.js no-cache', sw.headers.get('cache-control'), 'no-cache')
    const icon = await fetch(r.base + '/icon-192.png')
    eq('push: icon-192 200', icon.status, 200)

    const rootGz = await fetch(r.base + '/', { headers: { 'accept-encoding': 'gzip' } })
    eq('root: GET / gzip 200', rootGz.status, 200)
    eq('root: content-encoding gzip', rootGz.headers.get('content-encoding'), 'gzip')
    eq('root: vary Accept-Encoding', rootGz.headers.get('vary'), 'Accept-Encoding')
    const etag = rootGz.headers.get('etag')
    ok(!!etag, 'root: etag present', etag)
    const root304 = await fetch(r.base + '/', { headers: { 'if-none-match': etag || '' } })
    eq('root: If-None-Match returns 304', root304.status, 304)
  }
})().catch((e) => { H.bump('exception: ' + (e && e.stack || e)) }).finally(async () => {
  try { bot.kill('SIGTERM') } catch { /* ignore */ }
  await sleep(400)
  try { spawnSync(process.env.HOME + '/.bun/bin/bun', ['run', 'src/drop.ts'], { cwd: SERVER_DIR, env: { ...process.env, MONGODB_URI: `mongodb://127.0.0.1:27017/${dbName}`, OFFIDIA_CONFIRM_DROP: dbName }, stdio: 'ignore' }) } catch { /* ignore */ }
  await H.closeAll()
  process.exit(H.fails() ? 1 : 0)
})
