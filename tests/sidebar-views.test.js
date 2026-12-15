// Sidebar: expanding a database shows views instead of rows (like Notion). Clicking a view row opens that view, and changing tab moves the indicator
const H = require('./lib/harness'), { chromium, ok } = H
H.prep({ 'test-sbv.html': 'empty' })
const URL = H.url('test-sbv.html')
const errs = []
;(async () => {
  const br = await chromium.launch()
  const ctx = await br.newContext({ viewport: { width: 1300, height: 900 }, colorScheme: 'light' })
  await ctx.addInitScript(() => { delete window.showOpenFilePicker; try { delete Window.prototype.showOpenFilePicker } catch {} })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => errs.push('pageerror: ' + e.message))
  page.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text()) })
  await page.goto(URL)
  const ev = (f, a) => page.evaluate(f, a)
  const cur = () => ev(() => decodeURIComponent(location.hash.slice(3)))
  const tree = () => ev(() => [...document.querySelectorAll('.tree .tnode')].map((n) => ({ id: n.dataset.id || '', view: n.dataset.view || '', db: n.dataset.db || '',
    on: n.classList.contains('on'), d: Number(n.style.getPropertyValue('--d')), t: n.querySelector('.tt').textContent, tw: !!n.querySelector('.tw svg') })))
  const views = async () => (await tree()).filter((n) => n.view)
  const onTab = () => ev(() => { const t = document.querySelector('.page .db .db-tab.on'); return t ? t.dataset.view : '' })
  await ev(() => offidia.setMode('edit'))
  await page.waitForFunction(() => offidia.status().mode === 'edit')

  // Going to a database (to-read books: table · board · calendar) expands ancestors and adds an expand button to the database row. Still collapsed, so no view rows yet
  await ev(() => { location.hash = '#p/p-books' }); await page.waitForTimeout(100)
  let t = await tree(), books = t.find((n) => n.id === 'p-books')
  ok(!!books && books.tw, 'database row has an expand chevron', JSON.stringify(books))
  ok(books.on, 'database row is current while folded')
  ok((await views()).length === 0, 'views hidden while folded')
  ok(!t.some((n) => n.id === 'p-book1'), 'rows stay out of the tree')

  // Expanding shows the 3 views one level in. The current view (first view) row turns on and the database row turns off
  await page.click('.tree .tnode[data-id="p-books"] .tw')
  t = await tree(); books = t.find((n) => n.id === 'p-books')
  let vs = await views()
  ok(vs.map((n) => n.t).join() === 'Table,Board,Calendar', 'views listed under the database', vs.map((n) => n.t).join())
  ok(vs.every((n) => n.db === 'p-books' && n.d === books.d + 1 && !n.id && !n.tw), 'view rows are one level in, no page id', JSON.stringify(vs))
  ok(t.findIndex((n) => n.id === 'p-books') + 1 === t.findIndex((n) => n.view === 'v-table'), 'views follow the database row')
  ok(vs.filter((n) => n.on).map((n) => n.view).join() === 'v-table' && !books.on, 'current view marked, database row not', JSON.stringify(t.filter((n) => n.on)))
  ok(await ev(() => { const d = document.querySelector('.tree .tview .tv-dot'); const r = d && d.getBoundingClientRect(); return !!r && r.width > 0 && r.width <= 6 }), 'view row shows a small dot')

  // Clicking a view row switches to that tab on the same page and moves the indicator
  await page.click('.tree .tview[data-view="v-board"]')
  ok(await cur() === 'p-books', 'stays on the database')
  ok(await onTab() === 'v-board', 'board tab opened from the sidebar', await onTab())
  vs = await views()
  ok(vs.filter((n) => n.on).map((n) => n.view).join() === 'v-board', 'board row marked', JSON.stringify(vs))
  // Changing tab on the page moves the sidebar indicator
  await page.click('.page .db .db-tab[data-view="v-cal"]')
  ok(await onTab() === 'v-cal', 'calendar tab clicked in the page')
  vs = await views()
  ok(vs.filter((n) => n.on).map((n) => n.view).join() === 'v-cal', 'sidebar follows the tab change', JSON.stringify(vs))

  // On another page: view rows are off, and clicking opens that database in that view
  await page.click('.tree .tnode[data-id="p-demo"]')
  ok(await cur() === 'p-demo', 'went to another page')
  ok((await views()).every((n) => !n.on), 'no view marked on another page')
  await page.click('.tree .tview[data-view="v-board"]')
  ok(await cur() === 'p-books', 'view row navigates to the database')
  ok(await onTab() === 'v-board', 'database opens on that view', await onTab())
  ok((await views()).filter((n) => n.on).map((n) => n.view).join() === 'v-board', 'that view row marked')

  // While viewing a row page, the database row is on (as before)
  await ev(() => { location.hash = '#p/p-book1' }); await page.waitForTimeout(100)
  t = await tree()
  ok(t.find((n) => n.id === 'p-books').on && t.filter((n) => n.view).every((n) => !n.on), 'row page marks the database row', JSON.stringify(t.filter((n) => n.on)))
  await ev(() => { location.hash = '#p/p-books' }); await page.waitForTimeout(100)

  // View rows are not draggable like pages (the document does not change)
  const before = await ev(() => JSON.stringify(offidia.doc().pages.map((p) => [p.id, p.parent])))
  const vb = await page.locator('.tree .tview[data-view="v-cal"]').boundingBox(), db = await page.locator('.tree .tnode[data-id="p-demo"]').boundingBox()
  await page.mouse.move(vb.x + 60, vb.y + 15); await page.mouse.down()
  await page.mouse.move(vb.x + 60, vb.y + 30, { steps: 3 })
  ok(await ev(() => !document.querySelector('.tree-ghost') && !document.body.classList.contains('block-dragging')), 'dragging a view row does not start a page drag')
  await page.mouse.move(db.x + 60, db.y + 15, { steps: 4 }); await page.mouse.up()
  ok(await ev(() => JSON.stringify(offidia.doc().pages.map((p) => [p.id, p.parent]))) === before, 'document unchanged after dragging a view row')
  // Dropping a page on a view row does nothing
  const pd = await page.locator('.tree .tnode[data-id="p-demo"]').boundingBox(), vt = await page.locator('.tree .tview[data-view="v-table"]').boundingBox()
  await page.mouse.move(pd.x + 60, pd.y + 15); await page.mouse.down()
  await page.mouse.move(pd.x + 60, pd.y + 25, { steps: 3 }); await page.mouse.move(vt.x + 60, vt.y + 15, { steps: 5 })
  ok(await ev(() => !document.querySelector('.tree .tview.drop-in')), 'view row is not a drop target')
  await page.mouse.up()
  ok(await ev(() => JSON.stringify(offidia.doc().pages.map((p) => [p.id, p.parent]))) === before, 'document unchanged after dropping on a view row')
  // Right-clicking a view row does not open the page menu
  await page.click('.tree .tview[data-view="v-table"]', { button: 'right' })
  ok(await ev(() => !document.querySelector('.menu')), 'no page menu on a view row')
  await page.keyboard.press('Escape')

  // Adding a view (document change) appears in the sidebar at once
  await page.click('.page .db .db-tab.add')
  await page.locator('.menu .item').filter({ hasText: /^\s*List\s*$/ }).click()
  await page.waitForTimeout(100)
  vs = await views()
  ok(vs.length === 4 && vs[3].on && vs[3].view === await onTab(), 'added view appears and is marked', JSON.stringify(vs))
  await page.keyboard.press('Escape')
  await page.keyboard.press('Control+z')
  await page.waitForTimeout(100)
  ok((await views()).length === 3, 'undo removes the view row')

  // Collapsing hides view rows and turns the database row back on
  await page.click('.tree .tnode[data-id="p-books"] .tw')
  t = await tree()
  ok(!t.some((n) => n.view) && t.find((n) => n.id === 'p-books').on, 'fold hides views and marks the database row again')

  // Favorites are the same: expanding a database shows views
  await page.click('.fav-btn')
  await page.click('.side-top .tnode[data-fav][data-id="p-books"] .tw')
  const fv = await ev(() => [...document.querySelectorAll('.side-top .tview')].map((n) => [n.dataset.view, n.classList.contains('on')]))
  ok(fv.map((x) => x[0]).join() === 'v-table,v-board,v-cal' && fv.filter((x) => x[1]).length === 1, 'favorites expand a database into its views', JSON.stringify(fv))
  ok(await ev(() => !document.querySelector('.side-top .tnode[data-fav][data-id="p-books"]').classList.contains('on')), 'favorite database row not marked while its views show')
  await page.click('.side-top .tview[data-view="v-table"]')
  ok(await onTab() === 'v-table', 'favorite view row switches the tab')
  ok(await ev(() => [...document.querySelectorAll('.tview.on')].every((n) => n.dataset.view === 'v-table')), 'every marked view row is the current view')

  // In view mode too, a view row can switch tabs
  await ev(() => offidia.setMode('view'))
  await page.waitForFunction(() => offidia.status().mode === 'view')
  await page.click('.side-top .tview[data-view="v-board"]')
  ok(await onTab() === 'v-board', 'view mode: view row switches the tab')
  await ev(() => offidia.setMode('edit'))

  ok(errs.length === 0, 'no page errors', errs.join(' | '))
  console.log(H.fails() ? `FAILS ${H.fails()}` : 'ALL OK')
  await br.close()
})().catch((e) => { console.error(e); process.exit(1) })
