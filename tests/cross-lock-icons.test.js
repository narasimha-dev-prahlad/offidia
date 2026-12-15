// Merge cross-check: lock × new edit paths, image icons × search·sidebar·move
const H = require('./lib/harness'), { chromium, ok } = H
H.prep({'test-w08.html':'empty'})
const fs = require('fs'), path = require('path'), os = require('os')
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
const DOC = { format: 'offidia/notes', version: 1, docId: 'test-doc', title: 'T', home: 'pA', assets: { ic1: PNG }, pages: [
  { id: 'pA', title: 'Alpha', icon: '', parent: null, locked: true, fav: 1, blocks: [
    { id: 'a1', type: 'p', html: 'alpha text' },
    { id: 'bt', type: 'button', label: 'pressme', actions: [{ type: 'insert', blocks: [{ id: 'x1', type: 'p', html: 'inserted' }] }] },
  ] },
  { id: 'pB', title: 'Beta', icon: 'asset:ic1', parent: null, fav: 1, blocks: [{ id: 'c1', type: 'p', html: 'beta text' }, { id: 'c2', type: 'p', html: 'second' }] },
] }
;(async () => {
  const br = await chromium.launch()
  const ctx = await br.newContext({ viewport: { width: 1300, height: 900 } })
  await ctx.addInitScript(() => { delete window.showOpenFilePicker; try { delete Window.prototype.showOpenFilePicker } catch {} })
  const page = await ctx.newPage(); page.setDefaultTimeout(5000)
  const errs = []
  page.on('pageerror', (e) => errs.push('pageerror: ' + e.message))
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|net::ERR|favicon|CORS/i.test(m.text())) errs.push('console: ' + m.text()) })
  await page.goto('file:///' + path.join(H.dir, 'test-w08.html').replace(/\\/g, '/'))
  const ev = (f, a) => page.evaluate(f, a)
  ok(await ev((d) => offidia.loadDoc(JSON.stringify(d)), DOC), 'loadDoc')
  await ev(() => offidia.setMode('edit')); await page.waitForTimeout(100)
  const pg = async (id) => (await ev(() => offidia.doc())).pages.find((p) => p.id === id)
  const go = async (id) => { await ev((i) => { location.hash = '#p/' + i }, id); await page.waitForTimeout(200) }
  await go('pA')
  const before = JSON.stringify((await pg('pA')).blocks)
  await page.click('.blk[data-id="a1"]')
  await page.keyboard.press('Control+/'); await page.waitForTimeout(100)
  ok(await ev(() => !document.querySelector('.menu-filter')), 'locked: Ctrl+/ does nothing')
  await page.keyboard.press('Control+Shift+1'); await page.keyboard.press('Control+Shift+9'); await page.waitForTimeout(100)
  await page.click('.blk[data-id="bt"] button'); await page.waitForTimeout(200)
  ok(JSON.stringify((await pg('pA')).blocks) === before, 'locked: shortcuts and button do not change blocks', await pg('pA'))
  await page.click('.tree .tnode[data-id="pA"]', { button: 'right' }); await page.waitForTimeout(100)
  let labels = await ev(() => [...document.querySelectorAll('.menu .item .lb')].map((e) => e.firstChild.textContent))
  ok(!labels.includes('Rename') && labels.includes('Duplicate'), 'locked: no rename in page menu', labels)
  await page.keyboard.press('Escape')
  // Pages on an unlocked page never appear in the move-to list of a locked page
  await go('pB')
  await page.click('[data-edit="c2"]'); await page.keyboard.press('Control+/'); await page.keyboard.type('Move to'); await page.waitForTimeout(80); await page.keyboard.press('Enter'); await page.waitForTimeout(200)
  ok(await ev(() => !!document.querySelector('.dbpop .pq') && ![...document.querySelectorAll('.dbpop .oi')].some((e) => e.textContent.includes('Alpha'))), 'locked page not offered as move target')
  await page.keyboard.press('Escape'); await page.waitForTimeout(100)
  // Image icons: sidebar (tree·favorites), search results, search-location button
  ok(await ev(() => document.querySelectorAll('.sidebar img.icon-img, nav img.icon-img, .tree img.icon-img').length >= 1 && !document.body.innerText.includes('[object')), 'image icon in sidebar')
  await page.keyboard.press('Control+p'); await page.keyboard.type('Beta'); await page.waitForTimeout(120)
  ok(await ev(() => !!document.querySelector('.search .res img.icon-img') && !document.querySelector('.search').innerText.includes('[object')), 'image icon in search result')
  await page.keyboard.press('Escape'); await page.waitForTimeout(80)
  // More menu order
  await page.click('.tb-btn[title="More"]'); await page.waitForTimeout(100)
  const rows = await ev(() => [...document.querySelector('.menu').children].map((e) => (e.classList.contains('sec') ? '#' : '') + (e.querySelector('.lb') ? e.querySelector('.lb').firstChild.textContent : e.textContent.slice(0, 12))))
  const ix = (l) => rows.findIndex((r) => r.startsWith(l))
  ok(ix('#Style') === 0 && ix('Lock note') < ix('#Note') && ix('#Note') < ix('View comments') && ix('#Document') === -1 && ix('#update settings') === -1, 'page menu order', rows)
  await page.keyboard.press('Escape')
  console.log('errors:', JSON.stringify(errs)); console.log(H.fails() || errs.length ? 'FAILS ' + H.fails() : 'ALL OK')
  await br.close(); process.exit(0)
})().catch((e) => { console.log('EXC ' + e.message.slice(0, 600)); process.exit(1) })
