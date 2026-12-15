// Sidebar width handle: drag to resize (min·max), remembered, drag to the left edge to collapse · drag back to reopen, click to collapse, narrow window
const H = require('./lib/harness'), { ok, eq } = H
;(async () => {
  const { page, errs } = await H.open({ kind: 'empty' })
  const togglePosition = (p) => p.locator('.side-toggle').evaluate((button) => {
    const { x, y } = button.getBoundingClientRect()
    return `${x},${y}`
  })
  const expandedTogglePosition = await togglePosition(page)
  const st = () => page.evaluate(() => {
    const sb = document.querySelector('.sidebar'), rz = document.querySelector('.sidebar > .side-rz')
    const r = rz && rz.getBoundingClientRect()
    return { w: Math.round(sb.getBoundingClientRect().width), hidden: document.body.classList.contains('side-hidden'),
      rz: !!r && r.width > 0, rzX: r ? r.left + r.width / 2 : 0, resizing: document.body.classList.contains('side-resizing'),
      lsW: localStorage.getItem('offidia:side-w'), lsHidden: localStorage.getItem('offidia:side-hidden') }
  })
  // Grab the handle at the sidebar's right edge (the border position) and move through the x positions in turn, then release. Width changes by the distance moved from the grab point
  const grab = async () => { const s = await st(); await page.mouse.move(s.w, 300); await page.mouse.down() }
  const drag = async (...xs) => {
    await grab()
    for (const x of xs) await page.mouse.move(x, 300, { steps: 6 })
    await page.mouse.up(); await page.waitForTimeout(80)
  }
  let s = await st()
  ok(s.rz, 'resize handle is shown on the sidebar edge', s)
  eq('default width', s.w, 250)
  ok(Math.abs(s.rzX - 250) <= 1, 'handle straddles the sidebar border', s.rzX)
  ok(await page.evaluate(() => getComputedStyle(document.querySelector('.side-rz')).cursor === 'col-resize'), 'handle shows the col-resize cursor')

  await drag(330)
  s = await st()
  eq('drag right widens the sidebar', s.w, 330)
  ok(!s.hidden && !s.resizing, 'still open, drag state cleared', s)
  eq('width is remembered', s.lsW, '330')
  await drag(1200)
  eq('width stops at the maximum', (await st()).w, 480)
  await drag(150)
  s = await st()
  eq('width stops at the minimum', s.w, 200)
  ok(!s.hidden, 'stopping above the collapse point keeps it open', s)

  // Dragging near the left edge collapses it, and moving back right without releasing reopens it
  await drag(300)
  await grab()
  await page.mouse.move(60, 300, { steps: 8 }); await page.waitForTimeout(60)
  s = await st()
  ok(s.hidden && s.resizing, 'dragging to the far left collapses during the drag', s)
  await page.mouse.move(280, 300, { steps: 8 }); await page.waitForTimeout(60)
  s = await st()
  ok(!s.hidden && s.w === 280, 'dragging back in the same gesture reopens it', s)
  await page.mouse.move(40, 300, { steps: 8 }); await page.mouse.up(); await page.waitForTimeout(80)
  s = await st()
  ok(s.hidden && !s.resizing, 'releasing on the far left leaves it collapsed', s)
  eq('collapsed state is remembered', s.lsHidden, 'true')
  eq('collapsing keeps the width from before the drag', s.lsW, '300')
  eq('sidebar toggle stays in place on desktop', await togglePosition(page), expandedTogglePosition)
  await page.click('.topbar .tb-btn'); await page.waitForTimeout(80)
  s = await st()
  ok(!s.hidden && s.w === 300, 'toolbar button reopens at the width from before the drag', s)

  // A plain click collapses it
  await page.mouse.click((await st()).rzX, 300); await page.waitForTimeout(80)
  ok((await st()).hidden, 'clicking the handle collapses the sidebar')
  await page.keyboard.press('Control+Backslash'); await page.waitForTimeout(80)
  s = await st()
  ok(!s.hidden && s.w === 300 && s.lsHidden === null, 'Ctrl+\\ reopens it', s)

  // Width is unchanged after reopening
  await page.reload(); await page.waitForFunction(() => !!window.offidia)
  eq('width survives a reload', (await st()).w, 300)
  // Same in edit mode
  await page.evaluate(() => window.offidia.setMode('edit')); await page.waitForSelector('body.editing')
  await drag(360)
  eq('edit mode: drag resizes too', (await st()).w, 360)
  await drag(250)
  eq('back to the default width clears the stored width', (await st()).lsW, null)
  ok(!errs.length, 'no console errors', errs.slice(0, 5))

  // Narrow window: a sidebar covering the body can still be dragged, and never wider than the window
  const N = await H.open({ kind: 'empty', viewport: { width: 600, height: 800 } })
  ok(await N.page.evaluate(() => document.body.classList.contains('side-hidden')), 'narrow: starts collapsed')
  const narrowTogglePosition = await togglePosition(N.page)
  await N.page.click('.topbar .tb-btn')
  await N.page.waitForFunction(() => !document.querySelector('.sidebar').getAnimations().length) // with motion on: grab after it has fully arrived
  const nx = await N.page.evaluate(() => { const r = document.querySelector('.side-rz').getBoundingClientRect(); return r.left + r.width / 2 })
  await N.page.mouse.move(nx, 300); await N.page.mouse.down(); await N.page.mouse.move(590, 300, { steps: 6 }); await N.page.mouse.up(); await N.page.waitForTimeout(80)
  const nw = await N.page.evaluate(() => Math.round(document.querySelector('.sidebar').getBoundingClientRect().width))
  ok(nw <= 600 - 48 && nw >= 400, 'narrow: width is capped below the window width', nw)
  ok(await N.page.evaluate(() => !document.body.classList.contains('side-hidden')), 'narrow: dragging the handle does not close the overlay')
  eq('sidebar toggle stays in place on narrow windows', await togglePosition(N.page), narrowTogglePosition)
  await N.page.click('.side-toggle')
  ok(await N.page.evaluate(() => document.body.classList.contains('side-hidden')), 'narrow: toolbar button closes the overlay')
  await N.page.click('.topbar button[title="More"]')
  await N.page.getByRole('menuitem', { name: 'Document settings' }).click()
  ok(await N.page.locator('.doc-menu').isVisible(), 'narrow: document settings are reachable while collapsed')
  ok(!N.errs.length, 'narrow: no console errors', N.errs.slice(0, 5))
  await H.closeAll(); process.exit(H.fails() ? 1 : 0)
})()
