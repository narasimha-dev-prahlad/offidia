// MongoDB Server storage (server/src/index.ts + sync-mongo.js): verify with a real Bun server and real mongod.
// What to check: connect to Mongo at boot without asking, editing → PUT only changed Page, when two devices conflict the server
// keeps the losing side as a conflict version and applies it silently, version saving/restoring (server round-trip), assetsfn dedup,
// prefs·AI Chat server Sync, no cloud, no save prompt (Ctrl+S), no automatic server draft application (no banner).
const H = require('./lib/harness'), { ok, eq } = H
const fs = require('node:fs'), { spawn, spawnSync } = require('node:child_process')
const path = require('node:path')

const SERVER_DIR = path.join(H.ROOT, 'server')
const DB_NAME = 'offidia_test_' + process.pid
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
async function until(fn, ms = 12000) { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { if (await fn()) return true } catch { /* Waiting */ } await sleep(60) } return false }

let bot = null, base = null
async function startServer() {
  const htmlPath = H.tmp('mongo-shell.html')
  fs.mkdirSync(path.dirname(htmlPath), { recursive: true })
  fs.writeFileSync(htmlPath, H.targetHtml({ hook: true }))
  bot = spawn(process.env.HOME + '/.bun/bin/bun', ['--smol', 'run', 'src/index.ts'], {
    cwd: SERVER_DIR,
    env: { ...process.env, PORT: '0', HOST: '127.0.0.1', MONGODB_URI: `mongodb://127.0.0.1:27017/${DB_NAME}`, OFFIDIA_HTML_PATH: htmlPath, FIREBASE_PROJECT_ID: '', ALLOWED_EMAILS: '', OFFIDIA_DEMO_MODE: '0', R2_ACCESS_KEY_ID: '' }, // '' keeps the suite on GridFS: no live R2 writes, deterministic bytes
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
const apiStatus = async (p, opt) => { const r = await fetch(base + p, opt); return { status: r.status, body: await r.json().catch(() => null) } }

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

  // ---- 1. Boot: connect to Mongo without asking; an empty server gets one blank notebook (never the embedded starter) ----
  const A = await mkPage()
  await openMongo(A)
  ok((await A.status()).mongo, 'boot: mongo connected without asking')
  const docId = (await A.doc()).docId
  ok(await until(async () => { const r = await api('/api/docs/' + encodeURIComponent(docId)); return r && r.doc && r.doc.pages.length === 1 && r.doc.title === 'New document' && !JSON.stringify(r.doc).includes('Getting started') }), 'boot: blank notebook created in MongoDB, no starter content')
  ok((await A.status()).cloud === null && (await A.x('cloudLink()')) === null, 'cloud: no cloud link exists')
  const edited = await A.x(`(async () => { await window.offidia.setMode('edit'); return document.body.classList.contains('editing') })()`)
  ok(edited, 'edit: enters edit mode directly in server mode')
  const homeId = (await A.doc()).home

  // ---- 2. Edit → Save only changed Page to the server, no save prompt ----
  await A.x(`(() => { const p = curPage(); p.blocks.unshift({ id: 'b-mongo1', type: 'p', html: 'MONGO-MARK-1' }); touched() })()`)
  ok(await until(async () => (await apiText('/api/docs/' + encodeURIComponent(docId))).includes('MONGO-MARK-1')), 'save: edit reaches MongoDB without any save action')
  await A.x('flush()')
  const statusText = await A.page.evaluate(() => (document.querySelector('.status') || {}).textContent || '')
  ok(!statusText.includes('Ctrl+S'), 'no prompt: status bar never asks for Ctrl+S', statusText)
  ok(await until(async () => !(await A.status()).dirty), 'save: clean after flush')

  // ---- 3. Second device: edit the same Page first, and if the first device writes late the server keeps a conflict version ----
  const B = await mkPage()
  await openMongo(B)
  ok(await until(async () => (await B.doc()).pages.some((p) => JSON.stringify(p).includes('MONGO-MARK-1'))), 'sync: second device loads the saved page')
  // A edits locally first (dirty, unflushed): SSE/poll reload defers while dirty, so A's late flush stays the stale writer
  await A.x(`(() => { const p = pageById('${homeId}'); p.blocks.unshift({ id: 'b-mongoA', type: 'p', html: 'MONGO-MARK-A' }); touched() })()`)
  await B.x(`(async () => { await window.offidia.setMode('edit'); const p = pageById('${homeId}'); p.blocks.unshift({ id: 'b-mongoB', type: 'p', html: 'MONGO-MARK-B' }); touched(); await flush() })()`)
  ok(await until(async () => (await apiText('/api/docs/' + encodeURIComponent(docId))).includes('MONGO-MARK-B')), 'conflict: second device save reaches MongoDB')
  await A.x('flush()')
  ok(await until(async () => { const d = await api('/api/docs/' + encodeURIComponent(docId)); return d && JSON.stringify(d.doc).includes('MONGO-MARK-A') }), 'conflict: stale tab write applied after snapshot')
  const vmeta = await api(`/api/docs/${encodeURIComponent(docId)}/versions?meta=1`)
  const conflict = (vmeta.versions || []).find((v) => v.kind === 'conflict')
  ok(!!conflict, 'conflict: server kept a conflict version', vmeta)
  if (conflict) {
    const body = await api(`/api/docs/${encodeURIComponent(docId)}/versions/${encodeURIComponent(conflict.id)}`)
    ok(JSON.stringify(body).includes('MONGO-MARK-B'), 'conflict: losing page content survives in the version', body)
  }
  ok(await until(async () => JSON.stringify(await B.doc()).includes('MONGO-MARK-A')), 'sync: clean device silently reloads the new revision')
  ok(!(await B.page.evaluate(() => { const b = document.querySelector('.banner'); return b && !b.hidden && b.textContent.includes('savethat was not done') })), 'no prompt: no unsaved-changes banner in server mode')

  // ---- 4. Version: save → Server round-trip → Refresh → Restore ----
  const snapId = await A.x(`window.offidia.history.save('${homeId}')`)
  ok(!!snapId, 'version: manual snapshot saved')
  ok(await until(async () => { const v = await api(`/api/docs/${encodeURIComponent(docId)}/versions?meta=1`); return v.versions.some((s) => s.id === snapId) }), 'version: snapshot stored in MongoDB')
  await A.x(`(async () => { const p = pageById('${homeId}'); p.blocks.unshift({ id: 'b-mongo2', type: 'p', html: 'MONGO-MARK-2' }); touched(); await flush() })()`)
  ok(await until(async () => (await apiText('/api/docs/' + encodeURIComponent(docId))).includes('MONGO-MARK-2')), 'version: later edit saved')
  await A.page.reload()
  await A.page.waitForFunction(() => !!window.offidia && !!window.__x)
  await A.page.waitForSelector('.ws-name') // Shell built: status.mongo is already true at probe time, before buildShell()
  await until(async () => (await A.status()).mongo && !!(await A.x('!!S.doc')))
  const restored = await A.x(`(async () => { await window.offidia.setMode('edit'); return window.offidia.history.restore('${snapId}') })()`)
  ok(restored === true, 'version: restore after reload hydrates from server')
  await A.x('flush()')
  ok(await until(async () => { const d = await A.doc(); const p = d.pages.find((q) => q.id === homeId); return p && !p.blocks.some((b) => b.html === 'MONGO-MARK-2') }), 'version: restored content is current')

  // ---- 5. Assets: upload, verify dedup by hash, visible as a blob URL after refresh ----
  await A.x(`(async () => { const p = pageById('${homeId}'); S.doc.assets['img-test'] = 'data:image/png;base64,aGVsbG8='; p.blocks.unshift({ id: 'b-img-test', type: 'image', src: 'asset:img-test' }); touched(); await flush() })()`)
  const asm = await api('/api/docs/' + encodeURIComponent(docId))
  eq('asset: manifest maps key to sha256 of bytes', asm.assetsManifest && asm.assetsManifest['img-test'], '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824')
  eq('asset: bytes download from GridFS storage', await apiText('/api/assets/' + asm.assetsManifest['img-test']), 'hello')
  await A.page.reload()
  await A.page.waitForFunction(() => !!window.offidia && !!window.__x)
  await A.page.waitForSelector('.ws-name') // Shell built: status.mongo is already true at probe time, before buildShell()
  ok(await until(async () => (await A.x(`MONGO.assetUrls['img-test'] || ''`)).startsWith('blob:')), 'asset: preloaded as blob URL after reload')

  // ---- 6. prefs + AI Chat: saved on the server and revived in a new context ----
  await A.x(`lsSet('offidia:theme', 'dark')`)
  ok(await until(async () => { const p = await api('/api/prefs/global'); return p.data && p.data['offidia:theme'] === 'dark' }), 'prefs: theme stored in MongoDB')
  await A.x(`aiStoreChats([{ id: 'chat-t1', title: 't', created: '', updated: '', messages: [{ role: 'user', content: 'hi mongo', at: '' }] }])`)
  ok(await until(async () => (await apiText('/api/chats/' + encodeURIComponent(docId))).includes('hi mongo')), 'chats: AI chat stored in MongoDB')
  const C = await mkPage()
  await openMongo(C)
  eq('prefs: fresh context reads theme from MongoDB', await C.x(`lsGet('offidia:theme', '')`), 'dark')
  ok(await until(async () => JSON.stringify(await C.x(`aiLoadChats().map((c) => c.id)`)).includes('chat-t1')), 'chats: fresh context loads chat from MongoDB')
  // voice key: encrypted per-account server storage, memory-only on client, never prefs/localStorage
  const vkPut = await apiStatus('/api/settings/voice-key', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key: 'test-voice-key-123' }) })
  ok(vkPut.status === 200 && vkPut.body && vkPut.body.ok, 'voice-key: PUT ok', vkPut)
  eq('voice-key: GET reports hasKey, never plaintext', (await api('/api/settings/voice-key')).hasKey, true)
  ok((await api('/api/settings/voice-key')).key === undefined, 'voice-key: GET response carries no key field')
  ok(!(await apiText('/api/prefs/global')).includes('test-voice-key-123'), 'voice-key: absent from prefs')
  await C.page.reload(); await C.page.waitForFunction(() => !!window.offidia && !!window.__x); await openMongo(C)
  ok(await until(async () => (await C.x(`mongoApi('/api/settings/voice-key').then((r) => r && r.hasKey)`)) === true), 'voice-key: reload sees hasKey status from server (key stays server-side)')
  eq('voice-key: nothing in localStorage', await C.x(`localStorage.getItem('offidia:meta-asr-key')`), null)
  await apiStatus('/api/settings/voice-key', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key: '' }) })
  eq('voice-key: empty PUT clears', (await api('/api/settings/voice-key')).hasKey, false)

  // ---- 7. Delete notebook: DELETE cascade ----
  const jpost = (p, body, method = 'POST') => apiStatus(p, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  const doc2Id = 'test-doc2-' + process.pid
  const doc2Home = 'p-del-home'
  const imp2 = await jpost(`/api/docs/${encodeURIComponent(doc2Id)}/import`, { doc: { format: 'offidia/notes', version: 1, docId: doc2Id, title: 'Del Notebook', home: doc2Home, modified: new Date().toISOString(), pages: [{ id: doc2Home, title: 'Del Home', blocks: [{ id: 'bd1', type: 'p', html: 'DEL-MARK' }] }] } })
  ok(imp2.status === 200, 'delete-doc: second notebook imported', imp2)
  await jpost(`/api/docs/${encodeURIComponent(doc2Id)}/versions`, { snapshot: { id: 'v-del1', page: doc2Home, at: new Date().toISOString(), kind: 'manual', title: 'Del Home', blocks: [] } })
  await jpost(`/api/chats/${encodeURIComponent(doc2Id)}`, { chats: [{ id: 'c-del', title: 't', messages: [] }] }, 'PUT')
  await jpost(`/api/docs/${encodeURIComponent(doc2Id)}/draft`, { at: Date.now(), baseRev: 1, meta: {}, pages: { x: { page: { id: 'x' }, pageRev: 0 } } }, 'PUT')
  await jpost(`/api/prefs/${encodeURIComponent(doc2Id)}`, { patch: { 'offidia:theme': 'light' } }, 'PUT')
  const del2 = await apiStatus(`/api/docs/${encodeURIComponent(doc2Id)}`, { method: 'DELETE' })
  ok(del2.status === 200 && del2.body && del2.body.ok, 'delete-doc: DELETE returns ok', del2)
  ok((await apiStatus(`/api/docs/${encodeURIComponent(doc2Id)}`)).status === 404, 'delete-doc: GET doc 404 after delete')
  ok((await apiStatus(`/api/docs/${encodeURIComponent(doc2Id)}/meta-rev`)).status === 404, 'delete-doc: meta-rev 404 (pages cascaded)')
  ok(!((await api('/api/docs')).docs || []).some((d) => d.docId === doc2Id), 'delete-doc: absent from list')
  eq('delete-doc: versions cascaded', (await api(`/api/docs/${encodeURIComponent(doc2Id)}/versions?meta=1`)).versions.length, 0)
  eq('delete-doc: chats cascaded', (await api(`/api/chats/${encodeURIComponent(doc2Id)}`)).chats.length, 0)
  const dr2 = await api(`/api/docs/${encodeURIComponent(doc2Id)}/draft`)
  ok(dr2 && !Object.keys(dr2.pages || {}).length, 'delete-doc: draft cascaded')
  const pf2 = await api(`/api/prefs/${encodeURIComponent(doc2Id)}`)
  ok(!pf2.data || !pf2.data['offidia:theme'], 'delete-doc: doc-scoped prefs cascaded')
  const pfG2 = await api('/api/prefs/global')
  eq('delete-doc: global prefs survive', pfG2.data && pfG2.data['offidia:theme'], 'dark')
  ok(!!(await api(`/api/docs/${encodeURIComponent(docId)}`)).doc, 'delete-doc: other notebook untouched')
  ok((await apiStatus(`/api/docs/${encodeURIComponent(doc2Id)}`, { method: 'DELETE' })).status === 404, 'delete-doc: second DELETE 404')

  // ---- 8. Notebook switch + last-doc booting ----
  const doc3Id = 'test-doc3-' + process.pid
  const imp3 = await jpost(`/api/docs/${encodeURIComponent(doc3Id)}/import`, { doc: { format: 'offidia/notes', version: 1, docId: doc3Id, title: 'Second Notebook', home: 'p-second-home', modified: new Date().toISOString(), pages: [{ id: 'p-second-home', title: 'Second Home', blocks: [{ id: 'bs1', type: 'p', html: 'SECOND-MARK' }] }] } })
  ok(imp3.status === 200, 'switch: second notebook imported', imp3)
  ok(await until(async () => ((await api('/api/docs')).docs || []).some((d) => d.docId === doc3Id)), 'switch: second notebook listed')
  const listed3 = ((await api('/api/docs')).docs || []).find((d) => d.docId === doc3Id)
  ok(!!listed3 && listed3.icon === '' && listed3.pageCount === 1, 'switch: docs list icon+pageCount for imported', listed3)
  const embListed = ((await api('/api/docs')).docs || []).find((d) => d.docId === docId)
  const embDoc = (await api(`/api/docs/${encodeURIComponent(docId)}`)).doc
  ok(!!embListed && embListed.icon === '📒' && embListed.pageCount === embDoc.pages.length, 'switch: docs list icon+live pageCount for first notebook', embListed)
  await B.x(`lsSet('offidia:last-doc', '${doc3Id}')`)
  await B.page.reload()
  await B.page.waitForFunction(() => !!window.offidia && !!window.__x)
  await B.page.waitForSelector('.ws-name') // Shell built: status.mongo is already true at probe time, before buildShell()
  ok(await until(async () => (await B.status()).mongo && (await B.doc()).docId === doc3Id), 'switch: boot opens last-doc notebook')
  ok(!('offidia:last-doc' in ((await api('/api/prefs/global')).data || {})), 'switch: last-doc excluded from prefs sync')
  const clickItem = async (re) => B.page.evaluate((src) => { const el = [...document.querySelectorAll('.menu .item')].find((e) => new RegExp(src).test(e.textContent)); if (el) { el.click(); return true } return false }, re)
  const clickCard = async (re) => B.page.evaluate((src) => { const el = [...document.querySelectorAll('.nb-card')].find((e) => new RegExp(src).test(e.textContent)); if (el) { el.click(); return true } return false }, re)
  const selCard = () => B.page.evaluate(() => [...document.querySelectorAll('.nb-card')].some((e) => e.classList.contains('sel') && e.textContent.includes('Second Notebook')))
  await B.page.evaluate(() => document.querySelector('.ws-title').click())
  ok(await until(async () => B.page.evaluate(() => !!document.querySelector('.nb-strip'))), 'switch: top strip appears')
  ok(await until(async () => B.page.evaluate(() => !!document.querySelector('.menu .sec-btn'))), 'switch: notebooks section plus button appears')
  ok(await until(async () => clickItem('Notebook List|Notebook list')), 'switch: notebook list menu item appears')
  ok(await until(async () => selCard()), 'switch: current notebook card selected')
  ok(await until(async () => B.page.evaluate(() => { const b = document.querySelector('.modal .acts button'); if (b) { b.click(); return true } return false })), 'switch: notebook modal close button works')
  ok(await until(async () => B.page.evaluate(() => !document.querySelector('.modal-back'))), 'switch: notebook modal closed')
  await B.page.evaluate(() => document.querySelector('.ws-title').click())
  ok(await until(async () => B.page.evaluate(() => { const el = document.querySelector('.nb-strip-main'); if (el) { el.click(); return true } return false })), 'switch: strip opens notebook modal')
  ok(await until(async () => clickCard('New document')), 'switch: first notebook card listed')
  ok(await until(async () => (await B.doc()).docId === docId), 'switch: card click loads first notebook')
  eq('switch: last-doc updated after switch', await B.x(`lsGet('offidia:last-doc', '')`), docId)
  ok(await until(async () => B.x(`mongoSwitchDoc('${doc3Id}')`)), 'switch: mongoSwitchDoc back to second notebook')
  await B.page.evaluate(() => document.querySelector('.ws-title').click())
  ok(await until(async () => B.page.evaluate(() => { const el = document.querySelector('.nb-strip-main'); if (el) { el.click(); return true } return false })), 'rename: strip reopens notebook modal')
  ok(await until(async () => B.page.evaluate(() => { const card = [...document.querySelectorAll('.nb-card')].find((e) => e.textContent.includes('Second Notebook')); const b = card && card.querySelector('.nb-cbtn[aria-label="Rename"]'); if (b) { b.click(); return true } return false })), 'rename: card pencil opens rename')
  ok(await until(async () => B.page.evaluate(() => { const input = document.querySelector('.modal input[type=text]'); if (!input) return false; input.value = 'Renamed Notebook'; return true })), 'rename: input filled')
  ok(await until(async () => B.page.evaluate(() => { const b = [...document.querySelectorAll('.modal .acts button')].find((e) => /Save/.test(e.textContent)); if (b) { b.click(); return true } return false })), 'rename: save clicked')
  ok(await until(async () => B.page.evaluate(() => [...document.querySelectorAll('.nb-card')].some((e) => e.textContent.includes('Renamed Notebook')))), 'rename: modal reopens with new name')
  ok(await until(async () => B.page.evaluate(() => { const b = document.querySelector('.modal .acts button'); if (b) { b.click(); return true } return false })), 'rename: modal closed for cleanup')
  await apiStatus(`/api/docs/${encodeURIComponent(doc3Id)}`, { method: 'DELETE' })
  const recentId = (((await api('/api/docs')).docs || [])[0] || {}).docId
  await B.page.reload()
  await B.page.waitForFunction(() => !!window.offidia && !!window.__x)
  await B.page.waitForSelector('.ws-name') // Shell built: status.mongo is already true at probe time, before buildShell()
  ok(await until(async () => (await B.status()).mongo && (await B.doc()).docId === recentId), 'switch: deleted last-doc falls back to most recent notebook')

  // ---- 8b. Synced default notebook + popup stays open during switch ----
  const imp3b = await jpost(`/api/docs/${encodeURIComponent(doc3Id)}/import`, { doc: { format: 'offidia/notes', version: 1, docId: doc3Id, title: 'Second Notebook', home: 'p-second-home', modified: new Date().toISOString(), pages: [{ id: 'p-second-home', title: 'Second Home', blocks: [{ id: 'bs1', type: 'p', html: 'SECOND-MARK' }] }] } })
  ok(imp3b.status === 200, 'default: second notebook re-imported', imp3b)
  ok(await until(async () => ((await api('/api/docs')).docs || []).some((d) => d.docId === doc3Id)), 'default: second notebook listed again')
  const openNbModal = async (label) => {
    await B.page.evaluate(() => document.querySelector('.ws-title').click())
    ok(await until(async () => B.page.evaluate(() => !!document.querySelector('.nb-strip'))), label + ': strip appears')
    ok(await until(async () => B.page.evaluate(() => { const el = document.querySelector('.nb-strip-main'); if (el) { el.click(); return true } return false })), label + ': strip opens modal')
  }
  await openNbModal('default')
  ok(await until(async () => B.page.evaluate(() => [...document.querySelectorAll('.nb-card')].some((e) => e.textContent.includes('Second Notebook')))), 'default: second notebook card listed')
  ok(await until(async () => B.page.evaluate(() => { const card = [...document.querySelectorAll('.nb-card')].find((e) => e.textContent.includes('Second Notebook')); const b = card && card.querySelector('.nb-defbtn'); if (b) { b.click(); return true } return false })), 'default: star button clicked')
  ok(await until(async () => B.page.evaluate(() => [...document.querySelectorAll('.nb-card')].some((e) => e.textContent.includes('Second Notebook') && e.querySelector('.nb-badge.def') && e.querySelector('.nb-badge.def').textContent.includes('Default')))), 'default: Default badge on starred card')
  ok(await until(async () => ((await api('/api/prefs/global')).data || {})['offidia:default-doc'] === doc3Id), 'default: default-doc synced to global prefs')
  ok(await until(async () => B.page.evaluate(() => { const b = document.querySelector('.modal .acts button'); if (b) { b.click(); return true } return false })), 'default: modal closed after set')
  if ((await B.x(`S.doc.docId`)) !== docId) ok(await B.x(`mongoSwitchDoc('${docId}')`), 'default: switch to first notebook')
  else ok(true, 'default: already on first notebook')
  eq('default: last-doc at first notebook after switch', await B.x(`lsGet('offidia:last-doc', '')`), docId)
  eq('default: local default-doc survives switch', await B.x(`lsGet('offidia:default-doc', '')`), doc3Id)
  await B.page.reload()
  await B.page.waitForFunction(() => !!window.offidia && !!window.__x)
  await B.page.waitForSelector('.ws-name')
  ok(await until(async () => (await B.status()).mongo && (await B.doc()).docId === doc3Id), 'default: reload boots default over last-doc')
  await B.page.evaluate(() => { localStorage.removeItem('offidia:default-doc'); localStorage.removeItem('offidia:last-doc') })
  await B.page.reload()
  await B.page.waitForFunction(() => !!window.offidia && !!window.__x)
  await B.page.waitForSelector('.ws-name')
  ok(await until(async () => (await B.status()).mongo && (await B.doc()).docId === doc3Id), 'default: fresh-device boot peeks synced default')
  await B.page.route(`**/api/docs/${docId}`, async (route) => { await new Promise((r) => setTimeout(r, 1500)); await route.continue() })
  await openNbModal('switch-load')
  ok(await until(async () => clickCard('New document')), 'switch-load: first notebook card clicked')
  ok(await until(async () => B.page.evaluate(() => !!document.querySelector('.modal-back') && [...document.querySelectorAll('.nb-card')].some((e) => e.classList.contains('busy')))), 'switch-load: modal stays open with busy card')
  ok(await B.page.evaluate(() => { const b = document.querySelector('.modal .acts button'); return !!b && b.disabled }), 'switch-load: Close disabled while busy')
  await B.page.keyboard.press('Escape')
  await sleep(400)
  ok(await B.page.evaluate(() => !!document.querySelector('.modal-back')), 'switch-load: Escape does not dismiss while busy')
  ok(await B.page.evaluate(() => { const b = document.querySelector('.modal-back'); b.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); return !!document.querySelector('.modal-back') }), 'switch-load: backdrop does not dismiss while busy')
  ok(await until(async () => (await B.doc()).docId === docId), 'switch-load: held switch completes')
  ok(await until(async () => B.page.evaluate(() => !document.querySelector('.modal-back'))), 'switch-load: modal closes after load')
  await B.page.unroute(`**/api/docs/${docId}`).catch(() => {})
  await B.x(`(() => { window.__origPreload = mongoPreloadAssets; mongoPreloadAssets = async () => { throw new Error('forced preload failure') } })()`)
  await openNbModal('switch-fail')
  const pageBefore = await B.x(`S.pageId`)
  ok(await until(async () => clickCard('Second Notebook')), 'switch-fail: second notebook card clicked')
  ok(await until(async () => B.page.evaluate(() => !!document.querySelector('.modal-back') && !document.querySelector('.nb-card.busy'))), 'switch-fail: modal stays open, busy cleared')
  eq('switch-fail: current notebook unchanged', await B.x(`S.doc.docId`), docId)
  eq('switch-fail: last-doc unchanged', await B.x(`lsGet('offidia:last-doc', '')`), docId)
  eq('switch-fail: page unchanged', await B.x(`S.pageId`), pageBefore)
  await B.x(`mongoPreloadAssets = window.__origPreload`)
  ok(await until(async () => clickCard('Second Notebook')), 'switch-fail: retry card clicked')
  ok(await until(async () => (await B.doc()).docId === doc3Id), 'switch-fail: retry loads second notebook')
  ok(await until(async () => B.page.evaluate(() => !document.querySelector('.modal-back'))), 'switch-fail: modal closes after retry')
  ok(await B.x(`mongoSwitchDoc('${docId}')`), 'default-cleanup: back to first notebook')
  await openNbModal('default-cleanup')
  // Non-current notebook download: standalone HTML with that notebook's content (not the open one)
  const [dl] = await Promise.all([
    B.page.waitForEvent('download', { timeout: 15000 }),
    (async () => {
      ok(await until(async () => B.page.evaluate(() => { const card = [...document.querySelectorAll('.nb-card')].find((e) => e.textContent.includes('Second Notebook')); const b = card && card.querySelector('.nb-cbtn.nb-more'); if (b) { b.click(); return true } return false })), 'download: more clicked on second notebook')
      ok(await until(async () => B.page.evaluate(() => { const it = [...document.querySelectorAll('.menu .item')].find((e) => /Download/.test(e.textContent)); if (it) { it.click(); return true } return false })), 'download: download clicked in menu')
    })(),
  ])
  eq('download: non-current notebook file name', dl.suggestedFilename(), 'Second Notebook.html')
  const dlText = fs.readFileSync(await dl.path(), 'utf8')
  ok(dlText.includes('SECOND-MARK'), 'download: file holds the second notebook content')
  ok(await until(async () => B.page.evaluate(() => { const card = [...document.querySelectorAll('.nb-card')].find((e) => e.textContent.includes('Second Notebook')); const b = card && card.querySelector('.nb-cbtn.nb-more'); if (b) { b.click(); return true } return false })), 'default-cleanup: more clicked on default notebook')
  ok(await until(async () => B.page.evaluate(() => { const it = [...document.querySelectorAll('.menu .item')].find((e) => e.textContent.includes('Delete')); if (it) { it.click(); return true } return false })), 'default-cleanup: delete clicked in menu')
  ok(await until(async () => B.page.evaluate(() => { const b = document.querySelector('.modal .acts button.danger'); if (b) { b.click(); return true } return false })), 'default-cleanup: delete confirmed')
  ok(await until(async () => !(((await api('/api/prefs/global')).data || {})['offidia:default-doc'])), 'default-cleanup: synced default cleared on delete')
  ok(await until(async () => !((await api('/api/docs')).docs || []).some((d) => d.docId === doc3Id)), 'default-cleanup: default notebook deleted')
  ok(await until(async () => B.page.evaluate(() => { const b = document.querySelector('.modal .acts button'); if (b) { b.click(); return true } return false })), 'default-cleanup: modal closed')

  // ---- 9. Local draft migration ----
  await A.x(`(() => { const d = JSON.parse(JSON.stringify(S.doc)); d.pages = d.pages.map((p) => p.id === '${homeId}' ? { ...p, blocks: [{ id: 'b-draftmark', type: 'p', html: 'DRAFT-MIGRATE-MARK' }, ...(p.blocks || [])] } : p); lsSet('offidia:draft:' + d.docId, { at: Date.now(), body: JSON.stringify(d) }) })()`)
  await A.page.reload()
  await A.page.waitForFunction(() => !!window.offidia && !!window.__x)
  await A.page.waitForSelector('.ws-name') // Shell built: status.mongo is already true at probe time, before buildShell()
  ok(await until(async () => (await A.status()).mongo), 'draft-migrate: mongo reconnected after reload')
  ok(await until(async () => (await apiText('/api/docs/' + encodeURIComponent(docId))).includes('DRAFT-MIGRATE-MARK')), 'draft-migrate: local draft flushed to MongoDB')
  eq('draft-migrate: local draft key cleared', await A.x(`lsGet('offidia:draft:' + '${docId}', null)`), null)

  // ---- 11. Server-mode new notebook: created in MongoDB immediately, no file dialog ----
  const startNb = async () => { await B.x('startNewDocument()'); return B.x('S.doc.docId') }
  const nb1Id = await startNb()
  ok(nb1Id && nb1Id !== docId, 'new-nb: distinct id without file dialog')
  ok((await B.status()).mongo, 'new-nb: still connected to MongoDB')
  eq('new-nb: last-doc set', await B.x(`lsGet('offidia:last-doc', '')`), nb1Id)
  ok(await until(async () => ((await api('/api/docs')).docs || []).some((d) => d.docId === nb1Id)), 'new-nb: listed in GET /api/docs')
  const nbStatusText = await B.page.evaluate(() => document.querySelector('.status')?.textContent || '')
  ok(!nbStatusText.includes('Not connected to a file'), 'new-nb: status never says file', nbStatusText)
  const nb2Id = await startNb()
  ok(nb2Id && nb2Id !== nb1Id, 'new-nb2: second blank notebook distinct')
  ok(await until(async () => ((await api('/api/docs')).docs || []).some((d) => d.docId === nb2Id)), 'new-nb2: listed in GET /api/docs')
  await B.page.reload()
  await B.page.waitForFunction(() => !!window.offidia && !!window.__x)
  await B.page.waitForSelector('.ws-name') // Shell built: status.mongo is already true at probe time, before buildShell()
  ok(await until(async () => (await B.status()).mongo && (await B.doc()).docId === nb2Id), 'new-nb: reload opens last notebook')
  ok(await B.x("mongoSwitchDoc('" + nb1Id + "')"), 'new-nb: switch back works')
  eq('new-nb: last-doc back to first', await B.x(`lsGet('offidia:last-doc', '')`), nb1Id)
  await B.x(`MONGO.on = false; MONGO.down = true; MONGO.auth = true; mongoRetryBoot = async () => false`)
  const downBefore = await B.x('S.doc.docId')
  await B.x('startNewDocument()')
  eq('down: current notebook unchanged', await B.x('S.doc.docId'), downBefore)
  ok(!((await api('/api/docs')).docs || []).some((d) => d.docId !== nb1Id && d.docId !== nb2Id && d.docId !== docId), 'down: no local-only notebook created on server')
  await B.page.reload()
  await B.page.waitForFunction(() => !!window.offidia && !!window.__x)
  await B.page.waitForSelector('.ws-name') // Shell built: status.mongo is already true at probe time, before buildShell()
  ok(await until(async () => (await B.status()).mongo && (await B.doc()).docId === nb1Id), 'down: reload reconnects to last notebook')

  eq('new-nb: not detached', await B.x('S.detached'), false)
  await B.x(`MONGO.on = false; MONGO.auth = true; MONGO.down = false; mongoRetryBoot = async () => false`)
  const authBefore = await B.x('S.doc.docId')
  await B.x('startNewDocument()')
  eq('auth-down: current notebook unchanged', await B.x('S.doc.docId'), authBefore)
  await B.page.reload()
  await B.page.waitForFunction(() => !!window.offidia && !!window.__x)
  await B.page.waitForSelector('.ws-name') // Shell built: status.mongo is already true at probe time, before buildShell()
  ok(await until(async () => (await B.status()).mongo && (await B.doc()).docId === nb1Id), 'auth-down: reload reconnects to last notebook')

  // Auto-save switch: a failed flush must not trap the user — edits ride as the server draft, switch/new proceeds
  const beforeId = await B.x('S.doc.docId')
  await B.x(`S.doc.title = 'dirty title'; F.error = new Error('forced flush failure'); flush = async () => {}`)
  await B.x('startNewDocument()')
  const afterId = await B.x('S.doc.docId')
  ok(afterId !== beforeId, 'autosave: new notebook starts despite failed flush', [beforeId, afterId])
  ok(await B.x(`mongoSwitchDoc('${beforeId}')`), 'autosave: switch back to drafted notebook')
  eq('autosave: drafted edit restored', await B.x('S.doc.title'), 'dirty title') // No reload here: the restored draft leaves the doc dirty by design (flush pending), which blocks unload

  // Probe retry: first health attempt fails (cold tunnel · waking radio), second succeeds — boot must not stick in down state
  await B.x(`MONGO.on = false; MONGO.down = true`)
  eq('probe: retries once after a failed health check', await B.x(`(async () => { let n = 0; const orig = window.fetch; window.fetch = (u, o) => { if (String(u).includes('/api/health') && ++n === 1) return Promise.reject(new TypeError('Failed to fetch')); return orig(u, o) }; try { const r = await mongoProbe(); return [r, n, MONGO.on] } finally { window.fetch = orig } })()`), [true, 2, true])
  eq('probe: two retries then down', await B.x(`(async () => { let n = 0; const orig = window.fetch; window.fetch = (u, o) => { if (String(u).includes('/api/health')) { n++; return Promise.reject(new TypeError('Failed to fetch')) } return orig(u, o) }; try { return [await mongoProbe(), n, MONGO.down] } finally { window.fetch = orig } })()`), [false, 3, true])

  // ---- 8b. Trash state persistence: state-only moves must PUT (page hash includes state), reload must not resurrect; server assembly repairs orphan meta entries ----
  const brokenId = 'test-broken-' + process.pid
  const impB = await jpost(`/api/docs/${encodeURIComponent(brokenId)}/import`, { doc: { format: 'offidia/notes', version: 1, docId: brokenId, title: 'Broken', home: 'p-broken-home', modified: new Date().toISOString(), pages: [
    { id: 'p-broken-home', title: 'Home', blocks: [{ id: 'bbh', type: 'p', html: 'home' }] },
    { id: 'p-broken-victim', title: 'Victim', parent: 'p-broken-home', blocks: [{ id: 'bbv', type: 'p', html: 'BROKEN-MARK' }] },
    { id: 'p-broken-child', title: 'Child', parent: 'p-broken-victim', blocks: [{ id: 'bbc', type: 'p', html: 'child' }] }] } })
  ok(impB.status === 200, 'broken: doc imported', impB)
  const baseB = await api(`/api/docs/${encodeURIComponent(brokenId)}`)
  const curB = baseB.doc
  const putB = await jpost(`/api/docs/${encodeURIComponent(brokenId)}/meta`, { baseRev: baseB.rev, meta: { title: curB.title, icon: curB.icon, home: curB.home, modified: curB.modified, trashDays: curB.trashDays, people: curB.people, emojis: curB.emojis, trashEntries: [{ id: 't-broken-reg', root: 'p-broken-victim', at: new Date().toISOString(), from: 'p-broken-home', pos: 0 }], templatesEntries: [], assetsManifest: baseB.assetsManifest } }, 'PUT')
  ok(putB.status === 200, 'broken: meta-only trash claim PUT ok', putB)
  const gotB = (await api(`/api/docs/${encodeURIComponent(brokenId)}`)).doc
  const brokEntry = (gotB.trash || []).find((e) => e.id === 't-broken-reg')
  ok(!gotB.pages.some((p) => p.id === 'p-broken-victim' || p.id === 'p-broken-child'), 'broken GET: victim+child not live (assembly claims subtree)')
  ok(!!brokEntry && brokEntry.pages[0]?.id === 'p-broken-victim' && brokEntry.pages.some((p) => p.id === 'p-broken-child'), 'broken GET: victim root-first in trash entry with child', brokEntry && brokEntry.pages.map((p) => p.id))
  const gotB2 = (await api(`/api/docs/${encodeURIComponent(brokenId)}`)).doc
  ok(!gotB2.pages.some((p) => p.id === 'p-broken-victim') && (gotB2.trash || []).some((e) => e.id === 't-broken-reg' && e.pages.some((p) => p.id === 'p-broken-victim')), 'broken GET again: repair persisted, still trashed')
  ok((await apiStatus(`/api/docs/${encodeURIComponent(brokenId)}`, { method: 'DELETE' })).status === 200, 'broken: cleanup delete')

  const trashDocId = 'test-trash-' + process.pid
  const impT = await jpost(`/api/docs/${encodeURIComponent(trashDocId)}/import`, { doc: { format: 'offidia/notes', version: 1, docId: trashDocId, title: 'Trash Regression', home: 'p-trash-home', modified: new Date().toISOString(), pages: [
    { id: 'p-trash-home', title: 'Home', blocks: [{ id: 'bth', type: 'p', html: 'home' }] },
    { id: 'p-trash-victim', title: 'Victim', parent: 'p-trash-home', blocks: [{ id: 'btv', type: 'p', html: 'TRASH-REG-MARK' }] },
    { id: 'p-trash-child', title: 'Child', parent: 'p-trash-victim', blocks: [{ id: 'btc', type: 'p', html: 'child' }] }] } })
  ok(impT.status === 200, 'trashreg: doc imported', impT)
  ok(await A.x(`mongoSwitchDoc('${trashDocId}')`), 'trashreg: switched')
  await A.x(`window.offidia.setMode('edit')`)
  const entryId = await A.x(`window.offidia.trash.add('p-trash-victim')`)
  ok(!!entryId, 'trashreg: trash.add returned entry id', entryId)
  await A.x('flush()')
  ok(await until(async () => !(await A.status()).dirty), 'trashreg: clean after flush')
  ok(await until(async () => { const d = (await api(`/api/docs/${encodeURIComponent(trashDocId)}`)).doc; return d && !d.pages.some((p) => p.id === 'p-trash-victim') && (d.trash || []).some((e) => e.id === entryId && e.pages[0]?.id === 'p-trash-victim' && e.pages.some((p) => p.id === 'p-trash-child')) }), 'trashreg: subtree persisted as trash in Mongo')
  await openMongo(A)
  ok(!(await A.doc()).pages.some((p) => p.id === 'p-trash-victim'), 'trashreg reload: victim not live')
  ok(await A.x(`offidia.isTrashed('p-trash-victim') && offidia.isTrashed('p-trash-child')`), 'trashreg reload: victim+child trashed')
  await A.x(`window.offidia.setMode('edit')`)
  ok(await A.x(`window.offidia.trash.restore('${entryId}')`), 'trashreg: restore returns true')
  await A.x('flush()')
  ok(await until(async () => { const d = (await api(`/api/docs/${encodeURIComponent(trashDocId)}`)).doc; return d && d.pages.some((p) => p.id === 'p-trash-victim') && !(d.trash || []).some((e) => e.root === 'p-trash-victim') }), 'trashreg: restore persisted live in Mongo')
  await openMongo(A)
  ok((await A.doc()).pages.some((p) => p.id === 'p-trash-victim' && p.parent === 'p-trash-home') && !(await A.x(`offidia.isTrashed('p-trash-victim')`)), 'trashreg reload: victim live at original parent, not trashed')
  ok(await A.x(`mongoSwitchDoc('${docId}')`), 'trashreg: switched back')

  // ---- 9. meta-rev ETag + SSE push: unchanged rev answers 304, a persisted write pushes a rev event ----
  const mr1 = await fetch(base + `/api/docs/${encodeURIComponent(docId)}/meta-rev`)
  ok(mr1.status === 200 && (mr1.headers.get('etag') || '').length > 2, 'meta-rev: ETag header present', mr1.headers.get('etag'))
  const mrRev = (await mr1.json()).rev
  const mr2 = await fetch(base + `/api/docs/${encodeURIComponent(docId)}/meta-rev`, { headers: { 'if-none-match': `"${mrRev}"` } })
  ok(mr2.status === 304 && !(await mr2.text()), 'meta-rev: matching If-None-Match answers 304 empty')
  ok((await A.x('pace().poll')) >= 20000, 'poll: mongo fallback poll at least 20s', await A.x('pace().poll'))
  const sseCtl = new AbortController()
  const sseRes = await fetch(base + `/api/docs/${encodeURIComponent(docId)}/events`, { signal: sseCtl.signal })
  ok(sseRes.status === 200 && (sseRes.headers.get('content-type') || '').includes('text/event-stream'), 'events: SSE stream opens', sseRes.status)
  const sseRead = (async () => { const rd = sseRes.body.getReader(); const dc = new TextDecoder(); let acc = ''; while (!acc.includes('event: rev')) { const { done, value } = await rd.read(); if (done) break; acc += dc.decode(value, { stream: true }) } return acc })()
  const curDoc = (await api('/api/docs/' + encodeURIComponent(docId))).doc
  await jpost(`/api/docs/${encodeURIComponent(docId)}/meta`, { baseRev: mrRev, meta: { title: 'SSE Title Probe', icon: curDoc.icon, home: curDoc.home, modified: curDoc.modified, trashDays: curDoc.trashDays, people: curDoc.people, emojis: curDoc.emojis, trashEntries: (curDoc.trash || []).map(({ pages: _p, ...e }) => e), templatesEntries: (curDoc.templates || []).map(({ pages: _p, ...e }) => e), assetsManifest: asm.assetsManifest } }, 'PUT')
  const sseGot = await Promise.race([sseRead, sleep(6000).then(() => '')])
  ok(sseGot.includes('event: rev'), 'events: persisted meta write pushes rev event', sseGot.slice(0, 120))
  sseCtl.abort()

  ok(!A.errs.length && !B.errs.length && !C.errs.length, 'no console errors', [...A.errs, ...B.errs, ...C.errs].slice(0, 3))
  await B.ctx.close(); await C.ctx.close(); await A.ctx.close()
})().catch(async (e) => { H.bump('exception: ' + (e && e.stack || e)) }).finally(async () => {
  try { if (bot) bot.kill('SIGTERM') } catch { /* Ignore */ }
  try { spawnSync(process.env.HOME + '/.bun/bin/bun', ['run', 'src/drop.ts'], { cwd: SERVER_DIR, env: { ...process.env, MONGODB_URI: `mongodb://127.0.0.1:27017/${DB_NAME}`, OFFIDIA_CONFIRM_DROP: DB_NAME }, stdio: 'ignore' }) } catch { /* Ignore */ }
  await H.closeAll()
  process.exit(H.fails() ? 1 : 0)
})
