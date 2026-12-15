// Server saving (WebDAV): uploading offidia.html to a WebDAV server and opening it over http(s) saves there with PUT (sync-dav.js).
// Runs a fake server (http://dav.test/notes.html) by intercepting page requests (no network). It follows the shape of a real server:
// DAV headers on OPTIONS · ETag · Last-Modified · conditional PUT with If-Match (412 on mismatch).
// Also imitates how servers differ: a server whose compression changes the ETag ("…-gzip" · W/"…"), a server that cannot honor If-Match, a server without an ETag,
// read-only servers, servers requiring login. Login is faked with cookies. Like HTTP authentication the browser already holds, credentials ride on requests
// that carry them (credentials: same-origin) and not on requests that do not (omit).
// What is checked: connecting without asking on open, editing → conditional PUT, reflecting saves from elsewhere, conflicts, disconnect → not reconnecting on next open → reconnect via the connect guide,
// when the server side is newer, an update writing to the server and reopening, a non-DAV server, not sending a request that would raise a login window on open.
const H = require('./lib/harness'), { ok, eq } = H
const { pathToFileURL } = require('node:url')
const IGNORE = /ERR_NAME_NOT_RESOLVED|ERR_INTERNET_DISCONNECTED|ERR_FILE_NOT_FOUND|status of (401|403|404|405|412)/
const ORIGIN = 'http://dav.test', PAGE = ORIGIN + '/notes.html'
const SECURE = 'https://dav.test' // File writing (File System Access) opens only on a secure origin
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
async function until(fn, ms = 9000) { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await fn()) return true; await sleep(40) } return false }
const DOC_OPEN = 'id="offidia-doc">'
function docBlock(html) { const i = html.indexOf(DOC_OPEN); if (i < 0) return null; const a = i + DOC_OPEN.length; return html.slice(a, html.indexOf('</script>', a)).trim() }
const docOf = (html) => { try { return JSON.parse(docBlock(html)) } catch { return null } }
function withDoc(html, doc) { const i = html.indexOf(DOC_OPEN) + DOC_OPEN.length, j = html.indexOf('</script>', i); return html.slice(0, i) + '\n' + JSON.stringify(doc).replace(/</g, '\\u003c') + '\n' + html.slice(j) }
const retitle = (html, title) => { const d = docOf(html); d.title = title; d.modified = new Date().toISOString(); return withDoc(html, d) }
const SHELL = H.targetHtml({ hook: true })

