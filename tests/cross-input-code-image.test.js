// Merge cross-check (w03b): code captions · line breaks, image size·alignment, slash colors, :emoji, auto-replace, date chips·reminders × tables·columns·toggle headings·sync·equations·comments·DBs·export·import
const H = require('./lib/harness'), { chromium, ok } = H
H.prep({'test-ev.html':'empty+hook'})
const fs = require('fs'), path = require('path'), os = require('os')
const d2 = (n) => String(n).padStart(2, '0'), ymd = (d) => `${d.getFullYear()}-${d2(d.getMonth() + 1)}-${d2(d.getDate())}`
const now = new Date(), YEST = ymd(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)), NEXT = ymd(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 9))
const SVG = 'data:image/svg+xml;base64,' + Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="600" height="300"><rect width="600" height="300" fill="#4a90d9"/></svg>').toString('base64')
const V = (id, type, extra = {}) => ({ id, name: id, type, sorts: [], filters: [], hidden: [], widths: {}, ...extra })
const DOC = { format: 'offidia/notes', version: 1, docId: 'm8', title: 'X', home: 'home', pages: [
  { id: 'home', title: 'Home', parent: null, comments: [{ id: 'cmD', block: 'p1', inline: true, quote: 'x', items: [{ id: 'ci', text: 'c', created: '2026-01-01T00:00:00.000Z' }] }], blocks: [
    { id: 'p1', type: 'p', html: `<span data-comment="cmD">note <time data-date="${NEXT}" data-remind="1d" onclick="x()">junk</time></span> <span data-tex="a^2">a^2</span> <time data-date="bad">bad</time>` },
    { id: 'tb', type: 'table', hrow: true, rows: [['a', 'b'], [`cell due <time data-date="${YEST}" data-remind="0">x</time>`, '']] },
    { id: 'cs', type: 'columns' },
    { id: 'c1', type: 'column', indent: 1 },
    { id: 'img', type: 'image', src: SVG, caption: 'cap <a href="#p/other" data-page="other">o</a>', width: 120, align: 'center', indent: 2 },
    { id: 'c2', type: 'column', indent: 1 },
    { id: 'cd', type: 'code', lang: 'javascript', text: 'const x = 1', wrap: true, caption: `code cap <a href="#p/other" data-page="other">o</a> <time data-date="${YEST}" data-remind="0">x</time>`, indent: 2 },
    { id: 'h', type: 'h2', html: 'Toggle', toggle: true, open: true },
    { id: 'himg', type: 'image', src: SVG, width: 90, align: 'right', indent: 1 },
    { id: 'hcd', type: 'code', lang: '', text: 'plain', caption: 'in toggle', indent: 1 },
    { id: 's1', type: 'synced', sync: 'g1', orig: true },
    { id: 'simg', type: 'image', src: SVG, width: 100, indent: 1 },
    { id: 'scd', type: 'code', lang: '', text: 'sync code', caption: 'sync cap', indent: 1 },
    { id: 's2', type: 'synced', sync: 'g1' },
    { id: 'pm', type: 'p', html: '' }, { id: 'pc', type: 'p', html: 'x <code>code</code>' }, { id: 'pz', type: 'p', html: '' },
    { id: 'dbb', type: 'database', db: 'db1' },
  ] },
  { id: 'other', title: 'What’s different', parent: null, blocks: [{ id: 'o1', type: 'p', html: 'o' }] },
  { id: 'lockp', title: 'Lock', parent: null, locked: true, blocks: [{ id: 'lp', type: 'p', html: `locked <time data-date="${NEXT}">x</time>` }, { id: 'limg', type: 'image', src: SVG, width: 80 }, { id: 'lcd', type: 'code', lang: '', text: 'l', caption: 'lc' }] },
  { id: 'db1', title: 'DB', parent: 'home', blocks: [], db: { props: [{ id: 'title', name: 'Name', type: 'title' }, { id: 'tx', name: 'Article', type: 'text' }], views: [V('v1', 'table')] } },
  { id: 'r1', title: 'Row1', parent: 'db1', props: { tx: 'a' }, blocks: [{ id: 'rb', type: 'p', html: `row due <time data-date="${YEST}" data-remind="0">x</time>` }] },
  { id: 'tpr', title: 'Template', parent: 'db1', tpl: true, props: {}, blocks: [{ id: 'tb1', type: 'p', html: `tpl <time data-date="${YEST}" data-remind="0">x</time>` }] },
] }
;(async () => {
  const br = await chromium.launch()
  const ctx = await br.newContext({ viewport: { width: 1500, height: 1000 } })
  await ctx.addInitScript(() => { delete window.showOpenFilePicker; try { delete Window.prototype.showOpenFilePicker } catch {} })
  const page = await ctx.newPage(); page.setDefaultTimeout(6000)
  const errs = []
  page.on('pageerror', (e) => errs.push('pageerror: ' + e.message + ' @ ' + (e.stack || '').split('\n').slice(1, 4).join(' | ')))
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|net::ERR|favicon|CORS/i.test(m.text())) errs.push('console: ' + m.text()) })
  await page.goto('file:///' + path.join(H.dir, 'test-ev.html').replace(/\\/g, '/'))
  const ev = (f, a) => page.evaluate(f, a)
  const E = (s) => page.evaluate((x) => window.__ev(x), s)
  const J = async (s) => JSON.parse(await E(`JSON.stringify(${s})`))
  const w = (ms = 200) => page.waitForTimeout(ms)
  const doc = () => ev(() => offidia.doc())
  const pg = async (id) => (await doc()).pages.find((p) => p.id === id)
  const goTo = async (id) => { await ev((i) => { location.hash = '#p/' + i }, id); await w(300) }
  try {
    ok(await ev((d) => offidia.loadDoc(JSON.stringify(d)), DOC), 'loadDoc')
    await ev(() => offidia.setMode('edit')); await w()
    await goTo('home')
    // ---- Sanitizing: date chips, equations, bad dates inside comment marks
    let home = await pg('home')
    const p1 = home.blocks.find((b) => b.id === 'p1').html
    ok(p1.includes('<span data-comment="cmD">note <time data-date="' + NEXT + '" data-remind="1d">') && !p1.includes('onclick') && !p1.includes('junk') && p1.includes('<span data-tex="a^2">a^2</span>') && !p1.includes('data-date="bad"') && p1.endsWith('bad'), 'cleanTree: time chip inside comment mark, tex kept, bad date unwrapped', p1)
    const cell = home.blocks.find((b) => b.id === 'tb').rows[1][0]
    ok(cell.includes(`<time data-date="${YEST}" data-remind="0">`), 'time chip kept in table cell', cell)
    const dec = await ev(() => ({ cell: !!document.querySelector('[data-edit="tb:c:1:0"] time.date-chip.due'), cellTxt: document.querySelector('[data-edit="tb:c:1:0"] time').textContent, p1: document.querySelector('[data-edit="p1"] time').classList.contains('remind'), math: !!document.querySelector('[data-edit="p1"] .imath math'), cap: !!document.querySelector('.blk[data-id="cd"] .code-cap time.date-chip') }))
    ok(dec.cell && dec.cellTxt === 'Yesterday' && dec.p1 && dec.math && dec.cap, 'decorate: chip in table cell (relative label, due), in comment mark, in code caption; math still drawn', dec)
    // ---- Reminder collection: captions on blocks inside table cells · columns · DB row pages (row templates excluded)
    const rm = await J(`collectReminders().map((r) => [r.pageId, r.blockId])`)
    ok(rm.some((r) => r[1] === 'tb') && rm.some((r) => r[1] === 'cd') && rm.some((r) => r[0] === 'r1') && rm.some((r) => r[1] === 'p1') && !rm.some((r) => r[0] === 'tpr'), 'reminders: table cell, code caption in a column, DB row page; row template excluded', rm)
    await E('checkReminders()'); await w(200)
    const ui1 = await ev(() => ({ banner: !document.querySelector('.remind-banner').hidden, btn: !document.querySelector('.remind-btn').hidden, count: (document.querySelector('.remind-count') || {}).textContent }))
    ok(ui1.banner && ui1.btn && ui1.count === '3', 'reminder banner + sidebar count (3 due)', ui1)
    await E(`gotoReminder(collectReminders().find((r) => r.pageId === 'r1'))`); await w(400)
    ok(await E('S.pageId') === 'r1', 'gotoReminder opens the DB row page')
    await goTo('home')
    // ---- Inside a table cell: auto-replace · :emoji · date chips · page mentions
    await page.click('[data-edit="tb:c:1:1"]'); await page.keyboard.type('a -> b :smile: '); await w(200)
    let c11 = (await pg('home')).blocks.find((b) => b.id === 'tb').rows[1][1]
    ok(c11.includes('a → b') && c11.includes('😄') && !c11.includes(':smile:'), 'table cell: auto text (->) and :emoji:', c11)
    await page.keyboard.type('@Tomorrow'); await w(400)
    const menu1 = await ev(() => (document.querySelector('.menu') || {}).innerText || '')
    await page.keyboard.press('Enter'); await w(300)
    c11 = (await pg('home')).blocks.find((b) => b.id === 'tb').rows[1][1]
    ok(menu1.includes('Date') && /<time data-date="\d{4}-\d\d-\d\d">/.test(c11) && !c11.includes('@Tomorrow'), 'table cell: @Tomorrow inserts a date chip', [menu1.slice(0, 80), c11])
    await page.keyboard.type('@differ'); await w(400); await page.keyboard.press('Enter'); await w(300)
    c11 = (await pg('home')).blocks.find((b) => b.id === 'tb').rows[1][1]
    ok(c11.includes('data-page="other"'), 'table cell: @page mention', c11)
    // Click a cell's chip to set a reminder
    await page.click('[data-edit="tb:c:1:1"] time'); await w(300)
    const pop1 = await ev(() => !!document.querySelector('.datepop'))
    if (pop1) { await page.selectOption('.datepop select', '1d'); await w(300) }
    c11 = (await pg('home')).blocks.find((b) => b.id === 'tb').rows[1][1]
    await page.keyboard.press('Escape'); await w(200)
    ok(pop1 && c11.includes('data-remind="1d"'), 'table cell: chip popover sets a reminder', [pop1, c11])
    // ---- Does not fire inside equations · code
    await page.click('[data-edit="pm"]'); await page.keyboard.type('$$a->b :x: --$$ '); await w(300)
    let pm = (await pg('home')).blocks.find((b) => b.id === 'pm').html
    ok(pm.includes('data-tex="a-&gt;b :x: --"') && !pm.includes('→') && !pm.includes('—'), 'typing inline math: no auto text / emoji inside $…$', pm)
    await page.keyboard.type('c -> d'); await w(200)
    pm = (await pg('home')).blocks.find((b) => b.id === 'pm').html
    ok(pm.includes('c → d'), 'auto text still works after the math', pm)
    // Inside the TeX edit popover
    await page.click('[data-edit="pm"] .imath'); await w(300)
    const tp = await ev(() => !!document.querySelector('.texpop textarea'))
    if (tp) { await page.fill('.texpop textarea', ''); await page.type('.texpop textarea', 'x -> y :smile: @'); await w(300) }
    const tpv = await ev(() => ({ v: (document.querySelector('.texpop textarea') || {}).value, menu: !!document.querySelector('.menu') }))
    await page.keyboard.press('Enter'); await w(300)
    pm = (await pg('home')).blocks.find((b) => b.id === 'pm').html
    ok(tp && tpv.v === 'x -> y :smile: @' && !tpv.menu && pm.includes('data-tex="x -&gt; y :smile: @"'), 'TeX popover: no auto text / emoji / mention menu', [tpv, pm])
    // Block-equation popover too
    // ---- Image size·alignment / code captions·line breaks: inside column · toggle heading · synced blocks
    const nest = await ev(() => { const f = (id) => { const r = document.querySelector(`.blk[data-id="${id}"]`); if (!r) return null; const fr = r.querySelector('.img-frame'); return { w: fr ? fr.style.width : '', al: r.dataset.ialign || '', rs: r.querySelectorAll('.img-rs').length, tools: !!r.querySelector('.img-tools') } }
      const c = (id) => { const r = document.querySelector(`.blk[data-id="${id}"]`); return r ? { wrap: r.classList.contains('wrap'), cap: (r.querySelector('.code-cap') || {}).textContent || '', tools: !!r.querySelector('.code-tools') } : null }
      return { img: f('img'), himg: f('himg'), simg: f('simg'), simg2: f('simg@s2'), cd: c('cd'), hcd: c('hcd'), scd: c('scd'), scd2: c('scd@s2'), inCol: !!document.querySelector('.blk[data-id="cs"] .col .blk[data-id="img"]'), colW: document.querySelector('.blk[data-id="cs"] .col').getBoundingClientRect().width, imgW: document.querySelector('.blk[data-id="img"] .img-frame').getBoundingClientRect().width } })
    ok(nest.inCol && nest.img.w === '120px' && nest.img.al === 'center' && nest.img.rs === 2 && nest.himg.w === '90px' && nest.himg.al === 'right' && nest.simg.w === '100px' && nest.simg2 && nest.simg2.w === '100px' && nest.imgW <= nest.colW, 'image width/align inside column, toggle heading, synced (+copy)', nest)
    ok(nest.cd.wrap && nest.cd.cap.includes('code cap') && nest.cd.tools && nest.hcd.cap === 'in toggle' && nest.scd.cap === 'sync cap' && nest.scd2 && nest.scd2.cap === 'sync cap', 'code wrap/caption inside column, toggle heading, synced (+copy)', nest)
    await E(`setImageAlign('img', 'right')`); await E(`toggleCodeWrap('cd')`); await w(300)
    home = await pg('home')
    ok(home.blocks.find((b) => b.id === 'img').align === 'right' && !home.blocks.find((b) => b.id === 'cd').wrap && await ev(() => document.querySelector('.blk[data-id="img"]').dataset.ialign === 'right' && !document.querySelector('.blk[data-id="cd"]').classList.contains('wrap') && document.querySelectorAll('.blk[data-id="cs"] > .cols > .col').length === 2), 'align/wrap commands on blocks nested in columns (columns intact)')
    // Editing a synced original's code caption also changes the copy
    await page.click('[data-edit="scd:caption"]'); await page.keyboard.press('End'); await page.keyboard.type('!'); await w(900)
    ok(await ev(() => (document.querySelector('.blk[data-id="scd@s2"] .code-cap') || {}).textContent) === 'sync cap!', 'synced: code caption edit repaints the copy')
    await E(`(() => { const b = blockById('simg'); commit(() => { b.width = 150; b.align = 'center' }) })()`); await w(400)
    ok(await ev(() => { const r = document.querySelector('.blk[data-id="simg@s2"]'); return r && r.querySelector('.img-frame').style.width === '150px' && r.dataset.ialign === 'center' }), 'synced: image width/align reaches the copy')
    // Date chips · auto-replace inside code captions too
    await page.click('[data-edit="hcd:caption"]'); await page.keyboard.press('End'); await page.keyboard.type(' -> ok'); await w(300)
    ok((await pg('home')).blocks.find((b) => b.id === 'hcd').caption.includes('in toggle'), 'code caption editable inside toggle heading', (await pg('home')).blocks.find((b) => b.id === 'hcd'))
    // Changing block type tidies wrap/width/align and toggles together
    ok(await E(`(() => { const a = { id: 'q', type: 'code', text: 't', wrap: true, caption: 'c' }; convertBlock(a, 'p'); const i = { id: 'q2', type: 'image', src: 'x', width: 100, align: 'center' }; convertBlock(i, 'p'); const hh = { id: 'q3', type: 'h1', html: 'a', toggle: true, open: true }; convertBlock(hh, 'h2'); return !('wrap' in a) && !('caption' in a) && !('width' in i) && !('align' in i) && hh.toggle === true })()`), 'convertBlock drops wrap/width/align, keeps toggle between headings')
    // ---- Mentions in captions: backlinks · import id remapping
    ok((await E(`backlinksOf('other').map((p) => p.id).join()`)).includes('home'), 'backlinks see mentions in image/code captions')
    const imp = await J(`importMergeDoc(normalizeDoc({ format: 'offidia/notes', version: 1, pages: [{ id: 'home', title: 'Overlap', parent: null, blocks: [{ id: 'cd', type: 'code', text: 'x', wrap: true, caption: '<a href="#p/home" data-page="home">me</a> <time data-date="2026-12-25" data-remind="1d">x</time>' }, { id: 'img', type: 'image', src: '${SVG}', width: 77, align: 'right', caption: '<a href="#p/home/b/cd" data-page="home" data-block="cd">b</a>' }, { id: 'tb', type: 'table', rows: [['<time data-date="2026-12-25">x</time>']] }] }] }), null)`)
    const ib = imp[0].blocks
    ok(ib[0].wrap === true && ib[0].caption.includes(`data-page="${imp[0].id}"`) && ib[0].caption.includes('data-remind="1d"') && ib[1].width === 77 && ib[1].align === 'right' && ib[1].caption.includes(`/b/${ib[0].id}"`) && ib[2].rows[0][0].includes('data-date="2026-12-25"'), 'importMergeDoc: captions remapped; wrap/width/align/date chips kept', ib)
    // ---- Export
    const xh = await E(`exportBlocksHtml(curPage().blocks, { images: true, link: () => null, page: curPage() })`)
    ok(/<td[^>]*>cell due <time data-date="[\d-]+" data-remind="0">[A-Z][a-z]{2} \d+, \d{4}/.test(xh) && xh.includes('width="120"') && xh.includes('data-align="right"') && xh.includes('class="code-cap"') && xh.includes('class="column-list"') && !xh.includes('undefined') && !xh.includes('contenteditable'), 'exportBlocksHtml: date chip in table cell (absolute date), image width/align, code caption, inside columns', xh.slice(0, 1800))
    const md = await E(`blocksToMarkdown(curPage().blocks)`)
    ok(/cell due [A-Z][a-z]{2} \d+, \d{4}/.test(md) && md.includes('code cap') && md.includes('```javascript') && !md.includes('<time') && !md.includes('undefined'), 'blocksToMarkdown: date chip as text (also in table), code caption', md.slice(0, 900))
    const ht = await E(`blocksToHtml(curPage().blocks)`)
    const back = await J(`htmlToBlocks(${JSON.stringify('')} + blocksToHtml([blockById('img')])).map((b) => [b.type, b.width, b.align])`)
    ok(ht.includes('<time data-date=') && back[0][0] === 'image' && back[0][1] === 120 && back[0][2] === 'right', 'clipboard html roundtrip keeps image width/align; date chips survive', back)
    ok((await E(`blockPlain(blockById('cd'))`)).includes('code cap'), 'blockPlain(search) includes code caption')
    // ---- Slash: sections + colors
    await page.click('[data-edit="pz"]'); await w(500); await page.keyboard.type('/'); await w(300)
    const sl = await ev(() => (document.querySelector('.menu') || {}).innerText || '')
    const order = ['Basic blocks', 'Media', 'Advanced blocks', 'Database', 'Color'].map((x) => sl.indexOf('\n' + x) >= 0 ? sl.indexOf('\n' + x) : sl.indexOf(x))
    ok(order.every((x, i) => x >= 0 && (i === 0 || x > order[i - 1])) && sl.includes('Red background') && sl.includes('Block equation') && sl.includes('Web bookmark'), 'slash menu: sections in order with color last', [order, sl.slice(-200)])
    await page.keyboard.type('Red'); await w(300)
    const sl2 = await ev(() => (document.querySelector('.menu') || {}).innerText || '')
    await page.keyboard.press('Enter'); await w(300)
    ok(sl2.slice(0, 12).includes('Red') && (await pg('home')).blocks.find((b) => b.id === 'pz').color === 'red', '/Red colors the block', [sl2.slice(0, 60), (await pg('home')).blocks.find((b) => b.id === 'pz')])
    await page.keyboard.press('Control+z'); await w(200)
    // Shortcut help
    await page.keyboard.press('Control+Shift+/'); await w(300)
    ok(await ev(() => { const t = (document.querySelector('.keys') || {}).textContent || ''; return t.includes('Auto-replace') && t.includes('Ctrl+Shift+E') && t.includes(':smile:') }), 'shortcut help lists both sides')
    await page.keyboard.press('Escape'); await w(200)
    // ---- Does not fire in the DB cell editor · row titles
    await page.click('.db[data-db="db1"] .db-tr[data-row="r1"] .db-td[data-prop="tx"]'); await w(200)
    await page.keyboard.type(' -> :smile: @Today --'); await w(300)
    const dbMenu = await ev(() => !!document.querySelector('.menu'))
    await page.keyboard.press('Enter'); await w(300)
    ok(!dbMenu && (await pg('r1')).props.tx.endsWith('-> :smile: @Today --'), 'DB text cell editor: no auto text / emoji / date menu', [(await pg('r1')).props, dbMenu])
    await goTo('r1'); await page.click('[data-edit="title"]'); await page.keyboard.press('End'); await page.keyboard.type(' -> :smile:'); await w(300)
    ok((await pg('r1')).title === 'Row1 -> :smile:', 'row page title: no auto text / emoji', (await pg('r1')).title)
    // Works in the side peek's body
    await goTo('home')
    await page.hover('.db[data-db="db1"] .db-tr[data-row="r1"] .db-td.title'); await page.click('.db[data-db="db1"] .db-tr[data-row="r1"] .db-open'); await w(400)
    await page.click('.peek [data-edit="rb"]'); await page.keyboard.press('End'); await page.keyboard.type(' => ok'); await w(300)
    ok((await pg('r1')).blocks[0].html.includes('⇒ ok') && await ev(() => !!document.querySelector('.peek [data-edit="rb"] time.date-chip')), 'peek: auto text works, chip decorated')
    await E('closePeek()'); await w(300)
    // ---- Locked pages · view mode
    await goTo('lockp')
    await page.click('[data-edit="lp"] time'); await w(200)
    const lk = await ev(() => ({ pop: !!document.querySelector('.datepop'), rs: document.querySelectorAll('.img-rs').length, cap: !!document.querySelector('.blk[data-id="lcd"] .code-cap'), copy: !!document.querySelector('.blk[data-id="lcd"] .code-tools button'), capBtn: document.querySelectorAll('.blk[data-id="lcd"] .code-tools button').length }))
    await E(`setImageAlign('limg', 'center')`); await E(`toggleCodeWrap('lcd')`)
    const lp = await pg('lockp')
    ok(!lk.pop && lk.rs === 0 && lk.cap && lk.copy && lk.capBtn === 1 && !lp.blocks[1].align && !lp.blocks[2].wrap, 'locked page: chip not editable, no image resize, code copy only, commands guarded', [lk, lp.blocks])
    ok(await ev(() => { const a = offidia.serialize(); const before = JSON.stringify(offidia.doc().pages); offidia.loadDoc(a); return before === JSON.stringify(offidia.doc().pages) }), 'serialize → loadDoc roundtrip identical')
  } catch (e) { H.bump(); console.log('EXC ' + (e.stack || e.message).slice(0, 700)) }
  ok(errs.length === 0, 'no console errors', errs.slice(0, 6))
  console.log(H.fails() ? `FAILS ${H.fails()}` : 'ALL OK')
  await br.close(); process.exit(0)
})()
