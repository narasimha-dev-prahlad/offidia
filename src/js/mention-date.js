// ---- Date mentions · Reminders ----------------------------------------------------------------
// A date in text is <time data-date="YYYY-MM-DD[THH:MM]" [data-remind="1d"]>2026 December 25</time>.
// The document always stores the full date text (easy for other tools to read); when drawn, show it as a relative label like "Today · Tomorrow · December 25".
// In edit mode it is one chunk (contenteditable=false), and clicking it opens the calendar popover.
// Reminder (data-remind): how far ahead of the base time (9 AM that day if no time) to notify. Seen state lives in this browser, not the document.
const REMIND_MIN = { '0': 0, '5m': 5, '10m': 10, '15m': 15, '30m': 30, '1h': 60, '2h': 120, '1d': 1440, '2d': 2880, '1w': 10080 }
// [value, screen text] — values ('0', '1d' …) are kept as-is as keys stored in the document's data-remind. 'remind' context: "~ before notification" (translated differently from past-time "~ before")
const REMIND_DAY = [['0', tt('On the day (9 AM)')], ['1d', tt('1 day before (9 AM)')], ['2d', tt('2 days before (9 AM)')], ['1w', tt('1 week before (9 AM)')]]
const REMIND_TIME = [['0', tt('At time of event')], ['5m', tt('{n} minutes before', { n: 5 }, 'remind')], ['10m', tt('{n} minutes before', { n: 10 }, 'remind')], ['15m', tt('{n} minutes before', { n: 15 }, 'remind')], ['30m', tt('{n} minutes before', { n: 30 }, 'remind')],
  ['1h', tt('{n} hours before', { n: 1 }, 'remind')], ['2h', tt('{n} hours before', { n: 2 }, 'remind')], ['1d', tt('1 day before', null, 'remind')], ['2d', tt('2 days before', null, 'remind')]]
function validDateAttr(v) {
  v = str(v)
  const m = v.match(/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?$/)
  if (!m) return null
  const d = new Date(+m[1], +m[2] - 1, +m[3])
  if (d.getFullYear() !== +m[1] || d.getMonth() !== +m[2] - 1 || d.getDate() !== +m[3]) return null
  return !m[4] || (+m[4] < 24 && +m[5] < 60) ? v : null
}
const validRemind = (v, iso) => ((iso.includes('T') ? REMIND_TIME : REMIND_DAY).some(([k]) => k === v) ? v : null)
/** Sanitize: untrusted <time> → clean date chip (date·reminder attributes only, full date text). null if not a date. */
function cleanDateChip(src) {
  const iso = validDateAttr(src.getAttribute('data-date'))
  if (!iso) return null
  const el = INERT.createElement('time')
  el.setAttribute('data-date', iso)
  const rm = validRemind(src.getAttribute('data-remind'), iso)
  if (rm) el.setAttribute('data-remind', rm)
  el.textContent = fmtDate(iso)
  return el
}
const isoToDate = (iso) => { const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/); return new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0)) }
const plusDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n)
const timeLabel = (hm) => { const [hh, mm] = hm.split(':').map(Number); return fmtHM(hh, mm) }
/** Relative label: Today · Tomorrow · Yesterday · December 25 · (in another year) January 3, 2027, append "PM 3:00" if a time is present (English: Today · Dec 25 · Jan 3, 2027 · 3:00 PM) */
function dateLabel(iso, now = new Date()) {
  const d = isoToDate(iso)
  const diff = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()) - new Date(now.getFullYear(), now.getMonth(), now.getDate())) / 864e5)
  const day = diff === 0 ? tt('Today') : diff === 1 ? tt('Tomorrow') : diff === -1 ? tt('Yesterday')
    : d.getFullYear() !== now.getFullYear() ? fmtYMD(d.getFullYear(), d.getMonth() + 1, d.getDate()) : fmtMD(d.getMonth() + 1, d.getDate())
  return iso.includes('T') ? `${day} ${timeLabel(iso.slice(11))}` : day
}
const remindAt = (iso, rm) => new Date(isoToDate(iso.includes('T') ? iso : iso + 'T09:00').getTime() - REMIND_MIN[rm] * 60000)
const remindText = (iso, rm) => ((iso.includes('T') ? REMIND_TIME : REMIND_DAY).find(([k]) => k === rm) || (iso.includes('T') ? REMIND_DAY : REMIND_TIME).find(([k]) => k === rm) || ['', ''])[1]
/** Decorate the date chip by the current date (relative label, reminder mark, one chunk in edit mode). Called again when the day changes. */
function decorateDates(root, edit = S.mode === 'edit') {
  const now = new Date()
  for (const t of root.querySelectorAll('time[data-date]')) {
    const iso = validDateAttr(t.getAttribute('data-date'))
    if (!iso) continue
    const label = dateLabel(iso, now)
    if (t.textContent !== label) t.textContent = label
    const rm = validRemind(t.getAttribute('data-remind'), iso)
    t.classList.add('date-chip')
    t.classList.toggle('remind', !!rm)
    t.classList.toggle('due', !!rm && remindAt(iso, rm) <= now)
    const title = fmtDate(iso) + (rm ? ' · ' + tt('Reminder: {when}', { when: remindText(iso, rm) }) : '')
    if (t.title !== title) t.title = title
    if (edit && t.contentEditable !== 'false') t.contentEditable = 'false'
  }
}
/** Text typed after '@' → date. 2026-12-25 · 2026.12.25 · 2026 December 25 · 12/25 · December 25 · Today/Tomorrow/Yesterday/Day after tomorrow,
 *  English today/tomorrow/yesterday · Dec 25 · December 25 · Dec 25, 2026, Chinese 今天/明天/昨天/后天/前天 · 12月25日 · 2026年12月25日,
 *  Japanese 今日/明日/昨日/明後日/一昨日 (hiragana きょう/あした/あす/きのう/あさって/おととい also) · 12月25日
 *  — all understood regardless of UI language. Can append " 15:00". */
