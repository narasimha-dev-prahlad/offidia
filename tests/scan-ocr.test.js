// Photo scan: slash /scan, empty image placeholder, image menu Extract text, compression, AI text insert, error keeps image.
const H = require('./lib/harness'), { ok } = H
const { routeCommandCode } = require('./lib/openai-route')
const fs = require('fs'), path = require('path')

;(async () => {
  const { browser, page, errs } = await H.open({ kind: 'empty+hook', edit: true, ignore: /ERR_NAME_NOT_RESOLVED|ERR_INTERNET_DISCONNECTED|ERR_FILE_NOT_FOUND|status of 40[015]/ })
  const DIR = H.tmp('scan-ocr'); fs.mkdirSync(DIR, { recursive: true })
  const DOC = { format: 'offidia/notes', version: 1, docId: 'scan-test', title: 'Scan test', home: 'p1', pages: [
    { id: 'p1', title: 'Notes', icon: '', parent: null, blocks: [{ id: 'a', type: 'p', html: '' }, { id: 'b', type: 'p', html: 'After' }] },
  ] }
  const load = (blocks) => page.evaluate((d) => window.offidia.loadDoc(d), { ...DOC, pages: [{ ...DOC.pages[0], blocks }] })
  const blocks = () => page.evaluate(() => window.offidia.doc().pages.find((p) => p.id === 'p1').blocks)
  const assets = () => page.evaluate(() => window.offidia.doc().assets)
  const toastText = () => page.evaluate(() => { const t = document.querySelector('.toast'); return t && !t.hidden ? t.textContent : '' })

  // Mock provider: plain Chat Completions JSON (routeCommandCode bridges file:// fetch)
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, OPTIONS' }
  const reqs = []
  let reply = { status: 200, text: 'Name: Ravi Kumar\nPhone: 9876543210\nEmail: ravi@example.com' }
  let holdNext = false, holdRelease = null
  await routeCommandCode(page, async (route) => {
    const req = route.request()
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
    const body = JSON.parse(req.postData() || '{}')
    reqs.push(body)
    if (holdNext) { holdNext = false; await new Promise((res) => { holdRelease = res }) }
    if (reply.status !== 200) return route.fulfill({ status: reply.status, headers: { 'content-type': 'application/json', ...cors }, body: JSON.stringify({ error: { message: reply.error || 'provider error' } }) })
    return route.fulfill({ status: 200, headers: { 'content-type': 'application/json', ...cors }, body: JSON.stringify({ choices: [{ index: 0, message: { role: 'assistant', content: reply.text } }] }) })
  })

  // Big noisy PNG so shrink scales and re-encodes it
  const png = await page.evaluate(() => {
    const c = document.createElement('canvas'); c.width = 1900; c.height = 1100
    const g = c.getContext('2d'), d = g.createImageData(c.width, c.height)
    let x = 123456789
    for (let i = 0; i < d.data.length; i += 4) { x = (x * 1103515245 + 12345) & 0x7fffffff; d.data[i] = x & 255; d.data[i + 1] = (x >> 8) & 255; d.data[i + 2] = (x >> 16) & 255; d.data[i + 3] = 255 }
    g.putImageData(d, 0, 0)
    return c.toDataURL('image/png').split(',')[1]
  })
  fs.writeFileSync(path.join(DIR, 'card.png'), Buffer.from(png, 'base64'))
  fs.writeFileSync(path.join(DIR, 'broken.heic'), Buffer.from([1, 2, 3, 4, 5, 6, 7, 8]))

  // Desktop: no camera device → file picker fallback
  await page.evaluate(() => { try { Object.defineProperty(navigator, 'mediaDevices', { value: undefined, configurable: true }) } catch { /* ignore */ } })

  // ---- Empty image placeholder has Take photo ----
  await load([{ id: 'img0', type: 'image', src: '' }])
  await page.waitForSelector('.add-hint .scan-hint-btn')
  ok((await page.textContent('.scan-hint-btn')).trim() === 'Take photo', 'Empty image placeholder shows Take photo')

  // ---- Slash /photo → file → compressed image + AI text ----
  await load([{ id: 'a', type: 'p', html: '' }, { id: 'b', type: 'p', html: 'After' }])
  await page.click('[data-edit="a"]')
  await page.keyboard.type('/scan')
  await page.waitForSelector('.menu .item')
  ok((await page.textContent('.menu')).includes('Photo scan'), 'Slash menu has Photo scan')
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.locator('.menu .item', { hasText: 'Photo scan' }).first().click()])
  await fc.setFiles(path.join(DIR, 'card.png'))
  await page.waitForFunction(() => {
    const p = window.offidia.doc().pages.find((x) => x.id === 'p1')
    return p && p.blocks.some((b) => b.type === 'image' && /^asset:/.test(b.src)) && p.blocks.some((b) => (b.html || '').includes('Ravi'))
  })
  let bs = await blocks()
  ok(bs[0].type === 'image' && /^asset:img-/.test(bs[0].src), 'Image block inserted (empty block replaced)', bs[0])
  ok(bs.some((b) => b.id === 'b' && b.html === 'After'), 'Following block kept')
  ok(bs.findIndex((b) => (b.html || '').includes('Ravi')) > 0, 'Extracted text is below the image', bs)
  ok(!bs.some((b) => (b.html || '').includes('Reading text')), 'Placeholder removed after success')
  const assetInfo = await page.evaluate((src) => new Promise((resolve) => {
    const data = window.offidia.doc().assets[src.slice(6)]
    if (!data) return resolve(null)
    const img = new Image()
    img.onload = () => resolve({ w: img.naturalWidth, h: img.naturalHeight, type: data.slice(5, data.indexOf(';')), len: data.length })
    img.onerror = () => resolve(null)
    img.src = data
  }), bs[0].src)
  ok(assetInfo && assetInfo.w <= 1800 && assetInfo.h <= 1800, 'Compressed image long side <= 1800', assetInfo)
  const req = reqs[0]
  ok(req && req.model === 'deepseek/deepseek-v4.1-flash-1214', 'OCR uses default model', req && req.model)
  const content = req && req.messages && req.messages[0] && req.messages[0].content
  ok(Array.isArray(content) && content.some((c) => c.type === 'image_url' && /^data:image\/jpeg/.test(c.image_url.url)), 'OCR sends a JPEG image', content && content.map((c) => c.type))
  ok(!req.tools, 'OCR request has no tools')

  // ---- Undo/redo: text replacement, then image insert ----
  await page.keyboard.press('Control+z')
  bs = await blocks()
  ok(bs[0].type === 'image' && bs.some((b) => (b.html || '').includes('Reading text')), 'Undo restores placeholder, keeps image', bs)
  await page.keyboard.press('Control+z')
  bs = await blocks()
  ok(bs.every((b) => b.type !== 'image'), 'Second undo removes inserted image', bs)
  await page.keyboard.press('Control+Shift+z')
  await page.keyboard.press('Control+Shift+z')
  bs = await blocks()
  ok(bs[0].type === 'image' && bs.some((b) => (b.html || '').includes('Ravi')), 'Redo restores image and text', bs)

  // ---- Image block menu → Extract text ----
  const hoverHandle = async (bid) => {
    const box = await page.locator(`.blk[data-id="${bid}"]`).boundingBox()
    await page.mouse.move(box.x + 30, box.y + 8)
    await page.mouse.move(box.x + 20, box.y + 10)
    const g = await page.locator('.gutter .g-handle').boundingBox()
    await page.mouse.click(g.x + g.width / 2, g.y + g.height / 2)
  }
  const imageId = bs[0].id
  await hoverHandle(imageId)
  const labels = await page.$$eval('.menu .item .lb', (els) => els.map((e) => e.firstChild.textContent))
  ok(labels.includes('Extract text'), 'Image block menu has Extract text', labels)
  reply = { status: 200, text: 'Brochure line' }
  await page.locator('.menu .item', { hasText: 'Extract text' }).first().click()
  await page.waitForFunction(() => window.offidia.doc().pages.find((x) => x.id === 'p1').blocks.some((b) => (b.html || '').includes('Brochure line')))
  bs = await blocks()
  ok(bs.findIndex((b) => (b.html || '').includes('Brochure line')) > 0 && bs[0].type === 'image', 'Extract text adds blocks below the existing image', bs)
  await page.keyboard.press('Control+z')
  await page.keyboard.press('Control+z')
  bs = await blocks()
  ok(!bs.some((b) => (b.html || '').includes('Brochure line')) && !bs.some((b) => (b.html || '').includes('Reading text')) && bs[0].type === 'image', 'Undo removes extracted text and placeholder, keeps image', bs)

  // ---- OCR error keeps image, removes placeholder ----
  reply = { status: 500, error: 'OCR failed' }
  await hoverHandle(imageId)
  await page.locator('.menu .item', { hasText: 'Extract text' }).first().click()
  await page.waitForFunction(() => { const t = document.querySelector('.toast'); return t && !t.hidden && /OCR failed|HTTP 500/.test(t.textContent) })
  bs = await blocks()
  ok(bs[0].type === 'image' && /^asset:/.test(bs[0].src), 'Image stays after OCR failure', bs[0])
  ok(!bs.some((b) => (b.html || '').includes('Reading text')), 'Placeholder removed after OCR failure')
  ok((await toastText()).includes('HTTP 500'), 'OCR failure toast shown', await toastText())

  // ---- Empty OCR response keeps image, removes placeholder ----
  reply = { status: 200, text: '' }
  await hoverHandle(imageId)
  await page.locator('.menu .item', { hasText: 'Extract text' }).first().click()
  await page.waitForFunction(() => { const t = document.querySelector('.toast'); return t && !t.hidden && /No text found/.test(t.textContent) })
  bs = await blocks()
  ok(bs[0].type === 'image' && !bs.some((b) => (b.html || '').includes('Reading text')), 'Empty OCR keeps image, removes placeholder', bs)

  // ---- OCR finishing after navigation lands in the original note ----
  await page.evaluate((d) => window.offidia.loadDoc({ ...d, pages: [d.pages[0], { id: 'p2', title: 'Other', icon: '', parent: null, blocks: [{ id: 'z', type: 'p', html: 'Other note' }] }] }), DOC)
  await page.evaluate(() => { location.hash = '#p/p1' })
  await page.waitForSelector('[data-edit="a"]')
  await page.click('[data-edit="a"]')
  await page.keyboard.type('/scan')
  await page.waitForSelector('.menu .item')
  reply = { status: 200, text: 'Nav card text' }
  holdNext = true
  const [fc3] = await Promise.all([page.waitForEvent('filechooser'), page.locator('.menu .item', { hasText: 'Photo scan' }).first().click()])
  await fc3.setFiles(path.join(DIR, 'card.png'))
  await page.waitForFunction(() => window.offidia.doc().pages.find((x) => x.id === 'p1').blocks.some((b) => (b.html || '').includes('Reading text')))
  await page.evaluate(() => { location.hash = '#p/p2' })
  await page.waitForFunction(() => decodeURIComponent(location.hash) === '#p/p2')
  for (let i = 0; i < 100 && !holdRelease; i++) await page.waitForTimeout(30)
  if (holdRelease) holdRelease()
  await page.waitForFunction(() => window.offidia.doc().pages.find((x) => x.id === 'p1').blocks.some((b) => (b.html || '').includes('Nav card text')))
  bs = await page.evaluate(() => window.offidia.doc().pages.find((x) => x.id === 'p1').blocks)
  const p2bs = await page.evaluate(() => window.offidia.doc().pages.find((x) => x.id === 'p2').blocks)
  ok(bs.some((b) => (b.html || '').includes('Nav card text')) && !p2bs.some((b) => (b.html || '').includes('Nav card text')), 'OCR text lands in the note where the photo was taken', { bs, p2bs })

  // ---- Remote linked image has no Extract text ----
  await page.evaluate(() => { location.hash = '#p/p1' })
  await load([{ id: 'r1', type: 'image', src: 'https://example.com/card.png' }])
  await page.waitForSelector('.blk[data-id="r1"]')
  await hoverHandle('r1')
  const rlabels = await page.$$eval('.menu .item .lb', (els) => els.map((e) => e.firstChild.textContent))
  ok(!rlabels.includes('Extract text'), 'Remote linked image has no Extract text', rlabels)
  await page.keyboard.press('Escape')

  // ---- Undecodable HEIC rejected, no broken asset block ----
  await page.evaluate(() => { location.hash = '#p/p1' })
  await load([{ id: 'a', type: 'p', html: '' }, { id: 'b', type: 'p', html: 'After' }])
  const before = await assets()
  await page.click('[data-edit="a"]')
  await page.keyboard.type('/scan')
  await page.waitForSelector('.menu .item')
  const [fc2] = await Promise.all([page.waitForEvent('filechooser'), page.locator('.menu .item', { hasText: 'Photo scan' }).first().click()])
  await fc2.setFiles(path.join(DIR, 'broken.heic'))
  await page.waitForFunction(() => { const t = document.querySelector('.toast'); return t && !t.hidden && /Couldn't read this image/.test(t.textContent) })
  bs = await blocks()
  ok(!bs.some((b) => b.type === 'image'), 'HEIC rejected without image block', bs)
  ok(Object.keys(await assets()).length === Object.keys(before).length, 'Rejected asset not left in document')

  ok(!errs.length, 'no console errors', errs.slice(0, 10))
  await browser.close()
})().catch((e) => { console.error('EXC', e && e.stack || e); process.exit(1) })
