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
      return { total: all.length, reminders: all.slice(0, limit).map((r) => ({ text: r.text, iso: r.iso, page_id: r.pageId, block_id: r.blockId || undefined, page_title: (pageById(r.pageId) || {}).title || undefined })) }
    },
    done: (r) => tt('Listed reminders · {n}', { n: r.total }),
  },
])
