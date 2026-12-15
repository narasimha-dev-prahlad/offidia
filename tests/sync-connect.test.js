// Connect to a file (sync-connect.js): choosing where to save is separate from reconciling content.
// If identical, just connect; if only the screen changed, save the screen; otherwise show file and screen side by side and ask which way to reconcile.
// The connect guidance only varies its other paths (edit without connecting · download a copy) by where it was opened from (edit · Ctrl+S · menu), and shows the order.
const H = require('./lib/harness'), { ok, eq } = H

// Create a fake file handle in app scope: HTML holding the document block text (body). Writing changes st.text and increments st.writes
const FAKE = `window.__mk = (name, body, mod = 1000) => {
  const st = { text: '<!DOCTYPE html><html><head><title>t</title><script type="application/offidia+json" id="offidia-doc">\\n' + body + '\\n</' + 'script></head><body></body></html>', mod, writes: 0 }
  const handle = { kind: 'file', name, queryPermission: async () => 'granted', requestPermission: async () => 'granted',
    getFile: async () => new File([st.text], name, { lastModified: st.mod }),
    createWritable: async () => { let buf = ''; return { write: async (d) => { buf = typeof d === 'string' ? d : await d.text() }, close: async () => { st.text = buf; st.mod += 1000; st.writes++ }, abort: async () => {} } } }
  window.__st = st
  return handle
}
// Document block text of the modified starting document: fn(doc) mutates doc
window.__edited = (fn) => { const d = parseDocText(BOOT_BLOCK); fn(d); return docText(d) }
window.__diskDoc = () => parseDocText(extractDocBlock(window.__st.text))
window.__dirtyScreen = (title) => { checkpoint(); S.doc.pages.find((p) => p.id === S.doc.home).title = title; touched() }
'ready'`

