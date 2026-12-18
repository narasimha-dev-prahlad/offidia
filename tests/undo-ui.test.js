// Undo/redo surfaces: topbar buttons + floating bar state and labels, Ctrl+Z after ticking a to-do (checkbox focused).
const { open } = require('./lib/core-env')
;(async () => {
  const { page, ok, load, blocks, ev, done } = await open()
  const html = async (id) => (await blocks()).find((b) => b.id === id).html
  const waitUi = async () => { await page.waitForTimeout(450) } // 250ms debounce in undoUiUpdate
  const fresh = async (bl) => { await load(bl); await ev('S.undo.length = 0; S.redo.length = 0; endRun()'); await waitUi() }
  // Typing enables Undo with a describing title; floating bar shows the same; buttons actually undo/redo
  await fresh([{ id: 'a', type: 'p', html: '' }])
  ok(await ev(`document.querySelector('.undo-btn')?.disabled === true`), 'undo button disabled with empty stack')
  await page.click('[data-edit="a"]'); await page.keyboard.type('hello'); await page.waitForTimeout(1200); await waitUi()
  const state = await ev(`(() => { const b = document.querySelector('.undo-btn'), bar = document.querySelector('.undo-bar'); return { dis: b?.disabled, title: b?.title, barHidden: bar?.hidden, barText: bar?.textContent.trim(), rbDis: document.querySelector('.redo-btn')?.disabled } })()`)
  ok(state.dis === false, 'undo button enabled after typing', state)
  ok(/Undo:/.test(state.title || ''), 'undo button title previews the step', state.title)
  ok(state.barHidden === false && state.barText.length > 0, 'floating bar visible with label', state)
  await page.click('.undo-btn'); await page.waitForTimeout(150)
  ok(await html('a') === '', 'topbar Undo button undoes typing', await html('a'))
  await waitUi()
  ok(await ev(`document.querySelector('.redo-btn')?.disabled === false`), 'redo enabled after undo')
  await page.click('.undo-bar-btn[aria-label^="Redo"]'); await page.waitForTimeout(150)
  ok(await html('a') === 'hello', 'floating Redo button reapplies', await html('a'))
  // Ctrl+Z right after ticking a to-do (focus stays on the checkbox) must undo the tick
  await fresh([{ id: 't', type: 'todo', html: 'Task one' }])
  await page.click('.blk[data-id="t"] .marker input'); await page.waitForTimeout(150)
  ok(await ev(`pageById('p1').blocks[0].checked === true`), 'ticked')
  await page.keyboard.press('Control+z'); await page.waitForTimeout(150)
  ok(await ev(`!pageById('p1').blocks[0].checked`), 'Ctrl+Z undoes tick while checkbox focused', await ev(`pageById('p1').blocks[0].checked`))
  await done()
})()