// [Korean, day offset, English, Chinese, Japanese (several space-separated words)]
const DAY_WORDS = [['Today', 0, 'today', '今天', '今日 きょう'], ['Tomorrow', 1, 'tomorrow', '明天', '明日 あした あす'], ['Yesterday', -1, 'yesterday', '昨天', '昨日 きのう'], // i18n-ignore — words the input understands
  ['Day after tomorrow', 2, '', '后天', '明後日 あさって'], ['Day before yesterday', -2, '', '前天', '一昨日 おととい']] // i18n-ignore — words the input understands
/** Name shown in the menu (DAY_WORDS day offset → UI language) */
const dayWordLabel = (d) => (d === 0 ? tt('Today') : d === 1 ? tt('Tomorrow') : d === -1 ? tt('Yesterday') : d === 2 ? tt('Day after tomorrow') : tt('Day before yesterday'))
const EN_MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']
/** English month name (first 3+ letters): 'dec' · 'dec.' · 'december' → 12, else 0 */
const enMonthOf = (w) => { w = str(w).toLowerCase().replace(/\.$/, ''); return w.length >= 3 ? EN_MONTHS.findIndex((m) => m.startsWith(w)) + 1 : 0 }
function parseMentionDate(s, now = new Date()) {
  s = str(s).trim().toLowerCase()
  let time = ''
  const tm = s.match(/\s+(\d{1,2}):(\d{2})$/)
  if (tm) { time = `T${pad2(tm[1])}:${tm[2]}`; s = s.slice(0, tm.index) }
  let day = ''
  const word = DAY_WORDS.find(([k, , en, zh, ja]) => s === k || (en && s === en) || s === zh || ja.split(' ').includes(s))
  let m
  if (word) day = ymd(plusDays(now, word[1]))
  else if ((m = s.match(/^(\d{4})[-./](\d{1,2})[-./](\d{1,2})\.?$/) || s.match(/^(\d{4})[\uB144年]\s*(\d{1,2})[\uC6D4月]\s*(\d{1,2})[\uC77C日号]?$/))) day = `${m[1]}-${pad2(m[2])}-${pad2(m[3])}`
  else if ((m = s.match(/^(\d{1,2})[-./](\d{1,2})$/) || s.match(/^(\d{1,2})[\uC6D4月]\s*(\d{1,2})[\uC77C日号]?$/))) day = `${now.getFullYear()}-${pad2(m[1])}-${pad2(m[2])}`
  else if ((m = s.match(/^([a-z]+\.?)\s*(\d{1,2})(?:st|nd|rd|th)?(?:,?\s*(\d{4}))?$/)) && enMonthOf(m[1])) day = `${m[3] || now.getFullYear()}-${pad2(enMonthOf(m[1]))}-${pad2(m[2])}` // Dec 25 · December 25 · Dec 25, 2026
  return day ? validDateAttr(day + time) : null
}
/** Date items in the mention (@) menu. While typing a date (@2026-1… · @Dec …), add a hint item so the menu does not close. */
function mentionDateItems(q, ctx) {
  const ql = q.trim().toLowerCase(), now = new Date()
  const item = (label, iso) => ({ date: true, label, icon: '📅', hint: fmtDate(iso), action: () => insertDateChip(ctx, iso) })
  const exact = ql && parseMentionDate(ql, now)
  if (exact) return [item(dateLabel(exact, now), exact)]
  const out = DAY_WORDS.filter(([k, d, en, zh, ja]) => (ql ? k.includes(ql) || (en && en.startsWith(ql)) || zh.includes(ql) || ja.split(' ').some((w) => w.startsWith(ql)) : Math.abs(d) <= 1)).map(([, d]) => item(dayWordLabel(d), ymd(plusDays(now, d))))
  const typingEn = /^[a-z]{3,}\.?(\s[\d,: ]*)?$/.test(ql) && !!enMonthOf(ql.match(/^[a-z]+/)[0])
  if (!out.length && (/^\d[\d\-./Date年月日号 :]*$/.test(ql) || typingEn)) out.push({ date: true, label: tt('Typing a date…'), icon: '📅', hint: tt('e.g. 2026-12-25 · 12/25 · Dec 25 · tomorrow 15:00'), action: () => {} })
  return out
}
function dateChipClick(e) {
  const chip = e.target.closest && e.target.closest('time[data-date]')
  if (!chip || !ui.page.contains(chip)) return false
  const el = editableOf(chip)
  if (S.mode !== 'edit' || pageLocked() || !el || !el.isContentEditable) return false // View mode·locked page·page behind: read only
  e.preventDefault()
  openDateChipPop(chip)
  return true
}
/** On chip click: change date via calendar, time, reminder, delete. One undo per change. */
function openDateChipPop(chip) {
  const el = editableOf(chip)
  if (!el || pageLocked()) return
  let view = null // 1st of the viewed month
  const cur = () => (document.contains(chip) ? validDateAttr(chip.getAttribute('data-date')) : null)
  const apply = (iso, rm) => {
    if (!cur() || !validDateAttr(iso)) return closePop()
    rm = rm ? validRemind(rm, iso) || '0' : null
    domEdit(el, () => { chip.setAttribute('data-date', iso); if (rm) chip.setAttribute('data-remind', rm); else chip.removeAttribute('data-remind') })
    decorateDates(el)
    rebuildPop()
    checkReminders()
  }
  openPop(chip, () => {
    const iso = cur()
    if (!iso) return null
    const day = iso.slice(0, 10), time = iso.slice(11), rm = validRemind(chip.getAttribute('data-remind'), iso), sel = isoToDate(day), today = ymd(new Date())
    if (!view) view = new Date(sel.getFullYear(), sel.getMonth(), 1)
    const withTime = (d) => d + (time ? 'T' + time : '')
    const nav = (n) => { view = new Date(view.getFullYear(), view.getMonth() + n, 1); rebuildPop() }
    const grid = h('div', { class: 'dc-grid' }, [0, 1, 2, 3, 4, 5, 6].map((i) => h('span', { class: 'dc-w' }, fmtDow(i))))
    const first = plusDays(view, -view.getDay())
    for (let i = 0; i < 42; i++) {
      const d = plusDays(first, i), k = ymd(d)
      grid.append(h('button', { type: 'button', class: 'dc-day' + (d.getMonth() !== view.getMonth() ? ' out' : '') + (k === today ? ' today' : '') + (k === day ? ' on' : ''),
        onclick: () => { view = null; apply(withTime(k), rm) } }, String(d.getDate())))
    }
    const ck = h('input', { type: 'checkbox' })
    ck.checked = !!time
    ck.addEventListener('change', () => apply(ck.checked ? day + 'T09:00' : day, rm))
    const ti = time ? h('input', { type: 'time', class: 'dc-time', value: time, 'aria-label': tt('Time') }) : null
    if (ti) ti.addEventListener('change', () => { if (/^\d{2}:\d{2}/.test(ti.value)) apply(day + 'T' + ti.value.slice(0, 5), rm) })
    const canNotify = 'Notification' in window && Notification.permission === 'default'
    return h('div', { class: 'dpop' },
      h('div', { class: 'cur-date' }, fmtDate(day) + (time ? ' ' + timeLabel(time) : ''), h('small', null, ' · ' + dateLabel(iso))),
      h('div', { class: 'dc-head' }, popBtn('‹', () => nav(-1), 'x'), h('span', null, fmtYM(view.getFullYear(), view.getMonth() + 1)), popBtn('›', () => nav(1), 'x')),
      grid,
      h('label', { class: 'row' }, ck, ' ' + tt('Include time'), ti),
      h('label', { class: 'row' }, h('span', { class: 'lb' }, ico(tt('🔔 Reminder'))),
        popSel([['', tt('None')], ...(time ? REMIND_TIME : REMIND_DAY)], rm || '', (v) => apply(iso, v || null))),
      rm && canNotify ? popBtn(tt('Also get browser notifications…'), () => { Promise.resolve(Notification.requestPermission()).then((p) => { rebuildPop(); checkReminders(); if (p === 'granted') fcmInit() }, () => {}) }, 'wide') : null,
      h('div', { class: 'acts' },
        popBtn(tt('Set to today'), () => { view = null; apply(withTime(today), rm) }),
        popBtn(tt('🗑 Delete'), () => { closePop(); if (cur()) { domEdit(el, () => chip.remove()); checkReminders(); if (el.isContentEditable) el.focus({ preventScroll: true }) } }, 'danger')))
  }, { cls: 'datepop', focus: '.dc-day.on', onClose: () => {
    // On close, return the caret right behind the chip (to keep writing)
    if (!document.contains(chip) || !el.isContentEditable || S.mode !== 'edit') return
    el.focus({ preventScroll: true })
    const c = document.createRange()
    c.setStartAfter(chip)
    c.collapse(true)
    getSelection().removeAllRanges()
    getSelection().addRange(c)
  } })
}

