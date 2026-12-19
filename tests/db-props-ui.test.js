// With a real mouse and keyboard: add a property → change type → enter an equation → date period → pick a relation → undo
const H = require('./lib/harness'), { chromium } = H
H.prep({'test.html':'empty+hook'})
const fs = require('fs'), path = require('path'), os = require('os')
const ok = H.eq
;(async () => {   const br = await chromium.launch()
  try {
  for (const dark of [false, true]) {
    const ctx = await br.newContext({ viewport: { width: 1400, height: 900 }, colorScheme: dark ? 'dark' : 'light' })
    await ctx.addInitScript(() => { delete window.showOpenFilePicker; try { delete Window.prototype.showOpenFilePicker } catch {} })
    const page = await ctx.newPage(); page.setDefaultTimeout(6000)
    const errs = []
    page.on('pageerror', (e) => errs.push('pageerror: ' + e.message))
    page.on('console', (m) => { if (m.type() === 'error' && !/ERR_/.test(m.text())) errs.push('console: ' + m.text()) })
    await page.goto('file:///' + path.join(H.dir, 'test.html').replace(/\\/g, '/'))
    const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAYAAADED76LAAAAEklEQVR42mP8z8Dwn4EIwDiqEAC1ewP9mRyOXQAAAABJRU5ErkJggg=='
    await page.evaluate((png) => { offidia.loadDoc({ format: 'offidia/notes', version: 1, title: 't', home: 'h', assets: { 'img-a': png }, pages: [
      { id: 'h', title: 'home', blocks: [{ id: 'b1', type: 'database', db: 'T' }] },
      { id: 'T', title: 'Tasks', parent: 'h', blocks: [], db: { props: [{ id: 'title', name: 'Name', type: 'title' }, { id: 'n', name: 'Price', type: 'number' }, { id: 'd', name: 'Date', type: 'date' },
        { id: 'st', name: 'Status', type: 'status', options: [{ id: 'a', name: 'To-do' }, { id: 'b', name: 'In progress', color: 'blue' }, { id: 'c', name: 'End', color: 'green' }] }, { id: 'fl', name: 'attachment', type: 'files' }], views: [{ id: 'v1', type: 'table' }, { id: 'v5', type: 'calendar', date: 'd' }] } },
      { id: 'r1', title: 'One', parent: 'T', blocks: [], props: { n: 10, d: '2026-12-08', st: 'c', fl: [{ name: 'dot.png', src: 'asset:img-a', type: 'image/png', size: 80 }] } },
      { id: 'r2', title: 'Two', parent: 'T', blocks: [], props: { n: 25, st: 'b' } },
    ] }); offidia.setMode('edit') }, png)
    await page.waitForSelector('.db-table')
    const doc = () => page.evaluate(() => offidia.doc())
    const T = async () => (await doc()).pages.find((p) => p.id === 'T')
    if (!dark) {
      ok('1.3.0 status groups inferred', (await T()).db.props[3].options.map((o) => o.group), ['todo', 'doing', 'done'])
      // Add column (bar ... menu) → equation
      await page.click('.db-bar-menu'); await page.locator('.menu .item:has-text("Add column")').click()
      await page.waitForSelector('.dbpop .pname')
      await page.keyboard.type('Sum')
      await page.keyboard.press('Enter')
      await page.click('.dbpop .property-type-change')
      ok('type menu has 6 new types', await page.$$eval('.dbpop .property-type-option', (os) => os.map((o) => o.dataset.type).filter((v) => ['formula', 'relation', 'rollup', 'files', 'button', 'unique_id'].includes(v)).length), 6)
      await page.click('.dbpop .property-type-option[data-type="formula"]')
      await page.click('.dbpop .fx-in')
      await page.keyboard.type('prop("Price") * 1.1 +')
      ok('error while typing', await page.$eval('.dbpop .fx-msg', (e) => [e.classList.contains('err'), e.textContent.length > 2]), [true, true])
      await page.keyboard.type(' 1')
      ok('preview', await page.$eval('.dbpop .fx-msg', (e) => e.textContent), 'First row: 12')
      await page.click('.dbpop .fx-chip >> text=Price')
      ok('chip inserted', await page.$eval('.dbpop .fx-in', (e) => e.value), 'prop("Price") * 1.1 + 1prop("Price")')
      for (let i = 0; i < 13; i++) await page.keyboard.press('Backspace')
      await page.mouse.click(700, 700) // click outside to close → save the expression
      await page.waitForTimeout(80)
      const fp = (await T()).db.props.find((p) => p.name === 'Sum')
      ok('formula saved', [fp.type, fp.expr], ['formula', 'prop("Price") * 1.1 + 1'])
      ok('formula cells', await page.$$eval(`.db-td[data-prop="${fp.id}"]`, (c) => c.map((x) => x.textContent)), ['12', '28.5'])
      // Date period: cell → popover → end date → end-date toggle
      await page.click('.db-tr[data-row="r1"] .db-td[data-prop="d"]')
      await page.waitForSelector('.dbpop .dpop')
      await page.click('.dbpop label.row >> text=End date')
      await page.fill('.dbpop .dq2', '2026-12-11')
      await page.dispatchEvent('.dbpop .dq2', 'change')
      ok('range stored', (await doc()).pages.find((p) => p.id === 'r1').props.d, '2026-12-08/2026-12-11')
      ok('range pop title', await page.$eval('.dbpop .cur-date', (e) => e.textContent), 'Dec 8, 2026 → Dec 11, 2026')
      await page.click('.dbpop label.row >> text=Include time')
      ok('range + time', (await doc()).pages.find((p) => p.id === 'r1').props.d, '2026-12-08T09:00/2026-12-11T09:00')
      await page.keyboard.press('Escape')
      // Add column (bar ... menu) → relation (own DB) → pick rows
      await page.click('.db-bar-menu'); await page.locator('.menu .item:has-text("Add column")').click()
      await page.waitForSelector('.dbpop .pname')
      await page.click('.dbpop .property-type-change')
      await page.click('.dbpop .property-type-option[data-type="relation"]')
      await page.keyboard.press('Escape')
      const rp = (await T()).db.props.find((p) => p.type === 'relation')
      await page.click(`.db-tr[data-row="r2"] .db-td[data-prop="${rp.id}"]`)
      await page.waitForSelector('.dbpop .olist.rel')
      await page.keyboard.type('n')
      ok('relation search', await page.$$eval('.dbpop .olist.rel .oi .rt', (e) => e.map((x) => x.textContent)), ['One', 'n'])
      await page.click('.dbpop .olist.rel .oi >> nth=0')
      await page.keyboard.press('Escape')
      ok('relation chip', await page.$$eval(`.db-tr[data-row="r2"] .db-td[data-prop="${rp.id}"] a.db-rel`, (a) => a.map((x) => x.getAttribute('href'))), ['#p/r1'])
      await page.click(`.db-tr[data-row="r2"] .db-td[data-prop="${rp.id}"] a.db-rel`)
      await page.waitForTimeout(100)
      ok('chip click → row in side peek', await page.evaluate(() => [location.hash, !!document.querySelector('.peek .db-props')]), ['#p/h', true])
      ok('row page props', await page.$$eval('.db-props .db-prop .pn', (e) => e.map((x) => x.textContent)), ['Price', 'Date', 'Status', 'attachment', 'Sum', 'Relation'])
      await page.evaluate(() => { location.hash = '#p/h' }); await page.waitForSelector('.db-table')
      // Undo: relation → back to adding the property
      for (let i = 0; i < 3; i++) { await page.keyboard.press('Control+z'); await page.waitForTimeout(40) }
      ok('undo → relation prop gone', (await T()).db.props.some((p) => p.type === 'relation'), false)
    }
    await page.evaluate(() => { location.hash = '#p/h' }); await page.waitForTimeout(100)
    await page.screenshot({ path: path.join(H.dir, `shot-table-${dark ? 'dark' : 'light'}.png`) })
    await page.click('.db-tab[data-view="v5"]'); await page.waitForTimeout(80)
    await page.screenshot({ path: path.join(H.dir, `shot-cal-${dark ? 'dark' : 'light'}.png`) })
    console.log(`errors(${dark ? 'dark' : 'light'}): ` + errs.length + ' ' + errs.join(' | ').slice(0, 500))
    if (errs.length) H.bump()
    await ctx.close()
  }
  } catch (e) { H.bump(); console.log('EXC ' + e.message.slice(0, 600)) }
  await br.close(); process.exit(H.fails() ? 1 : 0)
})()
