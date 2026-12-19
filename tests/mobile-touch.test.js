// Mobile & small tablet (<=900px) Master-Detail navigation: Sidebar as root page, Note as detail page,
// 1-level Back, left-edge swipe back, safe-area/scroll CSS contract, and mobile OTA badge (app-update.js).
const H = require('./lib/harness'), { ok, eq } = H
const crypto = require('crypto')

async function setup(extra, viewport = { width: 375, height: 812 }) {
  const file = H.copy('offidia.html', 'full')
  const browser = await H.chromium.launch()
  const ctx = await browser.newContext({ viewport, hasTouch: true, isMobile: viewport.width <= 900 })
  if (extra) await extra(ctx)
  const page = await ctx.newPage()
  page.setDefaultTimeout(20000)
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
  // ---- Safe-area + scroll CSS contract + Master-Detail root on phone (375x812) ----
  {
    const T = await setup()
    await T.page.waitForFunction(() => !document.querySelector('#splash'))
    const r = await T.page.evaluate(() => ({
      splash: !!document.querySelector('#splash'),
      sideW: document.querySelector('.sidebar').offsetWidth,
      sideOpen: !document.body.classList.contains('side-hidden'),
      mainDisp: getComputedStyle(document.querySelector('main.main')).display,
      sideHeaderPadL: parseFloat(getComputedStyle(document.querySelector('.side-header')).paddingLeft),
      fabDisp: getComputedStyle(document.querySelector('.ai-fab')).display,
      meta: document.querySelector('meta[name=viewport]').content,
      sat: getComputedStyle(document.documentElement).getPropertyValue('--sat'),
      sab: getComputedStyle(document.documentElement).getPropertyValue('--sab'),
      touch: getComputedStyle(document.querySelector('.scroller')).touchAction,
      over: getComputedStyle(document.querySelector('.scroller')).overscrollBehavior,
      bodyOver: getComputedStyle(document.body).overscrollBehavior,
      rootState: !!history.state?.offidiaRoot,
    }))
    ok(!r.splash, 'splash screen removed after first render (no black flash)', r.splash)
    ok(r.sideOpen && r.sideW === 375, 'narrow width: full-screen sidebar open at boot', r)
    eq('narrow root: main.main is hidden while sidebar is active', r.mainDisp, 'none')
    ok(r.sideHeaderPadL < 30, 'narrow root: side-header has no fixed-toggle cutout hole', r.sideHeaderPadL)
    eq('narrow root: AI FAB hidden on sidebar', r.fabDisp, 'none')
    ok(r.rootState, 'narrow root: initial history state marked offidiaRoot', r.rootState)
    await T.page.click('.tree .tnode')
    await T.page.waitForFunction(() => document.body.classList.contains('side-hidden'))
    const topbarH = await T.page.evaluate(() => getComputedStyle(document.querySelector('.topbar')).height)
    ok(parseFloat(topbarH) >= 54, 'narrow note: app bar 55px (+20% solid bar)', topbarH)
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
      const card = (sel, title, meta, def) => `<div class="nb-card${sel ? ' sel' : ''}" tabindex="0" role="button">
        <span class="nb-card-icon">📒</span>
        <span class="nb-card-mid"><div class="nb-card-title">${title}</div><div class="nb-card-meta">${meta}</div></span>
        ${(sel || def) ? `<span class="nb-badges">${sel ? '<span class="nb-badge">Current</span>' : ''}${def ? '<span class="nb-badge def">Default</span>' : ''}</span>` : ''}
        <button class="nb-cbtn nb-defbtn${def ? ' on' : ''}" type="button" aria-label="Set as default notebook"></button><button class="nb-cbtn" type="button" aria-label="Rename"></button><button class="nb-cbtn nb-more" type="button" aria-label="More"></button></div>`
      document.body.insertAdjacentHTML('beforeend', `<div class="modal-back"><div class="modal nb-modal"><h2>Notebooks</h2>
        <div class="nb-list">${card(true, 'Offidia — personal notes notebook', '30 pages · 12/15/2026', true)}${card(false, 'New document', '3 pages · 12/15/2026', true)}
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
        badgesBelowTitle: [...document.querySelectorAll('.nb-badge')].every((b) => b.offsetTop > b.closest('.nb-card').querySelector('.nb-card-mid').offsetTop),
        btnMinH: Math.min(...[...document.querySelectorAll('.nb-cbtn')].map((b) => b.clientHeight)),
        btnH: a.querySelector('.nb-cbtn').clientHeight,
        overflow: cards.some((c) => c.scrollWidth > c.clientWidth + 1),
        newH: q('.nb-new').clientHeight,
      }
    })
    ok(r.modalW === r.vw, 'notebooks modal: full-width bottom sheet on mobile', r)
    ok(r.titleW >= 140, 'notebooks card: title gets the row (not starved by badge+buttons)', r.titleW)
    ok(r.metaH <= 20, 'notebooks card: meta on one line (no per-word wrap)', r.metaH)
    ok(r.badgeBelowTitle && r.badgesBelowTitle, 'notebooks card: badges move to second row')
    ok(r.btnMinH >= 40, 'notebooks card: star/rename/more targets >=40px', r.btnMinH)
    ok(!r.overflow && r.newH >= 44, 'notebooks modal: no horizontal overflow, New notebook row >=44px', r)
    await T.browser.close()
  }

  // ---- Master-Detail 1-level navigation, Topbar Back, Browser Back, tablet (768x1024), 900/901 boundary ----
  {
    const T = await setup()
    const { page } = T
    ok(await page.evaluate(() => !document.body.classList.contains('side-hidden')), 'starts on sidebar')
    // Tapping a tree row enters Note detail view with arrow-left Back button
    await page.click('.tree .tnode')
    await page.waitForFunction(() => document.body.classList.contains('side-hidden'), null, { timeout: 4000 })
    const noteSt = await page.evaluate(() => ({
      mainDisp: getComputedStyle(document.querySelector('main.main')).display,
      arrowDisp: getComputedStyle(document.querySelector('.side-toggle .st-narrow')).display,
      wideDisp: getComputedStyle(document.querySelector('.side-toggle .st-wide')).display,
      toggleTitle: document.querySelector('.side-toggle').title,
      noteState: !!history.state?.offidiaNote,
    }))
    ok(noteSt.mainDisp !== 'none' && noteSt.noteState, 'note view shown and tagged offidiaNote', noteSt)
    ok(noteSt.arrowDisp !== 'none' && noteSt.wideDisp === 'none', 'narrow toggle displays arrow-left only', noteSt)
    eq('narrow toggle aria/title label', noteSt.toggleTitle, 'Back to notes')

    // Navigating Note A -> Note B replaces single offidiaNote frame, so 1-level Back returns straight to Sidebar
    const hashA = await page.evaluate(() => location.hash)
    await page.keyboard.press('Control+k')
    await page.waitForSelector('.modal.search .res')
    await page.locator('.modal.search .res').nth(1).click()
    await page.waitForFunction((h) => location.hash !== h && !document.querySelector('.modal.search'), hashA, { timeout: 4000 })
    ok(await page.evaluate(() => document.body.classList.contains('side-hidden') && !!history.state?.offidiaNote), 'still in note detail after Note A -> Note B')
    await page.click('.side-toggle')
    await page.waitForFunction(() => !document.body.classList.contains('side-hidden') && getComputedStyle(document.querySelector('main.main')).display === 'none', null, { timeout: 4000 })
    ok(await page.evaluate(() => !!history.state?.offidiaRoot), 'topbar Back from Note B returns 1-level to Sidebar root')

    // Browser Back (history.back()) returns cleanly from Note to Sidebar
    await page.click('.tree .tnode')
    await page.waitForFunction(() => document.body.classList.contains('side-hidden'), null, { timeout: 4000 })
    await page.evaluate(() => history.back())
    await page.waitForFunction(() => !document.body.classList.contains('side-hidden') && getComputedStyle(document.querySelector('main.main')).display === 'none', null, { timeout: 4000 })
    ok(await page.evaluate(() => !!history.state?.offidiaRoot), 'browser Back pops Note back to Sidebar root')
    await T.browser.close()

    // Small tablet (768x1024) + 900x1200 boundary open Sidebar as main page; 901x800 uses split view
    for (const vp of [{ width: 768, height: 1024 }, { width: 900, height: 1200 }]) {
      const TB = await setup(null, vp)
      const st = await TB.page.evaluate(() => ({
        sideOpen: !document.body.classList.contains('side-hidden'),
        sideW: document.querySelector('.sidebar').offsetWidth,
        mainDisp: getComputedStyle(document.querySelector('main.main')).display,
      }))
      ok(st.sideOpen && st.sideW === vp.width && st.mainDisp === 'none', `${vp.width}x${vp.height}: starts on full-width Sidebar root`, st)
      await TB.page.click('.tree .tnode')
      await TB.page.waitForFunction(() => document.body.classList.contains('side-hidden'), null, { timeout: 4000 })
      ok(await TB.page.evaluate(() => getComputedStyle(document.querySelector('main.main')).display !== 'none'), `${vp.width}x${vp.height}: tapping note shows detail view`)
      if (vp.width === 768) {
        await TB.page.setViewportSize({ width: 1100, height: 800 })
        await TB.page.waitForFunction(() => !document.body.classList.contains('side-hidden') && getComputedStyle(document.querySelector('.sidebar')).display !== 'none' && getComputedStyle(document.querySelector('main.main')).display !== 'none', null, { timeout: 4000 })
        ok(await TB.page.evaluate(() => document.querySelector('.side-toggle').getAttribute('aria-label') === 'Sidebar' && getComputedStyle(document.querySelector('.st-wide')).display !== 'none'), 'resize narrow->wide restores desktop split view & Sidebar label')
      }
      await TB.browser.close()
    }
    const W = await setup(null, { width: 901, height: 800 })
    const ws = await W.page.evaluate(() => ({
      sideDisp: getComputedStyle(document.querySelector('.sidebar')).display,
      mainDisp: getComputedStyle(document.querySelector('main.main')).display,
      wideIcon: getComputedStyle(document.querySelector('.side-toggle .st-wide')).display,
      narrowIcon: getComputedStyle(document.querySelector('.side-toggle .st-narrow')).display,
    }))
    ok(ws.sideDisp !== 'none' && ws.mainDisp !== 'none' && ws.wideIcon !== 'none' && ws.narrowIcon === 'none', '901px wide boundary keeps side-by-side split view', ws)
    await W.browser.close()
  }

  // ---- Left-edge swipe back on Note (and NO swipe-to-dismiss on Sidebar root) ----
  {
    const T = await setup()
    const { page } = T
    // Sidebar root ignores leftward swipe
    await swipe(page, [[220, 400], [40, 404]])
    await page.waitForTimeout(300)
    ok(await page.evaluate(() => !document.body.classList.contains('side-hidden') && !document.querySelector('.sidebar').style.translate && !document.body.classList.contains('side-dragging')), 'sidebar root: leftward swipe does nothing')

    // Enter Note, then test mid-swipe follow + release to Sidebar
    await page.click('.tree .tnode')
    await page.waitForFunction(() => document.body.classList.contains('side-hidden'), null, { timeout: 4000 })
    await page.evaluate(() => {
      const pe = (type, x, y) => new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 7, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y, button: 0, buttons: 1 })
      document.body.dispatchEvent(pe('pointerdown', 6, 400))
      window.dispatchEvent(pe('pointermove', 160, 404))
    })
    const mid = await page.evaluate(() => ({
      dragging: document.body.classList.contains('side-dragging'),
      mainT: document.querySelector('main.main').style.translate,
      sideT: document.querySelector('.sidebar').style.translate,
      ov: document.body.style.getPropertyValue('--side-ov'),
      sideDisp: getComputedStyle(document.querySelector('.sidebar')).display,
    }))
    ok(mid.dragging && mid.sideDisp === 'flex', 'mid-swipe on note: dragging active and sidebar visible underneath', mid)
    ok(/^\d+px/.test(mid.mainT), 'mid-swipe on note: main.main translates right with finger', mid.mainT)
    ok(/^-\d+px/.test(mid.sideT), 'mid-swipe on note: sidebar parallax translates from negative px', mid.sideT)
    ok(Number(mid.ov) > 0 && Number(mid.ov) < 1, 'mid-swipe on note: overlay opacity tracks progress', mid.ov)
    await page.evaluate(() => window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, pointerId: 7, pointerType: 'touch', isPrimary: true, clientX: 200, clientY: 405, button: 0, buttons: 0 })))
    await page.waitForFunction(() => !document.body.classList.contains('side-hidden') && getComputedStyle(document.querySelector('main.main')).display === 'none', null, { timeout: 4000 })
    ok(await page.evaluate(() => !!history.state?.offidiaRoot), 'long edge-swipe release: returned to Sidebar root')

    // Short edge swipe snaps back to Note; pointercancel snaps back; vertical swipe from edge stays on Note
    await page.click('.tree .tnode')
    await page.waitForFunction(() => document.body.classList.contains('side-hidden'), null, { timeout: 4000 })
    await page.evaluate(async () => {
      const pe = (type, x, y, b) => new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 7, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y, button: 0, buttons: b })
      document.body.dispatchEvent(pe('pointerdown', 5, 400, 1))
      window.dispatchEvent(pe('pointermove', 40, 402, 1))
      await new Promise((res) => setTimeout(res, 200))
      window.dispatchEvent(pe('pointerup', 40, 402, 0))
    })
    await page.waitForTimeout(400)
    ok(await page.evaluate(() => document.body.classList.contains('side-hidden') && !document.querySelector('main.main').style.translate), 'short edge-swipe: snapped back to Note')

    await page.evaluate(() => {
      const pe = (type, x, y, b) => new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 7, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y, button: 0, buttons: b })
      document.body.dispatchEvent(pe('pointerdown', 5, 400, 1))
      window.dispatchEvent(pe('pointermove', 120, 402, 1))
      window.dispatchEvent(pe('pointercancel', 120, 402, 0))
    })
    await page.waitForTimeout(400)
    ok(await page.evaluate(() => document.body.classList.contains('side-hidden') && !document.body.classList.contains('side-dragging')), 'pointercancel mid-swipe: snapped back to Note')

    await swipe(page, [[5, 400], [8, 600]])
    await page.waitForTimeout(300)
    ok(await page.evaluate(() => document.body.classList.contains('side-hidden') && !document.body.classList.contains('side-dragging')), 'vertical swipe from edge: scroll wins, stays on Note')
    await T.browser.close()
  }

  // ---- Touch: tap on block text reveals the right-side gutter (narrow + hover:none), row shifts via padding-right ----
  {
    const T = await setup(async (ctx) => {
      await ctx.addInitScript(() => { try { Object.defineProperty(window, 'showOpenFilePicker', { value: undefined, configurable: true }) } catch {} })
    })
    const { page } = T
    await page.click('.tree .tnode')
    await page.waitForFunction(() => document.body.classList.contains('side-hidden'), null, { timeout: 4000 })
    await page.evaluate(() => offidia.setMode('edit'))
    await page.waitForFunction(() => offidia.status().mode === 'edit')
    const blk = await page.locator('.blk[data-id]').first().boundingBox()
    await page.touchscreen.tap(blk.x + Math.min(120, blk.width / 2), blk.y + blk.height / 2)
    await page.waitForTimeout(400)
    const r = await page.evaluate(() => {
      const g = document.querySelector('.gutter'), row = document.querySelector('.blk.gutter-on')
      if (!g || !row) return { vis: false, on: !!row, side: g?.dataset.side || '' }
      const gr = g.getBoundingClientRect(), rr = row.getBoundingClientRect()
      return { vis: !g.hidden && getComputedStyle(g).display !== 'none', on: true, side: g.dataset.side || '', right: gr.right, rowRight: rr.right }
    })
    ok(r.vis && r.on && r.side === 'right', 'touch tap on block text: right gutter shown on the tapped row', r)
    ok(r.right <= r.rowRight - 4 && r.right >= r.rowRight - 70, 'touch gutter: icon inset from the row right edge, not flush to the side', r)
    // Real CDP touch drag on the handle (synthetic PointerEvents bypass touch-action pan arbitration)
    const hb = await page.locator('.g-handle').boundingBox()
    ok(!!hb, 'touch gutter: drag handle present')
    const domIds = () => page.evaluate(() => [...document.querySelectorAll('.blk[data-id]')].map((r) => r.dataset.id))
    const beforeIds = await domIds()
    if (hb) {
      const cx = hb.x + hb.width / 2, cy = hb.y + hb.height / 2
      const cdp = await page.context().newCDPSession(page)
      const t = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts })
      await t('touchStart', [{ x: cx, y: cy, id: 0 }])
      for (let i = 1; i <= 16; i++) { await t('touchMove', [{ x: cx, y: cy + i * 12, id: 0 }]); await page.waitForTimeout(30) } // 192px: first starter block is ~142px tall at 375px
      await page.waitForTimeout(150)
      await t('touchEnd', [])
      await cdp.detach()
    }
    await page.waitForTimeout(400)
    const afterIds = await domIds()
    ok(afterIds[0] !== beforeIds[0], 'real touch gutter drag: first block moved down', { before: beforeIds.slice(0, 3), after: afterIds.slice(0, 3) })
    const errs = T.errs.filter((e) => !/net::ERR_FAILED|Failed to load resource/.test(e))
    ok(!errs.length, 'touch gutter drag: no page errors', errs)
    await T.browser.close()
  }

  // ---- Mobile OTA: manifest routes fulfill -> badge shows, tap applies ----
  {
    const BUNDLE = '<!DOCTYPE html><title>ota-shell-test</title>offidiaMobile'
    const SHA = crypto.createHash('sha256').update(BUNDLE).digest('hex')
    const T = await setup(async (ctx) => {
      await ctx.route('https://offidia.onrender.com/**', async (r) => {
        const u = new URL(r.request().url())
        const cors = { 'access-control-allow-origin': '*' }
        if (u.pathname === '/api/health') return r.fulfill({ status: 200, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify({ ok: true, auth: false, mode: 'loopback' }) })
        if (u.pathname === '/api/app/manifest') return r.fulfill({ status: 200, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify({ version: '9.9.9', build: 'testbuild1', sha256: SHA, bytes: Buffer.byteLength(BUNDLE), url: '/api/app/bundle', minNative: '', notes: '', force: false }) })
        if (u.pathname === '/api/app/bundle') return r.fulfill({ status: 200, headers: { ...cors, 'content-type': 'text/html' }, body: BUNDLE })
        return r.abort()
      })
      await ctx.addInitScript(() => {
        window.__otaApplied = false
        window.Capacitor = { Plugins: { OffidiaOta: {
          init: async () => ({ version: '', build: '', nativeVersion: '9.9.9' }),
          install: async () => ({ ok: true }),
          activate: async () => ({ applied: true }),
          confirm: async () => ({ ok: true }),
        } } }
        window.offidiaMobile = {
          onUpdate(cb) { window.__otaCb = cb },
          applyUpdate(meta) { window.__otaApplied = meta || true },
        }
      })
    })
    const { page } = T
    await page.waitForFunction(() => { const b = document.querySelector('.topbar .upd-badge'); return b && !b.hidden }, null, { timeout: 10000 })
    const b = await page.evaluate(() => {
      const badge = document.querySelector('.topbar .upd-badge')
      return { badgeHidden: !badge || badge.hidden, text: badge ? badge.textContent : '', applied: window.__otaApplied }
    })
    ok(!b.badgeHidden && b.text.includes('9.9.9'), 'OTA badge visible on mobile with new version', b)
    ok(b.applied, 'live apply fired after verified download', b)
    const errs = T.errs.filter((e) => !/net::ERR_FAILED|Failed to load resource/.test(e))
    ok(!errs.length, 'no console errors (except the aborted Mongo probe)', errs)
    await T.browser.close()
  }

  // ---- Real touch: long-press arms a sidebar page row, drag reorders the tree ----
  {
    const T = await setup(async (ctx) => {
      await ctx.addInitScript(() => { try { Object.defineProperty(window, 'showOpenFilePicker', { value: undefined, configurable: true }) } catch {} })
    })
    const { page } = T
    await page.waitForFunction(() => !document.querySelector('#splash'))
    await page.evaluate(() => { offidia.setMode('edit') })
    await page.waitForFunction(() => offidia.status().mode === 'edit')
    const rowTitles = () => page.evaluate(() => [...document.querySelectorAll('.tree .tnode[data-id] .tt')].map((e) => e.textContent))
    const before = await rowTitles()
    ok(before.length >= 2, 'sidebar touch drag: at least two page rows', before)
    const rowBox = await page.locator('.tree .tnode[data-id]').nth(1).boundingBox()
    const firstBox = await page.locator('.tree .tnode[data-id]').nth(0).boundingBox()
    const cx = rowBox.x + 60, cy = rowBox.y + rowBox.height / 2, ty = firstBox.y + 3
    const cdp = await page.context().newCDPSession(page)
    const t = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts })
    await t('touchStart', [{ x: cx, y: cy, id: 0 }])
    await page.waitForTimeout(600) // Long-press arm fires at 400ms
    const armed = await page.evaluate((i) => !!document.querySelectorAll('.tree .tnode[data-id]')[i]?.classList.contains('tree-arm'), 1)
    ok(armed, 'sidebar touch drag: long-press arms the row (tree-arm)', armed)
    for (let i = 1; i <= 6; i++) { await t('touchMove', [{ x: cx, y: cy + (ty - cy) * i / 6, id: 0 }]); await page.waitForTimeout(40) }
    await page.waitForTimeout(150)
    await t('touchEnd', [])
    await cdp.detach()
    await page.waitForTimeout(500)
    const after = await rowTitles()
    ok(after[0] === before[1], 'real touch sidebar drag: page moved above the first row', { before: before.slice(0, 3), after: after.slice(0, 3) })
    const errs = T.errs.filter((e) => !/net::ERR_FAILED|Failed to load resource/.test(e))
    ok(!errs.length, 'sidebar touch drag: no page errors', errs)
    await T.browser.close()
  }

  // ---- Literal null: null title/icon data and empty chart rows never render the word null ----
  {
    const { page } = await H.open({ kind: 'empty+hook', edit: true })
    const r = await page.evaluate((s) => window.__ev(s), `(() => { const np = newPage(null); const p = { title: null, icon: null, cover: null }; normalizePageLook(p); showChartTip({ clientX: 10, clientY: 10 }, { title: 'T', lines: [], rows: [] }); const tipText = (document.querySelector('.ch-tip') || {}).textContent || '(no tip)'; hideChartTip(); return { npTitle: np.title, pTitle: p.title, pIcon: p.icon, tipText } })()`)
    eq('null guard: newPage(null) title coerced to empty', r.npTitle, '')
    eq('null guard: normalizePageLook coerces null title/icon to empty', [r.pTitle, r.pIcon], ['', ''])
    ok(!/\bnull\b/.test(r.tipText), 'null guard: empty-rows chart tooltip shows no null text', r.tipText)
  }

  // ---- View settings on DB page has no literal null; narrow tab bar keeps active tab icon unclipped ----
  {
    const T = await setup(async (ctx) => {
      await ctx.addInitScript(() => { try { Object.defineProperty(window, 'showOpenFilePicker', { value: undefined, configurable: true }) } catch {} })
    })
    const { page } = T
    await page.waitForFunction(() => !document.querySelector('#splash'))
    await page.evaluate(() => { offidia.setMode('edit'); location.hash = '#p/p-dm-tasks'; document.body.classList.add('side-hidden') })
    await page.waitForFunction(() => offidia.status().mode === 'edit')
    await page.waitForSelector('.db-tab.on')
    await page.click('.db-tab.on')
    await page.waitForSelector('.dbpop.view-settings')
    const r = await page.evaluate(() => {
      const popText = (document.querySelector('.dbpop.view-settings') || {}).textContent || ''
      const tabs = document.querySelector('.db-tabs')
      const tab = document.querySelector('.db-tab.on')
      const icon = tab && tab.querySelector('.vi')
      const clipped = tabs && icon ? icon.getBoundingClientRect().left < tabs.getBoundingClientRect().left - 1 : false
      return { popText, clipped }
    })
    ok(!/\bnull\b/.test(r.popText), 'db view settings on DB page shows no literal null', r.popText.slice(0, 160))
    ok(!r.clipped, 'db active tab icon is not clipped on left edge at 375px')

    // Mobile DB table layout: full-bleed (even with fullWidth), no sticky gut/ck, compact ... menu, bigger fonts, per-column pin & width stepper
    await page.keyboard.press('Escape')
    await page.waitForTimeout(150)
    await page.evaluate(() => {
      document.querySelector('.page.db-page')?.classList.add('full-width')
    })
    await page.waitForSelector('.db-table .db-thead')
    const m = await page.evaluate(() => {
      const pageEl = document.querySelector('.page.db-page')
      const tbl = document.querySelector('.db-table')
      const tr = tbl.querySelector('.db-tr[data-row]')
      const gut = tr && tr.querySelector('.db-rh')
      const ck = tr && tr.querySelector('.db-gut.db-ck')
      const td = tr && tr.querySelector('.db-td')
      const headGut = tbl.querySelector('.db-thead > .db-gut:not(.db-ck):not(.db-rh)')
      const headFirst = tbl.querySelector('.db-thead .db-th[data-prop]')
      const calcFirst = tbl.querySelector('.db-calc .db-tf[data-prop]')
      const tab = document.querySelector('.db-tab')
      const tools = document.querySelector('.db-tools')
      const vis = (sel) => { const el = tools.querySelector(sel); return !!el && getComputedStyle(el).display !== 'none' }
      return {
        pagePadL: parseFloat(getComputedStyle(pageEl).paddingLeft),
        pagePadR: parseFloat(getComputedStyle(pageEl).paddingRight),
        tblL: Math.round(tbl.getBoundingClientRect().left),
        tblR: Math.round(tbl.getBoundingClientRect().right),
        vw: innerWidth,
        gutPos: gut ? getComputedStyle(gut).position : '',
        ckPos: ck ? getComputedStyle(ck).position : '',
        gutOrd: gut ? parseInt(getComputedStyle(gut).order, 10) : 0,
        headGutDisp: headGut ? getComputedStyle(headGut).display : '',
        headFirstX: headFirst ? headFirst.getBoundingClientRect().left : 0,
        bodyFirstX: td ? td.getBoundingClientRect().left : 0,
        calcFirstX: calcFirst ? calcFirst.getBoundingClientRect().left : -1,
        gutBorderR: gut ? getComputedStyle(gut).borderRightWidth : '',
        ckOrd: ck ? parseInt(getComputedStyle(ck).order, 10) : 0,
        tdFont: td ? parseFloat(getComputedStyle(td).fontSize) : 0,
        tabFont: tab ? parseFloat(getComputedStyle(tab).fontSize) : 0,
        autoVis: vis('.db-auto'),
        newVis: vis('.db-new'),
        newMoreVis: vis('.db-new-more'),
        menuVis: vis('.db-bar-menu'),
      }
    })
    eq('mobile db-page fullWidth: zero side padding', [m.pagePadL, m.pagePadR], [0, 0])
    eq('mobile db-table: edge-to-edge full width', [m.tblL, m.tblR], [0, m.vw])
    eq('mobile db-table: handle static at row end, no checkbox column by default', [m.gutPos, m.ckPos], ['static', ''])
    ok(m.gutOrd === 1 && m.ckOrd === 0, 'mobile db-table: handle at row end (last, after filler), checkbox absent', m)
    ok(m.headGutDisp === 'none' && Math.abs(m.headFirstX - m.bodyFirstX) <= 1.5, 'mobile db-table: head spacer hidden, head/body first column aligned', m)
    ok(m.calcFirstX < 0 || Math.abs(m.calcFirstX - m.bodyFirstX) <= 1.5, 'mobile db-table: calc row first column aligned', m)
    ok(m.gutBorderR === '1px', 'mobile db-table: handle right frame', m)
    ok(m.tdFont >= 15 && m.tabFont >= 15, 'mobile db-table: larger readable font sizes', m)
    ok(!m.autoVis && !m.newVis && !m.newMoreVis && m.menuVis, 'mobile db-bar: hides Auto/New/arrow, shows only ... menu', m)
    await page.click('.db-bar-menu')
    await page.waitForSelector('.menu')
    const menuText = await page.evaluate(() => document.querySelector('.menu').textContent)
    ok(menuText.includes('New') && menuText.includes('New from template'), 'mobile ... menu includes New and New from template', menuText)
    ok(menuText.includes('Add column') && menuText.includes('Row checkboxes') && !menuText.includes('Add property'), 'mobile ... menu includes Add column and Row checkboxes', menuText)
    await page.keyboard.press('Escape')
    await page.waitForTimeout(100)
    // Per-column pin & width stepper in column menu
    const colTh = page.locator('.db-thead .db-th[data-prop]').nth(1)
    const colId = await colTh.getAttribute('data-prop')
    const wBefore = await colTh.evaluate((el) => el.offsetWidth)
    await colTh.click()
    await page.waitForSelector('.dbpop .db-colw')
    await page.click('.dbpop button:has-text("Pin this column")')
    await page.waitForTimeout(100)
    const pinState = await page.evaluate((id) => ({
      frozenCount: document.querySelectorAll('.db-thead .db-th.frozen').length,
      frozenId: document.querySelector('.db-thead .db-th.frozen')?.dataset.prop || '',
    }), colId)
    ok(pinState.frozenCount === 1 && pinState.frozenId === colId, 'per-column pin freezes only that column', pinState)
    await page.click('.dbpop .db-colw button[aria-label="Wider"]')
    await page.waitForTimeout(100)
    const wAfter = await page.locator(`.db-thead .db-th[data-prop="${colId}"]`).evaluate((el) => el.offsetWidth)
    ok(wAfter >= wBefore + 20, 'column width stepper increases width', { wBefore, wAfter })
    await page.click('.dbpop button:has-text("Unpin column")')
    await page.waitForTimeout(100)
    const unpinCount = await page.evaluate(() => document.querySelectorAll('.db-thead .db-th.frozen').length)
    eq('unpin removes frozen class', unpinCount, 0)
    await T.browser.close()
  }

  await H.closeAll()
})()
