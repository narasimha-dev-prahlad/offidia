// Sidebar sections (like Notion): hovering a head row shows ↗ · ••• · +, clicking the head folds/unfolds (including the Pages section),
// section menu (sort · visible count · move up/down · hide from sidebar), "More" for overflow rows, library (tabs · search · sort · add back)
const H = require('./lib/harness'), { ok, eq } = H
;(async () => {
  const { browser, page, errs } = await H.open({ kind: 'empty+hook', edit: true })
  const ev = (f, a) => page.evaluate(f, a)
  const app = (src) => page.evaluate((s) => window.__ev(s), src) // evaluate in app scope
  const cur = () => ev(() => decodeURIComponent(location.hash.slice(3)))
  const secs = () => ev(() => [...document.querySelectorAll('.side-scroll > .side-sec')].map((s) => s.dataset.sec))
  const treeTop = () => ev(() => [...document.querySelectorAll('.tree .tnode[data-id]')].filter((n) => n.style.getPropertyValue('--d') === '0').map((n) => n.dataset.id))
  const head = (sec) => `.side-label[data-sec="${sec}"]`
  const menuItems = () => ev(() => [...document.querySelectorAll('.menu .item')].map((r) => ({ t: r.querySelector('.lb').firstChild.textContent, off: r.classList.contains('off'), on: r.getAttribute('aria-checked') === 'true' })))
  const openSecMenu = async (sec) => { await page.hover(head(sec)); await page.click(`${head(sec)} .sl-menu`) }
  const pick = async (label) => { await page.click(`.menu .item:has(.lb:text-is("${label}"))`) }

  // Setup: 7 more top-level pages (distinct modified times), two favorites
  await app(`commit(() => {
    for (let i = 1; i <= 7; i++) { const p = newPage('Add ' + i); p.id = 'x' + i; p.updated = new Date(Date.UTC(2026, 0, i)).toISOString(); S.doc.pages.push(p) }
  })`)
  await page.click('.fav-btn')
  await page.click('.tree .tnode[data-id="p-demo"]'); await page.click('.fav-btn')
  await app(`pageById('p-start').updated = new Date(Date.UTC(2025, 0, 1)).toISOString()`) // Turning Favorites on changes the current page's modified time: start with the oldest page
  eq('Sections: Recent · Pages order (Favorites lives in Library)', await secs(), ['recent', 'pages'])
  ok(await ev(() => getComputedStyle(document.querySelector('.side-scroll')).overflowY === 'auto' && [...document.querySelectorAll('.side-sec, .tree')].every((el) => getComputedStyle(el).overflowY === 'visible')), 'Sections live in one scroll area')

  // Head row: buttons hidden normally, appear with the background on hover
  const look = (sec) => ev((s) => { const el = document.querySelector(s); return { bg: getComputedStyle(el).backgroundColor, a: getComputedStyle(el.querySelector('.sl-a')).opacity, fold: getComputedStyle(el.querySelector('.fold')).opacity,
    btns: [...el.querySelectorAll('.sl-a button')].filter((b) => getComputedStyle(b).display !== 'none').map((b) => b.title) } }, head(sec))
  await page.mouse.move(700, 450)
  let l = await look('pages')
  ok(l.a === '0' && l.fold === '0' && l.bg === 'rgba(0, 0, 0, 0)', 'Head row: buttons and arrow hidden, no background normally', l)
  await page.hover(head('pages')); await page.waitForTimeout(200)
  l = await look('pages')
  ok(l.a === '1' && l.fold === '1' && l.bg !== 'rgba(0, 0, 0, 0)', 'Head row: background, arrow, and buttons appear on hover', l)
  eq('Pages head: ↗ · ••• · +', l.btns, ['Open in Library', 'Section options', 'New note'])

  // Fold/unfold the Pages section (remembered in the browser)
  await page.click(head('pages'))
  ok(await ev(() => !document.querySelector('.side-sec[data-sec="pages"] .tree') && !document.querySelector('.side-sec[data-sec="pages"] .tnode')), 'Clicking the Pages head folds the tree')
  ok(await ev(() => document.querySelector('.side-label[data-sec="pages"] .sl-name').getAttribute('aria-expanded')) === 'false', 'Folded head: aria-expanded=false')
  ok(await ev(() => JSON.parse(localStorage.getItem('offidia:side-fold')).pages === true), 'Fold state remembered')
  // While folded, Rename in the right-click menu attaches at the clicked position, not a nonexistent tree row
  const recentRow = await page.locator('.side-sec[data-sec="recent"] .tnode[data-id="p-start"]').boundingBox()
  await page.mouse.click(recentRow.x + 80, recentRow.y + 15, { button: 'right' })
  await page.click('.menu .item:has-text("Rename")')
  const popTop = await ev(() => { const p = document.querySelector('.dbpop'); return p ? p.getBoundingClientRect().top : -1 })
  ok(popTop > recentRow.y, 'Rename window at the clicked spot instead of the folded tree', { popTop, row: recentRow.y })
  await page.keyboard.press('Escape')
  await page.click(head('pages'))
  ok(await ev(() => !!document.querySelector('.side-sec[data-sec="pages"] > .tree .tnode[data-id="p-start"]')), 'Clicking again unfolds the tree')

  // Header Favorites button → Library (Favorites tab)
  await page.click('.side-header .side-fav')
  await page.waitForSelector('.modal.lib')
  ok(await ev(() => document.querySelector('.lib-tabs [aria-selected="true"]').dataset.sec) === 'fav', 'Header Favorites: Library opens on Favorites tab')
  eq('Library Favorites: favorites order', await ev(() => [...document.querySelectorAll('.lib-row')].map((r) => r.dataset.id)), ['p-start', 'p-demo'])
  await page.click('.lib-tabs [data-sec="pages"]')
  const all = await ev(() => [...document.querySelectorAll('.lib-row')].map((r) => r.dataset.id))
  ok(all.length === 10 && all.includes('x7') && all.includes('p-demo'), 'Library Pages: tree all pages (includes descendants)', all)
  await page.fill('.lib input[type="search"]', 'Add 3')
  eq('Library: Search by title', await ev(() => [...document.querySelectorAll('.lib-row')].map((r) => r.dataset.id)), ['x3'])
  ok(await ev(() => document.querySelector('.lib-row mark').textContent) === 'Add', 'Found word shown')
  await page.fill('.lib input[type="search"]', '')
  await page.selectOption('.lib select', 'edited')
  const byEdit = await ev(() => [...document.querySelectorAll('.lib-row')].map((r) => r.dataset.id))
  ok(byEdit[0] === 'p-demo' && byEdit.indexOf('x7') < byEdit.indexOf('x6') && byEdit.indexOf('x2') < byEdit.indexOf('x1') && byEdit.at(-1) === 'p-start', 'Library: Last edited', byEdit)
  await page.selectOption('.lib select', 'name')
  ok(await ev(() => { const t = [...document.querySelectorAll('.lib-row .main b')].map((b) => b.textContent); return t.join() === [...t].sort((a, b) => a.localeCompare(b, 'ko', { numeric: true })).join() }), 'Library: Name')
  await page.focus('.lib input[type="search"]')
  await page.keyboard.press('ArrowDown')
  const second = await ev(() => document.querySelectorAll('.lib-row')[1].dataset.id)
  ok(await ev(() => document.querySelectorAll('.lib-row')[1].classList.contains('active')), 'Next row with ↓')
  await page.keyboard.press('Enter')
  ok(await cur() === second && !(await page.$('.modal.lib')), 'Enter opens that page and closes Library', await cur())

  // Section menu: Pages section
  await openSecMenu('pages')
  let items = await menuItems()
  eq('Page Section options', items.map((i) => i.t), ['Sort', 'Show', 'Move up', 'Move down', 'Hide from sidebar'])
  ok(items[3].off && !items[2].off, 'Last section: Move down is off')
  ok(await ev(() => document.querySelector('.side-label[data-sec="pages"] .sl-menu').getAttribute('aria-expanded')) === 'true', 'Head row stays on while its menu is open')
  await pick('Sort')
  items = await menuItems()
  eq('Sort pick: Manual is default', items.map((i) => [i.t, i.on]), [['Manual', true], ['Last edited', false]])
  await pick('Last edited')
  eq('Last edited order: top-level pages by modified time', (await treeTop()).slice(0, 3), ['x7', 'x6', 'x5'])
  ok((await treeTop()).at(-1) === 'p-start', 'Oldest-edited page last')
  ok(await ev(() => JSON.parse(localStorage.getItem('offidia:side-secs')).sort.pages === 'edited'), 'Sort remembered')
  await openSecMenu('pages'); await pick('Sort'); await pick('Manual')
  eq('Manual: back to document order', (await treeTop()).slice(0, 2), ['p-start', 'x1'])

  // Visible count → "More"
  await openSecMenu('pages'); await pick('Show')
  eq('Show pick: All is default for Pages', (await menuItems()).map((i) => [i.t, i.on]), [['5 items', false], ['10 items', false], ['15 items', false], ['20 items', false], ['All', true]])
  await pick('5 items')
  eq('Show 5: only five top-level rows', await treeTop(), ['p-start', 'x1', 'x2', 'x3', 'x4'])
  ok(await ev(() => document.querySelector('.tree .side-more').textContent) === '3 more', '"More" row announces the overflow count')
  await page.click('.tree .side-more')
  await page.waitForSelector('.modal.lib')
  ok(await ev(() => document.querySelector('.lib-tabs [aria-selected="true"]').dataset.sec) === 'pages', '"More" goes to that Library section')
  await page.keyboard.press('Escape')
  await openSecMenu('pages'); await pick('Show'); await pick('All')
  ok(await ev(() => !document.querySelector('.tree .side-more')) && (await treeTop()).length === 8, 'All: "More" disappears')

  // Recent section: 5 by default
  for (const id of ['x1', 'x2', 'x3', 'x4', 'x5', 'x6', 'x7']) await page.click(`.tree .tnode[data-id="${id}"]`)
  const recent = await ev(() => [...document.querySelectorAll('.side-sec[data-sec="recent"] .tnode')].map((n) => n.dataset.id))
  eq('Recent: five rows excluding the current page', recent, ['x6', 'x5', 'x4', 'x3', 'x2'])
  ok(await ev(() => /^\d+ more$/.test(document.querySelector('.side-sec[data-sec="recent"] .side-more').textContent)), 'Recent also has "More"')

  // Move up/down
  await openSecMenu('recent')
  ok((await menuItems())[1].off, 'Top-level section: Move up is off')
  await pick('Move down')
  eq('Move down: Recent moves below Pages', await secs(), ['pages', 'recent'])
  await openSecMenu('recent'); await pick('Move up')
  eq('Move up: Recent moves back above Pages', await secs(), ['recent', 'pages'])
  ok(await ev(() => !!document.querySelector('.side-sec[data-sec="pages"] > .tree .tnode')), 'Tree intact in the moved Pages section')

  // Hide from sidebar → undo, add back from Library
  await openSecMenu('recent'); await pick('Hide from sidebar')
  eq('Hide: Recent section disappears', await secs(), ['pages'])
  ok((await ev(() => document.querySelector('.toast').textContent)).includes('add it back from Library'), 'Toast after hiding')
  await page.click('.toast .toast-act')
  eq('Undo: back in place', await secs(), ['recent', 'pages'])
  await openSecMenu('pages'); await pick('Hide from sidebar')
  eq('Pages section can also be hidden', await secs(), ['recent'])
  await page.click('.side-header .tb-btn.side-lib')
  await page.waitForSelector('.modal.lib')
  eq('Library tabs in section order', await ev(() => [...document.querySelectorAll('.lib-tabs button')].map((b) => b.dataset.sec)), ['fav', 'recent', 'pages', 'archived'])
  await page.click('.lib-tabs [data-sec="pages"]')
  ok(await ev(() => document.querySelector('.lib-pin').textContent) === 'Add to sidebar', 'Hidden section tab: Add to sidebar button')
  await page.click('.lib-pin')
  ok(await ev(() => document.querySelector('.lib-pin').textContent) === 'Hide from sidebar', 'Adding changes the button')
  // Library star: toggle favorite
  await page.hover('.lib-row[data-id="x3"]')
  await page.click('.lib-row[data-id="x3"] .lib-star')
  ok(await app(`isFav(pageById('x3'))`) && await ev(() => document.querySelector('.lib-row[data-id="x3"] .lib-star').classList.contains('on')), 'Favorite via the library star')
  await page.keyboard.press('Escape')
  eq('Re-added section back in its original place', await secs(), ['recent', 'pages'])
  await page.click('.side-header .side-fav')
  await page.waitForSelector('.modal.lib')
  ok(await ev(() => !!document.querySelector('.lib-row[data-id="x3"]')), 'Starred page listed in Library Favorites')
  await page.keyboard.press('Escape')
  await page.waitForSelector('.modal.lib', { state: 'detached' })

  // Pages head +: new page at top level
  const n0 = await app('S.doc.pages.length')
  await page.hover(head('pages')); await page.click(`${head('pages')} [title="New note"]`)
  ok(await app('S.doc.pages.length') === n0 + 1 && await app('!curPage().parent'), '+: creates and opens a new note at top level')

  // View mode: + hidden, ↗ · ••• unchanged
  await ev(() => offidia.setMode('view'))
  await page.waitForFunction(() => offidia.status().mode === 'view')
  await page.hover(head('pages')); await page.waitForTimeout(150)
  eq('View mode: New note button hidden', (await look('pages')).btns, ['Open in Library', 'Section options'])
  await ev(() => offidia.setMode('edit'))

  // Header icon buttons: New · Search · Library · Favorites on the right of .side-header (Assistant is display:none on desktop, Recent button gone)
  eq('Header buttons', await ev(() => [...document.querySelectorAll('.side-header>.tb-btn')].filter((b) => getComputedStyle(b).display !== 'none').map((b) => b.getAttribute('aria-label') || b.title)), ['New', 'Search', 'Library', 'Tasks', 'Favorites'])
  ok(await ev(() => !document.querySelector('.side-btn.side-lib') && ![...document.querySelectorAll('.side-btn')].some((b) => b.textContent.includes('Search'))), 'Old Search/Library sidebar rows gone')
  eq('Pages section labeled Notes', await ev(() => document.querySelector('.side-label[data-sec="pages"] .sl-name').textContent), 'Notes')
  await page.click('.side-header .side-hsearch')
  await page.waitForSelector('.modal.search')
  await page.keyboard.press('Escape')
  await page.waitForSelector('.modal.search', { state: 'detached' })
  ok(await ev(() => !document.querySelector('.side-header .side-recent')), 'Recent header button gone')
  ok(await ev(() => !!document.querySelector('.side-header .side-ai')), 'Assistant header tile present (hidden on desktop)')

  // Narrow sidebar: Library/Favorites collapse into the ⋯ menu, Search (and Assistant tile) stay out
  await ev(() => document.querySelector('.sidebar').style.setProperty('--side-w', '170px'))
  await page.waitForTimeout(400)
  eq('Narrow sidebar header', await ev(() => ['.side-lib', '.side-fav', '.side-hmore', '.side-hsearch', '.side-ai'].map((s) => document.querySelector('.side-header ' + s).hidden)), [true, true, false, false, false])
  await page.click('.side-header .side-hmore')
  await page.waitForSelector('.menu')
  eq('Overflow menu items', (await menuItems()).map((i) => i.t), ['Library', 'Tasks', 'Favorites'])
  await pick('Favorites')
  await page.waitForSelector('.modal.lib')
  ok(await ev(() => document.querySelector('.lib-tabs [aria-selected="true"]').dataset.sec) === 'fav', 'Overflow Favorites opens Library Favorites tab')
  await page.keyboard.press('Escape')
  await page.waitForSelector('.modal.lib', { state: 'detached' })
  await ev(() => document.querySelector('.sidebar').style.setProperty('--side-w', '250px'))
  await page.waitForTimeout(400)
  ok(await ev(() => !document.querySelector('.side-header .side-fav').hidden), 'Wide sidebar: header buttons back')

  ok(!errs.length, 'no page errors', errs)
  await H.closeAll(); process.exit(H.fails() ? 1 : 0)
})().catch((e) => { console.error(e); process.exit(1) })
