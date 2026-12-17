// Synced blocks × pages: starter document rendering · round-trip, cut/paste (moving the original), page duplication, deleting the original page (Move to trash, confirmed) → copy promotion, Mermaid CDN option
const H = require('./lib/harness'), { chromium, ok } = H
H.prep({'work.html':'full'})
const path = require('path')
const work = H.tmp('work.html')
;(async () => {
  const br = await chromium.launch()
  const ctx = await br.newContext({ viewport: { width: 1300, height: 900 } })
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {})
  const page = await ctx.newPage()
  const errs = []
  page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()) })
  page.on('pageerror', (e) => errs.push('PAGEERROR ' + e.message))
  await page.addInitScript(() => { delete window.showOpenFilePicker })
  await page.goto('file:///' + work.replace(/\\/g, '/'))
  const O = (fn, ...a) => page.evaluate(fn, ...a)
  // Starter document (1.3.0) as is: view-mode rendering, editing, round-trip
  ok(await page.locator('.blk').count() > 10, '1.3.0 starter document rendering')
  const t0 = await O(() => window.offidia.docText())
  ok(await O((t) => window.offidia.loadDoc(t) && JSON.stringify(JSON.parse(window.offidia.docText()).pages.map((p) => p.blocks)) === JSON.stringify(JSON.parse(t).pages.map((p) => p.blocks)), t0), '1.3.0 document round-trip identical')
  await O(() => window.offidia.setMode('edit'))
  await page.waitForSelector('body.editing')
  const base = await O(() => window.offidia.doc())
  await O((d) => window.offidia.loadDoc(d), { ...base, home: 'p-a', pages: [
    { id: 'p-a', title: 'A', parent: null, blocks: [
      { id: 'a1', type: 'p', html: 'First line' },
      { id: 'sh', type: 'synced', sync: 's1', orig: true },
      { id: 'c1', type: 'p', html: 'Content', indent: 1 },
      { id: 'a2', type: 'p', html: 'Last line' },
      { id: 'm1', type: 'code', lang: 'mermaid', text: 'pie title Pets\n "Dogs" : 386\n "Cats" : 85' },
    ] },
    { id: 'p-b', title: 'B', parent: null, blocks: [{ id: 'sh2', type: 'synced', sync: 's1' }, { id: 'stale', type: 'p', html: 'Old Copy Content', indent: 1 }] },
  ] })
  await O(() => { location.hash = '#p/p-a' }); await page.waitForTimeout(100)
  let d = await O(() => window.offidia.doc())
  ok(d.pages[1].blocks.length === 2 && d.pages[1].blocks[1].html === 'Content', 'Stale copy in the file is overwritten by the original')
  // Cut → paste into another page (moving the original)
  await page.locator('[data-edit=c1]').click(); await page.keyboard.press('Escape'); await page.keyboard.press('ArrowUp')
  await page.keyboard.press('Control+c')
  await page.waitForTimeout(100)
  await page.locator('[data-edit=a2]').click(); await page.keyboard.press('End'); await page.keyboard.press('Enter')
  await page.keyboard.press('Control+v'); await page.waitForTimeout(150)
  d = await O(() => window.offidia.doc())
  const hs = d.pages[0].blocks.filter((b) => b.type === 'synced')
  ok(hs.length === 2 && hs.filter((b) => b.orig).length === 1 && d.pages[0].blocks.filter((b) => b.html === 'Content').length === 2, 'Block copy/paste = synchronized copy: ' + JSON.stringify(d.pages[0].blocks.map((b) => b.id)))
  // Typing in the pasted copy
  const nh = hs.find((b) => b.id !== 'sh'), kid = d.pages[0].blocks[d.pages[0].blocks.findIndex((b) => b.id === nh.id) + 1]
  await page.locator(`[data-edit="${kid.id}"]`).click(); await page.keyboard.press('End'); await page.keyboard.type('+Copy')
  d = await O(() => window.offidia.doc())
  ok(d.pages[0].blocks.find((b) => b.id === 'c1').html === 'Content+Copy' && d.pages[1].blocks[1].html === 'Content+Copy', 'Edit propagates to the new copy')
  ok(await page.locator('[data-edit=c1]').innerText() === 'Content+Copy', 'Original screen updates on the same page')
  // Page duplicate
  await O(() => { document.querySelector('.tnode[data-id=p-b] .ta button:last-child').click() })
  await page.locator('.menu .item', { hasText: 'Duplicate' }).click(); await page.waitForTimeout(100)
  d = await O(() => window.offidia.doc())
  const all = d.pages.flatMap((p) => p.blocks).filter((b) => b.type === 'synced')
  ok(all.length === 4 && all.filter((b) => b.orig).length === 1 && d.pages.flatMap((p) => p.blocks).filter((b) => b.html === 'Content+Copy').length === 4, 'Still one group after duplicating the page')
  const saved = JSON.parse(await O(() => window.offidia.docText()))
  ok(saved.pages.flatMap((p) => p.blocks).filter((b) => b.html === 'Content+Copy').length === 1, 'Saved in one place')
  // Delete a page with an original → promotion
  await O(() => { location.hash = '#p/p-b' }); await page.waitForTimeout(100)
  await O(() => { document.querySelector('.tnode[data-id=p-a] .ta button:last-child').click() })
  await page.locator('.menu .item', { hasText: 'Move to trash' }).click()
  await page.waitForTimeout(200)
  await page.locator('.modal .acts button.danger').click()
  await page.waitForTimeout(300)
  d = await O(() => window.offidia.doc())
  const rest = d.pages.flatMap((p) => p.blocks).filter((b) => b.type === 'synced')
  ok(rest.length === 2 && rest.filter((b) => b.orig).length === 1 && d.pages.flatMap((p) => p.blocks).filter((b) => b.html === 'Content+Copy').length === 2, 'Delete original page → copy promoted')
  await page.keyboard.press('Control+z'); await page.waitForTimeout(100)
  d = await O(() => window.offidia.doc())
  ok(d.pages.find((p) => p.id === 'p-a').blocks.find((b) => b.id === 'sh').orig === true, 'Undo delete → original restored')
  // CDN option
  await O(() => { location.hash = '#p/p-a' }); await page.waitForTimeout(100)
  ok((await page.locator('.blk[data-id=m1] .mmd-view').innerText()).includes('Unsupported diagram'), 'CDN off (default): guidance shown')
  ok(await O(() => !document.querySelector('script[src*=jsdelivr]')), 'No CDN script by default')
  await page.locator('.ws-name').click()
  await page.locator('.menu .item', { hasText: 'Turn on Mermaid online renderer' }).click()
  try {
    await page.waitForSelector('.blk[data-id=m1] .mmd-view svg', { timeout: 20000 })
    ok(true, 'CDN on: pie diagram rendered with mermaid')
    await page.locator('.blk[data-id=m1] .mmd-view').screenshot({ path: H.tmp('cdn.png') })
  } catch { console.log('SKIP CDN render (no network?) — guidance kept: ' + (await page.locator('.blk[data-id=m1] .mmd-view').innerText()).slice(0, 30)) }
  const ser = await O(() => window.offidia.serialize())
  ok(!ser.includes('jsdelivr.net/npm/mermaid@11/dist/mermaid.min.js"'), 'No CDN script tags in serialization')
  console.log('ERRORS', errs)
  ok(!errs.length, 'No console errors')
  await br.close()
  console.log(H.fails() ? 'FAILED ' + H.fails() : 'ALL PASS')
})().catch((e) => { console.error('CRASH', e); process.exit(1) })
