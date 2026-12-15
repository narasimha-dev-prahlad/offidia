// MongoDB 서버 저장 (server/src/index.ts + sync-mongo.js): 실제 Bun 서버와 실제 mongod로 검증한다.
// 확인하는 것: 부팅 시 묻지 않고 Mongo에 잇기, 편집 → 바뀐 페이지만 PUT, 두 기기 충돌 시 서버가
// 잃는 쪽을 conflict 버전으로 남기고 조용히 적용, 버전 저장·복원(서버 왕복), 자산fn dedup,
// prefs·AI 채팅 서버 동기화, 클라우드 없음, 저장 안내(Ctrl+S) 없음, 서버 초안 자동 적용 없음(배너 없음).
const H = require('./lib/harness'), { ok, eq } = H
const fs = require('node:fs'), { spawn, spawnSync } = require('node:child_process')
const path = require('node:path')

const SERVER_DIR = path.join(H.ROOT, 'server')
const DB_NAME = 'offidia_test_' + process.pid
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
async function until(fn, ms = 12000) { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { if (await fn()) return true } catch { /* 기다리는 중 */ } await sleep(60) } return false }

let bot = null, base = null
async function startServer() {
  const htmlPath = H.tmp('mongo-shell.html')
  fs.mkdirSync(path.dirname(htmlPath), { recursive: true })
  fs.writeFileSync(htmlPath, H.targetHtml({ hook: true }))
  bot = spawn(process.env.HOME + '/.bun/bin/bun', ['--smol', 'run', 'src/index.ts'], {
    cwd: SERVER_DIR,
    env: { ...process.env, PORT: '0', HOST: '127.0.0.1', MONGODB_URI: `mongodb://127.0.0.1:27017/${DB_NAME}`, OFFIDIA_HTML_PATH: htmlPath, OFFIDIA_TOKEN: '' },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  base = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('server start timeout')), 20000)
    let buf = ''
    bot.stdout.on('data', (d) => {
      buf += d
      const m = buf.match(/OFFIDIA_READY (\d+)/)
      if (m) { clearTimeout(timer); resolve('http://127.0.0.1:' + m[1]) }
    })
    bot.stderr.on('data', (d) => process.stderr.write('[server] ' + d))
    bot.on('exit', (c) => { clearTimeout(timer); reject(new Error('server exited ' + c)) })
  })
}
const api = async (p, opt) => { const r = await fetch(base + p, opt); return r.json().catch(() => null) }
const apiText = async (p) => { const r = await fetch(base + p); return r.text() }