// Reminders: scan all date chips in the document and notify due ones via the in-app banner · sidebar (🔔 reminders, dot beside page) · browser notification (if permitted).
const RM = { all: [], due: [], sig: '', timer: 0, tick: 0 }
const remindSeenKey = () => 'offidia:remind-seen:' + S.doc.docId
/** [{ key, pageId, blockId, iso, rm, at, text }] — chronological */
function collectReminders() {
  const out = [], dup = new Set() // Same text·date counted once, like copies in synced blocks
  const tplEd = tplEditIds(), arch = archivedIds()
  for (const p of S.doc.pages) if (!p.tpl && !tplEd.has(p.id) && !arch.has(p.id)) { // Archived pages stay quiet until unarchived
    const pr = typeof cleanRemind === 'function' ? cleanRemind(p.remind) : null // Page reminder: whole note·todo page
    if (pr) out.push({ key: `page:${p.id}|${pr.date}|${pr.rm}`, pageId: p.id, blockId: null, iso: pr.date, rm: pr.rm, at: remindAt(pr.date, pr.rm).getTime(), text: '' })
    for (const b of p.blocks || []) {
      if (b.type === 'todo' && b.checked) continue // Finished todos disable both chip and structured reminders
      const tr = b.type === 'todo' && typeof cleanRemind === 'function' ? cleanRemind(b.remind) : null
      if (tr) { const bt = htmlToText(b.html || '').replace(/\s+/g, ' ').trim(); dup.add(`${tr.date}|${tr.rm}|${bt}`); out.push({ key: `${b.id}|${tr.date}|${tr.rm}|todo`, pageId: p.id, blockId: b.id, iso: tr.date, rm: tr.rm, at: remindAt(tr.date, tr.rm).getTime(), text: bt.length > 60 ? bt.slice(0, 60) + '…' : bt }) }
      for (const html of blockHtmls(b)) { // Text · caption · table cell
    if (typeof html !== 'string' || !html.includes('data-remind')) continue
    const d = INERT.createElement('div')
    d.innerHTML = html
    for (const t of d.querySelectorAll('time[data-date][data-remind]')) {
      const iso = validDateAttr(t.getAttribute('data-date')), rm = iso && validRemind(t.getAttribute('data-remind'), iso)
      if (!rm) continue
      const text = (d.textContent || '').replace(/\s+/g, ' ').trim()
      if (dup.has(`${iso}|${rm}|${text}`)) continue
      dup.add(`${iso}|${rm}|${text}`)
      out.push({ key: `${b.id}|${iso}|${rm}`, pageId: p.id, blockId: b.id, iso, rm, at: remindAt(iso, rm).getTime(), text: text.length > 60 ? text.slice(0, 60) + '…' : text })
      }
    }
  }
  }
  return out.sort((a, b) => a.at - b.at)
}
/** Recompute due reminders and reflect on screen (banner · sidebar · chip color). Exclude seen reminders and those over 30 days past. */
function checkReminders() {
  if (!S.doc || !ui.remindBtn) return
  const now = Date.now(), seen = lsGet(remindSeenKey(), {}) || {}
  RM.all = collectReminders()
  RM.due = RM.all.filter((r) => r.at <= now && now - r.at < 30 * 864e5 && seen[r.key] !== 'a')
  // Browser notification only once per reminder
  let changed = false
  for (const r of RM.due) {
    if (seen[r.key]) continue
    seen[r.key] = 'n'
    changed = true
    if ('Notification' in window && Notification.permission === 'granted') {
      const p = pageById(r.pageId)
      try { new Notification(`🔔 ${dateLabel(r.iso)} · ` + ((p && p.title) || tt('Untitled')), { body: r.text, tag: r.key }) } catch { /* unsupported environment */ }
    }
  }
  const alive = new Set(RM.all.map((r) => r.key))
  for (const k of Object.keys(seen)) if (!alive.has(k)) { delete seen[k]; changed = true }
  if (changed) lsSet(remindSeenKey(), Object.keys(seen).length ? seen : null)
  const sig = RM.due.map((r) => r.key).join(',') + '#' + RM.all.length + '#' + RM.all.filter((r) => r.at > now).length + '#' + ymd(new Date())
  if (ui.page) decorateDates(ui.page)
  if (sig === RM.sig) return
  RM.sig = sig
  renderReminderUi()
}
function renderReminderUi() {
  const due = RM.due, n = due.length, now = Date.now()
  if (n) {
    const r = due[0], p = pageById(r.pageId)
    ui.remindBanner.replaceChildren(...[h('span', null, svgIcon('bell')),
      h('span', { class: 'grow' }, h('b', null, dateLabel(r.iso)), ' · ' + ((p && p.title) || tt('Untitled')) + (r.text ? ` — ${r.text}` : '') + (n > 1 ? ' ' + tt('(+{n} more)', { n: n - 1 }) : '')),
      h('button', { onclick: () => gotoReminder(r) }, tt('Open')),
      n > 1 && h('button', { onclick: (e) => openReminderList(e.currentTarget) }, tt('View all')),
      h('button', { class: 'primary', onclick: () => ackReminders(due.map((x) => x.key)) }, tt('OK'))].filter(Boolean))
  } else ui.remindBanner.textContent = ''
  ui.remindBanner.hidden = !n
  const upcoming = RM.all.filter((r) => r.at > now).length
  const detail = n ? tt('{n} reminders due', { n }) : upcoming ? tt('{n} upcoming reminders', { n: upcoming }) : ''
  ui.remindBtn.title = tt('Inbox')
  ui.remindBtn.setAttribute('aria-label', detail ? `${tt('Inbox')} · ${detail}` : tt('Inbox'))
  ui.remindBadge.hidden = !n
  ui.remindBadge.textContent = n ? String(n) : ''
  markReminderTree()
}
/** Dot pages with due reminders in the sidebar tree (nearest visible ancestor if page not visible). */
function markReminderTree() {
  if (!ui.tree || !RM.due.length) return
  const nodes = new Map($$('.tnode', ui.tree).map((n) => [n.dataset.id, n]))
  for (const r of RM.due) {
    let p = pageById(r.pageId)
    const seen = new Set()
    while (p && !nodes.has(p.id) && !seen.has(p.id)) { seen.add(p.id); p = pageById(p.parent) }
    const node = p && nodes.get(p.id)
    if (node) { node.classList.add('has-remind'); node.title = tt('Has reminders due') }
  }
}
function ackReminders(keys) {
  const seen = lsGet(remindSeenKey(), {}) || {}
  for (const k of keys) seen[k] = 'a'
  lsSet(remindSeenKey(), seen)
  RM.sig = ''
  checkReminders()
  renderTree()
}
function gotoReminder(r) {
  if (!pageById(r.pageId)) return
  if (sideNarrow()) setSideHidden(true)
  if (r.pageId !== S.pageId) go(r.pageId)
  if (r.blockId) jumpToBlock(r.blockId) // Page reminders have no block
}
function openReminderList(anchor) {
  const now = Date.now()
  const item = (r) => { const p = pageById(r.pageId); return { label: `${dateLabel(r.iso)} · ` + ((p && p.title) || tt('Untitled')), icon: r.at <= now ? '🔔' : '🕒', hint: (r.text || '') + ' (' + tt('Reminder: {when}', { when: remindText(r.iso, r.rm) }) + ')', action: () => gotoReminder(r) } }
  const due = RM.due, next = RM.all.filter((r) => r.at > now).slice(0, 20)
  openMenu(anchor.getBoundingClientRect(), [
    { section: tt('Inbox') },
    ...(due.length ? [{ section: tt('Due') }, ...due.map(item), { label: tt('Mark all as seen'), icon: '✓', action: () => ackReminders(due.map((r) => r.key)) }] : []),
    ...(next.length ? [{ section: tt('Upcoming') }, ...next.map(item)] : []),
    ...(!due.length && !next.length ? [{ label: tt('No reminders'), off: true }] : []),
  ], { keyboard: true, cls: 'inbox-menu' })
}
/** Once at boot: add emoji short names to the dictionary, start reminder checking. */
function initInputExtras() {
  emojiShortNames()
  changeHooks.push(() => { clearTimeout(RM.timer); RM.timer = setTimeout(checkReminders, 600) })
  document.addEventListener('visibilitychange', () => { if (!document.hidden) checkReminders() })
  RM.tick = setInterval(checkReminders, 20000)
  checkReminders()
}
/** Insert the chosen date as a date chip (<time data-date>), not text. iso: 'YYYY-MM-DD' or 'YYYY-MM-DDTHH:MM' */
function insertDateChip(ctx, iso) {
  const el = ctx.el
  if (!document.contains(el) || !validDateAttr(iso) || pageLocked()) return
  const end = Math.max(caretOffset(el), ctx.start + ctx.len)
  domEdit(el, () => {
    const r = rangeOf(el, ctx.start, end)
    r.deleteContents()
    const chip = document.createElement('time')
    chip.setAttribute('data-date', iso)
    chip.textContent = fmtDate(iso)
    const sp = document.createTextNode(' ') // Place for the caret behind the chip
    r.insertNode(sp)
    r.insertNode(chip)
    decorateDates(el)
    const c = document.createRange()
    c.setStart(sp, 1)
    c.collapse(true)
    getSelection().removeAllRanges()
    getSelection().addRange(c)
  })
}

