// Desktop OTA: same guarantees as mobile (tests/app-update.test.js) through
// the offidiaDesktop bridge — manifest -> bytes/SHA verify -> native install
// -> draft-acked apply, minDesktopShell fail-closed, session restore.
// Fake bridge + route stubs; no Tauri binary needed (Chromium file://).
const H = require('./lib/harness'), { ok, eq } = H
const crypto = require('crypto')

const BUNDLE = '<!DOCTYPE html><title>ota-shell-test</title>offidiaDesktop'
const SHA = crypto.createHash('sha256').update(BUNDLE).digest('hex')

async function otaSetup({ sha = SHA, bytes = Buffer.byteLength(BUNDLE), minDesktopShell = '', shellVersion = '0.1.0' } = {}) {
  const file = H.copy('offidia.html', 'full+hook')
  const browser = await H.chromium.launch()
  const ctx = await browser.newContext({ viewport: { width: 1300, height: 900 } })
  await ctx.addInitScript(H.noPicker)
  const srv = { bundleHits: 0 }
  await ctx.route('https://offidia.onrender.com/**', async (r) => {
    const u = new URL(r.request().url())
    const cors = { 'access-control-allow-origin': '*' }
    if (u.pathname === '/api/health') return r.fulfill({ status: 200, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify({ ok: true, auth: false, mode: 'loopback' }) })
    if (u.pathname === '/api/desktop/manifest') return r.fulfill({ status: 200, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify({ version: '9.9.9', build: 'deskbuild1', sha256: sha, bytes, url: '/api/desktop/bundle', minNative: '', minDesktopShell, notes: '', force: false }) })
    if (u.pathname === '/api/desktop/bundle') { srv.bundleHits++; return r.fulfill({ status: 200, headers: { ...cors, 'content-type': 'text/html' }, body: BUNDLE }) }
    return r.abort()
  })
  await ctx.addInitScript((sv) => {
    window.__deskApplied = false; window.__deskInstall = null; window.__deskConfirmed = false
    window.offidiaDesktop = {
      onUpdate(cb) { window.__deskCb = cb },
      applyUpdate(meta) { window.__deskApplied = meta || true },
      ota: {
        init: async () => ({ version: '', build: '', shellVersion: sv }),
        install: async (a) => { window.__deskInstall = a; return { ok: true } },
        activate: async () => ({ applied: true }),
        confirm: async () => { window.__deskConfirmed = true; return { ok: true } },
        rollback: async () => ({ ok: true }),
      },
    }
  }, shellVersion)
  const page = await ctx.newPage(); page.setDefaultTimeout(10000)
  const errs = H.watchErrors(page)
  await page.goto(H.url(file))
  await page.waitForFunction(() => !!window.offidia && typeof window.__deskCb === 'function')
  return { browser, page, errs, srv }
}
const uiState = (page) => page.evaluate(() => {
  const badge = document.querySelector('.topbar .upd-badge')
  return { badgeHidden: !badge || badge.hidden }
})

;(async () => {
  {
    const T = await otaSetup()
    const meta = await T.page.evaluate(() => window.__ev(`otaCheck({ manual: true })`))
    eq('desktop otaCheck resolves pending meta', meta && meta.version, '9.9.9')
    const st = await T.page.evaluate(() => ({ install: window.__deskInstall, applied: window.__deskApplied, confirmed: window.__deskConfirmed, session: JSON.parse(sessionStorage.getItem('offidia:ota-session') || 'null') }))
    eq('native install called with verified hash', st.install && st.install.sha256, SHA)
    ok(st.applied, 'desktop live apply after clean draft', st.applied)
    ok(st.session && st.session.pageId && st.session.mode, 'restore session captured page + mode', st.session)
    const ui = await uiState(T.page)
    ok(!ui.badgeHidden, 'OTA badge shows on desktop host', ui)
    await T.browser.close()
  }
  {
    const T = await otaSetup({ sha: '0'.repeat(64) })
    await T.page.evaluate(() => window.__ev(`otaCheck({ manual: true })`)).catch(() => null)
    eq('sha mismatch: desktop install never called', await T.page.evaluate(() => window.__deskInstall), null)
    eq('sha mismatch: desktop apply never called', await T.page.evaluate(() => window.__deskApplied), false)
    const ui = await uiState(T.page)
    ok(ui.badgeHidden, 'sha mismatch: badge hidden', ui)
    await T.browser.close()
  }
  {
    const T = await otaSetup({ bytes: Buffer.byteLength(BUNDLE) + 1 })
    await T.page.evaluate(() => window.__ev(`otaCheck({ manual: true })`)).catch(() => null)
    eq('bytes mismatch: desktop install never called', await T.page.evaluate(() => window.__deskInstall), null)
    eq('bytes mismatch: desktop apply never called', await T.page.evaluate(() => window.__deskApplied), false)
    await T.browser.close()
  }
  {
    const T = await otaSetup({ minDesktopShell: '9.9.9' })
    const meta = await T.page.evaluate(() => window.__ev(`otaCheck({ manual: true })`)).catch(() => null)
    eq('minDesktopShell fail-closed: no meta', meta, null)
    eq('minDesktopShell fail-closed: bundle never fetched', T.srv.bundleHits, 0)
    eq('minDesktopShell fail-closed: install never called', await T.page.evaluate(() => window.__deskInstall), null)
    await T.browser.close()
  }
  {
    const T = await otaSetup()
    await T.page.evaluate(() => window.__ev(`S.rev = S.savedRev + 1; flush = async () => {}; window.__marker = 1`))
    await T.page.evaluate(() => window.__ev(`otaCheck({ manual: true })`)).catch(() => null)
    eq('draft unacked: desktop apply aborted', await T.page.evaluate(() => window.__deskApplied), false)
    eq('draft unacked: marker survives (no reload)', await T.page.evaluate(() => window.__marker), 1)
    await T.browser.close()
  }
  {
    const T = await H.open({ kind: 'full+hook' })
    await T.page.evaluate(() => window.__ev(`(() => { const other = S.doc.pages.find((p) => p.id !== S.pageId); sessionStorage.setItem('offidia:ota-session', JSON.stringify({ docId: S.doc.docId, pageId: other.id, mode: 'view', scrollTop: 123, caret: null, targetBuild: '' })); otaRestoreSession() })()`))
    await T.page.waitForTimeout(400)
    const st = await T.page.evaluate(() => window.__ev(`({ pageId: S.pageId, scroll: ui.scroller.scrollTop, cleared: !sessionStorage.getItem('offidia:ota-session') })`))
    ok(st.pageId && st.scroll === 123, 'desktop restore: page switched and scroll restored', st)
    eq('desktop restore: session consumed', st.cleared, true)
    await T.browser.close()
  }

  await H.closeAll()
})()
