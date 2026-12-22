// Device app inventory routes (server/src/index.ts): loopback no-auth PUT/GET/DELETE + validation.
const H = require('./lib/harness'), { ok, eq } = H
const fs = require('node:fs'), { spawn, spawnSync } = require('node:child_process'), path = require('node:path')
const SERVER_DIR = path.join(H.ROOT, 'server')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const dbName = 'offidia_apps_' + process.pid
const htmlPath = H.tmp('apps-shell.html')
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
  ok(!!r.base, 'device apps: server starts (loopback)')
  if (r.base) {
    const bad = await api(r.base, '/api/device/apps', json('PUT', { deviceId: 'bad id!', apps: [] }))
    eq('apps: bad deviceId 400', bad.status, 400)
    const put = await api(r.base, '/api/device/apps', json('PUT', { deviceId: 'd1', name: 'Pixel', platform: 'android', apps: [
      { pkg: 'com.blinkit.app', label: 'Blinkit' },
      { pkg: 'com.blinkit.app', label: 'Dup' },
      { pkg: 'bad pkg!', label: 'Bad' },
      { pkg: 'com.bigbasket.app', label: 'BigBasket' },
    ] }))
    eq('apps: PUT 200', put.status, 200)
    eq('apps: PUT filtered count 2', put.body && put.body.count, 2)
    const get = await api(r.base, '/api/device/apps')
    eq('apps: GET 200', get.status, 200)
    const d = get.body && get.body.devices && get.body.devices.find((x) => x.deviceId === 'd1')
    ok(d && d.name === 'Pixel' && d.apps.length === 2 && d.apps[0].pkg === 'com.blinkit.app', 'apps: GET returns stored device', d)
    const put2 = await api(r.base, '/api/device/apps', json('PUT', { deviceId: 'd2', name: 'Second', apps: [{ pkg: 'com.amazon.mShop.android.shopping', label: 'Amazon' }] }))
    eq('apps: second device PUT 200', put2.status, 200)
    const get2 = await api(r.base, '/api/device/apps')
    eq('apps: GET lists two devices', (get2.body && get2.body.devices || []).length, 2)
    const del = await api(r.base, '/api/device/apps/d1', json('DELETE', {}))
    eq('apps: DELETE 200', del.status, 200)
    const get3 = await api(r.base, '/api/device/apps')
    eq('apps: GET after delete one device', (get3.body && get3.body.devices || []).length, 1)
  }
})().catch((e) => { H.bump('exception: ' + (e && e.stack || e)) }).finally(async () => {
  try { bot.kill('SIGTERM') } catch { /* ignore */ }
  await sleep(400)
  try { spawnSync(process.env.HOME + '/.bun/bin/bun', ['run', 'src/drop.ts'], { cwd: SERVER_DIR, env: { ...process.env, MONGODB_URI: `mongodb://127.0.0.1:27017/${dbName}`, OFFIDIA_CONFIRM_DROP: dbName }, stdio: 'ignore' }) } catch { /* ignore */ }
  await H.closeAll()
  process.exit(H.fails() ? 1 : 0)
})
