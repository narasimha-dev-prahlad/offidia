// Task calendar block tests: slash insert, CRUD, recurrence, per-day ticks (view mode + locked),
// reminders + doneRemindItem + snooze |todo bug fix, TTS 3-scope gating, AI tools, export, normalize,
// responsive overflow + light/dark visual QA screenshots.
const fs = require('fs')
const path = require('path')
const H = require('./lib/harness'), { ok, eq, fails } = H
const { routeCommandCode } = require('./lib/openai-route')

const QA_DIR = process.env.CAL_QA_DIR || ''

const todayLocal = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const addDaysLocal = (s, n) => {
  const [y, m, d] = s.split('-').map(Number)
  const dt = new Date(y, m - 1, d + n)
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`
}

async function openHooked(opts = {}) {
  const file = H.copy('offidia.html', 'full+hook')
  const browser = await H.chromium.launch()
  const ctx = await browser.newContext({ viewport: opts.viewport || { width: 1440, height: 900 }, colorScheme: opts.colorScheme || 'light', hasTouch: !!opts.touch, isMobile: !!opts.touch })
  await ctx.addInitScript(H.noPicker)
  await ctx.addInitScript(() => {
    window.__spoken = []
    window.SpeechSynthesisUtterance = function (t) { this.text = t; this.lang = '' }
    Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: { getVoices: () => [{ lang: 'en-US' }, { lang: 'bn-IN' }], speak: (u) => window.__spoken.push(u.text), cancel: () => {}, onvoiceschanged: null } })
  })
  const page = await ctx.newPage()
  page.setDefaultTimeout(20000)
  const errs = H.watchErrors(page)
  await page.goto(H.url(file))
  await page.waitForFunction(() => !!window.offidia && !!window.__ev)
  return { browser, page, errs, ev: (s) => page.evaluate((x) => window.__ev(x), s) }
}

;(async () => {
  const today = todayLocal()
  const tomorrow = addDaysLocal(today, 1)
  const yesterday = addDaysLocal(today, -1)

  // ---- Core logic, slash insert, CRUD, reminders, TTS, snooze fix, AI, export ----
  {
    const T = await openHooked()
    const { page, ev } = T
    await page.evaluate((d) => window.offidia.loadDoc(JSON.stringify(d)), {
      format: 'offidia/notes', version: 1, docId: 'test-task-cal', title: 'Health', home: 'p1',
      pages: [
        { id: 'p1', title: 'Medicine Notes', icon: '', parent: null, blocks: [
          { id: 'b0', type: 'p', html: '' },
        ] },
        { id: 'p2', title: 'Locked Notes', icon: '', parent: null, locked: true, blocks: [
          { id: 'c_lock', type: 'calendar', title: 'Locked Cal', items: [
            { id: 'li1', title: 'Pill A', start: today, time: '09:00', repeat: 'daily' },
          ] },
        ] },
        { id: 'p3', title: 'Other Remind', icon: '', parent: null, blocks: [
          { id: 'td1', type: 'todo', html: 'Check report', remind: { date: yesterday + 'T09:00', rm: '0' } },
        ] },
      ],
    })
    await page.evaluate(() => offidia.setMode('edit'))
    await page.waitForSelector('.blk[data-id=b0] .txt')

    // FR-1: Slash command inserts Task calendar
    await page.click('.blk[data-id=b0] .txt')
    await page.keyboard.type('/calendar')
    await page.waitForSelector('.menu-slash')
    const menuText = await page.locator('.menu-slash').innerText()
    ok(menuText.includes('Task calendar'), 'slash /calendar lists Task calendar')
    ok(menuText.includes('Calendar view'), 'slash /calendar keeps DB Calendar view')
    await page.locator('.menu-slash .item', { hasText: 'Task calendar' }).click()
    await page.waitForSelector('.cal-block')
    const calId = await page.evaluate(() => offidia.doc().pages.find((p) => p.id === 'p1').blocks.find((b) => b.type === 'calendar')?.id)
    ok(!!calId, 'calendar block created in doc', calId)

    // FR-2: Quick add parses time and adds item
    await page.fill('.cal-qadd-in', 'Paracetamol 08:30')
    await page.selectOption('.cal-qadd-rep', 'daily')
    await page.click('.cal-qadd .cal-btn.primary')
    await page.waitForSelector('.cal-item')
    const firstItem = await page.evaluate(() => offidia.doc().pages.find((p) => p.id === 'p1').blocks.find((b) => b.type === 'calendar').items[0])
    eq('quick add title', firstItem.title, 'Paracetamol')
    eq('quick add time', firstItem.time, '08:30')
    eq('quick add repeat', firstItem.repeat, 'daily')

    // FR-2: Modal add with dosage, custom days, silent TTS
    await page.click('.cal-head-acts .cal-btn.primary')
    await page.waitForSelector('.cal-form')
    await page.fill('.cal-form input[aria-label="Title"]', 'Vitamin D3')
    await page.fill('.cal-form input[aria-label="Note"]', '1000 IU after food')
    await page.selectOption('.cal-form select[aria-label="Repeat"]', 'weekly')
    await page.selectOption('.cal-form select[aria-label="Speak when due (TTS)"]', 'off')
    await page.click('.modal .acts button.primary')
    await page.waitForFunction(() => document.querySelectorAll('.cal-item').length === 2)
    const vitItem = await page.evaluate(() => offidia.doc().pages.find((p) => p.id === 'p1').blocks.find((b) => b.type === 'calendar').items[1])
    eq('modal add title', vitItem.title, 'Vitamin D3')
    eq('modal add note', vitItem.note, '1000 IU after food')
    eq('modal add per-item speak off', vitItem.speak, false)

    // FR-3: Recurrence rules (once, daily, custom weekdays, monthly clamp, until)
    const rec = await ev(`(() => {
      const once = { start: '2026-12-19', repeat: 'once' }
      const daily = { start: '2026-12-19', until: '2026-12-21', repeat: 'daily' }
      const wk = { start: '2026-12-01', repeat: 'weekly', days: [1, 3, 5] } // Mon/Wed/Fri
      const mo = { start: '2026-01-31', repeat: 'monthly' }
      return {
        onceOk: calItemOnDate(once, '2026-12-19') && !calItemOnDate(once, '2026-12-20'),
        dailyUntil: calItemOnDate(daily, '2026-12-21') && !calItemOnDate(daily, '2026-12-22') && !calItemOnDate(daily, '2026-12-18'),
        wkMwf: calItemOnDate(wk, '2026-12-07') && !calItemOnDate(wk, '2026-12-08') && calItemOnDate(wk, '2026-12-09') && calItemOnDate(wk, '2026-12-11'),
        moClamp: calItemOnDate(mo, '2026-02-28') && calItemOnDate(mo, '2026-03-31') && !calItemOnDate(mo, '2026-03-28'),
      }
    })()`)
    ok(rec.onceOk, 'once recurrence exact date')
    ok(rec.dailyUntil, 'daily recurrence respects start and until')
    ok(rec.wkMwf, 'weekly custom weekdays [1,3,5]')
    ok(rec.moClamp, 'monthly anchor clamp Jan 31 -> Feb 28 -> Mar 31')

    // FR-4: Per-day tick isolation + view-mode tap
    await page.evaluate(() => offidia.setMode('view'))
    await page.waitForSelector('.cal-item input.cal-ck')
    await page.locator('.cal-item', { hasText: 'Paracetamol' }).locator('input.cal-ck').click()
    await page.waitForTimeout(200)
    const tickCheck = await ev(`(() => {
      const b = offidia.doc().pages.find((p) => p.id === 'p1').blocks.find((x) => x.type === 'calendar')
      const it = b.items[0]
      return { mode: offidia.status().mode, doneToday: calDoneOn(it, '${today}'), doneTomorrow: calDoneOn(it, '${tomorrow}') }
    })()`)
    eq('tick in view mode keeps view mode', tickCheck.mode, 'view')
    eq('ticked today', tickCheck.doneToday, true)
    eq('tomorrow stays unticked', tickCheck.doneTomorrow, false)

    // Locked page refuses view-mode tick
    await page.evaluate(() => { location.hash = '#p/p2' })
    await page.waitForSelector('.cal-block')
    const lockDisabled = await page.locator('.cal-item input.cal-ck').first().isDisabled()
    eq('locked page disables calendar checkboxes', lockDisabled, true)
    await page.evaluate(() => { location.hash = '#p/p1' })
    await page.waitForSelector('.cal-block')

    // FR-6: Reminders collect calendar items & doneRemindItem ticks only that date
    const remTest = await ev(`(() => {
      const p = pageById('p1'), b = p.blocks.find((x) => x.type === 'calendar')
      b.items.push({ id: 'due_med', title: 'BP Tablet', note: '5mg', start: '${today}', time: '00:05', repeat: 'daily' })
      RM.sig = ''
      const all = collectReminders()
      const hit = all.find((r) => r.cal && r.cal.itemId === 'due_med' && r.cal.date === '${today}')
      if (!hit) return { found: false }
      const before = { found: true, key: hit.key, speak: hit.speak, loud: hit.loud, cal: hit.cal }
      doneRemindItem(hit)
      const it = b.items.find((x) => x.id === 'due_med')
      const after = { doneToday: calDoneOn(it, '${today}'), doneTomorrow: calDoneOn(it, '${tomorrow}') }
      const next = collectReminders().find((r) => r.cal && r.cal.itemId === 'due_med' && r.cal.date === '${tomorrow}')
      return { before, after, nextFound: !!next }
    })()`)
    ok(remTest.before && remTest.before.found, 'collectReminders emits calendar item')
    ok(remTest.before.key.startsWith(`cal:${calId}|due_med|${today}|0`), 'calendar reminder key format', remTest.before.key)
    eq('doneRemindItem ticks today', remTest.after.doneToday, true)
    eq('doneRemindItem keeps tomorrow pending', remTest.after.doneTomorrow, false)
    eq('tomorrow occurrence still scheduled in collectReminders', remTest.nextFound, true)

    // FR-10: Snooze bug fix on structured |todo block key
    const snz = await ev(`(() => {
      const all = collectReminders()
      const td = all.find((r) => r.blockId === 'td1')
      if (!td) return { found: false }
      snoozeReminders([td.key], 600000)
      return { found: true, key: td.key, snoozed: remindSnoozed(td.key) }
    })()`)
    ok(snz.found && snz.snoozed, 'snoozeReminders matches structured |todo block key', snz)

    // FR-7: TTS 3-scope gating (item / calendar / global + Settings checkbox)
    const tts = await ev(`(() => {
      const p = pageById('p1'), b = p.blocks.find((x) => x.type === 'calendar')
      const itSilent = b.items.find((x) => x.title === 'Vitamin D3')
      const itDef = b.items.find((x) => x.title === 'Paracetamol')
      const r1 = { defSpeakOn: calEffectiveSpeak(b, itDef), itemSilentOff: calEffectiveSpeak(b, itSilent) }
      b.speak = false
      const r2 = { calOffInherits: calEffectiveSpeak(b, itDef), itemOffStaysOff: calEffectiveSpeak(b, itSilent) }
      itDef.speak = true
      const r3 = { itemOnOverridesCalOff: calEffectiveSpeak(b, itDef) }
      delete b.speak; delete itDef.speak
      window.__spoken = []
      rmUnlockSpeech()
      speakDueReminders([{ pageId: 'p1', iso: '${today}T09:00', txt: 'Take Medicine', text: 'Take Medicine' }])
      const spokeCount = window.__spoken.length
      return { r1, r2, r3, spokeCount }
    })()`)
    eq('default item speaks', tts.r1.defSpeakOn, true)
    eq('per-item speak:false mutes', tts.r1.itemSilentOff, false)
    eq('calendar speak:false mutes inheriting item', tts.r2.calOffInherits, false)
    eq('per-item speak:true overrides calendar off', tts.r3.itemOnOverridesCalOff, true)
    eq('speechSynthesis spoke due reminder once', tts.spokeCount, 1)

    // Settings → Features has global TTS toggle
    await page.click('.ws-actions button[title="Settings"], .ws-actions button[aria-label="Settings"]')
    await page.waitForSelector('input[data-setting="remind-speak"]')
    await page.uncheck('input[data-setting="remind-speak"]')
    eq('Settings TTS checkbox disables global remindSpeakOn', await ev('remindSpeakOn()'), false)
    await page.check('input[data-setting="remind-speak"]')
    eq('Settings TTS checkbox re-enables global remindSpeakOn', await ev('remindSpeakOn()'), true)
    await page.click('.modal .acts button.primary')

    // FR-9: AI agent calendar tools + set_remind_speak via aiExecTool
    await page.evaluate(() => offidia.setMode('edit'))
    const aiDirect = await ev(`(async () => {
      const call = (name, args) => aiExecTool({ function: { name, arguments: JSON.stringify(args) } }, { chat: { id: 'tc' }, perm: 'auto', ask: async () => ({ kind: 'allow' }) })
      const addRes = await call('manage_calendar_item', { action: 'add', page_id: 'p1', title: 'Omega 3', note: '1 capsule', time: '21:00', repeat: 'daily', speak: true })
      const readRes = await call('read_calendar', { page_id: 'p1', date: '${today}' })
      const tickRes = await call('set_calendar_done', { page_id: 'p1', title: 'Omega 3', date: '${today}', done: true })
      const setRes = await call('set_calendar_settings', { page_id: 'p1', title: 'My Health Plan', speak: false, loud: true })
      const ttsOff = await call('set_remind_speak', { enabled: false })
      const cal = pageById('p1').blocks.find((x) => x.type === 'calendar')
      const om = cal.items.find((x) => x.title === 'Omega 3')
      const ambig = await call('manage_calendar_item', { action: 'delete', page_id: 'p1', title: 'a' })
      const badTime = await call('manage_calendar_item', { action: 'add', page_id: 'p1', title: 'Bad', time: '25:99' })
      return {
        addOk: addRes.status === 'done',
        readHasOmega: JSON.stringify(readRes).includes('Omega 3'),
        tickOk: tickRes.status === 'done' && !!om && calDoneOn(om, '${today}') && !calDoneOn(om, '${tomorrow}'),
        settingsOk: setRes.status === 'done' && cal.title === 'My Health Plan' && cal.speak === false,
        ttsGlobalOff: ttsOff.status === 'done' && remindSpeakOn() === false,
        ambigRejected: ambig.status === 'error',
        badTimeRejected: badTime.status === 'error',
      }
    })()`)
    ok(aiDirect.addOk, 'AI manage_calendar_item add succeeded', aiDirect)
    ok(aiDirect.readHasOmega, 'AI read_calendar returned Omega 3')
    ok(aiDirect.tickOk, 'AI set_calendar_done ticked today only')
    ok(aiDirect.settingsOk, 'AI set_calendar_settings updated title and TTS')
    ok(aiDirect.ttsGlobalOff, 'AI set_remind_speak toggled global TTS')
    ok(aiDirect.ambigRejected, 'AI manage_calendar_item rejects ambiguous delete')
    ok(aiDirect.badTimeRejected, 'AI manage_calendar_item rejects invalid time')

    // Restore global TTS on for UI checks
    await ev('lsSet(RM_SPEAK_KEY, null)')

    // FR-11: Export + normalize roundtrip
    const exp = await ev(`(() => {
      const p = pageById('p1'), b = p.blocks.find((x) => x.type === 'calendar')
      const norm = normalizeDoc({ format: FORMAT, version: 1, docId: 'n1', title: 'N', home: 'p1', pages: [{ id: 'p1', title: 'P', parent: null, blocks: [{ id: 'c1', type: 'calendar', title: 'T', items: [
        { id: 'x1', title: 'Good', start: '2026-12-19', time: '25:99', repeat: 'weekly', days: [1, 9, 3, 1], color: 'badcolor', done: { '2026-12-19': true, 'bad': true } },
        { id: 'x2', title: '   ', start: '2026-12-19' },
      ] }] }] })
      const ni = norm.pages[0].blocks[0].items
      return {
        plain: blockPlain(b).includes('Omega 3'),
        md: blocksToMarkdown([b]).includes('Omega 3'),
        html: blocksToHtml([b]).includes('My Health Plan'),
        normCount: ni.length,
        normTime: ni[0].time || null,
        normDays: ni[0].days,
        normColor: ni[0].color || null,
        normDoneKeys: Object.keys(ni[0].done || {}),
      }
    })()`)
    ok(exp.plain && exp.md && exp.html, 'calendar exports plain/md/html cleanly', exp)
    eq('normalize drops empty-title item', exp.normCount, 1)
    eq('normalize drops invalid time 25:99', exp.normTime, null)
    eq('normalize sanitizes and dedups days', JSON.stringify(exp.normDays), '[1,3]')
    eq('normalize drops invalid color', exp.normColor, null)
    eq('normalize keeps valid done dates only', JSON.stringify(exp.normDoneKeys), '["2026-12-19"]')

    ok(!T.errs.length, 'no console errors in functional test', T.errs.slice(0, 5))
    await T.browser.close()
  }

  // ---- Responsive & Visual QA pass across 375 / 768 / 1440 / 1920, light & dark ----
  {
    if (QA_DIR) fs.mkdirSync(QA_DIR, { recursive: true })
    const seed = {
      format: 'offidia/notes', version: 1, docId: 'qa-cal', title: 'Health Tracker', home: 'p1',
      pages: [{ id: 'p1', title: 'Daily Medicine Routine', icon: '💊', parent: null, blocks: [
        { id: 'c1', type: 'calendar', title: 'Daily Medicines', items: [
          { id: 'm1', title: 'Vitamin D3', note: '1000 IU after breakfast', start: yesterday, time: '08:30', repeat: 'daily', color: 'green', done: { [today]: true } },
          { id: 'm2', title: 'Paracetamol', note: '500mg after lunch', start: yesterday, time: '13:30', repeat: 'daily', color: 'blue' },
          { id: 'm3', title: 'Omega 3', note: '1 capsule', start: yesterday, time: '20:00', repeat: 'daily', color: 'orange', speak: false },
          { id: 'm4', title: 'Evening walk', note: '30 mins', start: today, time: '18:00', repeat: 'weekly', days: [0, 1, 2, 3, 4, 5, 6], color: 'purple' },
          { id: 'm5', title: 'Blood pressure check', start: yesterday, time: '07:00', repeat: 'daily', color: 'red' },
        ] },
      ] }],
    }
    const viewports = [[375, 812], [768, 1024], [1440, 900], [1920, 1080]]
    for (const scheme of ['light', 'dark']) {
      for (const [w, h] of viewports) {
        const T = await openHooked({ viewport: { width: w, height: h }, colorScheme: scheme, touch: w <= 900 })
        await T.page.evaluate((d) => window.offidia.loadDoc(JSON.stringify(d)), seed)
        await T.page.evaluate((sc) => { localStorage.setItem('offidia:theme', JSON.stringify(sc)); if (typeof applyTheme === 'function') applyTheme(sc) }, scheme)
        if (w <= 900) await T.page.evaluate(() => document.body.classList.add('side-hidden'))
        await T.page.waitForSelector('.cal-block')
        await T.page.waitForTimeout(150)
        const overflow = await T.page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)
        ok(!overflow, `no horizontal overflow ${w}x${h} ${scheme}`, { w, h, scheme })
        if (QA_DIR) await T.page.screenshot({ path: path.join(QA_DIR, `cal-${w}x${h}-${scheme}.png`), fullPage: false })
        ok(!T.errs.length, `no console errors ${w}x${h} ${scheme}`, T.errs.slice(0, 3))
        await T.browser.close()
      }
    }
  }

  // ---- Confirm routeCommandCode helper imported cleanly (no dead import) ----
  ok(typeof routeCommandCode === 'function', 'routeCommandCode helper available')

  process.exit(fails() ? 1 : 0)
})().catch((e) => { console.log('FAIL exception ' + e.message + '\n' + (e.stack || '')); process.exit(1) })
