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
  try { saved = JSON.parse(localStorage.getItem(UI_LANG_KEY) || 'null') } catch { /* 저장소를 못 쓰는 환경 */ }
  if (saved && UI_LANGS[saved]) return saved
  // 고르지 않았으면(“브라우저 설정 따르기”) 늘 브라우저 언어를 따른다. 호스팅 데모도 같다(페이지가 정한 기본 언어로 덮지 않는다)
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

/** 번역문 가운데에 요소를 끼운다(언어마다 자리가 다르다). nodes의 {이름} 자리에 그 값(요소 · 글자)이 들어간 배열 → h()의 자식으로 쓴다.
 *  ttParts('Type is {kind}', { kind: h('b', null, tt('inner')) }) → ['Type is ', <b>, ''] */
function ttParts(src, nodes, ctx) {
  return String(tt(src, null, ctx)) // i18n-ignore — 받은 원문(호출한 곳에서 검사된다)을 그대로 넘긴다
    .split(/(\{\w+\})/).filter((x) => x !== '')
    .map((x) => { const m = /^\{(\w+)\}$/.exec(x); return m && Object.prototype.hasOwnProperty.call(nodes, m[1]) ? nodes[m[1]] : x })
}

// ---- 날짜·시간 표기: English ----
// 인자는 달력의 숫자(월은 1~12)다. 시간대 변환은 부르는 쪽이 이미 해 둔 값을 쓴다.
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
/** 요일 이름. i: 0(일)~6(토). form: 'short'(일 · Sun · 周日 · 日) | 'long'(일요일 · Sunday · 星期日 · 日曜日) */
const UI_DOW = {
  en: { short: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], long: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] },
}
const fmtDow = (i, form = 'short') => (UI_DOW[UI_LANG] || UI_DOW.en)[form][((i % 7) + 7) % 7]
/** 글자 정렬: 지금 언어의 순서(숫자는 크기대로) */
const uiCollator = typeof Intl !== 'undefined' && Intl.Collator ? new Intl.Collator(UI_LOCALE, { numeric: true }) : null
const cmpText = (a, b) => (uiCollator ? uiCollator.compare(String(a), String(b)) : String(a).localeCompare(String(b)))

// ---- 시작 문서 ----
// 시작 문서(src/doc.json)는 English로 쓴다. 언어별 데모 번역은 없다(English-only).

// ---- 언어 바꾸기: ⋯ 메뉴 → 언어 ----
/** 고른 언어를 기억하고(null = 브라우저 설정 따르기) 저장을 마친 뒤 다시 연다. */
async function setUiLang(lang) {
  const next = lang && UI_LANGS[lang] ? lang : null
  // 새 문서(문서 메뉴 "새 문서")는 이 HTML 파일에 없다: 다시 열면 이 파일의 문서로 돌아가므로, 저장하지 않았으면 먼저 묻는다
  if (S.detached && !F.handle && dirty() && !(await modal({ title: tt('Unsaved new document'),
    body: tt('Changing the language reopens this window with this HTML file’s document. The unsaved new document will be lost. Press Ctrl+S to save it first.'),
    actions: [{ label: tt('Cancel'), value: false }, { label: tt('Change without saving'), value: true, danger: true }] }))) return
  try { if (next) localStorage.setItem(UI_LANG_KEY, JSON.stringify(next)); else localStorage.removeItem(UI_LANG_KEY) } catch { /* 저장소를 못 쓰는 환경 */ }
  await window.offidiaMobile?.rememberSetting(UI_LANG_KEY, next)
  try {
    endRun()
    if (F.handle && dirty()) await flush()
    if (dirty()) draftPut() // 파일에 못 쓴 변경은 임시본으로: 다시 열면 복구를 묻는다
  } catch { /* 저장은 다시 연 뒤 임시본·파일 감시가 맡는다 */ }
  S.reloading = true // 떠나기 확인(beforeunload)을 건너뛴다: 변경은 위에서 파일이나 임시본에 남겼다
  location.reload()
}
function openUiLangMenu(rect) {
  const saved = lsGet(UI_LANG_KEY, null)
  const item = (code, label) => ({ label: label + ((saved || null) === code ? '  ✓' : ''), action: () => { if ((saved || null) !== code) void setUiLang(code) } })
  openMenu(rect, [{ section: tt('Language') + (UI_LANG === 'en' ? '' : ' · Language') },
    item(null, tt('Use browser setting')), ...Object.keys(UI_LANGS).map((c) => item(c, UI_LANGS[c]))], { keyboard: true })
}
