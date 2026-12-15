// Media blocks: bookmark · embed · audio · video · file · PDF (URL conversion, file embedding, sanitization, save round-trip)
const H = require('./lib/harness'), { chromium, ok } = H
const fs = require('fs'), path = require('path')
const SRC = H.TARGET, DIR = H.tmp('test')
fs.mkdirSync(DIR, { recursive: true })
;(async () => {
  fs.copyFileSync(SRC, path.join(DIR, 'offidia.html'))
  // Test files
  const wav = (sec) => { const n = 8000 * sec, b = Buffer.alloc(44 + n); b.write('RIFF', 0); b.writeUInt32LE(36 + n, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(8000, 24); b.writeUInt32LE(8000, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34); b.write('data', 36); b.writeUInt32LE(n, 40); for (let i = 0; i < n; i++) b[44 + i] = 128 + Math.round(60 * Math.sin(i / 5)); return b }
  fs.writeFileSync(path.join(DIR, 'small.wav'), wav(2))
  fs.writeFileSync(path.join(DIR, 'big sound.wav'), wav(800)) // 6.4MB
  fs.writeFileSync(path.join(DIR, 'doc.pdf'), '%PDF-1.1\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n')
  fs.writeFileSync(path.join(DIR, 'memo.zip'), Buffer.from('PK\x05\x06' + '\0'.repeat(18), 'binary'))
  const browser = await chromium.launch()
  const ctx = await browser.newContext({ viewport: { width: 1200, height: 900 } })
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message))
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|net::ERR|favicon|CORS|Access to fetch|Refused to (display|frame)|X-Frame-Options|Content Security Policy/i.test(m.text())) errors.push('console: ' + m.text()) })
  await page.addInitScript(() => { delete window.showOpenFilePicker })
  await page.goto('file:///' + path.join(DIR, 'offidia.html').replace(/\\/g, '/'))
  await page.waitForSelector('.blk')
  const mk = (blocks) => ({ format: 'offidia/notes', version: 1, title: 't', home: 'p1', pages: [{ id: 'p1', title: 'Test', icon: '', parent: null, blocks }] })
  const load = (blocks) => page.evaluate((d) => window.offidia.loadDoc(d), mk(blocks))
  const blocks = () => page.evaluate(() => window.offidia.doc().pages[0].blocks)
  await page.evaluate(() => window.offidia.setMode('edit'))
  ok(await page.evaluate(() => window.offidia.status().mode) === 'edit', 'Edit mode')

  // --- Slash → Bookmark ---
  await load([{ id: 'a', type: 'p', html: '' }])
  await page.click('[data-edit="a"]')
  await page.keyboard.type('/Bookmark')
  await page.waitForSelector('.menu .item')
  ok((await page.textContent('.menu')).includes('Web bookmark'), 'Slash menu contains Web bookmark')
  await page.keyboard.press('Enter')
  await page.waitForSelector('.modal input')
  await page.keyboard.type('example.com/some/path')
  await page.keyboard.press('Enter')
  await page.waitForSelector('.bm')
  let bs = await blocks()
  ok(bs[0].type === 'bookmark' && bs[0].url === 'https://example.com/some/path', 'Bookmark block created', bs[0])
  ok((await page.textContent('.bm-title')).length > 0 && (await page.textContent('.bm-url')).includes('example.com'), 'Bookmark card shows even without metadata', await page.textContent('.bm'))
  await page.waitForTimeout(1500)
  console.log('  fetched meta:', JSON.stringify((await blocks())[0]))
  // Editing
  await page.hover('.bm'); await page.click('.md-tools button')
  await page.waitForSelector('.modal .md-form')
  const inputs = await page.$$('.modal .md-form input')
  await inputs[1].fill('My Title'); await page.fill('.modal textarea', 'My Description'); await inputs[2].fill('https://example.com/t.png')
  await page.click('.modal .acts .primary')
  bs = await blocks()
  ok(bs[0].title === 'My Title' && bs[0].desc === 'My Description' && bs[0].thumb === 'https://example.com/t.png', 'Bookmark edited directly', bs[0])
  ok(await page.textContent('.bm-title') === 'My Title', 'Card shows the edited Title')
  await page.keyboard.press('Control+z')
  bs = await blocks()
  ok(bs[0].type === 'bookmark' && bs[0].title !== 'My Title', 'Cancel reverts the edit', bs[0])
  await page.keyboard.press('Control+Shift+z')
  ok((await blocks())[0].title === 'My Title', 'Redo')
  // Caption
  await page.click('.md figcaption'); await page.keyboard.type('Captionis')
  ok((await blocks())[0].caption === 'Captionis', 'Caption entered')

  // --- URL paste menu ---
  const paste = (sel, data) => page.evaluate(([sel, data]) => {
    const el = document.querySelector(sel); el.focus()
    const r = document.createRange(); r.selectNodeContents(el); r.collapse(false); const s = getSelection(); s.removeAllRanges(); s.addRange(r)
    const dt = new DataTransfer(); for (const [k, v] of Object.entries(data)) dt.setData(k, v)
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }))
  }, [sel, data])
  await load([{ id: 'a', type: 'p', html: '' }, { id: 'b', type: 'p', html: 'Previous text ' }])
  await paste('[data-edit="a"]', { 'text/plain': 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=1m5s' })
  await page.waitForSelector('.menu .item')
  const items = await page.$$eval('.menu .item .lb', (els) => els.map((e) => e.firstChild.textContent))
  ok(items.join('|') === 'Keep as link|Create bookmark|Embed', 'URL paste select menu', items)
  bs = await blocks()
  ok(/<a href="https:\/\/www\.youtube\.com\/watch\?v=dQw4w9WgXcQ&amp;t=1m5s">/.test(bs[0].html), 'Pasted URL as link', bs[0].html)
  await page.click('.menu .item:nth-child(3)')
  await page.waitForSelector('.md-frame .md-poster')
  bs = await blocks()
  ok(bs[0].type === 'embed' && bs[0].url.includes('dQw4w9WgXcQ') && bs[0].id === 'a', 'Converted to embed (replaces empty block)', bs[0])
  ok(await page.$eval('.md-poster', (a) => a.href.includes('youtube.com/watch') && a.target === '_blank') && !(await page.$('.md-frame iframe')), 'Local file: YouTube is a thumbnail card (new tab)')
  await paste('[data-edit="b"]', { 'text/plain': 'https://example.org/x', 'text/html': '<meta charset="utf-8"><a href="https://example.org/x">https://example.org/x</a>' })
  await page.waitForSelector('.menu .item')
  await page.click('.menu .item:nth-child(2)')
  await page.waitForSelector('.bm')
  bs = await blocks()
  ok(bs[1].html === 'Previous text ' || bs[1].html === 'Previous text' || bs[1].html === 'Previous text&nbsp;', 'Block with text: only the URL is removed', bs[1].html)
  ok(bs[2].type === 'bookmark' && bs[2].url === 'https://example.org/x', 'Bookmark inserted below the text', bs[2])
  // Keep as link: Enter
  await load([{ id: 'a', type: 'p', html: '' }])
  await paste('[data-edit="a"]', { 'text/plain': 'https://example.org/keep' })
  await page.waitForSelector('.menu .item')
  await page.keyboard.press('Enter')
  bs = await blocks()
  ok(bs.length === 1 && bs[0].type === 'p' && bs[0].html.includes('<a href="https://example.org/keep">'), 'Keep as link', bs)
  ok(!(await page.$('.menu')), 'Menu closed')
  await page.keyboard.type(' back')
  console.log('  typed after link:', (await blocks())[0].html)
  // Multi-line / ordinary text paste stays as is
  await load([{ id: 'a', type: 'p', html: '' }])
  await paste('[data-edit="a"]', { 'text/plain': 'hello https://example.org' })
  ok(!(await page.$('.menu')) && (await blocks())[0].html === 'hello https://example.org', 'Non-URL text keeps the existing action', (await blocks())[0])

  // --- Embed conversion table ---
  const cases = [
    ['https://youtu.be/dQw4w9WgXcQ', 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ'],
    ['https://www.youtube.com/shorts/abcdefghijk', 'https://www.youtube-nocookie.com/embed/abcdefghijk'],
    ['https://www.youtube.com/playlist?list=PL123abc', 'https://www.youtube-nocookie.com/embed/videoseries?list=PL123abc'],
    ['https://vimeo.com/76979871', 'https://player.vimeo.com/video/76979871'],
    ['https://www.figma.com/design/AbC123/My-File?node-id=1-2', 'https://www.figma.com/embed?embed_host=offidia&url=' + encodeURIComponent('https://www.figma.com/design/AbC123/My-File?node-id=1-2')],
    ['https://www.google.com/maps/place/Seoul+Station/@37.5547,126.9707,17z/data=!3m1', 'https://www.google.com/maps?q=Seoul+Station&ll=37.5547%2C126.9707&z=17&output=embed'],
    ['https://www.google.com/maps/@37.5,127.0,12z', 'https://www.google.com/maps?q=37.5%2C127.0&ll=37.5%2C127.0&z=12&output=embed'],
    ['https://www.google.com/maps/embed?pb=!1m18', 'https://www.google.com/maps/embed?pb=!1m18'],
    ['https://codepen.io/someone/pen/AbCdEf', 'https://codepen.io/someone/embed/AbCdEf?default-tab=result'],
    ['https://example.com/page', 'https://example.com/page'],
  ]
  await load(cases.map(([url], i) => ({ id: 'e' + i, type: 'embed', url })).concat([
    { id: 'x1', type: 'embed', url: 'javascript:alert(1)' }, { id: 'x2', type: 'embed', url: 'data:text/html,<script>alert(1)<\/script>' },
    { id: 'x3', type: 'embed', url: 'https://maps.app.goo.gl/abc' }, { id: 'x4', type: 'video', src: 'javascript:alert(1)' }, { id: 'x5', type: 'pdf', src: 'file:///C:/x.pdf' },
    { id: 'x6', type: 'bookmark', url: 'https://ok.example', thumb: 'javascript:1', title: 5 }]))
  await page.waitForTimeout(100)
  const got = await page.evaluate(() => Array.from(document.querySelectorAll('.blk')).map((r) => ({ id: r.dataset.id, src: (r.querySelector('iframe') || { getAttribute: () => null }).getAttribute('src'), card: !!r.querySelector('.md-file'), add: !!r.querySelector('.md-add') })))
  cases.forEach(([url, want], i) => { if (!/youtu/.test(url)) ok(got[i].src === want, 'Embed conversion ' + url, got[i].src) })
  bs = await blocks()
  const by = Object.fromEntries(bs.map((b) => [b.id, b])), gby = Object.fromEntries(got.map((g) => [g.id, g]))
  ok(by.x1.url === '' && by.x2.url === '' && gby.x1.add && !gby.x1.src, 'javascript:/data: embed URLs blocked', [by.x1, by.x2])
  ok(gby.x3.card && !gby.x3.src, 'Short map URL becomes a link card')
  ok(by.x4.src === '' && by.x5.src === '', 'Dangerous schemes in file blocks blocked', [by.x4, by.x5])
  ok(by.x6.thumb === '' && by.x6.title === '', 'Bookmark fields sanitized', by.x6)

  // --- File picker ---
  const pickInto = async (type, file, label) => {
    await load([{ id: 'a', type: 'p', html: '' }])
    await page.click('[data-edit="a"]'); await page.keyboard.type('/' + label)
    await page.waitForSelector('.menu .item'); await page.keyboard.press('Enter')
    await page.waitForSelector('.modal .acts')
    const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('.modal .acts button:nth-child(2)')])
    await fc.setFiles(path.join(DIR, file))
  }
  await pickInto('audio', 'small.wav', 'Audio')
  await page.waitForSelector('.md audio')
  bs = await blocks()
  ok(bs[0].type === 'audio' && bs[0].src.startsWith('asset:file-') && bs[0].name === 'small.wav' && bs[0].size === 16044, 'Audio: file embedded', { ...bs[0] })
  await page.waitForFunction(() => { const a = document.querySelector('.md audio'); return a && a.readyState >= 1 })
  const au = await page.$eval('.md audio', (a) => ({ src: a.src.slice(0, 5), dur: a.duration }))
  ok(au.src === 'blob:' && Math.abs(au.dur - 2) < 0.1, 'Audio player can play (blob)', au)
  // Keep the live node: playback position survives a redraw
  await page.$eval('.md audio', (a) => { a.currentTime = 1; a.__mark = 1 })
  await page.click('.md figcaption'); await page.keyboard.press('Enter'); await page.keyboard.type('Next line')
  await page.waitForTimeout(50)
  const kept = await page.$eval('.md audio', (a) => ({ mark: a.__mark === 1, t: a.currentTime }))
  ok(kept.mark && kept.t >= 1, 'Player kept across redraw (moveBefore)', kept)
  await page.keyboard.press('Control+z'); await page.keyboard.press('Control+z')
  await page.waitForTimeout(50)
  console.log('  blocks after undo:', JSON.stringify((await blocks()).map((b) => b.type)))

  await pickInto('pdf', 'doc.pdf', 'pdf')
  await page.waitForSelector('.md-frame iframe')
  await page.waitForFunction(() => (document.querySelector('.md-frame iframe').getAttribute('src') || '').startsWith('blob:'))
  bs = await blocks()
  ok(bs[0].type === 'pdf' && bs[0].src.startsWith('asset:') && !!(await page.$('.md-t-pdf .md-file[download="doc.pdf"]')), 'PDF: built-in viewer + download card', bs[0].name)
  const pdfType = await page.evaluate(async () => (await (await fetch(document.querySelector('.md-frame iframe').src)).blob()).type)
  ok(pdfType === 'application/pdf', 'PDF blob type fixed', pdfType)
  // Resize height (drag the bottom edge. A toast at the bottom of the screen may cover it, so dismiss it first)
  await page.evaluate(() => { const t = document.querySelector('.toast'); if (t) t.hidden = true })
  const box = await (await page.$('.md-frame')).boundingBox()
  await page.hover('.md-frame'); 
  await page.mouse.move(box.x + box.width / 2, box.y + box.height - 5); await page.mouse.down(); await page.mouse.move(box.x + box.width / 2, box.y + box.height - 205, { steps: 4 }); await page.mouse.up()
  bs = await blocks()
  ok(bs[0].height === 400, 'PDF height resized (600→400)', bs[0].height)
  await page.keyboard.press('Control+z')
  await page.waitForTimeout(50)
  ok((await blocks())[0].height === undefined && (await page.$eval('.md-frame', (f) => f.style.height)) === '600px', 'Resize undone')

  await pickInto('file', 'memo.zip', 'File')
  await page.waitForSelector('.md-file')
  await page.waitForFunction(() => (document.querySelector('.md-file').getAttribute('href') || '').startsWith('blob:'))
  const card = await page.$eval('.md-file', (a) => ({ t: a.textContent, dl: a.getAttribute('download') }))
  ok(card.dl === 'memo.zip' && card.t.includes('memo.zip') && card.t.includes('22 B'), 'File: name/size card and download', card)
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('.md-file')])
  ok(dl.suggestedFilename() === 'memo.zip', 'Download Action', dl.suggestedFilename())

  // Large file → link
  // Size is compared with before inserting: serialize() includes app code, so measuring against an absolute limit breaks as the app grows.
  // If embedded, the 6.1 MB file would grow to over 8 MB in base64, so under 1 MB means it was kept as a link.
  const serBefore = await page.evaluate(() => window.offidia.serialize().length)
  await pickInto('audio', 'big sound.wav', 'Audio')
  await page.waitForSelector('.modal h2')
  ok((await page.textContent('.modal')).includes('Large file') && (await page.textContent('.modal')).includes('6.1 MB'), 'Large file warning', await page.textContent('.modal'))
  await page.click('.modal .acts .primary')
  await page.waitForSelector('.md audio')
  bs = await blocks()
  ok(bs[0].src === 'big%20sound.wav' && bs[0].name === 'big sound.wav', 'Large file: link (relative path)', bs[0])
  await page.waitForFunction(() => document.querySelector('.md audio') && document.querySelector('.md audio').readyState >= 1)
  ok(!!(await page.$('.md-note')), 'Link file note (edit mode)')
  const ser0 = await page.evaluate(() => window.offidia.serialize().length)
  ok(ser0 - serBefore < 1e6, 'File kept as a link is not embedded in the document', { before: serBefore, after: ser0 })
  // Large file → embed
  await pickInto('audio', 'big sound.wav', 'Audio')
  await page.waitForSelector('.modal h2')
  await page.click('.modal .acts button:nth-child(2)')
  await page.waitForFunction(() => window.offidia.doc().pages[0].blocks[0].src.startsWith('asset:'), null, { timeout: 20000 })
  ok(true, 'Large file: Embed in file')
  const ser1 = await page.evaluate(() => window.offidia.serialize().length)
  ok(ser1 - serBefore > 1e6, 'Embedded file counts in document size (checks the grouping of the link test above)', { before: serBefore, after: ser1 })

  // --- Drag and drop ---
  await load([{ id: 'a', type: 'p', html: 'Text' }])
  await page.evaluate(() => {
    const dt = new DataTransfer()
    dt.items.add(new File([new Uint8Array([1, 2, 3])], 'note.bin', { type: '' }))
    dt.items.add(new File(['%PDF-1.1'], 'drop.pdf', { type: 'application/pdf' }))
    document.querySelector('.blk').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }))
  })
  await page.waitForFunction(() => window.offidia.doc().pages[0].blocks.length === 3)
  bs = await blocks()
  ok(bs[1].type === 'file' && bs[1].name === 'note.bin' && bs[2].type === 'pdf', 'Drag and drop: file and PDF blocks', bs.map((b) => b.type))

  // --- Pasting a file (copied in a file explorer) ---
  await load([{ id: 'a', type: 'p', html: '' }])
  await page.evaluate(() => {
    const el = document.querySelector('[data-edit="a"]'); el.focus()
    const dt = new DataTransfer(); dt.items.add(new File(['abc'], 'paste.txt', { type: 'text/plain' }))
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }))
  })
  await page.waitForFunction(() => window.offidia.doc().pages[0].blocks[0].type === 'file')
  ok((await blocks())[0].name === 'paste.txt', 'Pasted file → file block')
  // --- Copy an offidia block → paste into another document (with assets) ---
  await page.click('.md figcaption'); await page.keyboard.press('Escape')
  const clip = await page.evaluate(() => { const dt = new DataTransfer(); document.activeElement.dispatchEvent(new ClipboardEvent('copy', { clipboardData: dt, bubbles: true, cancelable: true })); return { own: dt.getData('application/x-offidia+json'), html: dt.getData('text/html'), text: dt.getData('text/plain') } })
  const own = JSON.parse(clip.own || '{}')
  ok(own.blocks && own.blocks[0].type === 'file' && Object.keys(own.assets || {}).length === 1, 'Copy: clipboard contains the asset', clip)
  ok(clip.text.includes('paste.txt') && clip.html.includes('paste.txt'), 'Copy: HTML and Markdown representations', clip)
  {
    const p3 = await ctx.newPage(); p3.on('pageerror', (e) => errors.push('p3: ' + e.message))
    await p3.addInitScript(() => { delete window.showOpenFilePicker })
    await p3.goto('file:///' + path.join(DIR, 'offidia.html').replace(/\\/g, '/'))
    await p3.evaluate(() => window.offidia.setMode('edit'))
    await p3.evaluate(() => window.offidia.loadDoc({ format: 'offidia/notes', pages: [{ id: 'p1', title: 't', blocks: [{ id: 'a', type: 'p', html: '' }] }] }))
    await p3.evaluate((own) => { const el = document.querySelector('[data-edit="a"]'); el.focus(); const dt = new DataTransfer(); dt.setData('application/x-offidia+json', own); dt.setData('text/plain', 'x'); el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })) }, clip.own)
    await p3.waitForSelector('a.md-file')
    await p3.waitForFunction(() => (document.querySelector('a.md-file').getAttribute('href') || '').startsWith('blob:'))
    const d3 = await p3.evaluate(() => window.offidia.doc())
    // The starting document's assets may also remain (loadDoc does not clear the previous document's assets), so check the pasted block's asset, not the count
    const b3 = d3.pages[0].blocks[0], k3 = String(b3.src || '').replace(/^asset:/, '')
    ok(b3.type === 'file' && String(b3.src).startsWith('asset:') && d3.assets[k3] === Object.values(own.assets)[0], 'Paste into a different document: asset follows', d3.pages[0].blocks)
    await p3.close()
  }
  // --- YouTube player in a document opened over http ---
  {
    const http = require('http')
    const srv = http.createServer((req, res) => { res.setHeader('content-type', 'text/html; charset=utf-8'); res.end(fs.readFileSync(path.join(DIR, 'offidia.html'))) })
    await new Promise((r) => srv.listen(0, '127.0.0.1', r))
    const p4 = await ctx.newPage(); p4.on('pageerror', (e) => errors.push('p4: ' + e.message))
    await p4.goto(`http://127.0.0.1:${srv.address().port}/offidia.html`)
    await p4.waitForSelector('.page-title')
    await p4.evaluate(() => window.offidia.loadDoc({ format: 'offidia/notes', pages: [{ id: 'p1', title: 't', blocks: [{ id: 'e', type: 'embed', url: 'https://www.youtube.com/watch?v=jNQXAC9IVRw&t=1m5s' }] }] }))
    await p4.waitForSelector('.md-frame iframe')
    const fr = await p4.$eval('.md-frame iframe', (f) => ({ src: f.getAttribute('src'), sandbox: f.getAttribute('sandbox') }))
    ok(fr.src === 'https://www.youtube-nocookie.com/embed/jNQXAC9IVRw?start=65' && fr.sandbox.includes('allow-scripts') && !fr.sandbox.includes('top-navigation'), 'http Document: YouTube Embed URL·sandbox', fr)
    await p4.waitForTimeout(5000)
    const yt = p4.frames().find((f) => /youtube/.test(f.url()))
    let txt = ''; try { txt = await yt.evaluate(() => document.body.innerText.slice(0, 100)) } catch (e) { txt = 'ERR ' + e.message }
    console.log('  YouTube frame(http):', JSON.stringify(txt))
    ok(!/153/.test(txt), 'http document: no YouTube player errors (when online)', txt)
    await p4.close(); srv.close()
  }

  // --- Save round-trip ---
  await load([{ id: 'a', type: 'p', html: 'Article' }])
  await page.evaluate(() => {
    const dt = new DataTransfer()
    dt.items.add(new File([new Uint8Array([1, 2, 3])], 'note.bin', { type: '' }))
    dt.items.add(new File(['%PDF-1.1'], 'drop.pdf', { type: 'application/pdf' }))
    document.querySelector('.blk').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }))
  })
  await page.waitForFunction(() => window.offidia.doc().pages[0].blocks.length === 3)
  const before = await blocks()
  const html = await page.evaluate(() => window.offidia.serialize())
  const m = html.match(/id="offidia-doc">([\s\S]*?)<\/script>/)
  const doc = JSON.parse(m[1])
  ok(Object.keys(doc.assets || {}).length === 2 && Object.values(doc.assets).every((v) => v.startsWith('data:application/')), 'Serialization contains assets', Object.keys(doc.assets || {}))
  await load([{ id: 'z', type: 'p', html: '' }])
  ok(await page.evaluate((d) => window.offidia.loadDoc(d), doc), 'loadDoc round-trip')
  ok(JSON.stringify(await blocks()) === JSON.stringify(before), 'Blocks identical after round-trip')
  await page.waitForSelector('.md-frame iframe')
  // Also in the reopened file (asset loading)
  fs.writeFileSync(path.join(DIR, 'saved.html'), html)
  const p2 = await ctx.newPage(); p2.on('pageerror', (e) => errors.push('p2: ' + e.message))
  await p2.goto('file:///' + path.join(DIR, 'saved.html').replace(/\\/g, '/'))
  await p2.waitForSelector('.md-file')
  ok(await p2.evaluate(() => window.offidia.doc().pages[0].blocks.length === 3 && Object.keys(window.offidia.doc().assets).length === 2), 'Reopen saved file (view-mode rendering)')
  ok(!(await p2.$('.md-tools')) && !(await p2.$('.md-resize')), 'No edit tools in view mode')
  await p2.close()

  // --- Duplicate, block menu, offline, search, Markdown ---
  await load([{ id: 'bm', type: 'bookmark', url: 'https://example.com/a', title: 'Whale dictionary', desc: 'Sea story', thumb: '', caption: '' },
    { id: 'em', type: 'embed', url: 'https://vimeo.com/76979871', caption: 'Video <b>Caption</b>' }, { id: 'au', type: 'audio', src: 'small.wav', name: 'small.wav', caption: '' },
    { id: 'p', type: 'p', html: 'End' }])
  await page.waitForSelector('.md-frame iframe')
  await ctx.setOffline(true)
  await page.waitForFunction(() => !document.querySelector('.md-frame') && document.querySelector('.md-t-embed .md-file'))
  ok((await page.textContent('.md-t-embed .md-file')).includes("You're offline"), 'offline: embed becomes a link card', await page.textContent('.md-t-embed .md-file'))
  await ctx.setOffline(false)
  await page.waitForSelector('.md-frame iframe')
  ok(true, 'Back online: embed restored')
  await page.evaluate(() => { navigator.clipboard.writeText = (t) => { window.__copied = t; return Promise.resolve() } })
  await page.click('.more-btn, [title*="More"]').catch(() => {})
  const md = await page.evaluate(() => { const it = Array.from(document.querySelectorAll('.menu .item')).find((x) => x.textContent.includes('Markdown')); if (it) it.click(); return new Promise((r) => setTimeout(() => r(window.__copied), 200)) })
  console.log('  markdown:\n' + md)
  ok(!!md && md.includes('[Whale dictionary](https://example.com/a)') && md.includes('[Video Caption](https://vimeo.com/76979871)') && md.includes('[small.wav](small.wav)'), 'Markdown Export')
  await page.keyboard.press('Control+p')
  await page.waitForSelector('.modal.search input'); await page.keyboard.type('Whale')
  ok((await page.textContent('.results')).includes('Test'), 'Search finds the bookmark Title', await page.textContent('.results'))
  await page.keyboard.press('Escape')
  // Duplicate
  await page.click('.md-t-bookmark figcaption'); await page.keyboard.press('Escape'); await page.keyboard.press('Control+d')
  bs = await blocks()
  ok(bs[1].type === 'bookmark' && bs[1].title === 'Whale dictionary' && bs[1].id !== 'bm', 'Duplicate')
  // Block menu: turn into embed
  await page.keyboard.press('Control+z')
  await page.hover('.md-t-bookmark'); await page.waitForSelector('.gutter:not([hidden])')
  await page.click('.gutter .g-handle, .gutter [class*=handle], .gutter > :last-child')
  await page.waitForSelector('.menu .item')
  const mi = await page.$$eval('.menu .item .lb', (els) => els.map((e) => e.firstChild.textContent))
  ok(mi.includes('Edit bookmark') && mi.includes('Turn into embed') && mi.includes('Copy URL'), 'Block menu items', mi)
  await page.evaluate(() => Array.from(document.querySelectorAll('.menu .item')).find((x) => x.textContent.includes('Turn into embed')).click())
  bs = await blocks()
  ok(bs[0].type === 'embed' && bs[0].url === 'https://example.com/a' && bs[0].title === undefined, 'Bookmark → Turn into embed', bs[0])
  // Basic regression: text input · undo
  await load([{ id: 'a', type: 'p', html: '' }])
  await page.click('[data-edit="a"]'); await page.keyboard.type('Hello '); await page.keyboard.type('# ')
  await page.keyboard.type('Title'); await page.keyboard.press('Enter'); await page.keyboard.type('Second')
  bs = await blocks()
  ok(bs.length >= 2 && bs[bs.length - 1].html === 'Second', 'Regression: text input/Enter', bs)
  await page.keyboard.press('Control+z'); await page.keyboard.press('Control+z')
  ok((await blocks()).length === 1, 'Regression: undo')
  await page.screenshot({ path: path.join(H.dir, 'shot-last.png') })
  ok(errors.length === 0, 'No console errors', errors)
  await browser.close()
  console.log(H.fails() ? `\n${H.fails()} FAILED` : '\nALL PASSED')
  process.exit(H.fails() ? 1 : 0)
})().catch((e) => { console.error('CRASH', e); process.exit(2) })
