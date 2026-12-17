// Pure-container folders: nested folders, child counts, creation from row menu / top New / folder footer.
const H = require('./lib/harness'), { ok, eq } = H
;(async () => {
  const { page, errs } = await H.open({ kind: 'empty', edit: true })
  const doc = () => page.evaluate(() => window.offidia.doc())
  const menuTexts = () => page.evaluate(() => [...document.querySelectorAll('.menu .item')].map((e) => e.textContent.trim()))
  const esc = async () => { await page.keyboard.press('Escape'); await page.waitForTimeout(60) }
  const rowBtn = (id) => page.evaluate((pid) => { const b = document.querySelector(`.tree .tnode[data-id="${pid}"] .ta button[title="Note menu"]`); if (b) b.click(); return !!b }, id)

  const P = (id, title, parent, extra = {}) => ({ id, title, icon: '', parent, blocks: [{ id: id + '-b1', type: 'p', html: '' }], ...extra })
  const loaded = await page.evaluate((pages) => window.offidia.loadDoc({ format: 'offidia/notes', version: 1, title: 'T', home: 'p1', pages }), [
    P('p1', 'Parent', null, { blocks: [{ id: 'p1-b1', type: 'p', html: 'Parent body' }, { id: 'p1-b2', type: 'page', page: 'c2' }] }),
    P('c1', 'Child one', 'p1'), P('c2', 'Child two', 'p1'),
    P('f1', 'Folder A', null, { folder: true }), P('f2', 'Folder B', 'f1', { folder: true }),
    P('n1', 'Deep note', 'f2'), P('n2', 'Folder note', 'f1'),
  ])
  ok(loaded, 'loadDoc crafted folder doc')
  await page.evaluate(() => { location.hash = '#p/p1' }); await page.waitForTimeout(120)
  let d = await doc()
  const byId = (id) => d.pages.find((p) => p.id === id)
  ok(byId('f1').folder === true && byId('f2').folder === true && !byId('c1').folder, 'normalize: folder flag kept on folders only', d.pages.map((p) => [p.id, p.folder]))

  // Sidebar badges: direct children only (f1: f2+n2 = 2; p1: c1+c2 = 2). Expand f1 to see f2 (badge 1 = n1).
  const badge = async (id) => page.evaluate((pid) => { const e = document.querySelector(`.tree .tnode[data-id="${pid}"] .tn-count`); return e ? e.textContent : null }, id)
  eq('badge: p1 direct count', await badge('p1'), '2')
  eq('badge: f1 direct count', await badge('f1'), '2')
  await page.click('.tree .tnode[data-id="f1"] .tw'); await page.waitForTimeout(80)
  eq('badge: f2 direct count (grandchild not counted on f1)', await badge('f2'), '1')
  ok(await badge('n1') === null, 'badge: leaf note has no badge')

  // Badge visibility: hidden at rest, shown on row hover (desktop); the count is also in the row … menu.
  const badgeCss = (prop) => page.evaluate((pr) => { const e = document.querySelector('.tree .tnode[data-id="p1"] .tn-count'); return e && getComputedStyle(e)[pr] }, prop)
  await page.mouse.move(5, 5); await page.waitForTimeout(60)
  eq('badge: hidden at rest on desktop', await badgeCss('opacity'), '0')
  await page.hover('.tree .tnode[data-id="p1"]'); await page.waitForTimeout(60)
  eq('badge: shown on row hover', await badgeCss('opacity'), '1')
  ok(await rowBtn('p1'), 'badge: Note menu button clickable')
  await page.waitForTimeout(80)
  eq('badge: count in … menu', await page.evaluate(() => (document.querySelector('.menu .sec') || {}).textContent || ''), '2 sub-notes')
  await esc()
  await page.setViewportSize({ width: 390, height: 700 }); await page.waitForTimeout(80)
  eq('badge: never shown on mobile width', await badgeCss('display'), 'none')
  await page.setViewportSize({ width: 1300, height: 900 }); await page.waitForTimeout(80)

  // Open folder f1: contents list, blocks hidden.
  await page.click('.tree .tnode[data-id="f1"]'); await page.waitForTimeout(120)
  const kids = await page.evaluate(() => [...document.querySelectorAll('.folder-kids .tnode')].map((e) => e.querySelector('.tt').textContent))
  eq('folder opens as child list', kids, ['Folder B', 'Folder note'])
  ok(await page.evaluate(() => { const b = document.querySelector('.blocks'); return b && b.hidden }), 'folder: block editor hidden')
  ok(await page.evaluate(() => [...document.querySelectorAll('.folder-kids .tn-count')].map((e) => e.textContent).join(',') === '1'), 'folder list: row badge shows own child count')

  // Footer buttons in edit mode create inside the folder.
  await page.click('.folder-new-btn:has-text("New folder")'); await page.waitForTimeout(150)
  d = await doc()
  const nf = d.pages.find((p) => p.parent === 'f1' && p.folder && p.id !== 'f2')
  ok(!!nf, 'folder footer: New folder created inside f1', d.pages.map((p) => [p.id, p.parent, p.folder]))
  ok(await page.evaluate((id) => location.hash === '#p/' + id, nf.id), 'folder footer: new folder opened')

  // Normal parent page: derived sub-notes list, deduped against its page block (c2 held, c1 listed).
  await page.evaluate(() => { location.hash = '#p/p1' }); await page.waitForTimeout(120)
  const sub = await page.evaluate(() => ({ head: (document.querySelector('.sub-notes-head') || {}).textContent || '', rows: [...document.querySelectorAll('.sub-notes .tnode .tt')].map((e) => e.textContent) }))
  eq('parent page: sub-notes heading count', sub.head, '1 sub-note')
  eq('parent page: only unreferenced child listed', sub.rows, ['Child one'])

  // Row + button: opens a chooser menu, never adds directly.
  await page.evaluate(() => window.offidia.setMode('edit')); await page.waitForTimeout(80)
  const beforePlus = (await doc()).pages.length
  await page.hover('.tree .tnode[data-id="p1"]'); await page.waitForTimeout(60); await page.locator('.tree .tnode[data-id="p1"] .ta button[title="Add sub-note or folder"]').click(); await page.waitForTimeout(120)
  eq('row + menu: items', (await menuTexts()).filter((t) => /Add/.test(t)), ['Add sub-note', 'Add folder'])
  await esc()
  eq('row + menu: opening it adds nothing', (await doc()).pages.length, beforePlus)
  await page.hover('.tree .tnode[data-id="p1"]'); await page.waitForTimeout(60); await page.locator('.tree .tnode[data-id="p1"] .ta button[title="Add sub-note or folder"]').click(); await page.waitForTimeout(120)
  await page.click('.menu .item:has-text("Add folder")'); await page.waitForTimeout(200)
  d = await doc()
  ok(d.pages.some((p) => p.parent === 'p1' && p.folder), 'row + menu: Add folder creates a folder under p1', d.pages.map((p) => [p.id, p.parent, p.folder]))
  await esc()

  // View mode row menu: create actions present (previously only Copy link / Open in new tab).
  await page.evaluate(() => window.offidia.setMode('view')); await page.waitForTimeout(100)
  ok(await rowBtn('p1'), 'view mode: Note menu button clickable')
  await page.waitForTimeout(80)
  const vt = await menuTexts()
  ok(['Add sub-note', 'Add folder', 'Copy link', 'Open in new tab'].every((w) => vt.some((t) => t.includes(w))), 'view mode menu: sub-note + folder + extras', vt)
  await page.click('.menu .item:has-text("Add folder")'); await page.waitForTimeout(250)
  d = await doc()
  const sf = d.pages.find((p) => p.parent === 'p1' && p.folder)
  ok(!!sf, 'view mode: Add folder creates folder under p1 (entering edit)', [sf && sf.id, await page.evaluate(() => document.body.classList.contains('editing'))])
  await esc()

  // Top New menu offers New folder at top level.
  await page.click('.side-new'); await page.waitForTimeout(80)
  const nt = await menuTexts()
  ok(nt.some((t) => t.includes('New folder')), 'top New menu: New folder item', nt)
  await page.click('.menu .item:has-text("New folder")'); await page.waitForTimeout(200)
  d = await doc()
  ok(d.pages.some((p) => p.folder && !p.parent), 'top New: top-level folder created', d.pages.filter((p) => p.folder).map((p) => [p.id, p.parent]))

  // Normalize: folder page loses its reminder.
  const loaded2 = await page.evaluate(() => window.offidia.loadDoc({ format: 'offidia/notes', version: 1, title: 'T', home: 'fx', pages: [{ id: 'fx', title: 'F', icon: '', parent: null, folder: true, remind: { date: '2027-01-01', rm: '1d' }, blocks: [{ id: 'fx-b1', type: 'p', html: '' }] }] }))
  d = await doc()
  ok(loaded2 && d.pages[0].folder === true && !d.pages[0].remind, 'normalize: folder kept, reminder stripped', d.pages[0])

  // Normalize: folder stripped under a database and under its rows.
  const dbsrc = { id: 'd1', title: 'DB', icon: '', parent: null, db: { props: [{ id: 'title', name: 'Name', type: 'title' }], views: [] }, blocks: [] }
  const row = { id: 'r1', title: 'row', icon: '', parent: 'd1', props: {}, blocks: [] }
  const loaded3 = await page.evaluate((pages) => window.offidia.loadDoc({ format: 'offidia/notes', version: 1, title: 'T', home: 'd1', pages }), [
    dbsrc, row,
    { id: 'fd', title: 'F under db', icon: '', parent: 'd1', folder: true, blocks: [] },
    { id: 'fr', title: 'F under row', icon: '', parent: 'r1', folder: true, blocks: [] },
  ])
  d = await doc()
  ok(loaded3 && !d.pages.find((p) => p.id === 'fd').folder && !d.pages.find((p) => p.id === 'fr').folder, 'normalize: folder stripped under a database and under a row', d.pages.map((p) => [p.id, p.folder]))

  ok(!errs.length, 'no page errors', errs)
  await H.closeAll()
  process.exit(H.fails() ? 1 : 0)
})().catch((e) => { console.error(e); process.exit(1) })
