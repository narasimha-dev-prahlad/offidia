// ---- To-dos and page reminders ------------------------------------------------------------------
// Structured reminder fields: the whole page uses page.remind, a block uses block.remind (any type).
// Same shape as the date chip (mention-date.js) { date: 'YYYY-MM-DD[THH:MM]', rm: '0'|'1h'|… } —
// so the existing reminder collection (collectReminders), banner, sidebar inbox, and browser notifications pick it up unchanged.
// A checked to-do is done, so it is excluded from reminders (likewise for existing chip reminders).
/** Validate: keep {date, rm} plus optional txt (≤200 chars) and speak:false. A bad date gives null; a bad reminder interval becomes the same day ('0'). Absent speak = follow the app setting (remind-speech.js). */
function cleanRemind(v) {
  if (!isObj(v)) return null
  const date = validDateAttr(v.date)
  if (!date) return null
  const rm = str(v.rm)
  const out = { date, rm: ['0', '5m', '10m', '15m', '30m', '1h', '2h', '1d', '2d', '1w'].includes(rm) ? rm : '0' } // Hour/day units are also allowed for dateless dates (based on 09:00 that day). Do not rely on mention-date constants (initialization order)
  const txt = str(v.txt).trim().slice(0, 200); if (txt) out.txt = txt
  if (v.speak === false) out.speak = false
  return out
}
/** Reminder picker popover: a typed or dictated sentence ("tomorrow 9am call John", also Bengali/Gujarati) or a plain date · includes time · interval · label · speak. apply({date, rm, txt?, speak?}|null) */
function openRemindPop(anchor, cur, apply) {
  cur = cleanRemind(cur)
  let dayText = cur ? fmtDate(cur.date.slice(0, 10)) : ''
  let hasTime = !!(cur && cur.date.includes('T'))
  let timeText = hasTime ? cur.date.slice(11) : '09:00'
  let rm = cur ? cur.rm : '0', rmTouched = false, timeTouched = false
  let label = (cur && cur.txt) || ''
  let speak = !cur || cur.speak !== false
  let sttLang = lsGet(RM_STT_LANG_KEY, 'bn-IN') || 'bn-IN'
  let previewEl = null, labelInp = null, rec = null
  const stopRec = () => { if (rec) { const r = rec; rec = null; try { r.stop() } catch { /* already stopped */ } } }
  const withTime = (d) => { const m = /^(\d{1,2}):(\d{2})$/.exec(timeText.trim()); return d.slice(0, 10) + 'T' + (m ? pad2(m[1]) + ':' + m[2] : '09:00') }
  const resolveDate = (p) => (hasTime && timeTouched) || !p.date.includes('T') ? (hasTime ? withTime(p.date) : p.date) : p.date // Sentence time wins unless the time field was edited
  const preview = () => {
    if (!previewEl) return
    const p = parseRemindText(dayText)
    if (!p) { previewEl.textContent = ''; return }
    const txt = ((labelInp && labelInp.value) || '').trim() || p.txt
    const v = cleanRemind({ date: resolveDate(p), rm: p.rm && !rmTouched ? p.rm : rm })
    previewEl.textContent = v ? '→ ' + dateLabel(v.date) + (txt ? ' · ' + txt : '') : ''
  }
  const save = () => {
    const p = parseRemindText(dayText)
    if (!p) { toast(tt('Could not read that date')); return }
    const date = resolveDate(p)
    if (p.rm && !rmTouched) rm = p.rm
    const txt = ((labelInp && labelInp.value) || label || '').trim() || p.txt || ''
    const v = cleanRemind({ date, rm, txt: txt || undefined, speak: speak ? undefined : false })
    if (!v) { toast(tt('Could not read that date')); return }
    stopRec(); closePop(); apply(v)
  }
  openPop(anchor, () => {
    const dateInp = h('input', { class: 'remind-date', value: dayText, placeholder: tt('e.g. 2026-12-25 · 12/25 · Dec 25 · tomorrow 15:00'), spellcheck: 'false', 'aria-label': tt('Date') })
    dateInp.addEventListener('input', () => { dayText = dateInp.value; preview() })
    labelInp = h('input', { class: 'remind-date remind-label', value: label, placeholder: tt('What to remind about (optional)'), 'aria-label': tt('Reminder text') })
    labelInp.addEventListener('input', () => { label = labelInp.value; preview() })
    previewEl = h('div', { class: 'remind-preview' })
    const ck = h('input', { type: 'checkbox' })
    ck.checked = hasTime
    ck.addEventListener('change', () => {
      hasTime = ck.checked
      if (!(hasTime ? REMIND_TIME : REMIND_DAY).some(([k]) => k === rm)) rm = '0'
      rebuildPop()
    })
    const ti = h('input', { class: 'remind-time', value: timeText, placeholder: '09:00', spellcheck: 'false', 'aria-label': tt('Time') })
    ti.addEventListener('input', () => { timeText = ti.value; timeTouched = true; preview() })
    const spk = h('input', { type: 'checkbox' })
    spk.checked = speak
    spk.addEventListener('change', () => { speak = spk.checked })
    const gspk = h('input', { type: 'checkbox' })
    gspk.checked = remindSpeakOn()
    gspk.addEventListener('change', () => { lsSet(RM_SPEAK_KEY, gspk.checked ? null : false) })
    let micBtn = null, micRow = null
    if (speechRecSupported()) {
      micBtn = popBtn('🎤', () => {
        if (rec) { stopRec(); micBtn.classList.remove('recording'); return }
        micBtn.classList.add('recording')
        rec = startRemindDictation({ lang: sttLang, onText: (fin, inter) => { const tx = (fin || inter || '').trim(); if (tx) { dayText = tx; dateInp.value = tx; preview() } }, onError: (e) => { rec = null; micBtn.classList.remove('recording'); toast(rmDictationErrorText(e)) }, onEnd: () => { rec = null; micBtn.classList.remove('recording') } })
        if (!rec) micBtn.classList.remove('recording')
      }, 'rm-mic')
      micRow = h('label', { class: 'row' }, micBtn, ' ', popSel([['bn-IN', tt('Bengali')], ['gu-IN', tt('Gujarati')], ['en-IN', tt('English')]], sttLang, (v) => { sttLang = v; lsSet(RM_STT_LANG_KEY, v === 'bn-IN' ? null : v) }))
    }
    preview()
    return h('div', { class: 'dpop remind-pop' },
      h('div', { class: 'cur-date' }, ico(tt('🔔 Reminder'))),
      dateInp,
      micRow,
      previewEl,
      labelInp,
      h('label', { class: 'row' }, ck, ' ' + tt('Include time'), hasTime ? ti : null),
      h('label', { class: 'row' }, h('span', { class: 'lb' }, ico(tt('🔔 Reminder'))),
        popSel(hasTime ? REMIND_TIME : REMIND_DAY, rm, (v) => { rm = v; rmTouched = true; preview() })),
      h('label', { class: 'row' }, spk, ' ' + tt('Speak when due')),
      h('label', { class: 'row' }, gspk, ' ' + tt('Always speak reminders')),
      h('div', { class: 'acts' },
        popBtn(tt('Apply'), save, 'primary'),
        cur && popBtn(tt('Clear reminder'), () => { stopRec(); closePop(); apply(null) }, 'danger')))
  }, { cls: 'remindpop', focus: '.remind-date', onClose: () => stopRec() })
}
/** Page reminder item in the ⋯ menu (view-page.js pageToolItems): "Add" if absent, otherwise the date. In view mode only the date is shown. */
function pageRemindItem(p, edit, anchor) {
  const rm = cleanRemind(p.remind)
  if (!rm && !edit) return null
  const label = rm ? tt('Reminder: {when}', { when: dateLabel(rm.date) }) : tt('Add note reminder')
  const due = rm && remindAt(rm.date, rm.rm) <= new Date()
  if (!edit) return { label, icon: 'bell', hint: remindText(rm.date, rm.rm), off: true, danger: due }
  return { label, icon: 'bell', hint: rm ? remindText(rm.date, rm.rm) : '', danger: due, action: () => openRemindPop(anchor, rm, (v) => { commit(() => { const q = pageById(p.id); if (!q) return; if (v) q.remind = v; else delete q.remind }); checkReminders() }) }
}
/** Reminder badge on a to-do block. Hidden when checked (done). */
function todoRemindBadge(b, edit) {
  const rm = cleanRemind(b.remind)
  if (!rm || b.checked) return null
  const due = remindAt(rm.date, rm.rm) <= new Date()
  const pid = curPage() && curPage().id, bid = b.id
  return h('button', { class: 'todo-remind-badge' + (due ? ' due' : ''), type: 'button', tabindex: '-1',
    title: fmtDate(rm.date) + (rm.txt ? ' · ' + rm.txt : '') + ' · ' + tt('Reminder: {when}', { when: remindText(rm.date, rm.rm) }),
    onclick: edit ? (e) => { e.stopPropagation(); openRemindPop(e.currentTarget, rm, (v) => commit(() => { const q = pageById(pid), blk = q && blockById(bid, q); if (!blk) return; if (v) blk.remind = v; else delete blk.remind })) } : null }, '🔔 ' + dateLabel(rm.date))
}
/** New to-do page: a normal page containing only checkbox to-do blocks, not database rows. */
function createTodoPage() {
  if (!needEdit()) return
  const np = newPage(tt('To-do list'), null)
  np.icon = '✅'
  np.blocks = [newBlock('todo'), newBlock('todo'), newBlock('todo')]
  commit(() => S.doc.pages.push(np), { render: false })
  go(np.id)
  const el = rowEl(np.blocks[0].id) && rowEl(np.blocks[0].id).querySelector('.txt')
  if (el) {
    el.focus({ preventScroll: true })
    const c = document.createRange()
    c.selectNodeContents(el); c.collapse(true)
    const s = getSelection(); s.removeAllRanges(); s.addRange(c)
  }
}
