// ---- HTML → blocks (Notion, Google Docs, web pages) ------------------------------------
const BLOCK_TAGS = new Set(['ADDRESS', 'ARTICLE', 'ASIDE', 'BLOCKQUOTE', 'CAPTION', 'CENTER', 'DD', 'DETAILS', 'DIALOG', 'DIV', 'DL', 'DT',
  'FIELDSET', 'FIGCAPTION', 'FIGURE', 'FOOTER', 'FORM', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'HEADER', 'HGROUP', 'HR', 'IMG', 'LI', 'MAIN',
  'NAV', 'OL', 'P', 'PICTURE', 'PRE', 'SECTION', 'SUMMARY', 'TABLE', 'TBODY', 'TD', 'TFOOT', 'TH', 'THEAD', 'TR', 'UL'])
const BLOCK_SEL = Array.from(BLOCK_TAGS).join(',').toLowerCase()
const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'TEMPLATE', 'NOSCRIPT', 'META', 'LINK', 'TITLE', 'HEAD', 'IFRAME', 'OBJECT', 'EMBED',
  'SVG', 'MATH', 'CANVAS', 'VIDEO', 'AUDIO', 'BUTTON', 'SELECT', 'TEXTAREA', 'INPUT', 'COLGROUP'])
const LANG_ALIAS = { js: 'javascript', jsx: 'javascript', ts: 'typescript', tsx: 'typescript', py: 'python', sh: 'bash', shell: 'bash', zsh: 'bash',
  'c++': 'cpp', 'c#': 'csharp', cs: 'csharp', yml: 'yaml', md: 'markdown', ps1: 'powershell', plain: '', plaintext: '', text: '', 'plain text': '' }
