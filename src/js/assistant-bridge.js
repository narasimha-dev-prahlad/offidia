// ---- Assistant bridge: screen snapshot + UI actions for the AI tool loop ------------------
// Agent-native conversion delta (frontend only, server untouched). Read-class tools:
// view_screen / ui_action / list_reminders run synchronously (aiExecTool does not await run()).
// Destructive controls are refused by label; document writes stay with the existing write tools.
const ASSISTANT_TAB_KEY = 'offidia:assistant-tab'
let assistantTabVal = null
function assistantTab() {
  if (assistantTabVal) return assistantTabVal
  try {
    assistantTabVal = sessionStorage.getItem(ASSISTANT_TAB_KEY) || Math.random().toString(36).slice(2, 10)
    sessionStorage.setItem(ASSISTANT_TAB_KEY, assistantTabVal)
  } catch { assistantTabVal = 'local' }
  return assistantTabVal
}
function assistantLabelOf(el) {
  return (el.getAttribute && (el.getAttribute('aria-label') || el.getAttribute('placeholder'))) || el.title || el.textContent || ''
}
function assistantSnapshot() {
  const page = pageById(S.pageId)
  const headings = ((page && page.blocks) || []).filter((b) => /^h[123]$/.test(b.type)).slice(0, 20)
    .map((b) => ({ level: b.type, text: aiClip(blockPlain(b).replace(/\s+/g, ' '), 120) }))
  const controls = [], seen = new Set()
  const roots = [...document.querySelectorAll('[role="dialog"]'), document.querySelector('.topbar')]
  for (const root of roots) {
    if (!root) continue
    for (const el of root.querySelectorAll('button')) {
      if (controls.length >= 40) break
      if (!el.offsetParent) continue
      const label = assistantLabelOf(el).replace(/\s+/g, ' ').trim().slice(0, 40)
      if (label && !seen.has(label)) { seen.add(label); controls.push(label) }
    }
    if (controls.length >= 40) break
  }
  const dialog = document.querySelector('[role="dialog"]')
  return {
    tab_id: assistantTab(), page_id: page ? page.id : null, page_title: page ? (page.title || '') : '',
    mode: S.mode, theme: document.documentElement.dataset.theme || null,
    assistant_open: !!(typeof AC !== 'undefined' && AC.open),
    dialog: dialog ? (dialog.getAttribute('aria-label') || 'dialog') : null,
    headings, controls,
    reminders_due: typeof collectReminders === 'function' ? collectReminders().length : 0,
  }
}
function assistantFindButton(label) {
  const want = label.replace(/\s+/g, ' ').trim().toLowerCase()
  const btns = [...document.querySelectorAll('button')].filter((el) => el.offsetParent)
  btns.sort((a, b) => Number(!a.closest('[role="dialog"], .menu, .pop')) - Number(!b.closest('[role="dialog"], .menu, .pop')))
  return btns.find((el) => assistantLabelOf(el).replace(/\s+/g, ' ').trim().toLowerCase() === want) || null
}
function assistantFindInput(label) {
  const usable = (el) => el.offsetParent && el.type !== 'hidden' && el.type !== 'password'
    && !/key|token|password|secret|url|server|e-?mail/i.test(assistantLabelOf(el))
  if (label) {
    const want = label.toLowerCase()
    return [...document.querySelectorAll('input, textarea')].find((el) => usable(el) && assistantLabelOf(el).toLowerCase().includes(want)) || null
  }
  const chat = document.querySelector('.ai-input')
  return chat && usable(chat) ? chat : null
}
function assistantSetValue(el, value) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set
  if (setter) setter.call(el, value); else el.value = value
  el.dispatchEvent(new Event('input', { bubbles: true }))
  el.dispatchEvent(new Event('change', { bubbles: true }))
}
function assistantUiAction(a) {
  const action = str(a.action)
  if (action === 'open_assistant') aiChatOpen()
  else if (action === 'close_assistant') aiChatClose()
  else if (action === 'toggle_sidebar') toggleSidebar()
  else if (action === 'set_theme') {
    const t = str(a.theme)
    if (!['system', 'light', 'dark'].includes(t)) throw aiErr('theme must be system, light or dark.')
    setTheme(t)
  } else if (action === 'open_page') {
    if (!pageById(str(a.page_id))) throw aiErr('No note with id ' + JSON.stringify(str(a.page_id)) + '.')
    go(str(a.page_id))
  } else if (action === 'click_label') {
    const label = str(a.label).trim()
    if (!label) throw aiErr('label is required.')
    const blocked = /\b(delete|remove|trash|discard|erase|wipe|sign out|log out|allow|approve|deny|reject)\b/i
    if (blocked.test(label)) throw aiErr('Refused: destructive or approval controls cannot be clicked through the assistant bridge.')
    const el = assistantFindButton(label)
    if (!el) throw aiErr('No visible control labelled ' + JSON.stringify(label) + '.')
    if (blocked.test(assistantLabelOf(el))) throw aiErr('Refused: destructive or approval controls cannot be clicked through the assistant bridge.')
    el.click()
  } else if (action === 'set_input') {
    const el = assistantFindInput(str(a.label))
    if (!el) throw aiErr('No input found.')
    assistantSetValue(el, str(a.value))
  } else throw aiErr('Unknown action ' + JSON.stringify(action) + '. Use open_assistant, close_assistant, toggle_sidebar, set_theme, open_page, click_label or set_input.')
  return { ok: true, action, snapshot: assistantSnapshot() }
}
function assistantSettle() {
  return new Promise((res) => {
    let done = false
    const finish = () => { if (!done) { done = true; mo.disconnect(); clearTimeout(t); clearTimeout(hard); res() } }
    let t = setTimeout(finish, 110)
    const hard = setTimeout(finish, 700)
    const mo = new MutationObserver(() => { clearTimeout(t); t = setTimeout(finish, 110) })
    mo.observe(document.body, { childList: true, subtree: true, attributes: true })
  })
}
aiAddTools([
  {
    name: 'view_screen', label: tt('View screen'), icon: 'eye',
    description: 'See the current screen: current note, headings, open dialog, visible control labels, theme, mode and reminder count. Call this before ui_action when you need labels or the current note id.',
    parameters: { type: 'object', properties: {} },
    run: () => assistantSnapshot(),
    done: () => tt('Viewed screen'),
  },
  {
    name: 'ui_action', label: tt('Screen action'), icon: 'sparkles',
    description: 'Act on the user interface (not on note content): open_assistant, close_assistant, toggle_sidebar, set_theme {theme: system|light|dark}, open_page {page_id}, click_label {label} (visible button label; destructive labels are refused), set_input {label?, value} (sets an input by aria-label/placeholder match, else the assistant message box). Returns a fresh screen snapshot.',
    parameters: { type: 'object', required: ['action'], properties: {
      action: { type: 'string', description: 'open_assistant | close_assistant | toggle_sidebar | set_theme | open_page | click_label | set_input' },
      label: { type: 'string', description: 'Control or input label for click_label / set_input.' },
      value: { type: 'string', description: 'New value for set_input.' },
      theme: { type: 'string', description: 'system | light | dark (for set_theme).' },
      page_id: { type: 'string', description: 'Note id (for open_page).' } } },
    run: async (a) => { const r = assistantUiAction(a); await assistantSettle(); return { ...r, snapshot: assistantSnapshot() } },
    done: (r, a) => tt('Screen action · {action}', { action: str(a && a.action) }),
  },
  {
    name: 'list_reminders', label: tt('List reminders'), icon: 'bell',
    description: 'List reminders from all sources (note-level, to-do blocks, inline dates) in chronological order. Read-only; scheduling/running prompts in the background is not supported in this frontend-only build.',
    parameters: { type: 'object', properties: {
      limit: { type: 'integer', description: 'Maximum reminders to return (default 20, max 50).' } } },
    run(a) {
      const all = collectReminders(), limit = Math.max(1, Math.min(50, Math.floor(Number(a.limit)) || 20))
      return { total: all.length, reminders: all.slice(0, limit).map((r) => ({ text: r.text, iso: r.iso, page_id: r.pageId, block_id: r.blockId || undefined, page_title: (pageById(r.pageId) || {}).title || undefined, force: r.force || undefined, action: r.action || undefined })) }
    },
    done: (r) => tt('Listed reminders · {n}', { n: r.total }),
  },
  {
    name: 'list_installed_apps', label: tt('List phone apps'), icon: 'phone',
    description: 'List apps installed on the user\'s phone (Android, synced to the server) or the last synced phone list on web. Filter by app name (e.g. Blinkit, Bigbasket, Amazon). Use before opening an app or creating an app-open reminder; never guess package names. Read-only.',
    parameters: { type: 'object', properties: {
      query: { type: 'string', description: 'Optional app name or package filter.' } } },
    run: async (a) => await installedAppsLookup(a.query),
    done: (r) => tt('Listed phone apps · {n}', { n: (r && r.matches && r.matches.length) || 0 }),
  },
])
/** Native bridge for AI tools: contacts/call log (read) and dialer/email/app launchers (write, always approved). */
function aiNativePlugin() { try { return window.Capacitor?.Plugins?.OffidiaNative || null } catch { return null } }
aiAddTools([
  {
    name: 'list_contacts', label: tt('List contacts'), icon: 'users',
    description: 'Read the phone contacts (name, phone numbers, emails). Android app only; asks for the contacts permission when needed. Read-only.',
    parameters: { type: 'object', properties: { query: { type: 'string', description: 'Optional name/number/email filter.' }, limit: { type: 'integer', description: 'Max contacts (default 20, max 50).' } } },
    run: async (a) => {
      const np = aiNativePlugin(); if (!np || typeof np.listContacts !== 'function') throw aiErr('Contacts are only available in the Offidia Android app.')
      const r = await np.listContacts({ limit: 500 }); const q = str(a.query).trim().toLowerCase(); const lim = Math.max(1, Math.min(50, Math.floor(Number(a.limit)) || 20))
      const all = ((r && r.contacts) || []).filter((c) => !q || String(c.name || '').toLowerCase().includes(q) || (c.phones || []).concat(c.emails || []).some((v) => String(v).toLowerCase().includes(q)))
      return { total: all.length, contacts: all.slice(0, lim).map((c) => ({ name: c.name || '', phones: (c.phones || []).slice(0, 5), emails: (c.emails || []).slice(0, 5) })) }
    },
    done: (r) => tt('Listed contacts · {n}', { n: r.total }),
  },
  {
    name: 'list_call_log', label: tt('List call log'), icon: 'phone',
    description: 'Read recent calls (number, cached name, type, date, duration). Android app only; asks for the call log permission when needed. Read-only.',
    parameters: { type: 'object', properties: { limit: { type: 'integer', description: 'Max calls (default 20, max 50).' } } },
    run: async (a) => {
      const np = aiNativePlugin(); if (!np || typeof np.listCallLog !== 'function') throw aiErr('Call log is only available in the Offidia Android app.')
      const lim = Math.max(1, Math.min(50, Math.floor(Number(a.limit)) || 20)); const r = await np.listCallLog({ limit: lim }); const calls = (r && r.calls) || []
      return { total: calls.length, calls: calls.slice(0, lim) }
    },
    done: (r) => tt('Listed calls · {n}', { n: r.total }),
  },
  {
    name: 'open_dialer', label: tt('Open dialer'), icon: 'phone', write: true,
    description: 'Open the phone dialer with a number filled in (the user still confirms the call). Always asks the user first. Android app only.',
    parameters: { type: 'object', required: ['number'], properties: { number: { type: 'string', description: 'Phone number to prefill.' }, label: { type: 'string', description: 'Optional name shown in the approval card.' } } },
    prep(a) {
      const act = cleanRemindAction({ kind: 'call', value: a.number, label: a.label }); if (!act) throw aiErr('number must be a valid phone number.')
      const np = aiNativePlugin(); if (!np || typeof np.openDialer !== 'function') throw aiErr('The dialer is only available in the Offidia Android app.')
      return { title: tt('Open dialer'), target: act.label ? `${act.label} · ${act.value}` : act.value, note: tt('The call is placed by you in the phone app.'), ask: true,
        apply() { np.openDialer({ number: act.value }).catch(() => {}); return { ok: true, number: act.value } }, done: () => tt('Opened dialer') }
    },
  },
  {
    name: 'open_email', label: tt('Open email'), icon: 'at-sign', write: true,
    description: 'Open the email app composer with recipient (and optional subject/body). Always asks the user first. Android app only.',
    parameters: { type: 'object', required: ['to'], properties: { to: { type: 'string' }, subject: { type: 'string' }, body: { type: 'string' } } },
    prep(a) {
      const act = cleanRemindAction({ kind: 'email', value: a.to }); if (!act) throw aiErr('to must be a valid email address.')
      const np = aiNativePlugin(); if (!np || typeof np.openEmail !== 'function') throw aiErr('Email is only available in the Offidia Android app.')
      return { title: tt('Open email'), target: act.value, note: str(a.subject).slice(0, 120), ask: true,
        apply() { np.openEmail({ to: act.value, subject: str(a.subject).slice(0, 200), body: str(a.body).slice(0, 2000) }).catch(() => {}); return { ok: true, to: act.value } }, done: () => tt('Opened email') }
    },
  },
  {
    name: 'open_app', label: tt('Open app'), icon: 'arrow-up-right', write: true,
    description: 'Open an installed Android app by package name. Always asks the user first. Android app only.',
    parameters: { type: 'object', required: ['pkg'], properties: { pkg: { type: 'string' }, label: { type: 'string' } } },
    prep(a) {
      const pkg = validPkg(a.pkg); if (!pkg) throw aiErr('pkg must be an Android package like com.example.app.')
      const np = aiNativePlugin(); if (!np || typeof np.openApp !== 'function') throw aiErr('Opening apps is only available in the Offidia Android app.')
      return { title: tt('Open app'), target: str(a.label).trim() || pkg, note: pkg, ask: true,
        apply() { np.openApp({ pkg }).catch(() => {}); return { ok: true, pkg } }, done: () => tt('Opened app') }
    },
  },
])
