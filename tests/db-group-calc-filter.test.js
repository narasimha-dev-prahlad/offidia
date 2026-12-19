// DB groups · calcs (sums etc.) · filter groups · dragging to move
const H = require('./lib/harness'), { chromium, ok } = H
const fs = require('fs'), path = require('path')
const SRC = H.TARGET
const COPY = path.resolve(H.dir, 'copy-w09t1.html')
fs.copyFileSync(SRC, COPY)
const opt = (id, name, color = 'default') => ({ id, name, color })
const doc = {
  format: 'offidia/notes', version: 1, docId: 't1', title: 'T', home: 'home',
  pages: [
    { id: 'home', title: 'Home', parent: null, blocks: [{ id: 'b1', type: 'p', html: 'hi' }] },
    { id: 'db1', title: 'DB', parent: 'home', blocks: [], db: {
      props: [{ id: 'title', name: 'Name', type: 'title' },
        { id: 'c-st', name: 'Status', type: 'status', options: [opt('s1', 'Not started'), opt('s2', 'In progress', 'blue'), opt('s3', 'Done', 'green')] },
        { id: 'c-tag', name: 'Tags', type: 'multi_select', options: [opt('t1', 'Red', 'red'), opt('t2', 'Blue', 'blue')] },
        { id: 'c-n', name: 'Amount', type: 'number', format: 'comma' },
        { id: 'c-d', name: 'Date', type: 'date' },
        { id: 'c-ck', name: 'OK', type: 'checkbox' },
        { id: 'c-t', name: 'Memo', type: 'text' }],
      views: [
        { id: 'v1', name: 'Table', type: 'table', sorts: [], filters: [{ prop: 'c-n', op: 'gt', value: 0 }], hidden: [], widths: {}, calc: { 'c-n': 'count_all' } },
        { id: 'v2', name: 'Board', type: 'board', group: 'c-st', sorts: [], filters: [], hidden: [], widths: {} },
        { id: 'v3', name: 'List', type: 'list', sorts: [], filters: [], hidden: [], widths: {} },
        { id: 'v4', name: 'Gallery', type: 'gallery', sorts: [], filters: [], hidden: [], widths: {} },
      ] } },
    ...[
      ['r1', 'A', { 'c-st': 's1', 'c-tag': ['t1'], 'c-n': 100, 'c-d': '2026-12-11', 'c-ck': true, 'c-t': 'apple' }],
      ['r2', 'B', { 'c-st': 's2', 'c-tag': ['t1', 't2'], 'c-n': 250, 'c-d': '2026-12-12', 'c-t': 'banana' }],
      ['r3', 'C', { 'c-st': 's2', 'c-n': 1200, 'c-d': '2026-11-03', 'c-ck': true, 'c-t': 'apple' }],
      ['r4', 'D', { 'c-st': 's3', 'c-tag': ['t2'], 'c-n': 50, 'c-d': '2025-05-05' }],
      ['r5', 'E', { 'c-n': 5, 'c-t': 'cherry' }],
      ['r6', 'F', { 'c-st': 's1', 'c-n': 0 }],
    ].map(([id, title, props]) => ({ id, title, parent: 'db1', blocks: [], props, created: '2026-12-01T00:00:00.000Z' })),
  ], assets: {},
}
;(async () => {
  const browser = await chromium.launch()
  const page = await browser.newPage({ viewport: { width: 1400, height: 1700 } })
  const errs = []
  page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()) })
  page.on('pageerror', (e) => errs.push('PAGEERR ' + e.message + '\n' + e.stack))
  await page.addInitScript(() => { delete window.showOpenFilePicker; delete window.showSaveFilePicker; try { delete Window.prototype.showOpenFilePicker; delete Window.prototype.showSaveFilePicker } catch {} })
  await page.goto('file:///' + COPY.replace(/\\/g, '/'))
  await page.waitForFunction(() => window.offidia)
  const load = async (d) => ok(await page.evaluate((d) => window.offidia.loadDoc(d), d), 'loadDoc')
  const D = () => page.evaluate(() => window.offidia.doc())
  const view = async (id) => (await D()).pages.find((p) => p.id === 'db1').db.views.find((v) => v.id === id)
  const tab = async (id) => { await page.click(`.db-tab[data-view="${id}"]`); await page.waitForTimeout(50) }
  await load(doc)
  await page.evaluate(() => { location.hash = '#p/db1' })
  await page.waitForSelector('.db-table')
  await page.evaluate(() => window.offidia.setMode('edit'))
  await page.waitForTimeout(300)
  ok((await page.evaluate(() => window.offidia.status().mode)) === 'edit', 'edit mode')
  const rowCount = () => page.locator('.db-tr[data-row]').count()
  // --- 1. Filter backward compatibility
  ok(await rowCount() === 5, 'flat filter n>0 → 5 rows: ' + await rowCount())
  // Filter UI
  const filter = page.locator('.db-filter')
  await filter.click()
  await page.locator('.db-filter-rules').waitFor({ state: 'hidden' })
  ok(await filter.getAttribute('aria-expanded') === 'false' && await page.locator('.db-filter-rules').isHidden() && await rowCount() === 5, 'filter still applied when collapsed')
  await filter.click()
  ok(await filter.getAttribute('aria-expanded') === 'true' && await page.locator('.db-filter-rules').isVisible(), 'filter rules expanded again')
  await page.click('.db-filter-add')
  await page.click('.dbpop .pb:has-text("Add filter group")')
  let v = await view('v1')
  ok(v.filters.length === 2 && v.filters[1].group === 'or' && v.filters[1].items.length === 1, 'group added ' + JSON.stringify(v.filters))
  // Condition inside a group: property=Memo, value apple
  const g = page.locator('.dbpop .fgrp').first()
  await g.locator('.fcond select').first().selectOption('c-t')
  await g.locator('.fcond select').nth(1).selectOption('is')
  await g.locator('.fcond .fv').fill('apple'); await g.locator('.fcond .fv').press('Enter')
  await page.waitForTimeout(50)
  ok(await rowCount() === 2, 'n>0 AND (memo is apple) → 2: ' + await rowCount())
  await page.locator('.dbpop .fgrp').first().locator('.pb:text-is("Add filter")').click()
  const g2 = page.locator('.dbpop .fgrp').first().locator('.fnode').nth(1)
  await g2.locator('.fcond select').first().selectOption('c-st')
  await g2.locator('.fcond select').nth(2).selectOption('s3')
  await page.waitForTimeout(50)
  ok(await rowCount() === 3, 'n>0 AND (apple OR Done) → 3: ' + await rowCount())
  // Draw inside a group as and
  await g2.locator('.fj select').selectOption('and')
  ok(await rowCount() === 0, 'n>0 AND (apple AND Done) → 0: ' + await rowCount())
  await page.locator('.dbpop .fgrp').first().locator('.fnode').nth(1).locator('.fj select').selectOption('or')
  // Top to or
  await page.locator('.dbpop .flist').first().locator(':scope > .fnode').nth(1).locator(':scope > .fj select').selectOption('or')
  v = await view('v1')
  ok(v.filterOp === 'or', 'root or')
  ok(await rowCount() === 5, 'n>0 OR (apple OR Done) → 5: ' + await rowCount())
  await page.screenshot({ path: H.tmp('f1.png') })
  // Three nest levels: add a group inside a group
  await page.locator('.dbpop .fgrp').first().locator('.pb:has-text("Add filter group")').click()
  v = await view('v1')
  ok(v.filters[1].items.length === 3 && v.filters[1].items[2].items, 'nested depth 3')
  ok(await page.locator('.dbpop .fgrp .fgrp .pb:has-text("Add filter group")').count() === 0, 'no deeper group button')
  ok(await rowCount() === 5, 'incomplete cond ignored: ' + await rowCount())
  // Ungroup
  await page.locator('.dbpop .fgrp .fgrp').locator('xpath=..').locator(':scope > .pb:has-text("Ungroup")').click()
  v = await view('v1')
  ok(v.filters[1].items.length === 3 && v.filters[1].items[2].prop === 'title', 'ungroup nested ' + JSON.stringify(v.filters[1].items))
  // Condition → group
  await page.locator('.dbpop .flist').first().locator(':scope > .fnode').first().locator('.pb[title="Turn into filter group"]').click()
  v = await view('v1')
  ok(v.filters[0].items && v.filters[0].items[0].prop === 'c-n', 'wrap to group')
  await page.locator('.dbpop .flist').first().locator(':scope > .fnode').first().locator(':scope > .pb:has-text("Ungroup")').click()
  v = await view('v1'); ok(v.filters[0].prop === 'c-n', 'unwrap')
  ok(await page.locator('.db-chip.grp').count() === 1, 'group chip: ' + await page.locator('.db-chips').innerText())
  await page.keyboard.press('Escape')
  await page.click('.db-chip.grp')
  ok(await page.locator('.dbpop .fgrp').isVisible(), 'open nested filter editing from a rule chip')
  await page.keyboard.press('Escape')
  // undo
  await page.keyboard.press('Control+z'); v = await view('v1'); ok(v.filters[0].items, 'undo works')
  await page.keyboard.press('Control+Shift+z')
  // Auto-fill a new row: root and + cond
  await page.evaluate(() => { const d = window.offidia.doc(); const v = d.pages.find((p) => p.id === 'db1').db.views[0]; delete v.filterOp; v.filters = [{ prop: 'c-st', op: 'is', value: 's2' }, { group: 'or', items: [{ prop: 'c-ck', op: 'checked', value: '' }, { prop: 'c-t', op: 'is', value: 'zzz' }] }, { group: 'and', items: [{ prop: 'c-t', op: 'contains', value: 'app' }] }]; window.offidia.loadDoc(d) })
  await page.waitForTimeout(100)
  ok(await rowCount() === 1, 'st=in progress AND (ck OR zzz) AND (contains app) → 1: ' + await rowCount())
  await page.click('.db-bar-menu'); await page.locator('.menu .item:has-text("New")').first().click(); await page.waitForTimeout(100)
  let d = await D(); let nr = d.pages.filter((p) => p.parent === 'db1').find((p) => !/^r\d$/.test(p.id))
  ok(nr && nr.props['c-st'] === 's2' && nr.props['c-t'] === 'app' && !nr.props['c-ck'], 'prefill only AND conds ' + JSON.stringify(nr && nr.props))
  await page.keyboard.press('Escape')
  // --- 2. Grouping (table)
  await page.evaluate(() => { const d = window.offidia.doc(); d.pages = d.pages.filter((p) => p.parent !== 'db1' || /^r\d$/.test(p.id)); d.pages.find((p) => p.id === 'db1').db.views[0].filters = []; window.offidia.loadDoc(d); location.hash = '#p/db1' })
  await page.waitForTimeout(200)
  await page.click('.db-more')
  await page.click('.dbpop [data-setting="group"]')
  await page.locator('.dbpop .row:has-text("Group by") select').first().selectOption('c-st')
  await page.waitForTimeout(50)
  await page.screenshot({ path: H.tmp('g0.png') })
  await page.keyboard.press('Escape')
  const heads = () => page.$$eval('.db-gh', (els) => els.map((e) => e.innerText.replace(/\s+/g, ' ').trim()))
  console.log(await heads())
  ok((await heads()).length === 4, 'four groups incl. none')
  // Collapse
  await page.locator('.db-grp[data-g="s2"] > .db-gh .tg').click(); await page.waitForTimeout(50)
  v = await view('v1'); ok(v.groupCfg.collapsed.includes('s2') && await page.locator('.db-grp[data-g="s2"] .db-tr').count() === 0, 'collapse saved')
  await page.locator('.db-grp[data-g="s2"] > .db-gh .tg').click(); await page.waitForTimeout(50)
  v = await view('v1'); ok(!v.groupCfg, 'expand → cfg removed')
  // New row in a group
  await page.locator('.db-grp[data-g="s3"] > .db-gh').hover()
  await page.locator('.db-grp[data-g="s3"] > .db-gh .ga').click(); await page.waitForTimeout(100)
  await page.keyboard.type('New row'); await page.keyboard.press('Enter'); await page.waitForTimeout(100)
  d = await D(); nr = d.pages.find((p) => p.title === 'New row')
  ok(nr && nr.props['c-st'] === 's3', 'new row in group preset')
  // Drag r1 (s1) → the s3 group
  const dragTo = async (fromSel, toSel, dy = 0) => {
    await page.evaluate((sel) => { const el = document.querySelector(sel), tb = el && el.closest('.db-table'); if (tb) tb.scrollLeft = tb.scrollWidth }, fromSel); await page.waitForTimeout(80) // Handle sits at row end: scroll it into view first
    const a = await page.locator(fromSel).first().boundingBox(), b = await page.locator(toSel).first().boundingBox()
    const vw = page.viewportSize().width, tx = Math.max(10, Math.min(b.x + Math.min(b.width / 2, 200), vw - 10))
    await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2); await page.mouse.down()
    await page.mouse.move(a.x + a.width / 2 + 8, a.y + a.height / 2 + 8, { steps: 3 })
    await page.mouse.move(tx, b.y + b.height / 2 + dy, { steps: 6 })
    await page.waitForTimeout(50); if (process.env.OFFIDIA_SHOT) { await page.screenshot({ path: H.dir + '/drag' + (global.dn = (global.dn || 0) + 1) + '.png' }); console.log('drag', global.dn, fromSel, JSON.stringify(a), JSON.stringify(b), await page.evaluate(() => [document.querySelectorAll('.db-ghost').length, document.querySelectorAll('.drop-on').length])) }
    await page.mouse.up(); await page.waitForTimeout(100)
  }
  await page.locator('.db-tr[data-row="r1"]').hover()
  await dragTo('.db-tr[data-row="r1"] .db-rh', '.db-grp[data-g="s3"] .db-tr[data-row="r4"]', -4)
  d = await D(); ok(d.pages.find((p) => p.id === 'r1').props['c-st'] === 's3', 'drag table row to group → status changed')
  ok(d.pages.findIndex((p) => p.id === 'r1') < d.pages.findIndex((p) => p.id === 'r4'), 'and reordered before r4')
  // --- 3. Calcs
  await page.locator('.db-calc:not(.grp) .db-tf[data-prop="c-n"]').click()
  console.log('menu?', await page.locator('.menu').count(), await page.locator('.menu .item').allInnerTexts())
  await page.locator('.menu .item:has-text("Sum")').click(); await page.waitForTimeout(50)
  ok((await page.locator('.db-calc:not(.grp) .db-tf[data-prop="c-n"] b').innerText()) === '1,605', 'sum ' + await page.locator('.db-calc:not(.grp) .db-tf[data-prop="c-n"]').innerText())
  ok(await page.locator('.db-calc.grp').count() === 4, 'per-group calc rows')
  console.log(await page.$$eval('.db-calc.grp .db-tf[data-prop="c-n"]', (els) => els.map((e) => e.innerText)))
  const calc = async (fn, prop = 'c-n') => page.evaluate(([fn, prop]) => { const d = window.offidia.doc(); const v = d.pages.find((p) => p.id === 'db1').db.views[0]; v.calc = { [prop]: fn }; window.offidia.loadDoc(d); return document.querySelector(`.db-calc:not(.grp) .db-tf[data-prop="${prop}"] b`)?.innerText }, [fn, prop])
  const exp = { count_all: '7', count_values: '6', unique: '6', empty: '1', not_empty: '6', percent_empty: '14.3%', average: '267.5', median: '75', min: '0', max: '1,200', range: '1,200' }
  for (const [fn, e] of Object.entries(exp)) { const r = await calc(fn); ok(r === e, `calc ${fn} = ${r} (expect ${e})`) }
  ok(await calc('earliest', 'c-d') === 'May 5, 2025', 'earliest'); ok(await calc('latest', 'c-d') === 'Dec 12, 2026', 'latest')
  ok(await calc('date_range', 'c-d') === '586 days', 'date range ' + await calc('date_range', 'c-d'))
  ok(await calc('checked', 'c-ck') === '2', 'checked'); ok(await calc('percent_unchecked', 'c-ck') === '71.4%', 'pct unchecked ' + await calc('percent_unchecked', 'c-ck'))
  ok(await calc('sum', 'c-t') === undefined, 'invalid calc dropped by normalize')
  ok(await calc('count_values', 'c-tag') === '4', 'multi count values'); ok(await calc('unique', 'c-tag') === '2', 'multi unique')
  await page.screenshot({ path: H.tmp('g1.png') })
  // --- 4. Sub-groups + date units etc.
  const setv = (i, patch) => page.evaluate(([i, patch]) => { const d = window.offidia.doc(); Object.assign(d.pages.find((p) => p.id === 'db1').db.views[i], patch); return window.offidia.loadDoc(d) }, [i, patch])
  await setv(0, { subGroup: 'c-ck', calc: { 'c-n': 'sum' } })
  console.log(await heads())
  ok(await page.locator('.db-grp.sub').count() >= 4, 'subgroups rendered')
  await page.screenshot({ path: H.tmp('g2.png') })
  // Drag into a sub-group: r6 (s1, unchecked) → s2 / checked
  await page.locator('.db-tr[data-row="r6"]').hover()
  await dragTo('.db-tr[data-row="r6"] .db-rh', '.db-grp.sub[data-g="s2"][data-s="1"] .db-tr[data-row="r3"]', 6)
  d = await D(); let r6 = d.pages.find((p) => p.id === 'r6'); ok(r6.props['c-st'] === 's2' && r6.props['c-ck'] === true, 'drag into subgroup sets both ' + JSON.stringify(r6.props))
  for (const [by, n] of [['day', 4], ['week', 4], ['month', 3], ['year', 2], ['relative', 4]]) {
    await setv(0, { group: 'c-d', subGroup: undefined, groupCfg: { by } })
    const hs = await heads(); console.log(by, hs)
  }
  await setv(0, { group: 'c-n', groupCfg: { step: 100 } }); console.log('num', await heads())
  await setv(0, { group: 'c-t', groupCfg: { by: 'alpha', sort: 'desc' } }); console.log('alpha', await heads())
  await setv(0, { group: 'c-tag', groupCfg: { hideEmpty: true } }); console.log('multi', await heads())
  ok(await page.locator('.db-tr[data-row="r2"]').count() === 2, 'multi-select row in two groups')
  // Multi-drag: r2 red → blue (blue already there → only red leaves)
  await page.locator('.db-grp[data-g="t1"] .db-tr[data-row="r2"]').hover()
  await dragTo('.db-grp[data-g="t1"] .db-tr[data-row="r2"] .db-rh', '.db-grp[data-g="t2"] .db-tr[data-row="r4"]')
  d = await D(); ok(JSON.stringify(d.pages.find((p) => p.id === 'r2').props['c-tag']) === '["t2"]', 'multi drag ' + JSON.stringify(d.pages.find((p) => p.id === 'r2').props['c-tag']))
  // --- 5. List · gallery
  await setv(2, { group: 'c-st', subGroup: 'c-ck' }); await setv(3, { group: 'c-st', colCalc: { prop: 'c-n', fn: 'sum' } })
  await tab('v3'); console.log('list', await heads()); await page.screenshot({ path: H.tmp('l1.png') })
  await dragTo('.db-li[data-row="r5"]', '.db-grp[data-g="s3"] .db-li[data-row="r4"]')
  d = await D(); ok(d.pages.find((p) => p.id === 'r5').props['c-st'] === 's3', 'list drag → group'); ok(page.url().endsWith('#p/db1'), 'no navigation after drag ' + page.url())
  await tab('v4'); console.log('gallery', await heads()); await page.screenshot({ path: H.tmp('ga1.png') })
  await dragTo('.db-gcard[data-row="r5"]', '.db-grp[data-g="s1"] .db-gcard[data-row="r1"], .db-grp[data-g="s1"] .db-gh')
  d = await D(); ok(d.pages.find((p) => p.id === 'r5').props['c-st'] === 's1', 'gallery drag → group ' + d.pages.find((p) => p.id === 'r5').props['c-st']); ok(page.url().endsWith('#p/db1'), 'no nav')
  // --- 6. Board + lanes
  await tab('v2'); console.log('board cols', await page.$$eval('.db-col-h', (els) => els.map((e) => e.innerText.replace(/\s+/g, ' '))))
  await dragTo('.db-card[data-row="r4"]', '.db-col[data-col="s1"]')
  d = await D(); ok(d.pages.find((p) => p.id === 'r4').props['c-st'] === 's1', 'board drag (no lanes)')
  await setv(1, { subGroup: 'c-ck', colCalc: { prop: 'c-n', fn: 'sum' } })
  await page.screenshot({ path: H.tmp('b1.png') })
  console.log('lanes', await heads(), await page.$$eval('.db-col-h', (els) => els.map((e) => e.innerText.replace(/\s+/g, ' '))))
  await dragTo('.db-card[data-row="r4"]', '.db-lane:has(.db-col[data-sub="1"]) .db-col[data-col="s3"]')
  d = await D(); let r4 = d.pages.find((p) => p.id === 'r4'); ok(r4.props['c-st'] === 's3' && r4.props['c-ck'] === true, 'board lane drag sets both ' + JSON.stringify(r4.props))
  await page.locator('.db-lane .db-gh .tg').first().click(); await page.waitForTimeout(50)
  v = await view('v2'); ok(v.subGroupCfg && v.subGroupCfg.collapsed.length === 1, 'lane collapse saved')
  await page.locator('.db-lane:not(.folded) .db-col[data-col="s2"] .db-add-row').first().click(); await page.waitForTimeout(200)
  console.log('url after board add', page.url())
  await page.goBack(); await page.waitForTimeout(100)
  // Group popover (board)
  await page.click('.db-more'); await page.click('.dbpop [data-setting="group"]'); await page.screenshot({ path: H.tmp('gp.png') })
  await page.locator('.dbpop .glist').first().locator('input').nth(1).uncheck(); await page.waitForTimeout(50)
  v = await view('v2'); ok(v.groupCfg && v.groupCfg.hidden.length === 1, 'hide group ' + JSON.stringify(v.groupCfg))
  await page.keyboard.press('Escape')
  // --- 7. Save round-trip · property-deletion cleanup · view mode
  const ser = await page.evaluate(() => window.offidia.serialize())
  ok(ser.includes('"subGroup"') && ser.includes('"colCalc"'), 'serialize has fields')
  const before = JSON.stringify((await D()).pages.find((p) => p.id === 'db1').db)
  await page.evaluate(() => window.offidia.loadDoc(window.offidia.doc()))
  ok(before === JSON.stringify((await D()).pages.find((p) => p.id === 'db1').db), 'normalize is idempotent')
  await page.evaluate(() => window.offidia.setMode('view')); await page.waitForTimeout(100)
  await tab('v1'); await page.screenshot({ path: H.tmp('view.png') })
  await page.locator('.db-gh .tg').first().click(); await page.waitForTimeout(50)
  ok(await page.locator('.db-grp.folded').count() === 1, 'view-mode fold (transient)')
  ok(errs.length === 0, 'no console errors ' + errs.join('\n'))
  console.log(H.fails() ? `${H.fails()} FAILED` : 'ALL OK')
  await browser.close()
})().catch((e) => { console.error(e); process.exit(1) })
