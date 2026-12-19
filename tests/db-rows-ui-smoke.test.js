// DB row UI smoke test: row selection → side peek → center window → templates → view settings → CSV merge window → dark screen. Checks the screen appears at each step.
const H = require('./lib/harness'), { chromium, ok } = H
H.prep({'test.html':'full'})
const path = require('path')
const fs = require('fs')
const url = 'file:///' + path.join(H.dir, 'test.html').replace(/\\/g, '/')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

;(async () => {
  const browser = await chromium.launch()
  const page = await browser.newPage({ viewport: { width: 1500, height: 900 } })
  const errors = []
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message + '\n' + (e.stack || '')))
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()) })
  await page.addInitScript(() => { delete window.showOpenFilePicker; try { localStorage.clear() } catch {} })
  await page.goto(url + '#p/p-demo')
  await page.evaluate(() => window.offidia.setMode('edit'))
  await sleep(100)
  await page.evaluate(() => {
    const B = (id, type, html, extra) => Object.assign({ id, type }, html != null ? { html } : {}, extra || {})
    window.offidia.loadDoc({ format: window.offidia.doc().format, version: 1, title: 'Test', home: 'p-start', pages: [
      { id: 'p-start', title: 'Getting started', icon: '👋', parent: null, blocks: [B('s1', 'p', 'First line'), B('s2', 'p', 'Second line')] },
      { id: 'p-demo', title: 'Block tour', icon: '🧩', parent: 'p-start', blocks: [B('d1', 'p', '<b>Bold</b>'), B('d2', 'quote', 'Simple things last.'), { id: 'd3', type: 'database', db: 'p-books' }] },
      { id: 'p-books', title: 'Books to read', icon: '', parent: 'p-demo', blocks: [], db: {
        props: [
          { id: 'title', name: 'Name', type: 'title' },
          { id: 'c-state', name: 'Status', type: 'status', options: [{ id: 'o-todo', name: 'To read', color: 'default' }, { id: 'o-doing', name: 'Reading', color: 'blue' }, { id: 'o-done', name: 'Finished', color: 'green' }] },
          { id: 'c-tags', name: 'Genre', type: 'multi_select', options: [{ id: 'o-sci', name: 'Science', color: 'purple' }, { id: 'o-essay', name: 'Essay', color: 'orange' }, { id: 'o-dev', name: 'Programming', color: 'blue' }] },
          { id: 'c-score', name: 'Rating', type: 'number' },
          { id: 'c-date', name: 'Started', type: 'date' },
        ],
        views: [{ id: 'v-table', name: 'Table', type: 'table', rowChecks: true }, { id: 'v-board', name: 'Board', type: 'board', group: 'c-state' }, { id: 'v-cal', name: 'Calendar', type: 'calendar', date: 'c-date' }],
      } },
      { id: 'p-book1', title: 'The Science of Cooking', icon: '🍳', parent: 'p-books', props: { 'c-state': 'o-doing', 'c-tags': ['o-sci'], 'c-score': 4, 'c-date': '2026-12-11' }, blocks: [B('r1', 'p', 'The row is Page.')] },
      { id: 'p-book2', title: 'Walking Slowly', icon: '', parent: 'p-books', props: { 'c-state': 'o-done', 'c-tags': ['o-essay'], 'c-score': 5 }, blocks: [] },
      { id: 'p-book3', title: 'Designing Small Programs', icon: '', parent: 'p-books', props: { 'c-state': 'o-todo', 'c-tags': ['o-dev', 'o-sci'] }, blocks: [] },
    ] })
    location.hash = '#p/p-demo'
  })
  await sleep(150)
  const doc = () => page.evaluate(() => window.offidia.doc())
  const db = async () => (await doc()).pages.find((p) => p.id === 'p-books')
  const rows = async () => (await doc()).pages.filter((p) => p.parent === 'p-books' && !p.tpl)
  const heads = () => page.$$eval('.db-thead .db-th[data-prop]', (els) => els.map((e) => e.dataset.prop))
  const undo = async () => { await page.keyboard.press('Control+z'); await sleep(60) }


  const shot = (n) => page.screenshot({ path: path.join(H.dir, n + '.png') })
  await page.click('.db-tr[data-row="p-book1"] .db-ck input', { force: true })
  await page.click('.db-tr[data-row="p-book2"] .db-ck input', { force: true })
  await page.hover('.db-tr[data-row="p-book3"] .db-td.title')
  await shot('s1-select')
  ok((await page.locator('.db-tr .db-ck input:checked').count()) === 2, 'two rows selected')
  await page.keyboard.press('Escape')
  await page.hover('.db-tr[data-row="p-book1"] .db-td.title')
  await page.click('.db-tr[data-row="p-book1"] .db-open'); await sleep(100)
  await page.click('.peek .blocks .txt')
  await shot('s2-side')
  ok((await page.locator('.peek').count()) === 1 && (await page.locator('.peek .blocks .txt').count()) >= 1, 'row opens in the side peek with its blocks')
  await page.click('.peek-bar button:has-text("Center peek")'); await sleep(60)
  await shot('s3-center')
  ok((await page.locator('.peek').count()) === 1, 'center peek shows the row')
  await page.click('.peek-bar button[title^="Close"]'); await sleep(60)
  ok((await page.locator('.peek').count()) === 0, 'peek closes')
  await page.click('.db-bar-menu'); await page.locator('.menu .item:has-text("New from template")').click(); await page.click('.dbpop .pb:has-text("New template")'); await sleep(80)
  ok((await page.locator('.peek').count()) === 1 && (await doc()).pages.some((p) => p.parent === 'p-books' && p.tpl), 'new template opens in the peek and is stored as a template row')
  await page.click('.peek-bar button[title^="Close"]'); await sleep(60)
  await page.click('.db-bar-menu'); await page.locator('.menu .item:has-text("New from template")').click(); await sleep(50)
  await shot('s4-tplmenu')
  ok((await page.locator('.dbpop .pb').count()) >= 2, 'template menu lists the template')
  await page.keyboard.press('Escape')
  await page.click('.db-more'); await sleep(50)
  await shot('s5-viewsettings')
  ok((await page.locator('.dbpop .pb:has-text("Merge CSV")').count()) === 1, 'view settings menu has CSV merge')
  fs.writeFileSync(path.join(H.dir, 'merge.csv'), '\uFEFFName,Rating,Status,Memo,page number\nThe Science of Cooking,5,Finished,Fun,320\nNew book,2,pending,,100\n')
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('.dbpop .pb:has-text("Merge CSV")')])
  await chooser.setFiles(path.join(H.dir, 'merge.csv'))
  await page.waitForSelector('.modal .csvm')
  await shot('s6-csv')
  ok((await page.locator('.modal .csvm').count()) === 1, 'CSV merge dialog opens for the chosen file')
  await page.keyboard.press('Escape')
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.click('.db-tr[data-row="p-book1"] .db-ck input', { force: true })
  await page.hover('.db-tr[data-row="p-book2"] .db-td.title')
  await page.click('.db-tr[data-row="p-book2"] .db-open'); await sleep(100)
  await shot('s7-dark')
  ok((await page.locator('.peek').count()) === 1 && (await page.locator('.db-tr .db-ck input:checked').count()) === 1, 'dark: selection and side peek work')
  ok((await rows()).length === 3, 'rows unchanged by the tour', (await rows()).length)
  ok(!errors.length, 'no console errors', errors.slice(0, 5))
  await browser.close(); process.exit(H.fails() ? 1 : 0)
})()
