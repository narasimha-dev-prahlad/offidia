// ---- AI agent tools for task calendar blocks (medicines · routines · dated checklists) ----
function aiCalFindBlock(pageId, blockId) {
  const cur = curPage()
  const p = pageId ? aiEditablePage(pageId) : (cur ? aiEditablePage(cur.id) : null)
  if (!p) throw aiErr('Provide page_id for an editable note containing a calendar block.')
  const cals = (p.blocks || []).filter((b) => b.type === 'calendar')
  if (!cals.length) throw aiErr('No task calendar block found on note ' + JSON.stringify(p.title || p.id) + '. Add one with insert_blocks {type:"calendar"}.')
  if (blockId) {
    const b = cals.find((x) => x.id === blockId)
    if (!b) throw aiErr('No calendar block with id ' + JSON.stringify(blockId) + ' on that note.')
    return { p, b }
  }
  if (cals.length > 1) throw aiErr('This note has multiple calendars; specify block_id from: ' + cals.map((c) => `${c.id} (${c.title || 'Task calendar'})`).join(', '))
  return { p, b: cals[0] }
}
function aiCalParseDate(v, fallback) {
  const s = str(v).trim()
  if (!s) return fallback
  const exact = calValidDate(s)
  if (exact) return exact
  if (typeof parseRemindText === 'function') {
    const r = parseRemindText(s)
    if (r && r.date) return r.date.slice(0, 10)
  }
  throw aiErr('Could not parse date ' + JSON.stringify(s) + '. Use YYYY-MM-DD (e.g. 2026-12-20).')
}
function aiCalValidateFields(a, baseStart) {
  if (a.time !== undefined && a.time !== null && String(a.time).trim() !== '' && !calValidTime(a.time)) {
    throw aiErr('Invalid time ' + JSON.stringify(a.time) + '. Use HH:MM (24h, e.g. "09:00").')
  }
  if (a.rm !== undefined && a.rm !== null && !CAL_RMS.includes(str(a.rm))) {
    throw aiErr('Invalid rm ' + JSON.stringify(a.rm) + '. Use one of: ' + CAL_RMS.join(', '))
  }
  if (a.repeat !== undefined && !CAL_REPEATS.includes(str(a.repeat))) {
    throw aiErr('Invalid repeat ' + JSON.stringify(a.repeat) + '. Use once, daily, weekly, or monthly.')
  }
  if (a.until !== undefined && a.until !== null && String(a.until).trim() !== '') {
    const ud = aiCalParseDate(a.until, '')
    if (baseStart && ud < baseStart) throw aiErr('until (' + ud + ') must be on or after start (' + baseStart + ').')
  }
  if (a.days !== undefined && a.days !== null) {
    if (!Array.isArray(a.days) || !a.days.length || a.days.some((d) => !Number.isInteger(d) || d < 0 || d > 6)) {
      throw aiErr('days must be a non-empty array of integers 0 (Sun) through 6 (Sat).')
    }
  }
  if (a.color !== undefined && a.color !== null && !CAL_COLORS.includes(str(a.color))) {
    throw aiErr('Invalid color ' + JSON.stringify(a.color) + '. Use one of: ' + CAL_COLORS.join(', '))
  }
  if (a.speak !== undefined && a.speak !== null && typeof a.speak !== 'boolean') throw aiErr('speak must be true, false, or null.')
  if (a.loud !== undefined && a.loud !== null && typeof a.loud !== 'boolean') throw aiErr('loud must be true, false, or null.')
}
function aiCalMatchItems(b, a) {
  const items = Array.isArray(b.items) ? b.items : []
  if (a.all === true) return items
  if (a.item_id) {
    const hit = items.find((x) => x.id === str(a.item_id))
    if (!hit) throw aiErr('No calendar item with id ' + JSON.stringify(str(a.item_id)) + '.')
    return [hit]
  }
  const q = str(a.title).trim().toLowerCase()
  if (!q) throw aiErr('Provide item_id, title, or all:true.')
  const exact = items.filter((x) => x.title.toLowerCase() === q)
  if (exact.length) return exact
  const sub = items.filter((x) => x.title.toLowerCase().includes(q))
  if (!sub.length) throw aiErr('No calendar item matching title ' + JSON.stringify(str(a.title)) + '.')
  return sub
}
function aiCalSummarize(p, b, dateStr, days = 1) {
  const n = Math.max(1, Math.min(31, Math.floor(Number(days)) || 1))
  const daySummaries = []
  for (let i = 0; i < n; i++) {
    const d = calAddDaysStr(dateStr, i)
    const list = calItemsForDate(b, d).map((it) => ({
      item_id: it.id,
      title: it.title,
      note: it.note || undefined,
      time: it.time || undefined,
      repeat: it.repeat,
      days: it.days || undefined,
      rm: calItemRm(it),
      speak: calEffectiveSpeak(b, it),
      loud: calEffectiveLoud(b, it),
      done: calDoneOn(it, d),
    }))
    daySummaries.push({ date: d, total: list.length, done_count: list.filter((x) => x.done).length, pending_count: list.filter((x) => !x.done).length, items: list })
  }
  return {
    page_id: p.id,
    page_title: p.title || tt('Untitled'),
    block_id: b.id,
    title: b.title || tt('Task calendar'),
    view: b.view || 'month',
    speak: b.speak !== false,
    loud: b.loud !== false,
    global_speak: remindSpeakOn(),
    item_count: (b.items || []).length,
    days: daySummaries,
  }
}

