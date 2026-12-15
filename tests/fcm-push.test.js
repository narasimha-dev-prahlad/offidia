// FCM push: the config is embedded, quietly off without permission, and the service-worker file is at the root.
const H = require('./lib/harness'), { ok, fails } = H
const fs = require('fs'), path = require('path')
;(async () => {
  const { browser, page, errs: errors } = await H.open({ kind: 'empty+hook', name: 'test.html', timeout: 30000, ignore: null })
  await page.evaluate(() => { delete window.showSaveFilePicker })
  await page.waitForSelector('.page-title')
  await page.evaluate(() => window.offidia.setMode('edit')); await page.waitForSelector('body.editing')
  const ev = (f, a) => page.evaluate(f, a)
  const iev = (s) => page.evaluate((s) => window.__ev(s), s)
  const w = (ms) => page.waitForTimeout(ms)
  try {
    const cfg = await iev('FCM_CONFIG')
    ok(cfg && cfg.projectId === 'offidia-notes' && cfg.messagingSenderId && cfg.vapidKey && cfg.vapidKey.length >= 80, 'firebase config present (project, sender, vapid)', cfg && cfg.projectId)
    ok(await ev(() => typeof window.offidia.pushToken === 'function' && window.offidia.pushToken() === null), 'pushToken() starts null')
    // With permission denied it ends with null, no network or SW (file:// environment)
    await ev(() => { window.Notification = { permission: 'denied', requestPermission: async () => 'denied' } })
    ok((await iev('fcmInit()')) === null, 'fcmInit with denied permission returns null')
    ok(await ev(() => window.offidia.pushToken() === null), 'no token stored when denied')
    await w(200)
    const sw = fs.readFileSync(path.join(__dirname, '..', 'firebase-messaging-sw.js'), 'utf8')
    ok(sw.includes('offidia-notes') && sw.includes('onBackgroundMessage'), 'service worker at repo root with project config')
  } catch (e) { console.log('EXC ' + e.stack) }
  ok(!errors.length, 'no console errors', errors)
  await browser.close()
  console.log(fails() ? 'FAILS ' + fails() : 'ALL OK'); process.exit(fails() ? 1 : 0)
})()
