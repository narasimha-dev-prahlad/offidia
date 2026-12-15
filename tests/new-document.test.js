// Document menu "New document…": start from an empty document, a standalone document with no file or cloud connection. Saving goes to a new file.
const H = require('./lib/harness'), { ok, eq } = H
;(async () => {
  const { browser, page, errs } = await H.open({ kind: 'full' })
  const st = () => page.evaluate(() => window.offidia.status())
  const doc = () => page.evaluate(() => window.offidia.doc())
  const modalTitle = () => page.evaluate(() => { const m = document.querySelector('.modal h2'); return m ? m.textContent : null })
  const modalText = () => page.evaluate(() => { const m = document.querySelector('.modal'); return m ? m.textContent : '' })
  const openDocMenu = async () => { await page.click('.ws-title'); await page.waitForSelector('.menu.doc-menu') }
  const startNew = async () => {
    await openDocMenu()
    await page.click('.menu.doc-menu .item:has-text("New document…")')
    await page.waitForSelector('.modal')
    const text = await modalText()
    await page.click('.modal .acts button:has-text("Start from blank")')
    await page.waitForFunction(() => !document.querySelector('.modal'))
    await page.waitForTimeout(80)
    return text
  }
  try {
    // Two fake files: the currently open file (this page's file) and the file "Save as a new File" will create. Reopened in a File API browser (hasFsa)
    await page.addInitScript(() => {
      window.showOpenFilePicker = async () => { throw new DOMException('no picker in tests', 'AbortError') }
      const disks = window.__disks = {}
      window.__fakeHandle = (name, text) => {
        disks[name] = { text, mod: Date.now() }
        return { kind: 'file', name, queryPermission: async () => 'granted', requestPermission: async () => 'granted',
          getFile: async () => new File([disks[name].text], name, { lastModified: disks[name].mod }),
          createWritable: async () => { let buf = ''; return { write: async (s) => { buf += s }, abort: async () => {}, close: async () => { disks[name].text = buf; disks[name].mod += 1000 } } } }
      }
      window.showSaveFilePicker = async (o) => { window.__saveOpts = o; return window.__fakeHandle('new-doc.html', '') }
    })
    await page.reload(); await page.waitForFunction(() => !!window.offidia); await page.waitForSelector('.page-title')
    ok(await page.evaluate(() => typeof window.showOpenFilePicker === 'function'), 'file pickers are available')
    const first = await doc()
    ok(await page.evaluate(() => window.offidia.attachHandle(window.__fakeHandle('mine.html', window.offidia.serialize()))), 'connected to a fake file')
    await page.evaluate(() => localStorage.setItem('offidia:cloud-link:' + window.offidia.doc().docId, JSON.stringify({ p: 'dropbox', id: 'id:x', name: 'cloud.html' })))
    await page.evaluate(() => window.offidia.setMode('edit')); await page.waitForSelector('body.editing')
    // Even when starting a new document with unsaved changes, finish writing to the connected file
    await page.evaluate(() => { const d = window.offidia.doc(); d.pages.push({ id: 'p-last', title: 'Latest Changed', icon: '', parent: null, blocks: [{ id: 'b-last', type: 'p', html: 'x' }] }); window.offidia.loadDoc(d) })
    ok((await st()).dirty, 'has an unsaved change before starting')

    await openDocMenu()
    const items = await page.evaluate(() => [...document.querySelectorAll('.menu.doc-menu > *')].map((e) => e.textContent.trim()))
    const sec = items.findIndex((t) => t === 'Document actions')
    ok(sec >= 0 && items[sec + 1].startsWith('New document…'), '"New document…" is the first item of the Document actions section', items)
    await page.keyboard.press('Escape')

    const text = await startNew()
    ok(text.includes('Start over from a blank document') && text.includes('mine.html'), 'the dialog explains a detached start and that the current file keeps its document', text)
    const d = await doc(), s = await st()
    ok(d.docId !== first.docId && d.pages.length === 1 && d.title === 'New document', 'a blank document with a new docId', { id: d.docId, pages: d.pages.length, title: d.title })
    ok(!s.connected && s.detached && s.mode === 'edit' && !s.dirty, 'not connected, detached, editing, nothing to save yet', s)
    const disk = await page.evaluate(() => window.__disks['mine.html'].text)
    ok(disk.includes('"p-last"') && disk.includes(first.docId), 'the original file got the last change and keeps its own document')
    ok(await page.evaluate(() => document.activeElement && document.activeElement.dataset.edit === 'title'), 'the caret is in the page title')
    ok((await st()).cloud === null, 'a legacy cloud link key is ignored (cloud storage removed)', s)
    await page.keyboard.press('Control+z'); await page.waitForTimeout(80)
    ok((await doc()).docId === d.docId && (await doc()).pages.length === 1, 'undo does not bring the old document back')

    // Saving the new document: status shows → "Save new document" (a new file, not this file)
    await page.keyboard.type('Newly written Document'); await page.waitForTimeout(400)
    ok((await st()).dirty, 'typing makes it dirty')
    await page.click('.status'); await page.waitForSelector('.modal')
    eq('status opens the new-document save dialog', await modalTitle(), 'Save new document')
    ok(!(await modalText()).includes('choose the HTML file'), 'it does not ask to pick the open HTML file')
    await page.click('.modal .acts button:has-text("Save as new file…")')
    await page.waitForFunction(() => window.offidia.status().connected)
    const s2 = await st()
    ok(s2.file === 'new-doc.html' && !s2.dirty, 'saved to the new file and connected to it', s2)
    eq('suggested file name follows the document title', await page.evaluate(() => window.__saveOpts.suggestedName), 'New document.html')
    const nd = await page.evaluate(() => window.__disks['new-doc.html'].text)
    ok(nd.includes(d.docId) && nd.includes('Newly written Document') && nd.includes('<script'), 'the new file is a full offidia HTML with the new document')
    ok((await page.evaluate(() => window.__disks['mine.html'].text)).includes(first.docId), 'the original file is untouched')
    await page.keyboard.press('Enter'); await page.keyboard.type('Body text'); await page.waitForTimeout(100)
    await page.evaluate(() => window.offidia.flush())
    ok((await page.evaluate(() => window.__disks['new-doc.html'].text)).includes('Body text'), 'later edits are saved to the new file')

    // "New document" again from an unconnected new document: unsaved changes remain as that document's draft
    const t2 = await startNew()
    ok(t2.includes('new-doc.html'), 'the dialog names the connected file', t2)
    const d3 = await doc()
    await page.keyboard.type('Third'); await page.waitForTimeout(400)
    ok((await st()).dirty && !(await st()).connected, 'third document: dirty and not connected')
    await startNew()
    ok(await page.evaluate((id) => { const v = JSON.parse(localStorage.getItem('offidia:draft:' + id) || 'null'); return !!v && v.body.includes('Third') }, d3.docId), 'unsaved changes are kept as a draft of that document')
    // Changing the language reopens the window: ask first for an unsaved new document
    await page.keyboard.type('Fourth'); await page.waitForTimeout(300)
    await openDocMenu(); await page.click('.menu.doc-menu .item:has-text("Language")'); await page.waitForTimeout(80)
    await page.click('.menu .item:has-text("English")'); await page.waitForSelector('.modal')
    eq('changing language asks first', await modalTitle(), 'Unsaved new document')
    await page.click('.modal .acts button:has-text("Cancel")'); await page.waitForTimeout(200)
    ok((await doc()).pages[0].title.includes('Fourth'), 'cancel keeps the new document on screen')
    // Starting in view mode still edits immediately without asking about connections
    await page.evaluate(() => window.offidia.setMode('view')); await page.waitForTimeout(80)
    await startNew()
    ok((await st()).mode === 'edit' && !(await page.$('.modal')), 'starting from view mode goes straight to editing')
    ok(!errs.length, 'no console errors', errs)
  } catch (e) {
    ok(false, 'test ran without throwing', e.stack || String(e))
  }
  await browser.close()
  process.exit(H.fails() ? 1 : 0)
})()
