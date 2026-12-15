// ---- Theme: system / light / dark (Ctrl+Shift+L) ------------------------------------
// CSS is written with @media (prefers-color-scheme: dark) rules. Swap that media condition in the stylesheet at runtime
// to force it on or off (rules of the same form added later follow along). Prefix every condition with screen so
// printing is always light. The setting lives in this browser (localStorage); the file is untouched.
const THEME_KEY = 'offidia:theme'
const THEME_LABEL = { system: tt('System'), light: tt('Light'), dark: tt('Dark') }
const themeRules = [] // [CSSMediaRule, original condition]
const getTheme = () => { const t = lsGet(THEME_KEY, 'system'); return THEME_LABEL[t] ? t : 'system' }
const isDark = () => { const t = getTheme(); return t === 'dark' || (t === 'system' && !!window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches) }
function themedQuery(orig, theme) {
  let q = orig
  if (theme !== 'system') q = q.replace(/\(\s*prefers-color-scheme\s*:\s*(dark|light)\s*\)/gi, (m, v) => (v.toLowerCase() === theme ? '(min-width:0px)' : '(max-width:0px)'))
  return q.split(',').map((s) => { s = s.trim(); return /^(only\s+|not\s+)?(screen|print|all)\b/i.test(s) ? s : 'screen and ' + s }).join(', ')
}
function applyTheme() {
  const theme = getTheme()
  const known = new Set(themeRules.map((x) => x[0]))
  const walk = (rules) => {
    for (const r of rules) {
      if (typeof CSSMediaRule !== 'undefined' && r instanceof CSSMediaRule && !known.has(r) && /prefers-color-scheme/i.test(r.media.mediaText)) themeRules.push([r, r.media.mediaText])
      if (r.cssRules && r.cssRules.length) walk(r.cssRules)
    }
  }
  for (const sheet of Array.from(document.styleSheets)) { try { walk(sheet.cssRules) } catch { /* sheet from another origin */ } }
  for (const [r, orig] of themeRules) { try { r.media.mediaText = themedQuery(orig, theme) } catch { /* leave as-is */ } }
  document.documentElement.dataset.theme = theme === 'system' ? (isDark() ? 'dark' : 'light') : theme
  document.documentElement.dataset.themeMode = theme
  document.documentElement.classList.toggle('dark', document.documentElement.dataset.theme === 'dark')
  document.documentElement.classList.toggle('light', document.documentElement.dataset.theme === 'light')
}
function setTheme(t) {
  lsSet(THEME_KEY, t === 'system' || !THEME_LABEL[t] ? null : t)
  moTurn(applyTheme) // The new theme spreads in a circle from the pressed point (immediately if reduced motion)
}
function toggleTheme() {
  const t = isDark() ? 'light' : 'dark'
  setTheme(t)
  toast(tt('{theme} mode', { theme: THEME_LABEL[t] }), 1400)
}
function openThemeMenu(rect) {
  const cur = getTheme()
  openMenu(rect, [{ section: tt('Theme') }, ...Object.keys(THEME_LABEL).map((t) => ({ label: THEME_LABEL[t] + (t === cur ? '  ✓' : ''), icon: { system: '🖥', light: '☀', dark: '🌙' }[t], action: () => setTheme(t) }))], { keyboard: true })
}
