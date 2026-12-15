// ---- Input helpers: auto-replace (-> to ..., etc.), :emoji: --------------------------------------
// Acts only while typing in text blocks (code blocks, inline code, headings and captions excluded). A replacement can be undone in one step,
// or reverted with Backspace right after. Input during Hangul composition (isComposing) is filtered by onInput first.
const AUTO_TEXT = [['<->', '↔'], ['←>', '↔'], ['->', '→'], ['<-', '←'], ['=>', '⇒'], ['--', '—']]
let lastAuto = null // { el, rev, offset } -- where the last auto-replacement happened
let emojiCtx = null // { el, id, start, miss, open, keep } -- typing an emoji name after ':'
function inputAssist(e, el, b, rich = isRich(b.type)) {
  if (e.inputType !== 'insertText' || !e.data || !rich) return false
  const sel = getSelection(), node = sel.focusNode
  if (!sel.isCollapsed || !node || node.nodeType !== 3 || !el.contains(node) || node.parentElement.closest('code,[data-tex]')) return false
  if ((node.data.slice(0, sel.focusOffset).match(/\$\$/g) || []).length % 2) return false // Never replace inside an unclosed $$...$$ (while typing a formula)
  const ch = e.data.slice(-1)
  if (ch === '>' || ch === '-') return autoText(el, b, node, sel.focusOffset)
  if (ch === ':') return emojiColon(el, b, node, sel.focusOffset)
  return false
}
/** Replace the len characters before the caret with to. The pre-replacement state becomes an undo point. */
function replaceTyped(el, node, off, len, to) {
  domEdit(el, () => {
    node.replaceData(off - len, len, to)
    const c = document.createRange()
    c.setStart(node, off - len + to.length)
    c.collapse(true)
    const sel = getSelection()
    sel.removeAllRanges()
    sel.addRange(c)
  })
  lastAuto = { el, rev: S.rev, offset: caretOffset(el) }
}
function autoText(el, b, node, off) {
  const before = node.data.slice(0, off)
  for (const [from, to] of AUTO_TEXT) {
    if (!before.endsWith(from)) continue
    // A leading '--' at a paragraph start may become '---' (a divider), so leave it. The following '>' is untouched too.
    if (b.type === 'p' && (el.textContent === '--' || el.textContent === '-->')) return false
    replaceTyped(el, node, off, from.length, to)
    return true
  }
  return false
}
/** Backspace right after an auto-replacement: restore the originally typed text. */
function undoAutoText(el) {
  const a = lastAuto
  if (!a) return false
  lastAuto = null
  if (a.rev !== S.rev || a.el !== el || !getSelection().isCollapsed || caretOffset(el) !== a.offset) return false
  undo()
  return true
}
// English short names written as ':name:', added to EMOJI_DATA keywords, so they are also found by the icon picker's search.
const EMOJI_SHORT = 'smile:😄 smiley:😃 grinning:😀 grin:😁 laughing:😆 sweat_smile:😅 rofl:🤣 joy:😂 upside_down:🙃 wink:😉 blush:😊 innocent:😇 heart_eyes:😍 star_struck:🤩 ' +
  'kissing_heart:😘 yum:😋 stuck_out_tongue:😛 thinking:🤔 neutral_face:😐 smirk:😏 unamused:😒 roll_eyes:🙄 relieved:😌 sleeping:😴 sunglasses:😎 nerd:🤓 confused:😕 worried:😟 ' +
  'cry:😢 sob:😭 scream:😱 angry:😠 rage:😡 skull:💀 poop:💩 clown:🤡 ghost:👻 alien:👽 robot:🤖 wave:👋 ok_hand:👌 v:✌️ +1:👍 thumbsup:👍 -1:👎 thumbsdown:👎 clap:👏 pray:🙏 muscle:💪 ' +
  'eyes:👀 heart:❤️ Heart:❤️ broken_heart:💔 fire:🔥 sparkles:✨ star:⭐ zap:⚡ boom:💥 tada:🎉 100:💯 rocket:🚀 bulb:💡 memo:📝 book:📖 pushpin:📌 paperclip:📎 link:🔗 lock:🔒 key:🔑 bell:🔔 ' + // i18n-ignore — short names the input understands
  'calendar:📅 hourglass:⌛ mag:🔍 bug:🐛 warning:⚠️ x:❌ white_check_mark:✅ check:✅ question:❓ exclamation:❗ sunny:☀️ moon:🌙 cloud:☁️ rainbow:🌈 umbrella:☔ snowflake:❄️ ' +
  'coffee:☕ beer:🍺 pizza:🍕 cake:🎂 apple:🍎 dog:🐶 cat:🐱 gift:🎁 trophy:🏆 moneybag:💰 point_right:👉 point_left:👈 point_up:👆 point_down:👇 kr:🇰🇷 us:🇺🇸 jp:🇯🇵'
