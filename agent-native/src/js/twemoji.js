// ---- Emoji images (Twemoji) ----------------------------------------------------------
// Emoji icons (pages, callouts, pickers, mentions, menus, tab icons) are drawn with Twemoji images instead of OS fonts, so they look the same on every OS
// The images are compressed in twemoji-data.js (tools/twemoji.mjs) and decompressed once on first use (DecompressionStream).
//  - emojiNode(s)  If s is an emoji in the pack, <img class="emo" alt="Emoji">, otherwise s unchanged.
//                  While decompressing, place a placeholder (.emo-wait, invisible), then swap in the image once done (upgradeEmoji).
//  - emojiSrc(s)   The data: URL of the emoji image. '' if not in the pack or not yet decompressed
//  - lazyEmoji(root)  emojiNode for places with many cells (pickers): only cells scrolled into view become images
// Emoji not in the pack, browsers that cannot decompress, and emoji in body text are drawn as literal characters (OS font).
// Because data: URLs are used, images mixed into saved text never point outside the file (mention image attributes are stripped by sanitization).
const EMOJI_SET = new Set(EMOJI_KEYS.split(/\s+/).filter(Boolean))
/** Emoji → pack key (code points in hex joined by '-', FE0F omitted). Same rule as tools/twemoji.mjs */
const emojiKey = (s) => [...s.replace(/️/g, '')].map((c) => c.codePointAt(0).toString(16)).join('-')
const emojiArt = { svg: null, url: new Map(), state: 'idle' } // state: idle → loading → ready | off
/** Key of an emoji in the pack (or '') */
function emojiHit(s) {
  if (typeof s !== 'string' || !s || s.length > 40) return ''
  const k = emojiKey(s.trim())
  return EMOJI_SET.has(k) ? k : ''
}
function loadEmojiArt() {
  if (emojiArt.state !== 'idle') return
  if (typeof DecompressionStream !== 'function' || typeof atob !== 'function') { emojiArt.state = 'off'; return }
  emojiArt.state = 'loading'
  document.documentElement.classList.add('emo-loading')
  ;(async () => {
    const b64 = atob(EMOJI_PACK) // atob skips newlines
    const bin = new Uint8Array(b64.length)
    for (let i = 0; i < b64.length; i++) bin[i] = b64.charCodeAt(i)
    const parts = new TextDecoder().decode(await pipeBytes(bin, new DecompressionStream('deflate-raw'))).split('\n')
    if (parts.length !== EMOJI_SET.size) throw new Error(`images ${parts.length}, keys ${EMOJI_SET.size}`) // i18n-ignore — for developers (console only)
    let i = 0
    emojiArt.svg = new Map()
    for (const k of EMOJI_SET) emojiArt.svg.set(k, parts[i++])
    emojiArt.state = 'ready'
  })().catch((e) => {
    emojiArt.state = 'off'
    console.warn('offidia: could not decompress emoji images; drawing with font instead', e)
  }).finally(() => {
    document.documentElement.classList.remove('emo-loading')
    upgradeEmoji()
  })
}
function emojiSrc(s) {
  const k = emojiHit(s)
  if (!k) return ''
  if (emojiArt.state !== 'ready') { loadEmojiArt(); return '' }
  let u = emojiArt.url.get(k)
  if (!u) {
    u = 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="${SVG_NS}" viewBox="0 0 36 36">${emojiArt.svg.get(k)}</svg>`)
    emojiArt.url.set(k, u)
  }
  return u
}
function emojiNode(s) {
  const src = emojiSrc(s)
  if (src) return h('img', { class: 'emo', src, alt: s, draggable: 'false' })
  if (emojiArt.state === 'loading' && emojiHit(s)) return h('span', { class: 'emo-wait', dataset: { emo: s } }, s)
  return s
}
/** emojiNode for places with many cells (emoji picker): swap in the image when it becomes visible inside root.
 *  Inserting over a thousand SVG images at once makes the window open late, reading the document per image. Before that, a text placeholder (.emo-wait) */
function lazyEmoji(root) {
  if (typeof IntersectionObserver !== 'function') return emojiNode
  const io = new IntersectionObserver((ents) => {
    for (const en of ents) {
      if (!en.isIntersecting) continue
      io.unobserve(en.target)
      if (en.target.isConnected && en.target.classList.contains('emo-wait')) en.target.replaceWith(emojiNode(en.target.dataset.emo))
    }
  }, { root, rootMargin: '200px 0px' })
  return (s) => {
    if (emojiArt.state !== 'ready' || !emojiHit(s)) return emojiNode(s)
    const el = h('span', { class: 'emo-wait', dataset: { emo: s } }, s)
    io.observe(el)
    return el
  }
}
/** After decompression finishes (or fails): placeholders become images (or text), and mention/tab icons are redone too */
function upgradeEmoji() {
  for (const el of document.querySelectorAll('.emo-wait')) el.replaceWith(emojiNode(el.dataset.emo))
  if (emojiArt.state !== 'ready') return
  for (const a of document.querySelectorAll('a.mention[data-icon]:not(.img-icon)')) mentionEmoji(a, a.dataset.icon)
  if (S.doc) updateFavicon(pageById(S.pageId))
}
/** Mention leading icon as an emoji image (::before background). false if there is no image */
function mentionEmoji(a, s) {
  const src = emojiSrc(s)
  if (!src) return false
  a.classList.add('img-icon', 'emo-icon')
  a.style.setProperty('--mi', `url("${src}")`)
  return true
}
