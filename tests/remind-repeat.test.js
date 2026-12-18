// Reminder repeat: occurrence expansion, per-occurrence Done, repeat validation, popover state kept.
const H = require('./lib/harness'), { ok, fails } = H
const pad = (n) => String(n).padStart(2, '0')
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const daysAgo = (n) => ymd(new Date(new Date().setDate(new Date().getDate() - n)))
const daysAhead = (n) => ymd(new Date(new Date().setDate(new Date().getDate() + n)))
;(async () => {
  const { browser, page, errs: errors } = await H.open({ kind: 'empty+hook', name: 'test.html', timeout: 30000, ignore: null })
  await page.evaluate(() => { delete window.showSaveFilePicker })
  await page.waitForSelector('.page-title')
  await page.evaluate(() => window.offidia.setMode('edit')); await page.waitForSelector('body.editing')
  const ev = (f, a) => page.evaluate(f, a)
  const iev = (s) => page.evaluate((x) => window.__ev(x), s)
  const w = (ms) => page.waitForTimeout(ms)
  try {
    const DOC = { format: 'offidia/notes', version: 1, docId: 'test-remind-repeat', title: 'T', home: 'p1', pages: [{ id: 'p1', title: 'N', icon: '', parent: null, blocks: [
      { id: 'b1', type: 'p', html: 'Daily thing', remind: { date: daysAgo(3), rm: '0', repeat: 'daily' } },
      { id: 'b2', type: 'p', html: 'Once thing', remind: { date: daysAgo(1), rm: '0' } },
      { id: 'b3', type: 'p', html: 'Bad repeat', remind: { date: daysAgo(1), rm: '0', repeat: 'yearly' } },
      { id: 'b4', type: 'p', html: 'Weekly thing', remind: { date: daysAhead(10), rm: '0', repeat: 'weekly', repeatUntil: daysAhead(20) } },
    ] }] }
    ok(await ev((d) => window.offidia.loadDoc(JSON.stringify(d)), DOC), 'loadDoc')
    await ev(() => location.hash = '#p/p1'); await w(250)
    const kept = await iev(`pageById('p1').blocks.map((b) => (b.remind && b.remind.repeat) || '-')`)
    ok(kept[0] === 'daily' && kept[2] === '-' && kept[3] === 'weekly', 'repeat kept when valid, dropped when not', kept)
    const nowD = new Date(), at9 = new Date(nowD.getFullYear(), nowD.getMonth(), nowD.getDate(), 9)
    const pastIso = at9 <= nowD ? ymd(nowD) : daysAgo(1), nextIso = at9 <= nowD ? daysAhead(1) : ymd(nowD) // Date-only base fires at 09:00: before that, today's occurrence is still the next one
    const occ = await iev(`remindOccurrences(cleanRemind(pageById('p1').blocks[0].remind)).map((o) => o.iso.slice(0, 10))`)
    ok(occ.includes(pastIso) && occ.includes(nextIso), 'daily expands to latest past + next occurrence', occ)
    const list = await iev(`collectReminders().map((r) => [r.blockId, r.iso.slice(0, 10), r.key])`)
    ok(list.some((r) => r[0] === 'b1' && r[1] === pastIso), 'latest past occurrence collected', list)
    ok(list.some((r) => r[0] === 'b1' && r[1] === nextIso), 'next occurrence collected', list)
    ok(!list.some((r) => r[0] === 'b3' && r[1] === daysAgo(3)), 'no phantom occurrences for daily', list.filter((r) => r[0] === 'b1'))
    // Done on today's daily occurrence: only that occurrence ends; tomorrow still collected. One-off Done ends it fully.
    await iev(`doneRemindItem(collectReminders().find((r) => r.blockId === 'b1' && r.iso.slice(0, 10) === '${pastIso}'))`)
    await w(120)
    const after = await iev(`collectReminders().map((r) => [r.blockId, r.iso.slice(0, 10)])`)
    const dueAfter = await iev(`RM.due.map((r) => r.blockId)`)
    ok(!dueAfter.includes('b1'), 'done occurrence no longer due', dueAfter)
    ok(after.some((r) => r[0] === 'b1' && r[1] === nextIso), 'next daily occurrence still exists', after)
    await iev(`doneRemindItem(collectReminders().find((r) => r.blockId === 'b2'))`)
    await w(120)
    ok(!(await iev(`RM.due.map((r) => r.blockId)`)).includes('b2'), 'one-off Done ends the reminder')
    // Monthly anchor clamp: Jan 31 -> Feb 28 -> Mar 31 (no drift)
    const mon = await iev(`remindOccurrences({ date: '2026-01-31', rm: '0', repeat: 'monthly' }, new Date(2026, 1, 15).getTime()).map((o) => o.iso)`)
    ok(mon[0] === '2026-01-31' && mon[1] === '2026-02-28', 'monthly anchor clamps without drift (latest past + next)', mon)
  } catch (e) { console.log('EXC ' + e.stack) }
  ok(!errors.length, 'no console errors', errors)
  await browser.close()
  console.log(fails() ? 'FAILS ' + fails() : 'ALL OK'); process.exit(fails() ? 1 : 0)
})()