const isBlockEl = (n) => n.nodeType === 1 && BLOCK_TAGS.has(n.tagName)
const hasBlockInside = (n) => n.nodeType === 1 && !!n.querySelector(BLOCK_SEL)
const classOf = (el) => (typeof el.className === 'string' ? el.className : '')
// Only colors near Notion palette (light/dark theme) become names. Other colors (black text etc.) discarded.
const PALETTE = {
  t: { gray: ['#787774', '#9b9b9b'], brown: ['#9f6b53', '#ba856f'], orange: ['#d9730d', '#c77d48'], yellow: ['#cb912f', '#ca9849'], green: ['#448361', '#529e72'],
    blue: ['#337ea9', '#5e87c9'], purple: ['#9065b0', '#9d68d3'], pink: ['#c14c8a', '#d15796'], red: ['#d44c47', '#df5452'] },
  b: { gray: ['#f1f1ef', '#2f2f2f'], brown: ['#f4eeee', '#4a3228'], orange: ['#fbecdd', '#5c3b23'], yellow: ['#fbf3db', '#564328'], green: ['#edf3ec', '#243d30'],
    blue: ['#e7f3f8', '#143a4e'], purple: ['#f6f3f9', '#3c2d49'], pink: ['#faf1f5', '#4e2c3c'], red: ['#fdebec', '#522e2a'] },
}
function rgbOf(v) {
  v = v.trim().toLowerCase()
  let m = v.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/)
  if (m) { const x = m[1].length === 3 ? m[1].replace(/./g, '$&$&') : m[1]; return [0, 2, 4].map((i) => parseInt(x.slice(i, i + 2), 16)) }
  m = v.match(/^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)(?:[\s,/]+([\d.]+)(%?))?\s*\)$/)
  if (!m || (m[4] !== undefined && parseFloat(m[4]) === 0)) return null
  return [+m[1], +m[2], +m[3]]
}
function nearestColor(v, kind) {
  const c = rgbOf(v)
  if (!c) return null
  let best = null, dist = 40
  for (const [name, list] of Object.entries(PALETTE[kind])) for (const hex of list) {
    const d = Math.hypot(...rgbOf(hex).map((x, i) => x - c[i]))
    if (d < dist) { dist = d; best = name }
  }
  return best && (kind === 'b' ? best + '_bg' : best)
}
function colorOf(el) {
  const m = classOf(el).match(/(?:highlight|block-color|color|text)-(gray|grey|brown|orange|yellow|green|blue|purple|pink|red)(_background|-background|_bg)?\b/i)
  if (m) return (m[1].toLowerCase() === 'grey' ? 'gray' : m[1].toLowerCase()) + (m[2] ? '_bg' : '')
  const st = el.getAttribute('style') || ''
  const bg = st.match(/background(?:-color)?\s*:\s*([^;]+)/i), fg = st.match(/(?:^|[;\s])color\s*:\s*([^;]+)/i)
  return (bg && nearestColor(bg[1], 'b')) || (fg && nearestColor(fg[1], 't')) || null
}
/** Inline nodes → HTML with only allowed formatting. Also reads places giving formatting via style instead of tags (Google Docs). */
function inlineHtmlOf(nodes, pre = false) {
  let s = ''
  for (const n of nodes) {
    if (n.nodeType === 3) { s += escapeHtml(pre ? n.data : n.data.replace(/[\t\n\r\f ]+/g, ' ')).replace(/\n/g, '<br>'); continue }
    const tex = n.nodeType === 1 ? texOfNode(n) : ''
    if (tex) { s += `<span data-tex="${escapeHtml(tex)}">${escapeHtml(tex)}</span>`; continue } // Math (MathML · KaTeX TeX annotation)
    if (n.nodeType !== 1 || SKIP_TAGS.has(n.tagName)) continue
    const tag = n.tagName
    if (tag === 'BR') { s += '<br>'; continue }
    if (tag === 'TIME' && n.hasAttribute('data-date')) { s += `<time data-date="${escapeHtml(n.getAttribute('data-date'))}"${n.hasAttribute('data-remind') ? ` data-remind="${escapeHtml(n.getAttribute('data-remind'))}"` : ''}>${escapeHtml(n.textContent)}</time>`; continue } // Date chip (sanitizer validates value)
    if (tag === 'IMG') { const alt = (n.getAttribute('alt') || '').trim(); if (alt && [...alt].length <= 2) s += escapeHtml(alt); continue } // Picture emoji
    const st = n.getAttribute('style') || ''
    let inner = inlineHtmlOf(n.childNodes, pre || /white-space\s*:\s*pre/i.test(st))
    if (!inner) continue
    let b = tag === 'B' || tag === 'STRONG'
    const fw = st.match(/font-weight\s*:\s*([a-z0-9]+)/i)
    if (fw) b = /^(bold|bolder|[6-9]00)$/i.test(fw[1]) // <b style="font-weight:normal"> (Google Docs outer shell)
    const color = colorOf(n)
    const href = tag === 'A' ? safeHref(n.getAttribute('href')) : null
    if (/^(CODE|KBD|SAMP|TT)$/.test(tag)) inner = `<code>${inner}</code>`
    if (/^(S|DEL|STRIKE)$/.test(tag) || /text-decoration[^;]*line-through/i.test(st)) inner = `<s>${inner}</s>`
    if (tag === 'U' || tag === 'INS' || /text-decoration[^;]*underline/i.test(st)) inner = `<u>${inner}</u>`
    if (/^(I|EM|CITE|DFN|VAR)$/.test(tag) || /font-style\s*:\s*italic/i.test(st)) inner = `<i>${inner}</i>`
    if (b) inner = `<b>${inner}</b>`
    if (tag === 'MARK' && !color) inner = `<mark>${inner}</mark>`
    if (color) inner = `<span data-color="${color}">${inner}</span>`
    if (href) inner = `<a href="${escapeHtml(href)}">${inner}</a>`
    s += inner
  }
  return s
}
/** After sanitizing, strip leading/trailing blanks and newlines. */
function tidyInline(html) {
  html = sanitizeInline(html)
  if (!html) return ''
  const d = INERT.createElement('div')
  d.innerHTML = html
  for (const fromStart of [true, false]) {
    for (let guard = 0; guard < 500; guard++) {
      let n = fromStart ? d.firstChild : d.lastChild
      while (n && n.nodeType === 1 && (fromStart ? n.firstChild : n.lastChild)) n = fromStart ? n.firstChild : n.lastChild
      if (!n) break
      if (n.nodeType !== 3) { n.remove(); continue } // <br>, empty shell
      const t = fromStart ? n.data.replace(/^\s+/, '') : n.data.replace(/\s+$/, '')
      if (t) { n.data = t; break }
      n.remove()
    }
  }
  return sanitizeInline(d.innerHTML)
}
function htmlToBlocks(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html') // Scripts do not run and images are not loaded
  const out = []
  let buf = [] // Inline nodes not yet a paragraph
  const emit = (b, ctx) => { setIndent(b, ctx.indent); if (ctx.color && !b.color) b.color = ctx.color; out.push(b); return b }
  const flush = (ctx, type = 'p') => {
    const nodes = buf
    buf = []
    const inner = nodes.length ? tidyInline(inlineHtmlOf(nodes)) : ''
    return inner ? emit(newBlock(type, { html: inner }), ctx) : null
  }
  const deeper = (ctx) => ({ indent: ctx.indent + 1, color: null })
  const inlineOf = (el) => tidyInline(inlineHtmlOf(el.childNodes))
  const codeCaps = new Set() // <p class="code-cap"> read as code block caption
  const walkInto = (nodes, ctx) => { const box = doc.createElement('div'); box.append(...nodes); walk(box, ctx); flush(ctx) }

  function walk(parent, ctx) {
    for (const n of Array.from(parent.childNodes)) {
      if (n.nodeType === 3) { buf.push(n); continue }
      if (n.nodeType !== 1 || SKIP_TAGS.has(n.tagName)) continue
      if (isBlockEl(n)) { flush(ctx); block(n, ctx) }
      else if (hasBlockInside(n)) walk(n, ctx) // Inline holding block: Google Docs <b id="docs-internal-guid…">, <a><img></a>
      else buf.push(n)
    }
  }
  function block(el, ctx) {
    const tag = el.tagName, color = colorOf(el), cls = classOf(el)
    const c = color ? { ...ctx, color } : ctx
    if (/^H[1-6]$/.test(tag)) { walk(el, c); flush(c, 'h' + Math.min(3, +tag[1])); return }
    switch (tag) {
      case 'UL': case 'OL': return list(el, c)
      case 'LI': return item(el, c, 'bullet')
      case 'BLOCKQUOTE': return wrap(el, c, 'quote')
      case 'ASIDE': return callout(el, c)
      case 'PRE': return code(el, c)
      case 'HR': emit(newBlock('divider'), c); return
      case 'IMG': return image(el, c, '')
      case 'PICTURE': { const i = el.querySelector('img'); if (i) image(i, c, ''); return }
      case 'DETAILS': return details(el, c)
      case 'SUMMARY': walk(el, c); flush(c, 'toggle'); return
      case 'TABLE': return table(el, c)
      case 'NAV': if (/\btable_of_contents\b/.test(cls)) { emit(newBlock('toc'), c); return } break // Table of contents (Notion · offidia HTML export)
      case 'P':
        if (/\bxcrumb-block\b/.test(cls)) { emit(newBlock('breadcrumb'), c); return } // Breadcrumb block
        if (/\bcode-cap\b/.test(cls) && codeCaps.has(el)) return // Code caption: taken by preceding code block
        break
      case 'FIGURE': {
        if (/\bcallout\b/.test(cls)) return callout(el, c)
        const med = el.querySelector('video[src],audio[src]') // Video · audio by address
        if (med && /^https?:\/\//i.test(med.getAttribute('src') || '') && !el.querySelector('img')) {
          const cap = el.querySelector('figcaption'), mb = newBlock(med.tagName.toLowerCase(), { src: med.getAttribute('src'), caption: cap ? inlineOf(cap) : '' })
          emit(normalizeBlock(mb, mb.id), c)
          return
        }
        const imgs = Array.from(el.querySelectorAll('img'))
        if (imgs.length && !el.querySelector('p,ul,ol,table,pre,blockquote,h1,h2,h3,h4,h5,h6')) {
          const cap = el.querySelector('figcaption')
          imgs.forEach((i, k) => image(i, c, cap && k === imgs.length - 1 ? inlineOf(cap) : ''))
          return
        }
        break
      }
      case 'DIV':
        if (/\bcallout\b/.test(cls)) return callout(el, c)
        if (/\bcolumn-list\b/.test(cls) && columns(el, c)) return
        // offidia HTML export: <div class="kids"> right after block is that block's children (toggle already indents one level via details)
        if (/(^|\s)kids(\s|$)/.test(cls) && out.length && el.previousElementSibling && el.parentElement.tagName !== 'DETAILS') { walk(el, deeper(c)); flush(deeper(c)); return }
        break
    }
    walk(el, c)
    flush(c)
  }
  function list(el, ctx) {
    const type = el.tagName === 'OL' ? 'number' : /\bto-?do/i.test(classOf(el)) ? 'todo' : 'bullet'
    for (const n of Array.from(el.childNodes)) {
      if (n.nodeType === 1 && n.tagName === 'LI') { flush(ctx, type); item(n, ctx, type) }
      else if (n.nodeType === 1 && (n.tagName === 'UL' || n.tagName === 'OL')) { flush(ctx, type); list(n, deeper(ctx)) } // <ul> directly inside <ul>
      else if (n.nodeType === 3 || (n.nodeType === 1 && !isBlockEl(n) && !SKIP_TAGS.has(n.tagName))) buf.push(n)
      else if (n.nodeType === 1 && !SKIP_TAGS.has(n.tagName)) { flush(ctx, type); block(n, ctx) }
    }
    flush(ctx, type)
  }
  function item(li, ctx, type) {
    const box = li.querySelector('input[type=checkbox], [role=checkbox], .checkbox')
    const mine = box && box.closest('li') === li
    let checked = null
    if (mine) checked = !!box.checked || box.hasAttribute('checked') || box.getAttribute('aria-checked') === 'true' || /checkbox-on|\bchecked\b/.test(classOf(box))
    else if (type === 'todo') checked = !!li.querySelector('.to-do-children-checked')
    let kids = Array.from(li.childNodes)
    const scan = () => {
      const head = []
      let i = 0
      for (; i < kids.length; i++) {
        const k = kids[i]
        if (k.nodeType === 1 && (SKIP_TAGS.has(k.tagName) || (mine && (k === box || (k.contains(box) && !k.textContent.trim()))))) continue
        if (k.nodeType === 1 && (isBlockEl(k) || hasBlockInside(k))) break
        head.push(k)
      }
      return [head, i]
    }
    let [head, i] = scan()
    const hasText = () => head.some((n) => n.textContent.trim())
    // <li><p>body</p>… (Google Docs): first paragraph is item text
    if (!hasText() && kids[i] && /^(P|DIV)$/.test(kids[i].tagName)) { kids = [...kids.slice(0, i), ...kids[i].childNodes, ...kids.slice(i + 1)]; [head, i] = scan() }
    // Textless item (Notion toggle <li><details>…) puts inner blocks in its place
    if (!hasText() && kids[i] && checked === null) { walkInto(kids.slice(i), ctx); return }
    let inner = tidyInline(inlineHtmlOf(head))
    const m = htmlToText(inner).match(/^\[([ xX]?)\]\s*/) // "[ ] todo" · "[x] done" notation
    if (m && inner.startsWith(m[0])) { checked = !!m[1].trim(); inner = inner.slice(m[0].length) }
    const b = emit(newBlock(checked !== null ? 'todo' : type, { html: inner }), ctx)
    if (b.type === 'todo' && checked) b.checked = true
    if (i < kids.length) walkInto(kids.slice(i), deeper(ctx))
  }
  function wrap(el, ctx, type, icon = '') {
    // Convert inside separately: leading paragraphs joined by newline into one block, rest as children below
    const start = out.length, inside = { indent: ctx.indent, color: null }
    // offidia-exported child box (.kids) stays child block, not joined to text
    const isKids = (x) => !!x && x.tagName === 'DIV' && /(^|\s)kids(\s|$)/.test(classOf(x))
    let kidsBox = el.lastElementChild // <blockquote>text<div class="kids"> or callout <div><p>text</p><div class="kids">
    if (kidsBox && !isKids(kidsBox)) kidsBox = kidsBox.lastElementChild
    if (!isKids(kidsBox)) kidsBox = null
    if (kidsBox) kidsBox.remove()
    walk(el, inside)
    flush(inside)
    const inner = out.splice(start)
    const texts = []
    let k = 0
    while (k < inner.length && inner[k].type === 'p' && indentOf(inner[k]) === ctx.indent && !inner[k].color) texts.push(inner[k++].html)
    let body = texts.join('<br>')
    if (type === 'callout' && !icon) {
      const m = body.match(/^(\p{Extended_Pictographic}(?:️|‍\p{Extended_Pictographic})*)\s*/u)
      if (m) { icon = m[1]; body = body.slice(m[0].length) }
    }
    const b = emit(newBlock(type, { html: body }), ctx)
    if (icon) b.icon = icon
    for (const o of inner.slice(k)) { setIndent(o, indentOf(o) + 1); out.push(o) }
    if (kidsBox) walkInto(Array.from(kidsBox.childNodes), deeper(ctx))
  }
  function callout(el, ctx) {
    const ic = el.querySelector('.icon')
    let icon = ''
    const line = ic && ic.querySelector('[data-icon]') // Line icon exported by offidia
    if (line && isPageIcon(line.getAttribute('data-icon'))) { icon = line.getAttribute('data-icon'); ic.remove() }
    else if (ic) { const t = ic.textContent.trim(); if (t && [...t].length <= 4) icon = t; ic.remove() }
    wrap(el, ctx, 'callout', icon)
  }
  function details(el, ctx) {
    const sum = Array.from(el.children).find((x) => x.tagName === 'SUMMARY')
    const hd = sum && sum.querySelector('h1,h2,h3,h4') // <summary><h2>…: toggle heading
    const b = emit(hd ? newBlock('h' + Math.min(3, +hd.tagName[1]), { html: inlineOf(hd), toggle: true }) : newBlock('toggle', { html: sum ? inlineOf(sum) : '' }), ctx)
    if (el.hasAttribute('open')) b.open = true
    walkInto(Array.from(el.childNodes).filter((n) => n !== sum), deeper(ctx))
  }
  function code(el, ctx) {
    for (const br of el.querySelectorAll('br')) br.replaceWith('\n')
    const c = el.querySelector('code')
    const m = `${c ? classOf(c) : ''} ${classOf(el)}`.match(/(?:language|lang)-([\w#+.-]+)/i)
    let lang = (m ? m[1] : (c && c.getAttribute('data-language')) || el.getAttribute('data-language') || '').toLowerCase()
    if (lang in LANG_ALIAS) lang = LANG_ALIAS[lang]
    const b = emit(newBlock('code', { text: el.textContent.replace(/\n$/, ''), lang }), ctx)
    if (/white-space\s*:\s*pre-wrap/i.test(el.getAttribute('style') || '')) b.wrap = true
    const cap = el.nextElementSibling // offidia HTML export: <p class="code-cap"> right after <pre>
    if (cap && cap.tagName === 'P' && /\bcode-cap\b/.test(classOf(cap))) { const t = inlineOf(cap); if (t) b.caption = t; codeCaps.add(cap) }
  }
  /** Columns: <div class="column-list"><div class="column">…. Only when 2~5 columns (else false → flatten content). */
  function columns(el, ctx) {
    const cols = Array.from(el.children).filter((x) => /(^|\s)column(\s|$)/.test(classOf(x)))
    if (cols.length < 2 || cols.length > 5 || cols.length !== el.children.length || ctx.indent > 4) return false
    emit(newBlock('columns'), ctx)
    for (const k of cols) {
      const cb = emit(newBlock('column'), deeper(ctx)), w = parseFloat(((k.getAttribute('style') || '').match(/flex\s*:\s*([\d.]+)/) || [])[1])
      if (w > 0 && w !== 1) cb.w = w
      const n0 = out.length, inside = { indent: ctx.indent + 2, color: null }
      walkInto(Array.from(k.childNodes), inside)
      if (out.length === n0) emit(newBlock('p'), inside) // Empty column also keeps its spot
    }
    return true
  }
  function image(el, ctx, caption) {
    let src = (el.getAttribute('src') || el.getAttribute('data-src') || (el.getAttribute('srcset') || '').trim().split(/\s+/)[0] || '').trim()
    if (src.startsWith('//')) src = 'https:' + src
    else if (/^\/image\//.test(src)) src = 'https://www.notion.so' + src // When Notion gives relative address
    if (/^data:image\//i.test(src)) { const key = 'img-' + cyrb53(src).toString(36); S.doc.assets[key] = src; src = 'asset:' + key }
    else if (!/^https?:/i.test(src)) src = '' // blob:, file:, attachment: … addresses unreadable on this page
    emit(newBlock('image', { src, caption: caption || '', ...imageImportProps(el) }), ctx)
  }
  function table(el, ctx) {
    // As table block. Paragraphs in cell joined by newline; merged cell (colspan) flattened to empty cell.
    const cellHtml = (td) => {
      if (!hasBlockInside(td)) return inlineOf(td)
      const parts = []
      let run = []
      const push = () => { const s = run.length ? tidyInline(inlineHtmlOf(run)) : ''; run = []; if (s) parts.push(s) }
      for (const n of Array.from(td.childNodes)) {
        if (n.nodeType === 1 && (isBlockEl(n) || hasBlockInside(n))) { push(); const s = cellHtml(n); if (s) parts.push(s) } else run.push(n)
      }
      push()
      return parts.join('<br>')
    }
    const rows = [], bg = []
    let headRow = false, headCol = true
    for (const tr of el.querySelectorAll('tr')) {
      if (tr.closest('table') !== el) continue
      const cells = Array.from(tr.children).filter((x) => x.tagName === 'TD' || x.tagName === 'TH')
      if (!cells.length) continue
      const row = [], colors = []
      for (const c of cells) {
        row.push(cellHtml(c)); colors.push(colorOf(c) || colorOf(tr) || '')
        for (let k = Math.min(20, (parseInt(c.getAttribute('colspan'), 10) || 1) - 1); k > 0; k--) { row.push(''); colors.push('') }
      }
      if (!rows.length) headRow = cells.every((x) => x.tagName === 'TH') || !!tr.closest('thead')
      if (cells[0].tagName !== 'TH') headCol = false
      rows.push(row); bg.push(colors)
    }
    if (!rows.some((r) => r.some(Boolean))) return
    const b = newBlock('table', { rows, bg })
    if (headRow) b.hrow = true
    if (headCol && rows.length > 1 && !(headRow && rows.length === 1)) b.hcol = true
    emit(normalizeBlock(b, b.id), { ...ctx, color: null })
  }
  walk(doc.body, { indent: 0, color: null })
  flush({ indent: 0, color: null })
  for (const b of out) { // Paragraph holding only one math → block math
    const m = b.type === 'p' && /^<span data-tex="[^"]*">[^<]*<\/span>$/.test(b.html) && htmlToText(b.html)
    if (m) { delete b.html; b.type = 'equation'; b.tex = m }
  }
  return out
}

function onPaste(e) {
  if (S.mode !== 'edit') return
  if (pageLocked()) return
  const el = editableOf(e.target)
  if (!el) return
  e.preventDefault()
  preInput = captureCaret() // Paste as text (execCommand) gets no beforeinput
  const dt = e.clipboardData
  const key = el.dataset.edit
  const b = blockById(key.split(':')[0])
  if (key === 'title' || key.includes(':') || (b && b.type === 'code')) {
    const files = imageFiles(dt)
    if (files.length && key !== 'title') { insertImages(files, key.split(':')[0]); return }
    const text = dt.getData('text/plain')
    if (b && b.type === 'code' && key === b.id) codeInsert(el, b, text.replace(/\r\n?/g, '\n'))
    else document.execCommand('insertText', false, key === 'title' || key.includes(':') ? text.replace(/\s*\n\s*/g, ' ') : text)
    return
  }
  if (!b) return
  if (pasteBlockLink(dt, el, b)) return
  if (mediaPaste(dt, el, b)) return
  const r = readClipboard(dt)
  if (!r) return
  cmStripPasted(r)
  if (r.files) { insertImages(r.files, b.id); return }
  if (r.text !== undefined && !/\n/.test(r.text.trim())) { document.execCommand('insertText', false, r.text); return }
  const list = r.blocks || mdToBlocks(r.text)
  if (!list.length) return
  // Single paragraph goes in as text at caret (input flow not broken). Leading/trailing blanks stripped making blocks restored from plain text.
  if (list.length === 1 && list[0].type === 'p' && !list[0].color) {
    const inner = list[0].html || '', plain = dt.getData('text/plain')
    const same = !/\n/.test(plain.trim()) && htmlToText(inner) === plain.trim()
    const pad = (re) => (same ? escapeHtml((plain.match(re) || [''])[0].replace(/[\r\n]/g, '')) : '')
    const out = pad(/^\s*/) + inner + pad(/\s*$/)
    if (out) document.execCommand('insertHTML', false, out)
    return
  }
  pasteBlocks(list, el, b)
}
/** Multiple blocks at caret: join first block to current block, content after caret attaches to end of last block. */
function pasteBlocks(list, el, b) {
  const sel = getSelection(), cur = sel.getRangeAt(0)
  if (!cur.collapsed) cur.deleteContents()
  const tail = document.createRange()
  tail.setStart(cur.startContainer, cur.startOffset)
  tail.setEnd(el, el.childNodes.length)
  const box = document.createElement('div')
  box.append(tail.extractContents())
  const after = sanitizeInline(box.innerHTML), before = sanitizeInline(el.innerHTML)
  const base = indentOf(b)
  for (const nb of list) setIndent(nb, indentOf(nb) + base)
  const first = list[0]
  let caret = null
  commit(() => {
    const blocks = curPage().blocks
    if (!before && !after) {
      // Empty block (any type): replace with first pasted block
      for (const k of Object.keys(b)) if (k !== 'id') delete b[k]
      Object.assign(b, first, { id: b.id })
      blocks.splice(blockIndex(b.id) + 1, 0, ...list.slice(1))
      const last = list.length > 1 ? list[list.length - 1] : b
      caret = isRich(last.type) || last.type === 'code' ? [last.id, 'end'] : null
      return
    }
    if (!before) {
      // At very start of block: pasted blocks above, caret before original text
      b.html = after
      blocks.splice(blockIndex(b.id), 0, ...list)
      caret = [b.id, 0]
      return
    }
    // Mid/end of text: join first block (if text) to current block, text after caret to end of last block
    let rest = list
    if (isRich(first.type)) { b.html = sanitizeInline(before + first.html); rest = list.slice(1) }
    else b.html = before
    let tailBlock = rest.length ? rest[rest.length - 1] : b
    if (!isRich(tailBlock.type)) {
      if (!after) { caret = null; blocks.splice(blockIndex(b.id) + 1, 0, ...rest); return }
      tailBlock = newBlock('p'); setIndent(tailBlock, base); rest = [...rest, tailBlock]
    }
    caret = [tailBlock.id, plainLen(tailBlock.html)]
    tailBlock.html = sanitizeInline((tailBlock.html || '') + after)
    blocks.splice(blockIndex(b.id) + 1, 0, ...rest)
  })
  if (caret) focusEditable(caret[0], caret[1])
  afterPasteImages(list)
}
/** For pasted images on other sites, try importing into this file. */
function afterPasteImages(list) {
  const imgs = list.filter((x) => x.type === 'image')
  const missing = imgs.filter((x) => !x.src).length
  const remote = imgs.filter((x) => isRemote(x.src)).map((x) => x.src)
  if (remote.length) embedRemoteImages(remote, missing)
  else if (missing) toast(tt("{n} images couldn't be read from their original addresses, so they were added as empty image blocks. Copy and paste the images directly, or drag them in.", { n: missing }), 7000)
}
function plainLen(html) { const d = INERT.createElement('div'); d.innerHTML = html || ''; return d.textContent.length }

/** Clicking empty page area (below blocks) goes to last block; new one if last is not empty paragraph. */
function onPageClick(e) {
  if (blockToggleClickId(e)) { e.preventDefault(); return }
  if (cmClick(e)) return
  if (dateChipClick(e)) return
  const a =e.target.closest && e.target.closest('a[href]')
  if (a && !a.classList.contains('plink') && a.closest('.txt')) {
    const href = a.getAttribute('href') || ''
    if (S.mode === 'edit' && !(e.ctrlKey || e.metaKey) && !a.hasAttribute('data-page')) return
    e.preventDefault()
    if (href.startsWith('#')) location.hash = href
    else window.open(href, '_blank', 'noopener')
    return
  }
  if (pageLocked()) return
  if (S.mode !== 'edit' || e.target !== ui.page || curPage().db) return
  const rect = ui.blocks.getBoundingClientRect()
  if (e.clientY < rect.bottom) return
  const blocks = curPage().blocks, last = blocks[blocks.length - 1]
  if (last && last.type === 'p' && !htmlToText(last.html) && !indentOf(last)) { focusEditable(last.id, 0); return }
  const nb = newBlock('p')
  commit(() => blocks.push(nb), { focus: [nb.id, 0] })
}
