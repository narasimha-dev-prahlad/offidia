// App update UI is suppressed in this build (app-update.js: updAvailable() = null, updCheck resolves
// {none:true} without fetching, renderUpdateBadge always hides badge + sidebar button). Updates ship
// as rebuilt builds/APKs, never by replacing this file. Fake GitHub route proves nothing is fetched.
const H = require('./lib/harness'), { ok, eq } = H

const API = 'https://api.github.com/repos/cr545l/offidia/releases/latest'
const START = H.targetHtml()
const CUR = (/\nconst APP_VERSION = '([^']+)'/.exec(START) || [])[1]

async function setup({ auto = true } = {}) {
  const file = H.copy('offidia.html', 'full+hook')
  const browser = await H.chromium.launch()
  const ctx = await browser.newContext({ viewport: { width: 1300, height: 900 }, acceptDownloads: true })
  await ctx.addInitScript(H.noPicker)
  if (auto != null) await ctx.addInitScript((v) => { if (localStorage.getItem('offidia:update-auto') == null) localStorage.setItem('offidia:update-auto', v) }, JSON.stringify(auto))
  const srv = { hits: { api: 0 } }
  await ctx.route(API, (r) => {
    srv.hits.api++
    return r.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ tag_name: 'v9.9.9', name: 'offidia 9.9.9', body: '- New feature', html_url: 'https://github.com/cr545l/offidia/releases/tag/v9.9.9', published_at: '2026-12-12T03:00:00Z' }) })
  })
  const page = await ctx.newPage(); page.setDefaultTimeout(10000)
  const errs = H.watchErrors(page)
  await page.goto(H.url(file))
  await page.waitForFunction(() => !!window.offidia)
  return { browser, page, errs, srv }
}
const uiState = (page) => page.evaluate(() => {
  const badge = document.querySelector('.topbar .upd-badge')
  const btn = document.querySelector('.side-upd')
  return { badgeHidden: !badge || badge.hidden, btnHidden: !btn || btn.hidden, modal: !!document.querySelector('.modal') }
})

;(async () => {
  ok(CUR && /^\d+\.\d+\.\d+/.test(CUR), 'build has an APP_VERSION line', CUR)

  // ---- Version comparison helpers still work (pure functions) ----
  {
    const T = await setup({ auto: false })
    const r = await T.page.evaluate(() => window.__ev(`[verCmp('1.10.0', '1.9.9'), verCmp('1.5.0-beta', '1.5.0'), verCmp('v2.0.0', '2.0.0'), verCmp('1.4.0', '1.4.1'), verCmp('nope', '1.0.0'), verParse('v1.2.3-rc.1').pre, !!verParse('1.2'), APP_VERSION === window.offidia.version]`))
    eq('verCmp · verParse', r, [1, -1, 0, -1, 0, 'rc.1', false, true])
    await T.browser.close()
  }

  // ---- GitHub check suppressed: manual check fetches nothing, UI never shows ----
  {
    const T = await setup({ auto: true })
    eq('updAvailable() is null (suppressed)', await T.page.evaluate(() => window.__ev(`updAvailable()`)), null)
    const res = await T.page.evaluate(() => window.__ev(`updCheck({ manual: true })`))
    eq('manual updCheck resolves none', res && res.none, true)
    await T.page.waitForTimeout(500)
    eq('GitHub API never called', T.srv.hits.api, 0)
    const ui = await uiState(T.page)
    ok(ui.badgeHidden && ui.btnHidden && !ui.modal, 'no update badge, sidebar button, or dialog', ui)
    ok(!T.errs.length, 'no console errors', T.errs.slice(0, 5))
    await T.browser.close()
  }

  // ---- OTA callback registers (mobile shell) but UI stays hidden, nothing applied ----
  {
    const file = H.copy('offidia.html', 'full+hook')
    const browser = await H.chromium.launch()
    const ctx = await browser.newContext({ viewport: { width: 1300, height: 900 } })
    await ctx.addInitScript(H.noPicker)
    await ctx.route('https://offidia.advancequiz.cloud/**', (r) => r.abort())
    await ctx.addInitScript(() => {
      window.__otaApplied = false
      window.offidiaMobile = { onUpdate(cb) { window.__otaCb = cb }, applyUpdate() { window.__otaApplied = true } }
    })
    const page = await ctx.newPage(); page.setDefaultTimeout(10000)
    const errs = H.watchErrors(page)
    await page.goto(H.url(file))
    await page.waitForFunction(() => !!window.offidia && typeof window.__otaCb === 'function')
    await page.evaluate(() => window.__otaCb({ version: '9.9.9', build: 'abc1234' }))
    await page.waitForTimeout(300)
    const ui = await uiState(page)
    ok(ui.badgeHidden && ui.btnHidden, 'OTA pending state shows no badge or sidebar button', ui)
    eq('OTA not applied by hidden UI', await page.evaluate(() => window.__otaApplied), false)
    const probeErrs = errs.filter((e) => !/net::ERR_FAILED|Failed to load resource|advancequiz|CORS/i.test(e))
    ok(!probeErrs.length, 'no console errors (OTA block, except aborted Mongo probe)', probeErrs.slice(0, 5))
    await browser.close()
  }

  await H.closeAll()
})()
