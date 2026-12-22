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
  const txt = str(src.getAttribute('data-txt')).trim().slice(0, 200); if (txt) el.setAttribute('data-txt', txt)
  if (src.getAttribute('data-speak') === '0') el.setAttribute('data-speak', '0')
  if (src.getAttribute('data-loud') === '0') el.setAttribute('data-loud', '0')
  if (src.getAttribute('data-force') === '1') el.setAttribute('data-force', '1')
  const act = typeof cleanRemindAction === 'function' ? cleanRemindAction({ kind: src.getAttribute('data-act-kind'), value: src.getAttribute('data-act-val'), label: src.getAttribute('data-act-label') }) : null
  if (act) { el.setAttribute('data-act-kind', act.kind); el.setAttribute('data-act-val', act.value); if (act.label) el.setAttribute('data-act-label', act.label) }
  const tpkg = validPkg(src.getAttribute('data-trigger')); if (tpkg) el.setAttribute('data-trigger', tpkg)
  const rep = src.getAttribute('data-repeat'); if (['daily', 'weekly', 'monthly'].includes(rep)) el.setAttribute('data-repeat', rep) // Roundtrip only: chips collect one-off (structured remind carries repeat)
  const ru = validDateAttr(src.getAttribute('data-repeat-until')); if (ru) el.setAttribute('data-repeat-until', ru.slice(0, 10))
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
    const txt = t.getAttribute('data-txt')
    const tpkg = str(t.getAttribute('data-trigger')).trim()
    const title = fmtDate(iso) + (txt ? ' · ' + txt : '') + (rm ? ' · ' + tt('Reminder: {when}', { when: remindText(iso, rm) }) : '') + (tpkg.length >= 1 && tpkg.length <= 128 && /^[A-Za-z0-9_.-]+$/.test(tpkg) ? ' · ' + tpkg : '')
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
/** Natural reminder sentence (typed or dictated) → {date, rm|null, txt}; rm null = no explicit offset.
 *  EN + Bengali + Gujarati: day words, am/pm and 24h times, সকাল ৯টা / સવારે ૯ વાગ્યે,
 *  relative "in 2 hours" / "২ ঘণ্টা পরে" / "૨ કલાક પછી", offset "1 day before" / "1 দিন আগে".
 *  Leftover words (minus date/time/filler) become txt. */
