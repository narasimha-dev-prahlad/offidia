// Forceful reminders, tap actions (call/email/app), contacts picker, AI native tools, permission chips.
const H = require('./lib/harness'), { ok, fails } = H
const pad = (n) => String(n).padStart(2, '0')
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const today = ymd(new Date())
const tomorrow = ymd(new Date(Date.now() + 864e5))
;(async () => {
  const { browser, page, errs: errors } = await H.open({ kind: 'empty+hook', name: 'test.html', timeout: 30000, ignore: null, init: () => { window.__spoken = []; window.SpeechSynthesisUtterance = class { constructor(t) { this.text = t } }; Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: { getVoices: () => [], speak(u) { window.__spoken.push(u.text || String(u)) }, cancel() {} } }) } })
  await page.evaluate(() => { delete window.showSaveFilePicker })
  await page.waitForSelector('.page-title')
  await page.evaluate(() => window.offidia.setMode('edit')); await page.waitForSelector('body.editing')
  const ev = (f, a) => page.evaluate(f, a)
  const iev = (s) => page.evaluate((x) => window.__ev(x), s)
  const w = (ms) => page.waitForTimeout(ms)
  try {
    // Schema: force + action kept, bad action dropped
    const cleaned = await iev(`[
      cleanRemind({ date: '2026-12-25', rm: '0', force: true, action: { kind: 'call', value: '+880 1712-345678', label: 'Rahim' } }),
      cleanRemind({ date: '2026-12-25', rm: '0', action: { kind: 'email', value: 'bad' } }),
      cleanRemind({ date: '2026-12-25', rm: '0', action: { kind: 'sms', value: '+8801712345678' } }),
      cleanRemind({ date: '2026-12-25', rm: '0', action: { kind: 'app', value: 'com.example.app' }, force: false })
    ]`)
    ok(cleaned[0].force === true && cleaned[0].action.kind === 'call' && cleaned[0].action.value === '+8801712345678' && cleaned[0].action.label === 'Rahim', 'force + call action kept, phone normalized', cleaned[0])
    ok(!cleaned[1].action, 'invalid email action dropped', cleaned[1])
    ok(!cleaned[2].action, 'sms action kind rejected', cleaned[2])
    ok(cleaned[3].action && cleaned[3].action.kind === 'app' && !cleaned[3].force, 'app action kept, force false omitted', cleaned[3])

    // Fake native bridge for picker / launcher / settings
    await ev(() => {
      window.__calls = []
      window.Capacitor = { Plugins: { OffidiaNative: {
        listContacts: async () => ({ contacts: [{ name: 'Rahim', phones: ['+8801712345678'], emails: ['rahim@example.com'] }, { name: 'Karim', phones: ['+8801811111111'], emails: [] }] }),
        listApps: async () => ({ apps: [{ pkg: 'com.example.app', label: 'Example' }] }),
        openDialer: async (a) => { window.__calls.push(['dialer', a.number]) },
        openEmail: async (a) => { window.__calls.push(['email', a.to]) },
        openApp: async (a) => { window.__calls.push(['app', a.pkg]) },
        requestPerms: async (a) => { window.__calls.push(['perm', a.alias]); return { [a.alias]: 'granted' } },
        openSpecialSettings: async (a) => { window.__calls.push(['special', a.kind]) },
        status: async () => ({ usageAccess: true, exactAlarm: true, batteryIgnored: false, serviceRunning: true, contacts: true, callLog: false, fullScreenIntent: true }),
      } } }
    })

    // Doc: forceful due page reminder with call action, forceful chip with app action, future block reminder with email action
    const DOC = { format: 'offidia/notes', version: 1, docId: 'test-remind-force', title: 'T', home: 'p1', pages: [
      { id: 'p1', title: 'Forceful page', icon: '', parent: null, remind: { date: today, rm: '0', txt: 'Pay bill', force: true, action: { kind: 'call', value: '+8801712345678', label: 'Bank' } }, blocks: [
        { id: 'b1', type: 'p', html: `Chip <time data-date="${today}" data-remind="0" data-force="1" data-act-kind="app" data-act-val="com.example.app" data-act-label="Example">today</time>` },
        { id: 'b2', type: 'p', html: 'Email task', remind: { date: tomorrow, rm: '0', force: true, action: { kind: 'email', value: 'a@b.co', label: 'Boss' } } },
      ] },
    ] }
    ok(await ev((d) => window.offidia.loadDoc(JSON.stringify(d)), DOC), 'loadDoc')
    await ev(() => location.hash = '#p/p1'); await w(300)
    await iev('checkReminders()'); await w(200)

    // Normalization keeps new fields; chip attrs preserved by sanitize
    const pageRem = await iev("pageById('p1').remind")
    ok(pageRem.force === true && pageRem.action && pageRem.action.kind === 'call', 'page reminder force/action normalized', pageRem)
    const b2rem = await iev("pageById('p1').blocks.find((b) => b.id === 'b2').remind")
    ok(b2rem.force === true && b2rem.action.kind === 'email', 'block reminder force/action normalized', b2rem)
    const chipHtml = await iev("pageById('p1').blocks.find((b) => b.id === 'b1').html")
    ok(/data-force="1"/.test(chipHtml) && /data-act-kind="app"/.test(chipHtml) && /data-act-val="com.example.app"/.test(chipHtml), 'chip force/action attrs survive sanitize', chipHtml)

    // Collection carries force/action for page, block, and chip
    const list = await iev("collectReminders().map((r) => ({ b: r.blockId, force: !!r.force, act: r.action && r.action.kind }))")
    ok(list.some((r) => r.b === null && r.force && r.act === 'call'), 'page reminder collected with force+action', list)
    ok(list.some((r) => r.b === 'b2' && r.force && r.act === 'email'), 'block reminder collected with force+action', list)
    ok(list.some((r) => r.b === 'b1' && r.force && r.act === 'app'), 'chip reminder collected with force+action', list)

    // Forceful due reminder shows the blocking alarm sheet; action button opens the dialer
    ok(await ev(() => !!document.querySelector('#forceAlarm .force-alarm-done')), 'forceful alarm sheet shown for due forceful reminder')
    ok(await ev(() => { const b = document.querySelector('#forceAlarm .force-alarm-act'); return !!b && /Bank/.test(b.textContent) }), 'alarm sheet shows action label')
    await ev(() => document.querySelector('#forceAlarm .force-alarm-act').click()); await w(150)
    ok(await ev(() => window.__calls.some((c) => c[0] === 'dialer' && c[1] === '+8801712345678')), 'action button opens dialer with number', await ev(() => window.__calls))
    // Escape does not dismiss it
    await page.keyboard.press('Escape'); await w(150)
    ok(await ev(() => !!document.querySelector('#forceAlarm')), 'Escape does not dismiss forceful alarm')
    // Done confirms the page reminder; the still-due forceful chip then takes the sheet, its Done clears it
    await ev(() => document.querySelector('#forceAlarm .force-alarm-done').click()); await w(300)
    ok(!(await iev('RM.due.some((r) => r.pageId === "p1" && r.blockId === null)')), 'confirmed page reminder no longer due')
    ok(await ev(() => !!document.querySelector('#forceAlarm')), 'next due forceful reminder takes over the alarm sheet')
    await ev(() => document.querySelector('#forceAlarm .force-alarm-done').click()); await w(300)
    ok(await ev(() => !document.querySelector('#forceAlarm')), 'Done removes forceful alarm')

    // Popover: Forceful checkbox + action selector + contacts picker fills number and label
    await iev("selectBlocks(['b2'])")
    await iev("openBlockMenu(document.querySelector('.blk[data-id=b2]'))"); await w(300)
    await ev(() => { const it = [...document.querySelectorAll('.menu *')].find((e) => e.children.length === 0 && /reminder/i.test(e.textContent)); it.closest('[class*=mi], button, [role=menuitem]').click() }); await w(300)
    ok(await ev(() => !!document.querySelector('.remindpop')), 'remind popover opens')
    ok(await ev(() => [...document.querySelectorAll('.remindpop .row')].some((r) => /Forceful alarm/.test(r.textContent))), 'popover has Forceful checkbox')
    ok(await ev(() => [...document.querySelectorAll('.remindpop .row')].some((r) => /Action/.test(r.textContent))), 'popover has Action row')
    // Switch action to call and pick a contact
    await ev(() => { const rows = [...document.querySelectorAll('.remindpop .row')]; const row = rows.find((r) => /Action/.test(r.textContent)); const sel = row && row.querySelector('select'); if (sel) { sel.value = 'call'; sel.dispatchEvent(new Event('change', { bubbles: true })) } }); await w(250)
    ok(await ev(() => !!document.querySelector('.remindpop .remind-act-val')), 'call action shows phone input')
    await ev(() => { const b = [...document.querySelectorAll('.remindpop .pb')].find((x) => /Contacts/.test(x.textContent)); if (b) b.click() }); await w(300)
    ok(await ev(() => !!document.querySelector('.remind-contact-row')), 'contact picker lists contacts', await ev(() => document.querySelector('.modal')?.textContent?.slice(0, 120)))
    await ev(() => { const row = [...document.querySelectorAll('.remind-contact-row')].find((r) => /Rahim/.test(r.textContent)); if (row) row.click() }); await w(300)
    const filled = await ev(() => ({ val: document.querySelector('.remindpop .remind-act-val')?.value, label: document.querySelector('.remindpop .remind-act-label')?.value }))
    ok(filled.val === '+8801712345678' && filled.label === 'Rahim', 'contact pick fills phone + label', filled)
    await ev(() => { const b = [...document.querySelectorAll('.remindpop .acts .pb')].find((x) => /Apply/.test(x.textContent)); b.click() }); await w(300)
    const b2after = await iev("pageById('p1').blocks.find((b) => b.id === 'b2').remind")
    ok(b2after.action && b2after.action.kind === 'call' && b2after.action.value === '+8801712345678' && b2after.action.label === 'Rahim' && b2after.force === true, 'popover saves action + keeps force', b2after)

    // Chip popover reflects stored force/action
    await ev(() => { const t = document.querySelector('.blk[data-id=b1] time[data-date]'); t.click() }); await w(300)
    ok(await ev(() => { const sel = [...document.querySelectorAll('.dpop select')].find((s) => [...s.options].some((o) => o.value === 'app')); return !!sel && sel.value === 'app' }), 'chip popover shows stored app action')
    ok(await ev(() => { const cks = [...document.querySelectorAll('.dpop input[type=checkbox]')]; return cks.length >= 3 }), 'chip popover has Forceful checkbox')
    await page.keyboard.press('Escape'); await w(150)

    // AI tools: native read/write tools exist, launchers force approval, set_reminder takes force/action
    const ai = await iev(`({
      contacts: typeof AI_TOOL.list_contacts === 'function' || !!AI_TOOL.list_contacts,
      calls: !!AI_TOOL.list_call_log, dial: !!AI_TOOL.open_dialer, mail: !!AI_TOOL.open_email, app: !!AI_TOOL.open_app,
      dialAsk: !!(AI_TOOL.open_dialer && AI_TOOL.open_dialer.prep({ number: '+8801712345678' }).ask)
    })`)
    ok(ai.contacts && ai.calls && ai.dial && ai.mail && ai.app, 'AI native tools registered', ai)
    ok(ai.dialAsk === true, 'AI dialer tool always asks approval')
    const aiContacts = await iev("AI_TOOL.list_contacts.run({ limit: 5 })")
    ok(aiContacts && aiContacts.contacts && aiContacts.contacts[0] && aiContacts.contacts[0].name === 'Rahim', 'AI list_contacts reads native contacts', aiContacts)
    const setPlan = await iev("AI_TOOL.set_reminder.prep({ page_id: 'p1', block_id: 'b2', date: '2026-12-30', rm: '0', txt: 'AI call', force: true, action_kind: 'call', action_value: '+8801712345678', action_label: 'Rahim' })")
    ok(setPlan && /forceful/.test(setPlan.note) && /call:\+8801712345678/.test(setPlan.note), 'AI set_reminder preview shows force + action', setPlan && setPlan.note)
    ok(await ev(() => { const p = window.__ev("AI_TOOL.set_reminder.prep({ page_id: 'p1', block_id: 'b2', date: '2026-12-30', rm: '0', txt: 'AI call', force: true, action_kind: 'call', action_value: '+8801712345678', action_label: 'Rahim' })"); p.apply(); return true }), 'AI set_reminder apply')
    const b2ai = await iev("pageById('p1').blocks.find((b) => b.id === 'b2').remind")
    ok(b2ai.force === true && b2ai.action && b2ai.action.kind === 'call', 'AI set_reminder stored force + action', b2ai)

    // Settings: permission chips + status include contacts / call log / full screen
    await ev(() => window.offidia.setMode('view')); await w(200)
    await page.click('.ws-actions button[aria-label="Settings"]'); await page.waitForSelector('.set-chip'); await w(300)
    const st = await ev(() => document.querySelector('.set-card:has(.set-chip) .set-status')?.textContent || '')
    ok(/Contacts: ✓/.test(st) && /Call log: —/.test(st) && /Full screen: ✓/.test(st), 'native status shows contacts/call log/full screen', st)
    await page.click('.set-chip:has-text("Contacts")'); await w(200)
    await page.click('.set-chip:has-text("Call log")'); await w(200)
    await page.click('.set-chip:has-text("Full screen")'); await w(200)
    const calls = await ev(() => window.__calls)
    ok(calls.some((c) => c[0] === 'perm' && c[1] === 'contacts'), 'Contacts chip requests contacts permission', calls)
    ok(calls.some((c) => c[0] === 'perm' && c[1] === 'calllog'), 'Call log chip requests calllog permission', calls)
    ok(calls.some((c) => c[0] === 'special' && c[1] === 'fullScreen'), 'Full screen chip opens full-screen intent settings', calls)
    await page.keyboard.press('Escape'); await w(200)
  } catch (e) { console.log('EXC ' + e.stack) }
  ok(!errors.length, 'no console errors', errors)
  await browser.close()
  console.log(fails() ? 'FAILS ' + fails() : 'ALL OK'); process.exit(fails() ? 1 : 0)
})()
