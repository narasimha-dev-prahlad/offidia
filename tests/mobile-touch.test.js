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
    await T.page.waitForFunction(() => !document.querySelector('#splash'))
    const r = await T.page.evaluate(() => ({
      splash: !!document.querySelector('#splash'),
      topbarH: getComputedStyle(document.querySelector('.topbar')).height,
      sideW: document.querySelector('.sidebar').offsetWidth,
      sideOpen: !document.body.classList.contains('side-hidden'),
      meta: document.querySelector('meta[name=viewport]').content,
      sat: getComputedStyle(document.documentElement).getPropertyValue('--sat'),
      sab: getComputedStyle(document.documentElement).getPropertyValue('--sab'),
      touch: getComputedStyle(document.querySelector('.scroller')).touchAction,
      over: getComputedStyle(document.querySelector('.scroller')).overscrollBehavior,
      bodyOver: getComputedStyle(document.body).overscrollBehavior,
    }))
    ok(!r.splash, 'splash screen removed after first render (no black flash)', r.splash)
    ok(r.sideOpen && r.sideW === 375, 'narrow width: full-screen sidebar open at boot', r)
    ok(parseFloat(r.topbarH) >= 54, 'narrow width: app bar 55px (+20% solid bar)', r.topbarH)
    ok(r.meta.includes('viewport-fit=cover'), 'viewport has viewport-fit=cover', r.meta)
    const rules = await T.page.evaluate(() => { let css = ''; for (const s of document.styleSheets) try { for (const r of s.cssRules) css += r.cssText } catch {} window.__css = css; return css })
    ok(rules.includes('env(safe-area-inset-top'), '--sat from env(safe-area-inset-top)', rules.slice(0, 0))
    ok(rules.includes('env(safe-area-inset-bottom'), '--sab from env(safe-area-inset-bottom)')
    ok(r.touch.includes('pan-y'), '.scroller touch-action pan-y', r.touch)
    eq('.scroller overscroll contain', r.over, 'contain')
    eq('body overscroll none', r.bodyOver, 'none')
    await T.browser.close()
  }

  // ---- Notebooks modal (ui-more-menu.js notebookCard markup): full-width sheet, title/meta not starved, badge+actions on row 2, 40px targets ----
  {
    const T = await setup()
    const r = await T.page.evaluate(() => {
      const card = (sel, title, meta) => `<div class="nb-card${sel ? ' sel' : ''}" tabindex="0" role="button">
        <span class="nb-card-icon">📒</span>
        <span class="nb-card-mid"><div class="nb-card-title">${title}</div><div class="nb-card-meta">${meta}</div></span>
        ${sel ? '<span class="nb-badge">Current</span>' : ''}
        <button class="nb-cbtn" type="button" aria-label="Rename"></button><button class="nb-cbtn danger" type="button" aria-label="Delete"></button></div>`
      document.body.insertAdjacentHTML('beforeend', `<div class="modal-back"><div class="modal nb-modal"><h2>Notebooks</h2>
        <div class="nb-list">${card(true, 'Offidia — personal notes notebook', '30 pages · 12/15/2026')}${card(false, 'New document', '3 pages · 12/15/2026')}
        <button class="nb-new" type="button">+ New notebook…</button></div>
        <div class="acts"><button type="button">Close</button></div></div></div>`)
      const q = (s) => document.querySelector(s)
      const cards = [...document.querySelectorAll('.nb-card')]
      const [a, b] = cards
      return {
        modalW: q('.modal.nb-modal').offsetWidth, vw: innerWidth,
        titleW: a.querySelector('.nb-card-title').clientWidth,
        metaH: a.querySelector('.nb-card-meta').clientHeight,
        badgeBelowTitle: q('.nb-badge').offsetTop > a.querySelector('.nb-card-mid').offsetTop,
        btnH: a.querySelector('.nb-cbtn').clientHeight,
        overflow: cards.some((c) => c.scrollWidth > c.clientWidth + 1),
        newH: q('.nb-new').clientHeight,
      }
    })
    ok(r.modalW === r.vw, 'notebooks modal: full-width bottom sheet on mobile', r)
    ok(r.titleW >= 140, 'notebooks card: title gets the row (not starved by badge+buttons)', r.titleW)
    ok(r.metaH <= 20, 'notebooks card: meta on one line (no per-word wrap)', r.metaH)
    ok(r.badgeBelowTitle, 'notebooks card: Current badge moves to second row')
    ok(r.btnH >= 40, 'notebooks card: rename/delete targets >=40px', r.btnH)
    ok(!r.overflow && r.newH >= 44, 'notebooks modal: no horizontal overflow, New notebook row >=44px', r)
    await T.browser.close()
  }

  // ---- Left-edge swipe opens the drawer, following the finger ----
  {
    const T = await setup()
    const { page } = T
    ok(await page.evaluate(() => !document.body.classList.contains('side-hidden')), 'narrow width: sidebar open at boot')
    await page.click('.side-toggle') // Close the boot-open drawer first; the swipe must reopen it
    await page.waitForFunction(() => document.body.classList.contains('side-hidden'))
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
    await page.click('.side-toggle') // Drawer is open at boot; close it so the swipe starts from hidden
    await page.waitForFunction(() => document.body.classList.contains('side-hidden'))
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

  // ---- Right-to-left swipe on the open drawer collapses it (sideSwipeInit close mode, narrow only) ----
  {
    const T = await setup()
    const { page } = T
    ok(await page.evaluate(() => !document.body.classList.contains('side-hidden')), 'narrow width: sidebar open at boot')
    const state = () => page.evaluate(() => ({
      hidden: document.body.classList.contains('side-hidden'),
      peek: document.body.classList.contains('side-peek'),
      dragging: document.body.classList.contains('side-dragging'),
      translate: document.querySelector('.sidebar').style.translate,
      ov: document.body.style.getPropertyValue('--side-ov'),
      display: getComputedStyle(document.querySelector('.sidebar')).display,
    }))
    // Short leftward swipe snaps back open (real-time gap keeps release velocity low)
    await page.evaluate(async () => {
      const pe = (type, x, y, b) => new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 7, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y, button: 0, buttons: b })
      document.querySelector('.sidebar').dispatchEvent(pe('pointerdown', 200, 400, 1))
      window.dispatchEvent(pe('pointermove', 160, 402, 1))
      await new Promise((res) => setTimeout(res, 200))
      window.dispatchEvent(pe('pointerup', 160, 402, 0))
    })
    await page.waitForTimeout(500)
    let s = await state()
    ok(!s.hidden && !s.dragging && s.display === 'flex', 'short leftward swipe: snapped back, still open', s)
    // Vertical swipe on the sidebar does not collapse (scroll wins)
    await page.evaluate(() => {
      const pe = (type, x, y) => new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 7, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y, button: 0, buttons: 1 })
      document.querySelector('.sidebar').dispatchEvent(pe('pointerdown', 200, 300))
      window.dispatchEvent(pe('pointermove', 208, 560))
      window.dispatchEvent(pe('pointerup', 208, 560))
    })
    await page.waitForTimeout(300)
    s = await state()
    ok(!s.hidden && !s.peek && !s.dragging && s.display === 'flex', 'vertical swipe on sidebar: no collapse (scroll wins)', s)
    // Long leftward swipe collapses the drawer, following the finger
    await page.evaluate(() => {
      const pe = (type, x, y) => new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 7, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y, button: 0, buttons: 1 })
      document.querySelector('.sidebar').dispatchEvent(pe('pointerdown', 200, 400))
      window.dispatchEvent(pe('pointermove', 30, 404))
    })
    const mid = await state()
    ok(mid.dragging && !mid.hidden, 'mid-swipe: drawer follows finger left', mid)
    ok(/^-\d+px/.test(mid.translate), 'mid-swipe: sidebar translate is negative', mid.translate)
    ok(Number(mid.ov) > 0 && Number(mid.ov) < 1, 'mid-swipe: overlay opacity follows', mid.ov)
    await page.evaluate(() => window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, pointerId: 7, pointerType: 'touch', isPrimary: true, clientX: 30, clientY: 405, button: 0, buttons: 0 })))
    await page.waitForFunction(() => document.body.classList.contains('side-hidden'), null, { timeout: 4000 })
    await page.waitForFunction(() => getComputedStyle(document.querySelector('.sidebar')).display === 'none', null, { timeout: 4000 })
    ok(true, 'long leftward swipe release: sidebar collapsed')
    // Velocity-only flick collapses (short distance, fast release)
    await page.click('.side-toggle')
    await page.waitForFunction(() => !document.body.classList.contains('side-hidden'))
    await page.evaluate(async () => {
      const pe = (type, x, y, b) => new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 7, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y, button: 0, buttons: b })
      document.querySelector('.sidebar').dispatchEvent(pe('pointerdown', 200, 400, 1))
      window.dispatchEvent(pe('pointermove', 170, 402, 1))
      await new Promise((res) => setTimeout(res, 30))
      window.dispatchEvent(pe('pointermove', 150, 402, 1))
      window.dispatchEvent(pe('pointerup', 150, 402, 0))
    })
    await page.waitForFunction(() => document.body.classList.contains('side-hidden'), null, { timeout: 4000 })
    ok(true, 'fast leftward flick: sidebar collapsed on velocity alone')
    // pointercancel mid-swipe snaps back open
    await page.click('.side-toggle')
    await page.waitForFunction(() => !document.body.classList.contains('side-hidden'))
    await page.evaluate(() => {
      const pe = (type, x, y, b) => new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 7, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y, button: 0, buttons: b })
      document.querySelector('.sidebar').dispatchEvent(pe('pointerdown', 200, 400, 1))
      window.dispatchEvent(pe('pointermove', 120, 402, 1))
      window.dispatchEvent(pe('pointercancel', 120, 402, 0))
    })
    await page.waitForTimeout(500)
    s = await state()
    ok(!s.hidden && s.display === 'flex', 'pointercancel mid-swipe: snapped back open', s)
    // Row leftward swipe in edit mode: drawer follows, row drag yields, trailing click suppressed (fresh page: harness noPicker must run before load so edit mode enters without a file modal)
    {
      const T = await setup(async (ctx) => { await ctx.addInitScript(H.noPicker) })
      const { page } = T
      await page.evaluate(() => window.offidia.setMode('edit'))
      await page.waitForFunction(() => document.body.classList.contains('editing'), null, { timeout: 4000 })
      const hash0 = await page.evaluate(() => location.hash)
      const midRow = await page.evaluate(async () => {
        const pe = (type, x, y, b) => new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 7, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y, button: 0, buttons: b })
        const row = document.querySelector('.tnode'), r = row.getBoundingClientRect()
        const x0 = r.left + r.width / 2, y0 = r.top + r.height / 2
        row.dispatchEvent(pe('pointerdown', x0, y0, 1))
        window.dispatchEvent(pe('pointermove', x0 - 170, y0 + 2, 1))
        await new Promise((res) => setTimeout(res, 50))
        return { x0, y0, translate: document.querySelector('.sidebar').style.translate, blockDragging: document.body.classList.contains('block-dragging'), ghost: !!document.querySelector('.tree-ghost') }
      })
      ok(/^-\d+px/.test(midRow.translate) && !midRow.blockDragging && !midRow.ghost, 'row leftward swipe in edit mode: drawer follows, row drag yields', midRow)
      await page.evaluate((pt) => {
        window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, pointerId: 7, pointerType: 'touch', isPrimary: true, clientX: pt.x, clientY: pt.y, buttons: 0 }))
        document.querySelector('.tnode')?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
      }, { x: midRow.x0 - 170, y: midRow.y0 })
      await page.waitForFunction(() => document.body.classList.contains('side-hidden'), null, { timeout: 4000 })
      await page.waitForTimeout(300)
      eq('close-swipe: trailing click suppressed (no navigation)', await page.evaluate(() => location.hash), hash0)
      await T.browser.close()
    }
    await T.browser.close()
  }

  // ---- Mobile: save status hidden from topbar, lives in ⋯ menu; desktop unchanged ----
  {
    const T = await setup(async (ctx) => { await ctx.addInitScript(H.noPicker) })
    const { page } = T
    await page.evaluate(() => window.offidia.setMode('edit'))
    await page.waitForFunction(() => document.body.classList.contains('editing'), null, { timeout: 4000 })
    if (await page.evaluate(() => !document.body.classList.contains('side-hidden'))) await page.click('.side-toggle')
    await page.waitForFunction(() => document.body.classList.contains('side-hidden'))
    const st = () => page.evaluate(() => ({
      disp: getComputedStyle(document.querySelector('.topbar .status')).display,
      text: document.querySelector('.topbar .status').textContent.trim(),
    }))
    const s0 = await st()
    ok(s0.disp === 'none' && s0.text, 'mobile: save status hidden from topbar', s0)
    await page.evaluate(() => document.querySelector('.topbar .tb-btn[title="More"]')?.click())
    await page.waitForSelector('.menu .item', { timeout: 4000 })
    const label = await page.evaluate(() => document.querySelector('.menu .item .lb')?.textContent.trim())
    eq('mobile: save status is first ⋯ menu item', label, s0.text)
    await page.keyboard.press('Escape')
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.waitForTimeout(400)
    const s1 = await st()
    ok(s1.disp !== 'none', 'desktop: save status back in topbar', s1)
    await page.evaluate(() => document.querySelector('.topbar .tb-btn[title="More"]')?.click())
    await page.waitForSelector('.menu .item', { timeout: 4000 })
    const labels = await page.evaluate(() => [...document.querySelectorAll('.menu .item .lb')].map((e) => e.textContent.trim()))
    ok(!labels.includes(s1.text), 'desktop: no duplicate save-status menu item', labels)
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
    if (await page.evaluate(() => document.body.classList.contains('side-hidden'))) await page.click('.side-toggle') // Button lives in the sidebar: open it first (open at boot on narrow, so usually already open)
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
