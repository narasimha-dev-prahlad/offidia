// Mobile width: left-edge swipe opens the sidebar drawer (src/js/view-shell.js sideSwipeInit),
// safe-area/scroll CSS contract, and OTA badge + sidebar button wiring (app-update.js).
const H = require('./lib/harness'), { ok, eq } = H

async function setup(extra) {
  const file = H.copy('offidia.html', 'full')
  const browser = await H.chromium.launch()
  const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true })
  if (extra) await extra(ctx)
  const page = await ctx.newPage()
  page.setDefaultTimeout(10000)
  const errs = H.watchErrors(page)
  await page.goto(H.url(file))
  await page.waitForFunction(() => !!window.offidia)
  return { browser, page, errs }
}

const swipe = (page, pts) => page.evaluate((points) => {
  const pe = (type, x, y) => new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 7, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y, button: 0, buttons: type === 'pointerup' ? 0 : 1 })
  const [a, ...rest] = points
  document.body.dispatchEvent(pe('pointerdown', a[0], a[1]))
  for (const [x, y] of rest.slice(0, -1)) window.dispatchEvent(pe('pointermove', x, y))
  const last = rest[rest.length - 1]
  window.dispatchEvent(pe('pointermove', last[0], last[1]))
  window.dispatchEvent(pe('pointerup', last[0], last[1]))
}, pts)

