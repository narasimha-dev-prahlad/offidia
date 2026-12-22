// ---- To-dos and page reminders ------------------------------------------------------------------
// Structured reminder fields: the whole page uses page.remind, a block uses block.remind (any type).
// Same shape as the date chip (mention-date.js) { date: 'YYYY-MM-DD[THH:MM]', rm: '0'|'1h'|… } —
// so the existing reminder collection (collectReminders), banner, sidebar inbox, and browser notifications pick it up unchanged.
// A checked to-do is done, so it is excluded from reminders (likewise for existing chip reminders).
/** Strict Android package: letter-start segments joined by dots (com.example.app). Returns the trimmed name or null. */
function validPkg(s) {
  const v = str(s).trim()
  return v.length >= 3 && v.length <= 128 && /^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$/.test(v) ? v : null
}
/** Validate one or more Android packages (comma/space/semicolon list or array) → unique valid packages, max 20. */
function cleanPkgs(v) {
  const raw = Array.isArray(v) ? v : String(v == null ? '' : v).split(/[\s,;]+/)
  const out = []
  for (const x of raw) { const p = validPkg(x); if (p && !out.includes(p)) out.push(p); if (out.length >= 20) break }
  return out
}
/** Validate a reminder tap action {kind:'call'|'email'|'app', value, label?}: phone (digits, optional +), email address, or Android package. Returns null when invalid. */
function cleanRemindAction(v) {
  if (!isObj(v)) return null
  const kind = str(v.kind)
  const raw = str(v.value).trim()
  if (!raw || raw.length > 200) return null
  let value = ''
  if (kind === 'call') { const p = raw.replace(/[\s()-]/g, ''); if (/^\+?\d{3,20}$/.test(p)) value = p }
  else if (kind === 'email') { if (raw.length <= 200 && /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]{2,}$/.test(raw)) value = raw }
  else if (kind === 'app') value = validPkg(raw) || ''
  if (!value) return null
  const out = { kind, value }
  const label = str(v.label).trim().slice(0, 60); if (label) out.label = label
  return out
}
/** Validate: keep {date, rm} plus optional txt (≤200 chars), speak:false, loud:false, force:true (forceful alarm until confirmed), action {kind,value,label?} (tap opens dialer/email/app) and trigger {pkg, when:'open'} (app-open reminder, FR-20; pkg = comma-separated Android packages, opening any fires it; date then optional = not-before gate). A bad date gives null unless a valid trigger is present; a bad interval becomes '0'; an invalid trigger or action is dropped silently. Absent speak = follow the app setting (remind-speech.js); absent loud = loud heads-up repeat (mention-date.js). */
function cleanRemind(v) {
  if (!isObj(v)) return null
  const tp = isObj(v.trigger) ? cleanPkgs(v.trigger.pkgs != null ? v.trigger.pkgs : v.trigger.pkg) : []
  const trigger = tp.length && v.trigger.when === 'open' ? { pkg: tp.join(','), when: 'open' } : null
  let date = validDateAttr(v.date), relTxt = '', relRm = null
  // Every caller lands here (AI blocks included), so resolve loose dates once: a relative phrase ("in 5 minutes",
  // "৫ মিনিট পর") against the real clock, and an ISO with seconds/zone ("…T22:17:00", "…Z") to local wall clock.
  // Models emit both; rejecting them failed the whole insert_blocks call.
  if (!date && typeof v.date === 'string' && v.date.trim()) {
    const raw = v.date.trim()
    if (/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d/.test(raw)) { const d = new Date(raw); if (!isNaN(d)) date = validDateAttr(`${ymd(d)}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`) }
    if (!date && typeof parseRemindText === 'function') { const rel = parseRemindText(raw); if (rel) { date = rel.date; relTxt = rel.txt || ''; relRm = rel.rm } }
  }
  if (!date && !trigger) return null
  const rm = str(v.rm)
  const out = {} // Hour/day units are also allowed for dateless dates (based on 09:00 that day). Do not rely on mention-date constants (initialization order)
  if (date) out.date = date
  out.rm = ['0', '5m', '10m', '15m', '30m', '1h', '2h', '1d', '2d', '1w'].includes(rm) ? rm : (['0', '5m', '10m', '15m', '30m', '1h', '2h', '1d', '2d', '1w'].includes(relRm) ? relRm : '0')
  const txt = (str(v.txt).trim() || relTxt).slice(0, 200); if (txt) out.txt = txt
  if (v.speak === false) out.speak = false
  if (v.loud === false) out.loud = false
  if (v.force === true) out.force = true
  const act = cleanRemindAction(v.action); if (act) out.action = act
  if (trigger) out.trigger = trigger
  else if (date && ['daily', 'weekly', 'monthly'].includes(v.repeat)) { out.repeat = v.repeat; const ru = validDateAttr(v.repeatUntil); if (ru && ru.slice(0, 10) >= date.slice(0, 10)) out.repeatUntil = ru.slice(0, 10) } // Timed recurrence (structured reminders; chips stay one-off). An end before the start drops the end, not the reminder
  return out
}
let trigAppsPromise = null
function listAppsCached(np) { if (!trigAppsPromise) trigAppsPromise = Promise.resolve().then(() => np.listApps()).then((r) => { if (typeof appsLabelIngest === 'function') appsLabelIngest(r && r.apps); return r }).catch(() => ({ apps: [] })); return trigAppsPromise }
/** Compact app names for a trigger package list: installed app labels, fallback to the last package segment (never the full package). */
function remindTriggerLabel(pkgStr) {
  const pkgs = cleanPkgs(pkgStr)
  if (!pkgs.length) return ''
  const names = pkgs.map((p) => (typeof appsLabelFor === 'function' && appsLabelFor(p)) || (p.split('.').filter(Boolean).pop() || p))
  return [...new Set(names)].join(' · ')
}
/** Reminder picker popover: a typed or dictated sentence ("tomorrow 9am call John", also Bengali/Gujarati) or a plain date · includes time · interval · label · speak · forceful · action (call/email/app). apply({date, rm, txt?, speak?, force?, action?}|null) */
function openRemindPop(anchor, cur, apply) {
  cur = cleanRemind(cur)
  let dayText = cur && cur.date ? fmtDate(cur.date.slice(0, 10)) : ''
  let hasTime = !!(cur && cur.date && cur.date.includes('T'))
  let timeText = hasTime ? cur.date.slice(11) : '09:00'
  let rm = cur ? cur.rm : '0', rmTouched = false, timeTouched = false
  let label = (cur && cur.txt) || ''
  let trigPkg = (cur && cur.trigger && cur.trigger.pkg) || ''
  let repeat = (cur && cur.repeat) || '', repeatUntil = (cur && cur.repeatUntil) || ''
  let speak = !cur || cur.speak !== false
  let loud = !cur || cur.loud !== false
  let force = !!(cur && cur.force)
  let actKind = (cur && cur.action && cur.action.kind) || '', actValue = (cur && cur.action && cur.action.value) || '', actLabel = (cur && cur.action && cur.action.label) || ''
  let sttLang = lsGet(RM_STT_LANG_KEY, 'bn-IN') || 'bn-IN'
  let previewEl = null, labelInp = null, trigInp = null, rec = null, actInp = null, actLabelInp = null
  const stopRec = () => { if (rec) { const r = rec; rec = null; try { r.stop() } catch { /* already stopped */ } } }
  const withTime = (d) => { const m = /^(\d{1,2}):(\d{2})$/.exec(timeText.trim()); return d.slice(0, 10) + 'T' + (m && +m[1] <= 23 && +m[2] <= 59 ? pad2(m[1]) + ':' + m[2] : '09:00') }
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
    const tpv = cleanPkgs(((trigInp && trigInp.value) || '').trim())
    const trig = tpv.length ? { pkg: tpv.join(','), when: 'open' } : null
    const txt = ((labelInp && labelInp.value) || label || '').trim() || (p && p.txt) || ''
    const act = actKind ? cleanRemindAction({ kind: actKind, value: actValue, label: actLabel }) : null
    if (actKind && !act) { toast(actKind === 'app' ? tt('App package must look like com.example.app') : actKind === 'call' ? tt('Enter a valid phone number') : tt('Enter a valid email address')); return }
    const extra = { speak: speak ? undefined : false, loud: loud ? undefined : false, force: force ? true : undefined, action: act || undefined }
    const finish = () => {
      if (!p) {
        if (!trig) { toast(tt('Could not read that date')); return }
        const v0 = cleanRemind({ trigger: trig, txt: txt || undefined, repeat: !trig && repeat ? repeat : undefined, repeatUntil: repeatUntil || undefined, ...extra })
        if (!v0) { toast(tt('Could not read that date')); return }
        stopRec(); closePop(); apply(v0); return
      }
      const date = resolveDate(p)
      if (p.rm && !rmTouched) rm = p.rm
      const v = cleanRemind({ date, rm, txt: txt || undefined, repeat: !trig && repeat ? repeat : undefined, repeatUntil: repeatUntil || undefined, ...extra, ...(trig ? { trigger: trig } : {}) })
      if (!v) { toast(tt('Could not read that date')); return }
      stopRec(); closePop(); apply(v)
    }
    if (((trigInp && trigInp.value) || '').trim() && !trig) { toast(tt('App package must look like com.example.app')); return }
    try {
      const np = window.Capacitor?.Plugins?.OffidiaNative
      if (trig && np && typeof np.listApps === 'function') { listAppsCached(np).then((r) => { const apps = (r && r.apps) || []; if (apps.length && tpv.some((p) => !apps.some((a) => a.pkg === p))) { toast(tt('App not found on this phone')); return } finish() }).catch(() => finish()); return }
    } catch { /* native app list unavailable */ }
    finish()
  }
  openPop(anchor, () => {
    const dateInp = h('input', { class: 'remind-date', value: dayText, placeholder: tt('e.g. 2026-12-25 · 12/25 · Dec 25 · tomorrow 15:00'), spellcheck: 'false', 'aria-label': tt('Date') })
    dateInp.addEventListener('input', () => { dayText = dateInp.value; preview() })
    labelInp = h('input', { class: 'remind-date remind-label', value: label, placeholder: tt('What to remind about (optional)'), 'aria-label': tt('Reminder text') })
    labelInp.addEventListener('input', () => { label = labelInp.value; preview() })
    trigInp = h('input', { class: 'remind-date', value: trigPkg, placeholder: 'com.zomato.android, com.blinkit.app', spellcheck: 'false', 'aria-label': tt('On app open (package)'), dataset: { triggerPkg: '' } })
    trigInp.addEventListener('input', () => { trigPkg = trigInp.value }) // Keep the variable in step: rebuilds restore from it, typed choices must survive
    let trigSel = null
    try {
      const np = window.Capacitor?.Plugins?.OffidiaNative
      if (np && typeof np.listApps === 'function') {
        trigSel = h('select', { class: 'remind-date', 'aria-label': tt('On app open (package)') })
        trigSel.append(h('option', { value: '' }, tt('On app open (package)')))
        listAppsCached(np).then((r) => { for (const a of (r && r.apps) || []) trigSel.append(h('option', { value: a.pkg }, a.label ? `${a.label} (${a.pkg})` : a.pkg)) }).catch(() => {})
        trigSel.addEventListener('change', () => { const v = trigSel.value; if (v && trigInp) { const cur = cleanPkgs(trigInp.value); if (!cur.includes(v)) cur.push(v); trigInp.value = cur.join(', '); trigPkg = trigInp.value } trigSel.value = '' })
      }
    } catch { /* native app list unavailable */ }
    const sync = () => { if (trigInp) trigPkg = trigInp.value; if (actInp) actValue = actInp.value; if (actLabelInp) actLabel = actLabelInp.value }
    const actRow = () => {
      const kindSel = popSel([['', tt('No action')], ['call', tt('Call')], ['email', tt('Email')], ['app', tt('Open app')]], actKind, (v) => { sync(); if (v !== actKind) { actValue = ''; actLabel = '' } actKind = v; rebuildPop() })
      const parts = [h('label', { class: 'row' }, h('span', { class: 'lb' }, tt('Action')), kindSel)]
      if (actKind === 'call' || actKind === 'email') {
        actInp = h('input', { class: 'remind-date remind-act-val', value: actValue, placeholder: actKind === 'call' ? '+8801712345678' : 'name@example.com', spellcheck: 'false', 'aria-label': actKind === 'call' ? tt('Phone number') : tt('Email address') })
        actInp.addEventListener('input', () => { actValue = actInp.value })
        parts.push(actInp)
        try {
          const np = window.Capacitor?.Plugins?.OffidiaNative
          if (np && typeof np.listContacts === 'function') parts.push(popBtn(tt('Contacts'), () => { sync(); openRemindContactPicker(actKind, (val, name) => { actValue = val; if (name) actLabel = name; rebuildPop() }) }, 'wide'))
        } catch { /* native contacts unavailable */ }
      } else if (actKind === 'app') {
        let selApp = null
        try {
          const np = window.Capacitor?.Plugins?.OffidiaNative
          if (np && typeof np.listApps === 'function') {
            selApp = h('select', { class: 'remind-date remind-act-app', 'aria-label': tt('Open app') })
            selApp.append(h('option', { value: '' }, tt('Choose app')))
            listAppsCached(np).then((r) => { for (const a of (r && r.apps) || []) selApp.append(h('option', { value: a.pkg }, a.label ? `${a.label} (${a.pkg})` : a.pkg)); if (validPkg(actValue)) selApp.value = actValue }).catch(() => {})
            selApp.addEventListener('change', () => { if (selApp.value) { actValue = selApp.value; const op = selApp.options[selApp.selectedIndex]; if (op) { const lb = String(op.textContent || '').split(' (')[0]; if (lb) actLabel = lb; if (actLabelInp) actLabelInp.value = actLabel } } })
          }
        } catch { /* native app list unavailable */ }
        actInp = selApp || h('input', { class: 'remind-date remind-act-val', value: actValue, placeholder: 'com.example.app', spellcheck: 'false', 'aria-label': tt('App package') })
        if (!selApp) actInp.addEventListener('input', () => { actValue = actInp.value })
        parts.push(actInp)
      }
      if (actKind) {
        actLabelInp = h('input', { class: 'remind-date remind-act-label', value: actLabel, placeholder: tt('Button label (optional)'), 'aria-label': tt('Button label (optional)') })
        actLabelInp.addEventListener('input', () => { actLabel = actLabelInp.value })
        parts.push(actLabelInp)
      }
      return parts
    }
    previewEl = h('div', { class: 'remind-preview' })
    const ck = h('input', { type: 'checkbox' })
    ck.checked = hasTime
    ck.addEventListener('change', () => {
      sync() // Sync before rebuild recreates the inputs from variables
      hasTime = ck.checked
      if (!(hasTime ? REMIND_TIME : REMIND_DAY).some(([k]) => k === rm)) rm = '0'
      rebuildPop()
    })
    const ti = h('input', { class: 'remind-time', value: timeText, placeholder: '09:00', spellcheck: 'false', 'aria-label': tt('Time') })
    ti.addEventListener('input', () => { timeText = ti.value; timeTouched = true; preview() })
    const spk = h('input', { type: 'checkbox' })
    spk.checked = speak
    spk.addEventListener('change', () => { speak = spk.checked })
    const ld = h('input', { type: 'checkbox' })
    ld.checked = loud
    ld.addEventListener('change', () => { loud = ld.checked })
    const frc = h('input', { type: 'checkbox' })
    frc.checked = force
    frc.addEventListener('change', () => { force = frc.checked })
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
      trigInp,
      trigSel,
      h('label', { class: 'row' }, ck, ' ' + tt('Include time'), hasTime ? ti : null),
      h('label', { class: 'row' }, h('span', { class: 'lb' }, ico(tt('🔔 Reminder'))),
        popSel(hasTime ? REMIND_TIME : REMIND_DAY, rm, (v) => { rm = v; rmTouched = true; preview() })),
      h('label', { class: 'row' }, h('span', { class: 'lb' }, tt('Repeat')),
        popSel([['', tt('One-time')], ['daily', tt('Daily')], ['weekly', tt('Weekly')], ['monthly', tt('Monthly')]], repeat, (v) => { repeat = v }),
        h('input', { class: 'remind-date remind-repeat-until', type: 'date', value: repeatUntil, 'aria-label': tt('Repeat until (optional)'), title: tt('Repeat until (optional)'), onchange: (e) => { repeatUntil = e.target.value } })),
      h('label', { class: 'row' }, spk, ' ' + tt('Speak when due')),
      h('label', { class: 'row' }, ld, ' ' + tt('Loud notification')),
      h('label', { class: 'row' }, frc, ' ' + tt('Forceful alarm until done')),
      ...actRow(),
      h('label', { class: 'row' }, gspk, ' ' + tt('Always speak reminders')),
      h('div', { class: 'acts' },
        popBtn(tt('Apply'), save, 'primary'),
        cur && popBtn(tt('Clear reminder'), () => { stopRec(); closePop(); apply(null) }, 'danger')))
  }, { cls: 'remindpop', focus: '.remind-date', onClose: () => stopRec() })
}
/** Contact picker for reminder actions: reads native contacts (permission prompt) and returns the chosen phone/email. */
function openRemindContactPicker(kind, onPick) {
  const np = window.Capacitor?.Plugins?.OffidiaNative
  if (!np || typeof np.listContacts !== 'function') { toast(tt('Contacts are only available in the Android app')); return }
  const list = h('div', { class: 'remind-contacts' }, h('div', { class: 'x-note' }, tt('Loading…')))
  let closeModal = null
  modal({ title: tt('Pick a contact'), body: list, actions: [{ label: tt('Cancel') }], onOpen: ({ close }) => {
    closeModal = close
    Promise.resolve().then(() => np.listContacts({ limit: 500 })).then((r) => {
      const contacts = ((r && r.contacts) || []).filter((c) => (kind === 'call' ? (c.phones && c.phones.length) : (c.emails && c.emails.length)))
      if (!contacts.length) { list.replaceChildren(h('div', { class: 'x-note' }, tt('No contacts with a phone or email'))); return }
      const search = h('input', { class: 'xp-in remind-contact-search', placeholder: tt('Search contacts'), 'aria-label': tt('Search contacts') })
      const rows = h('div', { class: 'remind-contact-rows' })
      const paint = () => {
        const q = search.value.trim().toLowerCase()
        const shown = contacts.filter((c) => !q || String(c.name || '').toLowerCase().includes(q) || (c.phones || []).concat(c.emails || []).some((v) => String(v).toLowerCase().includes(q))).slice(0, 80)
        rows.replaceChildren(...shown.map((c) => {
          const vals = kind === 'call' ? c.phones : c.emails
          return h('button', { type: 'button', class: 'remind-contact-row', onclick: () => { const fn = closeModal; closeModal = null; if (fn) fn(null); onPick(vals[0], c.name || '') } },
            h('b', null, c.name || vals[0]), h('small', null, vals.slice(0, 2).join(' · ')))
        }))
      }
      search.addEventListener('input', paint)
      list.replaceChildren(search, rows)
      paint()
    }).catch(() => { list.replaceChildren(h('div', { class: 'x-note' }, tt('Could not read contacts'))) })
  } })
}
/** Page reminder item in the ⋯ menu (view-page.js pageToolItems): "Add" if absent, otherwise the date. In view mode only the date is shown. */
function pageRemindItem(p, edit, anchor) {
  const rm = cleanRemind(p.remind)
  if (!rm && !edit) return null
  const label = rm ? tt('Reminder: {when}', { when: rm.date ? dateLabel(rm.date) : remindTriggerLabel(rm.trigger.pkg) }) : tt('Add note reminder')
  const due = !!(rm && rm.date && remindAt(rm.date, rm.rm) <= new Date())
  const hint = rm ? (rm.date ? remindText(rm.date, rm.rm) : remindTriggerLabel(rm.trigger.pkg)) : ''
  if (!edit) return { label, icon: 'bell', hint, off: true, danger: due }
  return { label, icon: 'bell', hint, danger: due, action: () => openRemindPop(anchor, rm, (v) => { commit(() => { const q = pageById(p.id); if (!q) return; if (v) q.remind = v; else delete q.remind }); checkReminders() }) }
}
/** Reminder badge on a to-do block. Hidden when checked (done). */
function todoRemindBadge(b, edit) {
  const rm = cleanRemind(b.remind)
  if (!rm || b.checked) return null
  const due = !!(rm.date && remindAt(rm.date, rm.rm) <= new Date())
  const pid = curPage() && curPage().id, bid = b.id
  const trigText = rm.date ? '' : remindTriggerLabel(rm.trigger.pkg)
  const when = rm.date ? remindText(rm.date, rm.rm) : trigText
  return h('button', { class: 'todo-remind-badge' + (due ? ' due' : ''), type: 'button', tabindex: '-1',
    title: (rm.date ? fmtDate(rm.date) : (trigText || rm.trigger.pkg)) + (rm.txt ? ' · ' + rm.txt : '') + ' · ' + tt('Reminder: {when}', { when }),
    onclick: edit ? (e) => { e.stopPropagation(); openRemindPop(e.currentTarget, rm, (v) => commit(() => { const q = pageById(pid), blk = q && blockById(bid, q); if (!blk) return; if (v) blk.remind = v; else delete blk.remind })) } : null }, '🔔 ' + (rm.date ? dateLabel(rm.date) : trigText))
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
