// Dragging files and folders from disk into the window (CDP Input.dispatchDragEvent — real items, as in a file-explorer drag-and-drop).
// Open the page as a file (file://): Chrome blocks the legacy folder read (readEntries) here with EncodingError, so folders must be read via folder handles (getAsFileSystemHandle).
// - Folder: imports the folder tree, links, and images, like "Choose folder…"
// - Offidia document (.html): does not merge whole; shows the picker — in browsers that cannot write files directly (front part below) and browsers that can (back part, while editing)
// - In a writable browser, ordinary HTML imports as pages instead of links
const H = require('./lib/harness'), { ok, eq } = H
const fs = require('fs'), path = require('path')
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')
const OTHER = { format: 'offidia/notes', version: 1, docId: 'dropped-doc', title: 'Dropped', home: 'q1', pages: [
  { id: 'q1', title: 'Dropped Home', icon: '', parent: null, blocks: [{ id: 'x1', type: 'p', html: 'home body' }] },
  { id: 'q2', title: 'Dropped Kid', icon: '', parent: 'q1', blocks: [{ id: 'y1', type: 'p', html: 'kid body' }] },
] }
const shell = (d) => `<!DOCTYPE html>\n<html><head><meta charset="utf-8"><title>${d.title}</title>\n<script type="application/json" id="offidia-doc">\n${JSON.stringify(d).replace(/</g, '\\u003c')}\n</script></head><body></body></html>\n`

// What to put on disk
const ROOT = H.tmp('drop-src')
const put = (rel, data) => { const p = path.join(ROOT, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, data); return p }
put('Notes/One.md', '# One\n\nsee [Two](Sub/Two.md)\n\n![dot](pic.png)\n')
put('Notes/Sub/Two.md', 'two body\n')
put('Notes/pic.png', PNG)
put('Notes/.git/HEAD', 'ref: x\n')
const DOCFILE = put('other-notes.html', shell(OTHER))
const WEB = put('web.html', '<html><head><title>Web page</title></head><body><p>web body</p></body></html>')

;(async () => {
  const title = (page, t) => page.waitForFunction((x) => [...document.querySelectorAll('.modal h2')].some((h) => h.textContent === x), t, { timeout: 15000 })
  const drop = async (page, files) => {
    const cdp = await page.context().newCDPSession(page)
    const data = { items: [], files: files.map((f) => path.resolve(f)), dragOperationsMask: 1 }
    for (const type of ['dragEnter', 'dragOver', 'drop']) await cdp.send('Input.dispatchDragEvent', { type, x: 640, y: 420, data })
    await cdp.detach()
  }
  const doc = (page) => page.evaluate(() => window.offidia.doc())

  // ---- Browser that cannot write files directly (harness dismisses the file picker) ----
  const T = await H.open({ kind: 'empty+hook', edit: true })
  const { page } = T
  ok(await page.evaluate(() => location.protocol === 'file:'), 'setup: the page is a local file')
  const n0 = (await doc(page)).pages.length
  await drop(page, [path.join(ROOT, 'Notes')])
  await title(page, 'Import complete')
  const sum = await page.textContent('.modal')
  await page.click('.modal .acts button:has-text("OK")')
  const d1 = await doc(page)
  const by = (t) => d1.pages.find((p) => p.title === t)
  ok(/Imported 4 notes/.test(sum) && /1 image/.test(sum), 'folder drop: imported like “Choose folder…”', sum)
  ok(by('Notes') && by('One').parent === by('Notes').id && by('Two').parent === by('Sub').id && by('Sub').parent === by('Notes').id, 'folder drop: the folder tree is kept', d1.pages.slice(n0).map((p) => [p.title, p.parent]))
  ok(JSON.stringify(by('One').blocks).includes(`data-page=\\"${by('Two').id}\\"`) && by('One').blocks.some((b) => b.type === 'image' && b.src.startsWith('asset:')), 'folder drop: links and images inside the folder work')
  ok(!d1.pages.some((p) => p.title === 'HEAD'), 'folder drop: hidden folders (.git) are skipped')
  await drop(page, [DOCFILE])
  await title(page, 'Notes to import from an offidia document')
  ok(/other-notes\.html/.test(await page.textContent('.oi-modal .x-note')) && (await doc(page)).pages.length === d1.pages.length, 'offidia file drop (no file access): the picker opens, nothing merged yet')
  await page.click('.modal .acts button:has-text("Cancel")')
  ok(!T.errs.length, 'no console errors (no file access)', T.errs.slice(0, 5))
  await T.browser.close()

  // ---- Browser that can write files directly (showOpenFilePicker exists), while editing ----
  const B = await H.chromium.launch()
  const ctx = await B.newContext({ viewport: { width: 1300, height: 900 } })
  const pg = await ctx.newPage(); pg.setDefaultTimeout(8000)
  const errs = H.watchErrors(pg)
  await pg.goto(H.url(H.copy('fsa.html', 'empty+hook')))
  await pg.waitForFunction(() => !!window.offidia)
  ok(await pg.evaluate(() => typeof window.showOpenFilePicker === 'function'), 'setup: file access is available')
  await pg.evaluate(() => window.__ev("setMode('edit')")) // Edit mode without a File Select dialog (does not save)
  await pg.waitForSelector('body.editing')
  await drop(pg, [DOCFILE])
  await title(pg, 'Notes to import from an offidia document')
  ok(!(await pg.$('.oi-same')), 'offidia file drop (file access, editing): another document opens the picker instead of connecting')
  await pg.click('.oi-modal .acts .primary')
  await title(pg, 'Import complete')
  await pg.click('.modal .acts button:has-text("OK")')
  const d2 = await doc(pg)
  ok(d2.pages.some((p) => p.title === 'Dropped Home') && d2.pages.some((p) => p.title === 'Dropped Kid') && await pg.evaluate(() => !window.offidia.status().connected), 'offidia file drop (file access): pages imported, the file is not connected')
  await drop(pg, [WEB])
  await title(pg, 'Import complete')
  await pg.click('.modal .acts button:has-text("OK")')
  ok((await doc(pg)).pages.some((p) => p.title === 'Web page'), 'plain HTML drop (file access, editing): imported as a page')
  ok(!errs.length, 'no console errors (file access)', errs.slice(0, 5))
  await B.close(); process.exit(H.fails() ? 1 : 0)
})().catch(async (e) => { console.log('FAIL exception: ' + (e && e.stack || e)); await H.closeAll(); process.exit(1) })