;(async () => {
  // ---- Safe-area + scroll CSS contract (shared CSS, same in browser and app) ----
  {
    const T = await setup()
    const r = await T.page.evaluate(() => ({
      meta: document.querySelector('meta[name=viewport]').content,
      sat: getComputedStyle(document.documentElement).getPropertyValue('--sat'),
      sab: getComputedStyle(document.documentElement).getPropertyValue('--sab'),
      touch: getComputedStyle(document.querySelector('.scroller')).touchAction,
      over: getComputedStyle(document.querySelector('.scroller')).overscrollBehavior,
      bodyOver: getComputedStyle(document.body).overscrollBehavior,
    }))
    ok(r.meta.includes('viewport-fit=cover'), 'viewport has viewport-fit=cover', r.meta)
    const rules = await T.page.evaluate(() => { let css = ''; for (const s of document.styleSheets) try { for (const r of s.cssRules) css += r.cssText } catch {} window.__css = css; return css })
    ok(rules.includes('env(safe-area-inset-top'), '--sat from env(safe-area-inset-top)', rules.slice(0, 0))
    ok(rules.includes('env(safe-area-inset-bottom'), '--sab from env(safe-area-inset-bottom)')
    ok(r.touch.includes('pan-y'), '.scroller touch-action pan-y', r.touch)
    eq('.scroller overscroll contain', r.over, 'contain')
    eq('body overscroll none', r.bodyOver, 'none')
    await T.browser.close()
  }

  // ---- Left-edge swipe opens the drawer, following the finger ----
  {
    const T = await setup()
    const { page } = T
    ok(await page.evaluate(() => document.body.classList.contains('side-hidden')), 'narrow width: sidebar hidden at boot')
    await page.evaluate(() => {
      const pe = (type, x, y) => new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 7, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y, button: 0, buttons: 1 })
      document.body.dispatchEvent(pe('pointerdown', 5, 400))
      window.dispatchEvent(pe('pointermove', 120, 404))
    })
    const mid = await page.evaluate(() => ({
      peek: document.body.classList.contains('side-peek'),
      dragging: document.body.classList.contains('side-dragging'),
      translate: document.querySelector('.sidebar').style.translate,
      ov: document.body.style.getPropertyValue('--side-ov'),
    }))
    ok(mid.peek && mid.dragging, 'mid-swipe: drawer peeks and follows', mid)
    ok(/px/.test(mid.translate), 'mid-swipe: sidebar translate follows finger', mid.translate)
    ok(Number(mid.ov) > 0 && Number(mid.ov) < 1, 'mid-swipe: overlay opacity follows', mid.ov)
    await page.evaluate(() => window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, pointerId: 7, pointerType: 'touch', isPrimary: true, clientX: 160, clientY: 405, button: 0, buttons: 0 })))
    await page.waitForFunction(() => !document.body.classList.contains('side-hidden') && !document.body.classList.contains('side-peek'), null, { timeout: 4000 })
    ok(true, 'long swipe release: sidebar docked open, peek converted')
    const vis = await page.evaluate(() => getComputedStyle(document.querySelector('.sidebar')).display)
    eq('sidebar visible after swipe', vis, 'flex')
    await T.browser.close()
  }

  // ---- Short swipe snaps back; vertical swipe from edge does nothing ----
  {
    const T = await setup()
    const { page } = T
    await page.evaluate(async () => { // Real-time gap keeps release velocity low, like a finger
      const pe = (type, x, y, b) => new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 7, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y, button: 0, buttons: b })
      document.body.dispatchEvent(pe('pointerdown', 5, 400, 1))
      window.dispatchEvent(pe('pointermove', 40, 402, 1))
      await new Promise((res) => setTimeout(res, 200))
      window.dispatchEvent(pe('pointerup', 40, 402, 0))
    })
    await page.waitForTimeout(500)
    let s = await page.evaluate(() => ({ hidden: document.body.classList.contains('side-hidden'), peek: document.body.classList.contains('side-peek') }))
    ok(s.hidden && !s.peek, 'short swipe: snapped back, still hidden', s)
    await swipe(page, [[5, 400], [8, 600]])
    await page.waitForTimeout(300)
    s = await page.evaluate(() => ({ hidden: document.body.classList.contains('side-hidden'), peek: document.body.classList.contains('side-peek') }))
    ok(s.hidden && !s.peek, 'vertical swipe from edge: no drawer (scroll wins)', s)
    await T.browser.close()
  }

  // ---- OTA: pending update shows top badge + sidebar button, tap applies (no dialog) ----
  {
    const T = await setup(async (ctx) => {
      await ctx.route('https://offidia.advancequiz.cloud/**', (r) => r.abort())
      await ctx.addInitScript(() => {
        window.__otaApplied = false
        window.offidiaMobile = {
          onUpdate(cb) { window.__otaCb = cb },
          applyUpdate() { window.__otaApplied = true },
        }
      })
    })
    const { page } = T
    await page.waitForTimeout(3000)
    const dbg = await page.evaluate(() => ({ cb: typeof window.__otaCb, mob: typeof window.offidiaMobile, keys: window.offidiaMobile ? Object.keys(window.offidiaMobile) : null, upd: !!document.querySelector('.upd-badge') }))
    ok(dbg.cb === 'function', 'OTA callback registered by updInit', dbg)
    await page.waitForFunction(() => !!window.__otaCb, null, { timeout: 5000 })
    await page.evaluate(() => window.__otaCb({ version: '9.9.9', build: 'abc1234' }))
    const b = await page.evaluate(() => {
      const badge = document.querySelector('.topbar .upd-badge')
      const btn = document.querySelector('.side-upd')
      return { badgeHidden: badge.hidden, badgeText: badge.textContent, btnHidden: btn.hidden, btnText: btn.textContent }
    })
    ok(!b.badgeHidden && b.badgeText.includes('9.9.9'), 'OTA pending: top badge shows version', b)
    ok(!b.btnHidden && /Update/.test(b.btnText) && b.btnText.includes('9.9.9'), 'OTA pending: sidebar button shows version', b)
    await page.click('.side-toggle') // Button lives in the sidebar: open it first
    await page.waitForFunction(() => !document.body.classList.contains('side-hidden'))
    await page.click('.side-upd')
    await page.waitForFunction(() => window.__otaApplied === true)
    ok(true, 'sidebar button tap applies the OTA update')
    const errs = T.errs.filter((e) => !/net::ERR_FAILED|Failed to load resource/.test(e))
    ok(!errs.length, 'no console errors (except the aborted Mongo probe)', errs)
    await T.browser.close()
  }

  await H.closeAll()
})()
