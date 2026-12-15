// ---- 할 일·페이지 알림 ------------------------------------------------------------------
// 구조화된 알림 필드: 페이지 전체는 page.remind, 할 일 블록 하나는 block.remind.
// 모양은 날짜 칩(mention-date.js)과 같은 { date: 'YYYY-MM-DD[THH:MM]', rm: '0'|'1h'|… } —
// 그래서 기존 알림 수집(collectReminders)·배너·사이드바 인박스·브라우저 알림을 그대로 탄다.
// 체크한 할 일은 완료이므로 알림에서 빠진다(기존 칩 알림도 마찬가지).
/** 검증: {date, rm}만 남긴다. 날짜가 틀리면 null, 알림 간격이 틀리면 당일로. */
function cleanRemind(v) {
  if (!isObj(v)) return null
  const date = validDateAttr(v.date)
  if (!date) return null
  const rm = str(v.rm)
  return { date, rm: ['0', '5m', '10m', '15m', '30m', '1h', '2h', '1d', '2d', '1w'].includes(rm) ? rm : '0' } // 시간 없는 날짜에도 시간·일 단위 허용(그날 09:00 기준). mention-date 상수에 기대지 않는다(초기화 순서)
}
/** 알림 고르기 팝오버: 날짜 글자(내일 15:00처럼 친 것도 읽음) · 시간 포함 · 알림 간격. apply({date, rm}|null) */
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
/** ⋯ 메뉴의 페이지 알림 항목(view-page.js pageToolItems): 없으면 "추가", 있으면 날짜. 보기 모드에서는 날짜만 보인다. */
function pageRemindItem(p, edit, anchor) {
  const rm = cleanRemind(p.remind)
  if (!rm && !edit) return null
  const label = rm ? tt('Reminder: {when}', { when: dateLabel(rm.date) }) : tt('Add note reminder')
  const due = rm && remindAt(rm.date, rm.rm) <= new Date()
  if (!edit) return { label, icon: 'bell', hint: remindText(rm.date, rm.rm), off: true, danger: due }
  return { label, icon: 'bell', hint: rm ? remindText(rm.date, rm.rm) : '', danger: due, action: () => openRemindPop(anchor, rm, (v) => { commit(() => { const q = pageById(p.id); if (!q) return; if (v) q.remind = v; else delete q.remind }); checkReminders() }) }
}
/** 할 일 블록의 알림 배지. 체크하면(완료) 보이지 않는다. */
function todoRemindBadge(b, edit) {
  const rm = cleanRemind(b.remind)
  if (!rm || b.checked) return null
  const due = remindAt(rm.date, rm.rm) <= new Date()
  const pid = curPage() && curPage().id, bid = b.id
  return h('button', { class: 'todo-remind-badge' + (due ? ' due' : ''), type: 'button', tabindex: '-1',
    title: fmtDate(rm.date) + ' · ' + tt('Reminder: {when}', { when: remindText(rm.date, rm.rm) }),
    onclick: edit ? (e) => { e.stopPropagation(); openRemindPop(e.currentTarget, rm, (v) => commit(() => { const q = pageById(pid), blk = q && blockById(bid, q); if (!blk) return; if (v) blk.remind = v; else delete blk.remind })) } : null }, '🔔 ' + dateLabel(rm.date))
}
/** 새 할 일 페이지: 데이터베이스 행이 아니라 체크박스 할 일 블록만 있는 보통 페이지. */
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
