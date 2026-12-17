// Mobile todo checkbox: in view mode a touch tap ticks/unchecks directly (no edit-mode switch),
// hit area >=36px on touch, locked page stays inert, desktop rendering unchanged (16px native box).
const H = require('./lib/harness'), { ok, fails } = H

const DOC = { format: 'offidia/notes', version: 1, docId: 'test-todo-view-tap', title: 'T', home: 'p1', pages: [
  { id: 'p1', title: 'Tasks', icon: '', parent: null, blocks: [
    { id: 't1', type: 'todo', html: 'Call mom' },
  ] },
  { id: 'p2', title: 'Locked', icon: '', parent: null, locked: true, blocks: [
    { id: 't2', type: 'todo', html: 'Frozen task' },
  ] },
] }

async function setup(viewport, touch) {
  const file = H.copy('offidia.html', 'full')
  const browser = await H.chromium.launch()
  const ctx = await browser.newContext({ viewport, hasTouch: touch, isMobile: touch })
  await ctx.addInitScript(H.noPicker)
  const page = await ctx.newPage()
  page.setDefaultTimeout(20000)
  const errs = H.watchErrors(page)
  await page.goto(H.url(file))
  await page.waitForFunction(() => !!window.offidia)
  await page.evaluate((d) => window.offidia.loadDoc(JSON.stringify(d)), DOC)
  return { browser, page, errs }
}

;(async () => {
  // ---- Phone 375px touch: view-mode tap ticks, enlarged hit area, mode stays view ----
  {
    const T = await setup({ width: 375, height: 812 }, true)
    const { page } = T
    await page.click('.tree .tnode')
    await page.waitForFunction(() => document.body.classList.contains('side-hidden'))
    await page.waitForSelector('.blk[data-id=t1] input[type=checkbox]')
    const mode = await page.evaluate(() => offidia.status().mode)
    ok(mode === 'view', 'mobile tap test starts in view mode', mode)
    const state = () => page.evaluate(() => ({
      disabled: document.querySelector('.blk[data-id=t1] input[type=checkbox]').disabled,
      checked: offidia.doc().pages.find((p) => p.id === 'p1').blocks.find((b) => b.id === 't1').checked === true,
      done: document.querySelector('.blk[data-id=t1]').classList.contains('done'),
    }))
    ok(!(await state()).disabled, 'view mode: todo checkbox enabled on main page')
    const cb = page.locator('.blk[data-id=t1] input[type=checkbox]')
    const box = await cb.boundingBox()
    ok(box && box.width >= 36 && box.height >= 36, 'touch: checkbox hit area at least 36px', box)
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2)
    await page.waitForTimeout(400)
    let s = await state()
    ok(s.checked && s.done, 'touch tap on checkbox checks todo in view mode', s)
    ok((await page.evaluate(() => offidia.status().mode)) === 'view', 'mode stays view after tick (no edit switch)')
    // Near-edge tap inside the enlarged hit area but outside the 18px visual box unchecks again
    const box2 = await page.locator('.blk[data-id=t1] input[type=checkbox]').boundingBox()
    await page.touchscreen.tap(box2.x + box2.width - 4, box2.y + box2.height / 2)
    await page.waitForTimeout(400)
    s = await state()
    ok(!s.checked && !s.done, 'tap at hit-area edge (outside visual glyph) unchecks', s)
    // Persistence: serialize -> loadDoc round-trip keeps unchecked; tick once more and round-trip again
    await page.touchscreen.tap(box2.x + box2.width / 2, box2.y + box2.height / 2)
    await page.waitForTimeout(400)
    const ser = await page.evaluate(() => offidia.serialize ? offidia.serialize() : null)
    if (ser) {
      await page.evaluate(() => window.offidia.setMode('view'))
      await page.evaluate((d) => window.offidia.loadDoc(d), ser)
      await page.waitForTimeout(400)
      s = await page.evaluate(() => offidia.doc().pages.find((p) => p.id === 'p1').blocks.find((b) => b.id === 't1').checked === true)
      ok(s === true, 'checked state survives serialize/loadDoc round-trip', s)
    } else {
      ok((await state()).checked, 'checked state recorded in doc (no serialize API)')
    }
    // Locked page: checkbox inert in view mode
    await page.evaluate(() => { location.hash = '#p/p2' })
    await page.waitForSelector('.blk[data-id=t2] input[type=checkbox]', { timeout: 8000 }).catch(() => {})
    const locked = await page.evaluate(() => {
      const el = document.querySelector('.blk[data-id=t2] input[type=checkbox]')
      return el ? { disabled: el.disabled } : null
    })
    ok(locked && locked.disabled, 'locked page: todo checkbox disabled in view mode', locked)
    if (locked) {
      const lb = await page.locator('.blk[data-id=t2] input[type=checkbox]').boundingBox()
      if (lb) await page.touchscreen.tap(lb.x + lb.width / 2, lb.y + lb.height / 2)
      await page.waitForTimeout(300)
      const t2checked = await page.evaluate(() => offidia.doc().pages.find((p) => p.id === 'p2').blocks.find((b) => b.id === 't2').checked === true)
      ok(!t2checked, 'locked page: tap does not check todo', t2checked)
    }
    ok(!T.errs.length, 'no console errors (mobile)', T.errs.slice(0, 5))
    await T.browser.close()
  }

  // ---- Desktop 1300px: native 16px box unchanged, view-mode click ticks, keyboard Space twice (refocus) ----
  {
    const T = await setup({ width: 1300, height: 900 }, false)
    const { page } = T
    await page.evaluate(() => { location.hash = '#p/p1' })
    await page.waitForSelector('.blk[data-id=t1] input[type=checkbox]')
    const box = await page.locator('.blk[data-id=t1] input[type=checkbox]').boundingBox()
    ok(box && Math.round(box.width) === 16 && Math.round(box.height) === 16, 'desktop: checkbox stays native 16px', box)
    const checked = () => page.evaluate(() => offidia.doc().pages.find((p) => p.id === 'p1').blocks.find((b) => b.id === 't1').checked === true)
    await page.locator('.blk[data-id=t1] input[type=checkbox]').focus()
    await page.keyboard.press('Space')
    await page.waitForTimeout(300)
    ok(await checked(), 'desktop view: Space checks todo')
    const focused = await page.evaluate(() => document.activeElement && document.activeElement.closest('.blk')?.dataset.id === 't1')
    ok(focused, 'focus returns to same checkbox after toggle re-render', focused)
    await page.keyboard.press('Space')
    await page.waitForTimeout(300)
    ok(!(await checked()), 'desktop view: second Space unchecks (focus kept)')
    ok(!T.errs.length, 'no console errors (desktop)', T.errs.slice(0, 5))
    await T.browser.close()
  }

  process.exit(fails() ? 1 : 0)
})().catch(async (e) => { console.log('FAIL exception ' + e.message + '\n' + (e.stack || '')); process.exit(1) })
