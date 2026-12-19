// Android soft keyboard (Gboard): keydown arrives as keyCode 229 / Unidentified,
// so block-boundary Backspace / Delete / Enter run through beforeinput.
const H = require('./lib/harness'), { ok, eq, fails } = H

const DOC = { format: 'offidia/notes', version: 1, docId: 'test-soft-key', title: 'T', home: 'p1', pages: [
  { id: 'p1', title: 'Tasks', icon: '', parent: null, blocks: [
    { id: 't1', type: 'todo', html: 'বাসন মাজার সাবান কিনতে হবে' },
    { id: 'h1', type: 'h3', html: '' },
    { id: 't2', type: 'todo', html: 'ISKCON Raj' },
  ] },
] }

async function sendSoft(page, blockId, offset, inputType, opts = {}) {
  return page.evaluate(({ blockId, offset, inputType, opts }) => {
    const el = document.querySelector(`[data-edit="${blockId}"]`)
    el.focus()
    const r = document.createRange()
    const t = el.firstChild
    if (t && t.nodeType === 3) r.setStart(t, Math.min(offset, t.length))
    else r.setStart(el, 0)
    r.collapse(true)
    const s = getSelection()
    s.removeAllRanges()
    s.addRange(r)
    // Simulate Gboard keydown (Unidentified, keyCode 229)
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Unidentified', keyCode: 229, bubbles: true, cancelable: true }))
    const ev = new InputEvent('beforeinput', {
      inputType,
      bubbles: true,
      cancelable: true,
      isComposing: !!opts.isComposing,
    })
    if (opts.nonCollapsedTarget && t && t.nodeType === 3) {
      const tr = document.createRange()
      tr.setStart(t, 0)
      tr.setEnd(t, Math.min(1, t.length))
      Object.defineProperty(ev, 'getTargetRanges', { value: () => [tr] })
    }
    el.dispatchEvent(ev)
    return { prevented: ev.defaultPrevented }
  }, { blockId, offset, inputType, opts })
}

;(async () => {
  const file = H.copy('offidia.html', 'full')
  const browser = await H.chromium.launch()
  const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true })
  await ctx.addInitScript(H.noPicker)
  const page = await ctx.newPage()
  page.setDefaultTimeout(20000)
  const errs = H.watchErrors(page)
  await page.goto(H.url(file))
  await page.waitForFunction(() => !!window.offidia)
  await page.evaluate((d) => window.offidia.loadDoc(JSON.stringify(d)), DOC)
  await page.click('.tree .tnode')
  await page.waitForFunction(() => document.body.classList.contains('side-hidden'))
  await page.evaluate(() => offidia.setMode('edit'))
  await page.waitForFunction(() => offidia.status().mode === 'edit')

  const blocks = () => page.evaluate(() => offidia.doc().pages.find((p) => p.id === 'p1').blocks.map((b) => ({ id: b.id, type: b.type, html: b.html || '' })))

  // 1. Mid-word soft backspace (offset > 0) must NOT convert todo to p
  let r = await sendSoft(page, 't2', 3, 'deleteContentBackward')
  ok(!r.prevented, 'mid-word deleteContentBackward is not prevented')
  eq('mid-word keeps todo type', (await blocks()).find((b) => b.id === 't2').type, 'todo')

  // 2. Non-collapsed targetRange (Bengali IME grapheme delete) at offset 0 must NOT convert todo
  r = await sendSoft(page, 't2', 0, 'deleteContentBackward', { nonCollapsedTarget: true })
  ok(!r.prevented, 'non-collapsed targetRange is not prevented')
  eq('non-collapsed targetRange keeps todo type', (await blocks()).find((b) => b.id === 't2').type, 'todo')

  // 3. Soft Backspace at offset 0 of todo t2 -> converts to paragraph 'p', text kept
  r = await sendSoft(page, 't2', 0, 'deleteContentBackward')
  ok(r.prevented, 'offset-0 soft backspace on todo prevented')
  let bs = await blocks()
  eq('todo t2 converted to p', bs.find((b) => b.id === 't2').type, 'p')
  eq('todo t2 text preserved', bs.find((b) => b.id === 't2').html, 'ISKCON Raj')

  // 4. Soft Backspace at offset 0 of empty h3 h1 -> converts to p
  r = await sendSoft(page, 'h1', 0, 'deleteContentBackward')
  ok(r.prevented, 'offset-0 soft backspace on empty h3 prevented')
  bs = await blocks()
  eq('h3 h1 converted to p', bs.find((b) => b.id === 'h1').type, 'p')

  // 5. Soft Backspace at offset 0 of empty p h1 -> deletes h1 (merges into t1)
  r = await sendSoft(page, 'h1', 0, 'deleteContentBackward')
  ok(r.prevented, 'offset-0 soft backspace on empty p merges/deletes')
  bs = await blocks()
  eq('block count dropped to 2', bs.length, 2)
  eq('t1 text untouched', bs[0].html, 'বাসন মাজার সাবান কিনতে হবে')
  eq('t2 still present', bs[1].html, 'ISKCON Raj')

  // 6. Soft Backspace on empty p created via soft Enter inside todo
  r = await sendSoft(page, 't1', 2, 'insertParagraph')
  ok(r.prevented, 'soft insertParagraph prevented')
  bs = await blocks()
  eq('insertParagraph split t1 into 2 todos', bs.length, 3)
  eq('new split block is todo', bs[1].type, 'todo')

  ok(!errs.length, 'no console errors', errs.slice(0, 5))
  await browser.close()
  process.exit(fails() ? 1 : 0)
})().catch(async (e) => { console.log('FAIL exception ' + e.message + '\n' + (e.stack || '')); process.exit(1) })
