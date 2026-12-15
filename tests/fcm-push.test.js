// FCM 푸시: 설정이 실려 있고, 권한이 없으면 조용히 꺼지며, 서비스 워커 파일이 루트에 있다.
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
    // 권한 거부 상태에서는 네트워크·SW 없이 null로 끝난다 (file:// 환경)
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