let emojiShort = null // Map(short name -> EMOJI_DATA entry). Made once on first use (at boot).
function emojiShortNames() {
  if (emojiShort) return emojiShort
  emojiShort = new Map()
  const bare = (s) => s.replace(/️/g, '')
  const byE = new Map(EMOJI_DATA.map((e) => [bare(e[0]), e]))
  for (const pair of EMOJI_SHORT.split(' ')) {
    const i = pair.lastIndexOf(':'), name = pair.slice(0, i), e = byE.get(bare(pair.slice(i + 1)))
    if (!e) continue
    emojiShort.set(name, e)
    if (!` ${e[1]} `.includes(` ${name} `)) e[1] += ' ' + name
  }
  return emojiShort
}
/** One dictionary entry exactly matching ':name:'. Short names first; also accepts a single keyword word (joined with underscores like heart_eyes). null when absent. */
function emojiByName(name) {
  name = str(name).trim().toLowerCase()
  if (!name) return null
  const hit = emojiShortNames().get(name)
  if (hit) return hit
  if (name.length < 2) return null
  const key = ` ${name.replace(/_/g, ' ')} `
  // Entries starting with that word come first (heart -> 'heart ...' before a red-heart entry), then the first entry containing the word. Two-letter names avoid clashing with country codes (flags)
  const pool = EMOJI_DATA.filter((e) => (name.length > 2 || e[2] !== 'flags') && ` ${e[1]} `.includes(key))
  return pool.find((e) => ` ${e[1]} `.startsWith(key)) || pool[0] || null
}
/** Candidate list: searchEmoji results ordered exact word > prefix > the rest. [{ e, name }] */
function emojiSuggest(q, limit = 8) {
  q = str(q).trim().toLowerCase().replace(/_/g, ' ')
  if (!q) return []
  const short = emojiShortNames(), qs = q.replace(/ /g, '_')
  const rank = (e) => { let s = 1; for (const w of e[1].split(' ')) s = Math.max(s, w === q || w === qs ? 4 : w.startsWith(q) || w.startsWith(qs) ? (short.get(w) === e ? 3 : 2) : 1); return s }
  const found = searchEmoji(q).map((e, i) => [rank(e), i, e]).sort((a, b) => b[0] - a[0] || a[1] - b[1]).slice(0, limit)
  // Display name: the word that makes exactly this emoji when typed as ':name:' (words starting with the typed text first)
  const nameOf = (e) => { const ws = e[1].split(' ').filter((w) => emojiByName(w) === e); return ws.find((w) => w.startsWith(qs)) || ws.find((w) => /^[\w+-]+$/.test(w)) || ws[0] || '' }
  return found.map(([, , e]) => ({ e, name: nameOf(e) }))
}
function cancelEmoji() {
  const ctx = emojiCtx
  emojiCtx = null
  if (ctx && ctx.open) closeMenu()
}
/** On typing ':': when ':name:' completes, replace with the emoji; otherwise start candidate search (at line start or after whitespace). */
function emojiColon(el, b, node, off) {
  cancelEmoji()
  const m = node.data.slice(0, off).match(/(?:^|\s):([^\s:]{1,30}):$/)
  if (m) {
    const hit = emojiByName(m[1])
    if (hit) { replaceTyped(el, node, off, m[1].length + 2, hit[0]); return true }
  }
  const o = caretOffset(el), text = el.textContent
  if (o === 1 || /\s/.test(text[o - 2] || '')) emojiCtx = { el, id: b.id, start: o - 1, miss: 0, open: false, keep: false }
  return false
}
/** Fix the candidate menu. true while the menu is up (other input handling skipped). composingNow: during Hangul composition, not finding candidates does not count. */
function updateEmojiMenu(composingNow = false) {
  const ctx = emojiCtx
  if (!ctx || !document.contains(ctx.el)) { cancelEmoji(); return false }
  const off = caretOffset(ctx.el), text = ctx.el.textContent
  if (off <= ctx.start || text[ctx.start] !== ':') { cancelEmoji(); return false }
  const q = text.slice(ctx.start + 1, off)
  if (q.length > 24 || /[\s:]/.test(q)) { cancelEmoji(); return false }
  // English needs two letters (':s' alone opens nothing); Hangul needs one
  const found = q.length > 1 || /[^\x00-\x7f]/.test(q) ? emojiSuggest(q) : []
  if (!found.length) {
    if (q.length > 1 && !composingNow && ++ctx.miss > 1) { cancelEmoji(); return false }
    if (ctx.open) { ctx.keep = true; closeMenu(); ctx.keep = false }
    return false
  }
  ctx.miss = 0
  const items = [{ section: tt('Emoji') }, ...found.map(({ e, name }) => ({ label: name ? `:${name}:` : emojiWords(e)[0], icon: e[0], hint: emojiWords(e).filter((w) => w !== name).slice(0, 3).join(' · ') || null, action: () => pickEmoji(ctx, e[0]) }))]
  if (ctx.open) fillMenu(items)
  else {
    openMenu(caretRect() || ctx.el.getBoundingClientRect(), items, { keyboard: true, onClose: () => { ctx.open = false; if (!ctx.keep && emojiCtx === ctx) emojiCtx = null } })
    ctx.open = true
  }
  return true
}
function pickEmoji(ctx, em) {
  const el = ctx.el
  if (!blockById(ctx.id) || !document.contains(el) || pageLocked()) return
  const end = Math.max(caretOffset(el), ctx.start + 1)
  domEdit(el, () => {
    const r = rangeOf(el, ctx.start, end)
    r.deleteContents()
    const t = document.createTextNode(em)
    r.insertNode(t)
    const c = document.createRange()
    c.setStart(t, t.length)
    c.collapse(true)
    getSelection().removeAllRanges()
    getSelection().addRange(c)
  })
}