;(async () => {
  await startServer()
  const browser = await H.chromium.launch()
  const mkPage = async () => {
    const ctx = await browser.newContext({ viewport: { width: 1300, height: 900 } })
    await ctx.addInitScript(H.noPicker)
    const page = await ctx.newPage(); page.setDefaultTimeout(12000)
    const errs = H.watchErrors(page, { ignore: /ERR_NAME_NOT_RESOLVED|ERR_INTERNET_DISCONNECTED|ERR_FILE_NOT_FOUND|favicon/ })
    page.on('dialog', (d) => d.dismiss().catch(() => {}))
    const x = (s, a) => page.evaluate((args) => window.__x(args.s), { s })
    return { ctx, page, errs, x, status: () => page.evaluate(() => window.offidia.status()), doc: () => page.evaluate(() => window.offidia.doc()) }
  }
  const openMongo = async (T) => {
    await T.page.goto(base + '/')
    await T.page.waitForFunction(() => !!window.offidia && !!window.__x)
    await until(async () => (await T.status()).mongo && !!(await T.x('!!S.doc')), 12000)
  }

  // ---- 1. 부팅: 묻지 않고 Mongo에 잇고, 임베디드 문서를 서버로 가져온다 ----
  const A = await mkPage()
  await openMongo(A)
  ok((await A.status()).mongo, 'boot: mongo connected without asking')
  const docId = (await A.doc()).docId
  ok(await until(async () => { const r = await api('/api/docs/' + encodeURIComponent(docId)); return r && r.doc && r.doc.pages.length > 0 }), 'boot: embedded document imported to MongoDB')
  ok((await A.status()).cloud === null && (await A.x('cloudLink()')) === null, 'cloud: no cloud link exists')
  const edited = await A.x(`(async () => { await window.offidia.setMode('edit'); return document.body.classList.contains('editing') })()`)
  ok(edited, 'edit: enters edit mode directly in server mode')
  const homeId = (await A.doc()).home

  // ---- 2. 편집 → 바뀐 페이지만 서버에 저장, 저장 안내 없음 ----
  await A.x(`(() => { const p = curPage(); p.blocks.unshift({ id: 'b-mongo1', type: 'p', html: 'MONGO-MARK-1' }); touched() })()`)
  ok(await until(async () => (await apiText('/api/docs/' + encodeURIComponent(docId))).includes('MONGO-MARK-1')), 'save: edit reaches MongoDB without any save action')
  await A.x('flush()')
  const statusText = await A.page.evaluate(() => (document.querySelector('.status') || {}).textContent || '')
  ok(!statusText.includes('Ctrl+S'), 'no prompt: status bar never asks for Ctrl+S', statusText)
  ok(await until(async () => !(await A.status()).dirty), 'save: clean after flush')

  // ---- 3. 두 번째 기기: 같은 페이지를 먼저 고치고, 첫 기기가 늦게 쓰면 서버가 conflict 버전을 남긴다 ----
  const B = await mkPage()
  await openMongo(B)
  ok(await until(async () => (await B.doc()).pages.some((p) => JSON.stringify(p).includes('MONGO-MARK-1'))), 'sync: second device loads the saved page')
  await B.x(`(async () => { await window.offidia.setMode('edit'); const p = pageById('${homeId}'); p.blocks.unshift({ id: 'b-mongoB', type: 'p', html: 'MONGO-MARK-B' }); touched(); await flush() })()`)
  ok(await until(async () => (await apiText('/api/docs/' + encodeURIComponent(docId))).includes('MONGO-MARK-B')), 'conflict: second device save reaches MongoDB')
  await A.x(`(async () => { const p = pageById('${homeId}'); p.blocks.unshift({ id: 'b-mongoA', type: 'p', html: 'MONGO-MARK-A' }); touched(); await flush() })()`)
  ok(await until(async () => { const d = await api('/api/docs/' + encodeURIComponent(docId)); return d && JSON.stringify(d.doc).includes('MONGO-MARK-A') }), 'conflict: stale tab write applied after snapshot')
  const vmeta = await api(`/api/docs/${encodeURIComponent(docId)}/versions?meta=1`)
  const conflict = (vmeta.versions || []).find((v) => v.kind === 'conflict')
  ok(!!conflict, 'conflict: server kept a conflict version', vmeta)
  if (conflict) {
    const body = await api(`/api/docs/${encodeURIComponent(docId)}/versions/${encodeURIComponent(conflict.id)}`)
    ok(JSON.stringify(body).includes('MONGO-MARK-B'), 'conflict: losing page content survives in the version', body)
  }
  ok(await until(async () => JSON.stringify(await B.doc()).includes('MONGO-MARK-A')), 'sync: clean device silently reloads the new revision')
  ok(!(await B.page.evaluate(() => { const b = document.querySelector('.banner'); return b && !b.hidden && b.textContent.includes('save되지 않은') })), 'no prompt: no unsaved-changes banner in server mode')

  // ---- 4. 버전: 저장 → 서버 왕복 → 새로고침 → 복원 ----
  const snapId = await A.x(`window.offidia.history.save('${homeId}')`)
  ok(!!snapId, 'version: manual snapshot saved')
  ok(await until(async () => { const v = await api(`/api/docs/${encodeURIComponent(docId)}/versions?meta=1`); return v.versions.some((s) => s.id === snapId) }), 'version: snapshot stored in MongoDB')
  await A.x(`(async () => { const p = pageById('${homeId}'); p.blocks.unshift({ id: 'b-mongo2', type: 'p', html: 'MONGO-MARK-2' }); touched(); await flush() })()`)
  ok(await until(async () => (await apiText('/api/docs/' + encodeURIComponent(docId))).includes('MONGO-MARK-2')), 'version: later edit saved')
  await A.page.reload()
  await A.page.waitForFunction(() => !!window.offidia && !!window.__x)
  await until(async () => (await A.status()).mongo && !!(await A.x('!!S.doc')))
  const restored = await A.x(`(async () => { await window.offidia.setMode('edit'); return window.offidia.history.restore('${snapId}') })()`)
  ok(restored === true, 'version: restore after reload hydrates from server')
  await A.x('flush()')
  ok(await until(async () => { const d = await A.doc(); const p = d.pages.find((q) => q.id === homeId); return p && !p.blocks.some((b) => b.html === 'MONGO-MARK-2') }), 'version: restored content is current')

  // ---- 5. 자산: 올리고, 해시로 dedup 확인, 새로고침 뒤 blob URL로 보인다 ----
  await A.x(`(async () => { const p = pageById('${homeId}'); S.doc.assets['img-test'] = 'data:image/png;base64,aGVsbG8='; p.blocks.unshift({ id: 'b-img-test', type: 'image', src: 'asset:img-test' }); touched(); await flush() })()`)
  const asm = await api('/api/docs/' + encodeURIComponent(docId))
  eq('asset: manifest maps key to sha256 of bytes', asm.assetsManifest && asm.assetsManifest['img-test'], '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824')
  eq('asset: bytes download from GridFS storage', await apiText('/api/assets/' + asm.assetsManifest['img-test']), 'hello')
  await A.page.reload()
  await A.page.waitForFunction(() => !!window.offidia && !!window.__x)
  ok(await until(async () => (await A.x(`MONGO.assetUrls['img-test'] || ''`)).startsWith('blob:')), 'asset: preloaded as blob URL after reload')

  // ---- 6. prefs + AI 채팅: 서버에 저장되고 새 컨텍스트에서 되살아난다 ----
  await A.x(`lsSet('offidia:theme', 'dark')`)
  ok(await until(async () => { const p = await api('/api/prefs/global'); return p.data && p.data['offidia:theme'] === 'dark' }), 'prefs: theme stored in MongoDB')
  await A.x(`aiStoreChats([{ id: 'chat-t1', title: 't', created: '', updated: '', messages: [{ role: 'user', content: 'hi mongo', at: '' }] }])`)
  ok(await until(async () => (await apiText('/api/chats/' + encodeURIComponent(docId))).includes('hi mongo')), 'chats: AI chat stored in MongoDB')
  const C = await mkPage()
  await openMongo(C)
  eq('prefs: fresh context reads theme from MongoDB', await C.x(`lsGet('offidia:theme', '')`), 'dark')
  ok(await until(async () => JSON.stringify(await C.x(`aiLoadChats().map((c) => c.id)`)).includes('chat-t1')), 'chats: fresh context loads chat from MongoDB')

  ok(!A.errs.length && !B.errs.length && !C.errs.length, 'no console errors', [...A.errs, ...B.errs, ...C.errs].slice(0, 3))
  await B.ctx.close(); await C.ctx.close(); await A.ctx.close()
})().catch(async (e) => { H.bump('exception: ' + (e && e.stack || e)) }).finally(async () => {
  try { if (bot) bot.kill('SIGTERM') } catch { /* 무시 */ }
  try { spawnSync(process.env.HOME + '/.bun/bin/bun', ['run', 'src/drop.ts'], { cwd: SERVER_DIR, env: { ...process.env, MONGODB_URI: `mongodb://127.0.0.1:27017/${DB_NAME}`, OFFIDIA_CONFIRM_DROP: DB_NAME }, stdio: 'ignore' }) } catch { /* 무시 */ }
  await H.closeAll()
  process.exit(H.fails() ? 1 : 0)
})
