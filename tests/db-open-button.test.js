// The [Open] button in table · timeline title cells: shows on hover over a row and does not overlap the title text (a long title ellipsizes before the button).
// In wrapping cells, hovering does not wobble the row height (the button's space is always kept).
const H = require('./lib/harness'), { ok, eq } = H

;(async () => {
  const T = await H.open({ kind: 'full', hash: '#p/p-dm-tasks' })
  const { page } = T
  await page.waitForSelector('.db-table .db-tr[data-row] .db-td.title')
  // Like a title column the user narrowed: a long title overflows the cell
  const narrow = (sel, w) => page.evaluate(([s, px]) => { for (const el of document.querySelectorAll(s)) el.style.width = px + 'px' }, [sel, w])
  const measure = (cellSel) => page.evaluate((s) => {
    const td = document.querySelector(s), tv = td.querySelector('.tv'), btn = td.querySelector('.db-open')
    const a = tv.getBoundingClientRect(), b = btn.getBoundingClientRect(), c = td.getBoundingClientRect()
    return { shown: getComputedStyle(btn).display !== 'none' && getComputedStyle(btn).visibility !== 'hidden', gap: Math.round(b.left - a.right), inside: b.right <= c.right, cut: tv.scrollWidth > tv.clientWidth, h: Math.round(c.height) }
  }, cellSel)
  const first = await page.evaluate(() => document.querySelector('.db-table .db-tr[data-row] .db-td.title').closest('.db-tr').dataset.row)
  const cell = `.db-table .db-tr[data-row="${first}"] .db-td.title`

  await narrow('.db-table .db-tr > :nth-child(2)', 200)
  const idle = await measure(cell)
  eq('table: the open button is hidden until the row is hovered', idle.shown, false)
  await page.hover(cell); await page.waitForTimeout(150)
  const hover = await measure(cell)
  ok(hover.shown && hover.inside, 'table: hovering shows the open button inside the title cell', hover)
  ok(hover.gap >= 4, 'table: the title ends before the open button (no overlap)', hover)
  ok(hover.cut, 'table: a long title is shortened with an ellipsis instead of running under the button', hover)
  eq('table: hovering does not change the row height', hover.h, idle.h)
  await page.click(`.db-table .db-tr[data-row="${first}"] .db-open`)
  await page.waitForFunction((id) => location.hash.includes(id) || !!document.querySelector('.peek'), first)
  ok(true, 'table: the open button still opens the row')
  await page.goto(H.url(T.file) + '#p/p-dm-tasks'); await page.waitForSelector(cell)

  const wideDoc = await page.evaluate(() => window.offidia.doc())
  wideDoc.pages.find((p) => p.id === 'p-dm-tasks').db.views.find((v) => v.type === 'table').widths.title = 800
  await page.evaluate((doc) => window.offidia.loadDoc(doc), wideDoc)
  await narrow('.db-table', 400)
  await page.hover(cell, { position: { x: 80, y: 16 } })
  const open = page.locator(`${cell} .db-open`)
  const visibleAtRight = () => open.evaluate((btn) => {
    const table = btn.closest('.db-table'), right = table.getBoundingClientRect().left + table.clientWidth
    const gap = right - btn.getBoundingClientRect().right
    return { gap, scroll: table.scrollLeft, label: btn.textContent }
  })
  await page.waitForFunction((s) => parseFloat(document.querySelector(s).closest('.db-table').style.getPropertyValue('--db-title-clip')) > 0, cell)
  const clipped = await visibleAtRight()
  ok(clipped.gap >= 0 && clipped.gap <= 12 && clipped.scroll === 0 && /Open|Open/.test(clipped.label), 'table: text button fits at the visible right edge without scrolling', clipped)
  await open.click()
  await page.waitForFunction((id) => location.hash.includes(id) || !!document.querySelector('.peek'), first)
  await page.goto(H.url(T.file) + '#p/p-dm-tasks'); await page.waitForSelector(cell)

  // Wrapping cell: the button's space is always kept, so hovering does not rewrap
  await page.evaluate(() => { const d = window.offidia.doc(), p = d.pages.find((x) => x.id === 'p-dm-tasks'), v = p.db.views.find((x) => x.type === 'table'); v.wrapCols = ['title']; return window.offidia.loadDoc(d) })
  await page.waitForSelector('.db-table .db-td.title.wrapped')
  await narrow('.db-table .db-tr > :nth-child(2)', 200)
  await page.hover(cell); await page.waitForTimeout(150)
  const wHover = await measure(cell)
  await page.mouse.move(0, 0)
  const wIdle = await measure(cell)
  ok(wHover.shown && wHover.gap >= 4, 'wrapped: the button shows beside the title, not over it', wHover)
  eq('wrapped: hovering does not re-wrap the title (row height stays)', wHover.h, wIdle.h)

  // The same for a timeline title cell
  const tlView = await page.evaluate(() => window.offidia.doc().pages.find((x) => x.id === 'p-dm-tasks').db.views.find((v) => v.type === 'timeline').id)
  await page.click(`.db-tab[data-view="${tlView}"]`)
  await page.waitForSelector('.tl-row .tl-c.title .db-open', { state: 'attached' })
  await narrow('.tl-c.title', 150)
  const tlCell = '.tl-row .tl-c.title'
  await page.hover(tlCell); await page.waitForTimeout(150)
  const tl = await measure(tlCell)
  ok(tl.shown && tl.inside && tl.gap >= 4 && tl.cut, 'timeline: the open button sits after the shortened title (no overlap)', tl)

  ok(!T.errs.length, 'no console errors', T.errs.slice(0, 6))
  await H.closeAll(); process.exit(H.fails() ? 1 : 0)
})()
