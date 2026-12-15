// ---- To-dos and page reminders ------------------------------------------------------------------
// Structured reminder fields: the whole page uses page.remind, a single to-do block uses block.remind.
// Same shape as the date chip (mention-date.js) { date: 'YYYY-MM-DD[THH:MM]', rm: '0'|'1h'|… } —
// so the existing reminder collection (collectReminders), banner, sidebar inbox, and browser notifications pick it up unchanged.
// A checked to-do is done, so it is excluded from reminders (likewise for existing chip reminders).
/** Validate: keep only {date, rm}. A bad date gives null; a bad reminder interval becomes the same day ('0'). */
function cleanRemind(v) {
  if (!isObj(v)) return null
  const date = validDateAttr(v.date)
  if (!date) return null
  const rm = str(v.rm)
  return { date, rm: ['0', '5m', '10m', '15m', '30m', '1h', '2h', '1d', '2d', '1w'].includes(rm) ? rm : '0' } // Hour/day units are also allowed for dateless dates (based on 09:00 that day). Do not rely on mention-date constants (initialization order)
}
/** Reminder picker popover: date text (typed text such as Tomorrow 15:00 is also parsed) · includes time · reminder interval. apply({date, rm}|null) */
function openRemindPop(anchor, cur, apply) {
  cur = cleanRemind(cur)
  let dayText = cur ? fmtDate(cur.date.slice(0, 10)) : ''
  let hasTime = !!(cur && cur.date.includes('T'))
  let timeText = hasTime ? cur.date.slice(11) : '09:00'
  let rm = cur ? cur.rm : '0'
  const save = () => {
    const parsed = parseMentionDate(dayText)
    if (!parsed) { toast(tt('Could not read that date')); return }
    let date = parsed.slice(0, 10)
    if (hasTime) { const m = /^(\d{1,2}):(\d{2})$/.exec(timeText.trim()); date += 'T' + (m ? pad2(m[1]) + ':' + m[2] : '09:00') }
    else if (parsed.includes('T')) date = parsed
    const v = cleanRemind({ date, rm })
    if (!v) { toast(tt('Could not read that date')); return }
    closePop(); apply(v)
  }
  openPop(anchor, () => {
    const dateInp = h('input', { class: 'remind-date', value: dayText, placeholder: tt('e.g. 2026-12-25 · 12/25 · Dec 25 · tomorrow 15:00'), spellcheck: 'false', 'aria-label': tt('Date') })
    dateInp.addEventListener('input', () => { dayText = dateInp.value })
    const ck = h('input', { type: 'checkbox' })
    ck.checked = hasTime
    ck.addEventListener('change', () => {
      hasTime = ck.checked
      if (!(hasTime ? REMIND_TIME : REMIND_DAY).some(([k]) => k === rm)) rm = '0'
      rebuildPop()
    })
    const ti = h('input', { class: 'remind-time', value: timeText, placeholder: '09:00', spellcheck: 'false', 'aria-label': tt('Time') })
    ti.addEventListener('input', () => { timeText = ti.value })
    return h('div', { class: 'dpop remind-pop' },
      h('div', { class: 'cur-date' }, ico(tt('🔔 Reminder'))),
      dateInp,
      h('label', { class: 'row' }, ck, ' ' + tt('Include time'), hasTime ? ti : null),
      h('label', { class: 'row' }, h('span', { class: 'lb' }, ico(tt('🔔 Reminder'))),
        popSel(hasTime ? REMIND_TIME : REMIND_DAY, rm, (v) => { rm = v })),
      h('div', { class: 'acts' },
        popBtn(tt('Apply'), save, 'primary'),
        cur && popBtn(tt('Clear reminder'), () => { closePop(); apply(null) }, 'danger')))
  }, { cls: 'remindpop', focus: '.remind-date' })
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
    title: fmtDate(rm.date) + ' · ' + tt('Reminder: {when}', { when: remindText(rm.date, rm.rm) }),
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
