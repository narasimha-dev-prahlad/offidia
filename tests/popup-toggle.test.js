// Pressing the button that opened an expanded popup again only closes it (ui-menu.js popRepress).
// Previously the document mousedown closed the popup, then the button click (pointerup for handles) reopened it at once, replaying only the opening motion.
// Menus · DB popovers · icon picker · equation window · date chips · handle menus · format-bar color, and whether a third press reopens.
const H = require('./lib/harness'), { ok } = H
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const DOC = {
  format: 'offidia/notes', version: 1, title: 'Popup Toggle', home: 'a',
  pages: [
    { id: 'a', title: 'First Page', icon: '📘', parent: null, blocks: [
      { id: 'p1', type: 'p', html: 'One paragraph <span data-tex="a^2">a^2</span> end <time data-date="2026-12-20">x</time> after' },
      { id: 'p2', type: 'p', html: 'Paragraph with selectable Text' },
      { id: 'dbb', type: 'database', db: 'db1' }] },
    { id: 'db1', title: 'Table', parent: 'a', blocks: [], db: {
      props: [{ id: 'title', name: 'Name', type: 'title' }, { id: 'st', name: 'Status', type: 'select', options: [{ id: 'o1', name: 'One', color: 'blue' }] }, { id: 'dt', name: 'Date', type: 'date' }],
      views: [{ id: 'v1', name: 'Table', type: 'table' }, { id: 'v2', name: 'Board', type: 'board' }] } },
    { id: 'r1', title: 'Row', parent: 'db1', props: {}, blocks: [] },
  ],
}

;(async () => {
  const { browser, page, errs } = await H.open({ edit: true })
  await page.evaluate((d) => { window.offidia.loadDoc(d); location.hash = '#p/a' }, DOC)
  await sleep(400)
  // How often menus, popovers, and equation windows attach to body (increases on reopen)
  await page.evaluate(() => {
    window.__adds = 0
    new MutationObserver((rs) => { for (const r of rs) for (const n of r.addedNodes) if (n.nodeType === 1 && n.matches('.menu, .dbpop, .texpop')) window.__adds++ }).observe(document.body, { childList: true })
  })
  const open = () => page.evaluate(() => !!document.querySelector('body > .menu, body > .dbpop, body > .texpop'))
  const zero = () => page.evaluate(() => { window.__adds = 0 })
  const adds = () => page.evaluate(() => window.__adds)
  const reset = async () => { await page.keyboard.press('Escape'); await page.mouse.click(1250, 880); await sleep(150) }
  const press = async (sel, before) => { if (before) await before(); await page.click(sel); await sleep(60) }
  const twice = async (name, sel, before) => {
    await press(sel, before)
    const first = await open()
    await zero()
    await press(sel, before)
    const second = await open(), n = await adds()
    ok(first && !second && n === 0, `${name}: pressing again while open only closes it (does not reopen)`, { first, second, adds: n })
    await press(sel, before)
    ok(await open(), `${name}: the next press reopens it`)
    await reset()
  }

  await twice('Top bar More', 'button[title="More"]')
  await twice('Sidebar document menu', '.ws-name')
  await twice('Sidebar page menu', '.tnode[data-id="a"] button[title="Note menu"]', () => page.hover('.tnode[data-id="a"]'))
  await twice('Block handle (opens on pointerup)', '.gutter .g-handle', () => page.hover('.blk[data-id="p1"]'))
  await twice('Page icon picker', '.page-icon')
  await twice('Inline equation window', '.imath')
  await twice('Date chip', '.blk[data-id="p1"] time')
  await twice('DB select field', '.db-tr[data-row="r1"] [data-prop="st"]')
  await twice('DB date field', '.db-tr[data-row="r1"] [data-prop="dt"]')
  await twice('DB column header', '.db-th[data-prop="st"] .pn')
  await twice('DB Filter', '.db-filter')
  await press('.db-sort')
  await twice('DB sort badge', '.db-sort-add')
  await press('.db-sort')
  await twice('DB View settings', '.db-more')
  await twice('DB Add view', '.db-tab.add')
  await twice('DB current view tab', '.db-tab.on')
  await press('.db-bar-menu')
  await page.click('.menu .item:has-text("New from template")'); await sleep(60)
  ok(await open(), 'DB Templates: opens from bar menu New from template')
  await reset()

  // Even when a menu item reopens a menu in place (a toggle item), the opening button closes that menu
  await press('button[title="More"]')
  await page.click('.menu .item:has-text("Small text")'); await sleep(60)
  const reopened = await open()
  await zero()
  await press('button[title="More"]')
  ok(reopened && !(await open()) && (await adds()) === 0, 'More: pressing the button again only closes it even after toggling an item', { reopened })
  await reset()

  // Menu opened by a button inside a popup: format-bar color
  await page.evaluate(() => {
    const t = document.querySelector('.blk[data-id="p2"] [data-edit]').firstChild, r = document.createRange()
    r.setStart(t, 0); r.setEnd(t, 5); getSelection().removeAllRanges(); getSelection().addRange(r)
  })
  await page.waitForSelector('.fmtbar')
  const found = await page.evaluate(() => { const b = [...document.querySelectorAll('.fmtbar button')].find((x) => /color/i.test(x.title || '')); if (b) b.dataset.t = 'color'; return !!b })
  ok(found, 'Format bar has a color button')
  if (found) {
    await press('.fmtbar button[data-t="color"]')
    const f1 = await open()
    await zero()
    await press('.fmtbar button[data-t="color"]')
    ok(f1 && !(await open()) && (await adds()) === 0, 'Format bar color: pressing again while open only closes it', { f1 })
    ok(await page.evaluate(() => !!document.querySelector('.fmtbar')), 'Format bar color: format bar stays as is')
    await press('.fmtbar button[data-t="color"]')
    ok(await open(), 'Format bar color: the next press reopens it')
  }
  await reset()

  // A menu opened by keyboard also closes when the opening button is pressed with the mouse
  await page.focus('button[title="More"]')
  await page.keyboard.press('Enter'); await sleep(60)
  const kb = await open()
  await zero()
  await press('button[title="More"]')
  ok(kb && !(await open()) && (await adds()) === 0, 'More opened by keyboard: pressing the button only closes it', { kb })
  await reset()

  // Pressing another button switches to that button's popup (not blocked)
  await press('.db-filter')
  await press('.db-more')
  ok(await page.evaluate(() => !!document.querySelector('body > .dbpop')), 'Another button opens its own popup even when one is open')
  await reset()

  ok(!errs.length, 'No page errors', errs)
  await browser.close()
  process.exit(H.fails() ? 1 : 0)
})().catch((e) => { console.log('FAIL exception: ' + (e && e.stack || e)); process.exit(1) })
