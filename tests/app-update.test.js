// App update (app-update.js): check GitHub releases → top badge → get the new app, put the current document in it and write the file · download
// GitHub (api.github.com · raw.githubusercontent.com) is faked with routes. No real network is used.
const H = require('./lib/harness'), { ok, eq } = H
const fs = require('fs')

const API = 'https://api.github.com/repos/cr545l/offidia/releases/latest'
const RAW = /^https:\/\/raw\.githubusercontent\.com\/cr545l\/offidia\/([^/]+)\/offidia\.html$/
const CORS = { 'access-control-allow-origin': '*' }
const START = H.targetHtml()
const CUR = (/\nconst APP_VERSION = '([^']+)'/.exec(START) || [])[1]
const withVersion = (v) => START.replace(`\nconst APP_VERSION = '${CUR}'`, `\nconst APP_VERSION = '${v}'`)
const release = (tag, body = '- New feature\n- Bug fix') => ({ tag_name: tag, name: 'offidia ' + tag, body, html_url: 'https://github.com/cr545l/offidia/releases/tag/' + tag, published_at: '2026-12-12T03:00:00Z' })
const docBlock = (html) => { const a = html.indexOf('id="offidia-doc">'); return html.slice(html.indexOf('>', a) + 1, html.indexOf('</script>', a)).trim() }

/** One browser + a fake GitHub. Change responses with srv.release(…) · srv.raw[tag], and count requests with srv.hits */
async function setup({ kind = 'full', auto = true, picker = false } = {}) {
  const file = H.copy('offidia.html', kind)
  const browser = await H.chromium.launch()
  const ctx = await browser.newContext({ viewport: { width: 1300, height: 900 }, acceptDownloads: true })
  if (!picker) await ctx.addInitScript(H.noPicker)
  if (auto != null) await ctx.addInitScript((v) => { if (localStorage.getItem('offidia:update-auto') == null) localStorage.setItem('offidia:update-auto', v) }, JSON.stringify(auto))
  const srv = { rel: { status: 200, json: release('v9.9.9') }, raw: { 'v9.9.9': withVersion('9.9.9') }, hits: { api: 0, raw: 0 } }
  await ctx.route(API, (r) => {
    srv.hits.api++
    const x = srv.rel
    return r.fulfill({ status: x.status, headers: { ...CORS, 'content-type': 'application/json' }, body: JSON.stringify(x.json || { message: 'Not Found' }) })
  })
  await ctx.route(RAW, (r) => {
    srv.hits.raw++
    const tag = decodeURIComponent(RAW.exec(r.request().url())[1]), body = srv.raw[tag]
    return r.fulfill(body == null ? { status: 404, headers: CORS, body: '404: Not Found' } : { status: 200, headers: { ...CORS, 'content-type': 'text/plain; charset=utf-8' }, body })
  })
  const page = await ctx.newPage(); page.setDefaultTimeout(10000)
  const errs = H.watchErrors(page)
  await page.goto(H.url(file))
  await page.waitForFunction(() => !!window.offidia)
  return { browser, ctx, page, errs, file, srv }
}
const badge = (page) => page.evaluate(() => { const b = document.querySelector('.topbar .upd-badge'); return b && { hidden: b.hidden, text: b.textContent, title: b.title } })
const modalText = (page) => page.locator('.modal').innerText()
const openMore = async (page) => { await page.click('.ws-name'); await page.waitForSelector('.menu') }

