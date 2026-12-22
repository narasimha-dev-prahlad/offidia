// App update UI: GitHub/file updater stays suppressed on desktop (updAvailable() = null, updCheck
// resolves {none:true} without fetching). Mobile OTA is live: manifest check -> hash verify ->
// native install -> draft-acked apply. Fake bridge + route stubs prove each step.
const H = require('./lib/harness'), { ok, eq } = H
const crypto = require('crypto')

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

  // ---- Mobile OTA: manifest -> hash verify -> native install -> live apply (draft clean) ----
  const BUNDLE = '<!DOCTYPE html><title>ota-shell-test</title>offidiaMobile'
  const SHA = crypto.createHash('sha256').update(BUNDLE).digest('hex')
  async function otaSetup({ sha = SHA, manifestStatus = 200, pendingBuild = '' } = {}) {
    const srv = { bundleHits: 0 }
    const file = H.copy('offidia.html', 'full+hook')
    const browser = await H.chromium.launch()
    const ctx = await browser.newContext({ viewport: { width: 1300, height: 900 } })
    await ctx.addInitScript(H.noPicker)
    await ctx.route('https://offidia.onrender.com/**', async (r) => {
      const u = new URL(r.request().url())
      const cors = { 'access-control-allow-origin': '*' }
      if (u.pathname === '/api/health') return r.fulfill({ status: 200, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify({ ok: true, auth: false, mode: 'loopback' }) })
      if (u.pathname === '/api/app/manifest') return manifestStatus === 200
        ? r.fulfill({ status: 200, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify({ version: '9.9.9', build: 'testbuild1', sha256: sha, bytes: Buffer.byteLength(BUNDLE), url: '/api/app/bundle', minNative: '', notes: '', force: false }) })
        : r.fulfill({ status: manifestStatus, headers: cors, body: '{}' })
      if (u.pathname === '/api/app/bundle') { srv.bundleHits++; return r.fulfill({ status: 200, headers: { ...cors, 'content-type': 'text/html' }, body: BUNDLE }) }
      return r.abort()
    })
    await ctx.addInitScript((pendingBuild) => {
      window.__otaApplied = false; window.__otaInstall = null
      window.Capacitor = { Plugins: { OffidiaOta: {
        init: async () => ({ version: '', build: '', pendingBuild, nativeVersion: '9.9.9' }),
        install: async (a) => { window.__otaInstall = a; return { ok: true } },
        activate: async () => ({ applied: true }),
        confirm: async () => ({ ok: true }),
      } } }
      window.offidiaMobile = { onUpdate(cb) { window.__otaCb = cb }, applyUpdate(meta) { window.__otaApplied = meta || true } }
    }, pendingBuild)
    const page = await ctx.newPage(); page.setDefaultTimeout(10000)
    const errs = H.watchErrors(page)
    await page.goto(H.url(file))
    await page.waitForFunction(() => !!window.offidia && typeof window.__otaCb === 'function')
    return { browser, page, errs, srv }
  }
  // ---- Background-staged build (native pendingBuild matches manifest): apply without re-download ----
  {
    const T = await otaSetup({ pendingBuild: 'testbuild1' })
    const meta = await T.page.evaluate(() => window.__ev(`otaCheck({ manual: true })`))
    eq('pendingBuild reuse: meta returned', meta && meta.version, '9.9.9')
    eq('pendingBuild reuse: bundle not downloaded again', T.srv.bundleHits, 0)
    eq('pendingBuild reuse: native install not called', await T.page.evaluate(() => window.__otaInstall), null)
    ok(await T.page.evaluate(() => window.__otaApplied), 'pendingBuild reuse: live apply runs')
    await T.browser.close()
  }
  {
    const T = await otaSetup()
    const meta = await T.page.evaluate(() => window.__ev(`otaCheck({ manual: true })`))
    eq('otaCheck resolves pending meta', meta && meta.version, '9.9.9')
    const st = await T.page.evaluate(() => ({ install: window.__otaInstall, applied: window.__otaApplied, session: JSON.parse(sessionStorage.getItem('offidia:ota-session') || 'null'), ota: window.__ev(`UPD.ota && UPD.ota.version`) }))
    eq('native install called with verified hash', st.install && st.install.sha256, SHA)
    ok(st.applied, 'live apply after clean draft', st.applied)
    ok(st.session && st.session.pageId && st.session.mode, 'restore session captured page + mode', st.session)
    eq('OTA apply records target version for the post-reload notice', st.session && st.session.targetVersion, '9.9.9')
    const ui = await uiState(T.page)
    ok(!ui.badgeHidden, 'OTA badge shows on mobile', ui)
    const updToast = await T.page.evaluate(() => document.querySelector('.toast')?.textContent || '')
    ok(/Updating to OTA version 9\.9\.9/.test(updToast), 'OTA check shows updating toast', updToast)
    // After reload: updated toast + persisted last OTA version + Settings version card
    await T.page.evaluate(() => window.__ev(`(() => { window.__OFFIDIA_BUILD = 'testbuild1'; sessionStorage.setItem('offidia:ota-session', JSON.stringify({ docId: S.doc.docId, pageId: S.pageId, mode: S.mode, scrollTop: 0, caret: null, targetBuild: 'testbuild1', targetVersion: '9.9.9' })); otaRestoreSession(); })()`))
    await T.page.waitForTimeout(200)
    const doneToast = await T.page.evaluate(() => document.querySelector('.toast')?.textContent || '')
    ok(/Updated to OTA version 9\.9\.9/.test(doneToast), 'post-reload notice shows updated OTA version', doneToast)
    const lastOta = await T.page.evaluate(() => window.__ev(`lsGet(OTA_LAST_KEY, null)`))
    ok(lastOta && lastOta.version === '9.9.9' && lastOta.build === 'testbuild1', 'last OTA update persisted', lastOta)
    await T.page.evaluate(() => window.__ev(`openSettingsPop(document.body)`)); await T.page.waitForTimeout(400)
    const vt = await T.page.evaluate(() => document.querySelector('[data-setting="versions"]')?.textContent || '')
    ok(/App version: v/.test(vt) && /OTA version: /.test(vt) && /App shell version: v9\.9\.9/.test(vt) && /Last OTA update: v9\.9\.9/.test(vt), 'settings shows app, OTA, shell and last update versions', vt)
    await T.page.keyboard.press('Escape')
    const probeErrs = T.errs.filter((e) => !/net::ERR_FAILED|Failed to load resource|onrender|CORS/i.test(e))
    ok(!probeErrs.length, 'no console errors (OTA block, except aborted Mongo probe)', probeErrs.slice(0, 5))
    await T.browser.close()
  }
  // ---- Hash mismatch: never installs, never applies ----
  {
    const T = await otaSetup({ sha: '0'.repeat(64) })
    const meta = await T.page.evaluate(() => window.__ev(`otaCheck({ manual: true })`)).catch(() => null)
    eq('hash mismatch: no pending meta applied', await T.page.evaluate(() => window.__otaApplied), false)
    eq('hash mismatch: native install never called', await T.page.evaluate(() => window.__otaInstall), null)
    const ui = await uiState(T.page)
    ok(ui.badgeHidden, 'hash mismatch: badge stays hidden', ui)
    await T.browser.close()
  }
  // ---- Draft cannot be acknowledged: apply aborted, page untouched ----
  {
    const T = await otaSetup()
    await T.page.evaluate(() => window.__ev(`S.rev = S.savedRev + 1; flush = async () => {}; window.__marker = 1`))
    await T.page.evaluate(() => window.__ev(`otaCheck({ manual: true })`)).catch(() => null)
    eq('draft unacked: apply aborted', await T.page.evaluate(() => window.__otaApplied), false)
    eq('draft unacked: marker survives (no reload)', await T.page.evaluate(() => window.__marker), 1)
    await T.browser.close()
  }
  // ---- Restore session: page + scroll restored after boot-shape render ----
  {
    const T = await H.open({ kind: 'full+hook' })
    await T.page.evaluate(() => window.__ev(`(() => { const other = S.doc.pages.find((p) => p.id !== S.pageId); sessionStorage.setItem('offidia:ota-session', JSON.stringify({ docId: S.doc.docId, pageId: other.id, mode: 'view', scrollTop: 123, caret: null, targetBuild: '' })); otaRestoreSession() })()`))
    await T.page.waitForTimeout(400)
    const st = await T.page.evaluate(() => window.__ev(`({ pageId: S.pageId, scroll: ui.scroller.scrollTop, cleared: !sessionStorage.getItem('offidia:ota-session') })`))
    ok(st.pageId && st.scroll === 123, 'restore: page switched and scroll restored', st)
    eq('restore: session consumed', st.cleared, true)
    await T.browser.close()
  }

  // ---- Web SW update ready: sets UPD.web, shows badge, leaves UPD.ota untouched ----
  {
    const T = await setup({ auto: false })
    const st = await T.page.evaluate(() => window.__ev(`(() => { UPD.ota = null; UPD.web = { version: '9.9.9', build: 'webbuild1' }; renderUpdateBadge(); const badge = document.querySelector('.topbar .upd-badge'); return { web: UPD.web && UPD.web.version, ota: UPD.ota, hidden: !badge || badge.hidden, text: badge ? badge.textContent : '', menu: updMenuItem() && updMenuItem().label } })()`))
    eq('web update: UPD.web set', st.web, '9.9.9')
    eq('web update: UPD.ota untouched', st.ota, null)
    eq('web update: badge visible', st.hidden, false)
    ok(st.text.includes('9.9.9'), 'web update: badge shows version', st.text)
    ok(!!st.menu, 'web update: menu item shown', st.menu)
    await T.browser.close()
  }

  await H.closeAll()
})()
