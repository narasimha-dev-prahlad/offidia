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

  // ---- Type change panel: Change type button opens the option list, current type pressed, choosing converts ----
  await page.click('.dbpop .property-type-change')
  await page.waitForSelector('.dbpop .property-type-option')
  const opts = await ev(() => [...document.querySelectorAll('.dbpop .property-type-option')].map((b) => ({ type: b.dataset.type, pressed: b.getAttribute('aria-pressed'), icon: !!b.querySelector('svg.icn'), label: b.textContent.trim() })))
  ok(opts.length > 10 && opts.every((o) => o.icon), 'Type panel: every option has an SVG icon', opts.length)
  ok(opts.filter((o) => o.pressed === 'true').map((o) => o.type).join() === 'date', 'Type panel: current type (date) is pressed', opts.filter((o) => o.pressed === 'true'))
  ok(!opts.some((o) => /[◉☰◔📅☑🔗☏]/u.test(o.label)), 'Type panel: no glyph text in options', opts.map((o) => o.label).slice(0, 4))
  await page.click('.dbpop .property-type-option[data-type="text"]')
  await sleep(80)
  ok((await doc()).pages.find((p) => p.id === db).db.props.find((p) => p.id === 'c-help-date').type === 'text', 'Choosing from the panel changes the type')
  ok(!(await page.$('.dbpop .property-type-option')), 'Choosing closes the panel')
  ok(!!(await page.$('.dbpop')), 'Popover stays as is')

  // ---- Keyboard: Enter on Change type opens the panel, Enter on an option chooses, Esc closes the popover ----
  await page.keyboard.press('Escape'); await sleep(60)
  await page.click('.db-th[data-prop="c-help-date"]')
  await page.waitForSelector('.dbpop .property-type-change')
  await page.focus('.dbpop .property-type-change')
  await page.keyboard.press('Enter'); await sleep(60)
  ok(!!(await page.$('.dbpop .property-type-option[data-type="text"]')), 'Enter opens the type panel')
  await page.focus('.dbpop .property-type-option[data-type="date"]')
  await page.keyboard.press('Enter'); await sleep(80)
  ok((await doc()).pages.find((p) => p.id === db).db.props.find((p) => p.id === 'c-help-date').type === 'date', 'Enter on the date option restores the type')

  // ---- Clicking Change type again closes the panel ----
  await page.click('.dbpop .property-type-change'); await page.waitForSelector('.dbpop .property-type-option')
  await page.click('.dbpop .property-type-change'); await sleep(60)
  ok(!(await page.$('.dbpop .property-type-option')), 'Clicking Change type again closes the panel')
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