;(async () => {
  ok(CUR && /^\d+\.\d+\.\d+/.test(CUR), 'build has an APP_VERSION line', CUR)

  // ---- Version comparison ----
  {
    const T = await setup({ kind: 'full+hook', auto: false })
    const r = await T.page.evaluate(() => window.__ev(`[verCmp('1.10.0', '1.9.9'), verCmp('1.5.0-beta', '1.5.0'), verCmp('v2.0.0', '2.0.0'), verCmp('1.4.0', '1.4.1'),
      verCmp('nope', '1.0.0'), verParse('v1.2.3-rc.1').pre, !!verParse('1.2'), APP_VERSION === window.offidia.version]`))
    eq('verCmp · verParse', r, [1, -1, 0, -1, 0, 'rc.1', false, true])
    await T.browser.close()
  }

  // ---- An automated browser does not auto-check unless enabled ----
  {
    const T = await setup({ auto: null })
    await T.page.waitForTimeout(5500)
    eq('Automation browser · update settings none → does not ask GitHub', T.srv.hits.api, 0)
    ok((await badge(T.page)).hidden, 'the badge is hidden')
    ok(!T.errs.length, 'no console errors', T.errs)
    await T.browser.close()
  }

  // ---- Auto-check → badge → download (a browser that cannot write files) ----
  {
    const T = await setup()
    const { page, srv } = T
    await page.waitForSelector('.topbar .upd-badge:not([hidden])', { timeout: 9000 })
    let b = await badge(page)
    ok(b.text.includes('9.9.9') && b.title.includes('9.9.9'), 'with a new release, a badge at the top', b)
    eq('one check request', srv.hits.api, 1)
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('offidia:update')))
    ok(saved.version === '9.9.9' && saved.tag === 'v9.9.9' && saved.notes.includes('Bug fix') && saved.at > 0, 'the check result is saved', saved)

    // On reopening: within 12 hours, so do not ask again and show the stored result as a badge at once
    await page.reload(); await page.waitForFunction(() => !!window.offidia)
    ok(!(await badge(page)).hidden, 'on reopening the badge shows at once (saved result)')
    await page.waitForTimeout(5000)
    eq('within 12 hours it does not ask again', srv.hits.api, 1)

    // Also visible in the More menu
    await openMore(page)
    ok(await page.locator('.menu .item:has-text("Update to the new version…")').count() === 1, '⋯ menu: Update to the new version…')
    await page.keyboard.press('Escape')

    // Clicking the badge shows notes · guidance · download
    await page.evaluate(() => window.offidia.loadDoc({ ...window.offidia.doc(), title: 'Update Test Note' }))
    await page.click('.topbar .upd-badge')
    await page.waitForSelector('.modal')
    let m = await modalText(page)
    ok(m.includes('New version 9.9.9') && m.includes(`Current version ${CUR} → new version 9.9.9`) && m.includes('New feature') && m.includes('Bug fix') && !m.includes('- New feature') && m.includes('Downloads the new version'), 'dialog: version · release notes · download guidance', m)
    eq('release notes: list lines as dots', await page.locator('.modal .upd-notes .upd-li').allInnerTexts(), ['New feature', 'Bug fix'])
    ok(await page.locator('.modal .upd-auto input').isChecked(), 'Auto check On is shown')
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('.modal .acts button.primary:has-text("Download the new version")')])
    const out = fs.readFileSync(await dl.path(), 'utf8')
    eq('downloaded file name = this file name', dl.suggestedFilename(), 'offidia.html')
    ok(out.includes("\nconst APP_VERSION = '9.9.9'"), 'the downloaded file is the new app')
    eq('the downloaded file document = current document', docBlock(out), await page.evaluate(() => window.offidia.docText()))
    ok(out.includes('<title>Update Test Note</title>'), '<title> too is the current document title')
    await page.waitForSelector('.modal h2:text-is("New version downloaded")')
    await page.click('.modal .acts button.primary')
    eq('one raw request', srv.hits.raw, 1)

    // From a received file: a file that is not offidia → notice; a new-version file → confirm → download
    const junk = H.tmp('junk.html'); fs.writeFileSync(junk, '<!DOCTYPE html><title>x</title>')
    const newer = H.tmp('new', 'offidia.html'); fs.mkdirSync(require('path').dirname(newer), { recursive: true }); fs.writeFileSync(newer, withVersion('9.9.9'))
    await page.click('.topbar .upd-badge'); await page.waitForSelector('.modal')
    let [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('.modal .acts button:has-text("From a downloaded file…")')])
    await fc.setFiles(junk)
    await page.waitForFunction(() => /Not an offidia file/.test((document.querySelector('.toast') || {}).textContent || ''))
    ok(true, 'a received file that is not offidia is reported')
    await page.click('.topbar .upd-badge'); await page.waitForSelector('.modal')
    ;[fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('.modal .acts button:has-text("From a downloaded file…")')])
    await fc.setFiles(newer)
    await page.waitForSelector('.modal h2:text-is("Update from a downloaded file")')
    m = await modalText(page)
    ok(m.includes(`Current version ${CUR} → chosen file 9.9.9`), 'the picked file version is shown', m)
    const [dl2] = await Promise.all([page.waitForEvent('download'), page.click('.modal .acts button.primary')])
    const out2 = fs.readFileSync(await dl2.path(), 'utf8')
    ok(out2.includes("\nconst APP_VERSION = '9.9.9'") && docBlock(out2) === await page.evaluate(() => window.offidia.docText()), 'download with the received file + current document')
    await page.waitForSelector('.modal h2:text-is("New version downloaded")'); await page.click('.modal .acts button.primary')
    eq('with a received file, no network fetch', srv.hits.raw, 1)

    // Turn off auto-check
    await page.click('.topbar .upd-badge'); await page.waitForSelector('.modal')
    await page.click('.modal .upd-auto input')
    eq('turning auto-check off stays in this browser', await page.evaluate(() => localStorage.getItem('offidia:update-auto')), 'false')
    await page.keyboard.press('Escape')
    ok(!T.errs.length, 'no console errors', T.errs)
    await T.browser.close()
  }

  // ---- Manual check: up to date · no release · failure ----
  {
    const T = await setup({ auto: false })
    const { page, srv } = T
    srv.rel = { status: 200, json: release('v' + CUR) }
    await openMore(page)
    await page.click('.menu .item:has-text("Check for updates")')
    await page.waitForSelector('.modal h2:text-is("Update")')
    let m = await modalText(page)
    ok(m.includes('You’re on the latest version.') && m.includes(`Current version ${CUR}`), 'when up to date, it says so', m)
    ok((await badge(page)).hidden, 'at the same version there is no badge')
    srv.rel = { status: 404 }
    await page.click('.modal .acts button:has-text("Check again")')
    await page.waitForFunction(() => /No release has been published yet/.test((document.querySelector('.modal') || {}).textContent || ''))
    ok(true, 'with no release (404) it says so')
    srv.rel = { status: 403, json: { message: 'API rate limit exceeded' } }
    await page.click('.modal .acts button:has-text("Check again")')
    await page.waitForFunction(() => /Hit GitHub’s request limit/.test((document.querySelector('.modal') || {}).textContent || ''))
    ok(true, 'the rate limit (403) reason is reported')
    eq('number of manual checks', srv.hits.api, 3)
    await page.keyboard.press('Escape')

    // If the received file's version differs from the release, or the tag has no offidia.html, do not write it and say so
    srv.rel = { status: 200, json: release('v9.9.9') }
    srv.raw['v9.9.9'] = withVersion('9.9.8')
    await openMore(page); await page.click('.menu .item:has-text("Check for updates")')
    await page.waitForSelector('.modal h2:text-is("New version 9.9.9")')
    await page.click('.modal .acts button.primary')
    await page.waitForSelector('.modal h2:text-is("Couldn’t update")')
    ok((await modalText(page)).includes('version (9.9.8) doesn’t match the release (9.9.9)'), 'on a version mismatch it stops')
    await page.click('.modal .acts button:has-text("Close")')
    delete srv.raw['v9.9.9']
    await page.click('.topbar .upd-badge'); await page.waitForSelector('.modal'); await page.click('.modal .acts button.primary')
    await page.waitForSelector('.modal h2:text-is("Couldn’t update")')
    ok((await modalText(page)).includes('has no offidia.html'), 'when the tag has no file (404) it reports')
    await page.click('.modal .acts button:has-text("Close")')
    const errs = T.errs.filter((e) => !/Failed to load resource: the server responded with a status of 40[34]/.test(e)) // lines the browser logged for deliberately returned 404 · 403 responses
    ok(!errs.length, 'no console errors', errs)
    await T.browser.close()
  }

  // ---- Connected file: write the new app + the current document and reopen ----
  {
    const T = await setup({ kind: 'full+hook', auto: false })
    const { page, srv, file } = T
    await page.exposeFunction('__diskRead', () => fs.readFileSync(file, 'utf8'))
    await page.exposeFunction('__diskWrite', (text) => { fs.writeFileSync(file, text); return true })
    const attached = await page.evaluate(async () => {
      let text = await window.__diskRead(), mod = Date.now()
      const name = decodeURIComponent(location.pathname.split('/').pop())
      const handle = { kind: 'file', name, queryPermission: async () => 'granted', requestPermission: async () => 'granted',
        getFile: async () => new File([text], name, { lastModified: mod }),
        createWritable: async () => { let buf = ''; return { write: async (s) => { buf += s }, abort: async () => {}, close: async () => { text = buf; mod += 1000; await window.__diskWrite(buf) } } } }
      return window.offidia.attachHandle(handle)
    })
    ok(attached, 'connected to a fake file handle')
    await page.evaluate(() => window.offidia.setMode('edit')); await page.waitForSelector('body.editing')
    // Updating with unsaved changes keeps those changes too
    await page.evaluate(() => { const d = window.offidia.doc(); d.pages.push({ id: 'p-upd', title: 'Update Page that will also remain later', icon: '', parent: null, blocks: [{ id: 'b-upd', type: 'p', html: 'Content' }] }); window.offidia.loadDoc(d) })
    await openMore(page); await page.click('.menu .item:has-text("Check for updates")')
    await page.waitForSelector('.modal h2:text-is("New version 9.9.9")')
    ok((await modalText(page)).includes('Replaces the app part'), 'for a connected file it says it replaces that file')
    await Promise.all([page.waitForEvent('load'), page.click('.modal .acts button.primary:has-text("Update")')])
    await page.waitForFunction(() => !!window.offidia)
    eq('version of the reopened app', await page.evaluate(() => window.offidia.version), '9.9.9')
    ok(await page.evaluate(() => window.offidia.doc().pages.some((p) => p.id === 'p-upd' && p.title === 'Update will also remain later Page')), 'document (with changes made before saving) is kept')
    ok((await badge(page)).hidden, 'no badge on the new version')
    const disk = fs.readFileSync(file, 'utf8')
    ok(disk.includes("\nconst APP_VERSION = '9.9.9'") && docBlock(disk) === await page.evaluate(() => window.offidia.docText()), 'file on disk = new app + current document')
    eq('one raw request', srv.hits.raw, 1)
    ok(!T.errs.length, 'no console errors', T.errs)
    await T.browser.close()
  }

  // ---- English screen ----
  {
    const T = await setup({ auto: true })
    await T.page.evaluate(() => localStorage.setItem('offidia:lang', '"en"'))
    await T.page.reload(); await T.page.waitForFunction(() => !!window.offidia)
    await T.page.waitForSelector('.topbar .upd-badge:not([hidden])', { timeout: 9000 })
    eq('English: badge text', (await badge(T.page)).text, 'New version 9.9.9')
    await T.browser.close()
  }

  await H.closeAll()
})()
