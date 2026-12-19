// ---- Dynamic multipurpose task calendar block (medicines · routines · habits · dated tasks) ----
// Data shape on block: { id, type:'calendar', title, view:'month'|'agenda', speak?:false, loud?:false, items:[...] }
// Item shape: { id, title, note?, start:'YYYY-MM-DD', until?:'YYYY-MM-DD', time?:'HH:MM', rm?:'0'|'5m'|...,
//               repeat:'once'|'daily'|'weekly'|'monthly', days?:[0..6], speak?:boolean, loud?:boolean, color?, done?:{'YYYY-MM-DD':true} }
// Per-date completion (item.done[date]) keeps recurring items independent across days: ticking today never completes tomorrow.
const CAL_MAX_ITEMS = 200
const CAL_MAX_DONE = 4000
const CAL_REPEATS = ['once', 'daily', 'weekly', 'monthly']
const CAL_RMS = ['0', '5m', '10m', '15m', '30m', '1h', '2h', '1d', '2d', '1w']
const CAL_COLORS = ['default', 'green', 'blue', 'orange', 'red', 'purple', 'pink', 'yellow', 'gray', 'brown']
const CAL_UI = new Map() // blockId -> { year, month, sel: 'YYYY-MM-DD', view?: 'month'|'agenda' }

