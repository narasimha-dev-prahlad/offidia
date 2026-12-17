// Date/time fields: the app calendar and time list open instead of the browser's calendar · time window (ui-datetime.js)
const H = require('./lib/harness'), { ok } = H

;(async () => {
  const { browser, page, errs } = await H.open({ hash: '#p/p-help-tasks', edit: true })
  const ev = (fn, arg) => page.evaluate(fn, arg)
  const sleep = (ms) => page.waitForTimeout(ms)
  const val = async () => (await ev(() => window.offidia.doc())).pages.find((p) => p.id === 'p-help-r1').props['c-help-date']
  const open = (sel) => ev((s) => !!document.querySelector(s), sel)

  // ---- Sidebar: document icon; stored default renders as the app logo (doc-icon.test.js) ----
  ok(await ev(() => { const i = document.querySelector('.ws .ws-icon img.icon-img'); return !!i && i.alt === '' }), 'sidebar shows the app logo image')

  // ---- DB date field: calendar ----
  await page.click('.db-tr[data-row="p-help-r1"] .db-td[data-prop="c-help-date"]')
  await page.waitForSelector('.dbpop .dpop .dq')
  ok(await ev(() => document.documentElement.classList.contains('dt-app') && getComputedStyle(document.querySelector('.dbpop .dq')).paddingRight === '27px'), 'app icon (dt-app) where the browser calendar icon was')
  ok(await ev(() => getComputedStyle(document.querySelector('.dbpop .dq')).backgroundImage.startsWith('url("data:image/svg+xml')), 'app calendar icon in the same place')
  await page.click('.dbpop .dq')
  await page.waitForSelector('.menu.menu-cal')
  let c = await ev(() => ({ head: document.querySelector('.menu-cal .dc-head span').textContent, on: document.querySelector('.menu-cal .dc-day.on').textContent,
    pop: !!document.querySelector('.dbpop'), z: +getComputedStyle(document.querySelector('.menu-cal')).zIndex > +getComputedStyle(document.querySelector('.dbpop')).zIndex }))
  ok(c.head === 'December 2026' && c.on === '14' && c.pop && c.z, 'clicking the field shows the app calendar (current values shown, above the popover)', c)
  await page.click('.menu-cal .cal-b[title="Next month"]')
  ok(await ev(() => document.querySelector('.menu-cal .dc-head span').textContent) === 'January 2027' && await open('.dbpop'), 'next month: clicking inside the calendar leaves the popover as is')
  await page.click('.menu-cal .dc-day:not(.out):text-is("8")'); await sleep(100)
  ok(await val() === '2027-01-08' && !(await open('.menu-cal')) && await open('.dbpop'), 'clicking a day changes the value and closes only the calendar', await val())
  // Press again to open, once more to close
  await page.click('.dbpop .dq'); await page.waitForSelector('.menu.menu-cal')
  await page.click('.dbpop .dq'); await sleep(80)
  ok(!(await open('.menu-cal')), 'pressing the open field again closes it')
  // Keyboard: open with Alt+↓ → next day, Enter
  await page.focus('.dbpop .dq'); await page.keyboard.press('Alt+ArrowDown'); await page.waitForSelector('.menu.menu-cal')
  ok(await ev(() => document.querySelector('.menu-cal .dc-day.kb').textContent) === '8', 'Alt+↓: from today, next day')
  await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowDown'); await page.keyboard.press('Enter'); await sleep(100)
  ok(await val() === '2027-01-16', 'keyboard: → ↓ Enter = 8 days later', await val())
  await page.focus('.dbpop .dq'); await page.keyboard.press('Alt+ArrowDown'); await page.waitForSelector('.menu.menu-cal')
  await page.keyboard.press('PageUp'); await sleep(50)
  ok(await ev(() => document.querySelector('.menu-cal .dc-head span').textContent) === 'December 2026', 'PageUp: Previous month')
  await page.keyboard.press('Escape'); await sleep(80)
  ok(!(await open('.menu-cal')) && await open('.dbpop'), 'Esc: closes only the calendar, popover stays')
  // Today · Clear
  await page.click('.dbpop .dq'); await page.waitForSelector('.menu.menu-cal')
  await page.click('.menu-cal .cal-b[title="Set to today"]'); await sleep(100)
  ok(await val() === await ev(() => new Date().toLocaleDateString('sv')), 'Today', await val())

  // ---- With time: date field + time field, time from the app list ----
  await page.click('.dbpop label.row >> text=Include time'); await sleep(100)
  const today = await ev(() => new Date().toLocaleDateString('sv'))
  ok(await val() === today + 'T09:00' && await ev(() => document.querySelectorAll('.dbpop .dq-pair').length === 1 && document.querySelector('.dbpop .dq-t').value === '09:00'), 'include time: a time field next to the date field', await val())
  await page.click('.dbpop .dq-t'); await page.waitForSelector('.menu.menu-time')
  const t = await ev(() => { const it = [...document.querySelectorAll('.menu-time .item')]; return { n: it.length, on: it.filter((i) => i.getAttribute('aria-checked') === 'true').map((i) => i.textContent), act: document.querySelector('.menu-time .item.active').textContent, pop: !!document.querySelector('.dbpop') } })
  ok(t.n === 96 && t.on.join() === '9:00 AM' && t.act === '9:00 AM' && t.pop, 'time list: 15-minute steps, current value checked', t)
  await ev(() => [...document.querySelectorAll('.menu-time .item')].find((i) => i.textContent === '2:30 PM').click()); await sleep(100)
  ok(await val() === today + 'T14:30' && !(await open('.menu-time')) && await open('.dbpop'), 'picking a time changes the value', await val())
  await page.focus('.dbpop .dq-t'); await page.keyboard.press('Alt+ArrowDown'); await page.waitForSelector('.menu.menu-time')
  await page.keyboard.press('ArrowDown'); await page.keyboard.press('Enter'); await sleep(100)
  ok(await val() === today + 'T14:45', 'keyboard: Alt+↓ ↓ Enter', await val())
  ok(await ev(() => getComputedStyle(document.querySelector('.dbpop .dq-t')).backgroundImage.includes('svg')), 'app clock icon in the time field too')
  await page.keyboard.press('Escape'); await sleep(80)

  // ---- Search window's date filter: the calendar opens above the search window ----
  await page.keyboard.press('Control+p'); await page.waitForSelector('.search .sf select[title="Date"]')
  await page.selectOption('.search .sf select[title="Date"]', 'custom')
  await page.click('.search .sf input[type=date][title="From this date"]'); await page.waitForSelector('.menu.menu-cal')
  ok(await ev(() => { const m = document.querySelector('.menu-cal'), r = m.getBoundingClientRect(), hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return m.contains(hit) }), 'calendar above the search window')
  await page.keyboard.press('Escape'); await sleep(80)
  ok(!(await open('.menu-cal')) && await open('.search'), 'Esc: only the calendar closes')

  ok(errs.length === 0, 'no errors', errs)
  console.log(H.fails() ? `FAILS ${H.fails()}` : 'ALL OK')
  await browser.close()
})().catch((e) => { console.error(e); process.exit(1) })
