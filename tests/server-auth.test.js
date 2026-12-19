// Server auth modes (server/src/index.ts): Google allowlist rejects unauthenticated calls,
// loopback accepts, partial Google config refuses to start. There is no demo login mode:
// OFFIDIA_DEMO_MODE is ignored and the server falls back to loopback. Positive Google-token
// path needs a real Firebase sign-in and is covered manually (no test signer in harness).
const H = require('./lib/harness'), { ok, eq } = H
const fs = require('node:fs'), { spawn, spawnSync } = require('node:child_process'), path = require('node:path')
const SERVER_DIR = path.join(H.ROOT, 'server')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
async function until(fn, ms = 15000) { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { if (await fn()) return true } catch { /* retry */ } await sleep(120) } return false }

const bots = [], dbs = []
function spawnServer(extraEnv, suffix) {
  const dbName = 'offidia_auth_' + process.pid + '_' + suffix
  dbs.push(dbName)
  const htmlPath = H.tmp('auth-shell-' + suffix + '.html')
  fs.mkdirSync(path.dirname(htmlPath), { recursive: true })
  fs.writeFileSync(htmlPath, H.targetHtml({ hook: true }))
  const bot = spawn(process.env.HOME + '/.bun/bin/bun', ['--smol', 'run', 'src/index.ts'], {
    cwd: SERVER_DIR,
    env: { ...process.env, PORT: '0', HOST: '127.0.0.1', MONGODB_URI: `mongodb://127.0.0.1:27017/${dbName}`, OFFIDIA_HTML_PATH: htmlPath, FIREBASE_PROJECT_ID: '', ALLOWED_EMAILS: '', ...extraEnv },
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
  const api = async (base, p, opt) => { const r = await fetch(base + p, opt); return { status: r.status, body: await r.json().catch(() => null) } }
  return { bot, ready, api }
}
const stopAll = () => { for (const b of bots) { try { b.kill('SIGTERM') } catch { /* ignore */ } } }
const dropAll = () => { for (const dbName of dbs) { try { spawnSync(process.env.HOME + '/.bun/bin/bun', ['run', 'src/drop.ts'], { cwd: SERVER_DIR, env: { ...process.env, MONGODB_URI: `mongodb://127.0.0.1:27017/${dbName}`, OFFIDIA_CONFIRM_DROP: dbName }, stdio: 'ignore' }) } catch { /* ignore */ } } }

;(async () => {
  // ---- Google mode: health advertises firebase, unauthenticated calls are 401 ----
  const g = spawnServer({ FIREBASE_PROJECT_ID: 'test-project', ALLOWED_EMAILS: 'alice@example.com' }, 'google')
  const gr = await g.ready
  ok(!!gr.base, 'google: server starts')
  if (gr.base) {
    const h = await g.api(gr.base, '/api/health')
    eq('google: health mode firebase', h.body && h.body.mode, 'firebase')
    eq('google: health auth true', h.body && h.body.auth, true)
    eq('google: no token is 401', (await g.api(gr.base, '/api/docs')).status, 401)
    eq('google: garbage token is 401', (await g.api(gr.base, '/api/docs', { headers: { authorization: 'Bearer garbage' } })).status, 401)
    eq('google: malformed JWT is 401 not 500', (await g.api(gr.base, '/api/docs', { headers: { authorization: 'Bearer aaa.bbb.ccc' } })).status, 401)
  }
  g.bot.kill('SIGTERM'); await sleep(300)

  // ---- Read token: GET-only service token, never a write or ASR-key pass ----
  const rt = spawnServer({ FIREBASE_PROJECT_ID: 'test-project', ALLOWED_EMAILS: 'alice@example.com', OFFIDIA_READ_TOKEN: 'test-secret' }, 'readtoken')
  const rtr = await rt.ready
  ok(!!rtr.base, 'readtoken: server starts')
  if (rtr.base) {
    eq('readtoken: valid token GET is 200', (await rt.api(rtr.base, '/api/docs', { headers: { authorization: 'Bearer test-secret' } })).status, 200)
    eq('readtoken: no token is 401', (await rt.api(rtr.base, '/api/docs')).status, 401)
    eq('readtoken: wrong token is 401', (await rt.api(rtr.base, '/api/docs', { headers: { authorization: 'Bearer wrong' } })).status, 401)
    eq('readtoken: token POST is 401', (await rt.api(rtr.base, '/api/docs', { method: 'POST', headers: { authorization: 'Bearer test-secret', 'content-type': 'application/json' }, body: '{}' })).status, 401)
    eq('readtoken: token cannot read ASR gemini key', (await rt.api(rtr.base, '/api/asr/gemini-key', { headers: { authorization: 'Bearer test-secret' } })).status, 401)
  }
  rt.bot.kill('SIGTERM'); await sleep(300)

  // ---- Partial Google config: refuse to start (exit 2 before ready) ----
  const p1 = spawnServer({ FIREBASE_PROJECT_ID: 'test-project' }, 'partial1')
  eq('partial: project without allowlist exits 2', (await p1.ready).exited, 2)
  const p2 = spawnServer({ ALLOWED_EMAILS: 'alice@example.com' }, 'partial2')
  eq('partial: allowlist without project exits 2', (await p2.ready).exited, 2)

  // ---- Loopback mode: no auth, existing suites rely on this ----
  const l = spawnServer({}, 'loopback')
  const lr = await l.ready
  ok(!!lr.base, 'loopback: server starts')
  if (lr.base) {
    const h = await l.api(lr.base, '/api/health')
    eq('loopback: health mode loopback', h.body && h.body.mode, 'loopback')
    eq('loopback: no token accepted', (await l.api(lr.base, '/api/docs')).status, 200)
  }
  l.bot.kill('SIGTERM'); await sleep(300)

  // ---- No demo mode: OFFIDIA_DEMO_MODE is ignored, server is loopback, browser loads with no login gate ----
  const d = spawnServer({ OFFIDIA_DEMO_MODE: '1' }, 'demo')
  const dr = await d.ready
  ok(!!dr.base, 'no-demo: server starts')
  if (dr.base) {
    const h = await d.api(dr.base, '/api/health')
    eq('no-demo: health mode loopback', h.body && h.body.mode, 'loopback')
    eq('no-demo: health auth false', h.body && h.body.auth, false)
    eq('no-demo: no token accepted', (await d.api(dr.base, '/api/docs')).status, 200)
    const browser = await H.chromium.launch()
    try {
      const ctx = await browser.newContext({ viewport: { width: 1300, height: 900 } })
      await ctx.addInitScript(H.noPicker)
      const page = await ctx.newPage(); page.setDefaultTimeout(15000)
      const errs = H.watchErrors(page, { ignore: /ERR_NAME_NOT_RESOLVED|ERR_INTERNET_DISCONNECTED|ERR_FILE_NOT_FOUND|favicon/ })
      await page.goto(dr.base + '/')
      ok(await until(async () => { const s = await page.evaluate(() => window.offidia && window.offidia.status()); return s && s.mongo }), 'no-demo: mongo connected with no login gate')
      eq('no-demo: no auth gate in DOM', await page.evaluate(() => !!document.querySelector('.auth-gate')), false)
      ok(!errs.length, 'no-demo: no console errors', errs.slice(0, 3))
      await ctx.close()
    } finally { await browser.close() }
  }
})().catch((e) => { H.bump('exception: ' + (e && e.stack || e)) }).finally(async () => {
  stopAll()
  await sleep(400)
  dropAll()
  await H.closeAll()
  process.exit(H.fails() ? 1 : 0)
})
