// ---- Internationalization: UI text language ---------------------------------------------------
// UI strings use English source text as the key: tt('Search') -> dictionary value, else the English source.
// - Placeholders: tt('No property named "{name}"', { name }) — {name} is replaced from vars (unknown names stay).
// - Plurals: if the dictionary value is a { one, other } object, vars.n (else first numeric var) picks via Intl.PluralRules.
// - Context: tt('Title', null, 'heading') -> dictionary key 'heading::Title' when wording differs by place.
// - Inline elements: ttParts('… {kind} …', { kind: h('b', null, …) }) — same dictionary keys.
// - First argument must always be a string literal. node tools/i18n.mjs collects keys from source to find missing translations.
// - Dictionary: I18N[lang] = { English: English }. Only English ships (i18n-en.js). New strings: node tools/i18n.mjs --sync creates slots.
// - Language is stored per browser (localStorage), else the browser language is followed (unknown -> English).
//   Decided once at boot, so top-level tables/constants cannot use tt(). Changing it reopens after saving.
// - Untranslated non-English input matching (patterns, search keywords) keeps // i18n-ignore at end of line.
const UI_LANG_KEY = 'offidia:lang'
const UI_LANGS = { en: 'English' } // English-only: the interface ships in English only
const I18N = {}
const UI_LANG = (() => {
  let saved = null
  try { saved = JSON.parse(localStorage.getItem(UI_LANG_KEY) || 'null') } catch { /* Environment where storage cannot be written */ }
  if (saved && UI_LANGS[saved]) return saved
  // If not chosen (“follow browser setting”), always follow browser language. Same for hosted demo (not overridden by page default language)
  const prefs = (navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language || '']).map((l) => String(l).toLowerCase())
  for (const l of prefs) { const base = l.split('-')[0]; if (UI_LANGS[base]) return base }
  return 'en'
})()
const UI_LOCALE = { ko: 'ko-KR', en: 'en-US', zh: 'zh-CN', ja: 'ja-JP' }[UI_LANG]
document.documentElement.lang = UI_LANG

let uiPlural = null
function tt(src, vars, ctx) {
  const dict = I18N[UI_LANG]
  let s = null
  if (dict) {
    if (ctx && Object.prototype.hasOwnProperty.call(dict, ctx + '::' + src)) s = dict[ctx + '::' + src]
    else if (Object.prototype.hasOwnProperty.call(dict, src)) s = dict[src]
  }
  if (s == null || s === '') s = src
  if (typeof s === 'object') {
    let n = vars && typeof vars.n === 'number' ? vars.n : null
    if (n == null && vars) for (const v of Object.values(vars)) if (typeof v === 'number') { n = v; break }
    if (!uiPlural && typeof Intl !== 'undefined' && Intl.PluralRules) uiPlural = new Intl.PluralRules(UI_LOCALE)
    const cat = n == null ? 'other' : uiPlural ? uiPlural.select(n) : n === 1 ? 'one' : 'other'
    s = s[cat] != null ? s[cat] : s.other != null ? s.other : src
  }
  return vars ? String(s).replace(/\{(\w+)\}/g, (m, k) => (Object.prototype.hasOwnProperty.call(vars, k) && vars[k] != null ? String(vars[k]) : m)) : s
}

/** Insert element mid-translation (position differs by language). Array with value (element · text) at {name} spot in nodes → used as child of h().
 *  ttParts('Type is {kind}', { kind: h('b', null, tt('inner')) }) → ['Type is ', <b>, ''] */
function ttParts(src, nodes, ctx) {
  return String(tt(src, null, ctx)) // i18n-ignore — pass the received source text through unchanged (the caller checks it)
    .split(/(\{\w+\})/).filter((x) => x !== '')
    .map((x) => { const m = /^\{(\w+)\}$/.exec(x); return m && Object.prototype.hasOwnProperty.call(nodes, m[1]) ? nodes[m[1]] : x })
}

