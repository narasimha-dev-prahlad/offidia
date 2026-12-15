// When a file that is not an offidia document is picked in "Choose file..." of the connect guide (GitHub issue #2: picking .md in the edit button picker to open Markdown)
// - Does not ask for write permission (permission to write a non-document file is never granted)
// - For Markdown · plain HTML, suggests "Import as notes"; picking it enters editing without connecting and imports the page
// - Cancelling changes nothing (view mode stays) · for a file that cannot be imported, only says to pick this HTML file
// - Picking and importing from Ctrl+S also downloads no copy · picking this HTML file connects as before
// - Dropping .md · a folder · plain HTML in view mode continues to import instead of only showing a notice (connect guide → edit without connecting)
// - To avoid confusion: the last line of the connect guide "To open another file, [Import…]" → edit without connecting + import dialog, with no file picker (no download from Ctrl+S either)
// - The same with a real FileSystemFileHandle (a handle received by dropping): .md asks no permission, and this HTML file asks for write permission as before
const H = require('./lib/harness'), { ok, eq } = H
const fs = require('fs'), path = require('path')

const SRC = H.tmp('pick-src')
const put = (rel, data) => { const p = path.join(SRC, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, data); return p }
const MD = '# 创新平台设计\n\n- 第一项\n- 第二项\n'
put('笔记/创新平台设计.md', MD)
put('笔记/子目录/子页面.md', '# 子页面\n\n返回 [上级](../创新平台设计.md)\n')
const MDFILE = put('单个.md', '# 单个文件\n\n正文\n')
const WEB = put('web.html', '<html><head><title>Web page</title></head><body><p>web body</p></body></html>')

// Instead of a file picker: returns window.__pick = { name, text } as the pick (nothing = cancel). Permission requests are left in __perm
const PICK = () => {
  window.__perm = []
  window.__pick = null
  window.__pickCalls = 0
  window.showOpenFilePicker = async () => {
    window.__pickCalls++
    const p = window.__pick
    if (!p) { const e = new Error('The user aborted a request.'); e.name = 'AbortError'; throw e }
    return [{ kind: 'file', name: p.name,
      queryPermission: async () => (p.granted ? 'granted' : 'prompt'),
      requestPermission: async (o) => { window.__perm.push(o.mode); return 'granted' },
      getFile: async () => new File([p.text], p.name, { lastModified: 1000 }),
      isSameEntry: async () => false,
      createWritable: async () => ({ write: async () => {}, close: async () => {}, abort: async () => {} }) }]
  }
}