// ---- Fake WebDAV server ----
// opt: gzipTag (a -gzip after the ETag on GET · HEAD, matched with the original ETag on PUT — Apache mod_deflate) · weakTag (W/"…" — nginx gzip)
// brokenIfMatch (always 412 when If-Match is present) · noEtag (Last-Modified only) · putEtag (a new ETag in the PUT response) · readonly (PUT 403)
// noDav (OPTIONS 405 — not a DAV server) · authAll (login on every request) · authWrite (login on requests other than GET · HEAD)
function fakeDav(html, opt = {}) {
  const D = { content: html, seq: 1, mtime: Date.parse('2026-12-01T00:00:00Z'), log: [], opt, beforePut: null, beforeHead: null, navContent: null }
  D.raw = () => `"t${D.seq}"`
  D.change = (content) => { D.content = content; D.seq++; D.mtime += 1000 } // Last-Modified is in seconds, so +1s each change
  const meta = () => {
    const o = D.opt, h = { 'content-type': 'text/html; charset=utf-8', 'last-modified': new Date(D.mtime).toUTCString() }
    if (!o.noEtag) h.etag = o.gzipTag ? `"t${D.seq}-gzip"` : o.weakTag ? `W/"t${D.seq}"` : D.raw()
    return h
  }
  const head = () => { // HEAD gives the content length like a real server (no body)
    // Only for the HEAD right after our PUT (not the watcher's HEAD): as if saved elsewhere between PUT and HEAD
    if (D.beforeHead && D.justPut) { const f = D.beforeHead; D.beforeHead = null; f() }
    D.justPut = false
    return { ...meta(), 'content-length': String(Buffer.byteLength(D.content)) }
  }
  D.handle = async (route) => {
    const req = route.request(), url = new URL(req.url()), m = req.method(), hdr = await req.allHeaders(), o = D.opt
    const authed = /(^|;\s*)auth=1/.test(hdr.cookie || '')
    D.log.push({ m, path: url.pathname, authed, ifMatch: hdr['if-match'] || '', nav: req.isNavigationRequest(), at: Date.now() })
    if (url.pathname !== '/notes.html') return route.fulfill({ status: 404, body: 'not found' })
    if ((o.authAll || (o.authWrite && m !== 'GET' && m !== 'HEAD')) && !authed) return route.fulfill({ status: 401, body: 'unauthorized' })
    if (m === 'OPTIONS') return o.noDav ? route.fulfill({ status: 405, body: '' }) : route.fulfill({ status: 200, headers: { dav: '1,2', allow: 'OPTIONS, GET, HEAD, PUT, DELETE, PROPFIND' }, body: '' })
    if (m === 'HEAD') return route.fulfill({ status: 200, headers: head(), body: '' })
    if (m === 'GET') return route.fulfill({ status: 200, headers: meta(), body: (req.isNavigationRequest() && D.navContent) || D.content })
    if (m === 'PUT') {
      if (D.beforePut) { const f = D.beforePut; D.beforePut = null; f() } // as if saved just before, from what is different
      if (o.readonly) return route.fulfill({ status: 403, body: 'read only' })
      const im = hdr['if-match']
      if (im && (o.brokenIfMatch || im !== D.raw())) return route.fulfill({ status: 412, body: 'precondition failed' })
      D.change(req.postDataBuffer().toString('utf8'))
      D.justPut = true
      return route.fulfill({ status: 204, headers: o.putEtag ? { etag: D.raw() } : {}, body: '' })
    }
    return route.fulfill({ status: 405, body: '' })
  }
  D.count = (m) => D.log.filter((l) => l.m === m).length
  D.puts = () => D.log.filter((l) => l.m === 'PUT')
  return D
}

const browser = { b: null }
// secure: keeps the file picker on an https origin (a browser that can write files). Otherwise http with no picker (like Firefox · Safari)
async function session(D, { cookie = false, secure = false } = {}) {
  if (!browser.b) browser.b = await H.chromium.launch()
  const origin = secure ? SECURE : ORIGIN
  const ctx = await browser.b.newContext({ viewport: { width: 1300, height: 900 } })
  if (!secure) await ctx.addInitScript(H.noPicker)
  if (cookie) await ctx.addCookies([{ name: 'auth', value: '1', url: origin }])
  await ctx.route(origin + '/**', D.handle)
  const page = await ctx.newPage(); page.setDefaultTimeout(9000)
  const errs = H.watchErrors(page, { ignore: IGNORE })
  page.on('dialog', (d) => d.dismiss().catch(() => {}))
  const T = {
    ctx, page, errs,
    async open() { await page.goto(origin + '/notes.html'); await page.waitForFunction(() => !!window.offidia) },
    status: () => page.evaluate(() => window.offidia.status()),
    x: (s) => page.evaluate((e) => window.__x(e), s),
    docStr: () => page.evaluate(() => JSON.stringify(window.offidia.doc())),
    addText: (t) => page.evaluate((x) => { const d = window.offidia.doc(); const p = d.pages.find((q) => q.id === d.home); p.blocks.unshift({ id: 'm-' + Math.random().toString(36).slice(2, 8), type: 'p', html: x }); return window.offidia.loadDoc(d) }, t),
    idle: () => page.waitForFunction(() => { const s = window.offidia.status(); return !s.dirty && !window.__x('F.writing') }), // read the new version through after the PUT
    toastText: () => page.evaluate(() => (document.querySelector('.toast:not([hidden])') || {}).textContent || ''),
    ls: (k) => page.evaluate((x) => JSON.parse(localStorage.getItem(x) || 'null'), k),
  }
  return T
}

