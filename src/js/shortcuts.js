// ---- Shortcuts: global dispatch and help ---------------------------------------------------
// Distinguish by physical key (e.code): numbers/symbols pressed with Shift, and the same key is caught even in Korean input state.
const TURN_KEYS_SHIFT = { ...TURN_KEYS, 9: 'page' } // Ctrl+Shift+digit (Notion on Windows)
function shortcutLabel(text) {
  if (window.Capacitor?.getPlatform?.() === 'android' || /Android|iPhone|iPad/i.test(navigator.userAgent) || matchMedia('(hover: none)').matches) return '' // Touch has no keyboard shortcuts to hint at
  const platform = navigator.userAgentData?.platform || navigator.platform || ''
  return typeof text === 'string' && /Mac|iPhone|iPad/i.test(platform)
    ? text.replace(/Ctrl\+/g, '⌘').replace(/Alt\+/g, '⌥').replace(/Shift\+/g, '⇧')
    : text
}
function globalShortcut(e) {
  if (!(e.ctrlKey || e.metaKey)) return false
  const c = e.code, plain = !e.altKey && !e.shiftKey, shift = e.shiftKey && !e.altKey, alt = e.altKey && !e.shiftKey
  const composing = e.isComposing || e.keyCode === 229
  const hit = (fn, leave) => {
    e.preventDefault()
    // Commit any composing Korean text first (if the page re-renders, composing text gets garbled)
    if (leave && composing && document.activeElement && document.activeElement !== document.body) document.activeElement.blur()
    fn()
    return true
  }
  if (plain && (c === 'BracketLeft' || c === 'BracketRight')) return hit(() => navStep(c === 'BracketLeft' ? -1 : 1), true)
  if (shift && c === 'KeyU') return hit(goParent, true)
  if ((shift || alt) && c === 'KeyL') return hit(toggleTheme) // Ctrl+Alt+L: when Edge takes Ctrl+Shift+L (paste and search)
  if (shift && c === 'Slash') return hit(openShortcutHelp, true)
  if (alt && c === 'KeyT') return hit(toggleAllToggles, true)
  if (alt && X_SHORTCUT[c]) return hit(X_SHORTCUT[c], true) // Version history · Save version now
  if (plain && c === 'KeyJ') return hit(aiChatToggle, true) // AI chat (same key as Notion)
  if (S.mode !== 'edit' || composing || pageLocked()) return false
  if (plain && (c === 'Slash' || e.key === '/')) return hit(openBlockCmd)
  if (shift && /^Digit\d$/.test(c)) {
    const tg = shortcutTarget(), t = TURN_KEYS_SHIFT[c.slice(5)]
    if (!tg || !t) return false
    return hit(() => {
      if (t === 'page') turnIntoPage(tg.ids)
      else { turnInto(tg.ids, t, { focusText: !!tg.caret }); if (!tg.caret) focusSink() }
    })
  }
  return false
}
const SHORTCUTS = [
  [tt('Navigation · View'), [
    [tt('Search notes'), tt('Ctrl+P · Ctrl+K (when no text is selected)')], [tt('Back / Forward'), 'Ctrl+[ / Ctrl+]'], [tt('Go to parent note'), 'Ctrl+Shift+U'],
    [tt('Open/close sidebar'), 'Ctrl+\\'], [tt('Toggle dark mode'), 'Ctrl+Shift+L · Ctrl+Alt+L'], [tt('Expand/collapse all toggles'), 'Ctrl+Alt+T'],
    [tt('Save now'), 'Ctrl+S'], [tt('Keyboard shortcuts'), 'Ctrl+Shift+/'],
    [tt('Version history'), 'Ctrl+Alt+H'], [tt('Save version now'), 'Ctrl+Alt+S'], [tt('Open/close AI chat'), 'Ctrl+J'],
  ]],
  [tt('Block', null, 'keys'), [
    [tt('Filter block commands (turn into · color · delete…)'), 'Ctrl+/'], [tt('Slash commands'), '/'], [tt('Link to note'), tt('[[ or @')],
    [tt('Change color'), tt('/red · /blue background · /default')], [tt('Date · Reminder'), tt('@today · @tomorrow · @2026-12-25')], [tt('Emoji'), tt(': + name (e.g. :smile:)')],
    [tt('Turn into text'), 'Ctrl+Shift+0 · Ctrl+Alt+0'], [tt('Heading 1 · 2 · 3'), 'Ctrl+Shift+1~3 · Ctrl+Alt+1~3'], [tt('To-do'), 'Ctrl+Shift+4 · Ctrl+Alt+4'],
    [tt('Bulleted list'), 'Ctrl+Shift+5 · Ctrl+Alt+5'], [tt('Numbered list'), 'Ctrl+Shift+6 · Ctrl+Alt+6'], [tt('Toggle'), 'Ctrl+Shift+7 · Ctrl+Alt+7'],
    [tt('Code'), 'Ctrl+Shift+8 · Ctrl+Alt+8'], [tt('Turn into sub-note'), 'Ctrl+Shift+9'],
    [tt('Indent / Outdent'), 'Tab / Shift+Tab'], [tt('Move block up/down'), 'Ctrl+Shift+↑ / ↓'], [tt('Duplicate block'), 'Ctrl+D'], [tt('Comment'), 'Ctrl+Shift+M'],
    [tt('Check to-do · Expand toggle (list/heading)'), 'Ctrl+Enter'], [tt('Select current block'), 'Esc'], [tt('Extend selection up/down'), 'Shift+↑ / ↓'], [tt('Select all blocks'), tt('Ctrl+A twice')],
    [tt('Table: next cell / previous cell · cell below'), 'Tab / Shift+Tab · Enter'],
  ]],
  [tt('Database'), [
    [tt('Select row / Select range'), tt('Ctrl+click / Shift+click')], [tt('Delete selected rows'), 'Delete'], [tt('Deselect rows · Close open panel'), 'Esc'],
    [tt('Previous / next row in panel'), 'Ctrl+Shift+K / Ctrl+Shift+J'],
  ]],
  [tt('Text', null, 'keys'), [
    [tt('Bold · Italic · Underline'), 'Ctrl+B · Ctrl+I · Ctrl+U'], [tt('Strikethrough'), 'Ctrl+Shift+S · Ctrl+Shift+X'], [tt('Code'), 'Ctrl+E'], [tt('Highlight'), 'Ctrl+Shift+H'], [tt('Link'), 'Ctrl+K'],
    [tt('Equation (turn selected text into TeX · edit equation)'), tt('Ctrl+Shift+E · $$TeX$$')],
    [tt('Undo / Redo'), 'Ctrl+Z / Ctrl+Shift+Z · Ctrl+Y'],
    [tt('Auto-replace (→ ← ↔ ⇒ —)'), '->  <-  <->  =>  --'], [tt('Undo auto-replace'), tt('Backspace right after, or Ctrl+Z')],
  ]],
]
function openShortcutHelp() {
  if ($('.modal-back')) return
  closePop()
  const mobile = window.offidiaMobile || /Android|iPhone|iPad/i.test(navigator.userAgent)
  const windows = /Win/i.test(navigator.userAgentData?.platform || navigator.platform || '')
  modal({ title: tt('Keyboard shortcuts'), body: h('div', { class: 'keys' },
    mobile && h('p', { class: 'keys-note' }, tt('Use the sidebar to search and the top bar to enter edit mode. Modifier shortcuts below use an external keyboard. Type / commands and @ mentions with the on-screen keyboard.')),
    SHORTCUTS.flatMap(([name, rows]) => [h('h3', null, name),
      ...rows.map(([what, keys]) => h('div', { class: 'kr' }, h('span', null, what), h('span', null, shortcutLabel(keys))))]),
    windows && h('p', { class: 'keys-note' }, tt('If the Windows IME takes Ctrl+Shift+0, or Edge takes Ctrl+Shift+L · Ctrl+Shift+S, use the alternative keys listed alongside them (Ctrl+Alt+0 · Ctrl+Alt+L · Ctrl+Shift+X).'))),
  actions: [{ label: tt('Close'), value: true, primary: true }] })
}
/** Items added to the ⋯ menu: favorites (page group) / theme, shortcuts, language, AI provider (settings group). */
function moreMenuFav() {
  const p = curPage()
  return S.mode === 'edit' && p ? { label: isFav(p) ? tt('Remove from favorites') : tt('Add to favorites'), icon: isFav(p) ? '★' : '☆', action: () => toggleFav(p.id) } : null
}
function moreMenuExtra(anchor) {
  const rect = anchor.getBoundingClientRect()
  return [
    { label: tt('Theme'), icon: isDark() ? '🌙' : '☀', hint: THEME_LABEL[getTheme()] + ' · Ctrl+Shift+L', action: () => openThemeMenu(rect) },
    { label: tt('Keyboard shortcuts'), icon: '⌨', hint: 'Ctrl+Shift+/', action: openShortcutHelp },
    { label: tt('Language') + (UI_LANG === 'en' ? '' : ' · Language'), icon: 'languages', hint: UI_LANGS[UI_LANG], action: () => openUiLangMenu(rect) },
    { label: tt('Date format'), icon: 'calendar', hint: uiRegionSample(UI_LOCALE), action: () => openUiRegionMenu(rect) },
    { label: tt('AI provider'), icon: 'key-round', hint: aiStatusHint(), action: openAiSettings },
    updMenuItem(), // Check for updates / Update to the new version…
  ].filter(Boolean)
}