function calValidDate(v) {
  const s = str(v).trim()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null
  return typeof validDateAttr === 'function' ? validDateAttr(s) : s
}
function calValidTime(v) {
  const s = str(v).trim()
  const m = /^(\d{1,2}):(\d{2})$/.exec(s)
  if (!m) return null
  const hh = +m[1], mm = +m[2]
  return hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59 ? `${pad2(hh)}:${pad2(mm)}` : null
}
function calTodayStr(now = new Date()) { return ymd(now) }
function calAddDaysStr(dateStr, delta) {
  const [y, m, d] = dateStr.split('-').map(Number)
  return ymd(new Date(y, m - 1, d + delta))
}
function calDowOf(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number)
  return new Date(y, m - 1, d).getDay()
}
function calDaysInMonth(y, m1) { return new Date(y, m1, 0).getDate() }
function calNormalizeItem(raw, seenIds) {
  if (!isObj(raw)) return null
  const title = str(raw.title).replace(/\s+/g, ' ').trim().slice(0, 200)
  if (!title) return null
  const start = calValidDate(raw.start) || calTodayStr()
  let id = str(raw.id).trim().replace(/[^A-Za-z0-9_-]/g, '').slice(0, 48) || uid('ci')
  if (seenIds) {
    let base = id, n = 1
    while (seenIds.has(id)) id = `${base}_${n++}`
    seenIds.add(id)
  }
  const out = { id, title, start, repeat: CAL_REPEATS.includes(raw.repeat) ? raw.repeat : 'once' }
  const note = str(raw.note).trim().slice(0, 500)
  if (note) out.note = note
  const until = calValidDate(raw.until)
  if (until && until >= start && out.repeat !== 'once') out.until = until
  const time = calValidTime(raw.time)
  if (time) out.time = time
  const rm = str(raw.rm)
  const allowedRm = out.time
    ? (typeof REMIND_TIME !== 'undefined' ? REMIND_TIME.map(([k]) => k) : CAL_RMS)
    : (typeof REMIND_DAY !== 'undefined' ? REMIND_DAY.map(([k]) => k) : CAL_RMS)
  if (CAL_RMS.includes(rm) && allowedRm.includes(rm) && rm !== '0') out.rm = rm
  if (out.repeat === 'weekly' && Array.isArray(raw.days)) {
    const days = [...new Set(raw.days.map(Number).filter((x) => Number.isInteger(x) && x >= 0 && x <= 6))].sort((a, b) => a - b)
    if (days.length) out.days = days
  }
  if (raw.speak === true || raw.speak === false) out.speak = raw.speak
  if (raw.loud === true || raw.loud === false) out.loud = raw.loud
  if (CAL_COLORS.includes(raw.color) && raw.color !== 'default') out.color = raw.color
  if (isObj(raw.done)) {
    const keys = Object.keys(raw.done).filter((k) => raw.done[k] === true && calValidDate(k)).sort()
    const keep = keys.length > CAL_MAX_DONE ? keys.slice(keys.length - CAL_MAX_DONE) : keys
    if (keep.length) {
      out.done = {}
      for (const k of keep) out.done[k] = true
    }
  }
  return out
}
function calNormalizeBlock(b, out) {
  out.title = str(b.title).trim().slice(0, 120)
  if (b.view === 'agenda') out.view = 'agenda'; else delete out.view
  if (b.speak === false) out.speak = false; else delete out.speak
  if (b.loud === false) out.loud = false; else delete out.loud
  const seen = new Set()
  const items = Array.isArray(b.items) ? b.items : []
  out.items = []
  for (const raw of items) {
    if (out.items.length >= CAL_MAX_ITEMS) break
    const it = calNormalizeItem(raw, seen)
    if (it) out.items.push(it)
  }
}
const calEffectiveSpeak = (b, it) => (it && typeof it.speak === 'boolean' ? it.speak : b.speak !== false)
const calEffectiveLoud = (b, it) => (it && typeof it.loud === 'boolean' ? it.loud : b.loud !== false)
const calDoneOn = (it, dateStr) => !!(it && isObj(it.done) && it.done[dateStr] === true)
const calItemIso = (it, dateStr) => (it.time ? `${dateStr}T${it.time}` : dateStr)
const calItemRm = (it) => (CAL_RMS.includes(it.rm) ? it.rm : '0')
function calItemOnDate(it, dateStr) {
  if (!it || !it.start || !dateStr || dateStr < it.start) return false
  if (it.repeat === 'once') return dateStr === it.start
  if (it.until && dateStr > it.until) return false
  if (it.repeat === 'daily') return true
  if (it.repeat === 'weekly') {
    const dow = calDowOf(dateStr)
    if (Array.isArray(it.days) && it.days.length) return it.days.includes(dow)
    return dow === calDowOf(it.start)
  }
  if (it.repeat === 'monthly') {
    const sd = +it.start.slice(8, 10)
    const [y, m, d] = dateStr.split('-').map(Number)
    return d === Math.min(sd, calDaysInMonth(y, m))
  }
  return false
}
function calItemsForDate(b, dateStr) {
  return (Array.isArray(b.items) ? b.items : [])
    .filter((it) => calItemOnDate(it, dateStr))
    .sort((a, z) => (a.time || '99:99').localeCompare(z.time || '99:99') || a.title.localeCompare(z.title))
}
function calRepeatLabel(it) {
  if (it.repeat === 'daily') return tt('Daily')
  if (it.repeat === 'monthly') return tt('Monthly')
  if (it.repeat === 'weekly') {
    if (Array.isArray(it.days) && it.days.length) {
      if (it.days.length === 7) return tt('Daily')
      if (it.days.length === 5 && [1, 2, 3, 4, 5].every((d) => it.days.includes(d))) return tt('Weekdays')
      return it.days.map((d) => fmtDow(d)).join(' ')
    }
    return tt('Weekly')
  }
  return tt('Once')
}
/** Latest due occurrence (within 30 days) and next future occurrence for one calendar item, skipping dates already ticked done. */
function calOccurrences(it, nowMs = Date.now()) {
  if (!it || !it.start) return []
  const rm = calItemRm(it)
  const atOf = (d) => remindAt(calItemIso(it, d), rm).getTime()
  const today = calTodayStr(new Date(nowMs))
  if (it.repeat === 'once') {
    if (calDoneOn(it, it.start)) return []
    const at = atOf(it.start)
    if (!Number.isFinite(at)) return []
    if (at <= nowMs && nowMs - at >= 30 * 864e5) return []
    return [{ date: it.start, iso: calItemIso(it, it.start), at }]
  }
  const from = calAddDaysStr(today, -30)
  const startDay = from > it.start ? from : it.start
  const endDay = calAddDaysStr(today, 35)
  if (it.start > endDay) {
    const at = atOf(it.start)
    return Number.isFinite(at) ? [{ date: it.start, iso: calItemIso(it, it.start), at }] : []
  }
  const maxDay = it.until && it.until < endDay ? it.until : endDay
  let latestPast = null, nextFuture = null
  for (let d = startDay; d <= maxDay; d = calAddDaysStr(d, 1)) {
    if (!calItemOnDate(it, d) || calDoneOn(it, d)) continue
    const at = atOf(d)
    if (!Number.isFinite(at)) continue
    if (at <= nowMs) { if (nowMs - at < 30 * 864e5) latestPast = { date: d, iso: calItemIso(it, d), at } }
    else { nextFuture = { date: d, iso: calItemIso(it, d), at }; break }
  }
  return [latestPast, nextFuture].filter(Boolean)
}
/** Expand a calendar block into standard collectReminders() items. */
function calRemindersForBlock(p, b, nowMs = Date.now()) {
  const out = []
  if (!b || b.type !== 'calendar' || !Array.isArray(b.items)) return out
  for (const it of b.items) {
    const rm = calItemRm(it)
    const speak = calEffectiveSpeak(b, it)
    const loud = calEffectiveLoud(b, it)
    const txt = (it.title + (it.note ? ' — ' + it.note : '')).slice(0, 200)
    const disp = txt.length > 60 ? txt.slice(0, 60) + '…' : txt
    for (const occ of calOccurrences(it, nowMs)) {
      out.push({
        key: `cal:${b.id}|${it.id}|${occ.date}|${rm}`,
        pageId: p.id,
        blockId: b.id,
        iso: occ.iso,
        rm,
        at: occ.at,
        txt,
        speak,
        loud,
        text: disp,
        repeat: it.repeat === 'once' ? null : it.repeat,
        cal: { blockId: b.id, itemId: it.id, date: occ.date },
      })
    }
  }
  return out
}
function calCanToggle(p) { return !!p && !pageLocked(p) }
function calSetDone(pageId, blockId, itemId, dateStr, done) {
  const q = pageById(pageId)
  const b = q && blockById(blockId, q)
  const it = b && b.type === 'calendar' && Array.isArray(b.items) ? b.items.find((x) => x.id === itemId) : null
  const d = calValidDate(dateStr)
  if (!it || !d) return false
  if (done) {
    if (!isObj(it.done)) it.done = {}
    it.done[d] = true
    const ks = Object.keys(it.done).sort()
    if (ks.length > CAL_MAX_DONE) for (const k of ks.slice(0, ks.length - CAL_MAX_DONE)) delete it.done[k]
  } else if (isObj(it.done)) {
    delete it.done[d]
    if (!Object.keys(it.done).length) delete it.done
  }
  return true
}
function calMarkDone(pageId, blockId, itemId, dateStr) {
  const p = pageById(pageId)
  if (!p || !calCanToggle(p)) return false
  let changed = false
  commit(() => { changed = calSetDone(pageId, blockId, itemId, dateStr, true) })
  if (changed && typeof checkReminders === 'function') checkReminders()
  return changed
}
function calToggleDone(pageId, blockId, itemId, dateStr) {
  const p = pageById(pageId)
  if (!calCanToggle(p)) return false
  const b = blockById(blockId, p)
  const it = b && b.items && b.items.find((x) => x.id === itemId)
  if (!it) return false
  const next = !calDoneOn(it, dateStr)
  const keyPrefix = `cal:${blockId}|${itemId}|${dateStr}|`
  commit(() => { calSetDone(pageId, blockId, itemId, dateStr, next) })
  if (typeof clearRemindSnoozeAlert === 'function') {
    clearRemindSnoozeAlert(keyPrefix + calItemRm(it))
    if (typeof persistAlertAt === 'function') persistAlertAt()
  }
  if (next && typeof nativeMarkRemindDone === 'function') {
    nativeMarkRemindDone([keyPrefix + calItemRm(it), keyPrefix + calItemRm(it) + '|due'])
  }
  if (typeof stopSpeaking === 'function' && next) stopSpeaking()
  if (typeof RM !== 'undefined') RM.sig = ''
  if (typeof checkReminders === 'function') checkReminders()
  return next
}
function calStateOf(b) {
  let st = CAL_UI.get(b.id)
  if (!st) {
    const now = new Date()
    st = { year: now.getFullYear(), month: now.getMonth(), sel: calTodayStr(now), view: b.view === 'agenda' ? 'agenda' : 'month' }
    CAL_UI.set(b.id, st)
  }
  return st
}
function calRefresh(blockId) {
  const b = blockById(blockId)
  if (b && typeof refreshRow === 'function') refreshRow(b)
}
function calSpeakNow(b, it, dateStr) {
  if (typeof speakReminderText !== 'function' || !remindSpeechSupported()) {
    toast(tt('Speech is not supported in this browser'))
    return
  }
  if (typeof rmUnlockSpeech === 'function') rmUnlockSpeech()
  if (typeof stopSpeaking === 'function') stopSpeaking()
  const label = it.title + (it.note ? '. ' + it.note : '')
  speakReminderText(`${tt('Reminder')}. ${label}. ${dateLabel(calItemIso(it, dateStr))}.`)
}
function openCalItemModal(pageId, blockId, existing, presetDate) {
  const p = pageById(pageId), b = p && blockById(blockId, p)
  if (!b || b.type !== 'calendar' || pageLocked(p)) return
  const isNew = !existing
  let title = existing ? existing.title : ''
  let note = existing ? existing.note || '' : ''
  let start = existing ? existing.start : (calValidDate(presetDate) || calTodayStr())
  let until = existing ? existing.until || '' : ''
  let hasTime = !!(existing && existing.time)
  let time = existing && existing.time ? existing.time : '09:00'
  let rm = existing ? calItemRm(existing) : '0'
  let repeat = existing ? existing.repeat : 'once'
  let daysTouched = !!(existing && Array.isArray(existing.days) && existing.days.length)
  let days = daysTouched ? [...existing.days] : [calDowOf(start)]
  let speakMode = existing && existing.speak === true ? 'on' : existing && existing.speak === false ? 'off' : 'inherit'
  let loudMode = existing && existing.loud === true ? 'on' : existing && existing.loud === false ? 'off' : 'inherit'
  let color = existing && existing.color ? existing.color : 'default'

  const titleInp = h('input', { class: 'cal-in', type: 'text', value: title, placeholder: tt('Medicine or task name (e.g. Vitamin D 1000 IU)'), maxlength: '200', 'aria-label': tt('Title') })
  const noteInp = h('input', { class: 'cal-in', type: 'text', value: note, placeholder: tt('Note or dosage (optional, e.g. After breakfast)'), maxlength: '500', 'aria-label': tt('Note') })
  const startInp = h('input', { class: 'cal-in', type: 'date', value: start, 'aria-label': tt('Start date') })
  const untilInp = h('input', { class: 'cal-in', type: 'date', value: until, 'aria-label': tt('End date (optional)') })
  const untilRow = h('label', { class: 'cal-field' }, h('span', null, tt('End date')), untilInp)
  const timeCk = h('input', { type: 'checkbox', checked: hasTime ? true : null })
  const timeInp = h('input', { class: 'cal-in cal-time-in', type: 'time', value: time, 'aria-label': tt('Time') })
  const rmSel = h('select', { class: 'cal-in', 'aria-label': tt('Reminder') })
  const fillRm = () => {
    const opts = timeCk.checked ? REMIND_TIME : REMIND_DAY
    if (!opts.some(([k]) => k === rm)) rm = '0'
    rmSel.replaceChildren(...opts.map(([k, lbl]) => h('option', { value: k, selected: k === rm ? true : null }, lbl)))
  }
  fillRm()
  timeInp.hidden = !hasTime
  timeCk.addEventListener('change', () => { timeInp.hidden = !timeCk.checked; fillRm() })
  rmSel.addEventListener('change', () => { rm = rmSel.value })

  const repSel = h('select', { class: 'cal-in', 'aria-label': tt('Repeat') },
    h('option', { value: 'once', selected: repeat === 'once' ? true : null }, tt('One-time')),
    h('option', { value: 'daily', selected: repeat === 'daily' ? true : null }, tt('Daily')),
    h('option', { value: 'weekly', selected: repeat === 'weekly' ? true : null }, tt('Weekly / custom days')),
    h('option', { value: 'monthly', selected: repeat === 'monthly' ? true : null }, tt('Monthly')))
  const dayBtns = [0, 1, 2, 3, 4, 5, 6].map((d) => {
    const btn = h('button', { type: 'button', class: 'cal-dow-btn' + (days.includes(d) ? ' on' : ''), 'aria-pressed': String(days.includes(d)),
      onclick: () => {
        daysTouched = true
        if (days.includes(d)) { if (days.length > 1) days = days.filter((x) => x !== d) }
        else days = [...days, d].sort((a, z) => a - z)
        btn.classList.toggle('on', days.includes(d))
        btn.setAttribute('aria-pressed', String(days.includes(d)))
      } }, fmtDow(d))
    return btn
  })
  startInp.addEventListener('change', () => {
    const sd = calValidDate(startInp.value)
    if (!sd || daysTouched) return
    days = [calDowOf(sd)]
    dayBtns.forEach((x, idx) => { x.classList.toggle('on', idx === days[0]); x.setAttribute('aria-pressed', String(idx === days[0])) })
  })
  const daysRow = h('div', { class: 'cal-dow-row' }, h('span', { class: 'cal-lbl' }, tt('Days')), h('div', { class: 'cal-dow-pills' }, dayBtns))
  const syncRepeatUi = () => {
    daysRow.hidden = repSel.value !== 'weekly'
    untilRow.hidden = repSel.value === 'once'
  }
  repSel.addEventListener('change', syncRepeatUi)
  syncRepeatUi()

  const speakSel = h('select', { class: 'cal-in', 'aria-label': tt('Speak when due (TTS)') },
    h('option', { value: 'inherit', selected: speakMode === 'inherit' ? true : null }, b.speak === false ? tt('Use calendar default (Off)') : tt('Use calendar default (On)')),
    h('option', { value: 'on', selected: speakMode === 'on' ? true : null }, tt('Speak aloud (On)')),
    h('option', { value: 'off', selected: speakMode === 'off' ? true : null }, tt('Silent (Off)')))
  const loudSel = h('select', { class: 'cal-in', 'aria-label': tt('Loud repeat alert') },
    h('option', { value: 'inherit', selected: loudMode === 'inherit' ? true : null }, b.loud === false ? tt('Use calendar default (Off)') : tt('Use calendar default (On)')),
    h('option', { value: 'on', selected: loudMode === 'on' ? true : null }, tt('Repeat every 10 min until ticked (On)')),
    h('option', { value: 'off', selected: loudMode === 'off' ? true : null }, tt('Single quiet alert (Off)')))

  const colorBtns = CAL_COLORS.map((c) => h('button', { type: 'button', class: 'cal-col-dot c-' + c + (color === c ? ' on' : ''), title: c, 'aria-label': c, 'aria-pressed': String(color === c),
    onclick: (e) => {
      color = c
      e.currentTarget.parentElement.querySelectorAll('.cal-col-dot').forEach((x) => { x.classList.toggle('on', x === e.currentTarget); x.setAttribute('aria-pressed', String(x === e.currentTarget)) })
    } }))

  const form = h('div', { class: 'cal-form' },
    h('label', { class: 'cal-field' }, h('span', null, tt('Title')), titleInp),
    h('label', { class: 'cal-field' }, h('span', null, tt('Note')), noteInp),
    h('div', { class: 'cal-form-2' },
      h('label', { class: 'cal-field' }, h('span', null, tt('Date')), startInp),
      untilRow),
    h('div', { class: 'cal-form-2' },
      h('label', { class: 'cal-field cal-ck-row' }, timeCk, ' ', tt('Time'), timeInp),
      h('label', { class: 'cal-field' }, h('span', null, tt('Reminder')), rmSel)),
    h('label', { class: 'cal-field' }, h('span', null, tt('Repeat')), repSel),
    daysRow,
    h('div', { class: 'cal-form-2' },
      h('label', { class: 'cal-field' }, h('span', null, tt('Voice (TTS)')), speakSel),
      h('label', { class: 'cal-field' }, h('span', null, tt('Alert')), loudSel)),
    h('div', { class: 'cal-field' }, h('span', null, tt('Color')), h('div', { class: 'cal-col-row' }, colorBtns)))

  const validateForm = () => {
    if (!titleInp.value.trim()) { toast(tt('Enter a title')); titleInp.focus(); return false }
    const sd = calValidDate(startInp.value)
    if (!sd) { toast(tt('Enter a valid start date')); startInp.focus(); return false }
    if (repSel.value !== 'once' && untilInp.value) {
      const ud = calValidDate(untilInp.value)
      if (!ud || ud < sd) { toast(tt('End date must be on or after start date')); untilInp.focus(); return false }
    }
    return true
  }
  const buildItem = (keepId, keepDone) => {
    const t = titleInp.value.trim()
    if (!t) return null
    const sDate = calValidDate(startInp.value)
    if (!sDate) return null
    const rep = repSel.value
    const raw = {
      id: keepId || uid('ci'),
      title: t,
      note: noteInp.value.trim(),
      start: sDate,
      until: rep !== 'once' ? untilInp.value : '',
      time: timeCk.checked ? calValidTime(timeInp.value) || '09:00' : '',
      rm: rmSel.value,
      repeat: rep,
      days: rep === 'weekly' && daysTouched ? days : undefined,
      speak: speakSel.value === 'on' ? true : speakSel.value === 'off' ? false : undefined,
      loud: loudSel.value === 'on' ? true : loudSel.value === 'off' ? false : undefined,
      color: color === 'default' ? undefined : color,
      done: keepDone,
    }
    return calNormalizeItem(raw)
  }

  // Validate inside modal so invalid input keeps dialog open.
  modal({
    title: isNew ? tt('Add task or medicine') : tt('Edit task or medicine'),
    body: form,
    actions: [
      ...(!isNew ? [{ label: tt('Delete'), danger: true, value: 'delete' }, { label: tt('Duplicate'), value: 'dup' }] : []),
      { label: tt('Cancel'), value: null },
      { label: isNew ? tt('Add') : tt('Save'), primary: true, value: 'save' },
    ],
    onOpen: ({ el }) => {
      const btns = [...el.querySelectorAll('.acts button')]
      for (const btn of btns) {
        if (btn.classList.contains('primary') || btn.textContent.trim() === tt('Duplicate')) {
          btn.addEventListener('click', (e) => {
            if (!validateForm()) { e.stopImmediatePropagation(); e.preventDefault() }
          }, true)
        }
      }
      setTimeout(() => titleInp.focus(), 20)
    },
  }).then((res) => {
    if (!res) return
    const q = pageById(pageId), blk = q && blockById(blockId, q)
    if (!q || pageLocked(q) || !blk || blk.type !== 'calendar') return
    if (res === 'delete') {
      commit(() => { blk.items = (blk.items || []).filter((x) => x.id !== existing.id) })
      if (typeof checkReminders === 'function') checkReminders()
      return
    }
    if (res === 'dup') {
      const copy = buildItem(uid('ci'), null)
      if (!copy) return
      if ((blk.items || []).length >= CAL_MAX_ITEMS) { toast(tt('Calendar is full (max {n} items)', { n: CAL_MAX_ITEMS })); return }
      commit(() => { blk.items = [...(blk.items || []), copy] })
      if (typeof checkReminders === 'function') checkReminders()
      toast(tt('Item duplicated'))
      return
    }
    const next = buildItem(existing && existing.id, existing && existing.done)
    if (!next) return
    if (isNew && (blk.items || []).length >= CAL_MAX_ITEMS) { toast(tt('Calendar is full (max {n} items)', { n: CAL_MAX_ITEMS })); return }
    commit(() => {
      if (!Array.isArray(blk.items)) blk.items = []
      if (isNew) blk.items.push(next)
      else {
        const idx = blk.items.findIndex((x) => x.id === existing.id)
        if (idx >= 0) blk.items[idx] = next
        else blk.items.push(next)
      }
    })
    if (typeof checkReminders === 'function') checkReminders()
  })
}
function openCalSettingsModal(pageId, blockId) {
  const p = pageById(pageId), b = p && blockById(blockId, p)
  if (!b || b.type !== 'calendar' || pageLocked(p)) return
  const titleInp = h('input', { class: 'cal-in', type: 'text', value: b.title || '', placeholder: tt('Task calendar'), maxlength: '120', 'aria-label': tt('Calendar title') })
  const viewSel = h('select', { class: 'cal-in', 'aria-label': tt('Default view') },
    h('option', { value: 'month', selected: b.view !== 'agenda' ? true : null }, tt('Month grid + day list')),
    h('option', { value: 'agenda', selected: b.view === 'agenda' ? true : null }, tt('7-day agenda')))
  const speakCk = h('input', { type: 'checkbox', checked: b.speak !== false ? true : null })
  const loudCk = h('input', { type: 'checkbox', checked: b.loud !== false ? true : null })
  const gSpeakCk = h('input', { type: 'checkbox', checked: remindSpeakOn() ? true : null })
  const body = h('div', { class: 'cal-form' },
    h('label', { class: 'cal-field' }, h('span', null, tt('Title')), titleInp),
    h('label', { class: 'cal-field' }, h('span', null, tt('Default view')), viewSel),
    h('label', { class: 'cal-field cal-ck-row' }, speakCk, ' ', tt('Speak reminders aloud for this calendar (TTS)')),
    h('label', { class: 'cal-field cal-ck-row' }, loudCk, ' ', tt('Repeat loud alert every 10 minutes until ticked')),
    h('label', { class: 'cal-field cal-ck-row' }, gSpeakCk, ' ', tt('Global app setting: speak all reminders (TTS)')))
  modal({
    title: tt('Calendar settings'),
    body,
    actions: [{ label: tt('Cancel'), value: null }, { label: tt('Save'), primary: true, value: 'save' }],
  }).then((res) => {
    if (res !== 'save') return
    lsSet(RM_SPEAK_KEY, gSpeakCk.checked ? null : false)
    const st = calStateOf(b)
    st.view = viewSel.value === 'agenda' ? 'agenda' : 'month'
    commit(() => {
      const q = pageById(pageId), blk = q && blockById(blockId, q)
      if (!q || pageLocked(q) || !blk || blk.type !== 'calendar') return
      blk.title = titleInp.value.trim().slice(0, 120)
      if (viewSel.value === 'agenda') blk.view = 'agenda'; else delete blk.view
      if (speakCk.checked) delete blk.speak; else blk.speak = false
      if (loudCk.checked) delete blk.loud; else blk.loud = false
    })
    if (typeof checkReminders === 'function') checkReminders()
  })
}
function calRenderAgendaRow(p, b, it, dateStr, canTick, canEdit) {
  const done = calDoneOn(it, dateStr)
  const today = calTodayStr()
  const overdue = !done && dateStr < today
  const dueNow = !done && !overdue && dateStr === today && (!it.time || remindAt(calItemIso(it, dateStr), calItemRm(it)).getTime() <= Date.now())
  const spk = calEffectiveSpeak(b, it)
  const cb = h('input', {
    type: 'checkbox',
    class: 'cal-ck',
    checked: done ? true : null,
    disabled: canTick ? null : true,
    'aria-label': `${it.title}${it.time ? ' ' + it.time : ''} · ${dateStr}`,
    onchange: (e) => {
      e.stopPropagation()
      calToggleDone(p.id, b.id, it.id, dateStr)
      requestAnimationFrame(() => {
        const nextCk = document.querySelector(`.cal-block[data-cal-id="${b.id}"] .cal-item[data-item="${it.id}"][data-date="${dateStr}"] .cal-ck`)
        if (nextCk) nextCk.focus({ preventScroll: true })
      })
    },
  })
  const cls = 'cal-item' + (done ? ' done' : '') + (overdue ? ' overdue' : '') + (dueNow ? ' due' : '') + (it.color ? ' c-' + it.color : '')
  return h('div', { class: cls, dataset: { item: it.id, date: dateStr } },
    h('label', { class: 'cal-ck-wrap', onclick: (e) => e.stopPropagation() }, cb),
    h('div', { class: 'cal-item-main' },
      h('div', { class: 'cal-item-top' },
        it.time ? h('span', { class: 'cal-time' }, it.time) : null,
        h('span', { class: 'cal-item-title' }, it.title),
        h('span', { class: 'cal-rep' }, calRepeatLabel(it)),
        !spk ? h('span', { class: 'cal-muted-tag', title: tt('Text-to-speech off') }, tt('Silent')) : null),
      it.note ? h('div', { class: 'cal-item-note' }, it.note) : null),
    h('div', { class: 'cal-item-acts' },
      remindSpeechSupported() ? h('button', { type: 'button', class: 'cal-ico-btn', title: tt('Hear reminder'), 'aria-label': tt('Hear reminder'), onclick: (e) => { e.stopPropagation(); calSpeakNow(b, it, dateStr) } }, svgIcon('headphones')) : null,
      canEdit ? h('button', { type: 'button', class: 'cal-ico-btn', title: tt('Edit item'), 'aria-label': tt('Edit item'), onclick: (e) => { e.stopPropagation(); openCalItemModal(p.id, b.id, it, dateStr) } }, svgIcon('settings')) : null))
}
function calRenderQuickAdd(p, b, dateStr) {
  const inp = h('input', { type: 'text', class: 'cal-qadd-in', placeholder: tt('Quick add on {date} (e.g. Paracetamol 09:00)…', { date: dateLabel(dateStr) }), 'aria-label': tt('Quick add task or medicine') })
  const repSel = h('select', { class: 'cal-qadd-rep', 'aria-label': tt('Repeat') },
    h('option', { value: 'once' }, tt('Once')),
    h('option', { value: 'daily' }, tt('Daily')),
    h('option', { value: 'weekly' }, tt('Weekly')),
    h('option', { value: 'monthly' }, tt('Monthly')))
  const submit = () => {
    const raw = inp.value.trim()
    if (!raw) return
    if ((b.items || []).length >= CAL_MAX_ITEMS) { toast(tt('Calendar is full (max {n} items)', { n: CAL_MAX_ITEMS })); return }
    let time = '', title = raw
    const tm = /(?:^|\s)(\d{1,2}:\d{2})(?:\s|$)/.exec(raw)
    if (tm && calValidTime(tm[1])) {
      time = calValidTime(tm[1])
      title = (raw.slice(0, tm.index) + ' ' + raw.slice(tm.index + tm[0].length)).replace(/\s+/g, ' ').trim() || raw
    }
    const item = calNormalizeItem({ id: uid('ci'), title, start: dateStr, time, repeat: repSel.value })
    if (!item) return
    commit(() => {
      const q = pageById(p.id), blk = q && blockById(b.id, q)
      if (!q || pageLocked(q) || !blk || blk.type !== 'calendar') return
      if (!Array.isArray(blk.items)) blk.items = []
      blk.items.push(item)
    })
    inp.value = ''
    if (typeof checkReminders === 'function') checkReminders()
  }
  inp.addEventListener('keydown', (e) => {
    e.stopPropagation()
    if (e.key === 'Enter') { e.preventDefault(); submit() }
  })
  return h('div', { class: 'cal-qadd' },
    inp,
    repSel,
    h('button', { type: 'button', class: 'cal-btn primary', onclick: submit }, svgIcon('plus'), ' ', tt('Add')))
}
function calBlockRender(b, el, { edit }) {
  const p = curPage()
  const st = calStateOf(b)
  const today = calTodayStr()
  const canTick = calCanToggle(p)
  const canEdit = edit && canTick
  const speakOn = b.speak !== false && remindSpeakOn()
  const todayItems = calItemsForDate(b, today)
  const todayDone = todayItems.filter((it) => calDoneOn(it, today)).length
  const viewMode = st.view === 'agenda' ? 'agenda' : 'month'

  const head = h('div', { class: 'cal-head' },
    h('div', { class: 'cal-title-wrap' },
      svgIcon('calendar-days', 'cal-hicon'),
      h('span', { class: 'cal-title' }, b.title || tt('Task calendar')),
      todayItems.length ? h('span', { class: 'cal-stat' + (todayDone === todayItems.length ? ' all' : ''), title: tt('Today progress') }, `${todayDone}/${todayItems.length}`) : null),
    h('div', { class: 'cal-head-acts' },
      h('button', { type: 'button', class: 'cal-btn sm' + (viewMode === 'month' ? ' on' : ''), 'aria-pressed': String(viewMode === 'month'), onclick: () => { st.view = 'month'; calRefresh(b.id) } }, tt('Month')),
      h('button', { type: 'button', class: 'cal-btn sm' + (viewMode === 'agenda' ? ' on' : ''), 'aria-pressed': String(viewMode === 'agenda'), onclick: () => { st.view = 'agenda'; calRefresh(b.id) } }, tt('Agenda')),
      canEdit ? h('button', { type: 'button', class: 'cal-btn sm' + (b.speak !== false ? ' on' : ''), title: tt('Toggle spoken reminders (TTS) for this calendar') + (!remindSpeakOn() ? ' (' + tt('global off') + ')' : ''), 'aria-pressed': String(b.speak !== false),
        onclick: () => { commit(() => { if (b.speak === false) delete b.speak; else b.speak = false }); if (typeof checkReminders === 'function') checkReminders() } },
        svgIcon(b.speak !== false ? 'bell' : 'x'), ' ', b.speak !== false ? tt('TTS On') : tt('TTS Off')) : null,
      canEdit ? h('button', { type: 'button', class: 'cal-btn sm primary', onclick: () => openCalItemModal(p.id, b.id, null, st.sel) }, svgIcon('plus'), ' ', tt('Add')) : null,
      canEdit ? h('button', { type: 'button', class: 'cal-ico-btn', title: tt('Calendar settings'), 'aria-label': tt('Calendar settings'), onclick: () => openCalSettingsModal(p.id, b.id) }, svgIcon('settings')) : null))

  const wrap = h('div', { class: 'cal-block', 'data-norubber': '', dataset: { calId: b.id } }, head)

  if (viewMode === 'month') {
    const goMonth = (y, m) => { const d = new Date(y, m, 1); st.year = d.getFullYear(); st.month = d.getMonth(); calRefresh(b.id) }
    wrap.append(h('div', { class: 'cal-nav' },
      h('b', { class: 'cal-ym' }, fmtYM(st.year, st.month + 1)),
      h('span', { class: 'sp' }),
      h('button', { type: 'button', class: 'cal-btn sm', title: tt('Previous month'), 'aria-label': tt('Previous month'), onclick: () => goMonth(st.year, st.month - 1) }, '‹'),
      h('button', { type: 'button', class: 'cal-btn sm', onclick: () => { const n = new Date(); st.year = n.getFullYear(); st.month = n.getMonth(); st.sel = ymd(n); calRefresh(b.id) } }, tt('Today')),
      h('button', { type: 'button', class: 'cal-btn sm', title: tt('Next month'), 'aria-label': tt('Next month'), onclick: () => goMonth(st.year, st.month + 1) }, '›')))

    const first = new Date(st.year, st.month, 1)
    const start = new Date(st.year, st.month, 1 - first.getDay())
    const weeks = Math.ceil((first.getDay() + calDaysInMonth(st.year, st.month + 1)) / 7)
    const selectDay = (ds, focus = false) => {
      st.sel = ds
      const [yy, mm] = ds.split('-').map(Number)
      st.year = yy; st.month = mm - 1
      calRefresh(b.id)
      if (focus) requestAnimationFrame(() => {
        const elDay = document.querySelector(`.cal-block[data-cal-id="${b.id}"] .cal-day[data-date="${ds}"]`)
        if (elDay) elDay.focus({ preventScroll: true })
      })
    }
    const grid = h('div', { class: 'cal-grid', role: 'grid' },
      h('div', { class: 'cal-row', role: 'row' }, [0, 1, 2, 3, 4, 5, 6].map((i) => h('div', { class: 'cal-dow', role: 'columnheader' }, fmtDow(i)))))
    for (let w = 0; w < weeks; w++) {
      const row = h('div', { class: 'cal-row', role: 'row' })
      for (let c = 0; c < 7; c++) {
        const i = w * 7 + c
        const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i)
        const k = ymd(d)
        const list = calItemsForDate(b, k)
        const doneN = list.filter((it) => calDoneOn(it, k)).length
        const pendingN = list.length - doneN
        const allDone = list.length > 0 && pendingN === 0
        const overdue = pendingN > 0 && k < today
        const cell = h('div', {
          role: 'gridcell',
          tabindex: '0',
          dataset: { date: k },
          'aria-label': list.length ? `${k}, ${doneN} done, ${pendingN} pending` : k,
          'aria-selected': String(k === st.sel),
          class: 'cal-day' + (d.getMonth() !== st.month ? ' out' : '') + (k === today ? ' today' : '') + (k === st.sel ? ' sel' : '') + (allDone ? ' all-done' : '') + (overdue ? ' has-overdue' : ''),
          onclick: () => selectDay(k, false),
          onkeydown: (e) => {
            if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); selectDay(k, true) }
            else if (e.key === 'ArrowRight') { e.preventDefault(); selectDay(calAddDaysStr(k, 1), true) }
            else if (e.key === 'ArrowLeft') { e.preventDefault(); selectDay(calAddDaysStr(k, -1), true) }
            else if (e.key === 'ArrowDown') { e.preventDefault(); selectDay(calAddDaysStr(k, 7), true) }
            else if (e.key === 'ArrowUp') { e.preventDefault(); selectDay(calAddDaysStr(k, -7), true) }
          },
        },
        h('div', { class: 'cal-dh' },
          h('span', { class: 'cal-dn' }, String(d.getDate())),
          list.length ? h('span', { class: 'cal-cnt' + (allDone ? ' done' : overdue ? ' overdue' : '') }, allDone ? '✓' : `${doneN}/${list.length}`) : null),
        list.length ? h('div', { class: 'cal-chips' },
          list.slice(0, 3).map((it) => {
            const idn = calDoneOn(it, k)
            return h('span', { class: 'cal-chip' + (idn ? ' done' : '') + (it.color ? ' c-' + it.color : ''), title: (it.time ? it.time + ' ' : '') + it.title },
              idn ? '✓ ' : '', it.time ? it.time + ' ' : '', it.title)
          }),
          list.length > 3 ? h('span', { class: 'cal-more' }, `+${list.length - 3}`) : null) : null,
        list.length ? h('div', { class: 'cal-dots', 'aria-hidden': 'true' },
          list.slice(0, 5).map((it) => h('span', { class: 'cal-dot' + (calDoneOn(it, k) ? ' done' : overdue ? ' overdue' : '') }))) : null)
        row.append(cell)
      }
      grid.append(row)
    }
    wrap.append(grid)

    // Selected day checklist panel
    const selList = calItemsForDate(b, st.sel)
    const selDone = selList.filter((it) => calDoneOn(it, st.sel)).length
    const dayPanel = h('div', { class: 'cal-day-panel' },
      h('div', { class: 'cal-day-ph' },
        h('b', null, `${dateLabel(st.sel)} · ${st.sel}`),
        selList.length ? h('span', { class: 'cal-stat' + (selDone === selList.length ? ' all' : '') }, `${selDone}/${selList.length}`) : null,
        h('span', { class: 'sp' }),
        canEdit ? h('button', { type: 'button', class: 'cal-btn sm', onclick: () => openCalItemModal(p.id, b.id, null, st.sel) }, svgIcon('plus'), ' ', tt('Add for this day')) : null),
      selList.length
        ? h('div', { class: 'cal-items' }, selList.map((it) => calRenderAgendaRow(p, b, it, st.sel, canTick, canEdit)))
        : h('div', { class: 'cal-empty' }, canEdit ? tt('No medicines or tasks on this day yet. Add one below.') : tt('Nothing scheduled on this day.')),
      canEdit ? calRenderQuickAdd(p, b, st.sel) : null)
    wrap.append(dayPanel)
  } else {
    // 7-day agenda starting at selected date (or today)
    const base = st.sel || today
    const listWrap = h('div', { class: 'cal-agenda' })
    for (let i = 0; i < 7; i++) {
      const k = calAddDaysStr(base, i)
      const list = calItemsForDate(b, k)
      const doneN = list.filter((it) => calDoneOn(it, k)).length
      listWrap.append(h('div', { class: 'cal-ag-day' + (k === today ? ' today' : '') },
        h('div', { class: 'cal-day-ph' },
          h('b', null, `${dateLabel(k)} · ${k}`),
          list.length ? h('span', { class: 'cal-stat' + (doneN === list.length ? ' all' : '') }, `${doneN}/${list.length}`) : null),
        list.length
          ? h('div', { class: 'cal-items' }, list.map((it) => calRenderAgendaRow(p, b, it, k, canTick, canEdit)))
          : h('div', { class: 'cal-empty sm' }, tt('Nothing scheduled'))))
    }
    wrap.append(listWrap, canEdit ? calRenderQuickAdd(p, b, base) : null)
  }
  el.append(h('div', { class: 'body' }, wrap))
}
defineBlock('calendar', {
  fields: ['title', 'view', 'speak', 'loud', 'items'],
  init(b) {
    b.title = tt('Task calendar')
    b.items = []
  },
  normalize: calNormalizeBlock,
  render: calBlockRender,
  plain: (b) => [b.title || '', ...(b.items || []).map((it) => `${it.title} ${it.note || ''} ${it.start} ${it.time || ''}`)].join(' '),
  md(b) {
    const items = Array.isArray(b.items) ? b.items : []
    const head = `**${b.title || tt('Task calendar')}**`
    if (!items.length) return head
    const today = calTodayStr()
    return [head, ...items.map((it) => `- [${calDoneOn(it, today) ? 'x' : ' '}] ${it.time ? it.time + ' ' : ''}${it.title}${it.note ? ' — ' + String(it.note).replace(/[\r\n]+/g, ' ') : ''} (${calRepeatLabel(it)}, ${it.start}${it.until ? '..' + it.until : ''})`)].join('\n')
  },
  html(b) {
    const items = Array.isArray(b.items) ? b.items : []
    const today = calTodayStr()
    const rows = items.map((it) => `<li>${calDoneOn(it, today) ? '[x]' : '[ ]'} ${it.time ? escapeHtml(it.time) + ' ' : ''}${escapeHtml(it.title)}${it.note ? ' — ' + escapeHtml(it.note) : ''} <small>(${escapeHtml(calRepeatLabel(it))}, ${escapeHtml(it.start)})</small></li>`).join('')
    return `<section><h4>${escapeHtml(b.title || tt('Task calendar'))}</h4><ul>${rows}</ul></section>`
  },
  menu: (b) => [
    { label: tt('Add task or medicine'), icon: 'plus', action: () => openCalItemModal(S.pageId, b.id, null, calStateOf(b).sel) },
    { label: tt('Calendar settings'), icon: 'settings', action: () => openCalSettingsModal(S.pageId, b.id) },
  ],
  slash: [{
    t: 'routine-calendar',
    label: tt('Task calendar'),
    hint: tt('Daily medicines, tasks & reminders inside this note'),
    icon: '🗓',
    kw: 'calendar task medicine pill routine schedule habit daily checklist reminder tts',
    make: () => newBlock('calendar'),
  }],
})
