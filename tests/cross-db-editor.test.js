// Merge cross-check: int-db (side peek·linked views·templates) × editor side (comments·cover·lock·search·block links·sync·export·import)
const H = require('./lib/harness'), { chromium, ok } = H
H.prep({'test-w08.html':'empty'})
const fs = require('fs'), path = require('path'), os = require('os')
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
const C = '2026-01-01T00:00:00.000Z'
const opt = (id, name, color = 'default') => ({ id, name, color })
const V = (id, type, extra = {}) => ({ id, name: id, type, sorts: [], filters: [], hidden: [], widths: {}, ...extra })
const DOC = { format: 'offidia/notes', version: 1, docId: 'm5', title: 'X', home: 'home', assets: { ic1: PNG }, pages: [
  { id: 'home', title: 'Home', parent: null, cover: 'preset:blue', blocks: [
    { id: 'b1', type: 'p', html: 'host text' },
    { id: 'bo', type: 'database', db: 'db1' },
    { id: 'bl', type: 'database', db: 'db1', views: [V('lv1', 'table', { hidden: ['c-n'], order: ['c-t', 'title', 'c-st', 'c-n'] }), V('lv2', 'list')] },
    { id: 's1', type: 'synced', sync: 'g1', orig: true },
    { id: 's1k', type: 'database', db: 'db1', views: [V('sv1', 'list')], indent: 1 },
  ] },
  { id: 'other', title: 'What’s different', parent: null, locked: true, blocks: [{ id: 'o1', type: 'p', html: 'other text' }, { id: 's2', type: 'synced', sync: 'g1' }, { id: 'ol', type: 'database', db: 'db1', views: [V('ov1', 'table')] }] },
  { id: 'db1', title: 'Project', parent: 'home', blocks: [], db: { defaultTemplate: 't1',
    props: [{ id: 'title', name: 'Name', type: 'title' }, { id: 'c-st', name: 'Status', type: 'status', options: [opt('s1', 'Not started'), opt('s2', 'In progress', 'blue')] }, { id: 'c-n', name: 'Amount', type: 'number' }, { id: 'c-t', name: 'Memo', type: 'text' }],
    views: [V('v1', 'table')] } },
  { id: 'r1', title: 'A row', icon: 'asset:ic1', cover: 'preset:red', parent: 'db1', props: { 'c-st': 's1', 'c-n': 100, 'c-t': 'apple' },
    comments: [{ id: 'cmB', block: 'rb2', items: [{ id: 'ci1', text: 'kiwicomment', created: C }] }, { id: 'cmP', items: [{ id: 'ci2', text: 'row discussion', created: C }] }],
    blocks: [{ id: 'rb1', type: 'p', html: 'row one body' }, { id: 'rb2', type: 'p', html: 'second para' }, { id: 'rb3', type: 'code', lang: 'mermaid', text: 'graph TD; A-->B', mview: 'preview' }, { id: 'rb4', type: 'bookmark', url: 'https://example.com/x', title: 'BM' }] },
  { id: 'r2', title: 'B row', parent: 'db1', props: { 'c-st': 's2', 'c-n': 250, 'c-t': 'banana' }, blocks: [{ id: 'rc1', type: 'p', html: 'row two body' }] },
  { id: 't1', title: 'Default templatezzz', parent: 'db1', tpl: true, props: { 'c-t': 'from tpl' }, blocks: [{ id: 'tb1', type: 'p', html: 'template body zzz' }] },
] }
;(async () => {
  const br = await chromium.launch()
  const ctx = await br.newContext({ viewport: { width: 1500, height: 1000 } })
  await ctx.addInitScript(() => { delete window.showOpenFilePicker; try { delete Window.prototype.showOpenFilePicker } catch {} })
  const page = await ctx.newPage(); page.setDefaultTimeout(6000)
  const errs = []
  page.on('pageerror', (e) => errs.push('pageerror: ' + e.message))
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|net::ERR|favicon|CORS/i.test(m.text())) errs.push('console: ' + m.text()) })
  await page.goto('file:///' + path.join(H.dir, 'test-w08.html').replace(/\\/g, '/'))
  const ev = (f, a) => page.evaluate(f, a)
  const w = (ms = 200) => page.waitForTimeout(ms)
  ok(await ev((d) => offidia.loadDoc(JSON.stringify(d)), DOC), 'loadDoc')
  await ev(() => offidia.setMode('edit')); await w()
  await ev(() => { location.hash = '#p/home' }); await w(300)
  const doc = () => ev(() => offidia.doc())
  const pg = async (id) => (await doc()).pages.find((p) => p.id === id)
  const hash = () => ev(() => decodeURIComponent(location.hash))
  const openFirst = async () => { const O = '.db[data-db="db1"]:not(.linked)'; await page.hover(`${O} .db-tr[data-row="r1"] .db-td.title`); await page.click(`${O} .db-tr[data-row="r1"] .db-open`); await w(300) }
  // ---- A linked view inside a synced copy: the view id does not wobble
  const sv0 = (await pg('home')).blocks.find((b) => b.id === 's1k').views[0].id
  await page.click('[data-edit="b1"]'); await page.keyboard.type('x'); await w(700); await page.keyboard.type('y'); await w(700)
  const h1 = await pg('home'), o1 = await pg('other')
  const cp = o1.blocks.find((b) => b.type === 'database' && b.id.startsWith('s1k'))
  ok(h1.blocks.find((b) => b.id === 's1k').views[0].id === sv0 && cp && cp.views[0].id === sv0, 'synced linked view keeps view id on both sides', [sv0, h1.blocks.find((b) => b.id === 's1k').views, cp && cp.views])
  // ---- Open the side peek
  await openFirst()
  ok(await page.$('.peek') && (await page.textContent('.peek .page-title')) === 'A row', 'peek opens row', await ev(() => document.querySelector('.peek') ? document.querySelector('.peek .page-title').textContent : 'no peek'))
  ok((await hash()) === '#p/home', 'address stays on host', await hash())
  ok(await ev(() => { const hc = document.querySelector('.peek-host .page-cover'), pc = document.querySelector('.peek .page-cover'); return !!hc && !hc.hidden && !!pc && !pc.hidden && getComputedStyle(hc).backgroundColor !== getComputedStyle(pc).backgroundColor }), 'covers: host keeps its own, peek shows row cover')
  ok(await ev(() => !!document.querySelector('.peek .cm-page') && document.querySelector('.peek .cm-page').textContent.includes('row discussion') && !!document.querySelector('.peek .cm-badge')), 'peek: page discussion + block comment badge')
  ok(await ev(() => !!document.querySelector('.peek .blk[data-id="rb3"] svg') || !!document.querySelector('.peek .blk[data-id="rb3"] .mmd, .peek .blk[data-id="rb3"] [class*="mmd"]')), 'peek: mermaid preview rendered')
  ok(await ev(() => document.querySelector('.peek .blk[data-id="rb4"]').textContent.includes('BM')), 'peek: bookmark rendered')
  // Editing · comments · block commands inside the window
  await page.click('.peek [data-edit="rb1"]'); await page.keyboard.press('End'); await page.keyboard.type(' ZZ'); await w(700)
  ok((await pg('r1')).blocks[0].html.includes('ZZ') && !!(await page.$('.peek')), 'peek: typing edits the row and keeps the window')
  await page.keyboard.press('Control+Shift+M'); await w(250)
  ok(await ev(() => !!document.querySelector('.cm-pop .cm-input')), 'peek: Ctrl+Shift+M opens comment')
  await page.keyboard.type('peek note'); await page.keyboard.press('Enter'); await w(300)
  ok((await pg('r1')).comments.some((t) => t.block === 'rb1' && t.items[0].text === 'peek note') && !!(await page.$('.peek')), 'peek: comment saved, window kept')
  await page.keyboard.press('Escape'); await w(200)
  ok(!!(await page.$('.peek')), 'Esc closes comment popover first, not the window')
  // Word count · More menu are per-row
  await page.click('.tb-btn[title="More"]'); await w(150)
  ok(await ev(() => document.querySelector('.menu').textContent.includes('View comments')), 'peek: more menu opens')
  await page.keyboard.press('Escape'); await w(100)
  // Search → a block of the same row
  await page.keyboard.press('Control+p'); await page.keyboard.type('kiwicomment'); await w(200)
  let r = await ev(() => [...document.querySelectorAll('.search .res')].map((e) => e.textContent))
  ok(r.length === 1 && r[0].includes('A row'), 'search finds row comment', r)
  await page.keyboard.press('Enter'); await w(300)
  ok(await ev(() => (document.querySelector('.peek .blk.blk-flash') || {}).dataset?.id) === 'rb2' && !!(await page.$('.peek')), 'peek: search jump flashes block inside window')
  // Templates do not appear in search
  await page.keyboard.press('Control+p'); await page.keyboard.type('zzz'); await w(200)
  r = await ev(() => [...document.querySelectorAll('.search .res')].map((e) => e.textContent))
  ok(r.length === 1 && r[0].includes('No results'), 'template page not in search', r)
  await page.keyboard.press('Escape'); await w(150)
  ok(!!(await page.$('.peek')), 'window survives search close')
  // Next row / previous row
  await page.keyboard.press('Control+Shift+J'); await w(300)
  ok((await page.textContent('.peek .page-title')) === 'B row' && !(await page.$('.modal.search')), 'Ctrl+Shift+J next row (no search)')
  await page.keyboard.press('Control+Shift+K'); await w(300)
  ok((await page.textContent('.peek .page-title')) === 'A row' && !(await page.$('.modal.search')), 'Ctrl+Shift+K prev row (does not open search)')
  // Undo
  await page.click('.peek [data-edit="rb2"]'); await page.keyboard.press('Control+d'); await w(300)
  const n1 = (await pg('r1')).blocks.length
  await page.keyboard.press('Control+z'); await w(300)
  ok(n1 === 5 && (await pg('r1')).blocks.length === 4 && !!(await page.$('.peek')), 'peek: duplicate block + undo inside window', n1)
  // Block link (another page) → the window closes and jumps
  await ev(() => { location.hash = '#p/r2/b/rc1' }); await w(400)
  // A block link to another row of the same DB: switches to that row inside the window and highlights the block (the URL's page stays behind)
  ok(!!(await page.$('.peek')) && (await page.textContent('.peek .page-title')) === 'B row' && (await hash()) === '#p/home' && await ev(() => (document.querySelector('.peek .blk.blk-flash') || {}).dataset?.id) === 'rc1', 'block link to sibling row: switches inside window, address stays on host', [await hash(), !!(await page.$('.peek'))])
  await page.keyboard.press('Control+['); await w(300)
  ok(!(await page.$('.peek')) || (await hash()) === '#p/home', 'Ctrl+[ leaves a consistent state', await hash())
  // A block link to another page: the window closes and goes to that page
  await ev(() => { location.hash = '#p/other/b/o1' }); await w(400)
  ok(!(await page.$('.peek')) && (await hash()) === '#p/other' && await ev(() => (document.querySelector('.blk.blk-flash') || {}).dataset?.id) === 'o1', 'block link to another page closes window and jumps', await hash())
  await ev(() => { location.hash = '#p/home' }); await w(300)
  await openFirst()
  ok(!!(await page.$('.peek')), 'peek reopens')
  await page.keyboard.press('Control+Shift+U'); await w(300)
  ok(!(await page.$('.peek')) && (await hash()) === '#p/db1', 'Ctrl+Shift+U from window goes to database page', await hash())
  await ev(() => { location.hash = '#p/home' }); await w(300)
  await openFirst(); await page.keyboard.press('Escape'); await w(300)
  ok(!(await page.$('.peek')) && (await hash()) === '#p/home' && await ev(() => !!document.querySelector('.scroller .page-cover') && !document.querySelector('.scroller .page-cover').hidden), 'Esc closes window, host cover back')
  // ---- Image icons: list view · template menu
  await page.click('.db.linked[data-lk="bl"] .db-tab[data-view="lv2"]'); await w(300)
  ok(await ev(() => !!document.querySelector('.db.linked[data-lk="bl"] .db-li .li-ic img.icon-img') && !document.body.innerText.includes('[object')), 'list view shows image icon')
  // ---- Lock: a linked view of a locked page
  await ev(() => { location.hash = '#p/other' }); await w(300)
  const before = JSON.stringify((await pg('other')).blocks.find((b) => b.id === 'ol'))
  ok(await ev(() => document.querySelector('.db[data-lk="ol"]').classList.contains('locked')), 'linked view on locked page is marked locked')
  await ev(() => { const r = document.querySelector('.db[data-lk="ol"]'); for (const s of ['.db-filter', '.db-sort', '.db-group', '.db-tab.add']) { const b = r.querySelector(s); if (b) b.click() } }); await w(200)
  ok(!(await page.$('.dbpop')) && !(await page.$('.menu')), 'locked linked view: filter/sort/group/add view do not open')
  await ev(() => document.querySelector('.db[data-lk="ol"] .db-more').click()); await w(200)
  ok(await ev(() => !!document.querySelector('.dbpop') && !document.querySelector('.dbpop .vname') && !document.querySelector('.dbpop .lay')), 'locked linked view: settings are read-only')
  await page.keyboard.press('Escape'); await w(100)
  ok(JSON.stringify((await pg('other')).blocks.find((b) => b.id === 'ol')) === before, 'locked linked view unchanged')
  // The original · linked view of an unlocked page opens unchanged
  await ev(() => { location.hash = '#p/home' }); await w(300)
  await ev(() => document.querySelector('.db.linked[data-lk="bl"] .db-filter').click()); await w(200)
  ok(!!(await page.$('.dbpop')), 'unlocked linked view: filter opens')
  await page.keyboard.press('Escape'); await w(100)
  // ---- Moving blocks: moving a linked view leaves the original DB's parent as is
  await ev(() => { const d = offidia.doc(); d.pages.find((p) => p.id === 'other').locked = false; offidia.loadDoc(JSON.stringify(d)) }); await w(300)
  { const box = await page.locator('.blk[data-id="bl"]').boundingBox(); await page.mouse.move(box.x + 30, box.y + 8); await page.mouse.move(box.x + 20, box.y + 10)
    const g = await page.locator('.gutter .g-handle').boundingBox(); await page.mouse.click(g.x + g.width / 2, g.y + g.height / 2); await w(200) }
  await page.locator('.menu .item', { has: page.locator('text="Move to"') }).first().click(); await w(200)
  await page.keyboard.type('different'); await w(150); await page.keyboard.press('Enter'); await w(300)
  let d = await doc()
  ok(d.pages.find((p) => p.id === 'other').blocks.some((b) => b.id === 'bl' && Array.isArray(b.views) && b.views.length === 2) && d.pages.find((p) => p.id === 'db1').parent === 'home', 'moving linked view keeps views and leaves DB parent', [d.pages.find((p) => p.id === 'db1').parent, d.pages.find((p) => p.id === 'other').blocks.map((b) => b.id)])
  await page.keyboard.press('Control+z'); await w(300)
  // ---- Export: column hiding · order of a linked view, templates excluded
  await page.click('.db.linked[data-lk="bl"] .db-tab[data-view="lv1"]'); await w(300)
  const files = (o) => ev((o) => offidia.exportFiles(o).map((f) => ({ name: f.name, text: typeof f.data === 'string' ? f.data : null })), o)
  let fl = await files({ format: 'html', scope: 'page', images: true, csv: false })
  const html = fl.find((f) => f.name.endsWith('.html')).text
  const tables = html.split('<table class="collection-content">').slice(1).map((t) => (t.match(/<th>(.*?)<\/th>/g) || []).map((x) => x.replace(/<\/?th>/g, '')))
  ok(tables.length >= 2 && tables[0].join() === 'Name,Status,Amount,Memo' && tables[1].join() === 'Memo,Name,Status', 'html export: linked view uses its own columns/order', tables)
  ok(!html.includes('Default templatezzz') && !html.includes('[object'), 'html export: no template row')
  fl = await files({ format: 'md', scope: 'all', images: false, csv: true })
  ok(!fl.some((f) => f.name.includes('Default templatezzz')) && fl.some((f) => f.name.includes('A row.md')), 'export all: template page excluded', fl.map((f) => f.name))
  const csv = fl.find((f) => f.name.endsWith('.csv'))
  ok(csv && !csv.text.includes('Default templatezzz') && csv.text.includes('A row'), 'csv export excludes template')
  // ---- Import: the same document again → default templates·tpl·linked views
  await ev(async (dd) => { const f = new File([JSON.stringify(dd)], 'other.json', { type: 'application/json' }); const p = offidia.importFiles([f]); const t = setInterval(() => { const b = [...document.querySelectorAll('.modal .acts button')].find((x) => x.textContent === 'OK'); if (b) b.click() }, 50); try { return await p } finally { clearInterval(t) } }, DOC)
  await w(400)
  d = await doc()
  const db2 = d.pages.find((p) => p.db && p.id !== 'db1'), t2 = d.pages.find((p) => p.tpl && p.id !== 't1')
  ok(db2 && t2 && t2.parent === db2.id && db2.db.defaultTemplate === t2.id && d.pages.find((p) => p.id === 'db1').db.defaultTemplate === 't1', 'import: template + defaultTemplate remapped', [db2 && db2.db.defaultTemplate, t2 && t2.id])
  const home2 = d.pages.find((p) => p.title === 'Home' && p.id !== 'home')
  const lb2 = home2 && home2.blocks.find((b) => b.type === 'database' && Array.isArray(b.views) && b.views.length === 2)
  ok(lb2 && db2 && lb2.db === db2.id && lb2.views[0].order.join() === 'c-t,title,c-st,c-n', 'import: linked view block follows new DB id, keeps view config', lb2)
  const r1b = d.pages.find((p) => p.title === 'A row' && p.id !== 'r1')
  ok(r1b && r1b.parent === db2.id && r1b.comments.length === 2 && r1b.comments.filter((t) => t.block).every((t) => r1b.blocks.some((b) => b.id === t.block)), 'import: row comments follow', r1b && r1b.comments)
  // After importing, the screen is drawn and saved round-trip
  await ev((id) => { location.hash = '#p/' + id }, home2.id); await w(400)
  ok(await ev(() => document.querySelectorAll('.db').length >= 3 && !document.body.innerText.includes('[object')), 'imported page renders its databases')
  const rt = await ev(() => { const srt = (v) => (Array.isArray(v) ? v.map(srt) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).filter((k) => k !== 'updated').sort().map((k) => [k, srt(v[k])])) : v); const T = () => JSON.stringify(srt(offidia.doc().pages)); const a = T(); const html = offidia.serialize(); const m = html.indexOf(' id="offidia-doc"'), s = html.indexOf('>', m) + 1, e = html.indexOf('</scr' + 'ipt>', s); const ok1 = offidia.loadDoc(html.slice(s, e)); const b = T(); let k = 0; while (k < a.length && a[k] === b[k]) k++; return ok1 && a === b ? true : a.slice(Math.max(0, k - 150), k + 100) + ' ---- ' + b.slice(Math.max(0, k - 150), k + 100) })
  ok(rt === true, 'serialize round trip', rt)
  console.log('errors:', JSON.stringify(errs)); console.log(H.fails() || errs.length ? 'FAILS ' + H.fails() : 'ALL OK')
  await br.close(); process.exit(0)
})().catch((e) => { console.log('EXC ' + e.message.slice(0, 900)); process.exit(1) })