;(async () => {
  // ==== 1. Basic: connect without asking on open, edits are conditional PUTs ====
  {
    const D = fakeDav(SHELL)
    const T = await session(D), { page } = T
    await T.open()
    ok(await until(async () => (await T.status()).dav), 'boot: connects to the WebDAV server without asking')
    const opts = D.log.filter((l) => l.m === 'OPTIONS')
    ok(opts.length === 1 && !opts[0].authed, 'boot: one OPTIONS probe, sent without credentials', opts)
    eq('boot: stays in view mode', (await T.status()).mode, 'view')
    eq('boot: no PUT just for connecting', D.count('PUT'), 0)
    eq('boot: no carried-over banner for its own file', await T.x('S.carried'), null)

    await page.evaluate(() => window.offidia.setMode('edit'))
    await page.waitForSelector('body.editing')
    ok(/dav\.test · notes\.html/.test(await page.textContent('.status')), 'status: shows "host · file name"', await page.textContent('.status'))

    const tag0 = D.raw()
    await T.addText('MARK-ONE')
    ok(await until(() => D.content.includes('MARK-ONE')), 'edit: change PUT to the server')
    eq('edit: PUT carries If-Match with the last seen ETag', D.puts()[0].ifMatch, tag0)
    ok(D.content.startsWith('<!DOCTYPE html>') && docOf(D.content), 'edit: server holds a complete offidia HTML file')
    await page.waitForFunction(() => !window.offidia.status().dirty)
    ok(/Saved/.test(await page.textContent('.status')), 'edit: status returns to Saved', await page.textContent('.status'))
    eq('edit: no draft left once saved', await T.ls('offidia:draft:' + docOf(SHELL).docId), null)

    // The second edit uses the new ETag after the first PUT (no ETag in the PUT response, so it was read with HEAD)
    const tag1 = D.raw()
    await T.addText('MARK-TWO')
    ok(await until(() => D.content.includes('MARK-TWO')), 'edit 2: saved')
    eq('edit 2: If-Match is the ETag read back after the first PUT', D.puts()[1].ifMatch, tag1)

    // Saved elsewhere → the watcher loads it
    await T.idle()
    D.change(D.content.replace('MARK-TWO', 'MARK-REMOTE'))
    ok(await until(async () => (await T.docStr()).includes('MARK-REMOTE')), 'remote: change saved elsewhere appears here')
    ok(/Loaded changes from the server/.test(await T.toastText()), 'remote: toast says it came from the server', await T.toastText())

    // Conflict: saved elsewhere just before → 412 → banner → overwrite with my version
    D.beforePut = () => D.change(D.content.replace('MARK-REMOTE', 'MARK-OTHER'))
    await T.addText('MARK-MINE')
    await page.waitForSelector('.banner:not([hidden]) button.primary')
    ok(/dav\.test · notes\.html was changed elsewhere/.test(await page.textContent('.banner')), 'conflict: banner names the server file', await page.textContent('.banner'))
    ok(/Conflict with server/.test(await page.textContent('.status')), 'conflict: status says Conflict with server', await page.textContent('.status'))
    ok(!D.content.includes('MARK-MINE'), "conflict: the other save was not overwritten silently")
    await page.screenshot({ path: H.tmp('shot-dav-conflict.png'), clip: { x: 0, y: 0, width: 1300, height: 120 } })
    await page.click('.banner button.primary')
    ok(await until(() => D.content.includes('MARK-MINE') && !D.content.includes('MARK-OTHER')), 'conflict: Overwrite with my version writes my version')

    // While reading the new version with HEAD (no ETag in the PUT response), saved elsewhere (unconditionally) → different size, noticed and loaded
    await T.idle()
    D.beforeHead = () => D.change(D.content.replace('MARK-MINE', 'MARK-SNEAK'))
    await T.addText('MARK-GAP')
    ok(await until(async () => (await T.docStr()).includes('MARK-SNEAK')), 'gap: a save between our PUT and HEAD is noticed and loaded')
    ok(D.content.includes('MARK-SNEAK'), 'gap: the sneaked-in save is not overwritten')
    await T.idle()
    D.content = D.content.replace('MARK-SNEAK', 'MARK-MINE'); D.seq++; D.mtime += 1000 // restore the text the later step sees
    ok(await until(async () => (await T.docStr()).includes('MARK-MINE')), 'gap: back to MARK-MINE for the next steps')

    // Refresh: remember edit mode, reconnect and edit
    await page.waitForFunction(() => !window.offidia.status().dirty)
    await T.open()
    ok(await until(async () => { const s = await T.status(); return s.dav && s.mode === 'edit' }), 'reload: reconnects and returns to edit mode')
    ok((await T.docStr()).includes('MARK-MINE'), 'reload: page shows the saved content')

    // Disconnect → do not reconnect on next open → editing shows the connect guide → connect to the server
    await page.click('.status'); await page.waitForSelector('.menu.conn-menu')
    ok(/Disconnect from server/.test(await page.textContent('.menu.conn-menu')), 'menu: offers Disconnect from server')
    await page.click('.menu.conn-menu .item:has-text("Disconnect from server")')
    await page.waitForFunction(() => !window.offidia.status().connected)
    eq('disconnect: remembered for this address', await T.ls('offidia:dav-off:/notes.html'), true)
    await T.x("setMode('view')")
    await T.open()
    await sleep(800)
    const s1 = await T.status()
    ok(!s1.connected && s1.mode === 'view', 'reload after disconnect: does not reconnect on its own', s1)
    ok(/Not connected to the server/.test(await page.textContent('.status')), 'reload after disconnect: status says Not connected to the server', await page.textContent('.status'))
    await page.click('.mode-btn')
    await page.waitForSelector('.modal .acts button:has-text("Connect to server")')
    ok(/accepts file writes over WebDAV/.test(await page.textContent('.modal')) && /notes\.html/.test(await page.textContent('.modal')), 'connect dialog: explains saving to this server file', await page.textContent('.modal'))
    ok(await page.$('.modal .acts button:has-text("Edit without connecting")'), 'connect dialog: edit without connecting is offered')
    await page.click('.modal .acts button:has-text("Connect to server")')
    ok(await until(async () => { const s = await T.status(); return s.dav && s.mode === 'edit' }), 'connect dialog: connects and enters edit mode')
    eq('connect dialog: forgets the disconnected mark', await T.ls('offidia:dav-off:/notes.html'), null)

    // Update: write the new app into this file on the server and reopen
    const before = D.content
    const next = SHELL.replace('<title>', '<!-- NEW-APP-BUILD --><title>')
    await T.addText('MARK-BEFORE-UPDATE')
    await page.evaluate((html) => window.__x('updInstall')(html, '9.9.9'), next)
    ok(await until(() => D.content.includes('NEW-APP-BUILD')), 'update: new app written to the server file')
    ok(D.content.includes('MARK-BEFORE-UPDATE') && docOf(D.content).pages.length === docOf(before).pages.length, 'update: document kept in the new file')
    ok(await until(() => D.log.some((l) => l.nav && l.at > D.puts().pop().at)), 'update: page reloads from the server')
    await page.waitForFunction(() => !!window.offidia)
    ok(await until(async () => (await T.status()).dav), 'update: reconnects after reload')
    ok(!T.errs.length, 'basic: no console errors', T.errs.slice(0, 8))
    await T.ctx.close()
  }

  // ==== 2. When the server side is newer: saved elsewhere after receiving the page → load without asking, and do not treat it as "Carried-over Document" ====
  {
    const D = fakeDav(retitle(SHELL, 'SERVER-NEWER'))
    D.navContent = SHELL
    const T = await session(D)
    await T.open()
    ok(await until(async () => (await T.status()).dav), 'newer on server: connects')
    ok(await until(async () => JSON.parse(await T.docStr()).title === 'SERVER-NEWER'), 'newer on server: loads the server content')
    eq('newer on server: not treated as a carried-over document', await T.x('S.carried'), null)
    eq('newer on server: nothing written back', D.count('PUT'), 0)
    ok(!T.errs.length, 'newer: no console errors', T.errs.slice(0, 8))
    await T.ctx.close()
  }

  // ==== 3. A server whose compression changes the ETag (Apache mod_deflate: "…-gzip") ====
  {
    const D = fakeDav(SHELL, { gzipTag: true })
    const T = await session(D)
    await T.open()
    ok(await until(async () => (await T.status()).dav), 'gzip etag: connects')
    await T.addText('MARK-GZ')
    ok(await until(() => D.content.includes('MARK-GZ')), 'gzip etag: saved')
    eq('gzip etag: If-Match is the original ETag without -gzip', D.puts()[0].ifMatch, '"t1"')
    eq('gzip etag: no 412 round trip', D.puts().length, 1)
    await T.addText('MARK-GZ2')
    ok(await until(() => D.content.includes('MARK-GZ2')) && D.puts().length === 2, 'gzip etag: next save also goes straight through')
    ok(!T.errs.length, 'gzip: no console errors', T.errs.slice(0, 8))
    await T.ctx.close()
  }

  // ==== 4. A server that cannot honor If-Match (W/ ETag, always 412 with a condition) → switch to a check just before writing ====
  {
    const D = fakeDav(SHELL, { weakTag: true, brokenIfMatch: true })
    const T = await session(D)
    await T.open()
    ok(await until(async () => (await T.status()).dav), 'broken If-Match: connects')
    await T.addText('MARK-W1')
    ok(await until(() => D.content.includes('MARK-W1')), 'broken If-Match: still saves')
    const p = D.puts()
    ok(p.length === 2 && p[0].ifMatch === '"t1"' && p[1].ifMatch === '', 'broken If-Match: one 412, then retried without If-Match', p)
    eq('broken If-Match: no conflict shown', (await T.status()).conflict, null)
    await T.addText('MARK-W2')
    ok(await until(() => D.content.includes('MARK-W2')), 'broken If-Match: next save works')
    await T.idle()
    const last = D.log.slice(D.log.indexOf(D.puts().pop()) - 1)
    ok(D.puts().pop().ifMatch === '' && last[0].m === 'HEAD', 'broken If-Match: later saves check with HEAD first, no If-Match', last.slice(0, 2))
    // The pre-write check also catches a save elsewhere: an edit after the server changed becomes a conflict instead of overwriting
    // (Rarely, if the watcher loads the server's content before the edit, saving lands on top of it. Either way the other save survives.)
    D.change(D.content.replace('MARK-W2', 'MARK-W-OTHER'))
    await T.addText('MARK-W3')
    const merged = () => D.content.includes('MARK-W-OTHER') && D.content.includes('MARK-W3')
    ok(await until(async () => (await T.status()).conflict === 'both' || merged()), 'broken If-Match: a save made elsewhere turns into a conflict', await T.status())
    ok(D.content.includes('MARK-W-OTHER'), 'broken If-Match: the other save was not overwritten')
    ok(!T.errs.length, 'broken: no console errors', T.errs.slice(0, 8))
    await T.ctx.close()
  }

  // ==== 5. A server without an ETag (Last-Modified only) ====
  {
    const D = fakeDav(SHELL, { noEtag: true })
    const T = await session(D)
    await T.open()
    ok(await until(async () => (await T.status()).dav), 'no etag: connects')
    await T.addText('MARK-LM')
    ok(await until(() => D.content.includes('MARK-LM')), 'no etag: saved')
    eq('no etag: PUT without If-Match', D.puts()[0].ifMatch, '')
    await T.idle()
    D.change(D.content.replace('MARK-LM', 'MARK-LM-REMOTE'))
    ok(await until(async () => (await T.docStr()).includes('MARK-LM-REMOTE')), 'no etag: change elsewhere detected by Last-Modified')
    ok(!T.errs.length, 'no etag: no console errors', T.errs.slice(0, 8))
    await T.ctx.close()
  }

  // ==== 6. Read-only: PUT 403 → disconnect and keep a temporary copy ====
  {
    const D = fakeDav(SHELL, { readonly: true })
    const T = await session(D), { page } = T
    await T.open()
    ok(await until(async () => (await T.status()).dav), 'read-only: connects (OPTIONS still says DAV)')
    await page.evaluate(() => window.offidia.setMode('edit'))
    await T.addText('MARK-RO')
    await page.waitForFunction(() => !window.offidia.status().connected)
    ok(/You don't have permission to save to the server/.test(await T.toastText()), 'read-only: toast explains', await T.toastText())
    ok(await until(async () => JSON.stringify(await T.ls('offidia:draft:' + docOf(SHELL).docId) || '').includes('MARK-RO')), 'read-only: unsaved edit kept as a draft')
    ok(!D.content.includes('MARK-RO'), 'read-only: server file unchanged')
    ok(!T.errs.length, 'read-only: no console errors', T.errs.slice(0, 8))
    await T.ctx.close()
  }

  // ==== 7. Not a DAV server: do not connect, do not write ====
  {
    const D = fakeDav(SHELL, { noDav: true })
    const T = await session(D), { page } = T
    await T.open()
    await page.waitForFunction(() => window.__x('DAV.state') === 'no')
    ok(!(await T.status()).connected, 'no DAV: not connected')
    await page.evaluate(() => window.offidia.setMode('edit'))
    await page.waitForSelector('body.editing')
    await T.addText('MARK-NODAV')
    await sleep(1500)
    eq('no DAV: nothing PUT', D.count('PUT'), 0)
    eq('no DAV: probed once', D.count('OPTIONS'), 1)
    // Ctrl+S in a browser that cannot write files downloads a copy as before (no cloud dialog)
    const dl = page.waitForEvent('download', { timeout: 5000 }).catch(() => null)
    await T.x('saveNow()')
    ok(await dl, 'no DAV: Ctrl+S downloads a copy')
    eq('no DAV: no dialog opened', await page.evaluate(() => !!document.querySelector('.modal-back')), false)
    ok(!T.errs.length, 'no DAV: no console errors', T.errs.slice(0, 8))
    await T.ctx.close()
  }

  // ==== 8. Login: the page was also opened logged in (the browser holds the credentials) → connect as-is on open ====
  {
    const D = fakeDav(SHELL, { authAll: true })
    const T = await session(D, { cookie: true })
    await T.open()
    ok(await until(async () => (await T.status()).dav), 'auth everywhere: connects at boot with the browser\'s credentials')
    const o = D.log.filter((l) => l.m === 'OPTIONS' || l.m === 'HEAD').slice(0, 3).map((l) => l.m + (l.authed ? '+auth' : ''))
    eq('auth everywhere: probe without credentials first, then with them', o, ['OPTIONS', 'HEAD', 'OPTIONS+auth'])
    await T.addText('MARK-AUTH')
    ok(await until(() => D.content.includes('MARK-AUTH')), 'auth everywhere: saves')
    ok(!T.errs.length, 'auth everywhere: no console errors', T.errs.slice(0, 8))
    await T.ctx.close()
  }

  // ==== 9. Login: read is open to anyone, writes (OPTIONS · PUT) need login → on open, send no request that would raise a login window; ask when editing ====
  {
    const D = fakeDav(SHELL, { authWrite: true })
    const T = await session(D), { page } = T
    await T.open()
    await page.waitForFunction(() => window.__x('DAV.state') === 'auth')
    ok(!(await T.status()).connected, 'auth for writes: not connected at boot')
    ok(D.log.every((l) => l.m !== 'OPTIONS' || !l.authed) && D.count('OPTIONS') === 1, 'auth for writes: no credentialed request at boot (no browser login prompt)', D.log.map((l) => l.m))
    await T.ctx.addCookies([{ name: 'auth', value: '1', url: ORIGIN }]) // as if the user logged in at the browser's login window
    await page.evaluate(() => window.offidia.setMode('edit'))
    ok(await until(async () => { const s = await T.status(); return s.dav && s.mode === 'edit' }), 'auth for writes: entering edit asks the server again and connects')
    await T.addText('MARK-AUTHW')
    ok(await until(() => D.content.includes('MARK-AUTHW')), 'auth for writes: saves after login')
    ok(!T.errs.length, 'auth for writes: no console errors', T.errs.slice(0, 8))
    await T.ctx.close()
  }

  // ==== 10. A browser that can write files (https) · login required for writes · cancel the login window → ask the server only once and go to the file connect guide ====
  {
    const D = fakeDav(SHELL, { authWrite: true })
    const T = await session(D, { secure: true }), { page } = T
    await T.open()
    ok(await page.evaluate(() => typeof window.showOpenFilePicker === 'function'), 'https: the browser can write files (secure origin)')
    await page.waitForFunction(() => window.__x('DAV.state') === 'auth')
    const before = D.count('OPTIONS')
    await page.click('.mode-btn')
    await page.waitForSelector('.modal h2:text-is("Save to this file in real time")')
    eq('login cancelled: the server is asked once (no second login prompt)', D.log.filter((l) => l.m === 'OPTIONS').slice(before).length, 2)
    await page.keyboard.press('Escape')
    ok(!T.errs.length, 'https: no console errors', T.errs.slice(0, 8))
    await T.ctx.close()
  }

  // Address entry from a standalone file uses cross-origin Basic auth and never retries a stale write without If-Match.
  {
    const D = fakeDav(SHELL, { putEtag: true })
    const T = await session(D), { page } = T
    const address = 'https://remote-dav.test/notes.html'
    const auth = 'Basic ' + Buffer.from('fixture:temporary').toString('base64')
    const cors = {
      'access-control-allow-origin': 'null',
      'access-control-allow-methods': 'GET, HEAD, PUT',
      'access-control-allow-headers': 'Authorization, Content-Type, If-Match',
      'access-control-expose-headers': 'ETag',
    }
    await T.ctx.route(address, async route => {
      const req = route.request()
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
      if ((await req.allHeaders()).authorization !== auth) return route.fulfill({ status: 401, headers: cors })
      return D.handle({
        request: () => req,
        fulfill: opts => route.fulfill({ ...opts, headers: { ...cors, ...opts.headers } }),
      })
    })
    await page.goto(pathToFileURL(H.copy('direct-dav.html', 'full+hook')).href)
    const openAddress = async () => {
      await page.click('.ws-name')
      await page.getByRole('menuitem', { name: /Connect to server/ }).click()
      await page.getByRole('menuitem', { name: 'Connect by WebDAV URL' }).click()
    }
    await openAddress()
    await page.getByLabel('WebDAV Document URL').fill(address)
    await page.getByLabel('Username (optional)').fill('fixture')
    await page.getByLabel('Password (optional)').fill('temporary')
    await page.getByRole('button', { name: 'Connect', exact: true }).click()
    ok(await until(async () => (await T.status()).dav), 'direct: file:// opens the authenticated remote document')
    await T.addText('MARK-DIRECT')
    ok(await until(() => D.content.includes('MARK-DIRECT')), 'direct: writes to the entered URL')
    await T.idle()
    eq('direct: uses the exact remote ETag', D.puts().map(p => p.ifMatch), ['"t1"'])
    D.beforePut = () => D.change(retitle(D.content, 'Remote conflict'))
    await T.addText('MARK-DIRECT-CONFLICT')
    ok(await until(async () => (await T.status()).conflict === 'both'), 'direct: surfaces concurrent modification')
    ok(!D.content.includes('MARK-DIRECT-CONFLICT') && D.puts().length === 2, 'direct: no unconditional retry')
    await T.x('disconnect(true)')
    await openAddress()
    eq('direct: remembers the URL', await page.getByLabel('WebDAV Document URL').inputValue(), address)
    eq('direct: does not remember the password', await page.getByLabel('Password (optional)').inputValue(), '')
    D.opt.noEtag = true
    await page.getByLabel('Username (optional)').fill('fixture')
    await page.getByLabel('Password (optional)').fill('temporary')
    await page.getByRole('button', { name: 'Connect', exact: true }).click()
    await page.getByText('The document is readable, but safe saving requires a strong ETag', { exact: false }).waitFor()
    ok(!(await T.status()).connected && D.puts().length === 2, 'direct: readable files without strong ETags are not attached for writing')
    await T.x('S.reloading = true')
    await T.ctx.close()
  }

  await H.closeAll()
})().catch(async (e) => { H.bump('exception: ' + (e && e.stack || e)); await H.closeAll(); process.exit(1) })
