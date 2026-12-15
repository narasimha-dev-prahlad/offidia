// ---- Obsidian vault import (on top of Markdown import in import.js) -----------------------------------
// Vault = folder with .obsidian/ folder (or its zip). Note name is title, [[wikilink]] looked up by name not path (linkNode in import.js).
// Markdown file reads syntax below even if not vault (Obsidian · GitHub alert syntax do not overlap other Markdown):
//   [[note]] · [[note|alias]] · [[note#heading]] → page mention (imported note) or text, [[#heading]] → text
//   ![[image.png|300]] → image (width), ![[document.pdf]] · audio · video · other attachments → file block, ![[note]] → line to that note
//   > [!note] heading → callout (same line icon · color as Obsidian, inner text as indented children), ==highlight== → highlight, %%comment%% · ^blockid → removed
// Attachments first looked up by path (note-relative · vault-relative), else by file name (nearest to note if several same name).

/** Callout kind → line icon · color (same icons as Obsidian default callouts. Teal absent from offidia colors, so blue · green) */
const OBS_CALLOUT = (() => {
  const t = {}
  const set = (names, icon, color) => { for (const n of names.split(' ')) t[n] = { icon, color } }
  set('note', 'pencil', 'blue')
  set('abstract summary tldr', 'clipboard-list', 'blue')
  set('info', 'info', 'blue')
  set('todo', 'circle-check', 'blue')
  set('tip hint important', 'flame', 'green')
  set('success check done', 'check', 'green')
  set('question help faq', 'circle-question-mark', 'yellow')
  set('warning caution attention', 'triangle-exclamation-point', 'orange')
  set('failure fail missing', 'x', 'red')
  set('danger error', 'zap', 'red')
  set('bug', 'bug', 'red')
  set('example', 'list', 'purple')
  set('quote cite', 'quote', 'gray')
  return t
})()
const OBS_MIME = { pdf: 'application/pdf', mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', ogg: 'audio/ogg', flac: 'audio/flac', '3gp': 'audio/3gpp',
  mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', mkv: 'video/x-matroska', ogv: 'video/ogg' }
const OBS_FILE_MAX = 20 * 1024 * 1024 // Attachments larger than this not included (document file too large)
/** Attachment extension → block type */
const obsMediaType = (ext) => (ext === 'pdf' ? 'pdf' : /^(mp3|wav|m4a|ogg|flac|3gp)$/.test(ext) ? 'audio' : /^(mp4|m4v|webm|mov|mkv|ogv)$/.test(ext) ? 'video' : 'file')
const obsEncPath = (p) => p.split('/').map(encodeURIComponent).join('/')
const obsMdEsc = (s) => str(s).replace(/([\\[\]*_`~])/g, '\\$1')
/** Inside of [[target#fragment|alias]] → { path, frag, alias }. In tables, \ before | */
function obsTarget(inner) {
  const bar = inner.search(/\\?\|/)
  const head = bar < 0 ? inner : inner.slice(0, bar), alias = bar < 0 ? '' : inner.slice(bar).replace(/^\\?\|/, '').trim()
  const hash = head.indexOf('#')
  return { path: (hash < 0 ? head : head.slice(0, hash)).trim(), frag: hash < 0 ? '' : head.slice(hash + 1).replace(/^\^/, '').trim(), alias }
}
/** One wikilink → Markdown link (note) or text */
function obsLink(inner) {
  const t = obsTarget(inner)
  const name = t.path.split('/').pop().replace(/\.md$/i, '')
  const label = t.alias || (t.path ? name + (t.frag ? ' › ' + t.frag : '') : t.frag)
  if (!t.path) return obsMdEsc(label) // [[#heading]]: heading in this note — offidia has nowhere to go
  const ext = extOf(t.path)
  if (ext && ext !== 'md') return obsMdEsc(label) // Link to attachment file: text only
  return `[${obsMdEsc(label)}](./${obsEncPath(ext ? t.path : t.path + '.md')})`
}
/** Is attachment embed (not ![[file]] for note · canvas) */
const obsIsFileEmbed = (inner) => { const ext = extOf(obsTarget(inner).path); return !!ext && !/^(md|canvas|base)$/.test(ext) }
/** Text fragment that is not code: wikilinks · embeds (notes) · highlight */
function obsInline(s) {
  return s.split(/(`+[^`]*?`+)/).map((part, i) => (i % 2 ? part : part
    .replace(/(!?)\[\[([^[\]\n]+?)\]\]/g, (m0, bang, inner) => (bang && obsIsFileEmbed(inner) ? m0 : obsLink(inner)))
    .replace(/(?<![=\\])==(?=[^\s=])([^\n]*?[^\s=\\])==(?!=)/g, '<mark>$1</mark>'))).join('')
}
/** Markdown text (after frontmatter) → text with Obsidian syntax fixed to plain Markdown. Inside code blocks left as-is.
 *  vault: only when from vault remove %%comment%% · ^blockid (in other Markdown could be text like "50%%" · "x ^2") */
function obsidianPre(text, vault = false) {
  const out = []
  let fence = null, comment = false
  for (const line of str(text).split('\n')) {
    const f = line.match(/^\s*(`{3,}|~{3,})/)
    if (fence) { out.push(line); if (f && f[1][0] === fence[0] && f[1].length >= fence.length && /^\s*[`~]+\s*$/.test(line)) fence = null; continue }
    if (f && !comment) { fence = f[1]; out.push(line); continue }
    // %%comment%%: within one line and across lines
    let s = '', rest = vault ? line : ''
    if (!vault) s = line
    while (rest) {
      const k = rest.indexOf('%%')
      if (comment) { if (k < 0) break; comment = false; rest = rest.slice(k + 2); if (!s || /\s$/.test(s)) rest = rest.replace(/^[ \t]+/, ''); continue }
      if (k < 0) { s += rest; break }
      s += rest.slice(0, k); comment = true; rest = rest.slice(k + 2)
    }
    if (line.trim() && !s.trim()) continue // Line of only comment
    if (vault) {
      s = s.replace(/\s\^[A-Za-z0-9-]+\s*$/, '') // Block id at line end
      if (/^\s*\^[A-Za-z0-9-]+\s*$/.test(s)) continue
    }
    // Attachment embeds between text extracted to own line (images · files are blocks). Inside quote · callout, prefix marker (>) kept
    const pm = s.match(/^(\s*(?:>\s?)*)(.*)$/), q = pm[1], body = pm[2]
    // One-line note embed (![[note]]) is a block in Obsidian: blank lines around it so separate paragraph from neighbours
    const ne = body.match(/^!\[\[([^[\]\n]+)\]\]\s*$/)
    // Base embed (![[X.base]] · ![[X.base#view]]) left as-is: obsidianSpecial marks spot, becomes database block after bases fully read
    if (ne && !obsIsFileEmbed(ne[1])) { out.push(q.trimEnd(), q + (vault && extOf(obsTarget(ne[1]).path) === 'base' ? `![[${ne[1]}]]` : obsLink(ne[1])), q.trimEnd()); continue }
    if (body.trimStart().startsWith('|')) { // Table line: splitting breaks table — attachments in cells by file name
      out.push(obsInline(s.replace(/!\[\[([^[\]\n]+)\]\]/g, (m0, inner) => (obsIsFileEmbed(inner) ? obsMdEsc(obsTarget(inner).path.split('/').pop()) : m0))))
      continue
    }
    if (/!\[\[[^[\]\n]+\]\]/.test(body) && !/^(?:[-*+]\s+)?!\[\[[^[\]\n]+\]\]\s*$/.test(body)) {
      const parts = body.split(/(!\[\[[^[\]\n]+\]\])/)
      if (parts.some((x, i) => i % 2 && obsIsFileEmbed(x.slice(3, -2)))) {
        let buf = ''
        for (let i = 0; i < parts.length; i++) {
          if (i % 2 && obsIsFileEmbed(parts[i].slice(3, -2))) { if (buf.trim()) out.push(q + obsInline(buf.trim())); out.push(q + parts[i]); buf = '' } else buf += parts[i]
        }
        if (buf.trim()) out.push(q + obsInline(buf.trim()))
        continue
      }
    }
    out.push(obsInline(s))
  }
  return out.join('\n')
}
/** opt.special for mdToBlocks: callout (> [!kind] heading …) · one-line attachment embed → block. ctx: { nd, o } */
function obsidianSpecial(lines, i, opt, ctx) {
  const line = lines[i].trim()
  let m = line.match(/^(?:[-*+]\s+)?!\[\[([^[\]\n]+)\]\]$/)
  if (m && obsIsFileEmbed(m[1])) return { blocks: obsEmbed(m[1], ctx), last: i }
  if (m && ctx.o.obsidian && extOf(obsTarget(m[1]).path) === 'base') {
    const t = obsTarget(m[1]), b = newBlock('p', { html: escapeHtml('🗃️ ' + (t.alias || t.path.split('/').pop() + (t.frag ? ' › ' + t.frag : ''))) })
    b._obsEmbed = { path: t.path, view: t.frag }
    return { blocks: [b], last: i }
  }
  m = line.match(/^>\s*\[!([\w-]+)\]([+-]?)[ \t]*(.*)$/)
  if (!m) return null
  const inner = []
  let j = i + 1
  for (; j < lines.length && /^\s*>/.test(lines[j]); j++) inner.push(lines[j].replace(/^\s*>\s?/, ''))
  const kind = m[1].toLowerCase(), def = OBS_CALLOUT[kind] || OBS_CALLOUT.note
  const kids = mdToBlocks(inner.join('\n'), opt)
  let html = m[3].trim() ? '<b>' + mdInline(m[3].trim(), true) + '</b>' : ''
  if (!html) { // No heading: first paragraph is callout text, else kind name (as Obsidian shows)
    const first = kids[0] && kids[0].type === 'p' && !indentOf(kids[0]) ? kids.shift() : null
    html = first ? first.html : escapeHtml(kind.charAt(0).toUpperCase() + kind.slice(1))
  }
  for (const k of kids) setIndent(k, indentOf(k) + 1)
  return { blocks: [newBlock('callout', { html, icon: 'icon:' + def.icon + ':' + def.color, color: def.color + '_bg' }), ...kids], last: j - 1 }
}
/** ![[attachment|option]] → image (width if numeric option) or file · PDF · audio · video block. src still bundle path (import.js turns into asset) */
function obsEmbed(inner, ctx) {
  const t = obsTarget(inner), ext = extOf(t.path), { nd, o } = ctx
  const path = (o.findFile && o.findFile(nd.dir, t.path)) || importPath(nd.dir, t.path)
  const src = IMPORT_IMG + encodeURIComponent(path)
  if (IMG_EXT[ext]) {
    const w = t.alias.match(/^(\d+)(?:x\d+)?$/)
    return [newBlock('image', { src, caption: '', ...(w ? { width: Number(w[1]) } : {}) })]
  }
  return [newBlock(obsMediaType(ext), { src, name: t.path.split('/').pop() })]
}
/** aliases list in frontmatter: [a, b] · "- a" per line · single text */
function obsAliases(yaml) {
  const m = str(yaml).match(/^(?:aliases|alias)[ \t]*:[ \t]*(.*)$/m)
  if (!m) return []
  const unq = (s) => s.trim().replace(/^(["'])(.*)\1$/, '$2').trim()
  let list
  if (m[1].trim().startsWith('[')) list = m[1].trim().replace(/^\[|\]$/g, '').split(',')
  else if (m[1].trim()) list = [m[1]]
  else {
    list = []
    for (const ln of str(yaml).slice(m.index + m[0].length).split('\n').slice(1)) { const x = ln.match(/^\s*-\s+(.*)$/); if (!x) break; list.push(x[1]) }
  }
  return list.map(unq).filter(Boolean)
}
