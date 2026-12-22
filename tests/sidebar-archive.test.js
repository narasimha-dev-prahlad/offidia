// Sidebar row menu: Archive + Move to trash (confirm first, lands in Trash, never permanent delete here).
const H = require('./lib/harness'), { ok } = H
;(async () => {
  const { page, errs } = await H.open({ kind: 'empty' }) // view mode by default
  const doc = () => page.evaluate(() => window.offidia.doc())
  const menuTexts = () => page.evaluate(() => [...document.querySelectorAll('.menu .item')].map((e) => e.textContent.trim()))
  const rowBtn = (id, secSel = '.tree') => page.evaluate(([pid, sel]) => { const b = document.querySelector(`${sel} .tnode[data-id="${pid}"] .ta button[title="Note menu"]`); if (b) b.click(); return !!b }, [id, secSel])
  const openMenu = async (id, secSel) => { ok(await rowBtn(id, secSel), 'row menu opens ' + id); await page.waitForTimeout(120) }
  const expand = async (childId) => { if (!(await page.$(`.tree .tnode[data-id="${childId}"]`))) { await page.click('.tree .tnode[data-id="p1"] .tw'); await page.waitForTimeout(150) } } // Open parent p1's twisty only when the child row is still hidden
  const P = (id, title, parent) => ({ id, title, icon: '', parent, blocks: [{ id: id + '-b1', type: 'p', html: title + ' body' }] })

  await page.evaluate((pages) => window.offidia.loadDoc({ format: 'offidia/notes', version: 1, title: 'T', home: 'p1', pages }),
    [P('p1', 'Parent', null), P('v1', 'ViewTarget', 'p1'), P('t1', 'CancelTarget', 'p1'), P('t2', 'TrashTarget', 'p1'), P('a1', 'ArchiveTarget', 'p1'), P('ac', 'ArchiveChild', 'a1'), { id: 'td1', title: 'TodoTarget', icon: '', parent: 'p1', blocks: [{ id: 'td1-b1', type: 'todo', html: 'Buy milk' }] }])
  await expand('v1')
  await page.evaluate(() => window.offidia.setMode('view')); await page.waitForTimeout(120)

  // 1. View-mode row menu: Archive + Move to trash, no bare Delete. Archiving from view enters edit first.
  await openMenu('v1')
  const vt = await menuTexts()
  ok(vt.some((t) => t.includes('Archive')) && vt.some((t) => t.includes('Move to trash')) && !vt.some((t) => t === 'Delete' || t.endsWith('Delete')), 'view menu: Archive + Move to trash, no Delete', vt)
  await page.screenshot({ path: H.tmp('archive-menu.png') })
  await page.locator('.menu .item', { hasText: 'Archive' }).click(); await page.waitForTimeout(300)
  let d = await doc()
  ok(d.pages.find((p) => p.id === 'v1')?.archived === true && !(await page.$('.tree .tnode[data-id="v1"]')), 'view Archive: flag set, row hidden from tree')

  // 2. Home page (view mode again): no Archive item, Move to trash still present.
  await page.evaluate(() => window.offidia.setMode('view')); await page.waitForTimeout(120)
  await openMenu('p1')
  const ht = await menuTexts()
  ok(!ht.some((t) => t.includes('Archive')) && ht.some((t) => t.includes('Move to trash')), 'home menu: Archive hidden, Move to trash present', ht)
  await page.keyboard.press('Escape'); await page.waitForTimeout(100)

  // 3. Cancel keeps the note (view-mode Move to trash: enters edit, then confirms).
  await openMenu('t1')
  await page.locator('.menu .item', { hasText: 'Move to trash' }).click(); await page.waitForTimeout(200)
  ok(await page.$('.modal-back'), 'trash confirm modal shown')
  await page.locator('.modal .acts button', { hasText: 'Cancel' }).click(); await page.waitForTimeout(150)
  d = await doc()
  ok(d.pages.some((p) => p.id === 't1') && !(d.trash || []).some((t) => t.root === 't1') && (await page.$('.tree .tnode[data-id="t1"]')), 'cancel: note still live in tree')

  // 4. Confirm moves to Trash (restorable), row gone.
  await openMenu('t2')
  await page.locator('.menu .item', { hasText: 'Move to trash' }).click(); await page.waitForTimeout(200)
  await page.locator('.modal .acts button.danger').click(); await page.waitForTimeout(300)
  d = await doc()
  ok(!d.pages.some((p) => p.id === 't2') && d.trash?.some((t) => t.root === 't2') && (await page.evaluate(() => window.offidia.isTrashed('t2'))) && !(await page.$('.tree .tnode[data-id="t2"]')), 'confirm: in trash, hidden from tree')

  // 5. Archive a page with a child: subtree hidden, root listed once under Archived.
  await page.evaluate(() => window.offidia.setMode('edit')); await expand('a1')
  await openMenu('a1')
  await page.locator('.menu .item', { hasText: 'Archive' }).click(); await page.waitForTimeout(300)
  d = await doc()
  ok(d.pages.find((p) => p.id === 'a1')?.archived === true && !d.pages.find((p) => p.id === 'ac')?.archived, 'archived: flag on root only')
  ok(!(await page.$('.tree .tnode[data-id="a1"]')) && !(await page.$('.tree .tnode[data-id="ac"]')), 'archived: page+child hidden from tree')
  ok(!(await page.$('.side-sec[data-sec="archived"]')) && !(await page.$('.side-scroll .tnode[data-id="a1"]')), 'archived: no Archived section or row in sidebar')
  await page.click('.side-header .side-lib'); await page.waitForSelector('.modal.lib')
  await page.click('.lib-tabs [data-sec="archived"]')
  ok(await page.$('.lib-row[data-id="a1"]') && !(await page.$('.lib-row[data-id="ac"]')), 'archived: root listed in Library Archived tab only')
  ok(await page.evaluate(() => document.querySelector('.lib-pin').hidden), 'Library Archived: no sidebar pin')
  await page.keyboard.press('Escape'); await page.waitForSelector('.modal.lib', { state: 'detached' })
  await page.hover('.side-label[data-sec="pages"]'); await page.click('.side-label[data-sec="pages"] .sl-menu'); await page.waitForTimeout(150)
  ok(await page.evaluate(() => [...document.querySelectorAll('.menu .item')].find((r) => r.textContent.includes('Move down'))?.classList.contains('off')), 'archived hidden from sidebar: Pages Move down stays off')
  await page.keyboard.press('Escape'); await page.waitForTimeout(100)

  // 6. Search excludes archived subtree (positive control first: a live term does find its note).
  await page.keyboard.press('Control+p'); await page.keyboard.type('CancelTarget'); await page.waitForTimeout(300)
  ok(await page.evaluate(() => [...document.querySelectorAll('.res')].some((e) => e.textContent.includes('CancelTarget'))), 'search finds live note (control)')
  await page.keyboard.press('Control+a'); await page.keyboard.type('ArchiveChild'); await page.waitForTimeout(300)
  ok(await page.evaluate(() => [...document.querySelectorAll('.res')].every((e) => !e.textContent.includes('ArchiveChild'))), 'search excludes archived child')
  await page.keyboard.press('Escape'); await page.waitForTimeout(100)

  // 7. Unarchive from the archived note's topbar menu restores the tree row.
  await page.click('.side-header .side-lib'); await page.waitForSelector('.modal.lib')
  await page.click('.lib-tabs [data-sec="archived"]'); await page.click('.lib-row[data-id="a1"]'); await page.waitForTimeout(300)
  await page.locator('.topbar button[title="More"]').click(); await page.waitForTimeout(200)
  await page.locator('.menu .item', { hasText: 'Unarchive' }).click(); await page.waitForTimeout(300)
  d = await doc()
  ok(!d.pages.find((p) => p.id === 'a1')?.archived && (await page.$('.tree .tnode[data-id="a1"]')), 'unarchive: flag cleared, back in tree')

  // 8. Topbar ⋯ menu (openMoreMenu) on the open page: Archive + Move to trash, view and edit mode, note and to-do page.
  const topMenu = async (id) => { await page.evaluate((pid) => { location.hash = '#p/' + pid }, id); await page.waitForTimeout(300); await page.locator('.topbar button[title="More"]').click(); await page.waitForTimeout(200) }
  await page.evaluate(() => window.offidia.setMode('view')); await page.waitForTimeout(120)
  await topMenu('td1') // to-do page, view mode
  let tm = await menuTexts()
  ok(tm.some((t) => t.includes('Archive')) && tm.some((t) => t.includes('Move to trash')) && !tm.some((t) => t === 'Delete' || t.endsWith('Delete')), 'topbar view menu (to-do page): Archive + Move to trash, no Delete', tm)
  await page.locator('.menu .item', { hasText: 'Archive' }).click(); await page.waitForTimeout(300)
  d = await doc()
  ok(d.pages.find((p) => p.id === 'td1')?.archived === true && (await page.evaluate(() => location.hash)) !== '#p/td1' && (await page.evaluate(() => window.offidia.status().mode)) === 'edit', 'topbar view Archive: enters edit, flag set, navigates away')

  await topMenu('t1') // edit mode now
  await page.locator('.menu .item', { hasText: 'Move to trash' }).click(); await page.waitForTimeout(250)
  ok(await page.$('.modal-back'), 'topbar trash: confirm modal shown')
  await page.locator('.modal .acts button', { hasText: 'Cancel' }).click(); await page.waitForTimeout(150)
  d = await doc()
  ok(d.pages.some((p) => p.id === 't1') && !(d.trash || []).some((t) => t.root === 't1'), 'topbar trash cancel: note still live')

  await topMenu('p1') // home page: Archive hidden, trash present
  tm = await menuTexts()
  ok(!tm.some((t) => t.includes('Archive')) && tm.some((t) => t.includes('Move to trash')), 'topbar home menu: Archive hidden, Move to trash present', tm)
  await page.keyboard.press('Escape'); await page.waitForTimeout(100)

  await openMenu('a1'); await page.locator('.menu .item', { hasText: 'Archive' }).click(); await page.waitForTimeout(300) // re-archive a1 subtree via row menu (edit mode)
  await topMenu('ac') // descendant opened by link: effectively archived, not flagged
  tm = await menuTexts()
  ok(!tm.some((t) => t.includes('Archive')) && tm.some((t) => t.includes('Move to trash')), 'topbar archived-descendant menu: Archive hidden, Move to trash present', tm)
  await page.keyboard.press('Escape'); await page.waitForTimeout(100)

  await topMenu('t2') // trashed-page view: own menu, no Archive/Move to trash
  tm = await menuTexts()
  ok(tm.some((t) => t.includes('Restore')) && !tm.some((t) => t.includes('Archive')) && !tm.some((t) => t.includes('Move to trash')), 'topbar trash-view menu: Restore only, no Archive/trash item', tm)
  await page.keyboard.press('Escape'); await page.waitForTimeout(100)

  // 9. Regression: with a file picker (hasFsa), view-mode Move to trash first opens the save-target
  // guide (enterEdit). Cancelling that guide must not silently drop the action — the trash confirm
  // still appears and confirming trashes the note (in view mode, kept by the draft autosave).
  const T2 = await H.open({ kind: 'empty', init: () => { window.showOpenFilePicker = async () => { throw new Error('AbortError') } } })
  const page2 = T2.page
  await page2.evaluate((pages) => window.offidia.loadDoc({ format: 'offidia/notes', version: 1, title: 'T', home: 'p1', pages }),
    [P('p1', 'Parent', null), P('x1', 'CancelGuideTarget', 'p1')])
  await page2.evaluate(() => window.offidia.setMode('view')); await page2.waitForTimeout(150)
  await page2.click('.tree .tnode[data-id="p1"] .tw'); await page2.waitForTimeout(200)
  await page2.evaluate(() => document.querySelector('.tree .tnode[data-id="x1"] .ta button[title="Note menu"]').click()); await page2.waitForTimeout(200)
  await page2.locator('.menu .item', { hasText: 'Move to trash' }).click(); await page2.waitForTimeout(400)
  ok(await page2.locator('.modal h2:text-is("Save to this file in real time")').count(), 'view trash with picker: save-target guide first')
  await page2.locator('.modal .acts button', { hasText: 'Cancel' }).click(); await page2.waitForTimeout(400)
  ok(await page2.locator('.modal h2', { hasText: 'to trash' }).count(), 'guide cancelled: trash confirm still shown')
  await page2.locator('.modal .acts button.danger').click(); await page2.waitForTimeout(400)
  const d2 = await page2.evaluate(() => window.offidia.doc())
  ok(!d2.pages.some((p) => p.id === 'x1') && d2.trash?.some((t) => t.root === 'x1'), 'guide cancelled + confirm: note in trash')
  ok((await page2.evaluate(() => window.offidia.status().mode)) === 'view', 'guide cancelled: mode stayed view')
  ok(!T2.errs.length, 'no page errors (picker page)', T2.errs)

  ok(!errs.length, 'no page errors', errs)
  await H.closeAll()
  process.exit(H.fails() ? 1 : 0)
})().catch((e) => { console.error(e); process.exit(1) })
