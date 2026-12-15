// To-do and page reminders: new to-do page, page reminder (page.remind), to-do reminder (block.remind),
// Checked to-dos have no reminder + strikethrough; invalid reminders are dropped in normalization.
const H = require('./lib/harness'), { ok, fails } = H
const fs = require('fs'), path = require('path')
const pad = (n) => String(n).padStart(2, '0')
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const now = new Date()
const today = ymd(now), tomorrow = ymd(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)), yest = ymd(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1))
const DOC = { format: 'offidia/notes', version: 1, docId: 'test-todo-remind', title: 'T', home: 'p1', pages: [
  { id: 'p1', title: 'Notes', icon: '', parent: null, remind: { date: today, rm: '0' }, blocks: [
    { id: 't1', type: 'todo', html: 'Call mom', remind: { date: tomorrow, rm: '1d' } },
    { id: 't2', type: 'todo', html: 'Done thing <time data-date="2026-12-25" data-remind="0">x</time>', checked: true, remind: { date: yest, rm: '0' } },
    { id: 't3', type: 'todo', html: 'Plain task' },
    { id: 'b1', type: 'p', html: 'note', remind: { date: tomorrow, rm: '0' } },
  ] },
  { id: 'p2', title: 'Bad', icon: '', parent: null, remind: { date: '2026-13-40', rm: '9x' }, blocks: [
    { id: 't9', type: 'todo', html: 'bad date', remind: { date: 'nope', rm: '0' } },
    { id: 't8', type: 'todo', html: 'bad offset', remind: { date: tomorrow, rm: '9x' } },
  ] },
] }
;(async () => {
  const { browser, page, errs: errors } = await H.open({ kind: 'empty+hook', name: 'test.html', timeout: 30000, ignore: null })
  await page.evaluate(() => { delete window.showSaveFilePicker })
  await page.waitForSelector('.page-title')
  await page.evaluate(() => window.offidia.setMode('edit')); await page.waitForSelector('body.editing')
  const doc = () => page.evaluate(() => window.offidia.doc())
  const ev = (f, a) => page.evaluate(f, a)
  const iev = (s) => page.evaluate((s) => window.__ev(s), s)
  const w = (ms) => page.waitForTimeout(ms)
  const pg = async (id) => (await doc()).pages.find((p) => p.id === id)
  try {
    ok(await ev((d) => window.offidia.loadDoc(JSON.stringify(d)), DOC), 'loadDoc')
    await ev(() => location.hash = '#p/p1'); await w(250)
    const p1 = await pg('p1'), p2 = await pg('p2')
    ok(p1.remind && p1.remind.date === today && p1.remind.rm === '0', 'page remind kept', p1.remind)
    ok(p1.blocks.find((b) => b.id === 't1').remind.date === tomorrow, 'todo remind kept')
    ok(!('remind' in p1.blocks.find((b) => b.id === 'b1')), 'non-todo block remind dropped')
    ok(!p2.remind, 'bad page date dropped', p2.remind)
    ok(!('remind' in p2.blocks[0]), 'bad todo date dropped')
    ok(p2.blocks[1].remind && p2.blocks[1].remind.rm === '0', 'bad offset -> 0', p2.blocks[1].remind)
    // Collection: page reminders + unfinished to-dos only (checked t2 excluded; t8 on page p2 is in the future, so included)
    const rmList = await iev("collectReminders().map((r) => [r.pageId, r.blockId, r.iso])")
    ok(rmList.some((r) => r[0] === 'p1' && r[1] === null), 'page reminder collected', rmList)
    ok(rmList.some((r) => r[1] === 't1'), 'open todo reminder collected', rmList)
    ok(!rmList.some((r) => r[1] === 't2'), 'checked todo reminder excluded', rmList)
    ok(await ev(() => !!document.querySelector('.blk[data-id=t1] .todo-remind-badge')), 'todo badge shown')
    ok(await ev(() => !document.querySelector('.blk[data-id=t2] .todo-remind-badge')), 'checked todo: no badge')
    ok(!(await ev(() => document.querySelector('.blocks').innerText)).includes('null'), 'no "null" text from empty badge')
    ok(await ev(() => getComputedStyle(document.querySelector('.blk[data-id=t2] time[data-date]'), '::after').content === 'none'), 'checked todo: chip has no reminder bell')
    ok(await ev(() => !document.querySelector('.page-tools')), 'tools row hidden from head')
    ok(await ev(() => { const b = document.querySelector('.topbar .remind-btn'); return !!b && b.previousElementSibling?.classList.contains('fav-btn') }), 'bell button in topbar beside star')
    // Check → strikethrough (done) + badge gone + excluded from reminders
    await ev(() => { const cb = document.querySelector('.blk[data-id=t1] input[type=checkbox]'); cb.click() }); await w(300)
    const t1 = (await pg('p1')).blocks.find((b) => b.id === 't1')
    ok(t1.checked === true, 'checkbox checks todo')
    ok(await ev(() => document.querySelector('.blk[data-id=t1]').classList.contains('done')), 'checked todo struck through (.done)')
    ok(await ev(() => !document.querySelector('.blk[data-id=t1] .todo-remind-badge')), 'badge gone after check')
    ok(!(await iev("collectReminders().map((r) => r.blockId)")).includes('t1'), 'reminder gone after check')
    ok(await ev(() => getComputedStyle(document.querySelector('.blk[data-id=t1] .txt')).textDecorationLine.includes('line-through')), 'line-through applied')
    // Set a to-do reminder from the block menu (t3)
    await iev("selectBlocks(['t3'])")
    await iev("openBlockMenu(document.querySelector('.blk[data-id=t3]'))"); await w(300)
    const menuText = await ev(() => [...document.querySelectorAll('.menu *')].map((e) => e.textContent).join(' '))
    ok(/reminder|Notification/i.test(menuText), 'block menu has reminder item', menuText.slice(0, 200))
    await ev(() => { const it = [...document.querySelectorAll('.menu *')].find((e) => e.children.length === 0 && /reminder|Notification/i.test(e.textContent)); it.closest('[class*=mi], button, [role=menuitem]').click() }); await w(300)
    ok(await ev(() => !!document.querySelector('.remindpop')), 'remind popover opens')
    ok(await ev(() => { const lb = document.querySelector('.remindpop .row .lb'); return lb && lb.offsetHeight <= 28 }), 'reminder label single line (icon + word)', await ev(() => document.querySelector('.remindpop .row .lb')?.offsetHeight))
    ok(await ev(() => { const b = [...document.querySelectorAll('.remindpop .acts .pb')].find((x) => /Apply|Apply/i.test(x.textContent)); return b && b.classList.contains('primary') && getComputedStyle(b).backgroundColor !== 'rgba(0, 0, 0, 0)' }), 'apply is a filled button')
    await page.fill('.remindpop .remind-date', '2026-12-25'); await w(120)
    await ev(() => { const b = [...document.querySelectorAll('.remindpop button')].find((x) => /Apply|Apply/i.test(x.textContent)); b.click() }); await w(300)
    const t3 = (await pg('p1')).blocks.find((b) => b.id === 't3')
    ok(t3.remind && t3.remind.date === '2026-12-25', 'todo reminder set from block menu', t3.remind)
    // Switch to the page-reminder popover (⋯ menu → reminder item)
    await page.locator('.topbar button[title="More"]').click(); await w(250)
    ok(await ev(() => [...document.querySelectorAll('.menu .item')].some((e) => /Reminder:/.test(e.textContent))), 'page reminder item in more menu')
    await page.locator('.menu .item', { hasText: 'Reminder:' }).click(); await w(250)
    ok(await ev(() => !!document.querySelector('.remindpop')), 'page remind popover opens')
    await page.fill('.remindpop .remind-date', '2026-12-26'); await w(120)
    await ev(() => { const b = [...document.querySelectorAll('.remindpop button')].find((x) => /Apply|Apply/i.test(x.textContent)); b.click() }); await w(300)
    ok((await pg('p1')).remind.date === '2026-12-26', 'page reminder changed', (await pg('p1')).remind)
    // View mode: the page-reminder item in the ⋯ menu shows only the date and cannot be edited (off)
    await ev(() => window.offidia.setMode('view')); await w(250)
    await page.locator('.topbar button[title="More"]').click(); await w(250)
    ok(await ev(() => { const it = [...document.querySelectorAll('.menu .item')].find((e) => /Reminder:/.test(e.textContent)); return !!it && it.className.includes('off') }), 'view mode: reminder item read-only in more menu')
    await page.keyboard.press('Escape')
    await ev(() => window.offidia.setMode('edit')); await w(250)
    // Sidebar + menu → new to-do page
    await ev(() => document.querySelector('.side-new').click()); await w(300)
    const item = await ev(() => { const it = [...document.querySelectorAll('.menu *')].find((e) => e.children.length === 0 && /to-do|To-do/i.test(e.textContent)); if (it) { it.closest('[class*=mi], button, [role=menuitem]').click(); return true } return false })
    ok(item, 'New to-do menu item exists'); await w(400)
    const pagesNow = await doc(), curHash = await ev(() => location.hash), cur = pagesNow.pages.find((p) => p.id === decodeURIComponent(curHash.slice(3)))
    ok(cur && !cur.db && cur.blocks.length >= 1 && cur.blocks.every((b) => b.type === 'todo'), 'new todo page: only todo blocks', cur && cur.blocks.map((b) => b.type))
    // Enter adds the next to-do
    await page.click(`.blk[data-id="${cur.blocks[0].id}"] .txt`); await w(150)
    await page.keyboard.type('First task'); await page.keyboard.press('Enter'); await w(300)
    const after = (await pg(cur.id)).blocks
    ok(after.length === cur.blocks.length + 1 && after[1].type === 'todo', 'Enter adds next todo', after.map((b) => b.type))
    // AI tools: set_reminder + create_page remind (prep/apply directly)
    const ai = await iev("!!AI_TOOLS.find((x) => x.name === 'set_reminder')")
    ok(ai, 'AI set_reminder tool exists')
    const aiRes = await iev("(() => AI_TOOLS.find((x) => x.name === 'set_reminder').prep({ page_id: 'p1', block_id: 't3', date: '2027-01-01', rm: '1h' }).apply())()")
    ok(aiRes && aiRes.reminder && aiRes.reminder.date === '2027-01-01' && aiRes.reminder.rm === '1h', 'AI set_reminder on todo', aiRes)
    const aiBad = await iev("(() => { try { AI_TOOLS.find((x) => x.name === 'set_reminder').prep({ page_id: 'p1', block_id: 'b1', date: '2027-01-01' }); return 'no-throw' } catch (e) { return e.message } })()")
    ok(/todo/.test(aiBad), 'AI set_reminder rejects non-todo block', aiBad)
    const made = await iev("(() => AI_TOOLS.find((x) => x.name === 'create_page').prep({ title: 'AI todos', remind: { date: '2027-02-01', rm: '1d' }, blocks: [{ type: 'todo', html: 'AI task', remind: { date: '2027-01-15', rm: '0' } }] }).apply())()")
    const mp = (await doc()).pages.find((p) => p.id === made.page_id)
    ok(mp && mp.remind.date === '2027-02-01' && mp.blocks[0].remind.date === '2027-01-15', 'AI create_page: page+todo reminders', mp && [mp.remind, mp.blocks[0].remind])
    // AI regression: an invalid remind is not swallowed as success
    const aiIns = await iev("(() => { try { AI_TOOLS.find((x) => x.name === 'insert_blocks').prep({ page_id: 'p1', blocks: [{ type: 'todo', html: 'x', remind: { date: 'not-a-date', rm: '0' } }] }); return 'no-throw' } catch (e) { return e.message } })()")
    ok(/remind/.test(aiIns), 'AI insert: bad remind date rejected', aiIns)
    const aiRm = await iev("(() => { try { AI_TOOLS.find((x) => x.name === 'set_reminder').prep({ page_id: 'p1', date: '2027-01-01', rm: '9x' }); return 'no-throw' } catch (e) { return e.message } })()")
    ok(/rm/.test(aiRm), 'AI set_reminder: bad rm rejected', aiRm)
    // Structured reminder + a date chip for the same date on one to-do = one reminder
    const dupMade = await iev("(() => AI_TOOLS.find((x) => x.name === 'insert_blocks').prep({ page_id: 'p1', blocks: [{ type: 'todo', html: 'Dup task <time data-date=\"2027-01-10\" data-remind=\"0\">x</time>', remind: { date: '2027-01-10', rm: '0' } }] }).apply())()")
    const dupCount = await iev(`collectReminders().filter((r) => r.blockId === '${dupMade.block_ids[0]}').length`)
    ok(dupCount === 1, 'structured + chip same date: one reminder', dupCount)
    // Structured reminders survive export too
    ok(await iev("blocksToMarkdown([{ id: 'x', type: 'todo', html: 'x', remind: { date: '2027-01-10', rm: '0' } }]).includes('2027-01-10')"), 'markdown export keeps todo reminder date')
    ok(await iev("exportBlocksHtml([{ id: 'x', type: 'todo', html: 'x', remind: { date: '2027-01-10', rm: '0' } }], { link: (id) => '#p/' + id }).includes('data-date=\"2027-01-10\"')"), 'html export keeps todo reminder chip')
    // If the document changed after prep (set_reminder), fail without writing to the stale object (last: swap the document)
    const stale = await iev("(() => { const t = AI_TOOLS.find((x) => x.name === 'set_reminder'); const w2 = t.prep({ page_id: 'p1', date: '2027-03-01' }); window.offidia.loadDoc(JSON.stringify({ format: 'offidia/notes', version: 1, docId: 'stale1', title: 'T', home: 'p1', pages: [{ id: 'p1', title: 'Fresh', parent: null, blocks: [] }] })); try { return w2.apply() } catch (e) { return e.message } })()")
    const fresh = (await doc()).pages.find((p) => p.id === 'p1')
    ok(fresh.remind && fresh.remind.date === '2027-03-01', 'AI set_reminder: applies to reloaded page object', [stale, fresh.remind])
  } catch (e) { console.log('EXC ' + e.stack) }
  ok(!errors.length, 'no console errors', errors)
  await browser.close()
  console.log(fails() ? 'FAILS ' + fails() : 'ALL OK'); process.exit(fails() ? 1 : 0)
})()
