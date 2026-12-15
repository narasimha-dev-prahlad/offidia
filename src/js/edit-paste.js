// ---- Paste ----------------------------------------------------------------
// The clipboard is read in this order: (1) offidia blocks (JSON, restored as-is) (2) HTML (Notion, Google Docs, web pages -> blocks)
// (3) image files (4) plain text (multiple lines like markdown). A single-paragraph result goes in as text at the caret.
/** rawHtml: file import -- keeps inline tags like <u> <mark> <br> in text as-is (paste leaves them as text). */
function mdInline(s, rawHtml = false) {
  const keep = [] // Code, formulas, escapes and link URLs are set aside and restored at the end (so they are not read as emphasis markers)
  const stash = (html) => '\u0001' + (keep.push(html) - 1) + '\u0001'
  const unstash = (x) => x.replace(/\u0001(\d+)\u0001/g, (m0, n) => keep[+n])
  const tex = (t) => stash(`<span data-tex="${escapeHtml(t)}">${escapeHtml(t)}</span>`) // Formula: $$expr$$, $expr$
  let out = str(s).replace(/[\u0000\u0001]/g, '')
    .replace(/\\\\|\\`|``(.+?)``|`([^`]+)`/g, (m0, a, b) => (m0 === '\\\\' ? m0 : m0 === '\\`' ? stash('`') : stash('<code>' + escapeHtml(a != null ? a.trim() : b) + '</code>'))) // \` is a literal backtick
    .replace(/\$\$([^$\n]+)\$\$/g, (m0, t) => (t.trim() ? tex(t.trim()) : m0))
    .replace(/(^|[^\\$\w\u0001])\$(?!\s)([^$\n\u0001]*?[^\s$\\\u0001])\$(?![\d$])/g, (m0, pre, t) => pre + tex(t))
    .replace(/\\([\\`*_{}[\]()#+\-.!~|<>$])/g, (m0, c) => stash(escapeHtml(c)))
    .replace(/<((?:https?:\/\/|mailto:)[^>\s]+)>/gi, (m0, u) => stash(`<a href="${escapeHtml(u)}">${escapeHtml(u.replace(/^mailto:/i, ''))}</a>`))
  out = escapeHtml(out)
  if (rawHtml) out = out.replace(/&lt;(\/?)(b|strong|i|em|u|s|del|strike|ins|mark|code)&gt;/gi, '<$1$2>').replace(/&lt;br\s*\/?&gt;/gi, '<br>')
  out = out.replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1') // Images in text: alt text only
    .replace(/\[((?:[^[\]]|\[[^[\]]*\])+)\]\(\s*(?:&lt;([^)]*?)&gt;|((?:[^()\s]|\([^()\s]*\))+))(?:\s+(?:&quot;.*?&quot;|'[^']*'))?\s*\)/g, (m0, t, u1, u2) => {
      let u = htmlToText(unstash(u1 != null ? u1 : u2)).trim()
      // So a bare file name like "notes.md" is not read as a domain (import re-links it as a page link)
      if (/^(?![a-z][\w+.-]*:|[./#])[^?#]+\.(md|markdown|html?|csv|txt)([?#].*)?$/i.test(u)) u = './' + u
      const href = safeHref(u)
      return href ? stash(`<a href="${escapeHtml(href)}">`) + t + '</a>' : m0
    })
    .replace(/\*\*\*([^*]+)\*\*\*/g, '<b><i>$1</i></b>')
    .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
    .replace(/(^|[^\w*])__([^_]+)__(?!\w)/g, '$1<b>$2</b>')
    .replace(/(^|[^*\w])\*([^*\s][^*]*?)\*(?!\w)/g, '$1<i>$2</i>')
    .replace(/(^|[^\w_])_([^_\s][^_]*?)_(?!\w)/g, '$1<i>$2</i>')
    .replace(/~~([^~]+)~~/g, '<s>$1</s>')
  return sanitizeInline(unstash(out))
}
const EMOJI_HEAD = /^(\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic})*)\s+/u
/** Markdown text -> blocks. Used by paste (one block per line) and file import (opt.join: consecutive lines one paragraph, front matter and HTML blocks).
 *  opt.image(url, alt text) -> image block src (import: relative paths in a zip become assets).
 *  opt.breaks: consecutive lines also break (Obsidian default -- lines without blank lines break within one paragraph).
 *  opt.special(lines, i, opt) -> { blocks, last } | null: takes non-code lines first and turns them into blocks (Obsidian callouts . embeds). last is the last line written */
function mdToBlocks(text, opt = {}) {
  const out = []
  const lines = str(text).replace(/\r\n?/g, '\n').split('\n')
  const widths = [] // Staircase of indentation widths seen so far. Depth = number of steps (accepts 2-space, 4-space and tab indents)
  const depth = (lead) => {
    while (widths.length && lead < widths[widths.length - 1]) widths.pop()
    if (!widths.length || lead > widths[widths.length - 1]) widths.push(lead)
    return widths.length - 1
  }
  const addAll = (list, lead) => { const d = depth(lead); for (const b of list) { setIndent(b, indentOf(b) + d); out.push(b) } }
  const cells = (s) => s.trim().replace(/^\|/, '').replace(/\\\|/g, '\u0001').replace(/\|\s*$/, '').split('|').map((c) => mdInline(c.replace(/\u0001/g, '|').trim(), !!opt.join))
  let prev = null, prevRaw = '' // A text block made right before with no blank line (joined when opt.join)
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i]
    if (!raw.trim()) { prev = null; continue }
    const ws = raw.match(/^[ \t]*/)[0], lead = ws.replace(/\t/g, '    ').length
    const line = raw.trim()
    let m, b
    if ((m = line.match(/^(`{3,}|~{3,})\s*([^`\s]*)/))) {
      const body = [], close = new RegExp('^\\s*' + m[1][0] + '{' + m[1].length + ',}\\s*$'), cut = new RegExp('^[ \\t]{0,' + ws.length + '}')
      while (++i < lines.length && !close.test(lines[i])) body.push(lines[i].replace(cut, ''))
      let lang = m[2].toLowerCase()
      if (lang in LANG_ALIAS) lang = LANG_ALIAS[lang]
      addAll([newBlock('code', { text: body.join('\n'), lang })], lead)
      prev = null
      continue
    }
    if (opt.special) { const sp = opt.special(lines, i, opt); if (sp) { addAll(sp.blocks, lead); i = sp.last; prev = null; continue } }
    if (line.startsWith('$$')) { // Block formula: $$ ... $$ (may span lines)
      const sp = mdSpecialAt(lines, i)
      if (sp && sp.block.type === 'equation') { setIndent(sp.block, 0); addAll([sp.block], lead); i = sp.last; prev = null; continue }
    }
    // Table: follow htmlToBlocks' table conversion (table blocks) as-is
    if (line.includes('|') && i + 1 < lines.length && /\|/.test(lines[i + 1]) && /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(lines[i + 1])) {
      const head = cells(line), rows = []
      i++
      while (i + 1 < lines.length && lines[i + 1].trim() && lines[i + 1].includes('|')) rows.push(cells(lines[++i]))
      const thead = head.some(Boolean) ? `<thead><tr>${head.map((c) => `<th>${c}</th>`).join('')}</tr></thead>` : '' // All header cells empty: a table without a header row
      addAll(htmlToBlocks(`<table>${thead}<tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`), lead)
      prev = null
      continue
    }
    if (opt.join) {
      // HTML block: Notion exports callouts as <aside>. Other tags go to the HTML converter.
      if ((m = line.match(/^<(aside|details|table|div|figure|ul|ol|blockquote|pre|p|img|hr)\b/i))) {
        const tag = m[1].toLowerCase(), buf = [raw], end = new RegExp('</' + tag + '\\s*>', 'i')
        if (!/^(img|hr)$/.test(tag) && !end.test(line)) while (++i < lines.length) { buf.push(lines[i]); if (end.test(lines[i])) break }
        let list
        if (tag === 'aside') {
          const kids = mdToBlocks(buf.join('\n').replace(/^\s*<aside[^>]*>/i, '').replace(/<\/aside\s*>\s*$/i, ''), opt)
          const first = kids[0] && kids[0].type === 'p' && !indentOf(kids[0]) ? kids.shift() : null
          let html = first ? first.html : '', icon = ''
          const em = html.match(EMOJI_HEAD)
          if (em) { icon = em[1]; html = html.slice(em[0].length) }
          for (const k of kids) setIndent(k, indentOf(k) + 1)
          list = [newBlock('callout', { html, ...(icon ? { icon } : {}) }), ...kids]
        } else list = htmlToBlocks(buf.join('\n'))
        addAll(list, lead)
        prev = null
        continue
      }
      // Setext heading (=== / ---)
      if (prev && !prev.quoted && prev.b.type === 'p' && /^(=+|-+)$/.test(line)) { prev.b.type = line[0] === '=' ? 'h1' : 'h2'; prev = null; continue }
    }
    let join = false // Can the next line join this block?
    if ((m = line.match(/^!\[([^\]]*)\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)$/))) {
      const src = opt.image ? opt.image(m[2], m[1]) : /^(https?:|data:image\/)/i.test(m[2]) ? m[2] : ''
      // Notion puts a file name in alt text -- that is not a caption
      b = newBlock('image', { src: str(src), caption: opt.join && m[1] && !/\.\w{2,5}$/.test(m[1]) && !/^(image|untitled)$/i.test(m[1]) ? mdInline(m[1]) : '' })
    }
    else if (/^(-{3,}|\*{3,}|_{3,}|(?:-\s+){2,}-|(?:\*\s+){2,}\*)$/.test(line)) b = newBlock('divider')
    else if ((m = line.match(/^(#{1,6})\s+(.*?)(?:\s+#+)?$/))) b = newBlock('h' + Math.min(3, m[1].length), { html: mdInline(m[2], !!opt.join) })
    else if ((m = line.match(/^(?:[-*+]\s+)?\[([ xX]?)\]\s+(.*)$/))) { b = newBlock('todo', { html: mdInline(m[2], !!opt.join), ...(m[1].trim() ? { checked: true } : {}) }); join = true }
    else if ((m = line.match(/^[-*+•]\s+(.*)$/))) { b = newBlock('bullet', { html: mdInline(m[1], !!opt.join) }); join = true }
    else if ((m = line.match(/^\d+[.)]\s+(.*)$/))) { b = newBlock('number', { html: mdInline(m[1], !!opt.join) }); join = true }
    else if ((m = line.match(/^>\s?(.*)$/))) {
      const inner = mdInline(m[1], !!opt.join)
      if (opt.join && prev && prev.quoted) { prev.b.html = sanitizeInline(prev.b.html + '<br>' + inner); prevRaw = raw; continue } // Consecutive quote lines are one block
      const em = opt.join ? inner.match(EMOJI_HEAD) : null // "> 💡 ..." is the shape offidia exports callouts as
      b = em ? newBlock('callout', { html: inner.slice(em[0].length), icon: em[1] }) : newBlock('quote', { html: inner })
      addAll([b], lead)
      prev = { b, quoted: true }
      prevRaw = raw
      continue
    }
    else {
      const html = mdInline(/\\$/.test(line) ? line.slice(0, -1) : line, !!opt.join)
      if (opt.join && prev) { // Lines continuing without a blank line are one paragraph. Two spaces (or backslash) at a line end break the line.
        prev.b.html = sanitizeInline(prev.b.html + (opt.breaks || /( {2,}|\\)$/.test(prevRaw) ? '<br>' : ' ') + html)
        prevRaw = raw
        continue
      }
      b = newBlock('p', { html })
      join = true
    }
    addAll([b], lead)
    prev = join ? { b } : null
    prevRaw = raw
  }
  return out
}
const CLIP_TYPE = 'application/x-offidia+json'
const imageFiles = (dt) => Array.from((dt && dt.files) || []).filter((f) => f.type.startsWith('image/'))
/** Clipboard -> { blocks } | { files } | { text } | null */
function readClipboard(dt) {
  const synced = syncFromClip(dt)
  if (synced) return { blocks: synced }
  const own = dt.getData(CLIP_TYPE)
  if (own) { const list = parseOwnClip(own); if (list && list.length) return { blocks: list } }
  const files = imageFiles(dt)
  const html = dt.getData('text/html'), text = dt.getData('text/plain')
  if (html && !fromCodeEditor(html)) {
    const list = htmlToBlocks(html)
    // Copying an image from a web page brings both a file and <img>. The file with bytes wins.
    if (files.length && !list.some((b) => b.type !== 'image')) return { files }
    if (list.length) return { blocks: list }
  }
  if (files.length && !text.trim()) return { files }
  if (text.trim()) return { text }
  return files.length ? { files } : null
}
/** Blocks copied between offidia documents. Safer to sanitize like a read document, since any page can mimic this format. */
function parseOwnClip(json) {
  let raw
  try { raw = JSON.parse(json) } catch { return null }
  if (!isObj(raw) || raw.format !== 'offidia/blocks' || !Array.isArray(raw.blocks)) return null
  const assets = isObj(raw.assets) ? raw.assets : {}, pages = isObj(raw.pages) ? raw.pages : {}
  const list = raw.blocks.filter(isObj).map((b) => {
    let nb = normalizeBlock(b, uid('b'))
    if (typeof nb.html === 'string') nb.html = unwrapMissingMentions(nb.html)
    if (nb.type === 'image' && nb.src.startsWith('asset:')) {
      const k = nb.src.slice(6), data = str(assets[k])
      if (/^data:image\//i.test(data)) S.doc.assets[k] = data
      else if (!S.doc.assets[k]) nb.src = ''
    }
    if (MEDIA_TYPES.has(nb.type)) mediaAdoptClip(nb, assets)
    if (nb.type === 'page' && !pageById(nb.page)) { // Page links to other documents remain as title text
      const info = isObj(pages[nb.page]) ? pages[nb.page] : {}
      nb = normalizeBlock({ type: 'p', indent: nb.indent, color: nb.color, html: escapeHtml(`${iconText(str(info.icon), '📄')} ${str(info.title) || tt('Untitled')}`) }, nb.id)
    }
    if (nb.type === 'database' && !dbPageOf(nb.db)) {
      const info = isObj(pages[nb.db]) ? pages[nb.db] : {}
      nb = normalizeBlock({ type: 'p', indent: nb.indent, html: escapeHtml(`🗂️ ${str(info.title) || tt('Database')}`) }, nb.id)
    } else if (nb.type === 'database' && Array.isArray(nb.views)) nb.views = nb.views.filter((v) => !isObj(v) || !v.db || dbPageOf(v.db)) // Linked view: drop tabs whose source is not in this document
    return nb
  })
  // Blocks copied inside a column or toggle are deeply indented: pull the shallowest to the far left
  const min = list.length ? Math.min(...list.map(indentOf)) : 0
  if (min) for (const nb of list) setIndent(nb, indentOf(nb) - min)
  return list
}
/** Editors like VS Code give a colored <div> per line. Such HTML reads better as plain text (markdown). */
function fromCodeEditor(html) {
  return /white-space:\s*pre/i.test(html.slice(0, 2000)) && !/<(p|h[1-6]|li|table|img|blockquote|pre)[\s>]/i.test(html)
}