;(async () => {
  const file = H.copy('pick.html', 'empty+hook')
  const shellText = fs.readFileSync(file, 'utf8')
  const br = await H.chromium.launch()
  const ctx = await br.newContext({ viewport: { width: 1300, height: 900 } })
  await ctx.addInitScript(PICK)
  const page = await ctx.newPage(); page.setDefaultTimeout(8000)
  const errs = H.watchErrors(page)
  let downloads = 0
  page.on('download', () => { downloads++ })
  const reset = async () => {
    await page.evaluate(() => { if (window.__ev) window.__ev('S.reloading = true') })
    await page.goto(H.url(file)); await page.waitForFunction(() => !!window.offidia)
  }
  await reset()
  const ev = (s) => page.evaluate((x) => window.__ev(x), s)
  const title = (t) => page.waitForSelector(`.modal h2:text-is("${t}")`)
  const buttons = () => page.evaluate(() => [...document.querySelectorAll('.modal .acts button')].map((b) => b.textContent + (b.classList.contains('primary') ? '*' : '')))
  const press = (label) => page.click(`.modal .acts button:text-is("${label}")`)
  const state = () => page.evaluate(() => ({ mode: window.__ev('S.mode'), connected: window.offidia.status().connected, perm: window.__perm, modal: !!document.querySelector('.modal-back') }))
  const pick = (p) => page.evaluate((x) => { window.__pick = x }, p)
  const titles = async () => (await page.evaluate(() => window.offidia.doc())).pages.map((p) => p.title)
  const done = async () => { await title('Import complete'); const s = await page.textContent('.modal'); await press('OK'); return s }

  const drop = async (files) => {
    const cdp = await page.context().newCDPSession(page)
    const data = { items: [], files: files.map((f) => path.resolve(f)), dragOperationsMask: 1 }
    for (const type of ['dragEnter', 'dragOver', 'drop']) await cdp.send('Input.dispatchDragEvent', { type, x: 640, y: 420, data })
    await cdp.detach()
  }
  const importLink = () => page.click('.modal .sc-import .sc-link')

  ok(await page.evaluate(() => typeof window.showOpenFilePicker === 'function'), 'setup: file access is available')
  eq('setup: view mode', await ev('S.mode'), 'view')

  // ---- 0. Last line of the connect guide: "To open another file, [Import…]" → edit without connecting + import dialog → Choose file... → .md ----
  await page.click('.mode-btn')
  await title('Save to this file in real time')
  ok(/To open other files such as Markdown or Word, use Import…/.test(await page.textContent('.modal .sc-import')), 'guide: says how to open other files (import)', await page.textContent('.modal'))
  await importLink()
  await title('Import')
  eq('guide → import: edit mode without connecting, no file picker, no permission', [await state(), await page.evaluate(() => window.__pickCalls)],
    [{ mode: 'edit', connected: false, perm: [], modal: true }, 0])
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), press('Choose file…')])
  await chooser.setFiles(MDFILE)
  await done()
  ok((await titles()).includes('单个文件'), 'guide → import → Choose file…: the Markdown file came in as a page', await titles())
  // From the Ctrl+S guide too: goes to import and downloads no copy
  await reset()
  await page.keyboard.press('Control+s')
  await title('Save to this file in real time')
  await importLink()
  await title('Import')
  await press('Cancel')
  await page.waitForTimeout(300)
  eq('ctrl+s guide → import: no download, edit mode, not connected', [downloads, (await state()).mode, (await state()).connected], [0, 'edit', false])
  await reset()

  // ---- 1. Edit → Choose file... → .md: suggests importing without asking for write permission ----
  await page.click('.mode-btn')
  await title('Save to this file in real time')
  await pick({ name: '创新平台设计.md', text: MD })
  await press('Choose file…')
  await title('Not an offidia document')
  eq('md: offers import, no write permission asked', [await buttons(), (await state()).perm], [['Cancel', 'Import as notes*'], []])
  ok(/创新平台设计\.md isn't an offidia document/.test(await page.textContent('.modal')), 'md: says the file is not an offidia document', await page.textContent('.modal'))
  await press('Import as notes')
  const sum = await done()
  ok(/Imported 1 note/.test(sum), 'md: imported one page', sum)
  const d1 = await page.evaluate(() => window.offidia.doc())
  const pg = d1.pages.find((p) => p.title === '创新平台设计')
  ok(pg && pg.blocks.filter((b) => b.type === 'bullet').length === 2, 'md: the page has the Markdown content', pg && pg.blocks)
  eq('md: edit mode without connecting, still no write permission', await state(), { mode: 'edit', connected: false, perm: [], modal: false })

  // ---- 2. Cancel: nothing changes ----
  await reset()
  const n0 = (await titles()).length
  await page.click('.mode-btn'); await title('Save to this file in real time')
  await pick({ name: 'notes.md', text: MD })
  await press('Choose file…'); await title('Not an offidia document')
  await press('Cancel')
  await page.waitForFunction(() => !document.querySelector('.modal-back'))
  eq('cancel: still view mode, nothing imported, no permission asked', [await state(), (await titles()).length], [{ mode: 'view', connected: false, perm: [], modal: false }, n0])

  // ---- 3. Plain HTML: suggests importing ----
  await page.click('.mode-btn'); await title('Save to this file in real time')
  await pick({ name: 'web.html', text: fs.readFileSync(WEB, 'utf8') })
  await press('Choose file…'); await title('Not an offidia document')
  eq('plain html: offers import', await buttons(), ['Cancel', 'Import as notes*'])
  await press('Import as notes'); await done()
  ok((await titles()).includes('Web page') && (await state()).perm.length === 0, 'plain html: imported as a page without asking for write permission')

  // ---- 4. A file that cannot be imported: only says to pick this HTML file ----
  await reset()
  await page.click('.mode-btn'); await title('Save to this file in real time')
  await pick({ name: 'report.pdf', text: '%PDF-1.4' })
  await press('Choose file…'); await title('Not an offidia document')
  eq('pdf: only OK, no write permission asked', [await buttons(), (await state()).perm], [['OK*'], []])
  await press('OK')
  await page.waitForFunction(() => !document.querySelector('.modal-back'))
  eq('pdf: stays in view mode', (await state()).mode, 'view')

  // ---- 5. Ctrl+S → Choose file... → .md: imports and downloads no copy ----
  await page.keyboard.press('Control+s')
  await title('Save to this file in real time')
  await pick({ name: 'save.md', text: '# save Instead\n\nContent\n' })
  await press('Choose file…'); await title('Not an offidia document')
  await press('Import as notes'); await done()
  await page.waitForTimeout(300)
  eq('ctrl+s: imported, edit mode, no download', [(await titles()).includes('save Instead'), (await state()).mode, downloads], [true, 'edit', 0])

  // ---- 6. Picking this HTML file connects as before ----
  await reset()
  await page.click('.mode-btn'); await title('Save to this file in real time')
  await pick({ name: 'pick.html', text: shellText })
  await press('Choose file…')
  await page.waitForFunction(() => window.offidia.status().connected)
  eq('own html: connects (write permission asked as before)', await state(), { mode: 'edit', connected: true, perm: ['readwrite'], modal: false })

  // ---- 6b. A real FileSystemFileHandle: receive a real handle by dropping (the app's own drop handling is blocked) and have the picker return it ----
  // Headless always rejects write-permission requests — the old code asked for permission first even for .md and ended here with "No write permission…"
  const realPick = async (p) => {
    await page.evaluate(() => {
      window.__cap = (e) => { e.preventDefault(); e.stopImmediatePropagation(); if (e.type === 'drop') window.__hp = e.dataTransfer.items[0].getAsFileSystemHandle() }
      for (const t of ['dragenter', 'dragover', 'drop']) window.addEventListener(t, window.__cap, true)
    })
    await drop([p])
    return page.evaluate(async () => {
      const hd = await window.__hp
      for (const t of ['dragenter', 'dragover', 'drop']) window.removeEventListener(t, window.__cap, true)
      window.__perm = []
      const P = FileSystemHandle.prototype, rq = P.requestPermission
      P.requestPermission = function (o) { window.__perm.push(o && o.mode); return rq.call(this, o) }
      window.showOpenFilePicker = async () => [hd]
      return { real: hd instanceof FileSystemFileHandle, name: hd.name, read: await hd.queryPermission({ mode: 'read' }) }
    })
  }
  await reset()
  eq('real handle: a real FileSystemFileHandle with read access', await realPick(path.join(SRC, '笔记', '创新平台设计.md')), { real: true, name: '创新平台设计.md', read: 'granted' })
  await page.click('.mode-btn'); await title('Save to this file in real time')
  await press('Choose file…'); await title('Not an offidia document')
  eq('real handle .md: offers import, no write permission asked', [await buttons(), (await state()).perm], [['Cancel', 'Import as notes*'], []])
  await press('Import as notes'); await done()
  ok((await titles()).includes('创新平台设计') && (await state()).perm.length === 0, 'real handle .md: imported, still no permission asked')
  await reset()
  eq('real handle: this HTML file', await realPick(file), { real: true, name: 'pick.html', read: 'granted' })
  await page.click('.mode-btn'); await title('Save to this file in real time')
  await press('Choose file…')
  await page.waitForFunction(() => window.__perm.length > 0)
  eq('real handle .html: goes on to connect and asks for write permission as before', (await state()).perm, ['readwrite'])

  // ---- 7. Dropping in view mode: continues to import ----
  const viaGuide = async () => { await title('Save to this file in real time'); await press('Edit without connecting') }
  for (const [what, target, expect] of [['md file', MDFILE, ['单个文件']], ['folder', path.join(SRC, '笔记'), ['笔记', '子页面', '创新平台设计']], ['plain html', WEB, ['Web page']]]) {
    await reset()
    eq(`drop ${what}: starts in view mode`, await ev('S.mode'), 'view')
    await drop([target])
    await viaGuide()
    await done()
    const t = await titles()
    ok(expect.every((x) => t.includes(x)), `drop ${what} (view mode): imported after the connect guide`, t)
    eq(`drop ${what}: edit mode, not connected, no permission asked`, await state(), { mode: 'edit', connected: false, perm: [], modal: false })
  }

  ok(!errs.length, 'no console errors', errs.slice(0, 5))
  await br.close(); process.exit(H.fails() ? 1 : 0)
})().catch(async (e) => { console.log('FAIL unhandled: ' + (e && e.stack || e)); await H.closeAll(); process.exit(1) })
