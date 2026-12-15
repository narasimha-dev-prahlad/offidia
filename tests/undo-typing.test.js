// Undo after typing: must return to the pre-typing state (empty block, block with text, pressed immediately and pressed a moment later), then redo.
const H = require('./lib/harness'), { ok } = H
;(async () => {
  const { browser, page, errs } = await H.open({ kind: 'empty', edit: true })
  const fresh = async (first = '', second = 'End text') => {
    ok(await page.evaluate(([first, second]) => window.offidia.loadDoc({ format: 'offidia/notes', version: 1, title: 't', home: 'p1', pages: [{ id: 'p1', title: 'Test', parent: null, blocks: [{ id: 'b1', type: 'p', html: first }, { id: 'b2', type: 'p', html: second }] }] }), [first, second]), 'loadDoc')
    await page.waitForSelector('.blk[data-id="b1"] .txt')
  }
  const html = () => page.evaluate(() => window.offidia.doc().pages[0].blocks.map((b) => b.html))
  const undo = async () => { await page.keyboard.press('Control+z'); await page.waitForTimeout(100) }
  const redo = async () => { await page.keyboard.press('Control+Shift+z'); await page.waitForTimeout(100) }

  // Type in an empty block → undo a moment later
  await fresh()
  await page.click('.blk[data-id="b1"] .txt'); await page.keyboard.type('Hello hello'); await page.waitForTimeout(1200)
  let h = await html()
  ok(h[0] === 'Hello hello', 'typing reaches model', h)
  await undo(); h = await html()
  ok(h[0] === '' && h[1] === 'End text', 'empty block: undo after typing restores the empty block', h)
  await redo(); h = await html()
  ok(h[0] === 'Hello hello', 'empty block: redo brings the typed text back', h)
  await undo()
  await page.keyboard.type('abc def'); await page.waitForTimeout(1200); await undo(); h = await html()
  ok(h[0] === '' && h[1] === 'End text', 'empty block: type again → undo restores the empty block', h)

  // Type at the end of a block that had text → undo
  await fresh()
  await page.click('.blk[data-id="b2"] .txt'); await page.keyboard.press('End'); await page.keyboard.type(' Add'); await page.waitForTimeout(1200)
  h = await html()
  ok(h[1] === 'End text Add', 'append reaches model', h)
  await undo(); h = await html()
  ok(h[1] === 'End text' && h[0] === '', 'existing text: undo after appending restores the original text', h)

  // Undo immediately after typing (before the save delay ends)
  await fresh()
  await page.click('.blk[data-id="b2"] .txt'); await page.keyboard.press('End'); await page.keyboard.type('XY'); await undo(); h = await html()
  ok(h[1] === 'End text' && h.length === 2, 'existing text: immediate undo restores the original text', h)
  ok((await page.locator('.blk[data-id="b2"] .txt').innerText().catch(() => null)) === 'End text', 'existing text: screen matches the model after undo')

  await fresh('Front text', '<br>End text')
  await page.locator('[data-edit="b2"]').evaluate((el) => {
    el.focus()
    getSelection().collapse(el.lastChild, 0)
  })
  await page.keyboard.press('Backspace')
  h = await html()
  ok(h.length === 2 && h[0] === 'Front text' && h[1] === 'End text', 'Backspace removes a leading line break before merging blocks', h)

  await fresh('Front text<br>', 'End text')
  await page.locator('[data-edit="b1"]').evaluate((el) => {
    el.focus()
    getSelection().collapse(el.firstChild, el.firstChild.length)
  })
  await page.keyboard.press('Delete')
  h = await html()
  ok(h.length === 2 && h[0] === 'Front text' && h[1] === 'End text', 'Delete removes a trailing line break before merging blocks', h)

  await fresh('Front text', 'End text')
  await page.click('[data-edit="b1"]')
  await page.keyboard.press('End')
  await page.keyboard.press('Shift+Enter')
  h = await html()
  ok(h.length === 2 && h[0] === 'Front text\n', 'Shift+Enter saves exactly one line break at the end', h)
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('Delete')
  h = await html()
  ok(h.length === 2 && h[0] === 'Front text', 'one Delete removes the terminal soft break', h)
  await page.keyboard.press('Delete')
  h = await html()
  ok(h.length === 1 && h[0] === 'Front textEnd text', 'Delete at the actual block edge merges the next block', h)

  // Same in a starter-document quote block (a page with mixed formatting)
  const T2 = await H.open({ name: 'start.html', hash: '#p/p-demo', edit: true })
  const q = () => T2.page.evaluate(() => { const b = window.offidia.doc().pages.find((p) => p.id === 'p-demo').blocks.find((b) => b.type === 'quote'); return b && b.html })
  const q0 = await q()
  ok(typeof q0 === 'string' && q0.length > 0, 'start doc: quote block present', q0)
  await T2.page.locator('.blk[data-type="quote"] .txt').first().click(); await T2.page.keyboard.press('End'); await T2.page.keyboard.type(' Add'); await T2.page.waitForTimeout(1200)
  ok((await q()) === q0 + ' Add', 'start doc: append reaches model', await q())
  await T2.page.keyboard.press('Control+z'); await T2.page.waitForTimeout(100)
  ok((await q()) === q0, 'start doc: undo after appending restores the quote', await q())

  ok(!errs.length && !T2.errs.length, 'no console errors', [...errs, ...T2.errs].slice(0, 5))
  await H.closeAll(); process.exit(H.fails() ? 1 : 0)
})()
