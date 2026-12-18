// ---- Sanitizing: inline formatting only ------------------------------------------------
const INERT = document.implementation.createHTMLDocument('')
// Colors: names only: text color 'red', background 'red_bg'. Block (b.color) and inline <span data-color> share names.
const COLOR_NAMES = ['gray', 'brown', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'red']
function validColor(c) {
  c = str(c)
  return COLOR_NAMES.includes(c.endsWith('_bg') ? c.slice(0, -3) : c) ? c : null
}
const INLINE_OK = new Set(['B', 'I', 'U', 'S', 'CODE', 'A', 'MARK', 'BR', 'SPAN'])
const RENAME = { STRONG: 'B', EM: 'I', STRIKE: 'S', DEL: 'S', INS: 'U' }
const DROP = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'TEMPLATE', 'NOSCRIPT', 'META', 'LINK', 'TITLE', 'HEAD',
  'SVG', 'MATH', 'CANVAS', 'VIDEO', 'AUDIO', 'IMG', 'PICTURE', 'INPUT', 'TEXTAREA', 'SELECT', 'BUTTON', 'FORM'])
const URL_CTL = /[\u0000-\u0020\u007f]+/g // Hidden chars browsers strip while parsing a URL (tab inside a scheme, leading C0 controls)
function schemeOf(v) { // Scheme of the cleaned probe; callers return the ORIGINAL v, never this probe (except bare domains)
  const m = /^([a-z][a-z0-9+.-]*):/i.exec(str(v).replace(URL_CTL, ''))
  return m ? m[1].toLowerCase() : ''
}
function safeHref(v) {
  v = str(v).trim()
  if (!v) return null
  const s = schemeOf(v)
  if (s) return ['http', 'https', 'mailto', 'tel'].includes(s) ? v : null // Block javascript:, data:, vbscript: …
  const probe = v.replace(URL_CTL, '')
  if (probe.startsWith('#')) return v
  const domSrc = v.includes(' ') ? v : probe // A space means a file name with a space (relative path stays relative); only control-char-obfuscated bare domains use the probe
  if (/^[\w-]+(\.[\w-]+)+(\/|$)/i.test(domSrc)) return 'https://' + domSrc // example.com/…
  return v // Relative path
}
function safeSrc(v) {
  v = str(v).trim()
  if (!v) return ''
  const s = schemeOf(v)
  if (!s) return v // Relative path (image beside HTML file)
  if (s === 'asset' || s === 'http' || s === 'https') return v
  if (s === 'data') return /^data:image\//i.test(v.replace(URL_CTL, '')) ? v : ''
  return ''
}
function cleanTree(node) {
  for (const child of Array.from(node.childNodes)) {
    if (child.nodeType === 3) continue
    if (child.nodeType !== 1) { child.remove(); continue }
    if (DROP.has(child.tagName)) { child.remove(); continue }
    if (child.tagName === 'SPAN' && child.hasAttribute('data-tex')) {
      // Inline equation: keep TeX source only (screen MathML rebuilt when drawing — decorateMath)
      const tex = child.getAttribute('data-tex').trim()
      if (!tex) { child.remove(); continue }
      const el = INERT.createElement('span')
      el.setAttribute('data-tex', tex)
      el.textContent = tex
      child.replaceWith(el)
      continue
    }
    cleanTree(child)
    const tag = RENAME[child.tagName] || child.tagName
    if (tag === 'TIME') { const t = cleanDateChip(child); if (t) child.replaceWith(t); else child.replaceWith(...child.childNodes); continue } // Date mention
    if (tag === 'SPAN' && child.hasAttribute('data-person')) { const t = cleanPersonChip(child); if (t) { child.replaceWith(t); continue } } // Person mention
    const href = tag === 'A' ? safeHref(child.getAttribute('href')) : null
    const color = tag === 'SPAN' ? validColor(child.getAttribute('data-color')) : null
    const page = href && href.startsWith('#p/') && child.getAttribute('data-page') === href.slice(3) ? href.slice(3) : null
    const blink = href && !page ? blockLinkAttrs(child, href) : null // Block-link mention
    const cmark = tag === 'SPAN' ? commentMark(child) : null // Comment anchor on part of text
    if (!INLINE_OK.has(tag) || (tag === 'A' && !href) || (tag === 'SPAN' && !color && !cmark)) { child.replaceWith(...child.childNodes); continue }
    // Discard empty shells like <b></b> left when splitting blocks
    if (tag !== 'BR' && !child.textContent && !child.querySelector('br')) { child.remove(); continue }
    const el = INERT.createElement(tag)
    if (href) el.setAttribute('href', href)
    if (color) el.setAttribute('data-color', color)
    if (page) el.setAttribute('data-page', page)
    if (blink) { el.setAttribute('data-page', blink.page); el.setAttribute('data-block', blink.block) }
    if (cmark) { el.setAttribute('data-comment', cmark); if (child.hasAttribute('data-resolved')) el.setAttribute('data-resolved', '') }
    el.append(...child.childNodes)
    child.replaceWith(el)
  }
}
function sanitizeInline(html) {
  html = str(html).replace(/​/g, '')
  if (!/[<&]/.test(html)) return html
  const root = INERT.createElement('div')
  root.innerHTML = html
  cleanTree(root)
  const out = root.innerHTML
  return out === '<br>' ? '' : out
}
function htmlToText(html) {
  const d = INERT.createElement('div')
  d.innerHTML = str(html).replace(/<br\s*\/?>/gi, '\n')
  return d.textContent || ''
}