// ---- Date · time display: English ----
// Args are calendar numbers (month 1~12). Timezone conversion already done by caller; use its value.
const uiPad2 = (n) => String(n).padStart(2, '0')
const uiDtf = {}
function uiFmt(opts, y, m, d) {
  const key = JSON.stringify(opts)
  if (!uiDtf[key]) uiDtf[key] = new Intl.DateTimeFormat(UI_LOCALE, opts)
  return uiDtf[key].format(new Date(y, m - 1, d || 1, 12))
}
/** December 2026 */
const fmtYM = (y, m) => uiFmt({ year: 'numeric', month: 'long' }, y, m)
/** Dec 25 */
const fmtMD = (m, d) => uiFmt({ month: 'short', day: 'numeric' }, 2000, m, d)
/** Dec 25, 2026 */
const fmtYMD = (y, m, d) => uiFmt({ year: 'numeric', month: 'short', day: 'numeric' }, y, m, d)
/** Dec (short month name) */
const fmtMonth = (m) => uiFmt({ month: 'short' }, 2000, m)
/** 2026 */
const fmtYear = (y) => String(y)
/** 3:00 PM */
const fmtHM = (hh, mm) => `${hh % 12 || 12}:${uiPad2(mm)} ${hh < 12 ? 'AM' : 'PM'}`
/** Weekday name. i: 0(Sun)~6(Sat). form: 'short'(일 · Sun · 周日 · 日) | 'long'(일요일 · Sunday · 星期日 · 日曜日) */
const UI_DOW = {
  en: { short: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], long: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] },
}
const fmtDow = (i, form = 'short') => (UI_DOW[UI_LANG] || UI_DOW.en)[form][((i % 7) + 7) % 7]
/** Text sorting: current language order (numbers naturally) */
const uiCollator = typeof Intl !== 'undefined' && Intl.Collator ? new Intl.Collator(UI_LOCALE, { numeric: true }) : null
const cmpText = (a, b) => (uiCollator ? uiCollator.compare(String(a), String(b)) : String(a).localeCompare(String(b)))

// ---- Starter document ----
// Starter document (src/doc.json) written in English. No per-language demo translation (English-only).

// ---- Changing language: ⋯ menu → Language ----
/** Remember chosen language (null = follow browser setting), then reopen after saving. */
async function setUiLang(lang) {
  const next = lang && UI_LANGS[lang] ? lang : null
  // New document (document menu "New document") is not in this HTML file: reopening returns to this file's document, so ask first if unsaved
  if (S.detached && !F.handle && dirty() && !(await modal({ title: tt('Unsaved new document'),
    body: tt('Changing the language reopens this window with this HTML file’s document. The unsaved new document will be lost. Press Ctrl+S to save it first.'),
    actions: [{ label: tt('Cancel'), value: false }, { label: tt('Change without saving'), value: true, danger: true }] }))) return
  try { if (next) localStorage.setItem(UI_LANG_KEY, JSON.stringify(next)); else localStorage.removeItem(UI_LANG_KEY) } catch { /* Environment where storage cannot be written */ }
  await window.offidiaMobile?.rememberSetting(UI_LANG_KEY, next)
  try {
    endRun()
    if (F.handle && dirty()) await flush()
    if (dirty()) draftPut() // Changes that could not be written to file go to draft: ask to restore on reopen
  } catch { /* Saving after reopen is handled by draft · file watching */ }
  S.reloading = true // Skip leave confirmation (beforeunload): changes already left in file or draft above
  location.reload()
}
function openUiLangMenu(rect) {
  const saved = lsGet(UI_LANG_KEY, null)
  const item = (code, label) => ({ label: label + ((saved || null) === code ? '  ✓' : ''), action: () => { if ((saved || null) !== code) void setUiLang(code) } })
  openMenu(rect, [{ section: tt('Language') + (UI_LANG === 'en' ? '' : ' · Language') },
    item(null, tt('Use browser setting')), ...Object.keys(UI_LANGS).map((c) => item(c, UI_LANGS[c]))], { keyboard: true })
}
