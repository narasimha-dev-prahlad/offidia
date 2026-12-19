// DB column resize/reorder: .rz drag resizes without reorder line; 12px edge zone resizes without reorder; header drag shows aligned drop line; blur clears stuck line.
'use strict'
const { ok, boot, full } = require('./lib/db-full-env')
;(async () => {
  const t = await boot({ w: 1500, h: 900 })
  const { page } = t
  await t.load(full(), '#p/D')
  await t.page.waitForSelector('.db-table .db-thead .db-th[data-prop="num"] .rz')
  const heads = async () => page.$$eval('.db-thead .db-th[data-prop]', (els) => els.map((e) => e.dataset.prop))
  const widthOf = async (prop) => (await t.pg('D')).db.views.find((v) => v.id === 'v1').widths[prop] || 170
  const order0 = await heads()
  // (a) drag .rz of num right 60px
  const wNum0 = await widthOf('num')
  let rz = await page.locator('.db-th[data-prop="num"] .rz').boundingBox()
  await page.mouse.move(rz.x + rz.width / 2, rz.y + rz.height / 2)
  await page.mouse.down()
  await page.mouse.move(rz.x + rz.width / 2 + 60, rz.y + rz.height / 2, { steps: 6 })
  await page.mouse.up()
  await page.waitForTimeout(300)
  const wNum1 = await widthOf('num')
  ok(wNum1 > wNum0, 'a: .rz drag increases widths.num', { wNum0, wNum1 })
  const cells = await page.evaluate(() => {
    const th = document.querySelector('.db-th[data-prop="num"]'), td = document.querySelector('.db-td[data-prop="num"]')
    return { th: th && th.getBoundingClientRect().width, td: td && td.getBoundingClientRect().width }
  })
  ok(cells.th && cells.td && Math.abs(cells.th - cells.td) <= 2, 'a: th/td widths match within 2px', cells)
  ok((await page.locator('.db-drop-line').count()) === 0, 'a: no .db-drop-line after up')
  ok((await heads()).join() === order0.join(), 'a: column order unchanged', await heads())
  // (b) pointerdown 10px left of num th right edge (inside 12px zone, outside .rz), drag right 40
  const wNum1b = await widthOf('num')
  let thBox = await page.locator('.db-th[data-prop="num"]').boundingBox()
  const yB = thBox.y + thBox.height / 2
  await page.mouse.move(thBox.x + thBox.width - 10, yB)
  await page.mouse.down()
  await page.mouse.move(thBox.x + thBox.width - 10 + 40, yB, { steps: 6 })
  const lineDuringB = await page.locator('.db-drop-line').count()
  await page.mouse.up()
  await page.waitForTimeout(300)
  const wNum2 = await widthOf('num')
  ok(wNum2 > wNum1b, 'b: 12px-zone drag increases widths.num', { wNum1b, wNum2 })
  ok(lineDuringB === 0, 'b: no .db-drop-line during move', lineDuringB)
  ok((await page.locator('.db-drop-line').count()) === 0, 'b: no .db-drop-line after up')
  ok((await heads()).join() === order0.join(), 'b: column order unchanged', await heads())
  // (c) drag st header center right ~260px; drop line aligned to a th boundary before up
  let stBox = await page.locator('.db-th[data-prop="st"]').boundingBox()
  const cx = stBox.x + stBox.width / 2, cy = stBox.y + stBox.height / 2
  await page.mouse.move(cx, cy)
  await page.mouse.down()
  await page.mouse.move(cx + 260, cy, { steps: 10 })
  await page.waitForTimeout(100)
  const lineInfo = await page.evaluate(() => {
    const line = document.querySelector('.db-drop-line')
    if (!line || line.hidden) return null
    const left = line.getBoundingClientRect().left
    const bounds = [...document.querySelectorAll('.db-thead .db-th')].flatMap((th) => { const b = th.getBoundingClientRect(); return [b.left, b.right] })
    return { left, minDist: Math.min(...bounds.map((b) => Math.abs(b - left))) }
  })
  ok(!!lineInfo, 'c: .db-drop-line exists during reorder drag', lineInfo)
  ok(lineInfo && lineInfo.minDist <= 3, 'c: drop line within 3px of a th boundary', lineInfo)
  await page.mouse.up()
  await page.waitForTimeout(300)
  ok((await page.locator('.db-drop-line').count()) === 0, 'c: no .db-drop-line after up')
  // (d) same reorder drag, window blur clears line
  stBox = await page.locator('.db-th[data-prop="st"]').boundingBox()
  const cx2 = stBox.x + stBox.width / 2, cy2 = stBox.y + stBox.height / 2
  await page.mouse.move(cx2, cy2)
  await page.mouse.down()
  await page.mouse.move(cx2 + 120, cy2, { steps: 8 })
  await page.waitForTimeout(100)
  await page.evaluate(() => window.dispatchEvent(new Event('blur')))
  await page.waitForTimeout(100)
  ok((await page.locator('.db-drop-line').count()) === 0, 'd: no .db-drop-line after window blur')
  await page.mouse.up()
  // (e) resize cancel: foreign-pointer pointercancel ignored; blur restores width, commits nothing
  await t.load(full(), '#p/D')
  await t.page.waitForSelector('.db-table .db-thead .db-th[data-prop="num"] .rz')
  const wNumE = await widthOf('num')
  rz = await page.locator('.db-th[data-prop="num"] .rz').boundingBox()
  await page.mouse.move(rz.x + rz.width / 2, rz.y + rz.height / 2)
  await page.mouse.down()
  await page.mouse.move(rz.x + rz.width / 2 + 60, rz.y + rz.height / 2, { steps: 6 })
  await page.evaluate(() => window.dispatchEvent(new PointerEvent('pointercancel', { pointerId: 999 })))
  await page.waitForTimeout(100)
  const eMid = await page.evaluate(() => { const th = document.querySelector('.db-th[data-prop="num"]'); return { w: th && th.getBoundingClientRect().width, resizing: document.body.classList.contains('db-resizing') } })
  ok(eMid.w > wNumE + 30 && eMid.resizing, 'e: foreign pointercancel ignored', { wNumE, ...eMid })
  await page.evaluate(() => window.dispatchEvent(new Event('blur')))
  await page.waitForTimeout(100)
  const eEnd = await page.evaluate(() => { const th = document.querySelector('.db-th[data-prop="num"]'); return { w: th && th.getBoundingClientRect().width, resizing: document.body.classList.contains('db-resizing') } })
  ok(Math.abs(eEnd.w - wNumE) <= 2 && !eEnd.resizing, 'e: blur restores width, clears db-resizing', { wNumE, ...eEnd })
  await page.mouse.up()
  await page.waitForTimeout(300)
  ok((await widthOf('num')) === wNumE, 'e: cancel commits nothing', await widthOf('num'))
  // (f) prefix-frozen stack (scrolled): drag into right half of last frozen header -> line at stack right edge, drop after it
  const frz = full(); frz.pages.find((p) => p.id === 'D').db.views.find((v) => v.id === 'v1').freezeCol = 'num'
  await t.load(frz, '#p/D')
  await t.page.waitForSelector('.db-table .db-thead .db-th[data-prop="num"].frozen')
  await page.evaluate(() => { document.querySelector('.db-table').scrollLeft = 300 })
  await page.waitForTimeout(150)
  const fBox = await page.evaluate(() => {
    const ths = [...document.querySelectorAll('.db-thead .db-th[data-prop]')]
    const stackRight = Math.max(...ths.filter((t) => t.classList.contains('frozen')).map((t) => t.getBoundingClientRect().right))
    const num = ths.find((t) => t.dataset.prop === 'num').getBoundingClientRect()
    const title = ths.find((t) => t.dataset.prop === 'title').getBoundingClientRect()
    return { stackRight, numRight: num.right, tx: title.left + title.width / 2, ty: title.top + title.height / 2, nx: num.left + num.width * 0.75 }
  })
  await page.mouse.move(fBox.tx, fBox.ty)
  await page.mouse.down()
  await page.mouse.move(fBox.nx, fBox.ty, { steps: 10 })
  await page.waitForTimeout(100)
  const fLine = await page.evaluate(() => { const l = document.querySelector('.db-drop-line'); return l && !l.hidden ? l.getBoundingClientRect().left : null })
  ok(fLine !== null && Math.abs(fLine - (fBox.stackRight - 2)) <= 3, 'f: line at frozen stack right edge', { fLine, stackRight: fBox.stackRight })
  await page.mouse.up()
  await page.waitForTimeout(300)
  const fOrder = await heads()
  ok(fOrder.indexOf('title') > fOrder.indexOf('num'), 'f: drop lands after last frozen column', fOrder.slice(0, 6))
  // (g) non-prefix single pinned column at scrollLeft 0: stack unanchored, normal targets reachable
  const pin = full(); pin.pages.find((p) => p.id === 'D').db.views.find((v) => v.id === 'v1').pinnedCols = ['num']
  await t.load(pin, '#p/D')
  await t.page.waitForSelector('.db-table .db-thead .db-th[data-prop="num"].frozen')
  await page.evaluate(() => { document.querySelector('.db-table').scrollLeft = 0 })
  await page.waitForTimeout(150)
  const gBox = await page.evaluate(() => {
    const ths = [...document.querySelectorAll('.db-thead .db-th[data-prop]')]
    const title = ths.find((t) => t.dataset.prop === 'title').getBoundingClientRect()
    const dt = ths.find((t) => t.dataset.prop === 'dt').getBoundingClientRect()
    return { titleLeft: title.left, dx: dt.left + dt.width / 2, dy: dt.top + dt.height / 2 }
  })
  await page.mouse.move(gBox.dx, gBox.dy)
  await page.mouse.down()
  await page.mouse.move(gBox.titleLeft + 20, gBox.dy, { steps: 10 })
  await page.waitForTimeout(100)
  const gLine = await page.evaluate(() => { const l = document.querySelector('.db-drop-line'); return l && !l.hidden ? l.getBoundingClientRect().left : null })
  ok(gLine !== null && Math.abs(gLine - (gBox.titleLeft - 2)) <= 3, 'g: line at first column boundary, not pinned column', { gLine, titleLeft: gBox.titleLeft })
  await page.mouse.up()
  await page.waitForTimeout(300)
  ok((await heads())[0] === 'dt', 'g: drop before first column works', (await heads()).slice(0, 4))
  await t.done()
})().catch((e) => { console.error(e); process.exit(2) })