const foldRemindDigits = (s) => s.replace(/[০-৯]/g, (c) => String(c.charCodeAt(0) - 0x09e6)).replace(/[૦-૯]/g, (c) => String(c.charCodeAt(0) - 0x0ae6)) // Bengali/Gujarati digits → ASCII
const RM_DAY_WORDS_X = [['আজ', 0], ['আগামীকাল', 1], ['কাল', 1], ['পরশু', 2], ['গতকাল', -1], ['આજે', 0], ['આવતીકાલે', 1], ['કાલે', 1], ['પરમદિવસે', 2], ['ગઈકાલે', -1]].sort((a, b) => b[0].length - a[0].length) // i18n-ignore — day words the input understands, longest first
const RM_MONTHS_X = ['জানুয়ারি', 'ফেব্রুয়ারি', 'মার্চ', 'এপ্রিল', 'মে', 'জুন', 'জুলাই', 'আগস্ট', 'সেপ্টেম্বর', 'অক্টোবর', 'নভেম্বর', 'ডিসেম্বর', 'જાન્યુઆરી', 'ફેબ્રુઆરી', 'માર્ચ', 'એપ્રિલ', 'મે', 'જૂન', 'જુલાઈ', 'ઑગસ્ટ', 'સપ્ટેમ્બર', 'ઓક્ટોબર', 'નવેમ્બર', 'ડિસેમ્બર'] // i18n-ignore — month names, index % 12 = month-1
const RM_FILLER = /^(remind me( to)?|please remind me( to)?|আমাকে মনে করিয়ে দাও|আমাকে মনে করিয়ে দিও|মনে করিয়ে দাও|মনে করিয়ে দিও|યાદ કરાવજે|યાદ અપાવજે)\s+/i // i18n-ignore — "remind me" lead-ins in EN/BN/GU
function cleanRemindLabel(t) {
  let s = t.replace(/\s+/g, ' ').trim()
  for (let i = 0; i < 2; i++) { const m = s.match(RM_FILLER); if (!m) break; s = s.slice(m[0].length) }
  return s.replace(/\s+please\.?$/i, '').replace(/^(at|on)\s+/i, '').replace(/^[-–—:,;]+\s*/, '').replace(/\s*[-–—:,;]+$/, '').trim()
}
function parseRemindText(s, now = new Date()) {
  let t = foldRemindDigits(str(s).trim())
  if (!t) return null
  let rm = null, time = ''
  const cut = (i, j) => { t = (t.slice(0, i) + ' ' + t.slice(j)).replace(/\s+/g, ' ').trim() }
  const setTime = (hh, mm) => { time = `T${pad2(hh)}:${pad2(mm)}` }
  // Relative: in 2 hours / ২ ঘণ্টা পরে / ૨ કલાક પછી
  let m = t.match(/\b(?:in|after)\s+(\d+)\s*(hours?|hrs?|h|minutes?|mins?|m)\b/i) || t.match(/\b(\d+)\s*(hours?|hrs?|h|minutes?|mins?|m)\s+(?:later|from now)\b/i) || t.match(/(\d+)\s*(ঘণ্টা|ঘন্টা|মিনিট)\s*(?:পরে|পর)/) || t.match(/(\d+)\s*(કલાક|કલાકો|મિનિટ)\s*પછી/)
  if (m) {
    // Bare "m" is minutes; only h/hours is an hour (it used to mean hours, so "in 5m" landed 5 hours late).
    const dt = new Date(now.getTime() + (+m[1]) * (/^(h|hours?|hrs?)$/i.test(m[2]) ? 3600000 : 60000))
    return { date: `${ymd(dt)}T${pad2(dt.getHours())}:${pad2(dt.getMinutes())}`, rm: null, txt: cleanRemindLabel(t.slice(0, m.index) + ' ' + t.slice(m.index + m[0].length)) }
  }
  // Offset before: 1 day before / ১ দিন আগে / ૧ દિવસ પહેલાં
  m = t.match(/(\d+)\s*(days?|d)\s+before\b/i) || t.match(/(\d+)\s*দিন\s*আগে/) || t.match(/(\d+)\s*દિવસ\s*પહેલાં/)
  if (m) { const n = +m[1]; rm = n === 1 ? '1d' : n === 2 ? '2d' : n >= 7 ? '1w' : null; cut(m.index, m.index + m[0].length) }
  // Time of day: 9am / 15:00 / সকাল ৯টা / સવારે ૯ વાગ્યે
  if ((m = t.match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i))) { let hh = +m[1] % 12; if (m[3].toLowerCase() === 'pm') hh += 12; setTime(hh, +(m[2] || 0)); cut(m.index, m.index + m[0].length) }
  else if ((m = t.match(/\b(\d{1,2}):(\d{2})\b/))) { setTime(+m[1], +m[2]); cut(m.index, m.index + m[0].length) }
  else {
    const per = t.match(/(সকাল|সন্ধ্যা|বিকাল|রাত)\s*(\d{1,2})/) || t.match(/(સવારે|સાંજે|બપોરે|રાત્રે)\s*(\d{1,2})/)
    const suf = per ? null : (t.match(/(\d{1,2})(টা|টায়|বাজে)/) || t.match(/(\d{1,2})\s*(વાગ્યે|કલાકે)/))
    const mm2 = per || suf
    if (mm2) { let hh = +(per ? per[2] : suf[1]); if (per && /সন্ধ্যা|বিকাল|রাত|સાંજે|બપોરે|રાત્રે/.test(per[1]) && hh < 12) hh += 12; setTime(hh, 0); cut(mm2.index, mm2.index + mm2[0].length) }
  }
  // Whole remainder is a plain date (existing parser): no label.
  const whole = parseMentionDate(t, now)
  if (whole) return { date: time ? whole.slice(0, 10) + time : whole, rm, txt: '' }
  // Day words anywhere: EN (word boundaries) then BN/GU (script words, longest first).
  let day = ''
  const tl = t.toLowerCase()
  const enDay = DAY_WORDS.flatMap(([k, d, en]) => [[k.toLowerCase(), d], ...(en ? [[en, d]] : [])]).sort((a, b) => b[0].length - a[0].length)
  let hit = null
  for (const [w, d] of enDay) { const i = tl.indexOf(w); if (i >= 0 && (i === 0 || /[^a-z0-9]/.test(tl[i - 1])) && (i + w.length >= tl.length || /[^a-z0-9]/.test(tl[i + w.length]))) { hit = [i, i + w.length, d]; break } }
  if (!hit) for (const [w, d] of RM_DAY_WORDS_X) { const i = t.indexOf(w); if (i >= 0 && (i === 0 || !/[\p{L}\p{M}]/u.test(t[i - 1])) && (i + w.length >= t.length || !/[\p{L}\p{M}]/u.test(t[i + w.length]))) { hit = [i, i + w.length, d]; break } }
  if (hit) { day = ymd(plusDays(now, hit[2])); cut(hit[0], hit[1]) }
  if (!day) { // Numeric or month-name date inside the sentence
    let mm = t.match(/(\d{4})-(\d{1,2})-(\d{1,2})/)
    if (mm && validDateAttr(`${mm[1]}-${pad2(mm[2])}-${pad2(mm[3])}`)) { day = `${mm[1]}-${pad2(mm[2])}-${pad2(mm[3])}`; cut(mm.index, mm.index + mm[0].length) }
    else if ((mm = t.match(/\b(\d{1,2})[/.](\d{1,2})(?:[/.](\d{4}))?\b/))) { const iso = `${mm[3] || now.getFullYear()}-${pad2(mm[1])}-${pad2(mm[2])}`; if (validDateAttr(iso)) { day = iso; cut(mm.index, mm.index + mm[0].length) } }
    else {
      const wre = /[^\s]+/g; let wm
      while (!day && (wm = wre.exec(t))) {
        const wclean = wm[0].replace(/^[^\p{L}\d]+|[^\p{L}\d]+$/gu, '')
        let mon = enMonthOf(wclean)
        if (!mon) { const ix = RM_MONTHS_X.indexOf(wclean); if (ix >= 0) mon = (ix % 12) + 1 }
        if (!mon) continue
        const dm = t.slice(wre.lastIndex).match(/^\s*(\d{1,2})(?:st|nd|rd|th)?(?:\s*,?\s*(\d{4}))?\b/i)
        if (!dm) continue
        const iso = `${dm[2] || now.getFullYear()}-${pad2(mon)}-${pad2(+dm[1])}`
        if (!validDateAttr(iso)) continue
        day = iso; cut(wm.index, wm.index + wm[0].length + dm[0].length)
      }
    }
  }
  if (!day) return null
  const date = validDateAttr(day + time)
  return date ? { date, rm, txt: cleanRemindLabel(t) } : null
}
/** Date items in the mention (@) menu. While typing a date (@2026-1… · @Dec …), add a hint item so the menu does not close. */
function mentionDateItems(q, ctx) {
  const ql = q.trim().toLowerCase(), now = new Date()
  const item = (label, iso) => ({ date: true, label, icon: '📅', hint: fmtDate(iso), action: () => insertDateChip(ctx, iso) })
  const exact = ql && parseMentionDate(ql, now)
  if (exact) return [item(dateLabel(exact, now), exact)]
  const koTm = ql && ql.match(/^(\d{1,2})[월\u6708]\s*(\d{1,2})[일\u65E5号]?\s*(\d{1,2}):(\d{2})$/) // Korean month/day + time typed after @
  if (koTm) { const iso = validDateAttr(`${now.getFullYear()}-${pad2(+koTm[1])}-${pad2(+koTm[2])}T${pad2(+koTm[3])}:${pad2(+koTm[4])}`); if (iso) return [item(dateLabel(iso, now), iso)] }
  const out = DAY_WORDS.filter(([k, d, en, zh, ja]) => (ql ? k.includes(ql) || (en && en.startsWith(ql)) || zh.includes(ql) || ja.split(' ').some((w) => w.startsWith(ql)) : Math.abs(d) <= 1)).map(([, d]) => item(dayWordLabel(d), ymd(plusDays(now, d))))
  const typingEn = /^[a-z]{3,}\.?(\s[\d,: ]*)?$/.test(ql) && !!enMonthOf(ql.match(/^[a-z]+/)[0])
  if (!out.length && (/^\d[\d\-./Date年月日号월일년 :]*$/.test(ql) || typingEn)) out.push({ date: true, label: tt('Typing a date…'), icon: '📅', hint: tt('e.g. 2026-12-25 · 12/25 · Dec 25 · tomorrow 15:00'), action: () => {} })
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
  let chipTxt = chip.getAttribute('data-txt') || ''
  let chipSpeak = chip.getAttribute('data-speak') !== '0'
  let chipLoud = chip.getAttribute('data-loud') !== '0'
  let chipForce = chip.getAttribute('data-force') === '1'
  let chipActKind = chip.getAttribute('data-act-kind') || '', chipActValue = chip.getAttribute('data-act-val') || '', chipActLabel = chip.getAttribute('data-act-label') || ''
  let chipActInp = null, chipActLabelInp = null
  let chipRec = null
  const stopChipRec = () => { if (chipRec) { const r = chipRec; chipRec = null; try { r.stop() } catch { /* already stopped */ } } }
  const curDate = (iso) => h('div', { class: 'cur-date' }, fmtDate(iso.slice(0, 10)) + (iso.includes('T') ? ' ' + timeLabel(iso.slice(11)) : ''), h('small', null, ' · ' + dateLabel(iso)))
  // typed: typing in the time field — rebuilding would lose the field, so only the header line swaps (ui-datetime.js dtTyped)
  const apply = (iso, rm, typed = false) => {
    if (!cur() || !validDateAttr(iso)) return closePop()
    rm = rm ? validRemind(rm, iso) || '0' : null
    domEdit(el, () => {
      chip.setAttribute('data-date', iso)
      if (rm) chip.setAttribute('data-remind', rm); else chip.removeAttribute('data-remind')
      const tx = chipTxt.trim().slice(0, 200); if (tx) chip.setAttribute('data-txt', tx); else chip.removeAttribute('data-txt')
      if (chipSpeak) chip.removeAttribute('data-speak'); else chip.setAttribute('data-speak', '0')
      if (chipLoud) chip.removeAttribute('data-loud'); else chip.setAttribute('data-loud', '0')
      if (chipForce) chip.setAttribute('data-force', '1'); else chip.removeAttribute('data-force')
      const cact = typeof cleanRemindAction === 'function' ? cleanRemindAction({ kind: chipActKind, value: chipActValue, label: chipActLabel }) : null
      if (cact) { chip.setAttribute('data-act-kind', cact.kind); chip.setAttribute('data-act-val', cact.value); if (cact.label) chip.setAttribute('data-act-label', cact.label); else chip.removeAttribute('data-act-label') }
      else { chip.removeAttribute('data-act-kind'); chip.removeAttribute('data-act-val'); chip.removeAttribute('data-act-label') }
    })
    decorateDates(el)
    const hd = typed && pop && pop.el.querySelector('.cur-date')
    if (hd) hd.replaceWith(curDate(iso)); else rebuildPop()
    checkReminders()
  }
  const applyNow = () => { const iso = cur(); if (iso) apply(iso, validRemind(chip.getAttribute('data-remind'), iso)) }
  openPop(chip, () => {
    const iso = cur()
    if (!iso) return null
    const day = iso.slice(0, 10), time = iso.slice(11), rm = validRemind(chip.getAttribute('data-remind'), iso), sel = isoToDate(day), today = ymd(new Date())
    if (!view) view = new Date(sel.getFullYear(), sel.getMonth(), 1)
    const withTime = (d) => { const t = (cur() || iso).slice(11); return d + (t ? 'T' + t : '') } // Time read from the chip: typed edits land without a rebuild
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
    if (ti) ti.addEventListener('change', (e) => {
      if (!/^\d{2}:\d{2}/.test(ti.value)) return
      const v = day + 'T' + ti.value.slice(0, 5)
      if (dtTyped(e)) dtTypedEdit(ti, () => apply(v, rm, true)); else apply(v, rm)
    })
    const canNotify = 'Notification' in window && Notification.permission === 'default'
    const txtInp = h('input', { class: 'dc-txt remind-date', value: chipTxt, placeholder: tt('What to remind about (optional)'), 'aria-label': tt('Reminder text') })
    txtInp.addEventListener('input', () => { chipTxt = txtInp.value })
    txtInp.addEventListener('change', () => { chipTxt = txtInp.value; applyNow() })
    const spkCk = h('input', { type: 'checkbox' })
    spkCk.checked = chipSpeak
    spkCk.addEventListener('change', () => { chipSpeak = spkCk.checked; applyNow() })
    const ldCk = h('input', { type: 'checkbox' })
    ldCk.checked = chipLoud
    ldCk.addEventListener('change', () => { chipLoud = ldCk.checked; applyNow() })
    const frCk = h('input', { type: 'checkbox' })
    frCk.checked = chipForce
    frCk.addEventListener('change', () => { chipForce = frCk.checked; applyNow() })
    const chipSync = () => { if (chipActInp) chipActValue = chipActInp.value; if (chipActLabelInp) chipActLabel = chipActLabelInp.value }
    const chipActRow = () => {
      const kindSel = popSel([['', tt('No action')], ['call', tt('Call')], ['email', tt('Email')], ['app', tt('Open app')]], chipActKind, (v) => { chipSync(); if (v !== chipActKind) { chipActValue = ''; chipActLabel = '' } chipActKind = v; rebuildPop() })
      const parts = [h('label', { class: 'row' }, h('span', { class: 'lb' }, tt('Action')), kindSel)]
      if (chipActKind === 'call' || chipActKind === 'email') {
        chipActInp = h('input', { class: 'dc-txt remind-act-val', value: chipActValue, placeholder: chipActKind === 'call' ? '+8801712345678' : 'name@example.com', spellcheck: 'false', 'aria-label': chipActKind === 'call' ? tt('Phone number') : tt('Email address') })
        chipActInp.addEventListener('input', () => { chipActValue = chipActInp.value })
        chipActInp.addEventListener('change', () => { chipActValue = chipActInp.value; applyNow() })
        parts.push(chipActInp)
        try {
          const np = window.Capacitor?.Plugins?.OffidiaNative
          if (np && typeof np.listContacts === 'function') parts.push(popBtn(tt('Contacts'), () => { chipSync(); openRemindContactPicker(chipActKind, (val, name) => { chipActValue = val; if (name) chipActLabel = name; rebuildPop(); applyNow() }) }, 'wide'))
        } catch { /* native contacts unavailable */ }
      } else if (chipActKind === 'app') {
        let selApp = null
        try {
          const np = window.Capacitor?.Plugins?.OffidiaNative
          if (np && typeof np.listApps === 'function') {
            selApp = h('select', { class: 'dc-txt remind-act-app', 'aria-label': tt('Open app') })
            selApp.append(h('option', { value: '' }, tt('Choose app')))
            listAppsCached(np).then((r) => { for (const a of (r && r.apps) || []) selApp.append(h('option', { value: a.pkg }, a.label ? `${a.label} (${a.pkg})` : a.pkg)); if (validPkg(chipActValue)) selApp.value = chipActValue }).catch(() => {})
            selApp.addEventListener('change', () => { if (selApp.value) { chipActValue = selApp.value; const op = selApp.options[selApp.selectedIndex]; if (op) { const lb = String(op.textContent || '').split(' (')[0]; if (lb) chipActLabel = lb } applyNow() } })
          }
        } catch { /* native app list unavailable */ }
        chipActInp = selApp || h('input', { class: 'dc-txt remind-act-val', value: chipActValue, placeholder: 'com.example.app', spellcheck: 'false', 'aria-label': tt('App package') })
        if (!selApp) { chipActInp.addEventListener('input', () => { chipActValue = chipActInp.value }); chipActInp.addEventListener('change', () => { chipActValue = chipActInp.value; applyNow() }) }
        parts.push(chipActInp)
      }
      if (chipActKind) {
        chipActLabelInp = h('input', { class: 'dc-txt remind-act-label', value: chipActLabel, placeholder: tt('Button label (optional)'), 'aria-label': tt('Button label (optional)') })
        chipActLabelInp.addEventListener('input', () => { chipActLabel = chipActLabelInp.value })
        chipActLabelInp.addEventListener('change', () => { chipActLabel = chipActLabelInp.value; applyNow() })
        parts.push(chipActLabelInp)
      }
      return parts
    }
    let micBtn = null
    if (speechRecSupported()) micBtn = popBtn('🎤', () => {
      if (chipRec) { stopChipRec(); micBtn.classList.remove('recording'); return }
      micBtn.classList.add('recording')
      chipRec = startRemindDictation({ onText: (fin, inter) => { const tx = (fin || inter || '').trim(); if (tx) { chipTxt = tx; txtInp.value = tx } }, onError: (e) => { chipRec = null; micBtn.classList.remove('recording'); toast(rmDictationErrorText(e)) }, onEnd: () => { chipRec = null; micBtn.classList.remove('recording') } })
      if (!chipRec) micBtn.classList.remove('recording')
    }, 'rm-mic')
    return h('div', { class: 'dpop' },
      curDate(iso),
      h('div', { class: 'dc-head' }, popBtn('‹', () => nav(-1), 'x'), h('span', null, fmtYM(view.getFullYear(), view.getMonth() + 1)), popBtn('›', () => nav(1), 'x')),
      grid,
      h('label', { class: 'row' }, ck, ' ' + tt('Include time'), ti),
      h('label', { class: 'row' }, h('span', { class: 'lb' }, ico(tt('🔔 Reminder'))),
        popSel([['', tt('None')], ...(time ? REMIND_TIME : REMIND_DAY)], rm || '', (v) => apply(cur() || iso, v || null))),
      txtInp,
      micBtn,
      h('label', { class: 'row' }, spkCk, ' ' + tt('Speak when due')),
      h('label', { class: 'row' }, ldCk, ' ' + tt('Loud notification')),
      h('label', { class: 'row' }, frCk, ' ' + tt('Forceful alarm until done')),
      ...chipActRow(),
      rm && canNotify ? popBtn(tt('Also get browser notifications…'), () => { Promise.resolve(Notification.requestPermission()).then((p) => { rebuildPop(); checkReminders(); if (p === 'granted') fcmInit() }, () => {}) }, 'wide') : null,
      h('div', { class: 'acts' },
        popBtn(tt('Set to today'), () => { view = null; apply(withTime(today), rm) }),
        popBtn(tt('🗑 Delete'), () => { closePop(); if (cur()) { domEdit(el, () => chip.remove()); checkReminders(); if (el.isContentEditable) el.focus({ preventScroll: true }) } }, 'danger')))
  }, { cls: 'datepop', focus: '.dc-day.on', onClose: () => {
    stopChipRec()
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
const RM = { all: [], due: [], trig: [], sig: '', timer: 0, tick: 0, alertAt: {} }
const remindSeenKey = () => 'offidia:remind-seen:' + S.doc.docId
const remindSpokenKey = () => 'offidia:remind-spoken:' + S.doc.docId // Spoken-once map (remind-speech.js); same per-doc sync behaviour as seen
const remindSnoozeKey = () => 'offidia:remind-snooze:' + S.doc.docId // {key: untilMs}; -1 = done forever (app-open Done on non-to-do)
function remindSnoozedUntil(key) {
  const m = lsGet(remindSnoozeKey(), {}) || {}
  const v = m[key]
  if (Number.isFinite(v)) return v
  const bk = remindBaseKey(key) // Structured block reminders end in |todo; snoozeReminders stores base key
  return Number.isFinite(m[bk]) ? m[bk] : 0
}
function remindSnoozed(key, now = Date.now()) { const u = remindSnoozedUntil(key); return u === -1 || u > now }
function setRemindSnooze(map) { lsSet(remindSnoozeKey(), Object.keys(map).length ? map : null) }
const remindBaseKey = (k) => String(k || '').replace(/\|(due|todo)$/, '') // Native timed keys carry a |due suffix (JS block keys carry |todo)
const remindAlertKey = () => 'offidia:remind-alert:' + S.doc.docId // Persisted loud-repeat clock so a reload does not restart the 10-minute cycle
let alertLoadedDoc = null
function loadAlertAt() { if (alertLoadedDoc === S.doc.docId) return; alertLoadedDoc = S.doc.docId; const m = lsGet(remindAlertKey(), {}) || {}; for (const k in m) if (!(k in RM.alertAt)) RM.alertAt[k] = m[k] }
function persistAlertAt() { lsSet(remindAlertKey(), Object.keys(RM.alertAt).length ? RM.alertAt : null) }
function clearRemindSnoozeAlert(key) { const kb = remindBaseKey(key), sm = lsGet(remindSnoozeKey(), {}) || {}; if (kb in sm) { delete sm[kb]; setRemindSnooze(sm) } delete RM.alertAt[kb]; delete RM.alertAt[key] }
function snoozeReminders(keys, ms = 600000) {
  if (!keys.length) return
  const until = Date.now() + ms
  const ks = [...new Set(keys.flatMap((k) => [k, remindBaseKey(k)]).filter(Boolean))]
  const baseKs = [...new Set(keys.map(remindBaseKey).filter(Boolean))]
  const sm = lsGet(remindSnoozeKey(), {}) || {}; baseKs.forEach((k) => { sm[k] = until }); setRemindSnooze(sm)
  const seen = lsGet(remindSeenKey(), {}) || {}; ks.forEach((k) => delete seen[k]); lsSet(remindSeenKey(), Object.keys(seen).length ? seen : null)
  const spoken = lsGet(remindSpokenKey(), {}) || {}; ks.forEach((k) => delete spoken[k]); lsSet(remindSpokenKey(), Object.keys(spoken).length ? spoken : null)
  ks.forEach((k) => delete RM.alertAt[k])
  persistAlertAt()
  if (typeof stopSpeaking === 'function') stopSpeaking()
  RM.sig = ''; checkReminders(); renderTree()
}
function findRemindItem(key) {
  const k = remindBaseKey(key) // Native timed notifications suffix their key with |due
  return RM.all.find((r) => r.key === k || r.key === key) || collectAppTriggers().find((r) => r.key === k || r.key === key) || null
}
function nativeMarkRemindDone(keys) { try { const np = window.Capacitor?.Plugins?.OffidiaNative; if (np && typeof np.markRemindDone === 'function') np.markRemindDone({ keys: [...new Set(keys.filter(Boolean))] }).catch(() => {}) } catch { /* native bridge unavailable */ } } // JS Done sets native done_ flags: clearing them would let the background poller refire
function doneRemindItem(r) {
  if (!r) return
  if (typeof stopSpeaking === 'function') stopSpeaking()
  nativeMarkRemindDone([r.key, r.fp]) // In-app Done also marks the native timed store done so the background poller cannot refire it
  if (r.cal && typeof calMarkDone === 'function') {
    if (calMarkDone(r.pageId, r.cal.blockId, r.cal.itemId, r.cal.date)) { clearRemindSnoozeAlert(r.key); persistAlertAt(); RM.sig = ''; checkReminders(); return }
    clearRemindSnoozeAlert(r.key); ackReminders([r.key]); return // Locked/missing calendar note: silence this occurrence locally without mutating locked note
  } // Calendar item Done ticks ONLY that date, keeping future occurrences alive
  let blk = null
  try { const q = pageById(r.pageId); blk = r.blockId && q ? blockById(r.blockId, q) : null } catch { blk = null }
  if (blk && blk.type === 'todo') { commit(() => { const q = pageById(r.pageId), b = q && blockById(r.blockId, q); if (b) b.checked = true }); clearRemindSnoozeAlert(r.key); return } // To-do Done = ticked forever; a repeating timed to-do reminder is checked too (repeat applies to plain timed reminders)
  if (!r.pkg) { clearRemindSnoozeAlert(r.key); ackReminders([r.key]); return } // One-off timed: this occurrence's key seen forever. Repeating timed: keys are per-occurrence, so only the current occurrence ends
  const sm = lsGet(remindSnoozeKey(), {}) || {}; sm[r.key] = -1; setRemindSnooze(sm); delete RM.alertAt[r.key]; persistAlertAt(); RM.sig = ''; checkReminders()
}
function remindAction(key, action) {
  const r = findRemindItem(key); if (!r) return false
  if (action === 'done') doneRemindItem(r)
  else if (action === 'snooze') snoozeReminders([key])
  return true
}
/** Native Done/Snooze consumed on app open (viewer.js): [{key, action, until}] */
function applyNativeRemindState(list) {
  let changed = false
  for (const a of list || []) {
    if (!a || !a.key) continue
    const key = remindBaseKey(a.key)
    if (a.action === 'done') { const r = findRemindItem(key); if (r) { doneRemindItem(r); changed = true } else { const sm = lsGet(remindSnoozeKey(), {}) || {}; sm[key] = -1; setRemindSnooze(sm); changed = true } }
    else if (a.action === 'snooze') { const until = Number.isFinite(a.until) && a.until > 0 ? a.until : 0; snoozeReminders([key], until ? Math.max(60000, until - Date.now()) : 600000); changed = true }
  }
  if (changed) { RM.sig = ''; checkReminders() }
}
function remindersPanelData() {
  const now = Date.now()
  const all = collectReminders(), seen = lsGet(remindSeenKey(), {}) || {}
  const trig = collectAppTriggers()
  const alive = (r) => seen[r.key] !== 'a'
  return {
    due: all.filter((r) => r.at <= now && now - r.at < 30 * 864e5 && alive(r) && !remindSnoozed(r.key, now)),
    snoozed: [...all.filter((r) => r.at <= now && alive(r) && remindSnoozed(r.key, now)).map((r) => ({ ...r, snoozeUntil: remindSnoozedUntil(r.key) })), ...trig.filter((r) => remindSnoozed(r.key, now) && remindSnoozedUntil(r.key) !== -1).map((r) => ({ ...r, snoozeUntil: remindSnoozedUntil(r.key) }))],
    upcoming: all.filter((r) => r.at > now && !remindSnoozed(r.key, now)).slice(0, 20),
    triggers: trig.filter((r) => remindSnoozedUntil(r.key) !== -1 && !remindSnoozed(r.key, now)),
  }
}
/** Occurrences of a timed reminder near now: latest past (within 30 days) + next future. Monthly anchors to the base day (Jan 31 -> Feb 28 -> Mar 31). One-off = the base itself. */
function remindOccurrences(rem, now = Date.now()) {
  const baseAt = remindAt(rem.date, rem.rm).getTime()
  if (!rem.repeat) return [{ iso: rem.date, at: baseAt }]
  const suf = rem.date.slice(10), [ay, am, ad] = rem.date.slice(0, 10).split('-').map(Number)
  const occIso = (k) => {
    let y, m, d
    if (rem.repeat === 'daily') { const t = new Date(ay, am - 1, ad + k); y = t.getFullYear(); m = t.getMonth() + 1; d = t.getDate() }
    else if (rem.repeat === 'weekly') { const t = new Date(ay, am - 1, ad + 7 * k); y = t.getFullYear(); m = t.getMonth() + 1; d = t.getDate() }
    else { const t = new Date(ay, am - 1 + k, 1); y = t.getFullYear(); m = t.getMonth() + 1; d = Math.min(ad, new Date(y, m, 0).getDate()) }
    return `${y}-${pad2(m)}-${pad2(d)}${suf}`
  }
  if (rem.repeatUntil && rem.date.slice(0, 10) > rem.repeatUntil.slice(0, 10)) return [] // Ended before it started: no occurrence ever fires
  const diffD = Math.floor((now - baseAt) / 864e5)
  const nowD = new Date(now)
  let k = rem.repeat === 'daily' ? diffD : rem.repeat === 'weekly' ? Math.floor(diffD / 7) : (nowD.getFullYear() - ay) * 12 + (nowD.getMonth() + 1 - am) // Calendar month diff, not /30 (drifts over long spans)
  k = Math.max(0, k - 2)
  const out = []
  for (let i = 0; i < 12; i++, k++) {
    const iso = occIso(k)
    if (rem.repeatUntil && iso.slice(0, 10) > rem.repeatUntil.slice(0, 10)) break
    const at = remindAt(iso, rem.rm).getTime()
    if (at <= now) { out.length = 0; if (now - at < 30 * 864e5) out.push({ iso, at }) }
    else { out.push({ iso, at }); break }
  }
  return out.length ? out : []
}
/** [{ key, pageId, blockId, iso, rm, at, text }] — chronological */
function collectReminders() {
  const out = [], dup = new Set() // Same text·date counted once, like copies in synced blocks
  const tplEd = tplEditIds(), arch = archivedIds()
  for (const p of S.doc.pages) if (!p.tpl && !tplEd.has(p.id) && !arch.has(p.id)) { // Archived pages stay quiet until unarchived
    const pr = typeof cleanRemind === 'function' ? cleanRemind(p.remind) : null // Page reminder: whole note·todo page
    if (pr && !pr.trigger) for (const occ of remindOccurrences(pr)) out.push({ key: `page:${p.id}|${occ.iso}|${pr.rm}`, pageId: p.id, blockId: null, iso: occ.iso, rm: pr.rm, at: occ.at, txt: pr.txt || '', speak: pr.speak !== false, loud: pr.loud !== false, force: pr.force === true, action: pr.action || null, text: '', repeat: pr.repeat || null }) // Trigger reminders belong to the native app-open path (FR-20)
    for (const b of p.blocks || []) {
      if (b.type === 'calendar' && typeof calRemindersForBlock === 'function') { out.push(...calRemindersForBlock(p, b)); continue }
      if (b.type === 'todo' && b.checked) continue // Finished todos disable both chip and structured reminders
      const tr = typeof cleanRemind === 'function' ? cleanRemind(b.remind) : null // Any block type (checked todos already skipped above)
      if (tr && !tr.trigger) { const bt = htmlToText(b.html || '').replace(/\s+/g, ' ').trim(); const dt2 = tr.txt || bt; for (const occ of remindOccurrences(tr)) { if (dup.has(`${occ.iso}|${tr.rm}|${bt}`)) continue; dup.add(`${occ.iso}|${tr.rm}|${bt}`); out.push({ key: `${b.id}|${occ.iso}|${tr.rm}|todo`, pageId: p.id, blockId: b.id, iso: occ.iso, rm: tr.rm, at: occ.at, txt: tr.txt || '', speak: tr.speak !== false, loud: tr.loud !== false, force: tr.force === true, action: tr.action || null, text: dt2.length > 60 ? dt2.slice(0, 60) + '…' : dt2, repeat: tr.repeat || null }) } }
      for (const html of blockHtmls(b)) { // Text · caption · table cell
    if (typeof html !== 'string' || !html.includes('data-remind')) continue
    const d = INERT.createElement('div')
    d.innerHTML = html
    for (const t of d.querySelectorAll('time[data-date][data-remind]')) {
      const iso = validDateAttr(t.getAttribute('data-date')), rm = iso && validRemind(t.getAttribute('data-remind'), iso)
      if (!rm) continue
      const tpkg = validPkg(t.getAttribute('data-trigger'))
      if (tpkg) continue // Native app-open path owns trigger chips (FR-20)
      const text = (d.textContent || '').replace(/\s+/g, ' ').trim()
      if (dup.has(`${iso}|${rm}|${text}`)) continue
      dup.add(`${iso}|${rm}|${text}`)
      const ctxt = (t.getAttribute('data-txt') || '').trim(), disp = ctxt || text
      const cact = typeof cleanRemindAction === 'function' ? cleanRemindAction({ kind: t.getAttribute('data-act-kind'), value: t.getAttribute('data-act-val'), label: t.getAttribute('data-act-label') }) : null
      out.push({ key: `${b.id}|${iso}|${rm}`, pageId: p.id, blockId: b.id, iso, rm, at: remindAt(iso, rm).getTime(), txt: ctxt, speak: t.getAttribute('data-speak') !== '0', loud: t.getAttribute('data-loud') !== '0', force: t.getAttribute('data-force') === '1', action: cact, text: disp.length > 60 ? disp.slice(0, 60) + '…' : disp })
      }
    }
  }
  }
  return out.sort((a, b) => a.at - b.at)
}
/** App-open trigger reminders (FR-20): same sources/exclusions as collectReminders, for the native poller (viewer.js → OffidiaNative.setRules). [{key, pageId, blockId, pkg, txt, speak, text, notBefore}] sorted by key. */
function collectAppTriggers() {
  const out = [], dup = new Set() // Synced copies expand to look-alike blocks: first copy wins, like collectReminders
  const tplEd = tplEditIds(), arch = archivedIds()
  const clip60 = (s) => { const t = str(s).replace(/\s+/g, ' ').trim(); return t.length > 60 ? t.slice(0, 60) + '…' : t }
  for (const p of S.doc.pages) if (!p.tpl && !tplEd.has(p.id) && !arch.has(p.id)) {
    const pr = typeof cleanRemind === 'function' ? cleanRemind(p.remind) : null
    if (pr && pr.trigger) { const sig = `${pr.trigger.pkg}|${pr.date || ''}|${clip60(pr.txt || '').toLowerCase()}`; if (!dup.has(sig)) { dup.add(sig); out.push({ key: `page:${p.id}|trig:${pr.trigger.pkg}`, pageId: p.id, blockId: null, pkg: pr.trigger.pkg, txt: pr.txt || '', speak: pr.speak !== false, loud: pr.loud !== false, force: pr.force === true, action: pr.action || null, text: pr.txt || '', notBefore: pr.date ? remindAt(pr.date, pr.rm).getTime() : 0 }) } }
    for (const b of p.blocks || []) {
      if (b.type === 'todo' && b.checked) continue
      const tr = typeof cleanRemind === 'function' ? cleanRemind(b.remind) : null
      if (tr && tr.trigger) { const bt = htmlToText(b.html || ''); const dt2 = tr.txt || bt; const sig = `${tr.trigger.pkg}|${tr.date || ''}|${clip60(dt2).toLowerCase()}`; if (!dup.has(sig)) { dup.add(sig); out.push({ key: `block:${b.id}|trig:${tr.trigger.pkg}`, pageId: p.id, blockId: b.id, pkg: tr.trigger.pkg, txt: tr.txt || '', speak: tr.speak !== false, loud: tr.loud !== false, force: tr.force === true, action: tr.action || null, text: clip60(dt2), notBefore: tr.date ? remindAt(tr.date, tr.rm).getTime() : 0 }) } }
      for (const html of blockHtmls(b)) {
        if (typeof html !== 'string' || !html.includes('data-trigger')) continue
        const d = INERT.createElement('div')
        d.innerHTML = html
        for (const t of d.querySelectorAll('time[data-date][data-trigger]')) {
          const iso = validDateAttr(t.getAttribute('data-date'))
          const tpkg = validPkg(t.getAttribute('data-trigger'))
          if (!iso || !tpkg) continue
          const rm = validRemind(t.getAttribute('data-remind'), iso) || '0'
          const ctxt = (t.getAttribute('data-txt') || '').trim()
          const sig = `${tpkg}|${iso}|${clip60(ctxt || (d.textContent || '')).toLowerCase()}`; if (dup.has(sig)) continue; dup.add(sig)
          if (remindSnoozedUntil(`chip:${p.id}|${iso}|trig:${tpkg}`) === -1) continue // Legacy page-scoped key done forever before block-scoped keys
          const cact = typeof cleanRemindAction === 'function' ? cleanRemindAction({ kind: t.getAttribute('data-act-kind'), value: t.getAttribute('data-act-val'), label: t.getAttribute('data-act-label') }) : null
          out.push({ key: `chip:${b.id}|${iso}|trig:${tpkg}`, pageId: p.id, blockId: b.id, pkg: tpkg, txt: ctxt, speak: t.getAttribute('data-speak') !== '0', loud: t.getAttribute('data-loud') !== '0', force: t.getAttribute('data-force') === '1', action: cact, text: clip60(ctxt || (d.textContent || '')), notBefore: remindAt(iso, rm).getTime() })
        }
      }
    }
  }
  return out.sort((a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0)
}
/** Recompute due reminders and reflect on screen (banner · sidebar · chip color). Exclude seen reminders and those over 30 days past. */
function checkReminders() {
  if (!S.doc || !ui.remindBtn) return
  loadAlertAt()
  let alertChanged = false
  const now = Date.now(), seen = lsGet(remindSeenKey(), {}) || {}
  RM.all = collectReminders()
  RM.trig = collectAppTriggers()
  RM.due = RM.all.filter((r) => r.at <= now && now - r.at < 30 * 864e5 && seen[r.key] !== 'a' && !remindSnoozed(r.key, now))
  renderForceAlarm()
  // Browser notification only once per reminder
  let changed = false
  for (const r of RM.due) {
    if (seen[r.key]) { if (!RM.alertAt[r.key]) { RM.alertAt[r.key] = now; alertChanged = true } continue }
    seen[r.key] = 'n'; RM.alertAt[r.key] = now; alertChanged = true
    changed = true
    if (r.loud !== false && 'Notification' in window && Notification.permission === 'granted') {
      const p = pageById(r.pageId)
      try { new Notification(`🔔 ${dateLabel(r.iso)} · ` + ((p && p.title) || tt('Untitled')), { body: r.text, tag: r.key, requireInteraction: r.force === true }) } catch { /* unsupported environment */ }
    }
  }
  // Loud repeat: due and unconfirmed reminders alert again every 10 minutes; forceful ones every minute until Done (in-app; closed-app repeat is native Android ring/alarm). Hidden tabs stay quiet for loud-only reminders
  for (const r of RM.due) {
    const iv = r.force ? 60000 : 600000
    if ((document.hidden && !r.force) || (r.loud === false && !r.force) || !RM.alertAt[r.key] || now - RM.alertAt[r.key] < iv) continue
    RM.alertAt[r.key] = now; alertChanged = true
    if ('Notification' in window && Notification.permission === 'granted') { const p = pageById(r.pageId); try { new Notification(`🔔 ${dateLabel(r.iso)} · ` + ((p && p.title) || tt('Untitled')), { body: r.text, tag: r.key, requireInteraction: r.force === true }) } catch { /* unsupported environment */ } }
    if (r.speak !== false && remindSpeakOn() && typeof speakReminderText === 'function' && remindSpeechSupported() && (!document.hidden || r.force)) speakReminderText(remindSpeakText(r))
  }
  // Speak newly due reminders once (remind-speech.js). Marked spoken even with the pref off, so turning it on later does not replay old due reminders; not marked when speech is unsupported.
  if (typeof speakDueReminders === 'function' && remindSpeechSupported()) {
    const spoken = lsGet(remindSpokenKey(), {}) || {}
    let spChanged = false
    const fresh = RM.due.filter((r) => r.speak !== false && !spoken[r.key])
    if (fresh.length && document.hidden) { /* Leave unspoken: speaking into a hidden tab overlaps and is wasted; the visibility tick speaks them when seen */ }
    else if (fresh.length && remindSpeakOn()) { if (speakDueReminders(fresh)) { fresh.forEach((r) => { spoken[r.key] = 1 }); spChanged = true } }
    else if (fresh.length) { fresh.forEach((r) => { spoken[r.key] = 1 }); spChanged = true }
    const aliveSp = new Set(RM.all.map((r) => r.key))
    for (const k of Object.keys(spoken)) if (!aliveSp.has(k)) { delete spoken[k]; spChanged = true }
    if (spChanged) lsSet(remindSpokenKey(), Object.keys(spoken).length ? spoken : null)
  }
  const alive = new Set([...RM.all.map((r) => r.key), ...RM.trig.map((r) => r.key)])
  const aliveBase = new Set([...alive].map(remindBaseKey))
  for (const k of Object.keys(seen)) if (!alive.has(k) && !aliveBase.has(k)) { delete seen[k]; changed = true }
  if (changed) lsSet(remindSeenKey(), Object.keys(seen).length ? seen : null)
  for (const k of Object.keys(RM.alertAt)) if (!alive.has(k) && !aliveBase.has(k)) { delete RM.alertAt[k]; alertChanged = true }
  if (alertChanged) persistAlertAt()
  const smNow = lsGet(remindSnoozeKey(), {}) || {}; let smChanged = false
  for (const k of Object.keys(smNow)) if (!alive.has(k) && !aliveBase.has(k)) { delete smNow[k]; smChanged = true }
  if (smChanged) setRemindSnooze(smNow)
  const snoozedN = Object.values(smNow).filter((u) => u === -1 || u > now).length
  const sig = RM.due.map((r) => r.key).join(',') + '#' + RM.all.length + '#' + RM.all.filter((r) => r.at > now).length + '#' + snoozedN + '#' + ymd(new Date())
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
      h('button', { onclick: () => speakReminder(r) }, tt('Hear')),
      n > 1 && h('button', { onclick: (e) => openReminderList(e.currentTarget) }, tt('View all')),
      h('button', { onclick: () => snoozeReminders(due.map((x) => x.key)) }, tt('Snooze')),
      h('button', { class: 'primary', onclick: () => { for (const x of due) doneRemindItem(x); renderTree() } }, tt('OK'))].filter(Boolean)) // OK = Done per item (ticks to-dos, ends triggers), not a bare acknowledge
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
let forceAlarmKey = '' // Key of the forceful reminder currently shown in the blocking alarm sheet
/** Stop the in-app forceful alarm sheet and its beep loop. */
function stopForceAlarm() { forceAlarmKey = ''; const el = document.getElementById('forceAlarm'); if (el) el.remove(); if (typeof forceBeepStop === 'function') forceBeepStop() }
/** Run a reminder tap action: native dialer/mail/app when available, tel:/mailto: link fallback on web. */
function runRemindAction(a) {
  const act = typeof cleanRemindAction === 'function' ? cleanRemindAction(a) : null
  if (!act) return false
  try {
    const np = window.Capacitor?.Plugins?.OffidiaNative
    if (np && act.kind === 'call' && typeof np.openDialer === 'function') { np.openDialer({ number: act.value }).catch(() => {}); return true }
    if (np && act.kind === 'email' && typeof np.openEmail === 'function') { np.openEmail({ to: act.value }).catch(() => {}); return true }
    if (np && act.kind === 'app' && typeof np.openApp === 'function') { np.openApp({ pkg: act.value }).catch(() => {}); return true }
  } catch { /* native bridge unavailable */ }
  if (act.kind === 'call') { location.href = 'tel:' + encodeURIComponent(act.value); return true }
  if (act.kind === 'email') { location.href = 'mailto:' + encodeURIComponent(act.value); return true }
  toast(tt('Open app works only in the Android app')); return false
}
/** Blocking in-app alarm sheet for due forceful reminders: only Done (or its action) dismisses it. */
function renderForceAlarm() {
  const r = RM.due.find((x) => x.force)
  if (!r) { if (forceAlarmKey) stopForceAlarm(); return }
  if (forceAlarmKey === r.key && document.getElementById('forceAlarm')) return
  forceAlarmKey = r.key
  const p = pageById(r.pageId), title = (p && p.title) || tt('Untitled')
  const body = r.txt || r.text || title
  const act = r.action || null
  const done = h('button', { type: 'button', class: 'primary force-alarm-done', onclick: () => { stopForceAlarm(); doneRemindItem(r); checkReminders(); renderTree() } }, tt('Done'))
  const actBtn = act ? h('button', { type: 'button', class: 'force-alarm-act', onclick: () => { runRemindAction(act) } }, act.label || (act.kind === 'call' ? tt('Call') : act.kind === 'email' ? tt('Email') : tt('Open app'))) : null
  const el = h('div', { class: 'force-alarm', id: 'forceAlarm', role: 'alertdialog', 'aria-modal': 'true', 'aria-label': tt('Forceful reminder') },
    h('div', { class: 'force-alarm-card' },
      h('div', { class: 'force-alarm-k' }, '⏰ ' + tt('Forceful reminder')),
      h('b', { class: 'force-alarm-title' }, title),
      h('div', { class: 'force-alarm-txt' }, body),
      h('div', { class: 'force-alarm-acts' }, actBtn, done)))
  const old = document.getElementById('forceAlarm'); if (old) old.remove()
  document.body.append(el)
  if (typeof forceBeepStart === 'function') forceBeepStart()
  try { done.focus({ preventScroll: true }) } catch { /* focus unavailable */ }
}
function ackReminders(keys) {
  if (typeof stopSpeaking === 'function') stopSpeaking()
  nativeMarkRemindDone(keys)
  const seen = lsGet(remindSeenKey(), {}) || {}
  for (const k of keys) { seen[k] = 'a'; delete RM.alertAt[remindBaseKey(k)]; delete RM.alertAt[k] }
  persistAlertAt()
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
/** Bell entry: full Reminders section (due · snoozed · upcoming · on app open) with add form. Kept name/signature for the mobile ⋯ caller. */
function openReminderList(anchor) {
  const P = openPanel(tt('Reminders'), 'remind')
  const warn = h('div', { class: 'remind-warn', hidden: true })
  const txtInp = h('input', { class: 'xp-in grow remind-add-txt', placeholder: tt('Add a reminder or to-do…'), spellcheck: 'false', 'aria-label': tt('Add a reminder or to-do') })
  const pkgInp = h('input', { class: 'xp-in remind-add-pkg', placeholder: tt('App package (optional)'), spellcheck: 'false', 'aria-label': tt('App package (optional)') })
  const list = h('div', { class: 'xp-list remind-list', 'aria-label': tt('Reminders') })
  const forceCk = h('input', { type: 'checkbox', class: 'remind-add-force', 'aria-label': tt('Forceful alarm until done') })
  const applyRemindTo = (r, v) => commit(() => { const q = pageById(r.pageId); if (!q) return; if (r.blockId) { const b = blockById(r.blockId, q); if (!b) return; if (v) b.remind = v; else delete b.remind } else if (v) q.remind = v; else delete q.remind })
  const openItem = (r) => { P.close(); gotoReminder(r) }
  const editItem = (r, btn) => { const rect = btn.getBoundingClientRect(); const cur = r.pkg ? (r.blockId ? (blockById(r.blockId, pageById(r.pageId) || {}) || {}).remind : (pageById(r.pageId) || {}).remind) : (r.blockId ? (blockById(r.blockId, pageById(r.pageId) || {}) || {}).remind : (pageById(r.pageId) || {}).remind); P.close(); openRemindPop({ getBoundingClientRect: () => rect }, cur, (v) => { applyRemindTo(r, v); checkReminders(); renderTree() }) }
  const rowFor = (r, kind) => {
    const p = pageById(r.pageId), title = (p && p.title) || tt('Untitled')
    const when = kind === 'trig' ? r.pkg + (r.notBefore ? ' · ' + tt('After {when}', { when: dateLabel(new Date(r.notBefore).toISOString().slice(0, 16)) }) : '') : `${dateLabel(r.iso)} · ` + tt('Reminder: {when}', { when: remindText(r.iso, r.rm) })
    const extras = (r.force ? ' · ⚡ ' + tt('Forceful') : '') + (r.action ? ' · ' + (r.action.label || (r.action.kind === 'call' ? tt('Call') : r.action.kind === 'email' ? tt('Email') : tt('Open app'))) : '')
    const snoozed = r.snoozeUntil && r.snoozeUntil > 0 ? ' · ' + tt('Snoozed until {when}', { when: new Date(r.snoozeUntil).toLocaleTimeString(UI_LOCALE, { hour: '2-digit', minute: '2-digit' }) }) : ''
    const btn = (label, fn, primary) => h('button', { type: 'button', class: 'xb' + (primary ? ' primary' : ''), onclick: (e) => { e.stopPropagation(); fn(e.currentTarget) } }, label)
    return h('div', { class: 'xp-row remind-row' },
      h('span', { class: 'ic' }, kind === 'trig' ? '📱' : r.at <= Date.now() ? '🔔' : '🕒'),
      h('span', { class: 'main' }, h('b', null, title), h('small', null, [r.text || r.txt || '', when + extras + snoozed].filter(Boolean).join(' · '))),
      btn(tt('Open'), () => openItem(r)),
      btn(tt('Hear'), () => speakReminder(r)),
      !r.snoozeUntil && btn(tt('Snooze'), () => { snoozeReminders([r.key]); paint() }),
      btn(tt('Done'), () => { doneRemindItem(r); paint() }, true),
      S.mode === 'edit' && btn(tt('Edit'), (b) => editItem(r, b)))
  }
  const section = (label, rows) => rows.length ? [h('div', { class: 'xp-sec' }, label), ...rows] : []
  let paint = () => {
    const d = remindersPanelData()
    const rows = [
      ...section(tt('Due'), d.due.map((r) => rowFor(r, 'timed'))),
      ...section(tt('Snoozed'), d.snoozed.map((r) => rowFor(r, r.pkg ? 'trig' : 'timed'))),
      ...section(tt('Upcoming'), d.upcoming.map((r) => rowFor(r, 'timed'))),
      ...section(tt('On app open'), d.triggers.map((r) => rowFor(r, 'trig'))),
    ]
    list.replaceChildren(...(rows.length ? rows : [h('div', { class: 'xp-empty' }, tt('No reminders'))]))
  }
  const addFromPanel = async () => {
    const text = txtInp.value.trim(), pkgRaw = pkgInp.value.trim()
    const tpkg = pkgRaw ? validPkg(pkgRaw) : ''
    if (pkgRaw && !tpkg) { toast(tt('App package must look like com.example.app')); return }
    if (tpkg) {
      try {
        const np = window.Capacitor?.Plugins?.OffidiaNative
        if (np && typeof np.listApps === 'function') { const r = await np.listApps(); const apps = (r && r.apps) || []; if (apps.length && !apps.some((a) => a.pkg === tpkg)) { toast(tt('App not found on this phone')); return } }
      } catch { /* native app list unavailable */ }
    }
    const p = text ? parseRemindText(text) : null
    if (!p && !tpkg) { toast(tt('Could not read that date')); return }
    const v = cleanRemind({ ...(p ? { date: p.date, rm: p.rm || '0' } : {}), txt: (p && p.txt) || text || undefined, ...(tpkg ? { trigger: { pkg: tpkg, when: 'open' } } : {}), ...(forceCk.checked ? { force: true } : {}) })
    if (!v) { toast(tt('Could not read that date')); return }
    if (!needEdit()) return
    let page = curPage()
    if (!page || page.db || page.folder) { createTodoPage(); page = curPage() }
    if (!page) return
    const labelText = (p && p.txt) || text || tpkg
    commit(() => { const q = pageById(page.id); if (!q) return; const b = newBlock('todo'); b.html = escapeHtml(labelText); b.remind = v; q.blocks.push(b) })
    txtInp.value = ''; pkgInp.value = ''; forceCk.checked = false
    checkReminders(); paint(); toast(tt('Reminder added'))
  }
  const addBtn = h('button', { type: 'button', class: 'xb primary', onclick: () => { void addFromPanel() } }, tt('Add'))
  txtInp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); void addFromPanel() } })
  pkgInp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); void addFromPanel() } })
  try {
    const np = window.Capacitor?.Plugins?.OffidiaNative
    if (np && typeof np.status === 'function') np.status().then((s) => {
      if (s && !s.usageAccess && collectAppTriggers().length) warn.replaceChildren(h('span', null, tt('Allow Usage access or app-open reminders will not fire.') + ' '), h('button', { type: 'button', class: 'xb', onclick: () => { try { np.openUsageAccessSettings?.().catch?.(() => {}) } catch {} } }, tt('Usage access'))), warn.hidden = false
    }).catch(() => {})
  } catch { /* native status unavailable */ }
  P.body.append(h('div', { class: 'xp-bar remind-add' }, txtInp, pkgInp, h('label', { class: 'remind-add-force-lb' }, forceCk, ' ' + tt('Forceful')), addBtn), warn, list)
  paint()
  const timer = setInterval(() => { if (!document.contains(list)) { clearInterval(timer); return } paint() }, 30000)
  txtInp.focus()
  return P
}
// ---- Open briefing: due reminders + pending app-open triggers announced natively on foreground ----
const OB = { done: new Set(), lastAt: 0 }
function openBriefingItems() {
  const now = Date.now(), out = []
  for (const r of RM.due || []) out.push({ key: r.key, pageId: r.pageId, text: r.txt || r.text || '' })
  for (const r of RM.trig || []) {
    if (remindSnoozedUntil(r.key) === -1 || remindSnoozed(r.key, now)) continue
    if (r.notBefore && now < r.notBefore) continue
    out.push({ key: r.key, pageId: r.pageId, text: r.txt || r.text || '' })
  }
  return out
}
/** Native heads-up + TTS for due reminders and pending app-open triggers when the app opens. */
function runOpenBriefing() {
  if (typeof S === 'undefined' || !S.doc) return
  const np = window.Capacitor?.Plugins?.OffidiaNative
  if (!np || typeof np.announce !== 'function') return
  const now = Date.now()
  if (now - OB.lastAt < 5000) return
  OB.lastAt = now
  checkReminders()
  const items = openBriefingItems().filter((x) => !OB.done.has(x.key))
  if (!items.length) return
  for (const it of items) OB.done.add(it.key)
  const first = items[0]
  const p = pageById(first.pageId)
  const lines = items.map((x) => x.text || ((pageById(x.pageId) || {}).title) || 'Reminder')
  const title = '🔔 ' + ((p && p.title) || 'Offidia')
  const body = lines.join(' · ').slice(0, 500)
  try { Promise.resolve(np.announce({ title, body, speak: true, id: 'brief' + now, pageId: first.pageId || '' })).catch(() => {}) } catch { /* native announce unavailable */ }
}
/** Once at boot: add emoji short names to the dictionary, start reminder checking. */
function initInputExtras() {
  emojiShortNames()
  changeHooks.push(() => { clearTimeout(RM.timer); RM.timer = setTimeout(checkReminders, 600) })
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { OB.done.clear(); return }
    checkReminders(); runOpenBriefing()
  })
  setTimeout(() => runOpenBriefing(), 1500)
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && document.getElementById('forceAlarm')) { e.preventDefault(); e.stopPropagation() } }, true) // Forceful alarm cannot be dismissed with Escape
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

