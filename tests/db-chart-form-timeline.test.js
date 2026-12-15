// DB charts · forms · timeline views
const H = require('./lib/harness'), { chromium, ok } = H
const fs = require('fs'), path = require('path')
const SRC = H.TARGET
const COPY = path.resolve(H.dir, 'copy-w10.html')
fs.copyFileSync(SRC, COPY)
const opt = (id, name, color = 'default') => ({ id, name, color })
const today = new Date(), pad = (n) => String(n).padStart(2, '0')
const D0 = (off) => { const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + off); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` }
const doc = {
  format: 'offidia/notes', version: 1, docId: 't1', title: 'T', home: 'home',
  pages: [
    { id: 'home', title: 'Home', parent: null, blocks: [{ id: 'b1', type: 'p', html: 'hi' }, { id: 'b2', type: 'database', db: 'db1' }] },
    { id: 'db1', title: 'Project', parent: 'home', blocks: [], db: {
      props: [{ id: 'title', name: 'Name', type: 'title' },
        { id: 'c-st', name: 'Status', type: 'status', options: [opt('s1', 'Not started'), opt('s2', 'In progress', 'blue'), opt('s3', 'Done', 'green')] },
        { id: 'c-tag', name: 'Tags', type: 'multi_select', options: [opt('t1', 'Red', 'red'), opt('t2', 'Blue', 'blue')] },
        { id: 'c-sel', name: 'Category', type: 'select', options: [opt('k1', 'A', 'orange'), opt('k2', 'B', 'purple')] },
        { id: 'c-n', name: 'Amount', type: 'number', format: 'comma' },
        { id: 'c-d', name: 'Date', type: 'date' },
        { id: 'c-e', name: 'Due', type: 'date' },
        { id: 'c-ck', name: 'OK', type: 'checkbox' },
        { id: 'c-u', name: 'Link', type: 'url' },
        { id: 'c-m', name: 'Email', type: 'email' },
        { id: 'c-p', name: 'Phone', type: 'phone' },
        { id: 'c-ct', name: 'Created', type: 'created_time' },
        { id: 'c-t', name: 'Memo', type: 'text' }],
      views: [{ id: 'v1', name: 'Table', type: 'table', sorts: [], filters: [], hidden: [], widths: {} }] } },
    ...[
      ['r1', 'A', { 'c-st': 's1', 'c-tag': ['t1'], 'c-sel': 'k1', 'c-n': 100, 'c-d': D0(0), 'c-e': D0(4), 'c-ck': true, 'c-t': 'apple' }],
      ['r2', 'B', { 'c-st': 's2', 'c-tag': ['t1', 't2'], 'c-sel': 'k2', 'c-n': 250, 'c-d': D0(2), 'c-t': 'banana' }],
      ['r3', 'C', { 'c-st': 's2', 'c-sel': 'k1', 'c-n': 1200, 'c-d': D0(-40) + 'T09:30', 'c-ck': true, 'c-t': 'apple' }],
      ['r4', 'D', { 'c-st': 's3', 'c-tag': ['t2'], 'c-n': 50, 'c-d': D0(5) + '/' + D0(9) }],
      ['r5', 'E', { 'c-n': 5, 'c-t': 'cherry' }],
      ['r6', 'F', { 'c-st': 's1', 'c-n': -30, 'c-d': D0(-3) }],
    ].map(([id, title, props]) => ({ id, title, parent: 'db1', blocks: [], props, created: '2026-12-01T00:00:00.000Z' })),
  ], assets: {},
}
let browser
const errs = []
;(async () => {
  browser = await chromium.launch()
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } })
  page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()) })
  page.on('pageerror', (e) => errs.push('PAGEERR ' + e.message + '\n' + e.stack))
  await page.addInitScript(() => { delete window.showOpenFilePicker; delete window.showSaveFilePicker; try { delete Window.prototype.showOpenFilePicker; delete Window.prototype.showSaveFilePicker } catch {} })
  await page.goto('file:///' + COPY.replace(/\\/g, '/'))
  await page.waitForFunction(() => window.offidia)
  const Dc = () => page.evaluate(() => window.offidia.doc())
  const dbp = async () => (await Dc()).pages.find((p) => p.id === 'db1')
  const views = async () => (await dbp()).db.views
  const rows = async () => (await Dc()).pages.filter((p) => p.parent === 'db1')
  const row = async (id) => (await Dc()).pages.find((p) => p.id === id)
  const shot = (n) => page.screenshot({ path: path.join(H.dir, n + '.png') })
  const w = (ms = 80) => page.waitForTimeout(ms)
  ok(await page.evaluate((d) => window.offidia.loadDoc(d), doc), 'loadDoc (1.3.0 Style)')
  await page.evaluate(() => { location.hash = '#p/db1' })
  await page.waitForSelector('.db-table')
  await page.evaluate(() => window.offidia.setMode('edit'))
  await w(300)
  const addView = async (label) => { await page.click('.db-tab.add'); await page.click(`.menu [role=menuitem]:has-text("${label}"), .menu .mi:has-text("${label}")`).catch(async () => { await page.locator('.menu').getByText(label, { exact: true }).click() }); await w() }
  const setSel = async (label, value) => { await page.locator(`.dbpop label.row:has(.lb:text-is("${label}")) select`).selectOption(value); await w() }
  const tog = async (label) => { await page.locator(`.dbpop label.xtog:has-text("${label}") input`).click(); await w() }

  // ===== Charts =====
  await addView('Chart')
  let vs = await views()
  ok(vs.length === 2 && vs[1].type === 'chart', 'Chart view Add')
  await page.waitForSelector('.db-chart svg.ch-svg')
  ok(await page.locator('.ch-svg path.ch-bar').count() === 4, '4 bars by status (none included): ' + await page.locator('.ch-svg path.ch-bar').count())
  await shot('chart-bar')
  // Tooltips · row popovers
  await page.locator('.ch-svg .ch-mark').nth(1).hover(); await w()
  ok(await page.locator('.ch-tip').count() === 1 && (await page.locator('.ch-tip').innerText()).includes('2'), 'tooltip: ' + (await page.locator('.ch-tip').innerText().catch(() => '')).replace(/\n/g, ' | '))
  await page.locator('.ch-svg .ch-mark').nth(1).click(); await w()
  ok(await page.locator('.dbpop .rowlink').count() === 2, 'bar click → 2-row popover: ' + await page.locator('.dbpop .rowlink').count())
  await page.keyboard.press('Escape'); await w()
  // Settings
  await page.click('.ch-set'); await w()
  await setSel('Y axis', 'c-n')
  await setSel('Calculate', 'sum')
  ok((await views())[1].chart.y === 'c-n', 'Y axis = amount total saved')
  await setSel('Group by', 'c-tag')
  ok(await page.locator('.ch-legend .lg').count() === 3, 'Group by Legend 3(None·Red·Blue): ' + await page.locator('.ch-legend .lg').count())
  await shot('chart-stacked')
  await setSel('Sort', 'value_desc')
  await tog('Omit empty values')
  ok((await views())[1].chart.omitEmpty === true, 'Omit empty values')
  await tog('Legend'); ok(await page.locator('.ch-legend').count() === 0, 'Legend turn off'); await tog('Legend')
  await tog('Gridlines'); ok(await page.locator('.ch-grid').count() === 0, 'Gridlines turn off'); await tog('Gridlines')
  await tog('Show values'); ok(await page.locator('.ch-val').count() === 0, 'Show values turn off'); await tog('Show values')
  for (const k of ['hbar', 'line', 'donut', 'bar']) {
    await page.click(`.dbpop .lay[data-kind="${k}"]`); await w(120)
    ok((await views())[1].chart.kind === k && await page.locator('.db-chart svg.ch-svg').count() === 1, 'Type ' + k + ' marks=' + await page.locator('.ch-svg .ch-mark').count())
    await page.keyboard.press('Escape'); await w()
    await shot('chart-' + k + '2')
    await page.click('.ch-set'); await w()
  }
  await setSel('Group by', '')
  await setSel('X axis', 'c-d'); await setSel('Date grouping', 'week')
  ok((await views())[1].chart.xUnit === 'week', 'date X axis weekly unit; marks=' + await page.locator('.ch-svg .ch-mark').count())
  await page.click('.dbpop .lay[data-kind="line"]'); await w(120)
  await setSel('Color', 'purple')
  await page.keyboard.press('Escape'); await shot('chart-line-date')
  await page.click('.ch-set'); await w()
  await setSel('XAxis', 'c-st'); await setSel('YAxis', 'count'); await page.click('.dbpop .lay[data-kind="donut"]'); await setSel('Color', 'auto'); await w(120)
  await page.keyboard.press('Escape'); await w()
  ok(await page.locator('.ch-slice').count() === 3, 'donut slices 3 (empty values omitted): ' + await page.locator('.ch-slice').count())
  await shot('chart-donut')
  // Apply filter
  await page.evaluate(() => { })
  await page.click('.db-filter'); await page.click('.dbpop .pb:has-text("Filter Add")'); await w()
  await page.locator('.dbpop .fcond select').first().selectOption('c-ck'); await w()
  ok(await page.locator('.ch-slice').count() === 2, 'filter (checked ok) → 2 slices: ' + await page.locator('.ch-slice').count())
  await page.keyboard.press('Escape')
  // Window-size response
  const w1 = await page.locator('.ch-svg').evaluate((e) => e.getAttribute('width'))
  await page.setViewportSize({ width: 800, height: 900 }); await w(200)
  const w2 = await page.locator('.ch-svg').evaluate((e) => e.getAttribute('width'))
  ok(+w2 < +w1, `Window size responsive ${w1} → ${w2}`)
  await page.setViewportSize({ width: 1400, height: 900 }); await w(200)
  await page.emulateMedia({ colorScheme: 'dark' }); await w(); await shot('chart-dark'); await page.emulateMedia({ colorScheme: 'light' })
  // Undo
  const before = JSON.stringify((await views())[1])
  await page.evaluate(() => document.activeElement && document.activeElement.blur())
  await page.keyboard.press('Control+z'); await w()
  ok(JSON.stringify((await views())[1]) !== before, 'view settings reverted by undo')
  await page.keyboard.press('Control+y'); await w()
  ok(JSON.stringify((await views())[1]) === before, 'redo')

  // ===== Timeline =====
  await addView('Timeline')
  vs = await views()
  const tv = vs[2]
  ok(tv.type === 'timeline' && tv.date === 'c-d' && tv.timeline.end === 'c-e', 'Timeline Add: date=' + tv.date + ' end=' + (tv.timeline || {}).end)
  await page.waitForSelector('.db-tl .tl-barx')
  ok(await page.locator('.tl-barx').count() === 5, '5 bars (1 dateless row): ' + await page.locator('.tl-barx').count())
  const bw = (id) => page.locator(`.tl-barx[data-row="${id}"]`).evaluate((e) => e.offsetWidth)
  ok(await bw('r1') === 25 && await bw('r4') === 25 && await bw('r2') === 8, `Month Unit width r1(end Properties 5 days)=${await bw('r1')} r4(value Span 5 days)=${await bw('r4')} r2(one day)=${await bw('r2')}`)
  await shot('tl-month')
  await page.click('.tl-unit[data-unit="day"]'); await w(150)
  ok((await views())[2].timeline.unit === 'day' && await bw('r1') === 180, 'day unit r1=' + await bw('r1'))
  ok(await page.locator('.tl-barx[data-row="r1"]').isVisible(), 'today nearby visible')
  await shot('tl-day')
  // Move bars
  const drag = async (sel, dx, pos) => {
    const b = await page.locator(sel).boundingBox()
    const x = pos === 'l' ? b.x + 2 : pos === 'r' ? b.x + b.width - 2 : b.x + b.width / 2, y = b.y + b.height / 2
    await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + dx / 2, y, { steps: 3 }); await page.mouse.move(x + dx, y, { steps: 3 }); await page.mouse.up(); await w(120)
  }
  const center = async (sel) => { await page.locator(sel).evaluate((e) => { const sc = e.closest('.tl-scroll'); sc.scrollLeft += e.getBoundingClientRect().left - sc.getBoundingClientRect().left - sc.clientWidth * 0.6 }); await w(60) }
  await drag('.tl-barx[data-row="r1"]', 72)
  let r = await row('r1')
  ok(r.props['c-d'] === D0(2) && r.props['c-e'] === D0(6), `Bar Move to +2 days: ${r.props['c-d']} ~ ${r.props['c-e']}`)
  await drag('.tl-barx[data-row="r1"]', 36, 'r')
  r = await row('r1'); ok(r.props['c-d'] === D0(2) && r.props['c-e'] === D0(7), `Right end +1 day: End=${r.props['c-e']}`)
  await drag('.tl-barx[data-row="r1"]', -36, 'l')
  r = await row('r1'); ok(r.props['c-d'] === D0(1) && r.props['c-e'] === D0(7), `Left end -1 day: Starts with=${r.props['c-d']}`)
  await center('.tl-barx[data-row="r4"]'); await drag('.tl-barx[data-row="r4"]', 36, 'r')
  r = await row('r4'); ok(r.props['c-d'] === D0(5) + '/' + D0(10), 'value span ({start,end}) length resize: ' + JSON.stringify(r.props['c-d']))
  await drag('.tl-barx[data-row="r4"]', -72)
  r = await row('r4'); ok(r.props['c-d'] === D0(3) + '/' + D0(8), 'value span move to: ' + JSON.stringify(r.props['c-d']))
  await center('.tl-barx[data-row="r2"]'); await drag('.tl-barx[data-row="r2"]', 36, 'r')
  r = await row('r2'); ok(r.props['c-d'] === D0(2) && r.props['c-e'] === D0(3), 'stretching a row whose end property was empty → end property filled: ' + r.props['c-e'])
  await page.keyboard.press('Control+z'); await w()
  r = await row('r2'); ok(!r.props['c-e'], 'undo')
  ok(await page.locator('.tl-barx[data-row="r1"]').isVisible(), 'scroll position kept after redraw')
  // Click empty space for a new row
  await center('.tl-barx[data-row="r1"]')
  const n0 = (await rows()).length
  const tb = await page.locator('.tl-row.addrow .tl-track').boundingBox()
  const r1b = await page.locator('.tl-barx[data-row="r1"]').boundingBox()
  await page.mouse.click(r1b.x + 36 * 3 + 10, tb.y + tb.height / 2); await w(150)
  const all = await rows()
  ok(all.length === n0 + 1 && all[all.length - 1].props['c-d'] === D0(4), 'click empty space for a new row: ' + JSON.stringify(all[all.length - 1].props))
  await page.keyboard.type('New Timeline'); await page.keyboard.press('Enter'); await w()
  ok((await rows()).pop().title === 'New Timeline', 'new row title typed at once')
  // Click the empty lane of a dateless row
  const eb = await page.locator('.tl-row[data-row="r5"] .tl-track').boundingBox()
  await page.mouse.click(r1b.x + 10, eb.y + eb.height / 2); await w(120)
  ok((await row('r5')).props['c-d'] === D0(1), 'dateless row: click the lane to set a date ' + (await row('r5')).props['c-d'])
  // Settings: groups, table properties, no end date
  await page.click('.db-more'); await w()
  await page.click('.dbpop [data-setting="group"]'); await w(); await setSel('Group by', 'c-st'); await page.keyboard.press('Escape'); await w(); await page.click('.db-more'); await w()
  await page.click('.dbpop [data-setting="layout"]')
  ok(await page.locator('.tl-g').count() === 4, 'group lane group by 4: ' + await page.locator('.tl-g').count())
  await page.locator('.dbpop label.xtog:has-text("Amount") input').click(); await w()
  ok((await views())[2].timeline.cols.includes('c-n') && await page.locator('.tl-sh .tl-c').count() === 2, 'add property to the table')
  await setSel('End date', '')
  ok(await page.locator('.tl-barx[data-row="r1"] .rz').count() === 2 && await page.locator('.tl-barx[data-row="r4"] .rz').count() === 2, 'no end property: a date property row still gets a one-day bar handle (the value can become a span)')
  await setSel('End date', 'c-e')
  await page.keyboard.press('Escape'); await w()
  await shot('tl-group')
  for (const u of ['week', 'month', 'quarter', 'year']) { await page.click(`.tl-unit[data-unit="${u}"]`); await w(120); ok(await page.locator('.tl-barx').count() >= 6, 'Unit ' + u + ' lows=' + await page.locator('.tl-low').count()) }
  await shot('tl-year')
  await page.click('.tl-unit[data-unit="week"]'); await w(120)
  await page.click('.tl-nav[title="Next"]'); await w(500); await page.click('.tl-nav[title="Next"]'); await w(500); await page.click('.tl-nav[title="Next"]'); await w(500)
  const sl1 = await page.locator('.tl-scroll').evaluate((e) => e.scrollLeft)
  await page.click('.tl-today'); await w(700)
  const sl2 = await page.locator('.tl-scroll').evaluate((e) => e.scrollLeft)
  ok(sl1 !== sl2 && await page.locator('.tl-grid .now').evaluate((e) => { const r = e.getBoundingClientRect(), s = e.closest('.tl-scroll').getBoundingClientRect(); return r.left > s.left && r.left < s.right }), `Next ×3 → Set to today Move (${sl1} → ${sl2})`)
  await shot('tl-week')

  // ===== Forms =====
  await addView('Form')
  ok((await views())[3].type === 'form', 'Form view Add')
  await page.waitForSelector('.fm-card.build')
  ok(await page.locator('.fm-q').count() === 12, '12 questions (read-only properties excluded): ' + await page.locator('.fm-q').count())
  await page.fill('.fm-card input.fm-title', 'Registration'); await page.fill('.fm-card input.fm-desc', 'Please write the details below'); await page.locator('.fm-q[data-prop="c-st"] .fm-ql').click(); await w()
  await page.fill('.fm-q[data-prop="c-st"] .fm-ql', 'Now Statusis it?'); await page.fill('.fm-q[data-prop="c-st"] .fm-qd', 'Please select only one'); await page.locator('.fm-q[data-prop="c-n"] .fm-req input').click(); await w()
  let fv = (await views())[3].form
  ok(fv.title === 'Registration' && fv.desc === 'Please write the details below' && fv.fields.find((q) => q.prop === 'c-st').label === 'Now Status?' && fv.fields.find((q) => q.prop === 'c-st').desc === 'Please select only one' && fv.fields.find((q) => q.prop === 'c-n').required, 'Title·Description·Question text·Required save')
  await page.locator('.fm-q[data-prop="c-p"] .fm-x[title^="Question Remove"]').click(); await w()
  ok(!(await views())[3].form.fields.some((q) => q.prop === 'c-p'), 'question remove')
  await page.click('.fm-add'); await page.locator('.menu').getByText('Phone', { exact: true }).click(); await w()
  ok((await views())[3].form.fields.slice(-1)[0].prop === 'c-p', 'question add')
  // Drag to order: last (Phone) to the top
  const g = await page.locator('.fm-q[data-prop="c-p"] .fm-grip').boundingBox(), first = await page.locator('.fm-q').first().boundingBox()
  await page.mouse.move(g.x + 5, g.y + 5); await page.mouse.down(); await page.mouse.move(g.x + 5, g.y - 40, { steps: 4 }); await page.mouse.move(first.x + 30, first.y + 3, { steps: 8 }); await w(100); await page.mouse.move(first.x + 30, first.y + 2, { steps: 2 }); await page.mouse.up(); await w(150)
  ok((await views())[3].form.fields[0].prop === 'c-p', 'Drag to reorder: ' + (await views())[3].form.fields.map((q) => q.prop).join(','))
  await page.locator('.fm-q[data-prop="c-p"] .fm-x[title="Move down"]').click(); await w()
  ok((await views())[3].form.fields[1].prop === 'c-p', '↓ button')
  await shot('form-build')
  // Fill out
  await page.click('.fm-mode[data-mode="fill"]'); await w()
  ok(await page.locator('.fm-card.fill h2').innerText() === 'Participation request', 'fill-out mode title')
  const nRows = (await rows()).length
  await page.click('.fm-submit'); await w()
  ok(await page.locator('.fm-field.err').count() === 2 && (await rows()).length === nRows, 'required validation (name · amount): err=' + await page.locator('.fm-field.err').count())
  await shot('form-err')
  const F = (p) => page.locator(`.fm-field[data-prop="${p}"]`)
  await F('title').locator('input').fill('FormRow created with')
  await F('c-n').locator('input').fill('abc'); await page.click('.fm-submit'); await w()
  ok((await F('c-n').locator('.fm-err').innerText()).includes('Number'), 'number validation')
  await F('c-n').locator('input').fill('1,234')
  await F('c-st').locator('.fm-opt').nth(1).click()
  await F('c-tag').locator('.fm-opt').nth(0).click(); await F('c-tag').locator('.fm-opt').nth(1).click()
  await F('c-sel').locator('.fm-opt').nth(1).click()
  await F('c-d').locator('input').fill(D0(10))
  await F('c-ck').locator('input').check()
  await F('c-u').locator('input').fill('example.com/x')
  await F('c-m').locator('input').fill('a@b.co')
  await F('c-p').locator('input').fill('010-1234-5678')
  await F('c-t').locator('input').fill('It is a Memo')
  await shot('form-fill')
  await page.click('.fm-submit'); await w(150)
  const nr = (await rows()).pop()
  ok((await rows()).length === nRows + 1 && nr.title === 'FormRow created with' && nr.props['c-n'] === 1234 && nr.props['c-st'] === 's2' && JSON.stringify(nr.props['c-tag']) === '["t1","t2"]' && nr.props['c-sel'] === 'k2' && nr.props['c-d'] === D0(10) && nr.props['c-ck'] === true && nr.props['c-u'] === 'example.com/x' && nr.props['c-m'] === 'a@b.co' && nr.props['c-p'] === '010-1234-5678' && nr.props['c-t'] === 'It is a Memo', 'Submit → Add row: ' + JSON.stringify(nr.props))
  ok(await page.locator('.fm-done').count() === 1, 'submit done screen')
  await shot('form-done')
  await page.click('.fm-again'); await w()
  ok(await page.locator('.fm-field').count() === 12 && await F('title').locator('input').inputValue() === '', 'submit another response (empty form)')
  // Full screen
  await page.click('.fm-fullbtn'); await w()
  ok(await page.locator('.fm-full .fm-card.fill').count() === 1, 'full screen fill-out mode')
  await page.locator('.fm-full .fm-field[data-prop="title"] input').fill('Total Screen response'); await page.locator('.fm-full .fm-field[data-prop="c-n"] input').fill('7')
  await shot('form-full')
  await page.locator('.fm-full .fm-field[data-prop="c-n"] input').press('Enter'); await w(150)
  ok((await rows()).pop().title === 'Total Screen response' && await page.locator('.fm-full .fm-done').count() === 1, 'submit with Enter on the full screen')
  await page.keyboard.press('Escape'); await w()
  ok(await page.locator('.fm-full').count() === 0, 'close full screen with Esc')
  await page.keyboard.press('Control+z'); await w()
  ok((await rows()).pop().title !== 'Total Screen response', 'submit undone')

  // ===== Duplicate · rename · delete views, save round-trip =====
  await page.click('.db-tab.on'); await w()
  await page.fill('.dbpop .vname', 'Application form'); await page.locator('.dbpop .vname').press('Enter'); await w()
  ok((await views())[3].name === 'Application form', 'view name changed')
  await page.click('.dbpop .pb:has-text("Views Duplicate")'); await w()
  vs = await views(); ok(vs.length === 5 && vs[4].type === 'form' && vs[4].form.title === 'Participation request', 'Views Duplicate')
  await page.click('.db-tab.on'); await w(); await page.click('.dbpop .pb:has-text("Views Delete")'); await w()
  ok((await views()).length === 4, 'Views Delete')
  const html = await page.evaluate(() => window.offidia.serialize())
  const d1 = await Dc()
  ok(await page.evaluate((d) => window.offidia.loadDoc(d), d1), 'reload')
  const d2 = await Dc()
  const strip = (d) => JSON.stringify(d.pages.map((p) => ({ ...p, updated: 0 }))); ok(strip(d1) === strip(d2), 'save round-trip: identical document')
  for (let i = 0; i < d1.pages.length; i++) if (JSON.stringify(d1.pages[i]) !== JSON.stringify(d2.pages[i])) console.log('DIFF', JSON.stringify(d1.pages[i]).slice(0, 3000), '\n', JSON.stringify(d2.pages[i]).slice(0, 3000))
  ok(html.includes('"type":"timeline"') || html.includes('"type": "timeline"'), 'new views included in serialize')
  // Delete a property → tidy views
  await page.evaluate(() => { location.hash = '#p/home' }); await w(200)
  ok(await page.locator('.db.inline').count() === 1, 'inline DB blocks')
  for (const [i, sel] of [[1, '.db-chart svg'], [2, '.db-tl .tl-barx'], [3, '.db-form .fm-card']]) { await page.locator('.db.inline .db-tab').nth(i).click(); await w(150); ok(await page.locator('.db.inline ' + sel).count() >= 1, 'inline: ' + sel) }
  await shot('inline-form')
  // View mode
  if (await page.locator('.fm-again').count()) await page.click('.fm-again')
  await page.evaluate(() => window.offidia.setMode('view')); await w(200)
  ok(await page.locator('.db.inline .fm-card.fill').count() === 1 && await page.locator('.fm-submit').isDisabled(), 'view mode: fill-out screen, submit disabled')
  await page.locator('.db.inline .db-tab').nth(2).click(); await w(150)
  ok(await page.locator('.tl-barx').count() >= 6 && await page.locator('.tl-row.addrow').count() === 0, 'view mode timeline (no add line)')
  await page.evaluate(() => window.offidia.setMode('edit')); await w(200)
  // Slash menu
  for (const [kw, sel] of [['Chart view', '.db-chart'], ['Timeline view', '.db-tl'], ['Form view', '.db-form']]) {
    await page.locator('[data-edit="b1"]').click(); await page.keyboard.press('End'); await page.keyboard.press('Enter'); await page.keyboard.type('/' + kw); await w(150); await page.keyboard.press('Enter'); await w(250)
    ok(await page.locator('.db.inline ' + sel).count() >= 1, 'slash: ' + kw)
    await page.evaluate(() => document.activeElement && document.activeElement.blur())
  }
  await shot('slash')
  // Regression: typing text, undo
  await page.locator('[data-edit="b1"]').click(); await page.keyboard.press('End'); await page.keyboard.type(' world'); await w(1200)
  ok((await Dc()).pages[0].blocks[0].html.includes('world'), 'text typed')
  await page.keyboard.press('Control+z'); await w()
  ok(!(await Dc()).pages[0].blocks[0].html.includes('world'), 'typing undone')
  await finish()
})().catch((e) => { console.log('CRASH', String(e).slice(0,600)); return finish() })
async function finish() {
  console.log(errs.length ? 'CONSOLE ERRORS:\n' + errs.join('\n') : 'no console errors')
  console.log(H.fails() ? `${H.fails()} FAILED` : 'ALL OK')
  await browser.close()
}