;(async () => {
  const T = await H.open({ kind: 'full+hook' })
  const { page } = T
  const ev = (s) => page.evaluate((x) => window.__ev(x), s)
  const reset = async () => { await ev('S.reloading = true'); await page.reload(); await page.waitForFunction(() => !!window.offidia); await ev(FAKE) }
  const toastText = () => page.evaluate(() => (document.querySelector('.toast:not([hidden])') || {}).textContent || '')
  const hasModal = () => page.evaluate(() => !!document.querySelector('.modal-back'))
  // Call without waiting for adopt(…, interactive) (handle the dialog first, then the result)
  const start = (expr) => page.evaluate((x) => { window.__done = undefined; window.__p = window.__ev(x).then((v) => { window.__done = v; return v }) }, expr)
  const result = () => page.evaluate(() => window.__p)
  const sides = () => page.evaluate(() => [...document.querySelectorAll('.modal .sc-side')].map((e) => ({ side: e.dataset.side, tag: e.querySelector('.sc-tag').textContent, newer: !!e.querySelector('.sc-newer') })))
  const buttons = () => page.evaluate(() => [...document.querySelectorAll('.modal .acts button')].map((b) => b.textContent + (b.classList.contains('primary') ? '*' : '')))
  await ev(FAKE)
  const homeTitle = await ev('pageById(S.doc.home).title')

  // ---- 1. Content identical: connect without asking. Write nothing ----
  eq('same: connects without asking', await ev(`adopt(__mk('offidia.html', BOOT_BLOCK), true)`), true)
  eq('same: no dialog, nothing written', [await hasModal(), await ev('__st.writes'), await ev('!!F.handle')], [false, 0, true])
  ok(/Connected to offidia\.html\. Edits are saved to it in real time/.test(await toastText()), 'same: toast says it is connected and saving live', await toastText())

  // ---- 2. File is as this screen opened it, only the screen changed: save the screen changes without asking ----
  await reset()
  await ev(`__dirtyScreen('MARK-SCREEN')`)
  eq('mine: connects without asking', await ev(`adopt(__mk('offidia.html', BOOT_BLOCK), true)`), true)
  eq('mine: no dialog', await hasModal(), false)
  await page.waitForFunction(() => window.__ev('__st.writes > 0 && !dirty()'))
  eq('mine: my change written to the file', await ev('__diskDoc().pages.find((p) => p.id === S.doc.home).title'), 'MARK-SCREEN')
  ok(/Saved your unsaved changes to offidia\.html and connected/.test(await toastText()), 'mine: toast says the unsaved changes were saved', await toastText())

  // ---- 3. Only the file changed (after this screen opened): show side by side, recommend loading it ----
  await reset()
  await start(`adopt(__mk('offidia.html', __edited((d) => { d.pages.find((p) => p.id === d.home).title = 'MARK-DISK'; d.pages.push({ id: 'p-new-disk', title: 'MARK-NEW', icon: '', parent: null, blocks: [] }); d.modified = new Date(Date.now() + 60000).toISOString() })), true)`)
  await page.waitForSelector('.modal h2:text-is("The file and the screen differ")')
  eq('file changed: sides tagged (file changed · no unsaved changes), file is newer', await sides(),
    [{ side: 'file', tag: 'Changed since this note was opened', newer: true }, { side: 'screen', tag: 'No unsaved changes', newer: false }])
  const diff = await page.textContent('.modal .sc-diff')
  ok(/Only in the file: 1 note/.test(diff) && /MARK-NEW/.test(diff) && /Different in both: 1 note/.test(diff), 'file changed: page diff lists the new and the changed page', diff)
  ok(/offidia\.html changed after this note was opened\. There are no unsaved changes on screen/.test(await page.textContent('.modal .sc-lead')), 'file changed: lead explains why loading is right', await page.textContent('.modal .sc-lead'))
  eq('file changed: load is the recommended (primary, focused) button', [await buttons(), await page.evaluate(() => document.activeElement.textContent)],
    [['Cancel', 'Overwrite the file with the screen', 'Load file contents*'], 'Load file contents'])
  eq('file changed: not connected while asking', await ev('!!F.handle'), false)
  await page.click('.modal .acts button:has-text("Load file contents")')
  eq('file changed: connected', await result(), true)
  eq('file changed: screen shows the file, nothing written', [await ev('pageById(S.doc.home).title'), await ev(`!!pageById('p-new-disk')`), await ev('__st.writes'), await ev('dirty()')], ['MARK-DISK', true, 0, false])
  ok(/Loaded the contents of offidia\.html and connected/.test(await toastText()), 'file changed: toast says it loaded and how to undo', await toastText())

  // ---- 4. Both changed: ask with no recommendation. Overwrite puts the screen into the file ----
  await reset()
  await ev(`__dirtyScreen('MARK-MINE')`)
  await start(`adopt(__mk('offidia.html', __edited((d) => { d.pages.find((p) => p.id === d.home).title = 'MARK-THEIRS' })), true)`)
  await page.waitForSelector('.modal h2:text-is("The file and the screen differ")')
  eq('both: sides tagged', (await sides()).map((s) => s.tag), ['Changed since this note was opened', 'Unsaved changes'])
  eq('both: no recommended button', (await buttons()).some((b) => b.endsWith('*')), false)
  ok(/there are unsaved changes on screen too/.test(await page.textContent('.modal .sc-lead')), 'both: lead warns that one side is lost', await page.textContent('.modal .sc-lead'))
  await page.click('.modal .acts button:has-text("Overwrite the file with the screen")')
  eq('both: connected', await result(), true)
  await page.waitForFunction(() => window.__ev('__st.writes > 0 && !dirty()'))
  eq('both: the file now holds the screen', await ev('__diskDoc().pages.find((p) => p.id === S.doc.home).title'), 'MARK-MINE')
  ok(/Overwrote offidia\.html with what’s on screen and connected/.test(await toastText()), 'both: toast says the file was overwritten', await toastText())

  // ---- 5. Cancel: neither connect nor change anything ----
  await reset()
  await start(`adopt(__mk('offidia.html', __edited((d) => { d.pages.find((p) => p.id === d.home).title = 'MARK-X' })), true)`)
  await page.waitForSelector('.modal .sc-sides')
  await page.keyboard.press('Escape')
  eq('cancel: not connected, screen and file untouched', [await result(), await ev('!!F.handle'), await ev('pageById(S.doc.home).title'), await ev('__st.writes')], [false, false, homeTitle, 0])

  // ---- 6. File holding another document: different title, page differences not shown ----
  await start(`adopt(__mk('other.html', __edited((d) => { d.docId = 'other-doc'; d.title = 'MARK-OTHER-DOC' })), true)`)
  await page.waitForSelector('.modal h2:text-is("This file contains a different document")')
  eq('other doc: file tagged as a different document, no page diff', [(await sides())[0].tag, await page.evaluate(() => !!document.querySelector('.modal .sc-diff'))], ['Different document', false])
  ok(/contains a different document \(“MARK-OTHER-DOC”\)/.test(await page.textContent('.modal .sc-lead')), 'other doc: lead names the other document', await page.textContent('.modal .sc-lead'))
  eq('other doc: no recommended button', (await buttons()).some((b) => b.endsWith('*')), false)
  await page.keyboard.press('Escape')
  eq('other doc: cancelled', await result(), false)

  // ---- 7. Reconnecting to the remembered file (own): if only the screen changed, save without asking (previously wrongly asked "File has changed") ----
  await reset()
  await ev(`__dirtyScreen('MARK-OWN')`)
  eq('own: reconnects without asking', await ev(`adopt(__mk('offidia.html', BOOT_BLOCK), true, false, true)`), true)
  eq('own: no dialog', await hasModal(), false)
  await page.waitForFunction(() => window.__ev('__st.writes > 0 && !dirty()'))
  eq('own: change saved', await ev('__diskDoc().pages.find((p) => p.id === S.doc.home).title'), 'MARK-OWN')

  // ---- 8. Non-interactive connect: in a situation that needs asking, do not connect ----
  await reset()
  await ev(`__dirtyScreen('MARK-QUIET')`)
  eq('quiet: both changed → not connected, no dialog', [await ev(`adopt(__mk('offidia.html', __edited((d) => { d.pages.find((p) => p.id === d.home).title = 'MARK-T' })), false)`), await hasModal()], [false, false])

  // ---- 9. Connect guidance: body is one line (choose this file); other paths depend on where it was opened from ----
  await reset()
  const guide = async (why) => {
    await start(`connectFlow('${why}')`)
    await page.waitForSelector('.modal h2:text-is("Save to this file in real time")')
    const r = { body: await page.evaluate(() => [...document.querySelector('.modal .sc-form').children].map((e) => e.tagName + ':' + e.textContent)), buttons: await buttons() }
    await page.keyboard.press('Escape')
    r.result = await result()
    return r
  }
  const g = await guide('edit')
  eq('guide: body is one line naming this file, then the way to import other files', g.body, ['P:Choose offidia.html, the file that’s open now, and your edits are saved to it in real time.', 'P:To open other files such as Markdown or Word, use Import… — they come into this document as notes.'])
  eq('guide from edit: Edit without connecting', g.buttons, ['Cancel', 'Edit without connecting', 'Cloud…', 'Choose file…*'])
  eq('guide: cancel returns null', g.result, null)
  eq('guide from Ctrl+S: Download a copy instead', (await guide('save')).buttons, ['Cancel', 'Download a copy', 'Cloud…', 'Choose file…*'])
  eq('guide from menu/status: no other way', (await guide('connect')).buttons, ['Cancel', 'Cloud…', 'Choose file…*'])
  await ev(`__dirtyScreen('MARK-G')`)
  eq('guide: still one line (+ import line) when the screen is dirty', (await guide('connect')).body.length, 2)
  await start(`connectFlow('save')`)
  await page.waitForSelector('.modal .acts button:has-text("Download a copy")')
  await page.click('.modal .acts button:has-text("Download a copy")')
  eq('guide: Download a copy returns false (caller downloads)', await result(), false)
  // New document (S.detached, document menu "New document…"): guidance to save as a new file, not this file. Other paths follow the same rules
  // (Ctrl+S downloads a copy when it gets false, so showing "Edit without connecting" on Ctrl+S would download against the clicker's intent)
  await ev('S.detached = true')
  const nd = async (why) => {
    await start(`connectFlow('${why}')`)
    await page.waitForSelector('.modal h2:text-is("Save new document")')
    const b = await buttons()
    await page.keyboard.press('Escape'); await result()
    return b
  }
  eq('new doc from Ctrl+S: Download a copy, not Edit without connecting', await nd('save'), ['Cancel', 'Download a copy', 'Cloud…', 'Save as new file…*'])
  eq('new doc from edit: Edit without connecting', await nd('edit'), ['Cancel', 'Edit without connecting', 'Cloud…', 'Save as new file…*'])
  eq('new doc from menu/status: no other way', await nd('connect'), ['Cancel', 'Cloud…', 'Save as new file…*'])
  await ev('S.detached = false')

  await page.screenshot({ path: H.tmp('shot-sync-connect.png') })
  ok(!T.errs.length, 'no console errors', T.errs.slice(0, 6))

  // ---- 10. Ctrl+S in a writable browser: cancelling the guidance downloads nothing ----
  const B = await H.chromium.launch()
  const ctx = await B.newContext({ viewport: { width: 1300, height: 900 }, acceptDownloads: true })
  const cp = await ctx.newPage(); cp.setDefaultTimeout(8000)
  await cp.goto(H.url(H.copy('fsa.html', 'full')))
  await cp.waitForFunction(() => !!window.offidia)
  if (await cp.evaluate(() => typeof window.showOpenFilePicker === 'function')) {
    let downloads = 0
    cp.on('download', () => { downloads++ })
    await cp.keyboard.press('Control+s')
    await cp.waitForSelector('.modal .acts button:has-text("Download a copy")')
    await cp.keyboard.press('Escape')
    await cp.waitForTimeout(600)
    eq('Ctrl+S: cancel downloads nothing', downloads, 0)
    await cp.keyboard.press('Control+s')
    await cp.waitForSelector('.modal .acts button:has-text("Download a copy")')
    const [dl] = await Promise.all([cp.waitForEvent('download'), cp.click('.modal .acts button:has-text("Download a copy")')])
    ok(/\.html$/.test(dl.suggestedFilename()), 'Ctrl+S: Download a copy downloads the HTML', dl.suggestedFilename())
  } else ok(true, 'Ctrl+S: (skipped: this Chromium has no showOpenFilePicker)')

  await H.closeAll(); process.exit(H.fails() ? 1 : 0)
})()
