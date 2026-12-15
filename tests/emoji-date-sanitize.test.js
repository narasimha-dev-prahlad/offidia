// :emoji, @dates · reminders, normalization · sanitizing (inline-equation spans kept), HTML import re-reading, side peek
const H = require('./lib/harness'), { chromium, ok } = H
H.prep({'test.html':'empty'})
const fs = require('fs'), path = require('path'), os = require('os')
const pad = (n) => String(n).padStart(2, '0')
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const now = new Date(), today = ymd(now), tomorrow = ymd(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)), yest = ymd(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1))
const SVG = 'data:image/svg+xml;base64,' + Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="600" height="300"><rect width="600" height="300" fill="#4a90d9"/></svg>').toString('base64')
const V = (id, type, extra = {}) => ({ id, name: id, type, sorts: [], filters: [], hidden: [], widths: {}, ...extra })
const DOC = { format: 'offidia/notes', version: 1, docId: 'test-w03b-2', title: 'T', home: 'pA', pages: [
  { id: 'pA', title: 'Alpha', icon: '', parent: null, blocks: [
    { id: 'b1', type: 'p', html: '' },
    { id: 'b2', type: 'p', html: '' },
    { id: 'b3', type: 'p', html: `due <time data-date="${yest}" data-remind="0" onclick="x()" class="zz">junk</time> <span data-tex="x^2">x^2</span> <time data-date="2026-13-45">bad</time>` },
    { id: 'c1', type: 'code', lang: 'js', text: 'a', wrap: 1, caption: 'cc <i>x</i><script>1</script>' },
    { id: 'i1', type: 'image', src: SVG, caption: 'pic', width: 240.4, align: 'center' },
    { id: 'i2', type: 'image', src: SVG, caption: '', width: 5, align: 'bogus' },
    { id: 'bd', type: 'database', db: 'db1' },
  ] },
  { id: 'pL', title: 'Locked', parent: null, locked: true, blocks: [{ id: 'l1', type: 'p', html: `locked <time data-date="2026-12-25">x</time>` }, { id: 'lc', type: 'code', text: 'zz', lang: '' }, { id: 'li', type: 'image', src: SVG, caption: '' }] },
  { id: 'db1', title: 'DB', parent: 'pA', blocks: [], db: { props: [{ id: 'title', name: 'Name', type: 'title' }], views: [V('v1', 'table')] } },
  { id: 'r1', title: 'A row', parent: 'db1', props: {}, blocks: [{ id: 'rb1', type: 'p', html: '' }, { id: 'rb2', type: 'image', src: SVG, caption: '' }, { id: 'rb3', type: 'code', text: 'peekcode', lang: '' }] },
] }
;(async () => {   const br = await chromium.launch()
  const ctx = await br.newContext({ viewport: { width: 1400, height: 900 } })
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {})
  await ctx.addInitScript(() => { delete window.showOpenFilePicker; try { delete Window.prototype.showOpenFilePicker } catch {} })
  const page = await ctx.newPage(); page.setDefaultTimeout(5000)
  const errs = []
  page.on('pageerror', (e) => errs.push('pageerror: ' + e.message))
  page.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text()) })
  await page.goto('file:///' + path.join(H.dir, 'test.html').replace(/\\/g, '/'))
  const ev = (f, a) => page.evaluate(f, a)
  const w = (ms) => page.waitForTimeout(ms)
  const pg = async (id) => (await ev(() => offidia.doc())).pages.find((p) => p.id === id)
  const blk = async (id, p = 'pA') => (await pg(p)).blocks.find((b) => b.id === id)
  const typeIn = async (id, text) => { await page.click(`[data-edit="${id}"]`); await w(150); await page.keyboard.press('End'); await page.keyboard.type(text); await w(150) }
  try {
  ok(await ev((d) => offidia.loadDoc(JSON.stringify(d)), DOC), 'loadDoc')
  // Normalization · sanitizing
  let b = await blk('b3')
  ok(b.html === `due <time data-date="${yest}" data-remind="0">${yest.replace(/^(\d+)-(\d+)-(\d+)$/, (m, y, mo, d) => new Date(+y, +mo - 1, +d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }))}</time> <span data-tex="x^2">x^2</span> bad`, 'sanitize date chip (inline math kept)', b.html)
  b = await blk('c1'); ok(b.wrap === true && b.caption === 'cc <i>x</i>', 'normalize code', b)
  b = await blk('i1'); ok(b.width === 240 && b.align === 'center', 'normalize image', b)
  b = await blk('i2'); ok(!('width' in b) && !('align' in b), 'normalize image bad values', b)
  // View-mode display
  let r = await ev(() => { const t = document.querySelector('.blk[data-id=b3] time'); return [t.textContent, t.className, t.title] })
  ok(r[0] === 'Yesterday' && r[1].includes('remind') && r[1].includes('due'), 'chip relative label + due', r)
  await w(900)
  ok(await ev(() => !document.querySelector('.remind-banner').hidden && document.querySelector('.remind-banner').textContent.includes('Yesterday') && !document.querySelector('.remind-btn').hidden && document.querySelector('.remind-btn').textContent.includes('1')), 'due reminder: banner + sidebar', await ev(() => document.querySelector('.remind-banner').outerHTML.slice(0, 300)))
  ok(await ev(() => !!document.querySelector('.tnode.has-remind')), 'tree dot')
  await page.click('.blk[data-id=b3] time'); await w(100)
  ok(!(await page.$('.datepop')), 'view mode: chip click does nothing')
  await ev(() => offidia.setMode('edit')); await w(200)
  // ---- @ mention menu
  await typeIn('b1', '@')
  r = await ev(() => document.querySelector('.menu').textContent)
  ok(r.includes('Today') && r.includes('Tomorrow') && r.includes('Yesterday') && r.includes('Link to note'), '@ menu has pages + dates', r)
  const initialMention = await ev(() => [...document.querySelectorAll('.menu .sec, .menu .item.active')].map((el) => el.textContent.trim()))
  ok(initialMention[0] === 'Date' && initialMention[1].startsWith('Today') && initialMention[2] === 'Link to note', '@ menu puts dates and the default Today choice before page links', initialMention)
  await page.keyboard.type('Today'); await w(120)
  r = await ev(() => { const a = document.querySelector('.menu .item.active'); return (a.querySelector('.ic svg') ? a.querySelector('.ic svg').dataset.icon + ':' : '') + a.querySelector('.lb').textContent }); ok(r.startsWith('calendar:Today'), '@Today date first', r)
  await page.keyboard.press('Enter'); await w(150)
  b = await blk('b1'); ok(b.html.startsWith(`<time data-date="${today}">`) && b.html.endsWith('</time> '), '@Today → chip', b.html)
  ok(await ev(() => { const t = document.querySelector('.blk[data-id=b1] time'); return t.textContent === 'Today' && t.contentEditable === 'false' }), 'chip shows Today')
  await page.keyboard.type('and @Tomorrow'); await w(120); await page.keyboard.press('Enter'); await w(120)
  await page.keyboard.type('@Yesterday'); await w(120); await page.keyboard.press('Enter'); await w(120)
  await page.keyboard.type('@2026-12-25'); await w(150)
  r = await ev(() => document.querySelector('.menu') ? document.querySelector('.menu .item.active').textContent : null); ok(r && r.includes('Dec 25, 2026'), '@2026-12-25 item', r)
  await page.keyboard.press('Enter'); await w(120)
  await page.keyboard.type('@12\uC6D4 31\uC77C 15:30'); await w(150); await page.keyboard.press('Enter'); await w(120)
  b = await blk('b1')
  ok(b.html.includes(`data-date="${tomorrow}"`) && b.html.includes(`data-date="${yest}"`) && b.html.includes('data-date="2026-12-25"') && b.html.includes(`data-date="${now.getFullYear()}-12-31T15:30"`), 'more chips', b.html)
  r = await ev(() => [...document.querySelectorAll('.blk[data-id=b1] time')].map((t) => t.textContent)); ok(r[1] === 'Tomorrow' && r[2] === 'Yesterday' && /Dec 25/.test(r[3]) && /Dec 31 3:30 PM/.test(r[4]), 'labels', r)
  // An email-like @ stays as-is
  await typeIn('b2', 'mail a@b.com @zzzqqqxxx done'); 
  ok((await blk('b2')).html === 'mail a@b.com @zzzqqqxxx done', 'plain @ untouched', (await blk('b2')).html)
  // ---- Chip popover
  await page.click('.blk[data-id=b1] time[data-date="2026-12-25"]'); await w(150)
  ok(!!(await page.$('.datepop .dc-grid')), 'chip click opens calendar')
  ok(await ev(() => document.querySelector('.datepop .dc-day.on').textContent) === '25', 'selected day')
  await page.click('.datepop .dc-day:not(.out):text-is("24")'); await w(150)
  ok((await blk('b1')).html.includes('data-date="2026-12-24"') && !!(await page.$('.datepop')), 'pick day changes date, pop stays')
  await page.keyboard.press('Control+z'); await w(150)
  ok((await blk('b1')).html.includes('data-date="2026-12-25"'), 'undo date change')
  // Pressing a chip again while its popover is open only closes it (no repeat of the expand motion on reopening) → press once more to open
  await page.click('.blk[data-id=b1] time[data-date="2026-12-25"]'); await w(150)
  ok(!(await page.$('.datepop')), 'chip click on open pop closes it')
  await page.click('.blk[data-id=b1] time[data-date="2026-12-25"]'); await w(150)
  ok(!!(await page.$('.datepop .dc-grid')), 'next chip click opens it again')
  await page.click('.datepop input[type=checkbox]'); await w(150)
  ok((await blk('b1')).html.includes('data-date="2026-12-25T09:00"'), 'time on')
  await page.fill('.datepop .dc-time', '14:05'); await page.dispatchEvent('.datepop .dc-time', 'change'); await w(150)
  ok((await blk('b1')).html.includes('data-date="2026-12-25T14:05"'), 'time change', (await blk('b1')).html)
  await page.selectOption('.datepop select', '1d'); await w(150)
  ok((await blk('b1')).html.includes('data-date="2026-12-25T14:05" data-remind="1d"'), 'remind set', (await blk('b1')).html)
  ok(await ev(() => document.querySelector('.blk[data-id=b1] time[data-remind]').classList.contains('remind')), 'chip remind class')
  await page.click('.datepop .dc-head .pb:last-child'); await w(100)
  ok(await ev(() => document.querySelector('.datepop .dc-head span').textContent) === 'January 2027', 'month nav')
  await page.keyboard.press('Escape'); await w(100)
  ok(!(await page.$('.datepop')), 'Esc closes pop')
  // A same-day reminder on today's chip → overdue if past 9 o'clock
  await page.click(`.blk[data-id=b1] time[data-date="${yest}"]`); await w(150)
  await page.selectOption('.datepop select', '0'); await w(900)
  r = await ev(() => document.querySelector('.remind-btn').textContent); ok(/2/.test(r), 'second due reminder counted', r)
  await page.keyboard.press('Escape'); await w(50)
  await page.click('.remind-btn'); await w(120)
  r = await ev(() => document.querySelector('.menu').textContent); ok(r.includes('Due') && r.includes('Upcoming') && r.includes('Mark all as seen'), 'reminder list', r)
  await page.keyboard.press('Escape'); await w(50)
  await page.click('.remind-banner button.primary'); await w(200)
  ok(await ev(() => document.querySelector('.remind-banner').hidden && !document.querySelector('.tnode.has-remind') && !document.querySelector('.remind-btn').hidden), 'ack hides banner, keeps sidebar entry (upcoming)')
  // Delete
  await page.click(`.blk[data-id=b1] time[data-date="${tomorrow}"]`); await w(150)
  await page.click('.datepop .pb.danger'); await w(150)
  ok(!(await blk('b1')).html.includes(tomorrow) && !(await page.$('.datepop')), 'delete chip')
  // Coexists with inline comment marks: mark text containing a chip
  r = await ev(() => { const d = document.createElement('div'); return 0 })
  // Export
  r = await ev(async () => { const f = await offidia.exportFiles({ format: 'md', scope: 'page' }); return typeof f[0].data === 'string' ? f[0].data : new TextDecoder().decode(f[0].data) })
  ok(r.includes('Dec 25, 2026 14:05') && !r.includes('<time') && r.includes('cc *x*'), 'md export: date text + code caption', r.slice(0, 500))
  r = await ev(async () => { const f = await offidia.exportFiles({ format: 'html', scope: 'page', images: true }); return typeof f[0].data === 'string' ? f[0].data : new TextDecoder().decode(f[0].data) })
  ok(/<time data-date="2026-12-25T14:05"[^>]*>Dec 25, 2026 14:05<\/time>/.test(r), 'html export: date', (r.match(/<time[^>]*>[^<]*<\/time>/g) || []).slice(0, 3))
  ok(/<figure style="text-align:center"><img src="data:[^"]+" alt="pic" width="240" data-align="center" style="display:block;width:240px;max-width:100%;height:auto;margin-left:auto;margin-right:auto;">/.test(r), 'html export: image width+align', (r.match(/<figure[^>]*><img (?:(?!src)[^>])*/g) || []).slice(0, 2).concat((r.match(/alt="pic"[^>]*>/) || [])))
  ok(r.includes('style="white-space:pre-wrap"') && r.includes('<p class="code-cap"><small>cc <i>x</i></small></p>'), 'html export: code wrap + caption')
  // HTML import: re-reading width · alignment
  r = await ev(async (html) => { const pr = offidia.importFiles([new File([html], 're.html', { type: 'text/html' })]); const tm = setInterval(() => { const b = [...document.querySelectorAll('.modal .acts button')].find((x) => /OK|Import/.test(x.textContent)); if (b) b.click() }, 100); const res = await Promise.race([pr, new Promise((r) => setTimeout(r, 4000))]); clearInterval(tm); const d = offidia.doc(); const p = d.pages[d.pages.length - 1]; return d.pages.flatMap((q) => q.blocks).filter((x) => x.type === 'image' && x.caption === 'pic').map((x) => [x.width, x.align]) }, r)
  ok(r.length === 2 && r[1][0] === 240 && r[1][1] === 'center', 'html import restores width+align', r)
  await page.keyboard.press('Control+z'); await w(200); await ev(() => { location.hash = '#p/pA' }); await w(200)
  // Search: date text and code captions
  await page.keyboard.press('Control+p'); await page.keyboard.type('Dec 25'); await w(150)
  r = await ev(() => [...document.querySelectorAll('.search .res')].map((e) => e.textContent)); ok(r.some((x) => x.includes('Dec 25')), 'search finds date text', r)
  await page.keyboard.press('Escape'); await w(80)
  // Duplicate · turn
  await page.click('[data-edit="c1"]'); await page.keyboard.press('Control+d'); await w(150)
  r = (await pg('pA')).blocks.filter((x) => x.type === 'code'); ok(r.length === 2 && r[1].wrap === true && r[1].caption === 'cc <i>x</i>', 'duplicate keeps wrap/caption', r)
  await page.keyboard.press('Control+Alt+0'); await w(150)
  r = (await pg('pA')).blocks.filter((x) => x.type === 'code'); 
  const conv = (await pg('pA')).blocks.find((x) => x.html === 'a'); ok(r.length === 1 && conv && !('wrap' in conv) && !('caption' in conv), 'convert drops code props', conv)
  // Code item in the Ctrl+/ block command
  await page.click('[data-edit="c1"]'); await page.keyboard.press('Control+/'); await w(150); await page.keyboard.type('wrap'); await w(120)
  r = await ev(() => document.querySelector('.menu') ? document.querySelector('.menu').textContent : ''); ok(r.includes('Turn off wrap'), 'block cmd has wrap', r)
  await page.keyboard.press('Enter'); await w(150); ok(!(await blk('c1')).wrap, 'block cmd toggles wrap')
  // ---- Locked page
  await ev(() => { location.hash = '#p/pL' }); await w(250)
  await page.click('.blk[data-id=l1] time'); await w(120)
  ok(!(await page.$('.datepop')), 'locked: chip click no pop')
  ok(await ev(() => [...document.querySelectorAll('.blk[data-id=lc] .code-tools button')].map((x) => x.textContent).join('|') === 'Copy' && !document.querySelector('.blk[data-id=li] .img-rs') && document.querySelectorAll('.blk[data-id=li] .img-tools button').length === 2), 'locked: read-only tools')
  await page.click('.blk[data-id=li] img'); await w(120); ok(!!(await page.$('.lightbox')), 'locked: lightbox works'); await page.keyboard.press('Escape'); await w(80)
  // ---- Side peek (peek)
  await ev(() => { location.hash = '#p/pA' }); await w(250)
  await page.hover('.db[data-db="db1"] .db-tr[data-row="r1"] .db-td.title'); await page.click('.db[data-db="db1"] .db-tr[data-row="r1"] .db-open'); await w(300)
  ok(!!(await page.$('.peek')), 'peek open', r)
  await typeIn('rb1', 'p -> q :smile: @Tomorrow'); await page.keyboard.press('Enter'); await w(150)
  b = await blk('rb1', 'r1'); ok(b.html.startsWith('p → q 😄 <time data-date="' + tomorrow + '">') && !!(await page.$('.peek')), 'peek: auto text, emoji, date chip', b.html)
  await page.click('.peek .blk[data-id=rb1] time'); await w(150)
  ok(!!(await page.$('.datepop')), 'peek: chip pop'); await page.selectOption('.datepop select', '1d'); await w(150)
  ok((await blk('rb1', 'r1')).html.includes('data-remind="1d"') && !!(await page.$('.peek')), 'peek: remind set, window kept')
  await page.keyboard.press('Escape'); await w(100); ok(!(await page.$('.datepop')) && !!(await page.$('.peek')), 'peek: Esc closes pop only')
  await page.keyboard.type(' /Yellow'); await w(150); await page.keyboard.press('Enter'); await w(150)
  ok((await blk('rb1', 'r1')).color === 'yellow', 'peek: slash color', await blk('rb1', 'r1'))
  await page.hover('.peek .blk[data-id=rb2] img'); await w(250)
  await page.click('.peek .blk[data-id=rb2] .img-tools button[title="Align center"]'); await w(150)
  ok((await blk('rb2', 'r1')).align === 'center' && !!(await page.$('.peek')), 'peek: image align')
  await page.hover('.peek .blk[data-id=rb2] img'); await w(250)
  await page.click('.peek .blk[data-id=rb2] .img-tools button[title="View full screen"]'); await w(150)
  ok(!!(await page.$('.lightbox')), 'peek: lightbox'); await page.keyboard.press('Escape'); await w(100)
  ok(!(await page.$('.lightbox')) && !!(await page.$('.peek')), 'peek: Esc closes lightbox only')
  await page.hover('.peek .blk[data-id=rb3] .body'); await w(200)
  await page.click('.peek .blk[data-id=rb3] .code-tools button:has-text("Wrap")'); await w(150)
  ok((await blk('rb3', 'r1')).wrap === true && !!(await page.$('.peek')), 'peek: code wrap')
  await page.screenshot({ path: path.join(H.dir, 'shot-peek.png') })
  } catch (e) { H.bump(); console.log('EXC ' + e.stack) }
  ok(!errs.length, 'no console errors', errs)
  await br.close()
  console.log(H.fails() ? 'FAILS ' + H.fails() : 'ALL OK'); process.exit(H.fails() ? 1 : 0)
})()
