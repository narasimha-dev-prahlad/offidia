// Icon · select field: screen icons render as one set of SVG, and <select> opens as an app menu instead of the OS list
const H = require('./lib/harness'), { ok } = H

;(async () => {
  const { browser, page, errs } = await H.open({ hash: '#p/p-help-tasks', edit: true })
  const ev = (fn, arg) => page.evaluate(fn, arg)
  const sleep = (ms) => page.waitForTimeout(ms)
  const doc = () => ev(() => window.offidia.doc())
  const db = 'p-help-tasks'

  // ---- Screen icons: SVG, not glyphs ----
  ok(await ev(() => [...document.querySelectorAll('.side-btn .si, .side-header>.tb-btn')].every((s) => s.querySelector('svg.icn') && !s.textContent.trim())), 'Sidebar buttons: Icons are SVG')
  ok(await ev(() => [...document.querySelectorAll('.topbar>.tb-btn')].every((b) => b.querySelector('svg.icn') && !b.textContent.trim())), 'Top bar buttons are SVG')
  ok(await ev(() => { const th = [...document.querySelectorAll('.db-th .pi')]; return th.length > 2 && th.every((s) => s.querySelector('svg.icn') && !s.textContent.trim()) }), 'Table header Properties: Icons are SVG')
  ok(await ev(() => [...document.querySelectorAll('.db-tab .vi')].every((s) => s.querySelector('svg.icn'))), 'Views tab: Icons are SVG')
  ok(await ev(() => { const s = document.querySelector('.tree .tnode .tw svg'); return !!s && s.getBoundingClientRect().width > 0 }), 'Tree expand arrows are SVG')

  // ---- Property menu: action button text starts in one vertical line (fixed-width icon cell) ----
  await page.click('.db-th[data-prop="c-help-date"]')
  await page.waitForSelector('.dbpop .acts .pb')
  const xs = await ev(() => [...document.querySelectorAll('.dbpop .acts .pb')].map((b) => {
    const r = document.createRange(), t = [...b.childNodes].find((n) => n.nodeType === 3 && n.textContent.trim())
    if (!t) return null
    r.selectNodeContents(t); return Math.round(r.getBoundingClientRect().left)
  }))
  ok(xs.length >= 5 && xs.every((x) => x != null && Math.abs(x - xs[0]) <= 1), 'Properties menu: Action Text Starts with position matches', xs)
  ok(await ev(() => [...document.querySelectorAll('.dbpop .acts .pb .bi')].every((s) => s.querySelector('svg.icn'))), 'Properties menu: Icons cell is SVG')

  // ---- Type select field: click opens app menu, current value checked, choosing fires change ----
  const sel = '.dbpop select'
  ok(await ev((s) => document.querySelector(s).classList.contains('has-ic'), sel), 'Closed type field also has Icons')
  await page.click(sel)
  await page.waitForSelector('.menu.menu-sel')
  const m = await ev(() => {
    const items = [...document.querySelectorAll('.menu-sel .item')]
    return { n: items.length, icons: items.filter((i) => i.querySelector('.ic svg.icn')).length,
      checked: items.filter((i) => i.getAttribute('aria-checked') === 'true').map((i) => i.querySelector('.lb').textContent),
      glyph: items.some((i) => /[◉☰◔📅☑🔗☏🕒Σ⇄⌕📎▸№]/u.test(i.textContent)) }
  })
  ok(m.n > 10 && m.icons === m.n, 'Type list: every row has SVG Icons', m)
  ok(m.checked.length === 1 && m.checked[0] === 'Date', 'Type list: current value (Date) is checked', m.checked)
  ok(!m.glyph, 'Type list: no Symbols Text mixed in', m)
  ok(await ev(() => { const a = document.querySelector('.menu-sel'), b = document.querySelector('.dbpop'); return +getComputedStyle(a).zIndex > +getComputedStyle(b).zIndex }), 'Type list appears above the popover')
  await page.click('.menu-sel .item:has-text("Text")')
  await sleep(80)
  ok((await doc()).pages.find((p) => p.id === db).db.props.find((p) => p.id === 'c-help-date').type === 'text', 'Choosing from the list changes the type')
  ok(!(await page.$('.menu-sel')), 'Choosing closes the list')
  ok(!!(await page.$('.dbpop')), 'Popover stays as is')
  await page.selectOption(sel, 'date'); await sleep(80) // restore

  // ---- Keyboard: Enter opens, arrows + Enter choose, Esc closes only the list ----
  await page.keyboard.press('Escape'); await sleep(60)
  await page.click('.db-th[data-prop="c-help-date"]')
  await page.waitForSelector(sel)
  ok(await ev((s) => document.querySelector(s).value, sel) === 'date', 'Type field reopened after restoring is Date', await ev((s) => document.querySelector(s).value, sel))
  await page.focus(sel)
  await page.keyboard.press('Enter')
  ok(!!(await page.waitForSelector('.menu.menu-sel').catch(() => null)), 'Enter opens it')
  await page.keyboard.press('Escape'); await sleep(60)
  ok(!(await page.$('.menu-sel')) && !!(await page.$('.dbpop')), 'Esc closes only the list')
  await page.focus(sel)
  await page.keyboard.press('Alt+ArrowDown')
  await page.waitForSelector('.menu.menu-sel')
  await page.keyboard.press('ArrowDown'); await page.keyboard.press('Enter'); await sleep(80)
  ok((await doc()).pages.find((p) => p.id === db).db.props.find((p) => p.id === 'c-help-date').type === 'checkbox', 'Arrows + Enter select the next type (Checkbox)', (await doc()).pages.find((p) => p.id === db).db.props.find((p) => p.id === 'c-help-date').type)
  await page.selectOption(sel, 'date'); await sleep(80) // restore
  await page.keyboard.press('Escape'); await sleep(60)

  // ---- Clicking again closes it · selectOption (automation) still works ----
  await page.click('.db-th[data-prop="c-help-date"]')
  await page.waitForSelector(sel)
  await page.click(sel); await page.waitForSelector('.menu.menu-sel')
  await page.click(sel); await sleep(60)
  ok(!(await page.$('.menu-sel')), 'Clicking the open field again closes it')
  await page.selectOption(sel, 'number'); await sleep(80)
  ok((await doc()).pages.find((p) => p.id === db).db.props.find((p) => p.id === 'c-help-date').type === 'number', 'selectOption also changes it')
  await page.selectOption(sel, 'date'); await sleep(80) // restore
  await page.keyboard.press('Escape'); await sleep(60)

  // ---- Select field inside a dialog: list above the dialog, Esc closes only the list ----
  await page.click('.ws-name'); await page.click('.menu .item:has-text("Export")')
  await page.waitForSelector('.modal-back select')
  const ms = '.modal-back select'
  await page.click(ms)
  await page.waitForSelector('.menu.menu-sel')
  ok(await ev(() => +getComputedStyle(document.querySelector('.menu-sel')).zIndex > +getComputedStyle(document.querySelector('.modal-back')).zIndex), 'List appears above the dialog')
  const before = await ev((s) => document.querySelector(s).value, ms)
  const other = await ev((s) => [...document.querySelector(s).options].find((o) => !o.selected && !o.disabled).textContent, ms)
  await page.click(`.menu-sel .item:has-text("${other}")`); await sleep(60)
  ok(await ev((s) => document.querySelector(s).value, ms) !== before, 'Choosing inside the dialog changes the value')
  await page.click(ms); await page.waitForSelector('.menu.menu-sel')
  await page.keyboard.press('Escape'); await sleep(60)
  ok(!(await page.$('.menu-sel')) && !!(await page.$('.modal-back')), 'Esc inside the dialog closes only the list')
  await page.keyboard.press('Escape'); await sleep(60)

  // ---- Menu icons: no glyphs remain in the icon cells of Slash, Block menu, and More ----
  await ev(() => { location.hash = '#p/p-demo' }); await sleep(200)
  // Elements whose icon cell still holds a character (symbol). Color swatches are intentional, so excluded
  const glyphLeft = () => ev(() => [...document.querySelectorAll('.menu .item .ic')].filter((s) => s.firstChild && s.firstChild.nodeType === 3 && s.textContent.trim()).map((s) => s.textContent.trim()))
  await page.click('.topbar .tb-btn[title="More"]'); await page.waitForSelector('.menu')
  ok((await glyphLeft()).length === 0, 'More menu: all Icons are SVG', await glyphLeft())
  await page.keyboard.press('Escape'); await sleep(60)
  const p1 = page.locator('.blocks > .blk[data-type=p] [contenteditable]').first()
  await p1.click(); await page.keyboard.press('End'); await page.keyboard.press('Enter'); await page.keyboard.type('/')
  await page.waitForSelector('.menu.menu-slash')
  const slashLeft = await ev(async () => {
    const m = document.querySelector('.menu-slash'), out = new Set()
    for (let i = 0; i < 40; i++) { for (const s of m.querySelectorAll('.item .ic')) if (s.firstChild && s.firstChild.nodeType === 3 && s.textContent.trim()) out.add(s.textContent.trim()); m.scrollTop += 200; await new Promise((r) => setTimeout(r, 10)) }
    return [...out]
  })
  ok(slashLeft.length === 0, 'Slash menu: all Icons are SVG', slashLeft)
  await page.keyboard.press('Escape'); await sleep(60)
  await page.hover('.blocks > .blk[data-type=quote]'); await sleep(80)
  await page.click('.gutter .g-handle'); await page.waitForSelector('.menu')
  ok((await glyphLeft()).length === 0, 'Blocks menu: all Icons are SVG', await glyphLeft())
  await page.keyboard.press('Escape')

  ok(errs.length === 0, 'No errors', errs)
  console.log(H.fails() ? `FAILS ${H.fails()}` : 'ALL OK')
  await browser.close()
})().catch((e) => { console.error(e); process.exit(1) })