aiAddTools([
  {
    name: 'read_calendar',
    label: tt('Read calendar'),
    icon: 'calendar-days',
    description: 'Read task/medicine calendar block(s) and each item’s done/pending status for a date (default today) and optional lookahead days. Omit page_id to scan all notes in the workspace.',
    parameters: {
      type: 'object',
      properties: {
        page_id: { type: 'string', description: 'Optional note id. Omit to list calendars across all notes.' },
        block_id: { type: 'string', description: 'Optional calendar block id when a note has several calendars.' },
        date: { type: 'string', description: 'Date YYYY-MM-DD (default: today).' },
        days: { type: 'integer', description: 'Number of days to inspect starting at date (default 1, max 31).' },
      },
    },
    run(a) {
      const dateStr = aiCalParseDate(a.date, calTodayStr())
      const days = Math.max(1, Math.min(31, Math.floor(Number(a.days)) || 1))
      const tplEd = tplEditIds(), arch = archivedIds()
      let pages
      if (a.page_id) {
        const found = pageById(str(a.page_id))
        if (!found) throw aiErr('No note with id ' + JSON.stringify(str(a.page_id)) + '.')
        pages = [found]
      } else {
        pages = S.doc.pages.filter((p) => !p.tpl && !tplEd.has(p.id) && !arch.has(p.id))
      }
      const calendars = []
      for (const p of pages) {
        for (const b of p.blocks || []) {
          if (b.type !== 'calendar') continue
          if (a.block_id && b.id !== str(a.block_id)) continue
          calendars.push(aiCalSummarize(p, b, dateStr, days))
        }
      }
      return { date: dateStr, total_calendars: calendars.length, calendars }
    },
    done: (r) => tt('Read calendar · {n}', { n: r.total_calendars }),
  },
  {
    name: 'manage_calendar_item',
    label: tt('Edit calendar item'),
    icon: 'calendar-days',
    write: true,
    description: 'Add, update, or delete a medicine/task item inside a task calendar block. Use repeat once|daily|weekly|monthly (with optional days [0..6], 0=Sun for weekly), time HH:MM, start YYYY-MM-DD, until YYYY-MM-DD, rm offset (0,5m,10m,15m,30m,1h,2h,1d,2d,1w), speak/loud booleans (null inherits calendar default).',
    parameters: {
      type: 'object',
      required: ['action'],
      properties: {
        action: { type: 'string', enum: ['add', 'update', 'delete'] },
        page_id: { type: 'string', description: 'Note id containing the calendar (defaults to current note).' },
        block_id: { type: 'string', description: 'Calendar block id (optional when the note has one calendar).' },
        item_id: { type: 'string', description: 'Item id (for update/delete).' },
        title: { type: 'string', description: 'Item name (required for add; matches existing item if item_id omitted on update/delete).' },
        new_title: { type: 'string', description: 'New title when renaming via update.' },
        note: { type: 'string', description: 'Optional dosage or detail note.' },
        start: { type: 'string', description: 'Start date YYYY-MM-DD (or relative phrase like "tomorrow"). Default: today on add.' },
        until: { type: ['string', 'null'], description: 'Optional end date YYYY-MM-DD for repeating items; null clears.' },
        time: { type: ['string', 'null'], description: 'Optional HH:MM 24h time (e.g. "09:00", "21:30"); null clears.' },
        rm: { type: 'string', description: 'Reminder offset before time: 0, 5m, 10m, 15m, 30m, 1h, 2h, 1d, 2d, 1w.' },
        repeat: { type: 'string', enum: ['once', 'daily', 'weekly', 'monthly'] },
        days: { type: 'array', items: { type: 'integer', minimum: 0, maximum: 6 }, description: 'Weekday numbers 0=Sun..6=Sat when repeat="weekly".' },
        speak: { type: ['boolean', 'null'], description: 'TTS override for this item; null inherits calendar setting.' },
        loud: { type: ['boolean', 'null'], description: 'Loud 10-min repeat override; null inherits calendar setting.' },
        color: { type: 'string', description: 'Optional dot/border color name (default, green, blue, orange, red, purple, pink, yellow, gray, brown).' },
      },
    },
    prep(a) {
      const { p, b } = aiCalFindBlock(a.page_id, a.block_id)
      const action = str(a.action)
      if (!['add', 'update', 'delete'].includes(action)) throw aiErr('action must be add, update, or delete.')
      if (action === 'add') {
        const title = str(a.title).trim()
        if (!title) throw aiErr('title is required for add.')
        if ((b.items || []).length >= CAL_MAX_ITEMS) throw aiErr('Calendar is full.')
        const start = aiCalParseDate(a.start, calTodayStr())
        aiCalValidateFields(a, start)
        const raw = {
          id: uid('ci'),
          title,
          note: str(a.note).trim(),
          start,
          until: a.until ? aiCalParseDate(a.until, '') : '',
          time: a.time ? str(a.time).trim() : '',
          rm: a.rm ? str(a.rm).trim() : '0',
          repeat: a.repeat || 'once',
          days: Array.isArray(a.days) ? a.days : undefined,
          speak: typeof a.speak === 'boolean' ? a.speak : undefined,
          loud: typeof a.loud === 'boolean' ? a.loud : undefined,
          color: a.color ? str(a.color).trim() : undefined,
        }
        const item = calNormalizeItem(raw)
        if (!item) throw aiErr('Invalid calendar item.')
        return {
          title: tt('Add calendar item'),
          target: `${p.title || tt('Untitled')} · ${b.title || tt('Task calendar')}`,
          note: `${item.title} (${item.start}${item.time ? ' ' + item.time : ''}, ${item.repeat})`,
          apply() {
            aiCommit(() => {
              const q = pageById(p.id), blk = q && blockById(b.id, q)
              if (!blk) return
              if (!Array.isArray(blk.items)) blk.items = []
              blk.items.push(item)
              aiStamp(q)
            })
            if (typeof checkReminders === 'function') checkReminders()
            return { page_id: p.id, block_id: b.id, item }
          },
          done: () => tt('Added calendar item · {title}', { title: item.title }),
          page: () => p.id,
        }
      }
      if (a.all === true) throw aiErr('all:true is not allowed for ' + action + '. Specify item_id or a unique title.')
      const matches = aiCalMatchItems(b, a)
      if (matches.length > 1) {
        throw aiErr('Multiple calendar items matched: ' + matches.map((x) => `${x.id} (${x.title})`).join(', ') + '. Specify item_id.')
      }
      const target = matches[0]
      if (action === 'delete') {
        return {
          title: tt('Delete calendar item'),
          target: `${p.title || tt('Untitled')} · ${b.title || tt('Task calendar')}`,
          note: target.title,
          apply() {
            aiCommit(() => {
              const q = pageById(p.id), blk = q && blockById(b.id, q)
              if (!blk || !Array.isArray(blk.items)) return
              blk.items = blk.items.filter((x) => x.id !== target.id)
              aiStamp(q)
            })
            if (typeof checkReminders === 'function') checkReminders()
            return { page_id: p.id, block_id: b.id, deleted_id: target.id, deleted_title: target.title }
          },
          done: () => tt('Deleted calendar item · {title}', { title: target.title }),
          page: () => p.id,
        }
      }
      const nextStart = a.start !== undefined ? aiCalParseDate(a.start, target.start) : target.start
      aiCalValidateFields(a, nextStart)
      const merged = {
        ...target,
        title: a.new_title !== undefined ? str(a.new_title).trim() : target.title,
        note: a.note !== undefined ? str(a.note).trim() : target.note,
        start: nextStart,
        until: a.until === null ? undefined : (a.until !== undefined ? aiCalParseDate(a.until, '') : target.until),
        time: a.time === null ? undefined : (a.time !== undefined ? str(a.time).trim() : target.time),
        rm: a.rm !== undefined ? str(a.rm).trim() : target.rm,
        repeat: a.repeat !== undefined ? a.repeat : target.repeat,
        days: a.days !== undefined ? a.days : target.days,
        speak: a.speak === null ? undefined : (typeof a.speak === 'boolean' ? a.speak : target.speak),
        loud: a.loud === null ? undefined : (typeof a.loud === 'boolean' ? a.loud : target.loud),
        color: a.color !== undefined ? str(a.color).trim() : target.color,
      }
      const next = calNormalizeItem(merged)
      if (!next) throw aiErr('Updated item is invalid.')
      return {
        title: tt('Update calendar item'),
        target: `${p.title || tt('Untitled')} · ${b.title || tt('Task calendar')}`,
        note: next.title,
        apply() {
          aiCommit(() => {
            const q = pageById(p.id), blk = q && blockById(b.id, q)
            if (!blk || !Array.isArray(blk.items)) return
            const idx = blk.items.findIndex((x) => x.id === target.id)
            if (idx >= 0) blk.items[idx] = next
            aiStamp(q)
          })
          if (typeof checkReminders === 'function') checkReminders()
          return { page_id: p.id, block_id: b.id, item: next }
        },
        done: () => tt('Updated calendar item · {title}', { title: next.title }),
        page: () => p.id,
      }
    },
  },
  {
    name: 'set_calendar_done',
    label: tt('Tick calendar task'),
    icon: 'square-check',
    write: true,
    description: 'Tick (done=true) or untick (done=false) one or more calendar items for a single specific date (default today). Does NOT affect future or past dates.',
    parameters: {
      type: 'object',
      properties: {
        page_id: { type: 'string', description: 'Note id containing the calendar (defaults to current note).' },
        block_id: { type: 'string', description: 'Calendar block id (optional when the note has one calendar).' },
        item_id: { type: 'string', description: 'Specific item id.' },
        title: { type: 'string', description: 'Match item(s) by title (case-insensitive).' },
        all: { type: 'boolean', description: 'Set true to tick/untick all items scheduled on that date.' },
        date: { type: 'string', description: 'Date YYYY-MM-DD (default: today).' },
        done: { type: 'boolean', description: 'true to tick done, false to untick (default: true).' },
      },
    },
    prep(a) {
      const { p, b } = aiCalFindBlock(a.page_id, a.block_id)
      const dateStr = aiCalParseDate(a.date, calTodayStr())
      const done = a.done !== false
      const matched = a.all === true ? calItemsForDate(b, dateStr) : aiCalMatchItems(b, a).filter((x) => calItemOnDate(x, dateStr))
      if (!matched.length) throw aiErr('No calendar items scheduled on ' + dateStr + ' matching that request.')
      return {
        title: done ? tt('Tick calendar task') : tt('Untick calendar task'),
        target: `${p.title || tt('Untitled')} · ${dateStr}`,
        note: matched.map((x) => x.title).join(', '),
        apply() {
          const updated = []
          aiCommit(() => {
            const q = pageById(p.id), blk = q && blockById(b.id, q)
            if (!blk) return
            for (const x of matched) {
              if (calSetDone(p.id, b.id, x.id, dateStr, done)) {
                updated.push({ item_id: x.id, title: x.title, date: dateStr, done, rm: calItemRm(x) })
              }
            }
            if (updated.length) aiStamp(q)
          })
          const seenMap = !done ? (lsGet(remindSeenKey(), {}) || {}) : null
          const spokenMap = !done ? (lsGet(remindSpokenKey(), {}) || {}) : null
          for (const u of updated) {
            const key = `cal:${b.id}|${u.item_id}|${dateStr}|${u.rm}`
            if (typeof clearRemindSnoozeAlert === 'function') clearRemindSnoozeAlert(key)
            if (!done) {
              delete seenMap[key]
              delete spokenMap[key]
            } else if (typeof nativeMarkRemindDone === 'function') {
              nativeMarkRemindDone([key, key + '|due'])
            }
          }
          if (!done && updated.length) {
            lsSet(remindSeenKey(), Object.keys(seenMap).length ? seenMap : null)
            lsSet(remindSpokenKey(), Object.keys(spokenMap).length ? spokenMap : null)
          }
          if (typeof persistAlertAt === 'function') persistAlertAt()
          if (done && typeof stopSpeaking === 'function') stopSpeaking()
          if (typeof RM !== 'undefined') RM.sig = ''
          if (typeof checkReminders === 'function') checkReminders()
          return { page_id: p.id, block_id: b.id, date: dateStr, updated }
        },
        done: (r) => tt('{action} {n} item(s) on {date}', { action: done ? tt('Ticked') : tt('Unticked'), n: r.updated.length, date: dateStr }),
        page: () => p.id,
      }
    },
  },
  {
    name: 'set_calendar_settings',
    label: tt('Calendar settings'),
    icon: 'settings',
    write: true,
    description: 'Update task calendar settings: title, view (month|agenda), speak (TTS default on/off), loud (10-min repeat alert default on/off).',
    parameters: {
      type: 'object',
      properties: {
        page_id: { type: 'string', description: 'Note id containing the calendar (defaults to current note).' },
        block_id: { type: 'string', description: 'Calendar block id (optional when the note has one calendar).' },
        title: { type: 'string' },
        view: { type: 'string', enum: ['month', 'agenda'] },
        speak: { type: 'boolean', description: 'Default text-to-speech on/off for this calendar.' },
        loud: { type: 'boolean', description: 'Default 10-min repeating loud notification on/off.' },
      },
    },
    prep(a) {
      const { p, b } = aiCalFindBlock(a.page_id, a.block_id)
      const changedKeys = []
      if (a.title !== undefined) changedKeys.push('title')
      if (a.view !== undefined) {
        if (a.view !== 'month' && a.view !== 'agenda') throw aiErr('view must be month or agenda.')
        changedKeys.push('view')
      }
      if (a.speak !== undefined) {
        if (typeof a.speak !== 'boolean') throw aiErr('speak must be true or false.')
        changedKeys.push('speak')
      }
      if (a.loud !== undefined) {
        if (typeof a.loud !== 'boolean') throw aiErr('loud must be true or false.')
        changedKeys.push('loud')
      }
      if (!changedKeys.length) throw aiErr('Provide at least one setting to update: title, view, speak, or loud.')
      return {
        title: tt('Update calendar settings'),
        target: `${p.title || tt('Untitled')} · ${b.title || tt('Task calendar')}`,
        note: changedKeys.join(', '),
        apply() {
          let blkRef = null
          aiCommit(() => {
            const q = pageById(p.id), blk = q && blockById(b.id, q)
            if (!blk || blk.type !== 'calendar') throw aiErr('Calendar block no longer exists.')
            if (a.title !== undefined) blk.title = str(a.title).trim().slice(0, 120)
            if (a.view === 'agenda') blk.view = 'agenda'; else if (a.view === 'month') delete blk.view
            if (a.speak === false) blk.speak = false; else if (a.speak === true) delete blk.speak
            if (a.loud === false) blk.loud = false; else if (a.loud === true) delete blk.loud
            aiStamp(q)
            blkRef = blk
          })
          if (blkRef && (a.view === 'agenda' || a.view === 'month')) calStateOf(blkRef).view = a.view
          if (typeof checkReminders === 'function') checkReminders()
          return { page_id: p.id, block_id: b.id, title: blkRef.title, view: blkRef.view || 'month', speak: blkRef.speak !== false, loud: blkRef.loud !== false }
        },
        done: () => tt('Updated calendar settings'),
        page: () => p.id,
      }
    },
  },
  {
    name: 'set_remind_speak',
    label: tt('Reminder speech (TTS)'),
    icon: 'bell',
    write: true,
    description: 'Enable or disable global text-to-speech (TTS) for all reminders across the app.',
    parameters: {
      type: 'object',
      required: ['enabled'],
      properties: {
        enabled: { type: 'boolean', description: 'true to speak due reminders aloud, false to mute globally.' },
      },
    },
    prep(a) {
      if (typeof a.enabled !== 'boolean') throw aiErr('enabled must be true or false.')
      const on = a.enabled
      return {
        title: on ? tt('Enable reminder speech (TTS)') : tt('Mute reminder speech (TTS)'),
        target: tt('Global app setting'),
        note: on ? tt('Reminders will be spoken aloud') : tt('Reminders will be silent'),
        apply() {
          lsSet(typeof RM_SPEAK_KEY === 'string' ? RM_SPEAK_KEY : 'offidia:remind-speak', on ? null : false)
          if (!on && typeof stopSpeaking === 'function') stopSpeaking()
          return { ok: true, enabled: remindSpeakOn() }
        },
        done: () => (on ? tt('Enabled reminder speech') : tt('Muted reminder speech')),
      }
    },
  },
])
