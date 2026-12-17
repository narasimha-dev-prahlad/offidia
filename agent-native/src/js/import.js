// ---- Import: Markdown · Notion export zip · Obsidian vault · offidia documents (Word · Evernote in import-office.js, Obsidian syntax in import-obsidian.js,
//      picking pages from offidia documents in import-offidia.js) ----
// Files seen as one bundle "path → item" (zip, loose files, or folder) and tree built: folder "name/" is child page of "name.md",
// trailing 32-char hash in file name (Notion) stripped, .csv is database (folder .md is row body), relative-path links become mentions,
// image files become assets. Dot folders (.obsidian · .trash · .git) skipped. All undone by single undo.
const IMPORT_KEY = 'offidia:import'
const IMPORT_IMG = 'https://offidia-import.invalid/' // Temporary address for image not yet asset (carries path)
const IMPORT_ACCEPT = '.md,.markdown,.txt,.zip,.json,.html,.htm,.csv,.tsv,.docx,.enex'
const IMPORT_KINDS = /^(md|markdown|txt|zip|json|csv|tsv|html?|docx|enex)$/
const extOf = (name) => (str(name).match(/\.([^./\\]+)$/) || ['', ''])[1].toLowerCase()
const dirOf = (path) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '')
const stemOf = (path) => path.replace(/\.[^./]+$/, '')
const importKey = (s) => str(s).normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')
const isRelative = (href) => !!href && !/^([a-z][\w+.-]*:|#|\/\/)/i.test(href)
function decodeText(u8) {
  let t
  try { t = new TextDecoder('utf-8', { fatal: true }).decode(u8) } catch { try { t = new TextDecoder('euc-kr').decode(u8) } catch { t = new TextDecoder().decode(u8) } }
  return t.replace(/^﻿/, '').replace(/\r\n?/g, '\n')
}
/** Relative address from dir → bundle path (%20 decode, ../ handling, ?·# suffix dropped) */
function importPath(dir, href) {
  let u = str(href).replace(/[?#].*$/, '')
  try { u = decodeURIComponent(u) } catch { /* As-is */ }
  const parts = dir ? dir.split('/') : []
  for (const seg of u.replace(/\\/g, '/').split('/')) { if (!seg || seg === '.') continue; if (seg === '..') parts.pop(); else parts.push(seg) }
  return parts.join('/').normalize('NFC')
}
function frontMatter(text) {
  const m = text.match(/^---[ \t]*\n([\s\S]*?)\n(?:---|\.\.\.)[ \t]*(?:\n|$)/)
  if (!m || !/^[\p{L}\p{N}_-][\p{L}\p{N}_ .-]*[ \t]*:(?:[ \t]|$)/mu.test(m[1])) return { body: text, yaml: '', title: '' }
  const t = m[1].match(/^title[ \t]*:[ \t]*(.+)$/m)
  return { body: text.slice(m[0].length), yaml: m[1], title: t ? t[1].trim().replace(/^(["'])(.*)\1$/, '$2') : '' }
}
/** One Markdown file → node title·blocks. db: when parent is database (CSV) — strips "property: value" lines Notion writes before body. */
function importReadMd(nd, text, o, db) {
  const fm = frontMatter(text), md = nd.ext !== 'txt'
  if (o.obsidian) { nd.aliases = obsAliases(fm.yaml); nd.obs = obsNoteInfo(fm.yaml, fm.body) } // Used when bases pick notes (properties · tags · links)
  const lines = (md ? obsidianPre(fm.body, !!o.obsidian) : fm.body).split('\n')
  let i = 0
  while (i < lines.length && !lines[i].trim()) i++
  let m = md && i < lines.length ? lines[i].match(/^#\s+(.+?)(?:\s+#+)?\s*$/) : null
  // Obsidian: file name is title: first-line heading stripped only when same as file name, else kept as body heading
  if (m && o.obsidian && importKey(htmlToText(mdInline(m[1]))) !== importKey(nd.title)) m = null
  if (m) { nd.title = htmlToText(mdInline(m[1])).trim() || nd.title; nd.exact = true; lines.splice(0, i + 1) }
  else if (fm.title && !o.obsidian) { nd.title = fm.title; nd.exact = true }
  if (m && db && db.heads) {
    let j = 0
    while (j < lines.length && !lines[j].trim()) j++
    let k = j
    while (k < lines.length && lines[k].trim()) { const pm = lines[k].match(/^([^:]{1,80}):(\s|$)/); if (!pm || !db.heads.has(pm[1].trim())) { k = -1; break } k++ }
    if (k > j) lines.splice(0, k)
  }
  const find = (url) => (o.findFile && o.findFile(nd.dir, url)) || importPath(nd.dir, url)
  nd.blocks = mdToBlocks(lines.join('\n'), { join: md, breaks: md && !!o.obsidian,
    image: (url) => (/^(https?:|data:image\/)/i.test(url) ? url : isRelative(url) ? IMPORT_IMG + encodeURIComponent(find(url)) : ''),
    special: md ? (ls, k, op) => obsidianSpecial(ls, k, op, { nd, o }) : null })
  if (o.frontmatter && fm.yaml) nd.blocks.unshift(newBlock('code', { text: fm.yaml, lang: 'yaml' }))
}
/** One HTML file (Notion HTML export, offidia read-only HTML, plain web page) → node. Notion DB page with only one table becomes CSV database. */
function importReadHtml(nd, text) {
  const doc = new DOMParser().parseFromString(text, 'text/html')
  const tEl = doc.querySelector('.page-title') || doc.querySelector('title')
  const title = tEl ? tEl.textContent.replace(/\s+/g, ' ').trim() : ''
  if (title) { nd.title = title; nd.exact = true }
  const ic = doc.querySelector('.page-header-icon .icon')
  const line = ic && ic.querySelector('[data-icon]') // Line icon exported by offidia
  if (line && isPageIcon(line.getAttribute('data-icon'))) nd.icon = line.getAttribute('data-icon')
  else if (ic) { const t = ic.textContent.trim(); if (t && [...t].length <= 4) nd.icon = t }
  let body = doc.querySelector('.page-body')
  if (!body) {
    body = doc.body
    const h1 = body.querySelector('h1')
    if (h1 && h1.textContent.replace(/\s+/g, ' ').trim() === nd.title) h1.remove()
  }
  for (const img of body.querySelectorAll('img[src]')) { const src = img.getAttribute('src').trim(); if (isRelative(src)) img.setAttribute('src', IMPORT_IMG + encodeURIComponent(importPath(nd.dir, src))) }
  // So bare file name like "note.html" not read as domain
  for (const a of body.querySelectorAll('a[href]')) { const hr = a.getAttribute('href').trim(); if (isRelative(hr) && !/^[./]/.test(hr)) a.setAttribute('href', './' + hr) }
  const table = body.querySelector('table.collection-content')
  if (table) {
    const rest = body.cloneNode(true)
    rest.querySelector('table.collection-content').remove()
    if (!rest.textContent.trim() && !rest.querySelector('img')) {
      const cellText = (c) => {
        const box = c.querySelector('.checkbox')
        if (box) return /checkbox-on/.test(classOf(box)) ? 'Yes' : 'No'
        const sel = Array.from(c.querySelectorAll('.selected-value'))
        return (sel.length ? sel.map((x) => x.textContent.trim()).join(', ') : c.textContent).replace(/\s+/g, ' ').trim()
      }
      const cellsOf = (tr) => Array.from(tr.children).filter((x) => x.tagName === 'TD' || x.tagName === 'TH')
      const trs = Array.from(table.querySelectorAll('tr')).filter((tr) => tr.closest('table') === table)
      const head = trs.length ? cellsOf(trs[0]) : []
      const csvCell = (s) => (/[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s)
      const out = [head.map((c) => csvCell(c.textContent.replace(/\s+/g, ' ').trim())).join(',')]
      nd.rowKeys = []
      for (const tr of trs.slice(1)) {
        const cs = cellsOf(tr), vals = cs.map(cellText)
        if (!vals.some(Boolean)) continue
        const a = (cs.find((c) => /\bcell-title\b/.test(classOf(c))) || tr).querySelector('a[href]')
        const hr = a ? a.getAttribute('href') : ''
        nd.rowKeys.push(isRelative(hr) ? stemOf(importPath(nd.dir, hr)) : '')
        out.push(vals.map(csvCell).join(','))
      }
      nd.kind = 'csv'
      nd.csv = out.join('\n')
      return
    }
  }
  nd.blocks = htmlToBlocks(body.innerHTML)
}
/** Item bundle → node tree (not yet inserted into document). Reads text·tables, images · attachments held as assets.
 *  With .obsidian/ folder read as Obsidian vault (o.obsidian): folder notes, links · attachments found by name, unused attachments notified in one line */
async function importReadTree(entries, o, prog, R) {
  const files = new Map(), lower = new Map()
  const picked = new Set() // Chosen/dropped folder (top name): no shell skip, folder itself becomes top page
  let vaultRoot = null // Folder holding .obsidian/ (vault top — vault-relative paths · base file.path start here)
  for (const en of entries) {
    const name = en.name.replace(/\\/g, '/').split('/').filter((s) => s && s !== '.' && s !== '..').join('/').normalize('NFC')
    const segs = name.split('/'), base = segs[segs.length - 1] || ''
    if (en.dir && segs.length > 1) picked.add(segs[0])
    const vi = segs.indexOf('.obsidian')
    if (vi >= 0) {
      o.obsidian = true
      const vr = segs.slice(0, vi).join('/')
      if (vaultRoot == null || vr.length < vaultRoot.length) vaultRoot = vr
      if (vi === segs.length - 2 && base === 'types.json') o.obsTypes = en // Property types (base columns)
    }
    // Hidden folders · files (.obsidian · .trash · .git · .DS_Store …), Mac zip __MACOSX
    if (!name || /(^|\/)__MACOSX\//.test(name) || segs.some((x) => x.startsWith('.')) || /^thumbs\.db$/i.test(base)) continue
    if (!files.has(name)) { files.set(name, en); lower.set(name.toLowerCase(), name) }
  }
  const nodes = new Map(), attach = new Set() // attach: vault attachments (held when notes use them)
  const titleOf = (key) => key.split('/').pop().replace(/\s+[0-9a-f]{32}$/i, '').trim() || tt('Untitled')
  const rank = { csv: 3, md: 2, html: 1 }
  for (const [path, en] of files) {
    const ext = extOf(path)
    const kind = /^(md|markdown|txt)$/.test(ext) ? 'md' : /^html?$/.test(ext) ? 'html' : /^(csv|tsv)$/.test(ext) ? 'csv' : ''
    if (o.obsidian && ext === 'base') { nodes.set(path, { key: path, kind: 'base', ext, path, en, mtime: en.mtime || 0, title: titleOf(stemOf(path)), dir: dirOf(path), blocks: [], order: [] }); continue } // Base: becomes database or linked view
    if (!kind) {
      if (o.obsidian && ext === 'canvas') R.skipped.push(tt('{path} — Obsidian canvases could not be imported', { path }))
      else if (o.obsidian) attach.add(path)
      else if (!IMG_EXT[ext]) R.skipped.push(tt('{path} — Unsupported format', { path }))
      continue
    }
    let key = stemOf(path), all = false
    // Notion gives per DB "name.csv" (current view) and "name_all.csv" (all) together → use all side
    if (kind === 'csv' && /_all$/i.test(key) && (/[0-9a-f]{32}_all$/i.test(key) || files.has(key.slice(0, -4) + '.' + ext))) { all = true; key = key.slice(0, -4) }
    const old = nodes.get(key)
    if (old && (rank[old.kind] > rank[kind] || (old.kind === kind && !(all && !old.all)))) {
      if (!(old.kind === 'csv' && kind !== 'html')) R.skipped.push(tt('{path} — A note with the same name already exists', { path }))
      continue
    }
    nodes.set(key, { key, kind, ext, all, path, en, mtime: en.mtime || 0, title: titleOf(key), dir: dirOf(path), blocks: [], order: [] })
  }
  // Obsidian folder note: "folder/folder.md" exists and no "folder.md" → that note is folder page (relative paths in note read inside folder)
  const moved = new Map()
  if (o.obsidian) {
    for (const [k, nd] of [...nodes]) {
      const d = dirOf(k)
      if (!d || nd.kind !== 'md' || d.split('/').pop() !== k.split('/').pop() || nodes.has(d)) continue
      nodes.delete(k); nd.key = d; nodes.set(d, nd); moved.set(k, nd)
    }
  }
  // Whole-wrapping shell folder (Export-…/ · vault folder) skipped; folder without matching file made empty page
  let prefix = ''
  for (;;) {
    const tops = new Set()
    let deeper = false
    for (const k of nodes.keys()) { const rest = k.slice(prefix.length), s = rest.indexOf('/'); tops.add(s < 0 ? rest : rest.slice(0, s)); if (s >= 0) deeper = true }
    const only = tops.size === 1 ? [...tops][0] : null
    if (only == null || !deeper || nodes.has(prefix + only) || picked.has(prefix + only)) break
    prefix += only + '/'
  }
  for (const k of [...nodes.keys()]) {
    for (let d = dirOf(k); d && !prefix.startsWith(d + '/'); d = dirOf(d)) {
      if (!nodes.has(d)) nodes.set(d, { key: d, kind: 'folder', title: titleOf(d), dir: dirOf(d), blocks: [], order: [] })
    }
  }
  // Base folder: vault top, then chosen folder (when one), else inside skipped shell
  const root = vaultRoot != null ? vaultRoot : picked.size === 1 && !prefix ? [...picked][0] : prefix.replace(/\/$/, '')
  o.live = { nodes, linkNode: (nd, href) => linkNode(nd, href) } // Read by preview during import
  // Several same names: most overlap with base folder and leading folders, then shortest path (same choice as Obsidian)
  const nearest = (list, dir, pathOf) => {
    const ds = dir ? dir.split('/') : []
    const score = (x) => { const ps = pathOf(x).split('/'); let n = 0; while (n < ds.length && n < ps.length - 1 && ps[n] === ds[n]) n++; return n }
    return list.slice().sort((a, b) => score(b) - score(a) || pathOf(a).length - pathOf(b).length)[0]
  }
  const byBase = new Map()
  for (const path of files.keys()) { const b = path.split('/').pop().toLowerCase(); if (!byBase.has(b)) byBase.set(b, []); byBase.get(b).push(path) }
  /** Attachment address from note (dir) → bundle path: note-relative · vault-relative path, then file name. '' if not found */
  o.findFile = (dir, rel) => {
    const exact = (p) => (files.has(p) ? p : lower.get(p.toLowerCase()) || '')
    const hit = exact(importPath(dir, rel)) || exact(importPath(root, rel))
    if (hit) return hit
    const list = byBase.get(importPath('', rel).split('/').pop().toLowerCase())
    return list ? nearest(list, dir, (x) => x) : ''
  }
  let byName = null, byAlias = null // Name (lowercase) · alias → notes: built after all read
  const linkNode = (nd, href) => {
    if (!isRelative(href)) return null
    const key = stemOf(importPath(nd.dir, href))
    const got = nodes.get(key) || nodes.get(key.replace(/_all$/i, '')) || moved.get(key)
    if (got) return got
    // Obsidian style: from vault top, then by name · alias
    const top = stemOf(importPath(root, href))
    if (nodes.get(top) || moved.get(top)) return nodes.get(top) || moved.get(top)
    if (!byName) return null
    const name = key.split('/').pop().toLowerCase()
    const list = byName.get(name) || byAlias.get(name)
    return list ? nearest(list, nd.dir, (x) => x.path || x.key) : null
  }
  // Reading: CSV first (headings needed to strip property lines from row bodies)
  const list = [...nodes.values()].sort((a, b) => (b.kind === 'csv') - (a.kind === 'csv'))
  let n = 0
  for (const nd of list) {
    n++
    importHalt(o)
    if (nd.kind === 'folder') continue
    await prog.set(tt('Reading {title}… ({done}/{total})', { title: nd.title, done: n, total: list.length }), 0.15 + 0.5 * n / list.length)
    try {
      const text = decodeText(await nd.en.bytes())
      if (o.obsidian && nd.kind === 'md' && /^excalidraw-plugin[ \t]*:/m.test(frontMatter(text).yaml)) { // Excalidraw drawing note: not text
        nodes.delete(nd.key)
        R.skipped.push(tt("{path} — Excalidraw drawings can't be imported", { path: nd.path }))
        continue
      }
      if (nd.kind === 'base') { const y = obsYaml(text); nd.spec = y == null && !text.replace(/#.*$/gm, '').trim() ? {} : y } // Empty base: table of all notes
      else if (nd.kind === 'md') importReadMd(nd, text, o, nodes.get(dirOf(nd.key)))
      else if (nd.kind === 'html') {
        if (nd.key === (root ? root + '/' : '') + 'index' && nodes.size > 1 && !/class="[^"]*page-body/.test(text) && /<a\s[^>]*href="[^"]+\.html"/i.test(text)) { nodes.delete(nd.key); R.skipped.push(tt('{path} — Table of contents file', { path: nd.path })); continue }
        importReadHtml(nd, text)
      } else nd.csv = text
      if (nd.kind === 'csv') { nd.kind = 'db'; nd.blocks = []; const head = parseCsv(nd.csv)[0] || []; nd.heads = new Set(head.map((x) => x.trim())) }
    } catch (err) {
      R.skipped.push(tt('{path} — Couldn’t read ({error})', { path: nd.path, error: err && err.message ? err.message : err }))
      nd.kind = 'folder'
      nd.blocks = []
    }
    nd.read = true
  }
  byName = new Map(); byAlias = new Map()
  const addTo = (map, k, nd) => { k = str(k).normalize('NFC').toLowerCase(); if (!k) return; if (!map.has(k)) map.set(k, []); map.get(k).push(nd) }
  for (const nd of nodes.values()) {
    if (nd.kind === 'folder' || !nd.path) continue
    addTo(byName, stemOf(nd.path).split('/').pop(), nd)
    for (const a of nd.aliases || []) addTo(byAlias, a, nd)
  }
  // Order linked in body = child page order
  for (const nd of nodes.values()) for (const b of nd.blocks) for (const html of blockHtmls(b)) if (html.includes('<a ')) {
    const d = INERT.createElement('div')
    d.innerHTML = html
    for (const a of d.querySelectorAll('a[href]')) { const t = linkNode(nd, a.getAttribute('href')); if (t) nd.order.push(t.key) }
  }
  // Images · attachments: bundle files → assets
  const isFileBlock = (b) => (b.type === 'image' || (MEDIA_TYPES.has(b.type) && !isLinkMedia(b.type))) && str(b.src).startsWith(IMPORT_IMG)
  const want = new Map()
  for (const nd of nodes.values()) for (const b of nd.blocks) if (isFileBlock(b)) want.set(decodeURIComponent(b.src.slice(IMPORT_IMG.length)), { image: b.type === 'image', src: '', size: 0 })
  let k = 0
  for (const [path, w] of want) {
    importHalt(o)
    await prog.set(tt('Adding images and files… ({done}/{total})', { done: ++k, total: want.size }), 0.65 + 0.25 * k / want.size)
    const real = files.has(path) ? path : lower.get(path.toLowerCase()) || ''
    const en = real && files.get(real), ext = extOf(path)
    attach.delete(real)
    if (w.image) {
      const type = IMG_EXT[ext]
      if (!en || !type) { R.skipped.push(tt('{path} — Image file not found in the archive', { path })); continue }
      try { w.src = await fileToAsset(new Blob([await en.bytes()], { type })); o.assetOf.set(path, w.src); R.images++ } catch { R.skipped.push(tt('{path} — Couldn’t read the image', { path })) }
      continue
    }
    if (!en) { R.skipped.push(tt('{path} — file not found in the import', { path })); continue }
    try {
      const u8 = en.size > OBS_FILE_MAX ? { length: en.size } : await en.bytes() // Too large: not even read
      if (u8.length > OBS_FILE_MAX) { R.skipped.push(tt('{path} — not added: {size} is over the {max} limit', { path, size: fmtBytes(u8.length), max: fmtBytes(OBS_FILE_MAX) })); continue }
      const data = await readAsDataURL(new Blob([u8], { type: OBS_MIME[ext] || 'application/octet-stream' }))
      const key = 'file-' + cyrb53(data).toString(36)
      S.doc.assets[key] = data
      w.src = 'asset:' + key; w.size = u8.length
      o.assetOf.set(path, w.src)
      R.files++
    } catch { R.skipped.push(tt("{path} — couldn't read the file", { path })) }
  }
  for (const nd of nodes.values()) {
    for (const b of nd.blocks) {
      if (isFileBlock(b)) { const w = want.get(decodeURIComponent(b.src.slice(IMPORT_IMG.length))); b.src = w ? w.src : ''; if (w && w.size) b.size = w.size }
      else if (b.type === 'image' && /^data:image\//i.test(b.src)) { const key = 'img-' + cyrb53(b.src).toString(36); S.doc.assets[key] = b.src; b.src = 'asset:' + key }
    }
    nd.blocks = nd.blocks.filter((b) => !(b.type === 'image' || (MEDIA_TYPES.has(b.type) && !isLinkMedia(b.type))) || b.src)
  }
  // Obsidian bases: plan to move chosen notes to database rows (o.obsPlan — obsBasesApply on insert)
  if (o.obsidian && [...nodes.values()].some((nd) => nd.kind === 'base' || nd.blocks.some((b) => b._obsEmbed || (b.type === 'code' && /^base$/i.test(str(b.lang)))))) {
    let types = {}
    if (o.obsTypes) try { const j = JSON.parse(decodeText(await o.obsTypes.bytes())); if (isObj(j) && isObj(j.types)) types = j.types } catch { /* Guess from value */ }
    obsBasesPlan(nodes, o, R, root, types)
  }
  // Vault attachments no note used (images excluded from count — traces of pasted images deleted are common)
  const unused = [...attach].filter((p) => !IMG_EXT[extOf(p)])
  if (unused.length) R.skipped.push(tt("{n} attachments aren't used by any note and were not imported: {list}", { n: unused.length, list: unused.slice(0, 5).join(', ') + (unused.length > 5 ? ' …' : '') }))
  return { nodes, linkNode }
}
/** Shape to merge another offidia document's pages into this document: overlapping ids rebuilt, referrers (parent·links·mentions) fixed */
function importMergeDoc(doc, parent) {
  const used = new Set()
  for (const p of S.doc.pages) { used.add(p.id); for (const b of p.blocks) used.add(b.id) }
  for (const g of [...trashOf(), ...templatesOf()]) for (const p of g.pages) { used.add(p.id); for (const b of p.blocks) used.add(b.id) } // Avoid colliding with trash·template ids too
  const map = new Map()
  for (const p of doc.pages) { if (used.has(p.id)) map.set(p.id, uid('p')); used.add(map.get(p.id) || p.id) }
  const akey = new Map()
  for (const [k, v] of Object.entries(doc.assets || {})) {
    if (S.doc.assets[k] && S.doc.assets[k] !== v) { let nk = k + '-2'; while (S.doc.assets[nk] && S.doc.assets[nk] !== v) nk += '-2'; akey.set(k, nk); S.doc.assets[nk] = v }
    else S.doc.assets[k] = v
  }
  // Block ids all decided first: comments (thread block) and block links must follow new ids
  const bmap = new Map()
  for (const p of doc.pages) for (const b of p.blocks) { if (used.has(b.id)) bmap.set(b.id, uid('b')); used.add(bmap.get(b.id) || b.id) }
  // Sync bundle id colliding with current document bundle becomes new id (left colliding, two bundles merge and one side content lost)
  const syncUsed = new Set(S.doc.pages.flatMap((p) => p.blocks.filter((b) => b.type === 'synced').map((b) => b.sync))), smap = new Map()
  const asset = (v) => (str(v).startsWith('asset:') && akey.has(v.slice(6)) ? 'asset:' + akey.get(v.slice(6)) : v)
  // Members: same person (Notion id · same id and name) linked to this document member, rest added (new id if id collides)
  const umap = mergePeople(peopleOf(doc).map((x) => (x.avatar ? { ...x, avatar: asset(x.avatar) } : x)))
  const fix = (html) => {
    html = remapPersonHtml(html, umap)
    if ((!map.size && !bmap.size) || !str(html).includes('data-page')) return html
    const d = INERT.createElement('div')
    d.innerHTML = html
    for (const a of d.querySelectorAll('a[data-page]')) {
      const old = a.getAttribute('data-page'), id = map.get(old) || old, blk = a.getAttribute('data-block')
      if (blk != null) { // Block-link mention: #p/page/b/block
        const nb = bmap.get(blk) || blk
        if (id === old && nb === blk) continue
        a.setAttribute('href', `#p/${id}/b/${nb}`); a.setAttribute('data-page', id); a.setAttribute('data-block', nb)
      } else if (id !== old) { a.setAttribute('href', '#p/' + id); a.setAttribute('data-page', id) }
    }
    return d.innerHTML
  }
  // Relation values (row ids) and file values (asset keys) also follow new ids·keys
  const dbOf = new Map(doc.pages.filter((d) => isObj(d.db) && Array.isArray(d.db.props)).map((d) => [d.id, d]))
  const rowProps = (p) => {
    const owner = dbOf.get(p.parent)
    if (!owner || !isObj(p.props) || (!map.size && !akey.size)) return p.props
    const out = { ...p.props }
    for (const x of owner.db.props) {
      const v = out[x.id]
      if (!Array.isArray(v)) continue
      if (x.type === 'relation') out[x.id] = v.map((id) => map.get(id) || id)
      else if (x.type === 'files') out[x.id] = v.map((f) => (isObj(f) && typeof f.src === 'string' ? { ...f, src: asset(f.src) } : f))
    }
    return out
  }
  const fixParts = (c) => { // Text·captions·table cells
    if (c.type === 'table' && Array.isArray(c.rows)) c.rows = c.rows.map((r) => (Array.isArray(r) ? r.slice() : r))
    return mapBlockHtml(c, fix)
  }
  const subOpenFix = (v) => (isObj(v) && Array.isArray(v.subOpen) && v.subOpen.some((id) => map.has(id)) ? { ...v, subOpen: v.subOpen.map((id) => map.get(id) || id) } : v)
  const block = (b) => {
    const c = { ...b, id: bmap.get(b.id) || b.id }
    if (c.type === 'page' && map.has(c.page)) c.page = map.get(c.page)
    if (c.type === 'database' && map.has(c.db)) c.db = map.get(c.db)
    if (c.type === 'database' && Array.isArray(c.views)) c.views = c.views.map(subOpenFix).map((v) => (isObj(v) && map.has(v.db) ? { ...v, db: map.get(v.db) } : v)) // Linked view child expand state · tab originals
    for (const k of ['src', 'thumb', 'icon']) if (typeof c[k] === 'string') c[k] = asset(c[k]) // Image·media·bookmark thumbnails·callout icons
    if (c.type === 'synced' && syncUsed.has(c.sync)) { if (!smap.has(c.sync)) smap.set(c.sync, 's-' + uid('b')); c.sync = smap.get(c.sync) }
    if (c.type === 'button' && Array.isArray(c.actions)) c.actions = c.actions.map((x) => {
      const n = { ...x }
      for (const k of ['page', 'parent', 'db']) if (map.has(n[k])) n[k] = map.get(n[k])
      if (Array.isArray(n.blocks)) n.blocks = n.blocks.map((t) => { const u = fixParts({ ...t }); for (const k of ['src', 'thumb', 'icon']) if (typeof u[k] === 'string') u[k] = asset(u[k]); return u })
      return n
    })
    return fixParts(c)
  }
  return doc.pages.map((p) => {
    const q = { ...p, id: map.get(p.id) || p.id, parent: p.parent ? map.get(p.parent) || p.parent : parent }
    for (const k of ['icon', 'cover']) if (typeof q[k] === 'string') q[k] = asset(q[k]) // Image icon, cover
    if (isObj(q.db) && map.has(q.db.defaultTemplate)) q.db = { ...q.db, defaultTemplate: map.get(q.db.defaultTemplate) } // Default row template
    if (isObj(q.db) && Array.isArray(q.db.props) && q.db.props.some((x) => x.type === 'relation' && map.has(x.db))) q.db = { ...q.db, props: q.db.props.map((x) => (x.type === 'relation' && map.has(x.db) ? { ...x, db: map.get(x.db) } : x)) } // Relation target DB
    if (isObj(q.db) && Array.isArray(q.db.views) && map.size) q.db = { ...q.db, views: q.db.views.map(subOpenFix) } // Child expand state (subitems·deps settings are property ids, matching as-is)
    if (isObj(p.props)) q.props = rowProps(p)
    if (Array.isArray(p.comments)) q.comments = p.comments.map((t) => (t.block && bmap.has(t.block) ? { ...t, block: bmap.get(t.block) } : t))
    const owner = dbOf.get(p.parent)
    remapPersonRefs(q, umap, owner ? owner.db.props.filter((x) => x.type === 'person').map((x) => x.id) : null)
    q.blocks = p.blocks.map(block)
    return q
  })
}
/** Insert read tree and offidia documents into document — single undo. CSV becomes database via existing CSV import (importCsv). */
async function importApply(tree, docs, o, R) {
  const nodes = tree ? [...tree.nodes.values()] : []
  if (!nodes.length && !docs.length) return
  endRun()
  checkpoint()
  const base = S.undo[S.undo.length - 1]
  try {
    for (const nd of nodes) { nd.parent = tree.nodes.get(nd.upKey != null ? nd.upKey : dirOf(nd.key)) || null; nd.kids = [] } // upKey: notes bases moved as rows
    for (const nd of nodes) if (nd.parent) nd.parent.kids.push(nd)
    for (const nd of nodes) if (nd.kind === 'db' && nd.parent && nd.parent.kind === 'db') { nd.kind = 'folder'; R.skipped.push(tt('{path} — A database inside a database was imported as rows only', { path: nd.path })) }
    const sortKids = (list, order) => list.sort((a, b) => {
      const x = order.indexOf(a.key), y = order.indexOf(b.key)
      return (x < 0 ? 1e9 : x) - (y < 0 ? 1e9 : y) || cmpText(a.title, b.title)
    })
    const roots = sortKids(nodes.filter((nd) => !nd.parent), [])
    // 1) Page per non-row node (rows created when CSV inserted)
    const fresh = []
    const make = (nd) => {
      if (!(nd.parent && nd.parent.kind === 'db')) {
        let page
        if (nd.kind === 'db' || nd.kind === 'obsdb') { page = createDbPages(null, 'table', nd.title)[0]; page.db.props = page.db.props.filter((p) => p.type === 'title') }
        else { page = newPage(nd.title, null); page.blocks = []; page.icon = nd.icon || (nd.kind === 'folder' ? '📁' : ''); if (nd.kind === 'folder') page.folder = true }
        if (o.obsidian && nd.mtime > 0) page.created = page.updated = new Date(nd.mtime).toISOString() // Vault: file modified time (browser cannot know creation time)
        nd.page = page
        nd.id = page.id
        fresh.push(page)
      }
      for (const c of sortKids(nd.kids, nd.order)) make(c)
    }
    roots.forEach(make)
    let at = S.doc.pages.length
    if (o.parent) { const desc = pageDescendants(o.parent); at = S.doc.pages.indexOf(desc.length ? desc[desc.length - 1] : pageById(o.parent)) + 1 }
    S.doc.pages.splice(at, 0, ...fresh)
    // 2) Databases: CSV → properties and rows, folder page files are body of same-title row
    for (const nd of nodes) {
      if (nd.kind !== 'db') continue
      const dbp = nd.page, table = parseCsv(nd.csv), head = table[0] || []
      let tc = head.findIndex((x) => /^(name|Name|Title|title)$/i.test(x.trim()))
      if (tc < 0) tc = 0
      if (table.length >= 2) await importCsv(dbp.id, nd.csv, { fresh: true })
      else head.forEach((name, ci) => { name = name.trim(); if (!name) return; if (ci === tc) propById(dbp, 'title').name = name; else dbp.db.props.push({ id: uid('c'), name, type: 'text' }) })
      const rows = dbRows(dbp), left = nd.kids.slice()
      R.dbs++
      rows.forEach((row, ri) => {
        let k = -1
        if (nd.rowKeys) k = nd.rowKeys[ri] ? left.findIndex((c) => c.key === nd.rowKeys[ri]) : -1
        else {
          const x = importKey(row.title)
          k = left.findIndex((c) => c.exact && c.title === row.title)
          if (k < 0) k = left.findIndex((c) => { const y = importKey(c.title); return y === x || (!x && /^(untitled|Untitled)$/.test(y)) || (!c.exact && y.length >= 12 && x.startsWith(y)) })
        }
        if (k >= 0) { const c = left.splice(k, 1)[0]; c.page = row; c.id = row.id; c.isRow = true }
      })
      for (const c of left) { const row = newRowPage(dbp.id); row.title = c.title; insertRowPage(dbp.id, row); c.page = row; c.id = row.id; c.isRow = true }
      R.rows += dbRows(dbp).length
    }
    for (const nd of nodes) if (!nd.isRow) nd.page.parent = nd.parent ? nd.parent.id : o.parent
    if (o.obsPlan) obsBasesApply(o.obsPlan, R) // Base databases: properties · row values · views, base spots · embeds → database blocks
    // 3) Bodies: relative-path links → mentions, one-liners pointing to child pages·databases → page links·inline database blocks
    const byId = new Map(nodes.map((nd) => [nd.id, nd]))
    for (const nd of nodes) {
      if (nd.icon && nd.isRow) nd.page.icon = nd.icon
      if (nd.kind === 'db' || nd.kind === 'obsdb') continue
      if (!nd.isRow) R.pages++
      if (nd.kind === 'folder') { nd.page.blocks = []; continue } // Pure container: child list is derived, no kid blocks
      const out = []
      for (const b of nd.blocks) {
        mapBlockHtml(b, (html) => { // Text · captions · table cells
          if (!html.includes('<a ')) return html
          const d = INERT.createElement('div')
          d.innerHTML = html
          for (const a of d.querySelectorAll('a[href]')) {
            const href = a.getAttribute('href')
            if (!isRelative(href)) continue
            const t = tree.linkNode(nd, href)
            if (!t || !t.id) { a.replaceWith(...a.childNodes); continue }
            const m = INERT.createElement('a')
            m.setAttribute('href', '#p/' + t.id)
            m.setAttribute('data-page', t.id)
            m.textContent = t.page.title || tt('Untitled')
            a.replaceWith(m)
          }
          return d.innerHTML
        })
        if (b.type === 'p' && str(b.html).includes('data-page')) {
          const d = INERT.createElement('div')
          d.innerHTML = b.html
          const a = d.childNodes.length === 1 && d.firstChild.nodeName === 'A' ? d.firstChild : null
          const t = a ? byId.get(a.getAttribute('data-page')) : null
          if (t && t.parent === nd && !t.isRow) {
            out.push(newBlock(t.kind === 'db' ? 'database' : 'page', { ...(t.kind === 'db' ? { db: t.id } : { page: t.id }), ...(b.indent ? { indent: b.indent } : {}) }))
            continue
          }
        }
        out.push(normalizeBlock(b, b.id))
      }
      nd.page.blocks = out
    }
    if (o.parent && !pageById(o.parent).folder) for (const nd of roots) { if (nd.kind === 'folder') continue; pageById(o.parent).blocks.push(newBlock(nd.kind === 'db' ? 'database' : 'page', nd.kind === 'db' ? { db: nd.id } : { page: nd.id })) }
    if (roots.length) R.first = roots[0].id
    // 4) offidia documents: merge pages as-is
    for (const d of docs) {
      const list = importMergeDoc(d, o.parent)
      S.doc.pages.push(...list)
      R.pages += list.length
      if (!R.first && list.length) R.first = (list.find((p) => p.id === d.home) || list.find((p) => p.parent === o.parent) || list[0]).id
    }
  } finally {
    // Remove intermediate checkpoint importCsv stamped so whole import is single undo
    const k = S.undo.lastIndexOf(base)
    if (k >= 0) S.undo.length = k + 1
    S.redo.length = 0
  }
  touched() // Drawing · first page is importFinish (collapsed → spot not moved)
}
/** files: File array (.md .markdown .txt .csv · Notion export .zip · Obsidian vault zip · offidia .json/.html · plain .html).
 *  Files chosen from folder (with webkitRelativePath · relPath) keep path and passed unopened (read when needed — large vault attachments · .git).
 *  opt: { parent: page id, frontmatter: keep?, obsidian: read as vault (folder dropped but .obsidian/ present) } */
async function importFiles(files, opt = {}) {
  files = Array.from(files || [])
  if (!files.length) return null
  if (importBusy()) return null
  if (S.mode !== 'edit') { await enterEdit(); if (S.mode !== 'edit') { toast(tt('Switch to edit mode to import')); return null } }
  const target = pageById(opt.parent)
  // live · docs · extra · assetOf: read by preview during import (tree read, offidia docs and assets, bundle path → held asset)
  const o = { parent: target && !target.db ? target.id : null, frontmatter: !!opt.frontmatter, obsidian: !!opt.obsidian, stop: false, live: null, docs: [], extra: {}, assetOf: new Map() }
  const R = { pages: 0, dbs: 0, rows: 0, images: 0, files: 0, skipped: [], first: null }
  const run = importStart(tt('Importing'), { onCancel: () => { o.stop = true }, source: () => filesPreviewSource(o) })
  const prog = run.prog
  try {
    const entries = [], docs = o.docs
    const addDoc = (d) => { docs.push(d); Object.assign(o.extra, d.assets || {}) }
    for (const [i, f] of files.entries()) {
      importHalt(o)
      const rel = f.relPath || f.webkitRelativePath || ''
      if (rel.includes('/')) { entries.push({ name: rel, size: f.size, mtime: f.lastModified || 0, dir: true, bytes: async () => new Uint8Array(await f.arrayBuffer()) }); continue } // dir: files in chosen folder
      await prog.set(tt('Opening {name}…', { name: f.name }), 0.15 * i / files.length)
      const ext = extOf(f.name)
      try {
        if (ext === 'html' || ext === 'htm') {
          const r = await readDocFile(f) // offidia documents: large files read in chunks, asset blocks too (core-fileformat.js)
          if (r.body === null) entries.push({ name: f.name, bytes: async () => new Uint8Array(await f.arrayBuffer()) }) // Plain HTML pages
          else { const d = r.body ? parseDocText(r.body, r.assets) : null; if (d) addDoc(d); else R.skipped.push(tt('{name} — The document block is empty or unreadable', { name: f.name })) }
          continue
        }
        const u8 = new Uint8Array(await f.arrayBuffer())
        if (ext === 'zip') entries.push(...await zipReadDeep(u8))
        else if (ext === 'json') { const d = parseDocText(decodeText(u8)); if (d) addDoc(d); else R.skipped.push(tt('{name} — Not an offidia document (JSON)', { name: f.name })) }
        else if (ext === 'docx' || ext === 'enex') entries.push(...await officeEntries(f.name, u8, R))
        else entries.push({ name: f.name, mtime: f.lastModified || 0, bytes: async () => u8 })
      } catch (err) { R.skipped.push(`${f.name} — ${err && err.message ? err.message : err}`) }
    }
    const tree = entries.length ? await importReadTree(entries, o, prog, R) : null
    importHalt(o)
    await prog.set(tt('Adding to document…'), 0.95)
    o.parent = await importReady(run, o.parent)
    await importApply(tree, docs, o, R)
  } catch (err) {
    importStop(run)
    if (err && err.name === 'AbortError') { toast(tt('Import canceled. The document was not changed'), 5000); return null }
    if (!(err && err.quiet)) console.error(err)
    toast(tt('Couldn’t import: {error}', { error: err && err.message ? err.message : err }), 6000)
    return null
  }
  if (toastEl) toastEl.hidden = true // Notification importCsv raised replaced by summary below
  const got = [R.pages ? tt('{n} notes', { n: R.pages }) : '', R.dbs ? tt('{n} databases ({rows})', { n: R.dbs, rows: tt('{n} rows', { n: R.rows }) }) : '',
    R.images ? tt('{n} images', { n: R.images }) : '', R.files ? tt('{n} attachments', { n: R.files }) : ''].filter(Boolean)
  const any = got.length > 0, title = any ? tt('Import complete') : tt('Nothing was imported')
  const summary = (folded) => importSummary(title, h('div', null,
    h('p', null, any ? tt('Imported {items}. Undo (Ctrl+Z) once to revert.', { items: got.join(' · ') }) : tt('No importable notes were found.')),
    R.skipped.length ? h('details', { class: 'x-skip', open: R.skipped.length <= 8 }, h('summary', null, tt('{n} skipped items', { n: R.skipped.length })),
      h('ul', null, R.skipped.slice(0, 300).map((s) => h('li', null, s)))) : null), R.first, folded)
  await importFinish(run, { title, first: R.first, parent: o.parent, summary })
  return { pages: R.pages, databases: R.dbs, rows: R.rows, images: R.images, files: R.files, obsidian: o.obsidian, skipped: R.skipped }
}
/** Stop if cancel pressed (document not yet changed) */
function importHalt(o) { if (o.stop) { const e = new Error(tt('Canceled')); e.name = 'AbortError'; throw e } }
/** Source for preview during import (importPreview): file tree being read (o.live, item id 'f:path') and offidia document pages ('d<n>:id') */
function filesPreviewSource(o) {
  const isDb = (nd) => !!nd && (nd.kind === 'db' || nd.kind === 'csv' || nd.kind === 'obsdb')
  const parse = (id) => { const m = id.match(/^(f|d\d+):([\s\S]*)$/); return m ? { from: m[1], key: m[2] } : { from: '', key: '' } }
  const srcOf = (b) => (typeof b.src === 'string' && b.src.startsWith(IMPORT_IMG) ? { ...b, src: o.assetOf.get(decodeURIComponent(b.src.slice(IMPORT_IMG.length))) || '' } : b)
  return {
    assets: o.extra, // offidia document images (file · zip images go into document assets as read — missing on save if not inserted)
    list: () => {
      const out = []
      if (o.live) {
        for (const nd of [...o.live.nodes.values()].sort((a, b) => cmpText(a.key, b.key))) {
          const upKey = nd.upKey != null ? nd.upKey : dirOf(nd.key), up = o.live.nodes.get(upKey)
          out.push({ id: 'f:' + nd.key, up: up ? 'f:' + upKey : '', title: nd.title, icon: nd.icon || '', kind: isDb(nd) ? 'db' : nd.kind === 'folder' ? 'folder' : isDb(up) ? 'row' : 'page',
            done: nd.kind === 'folder' || !!nd.read, n: nd.blocks.length + (nd.csv ? 1 : 0) + o.assetOf.size,
            ...(nd.csv ? { rows: nd.pvRows != null ? nd.pvRows : (nd.pvRows = Math.max(0, parseCsv(nd.csv).length - 1)) } : {}) })
        }
      }
      o.docs.forEach((d, i) => {
        const byId = new Map(d.pages.map((p) => [p.id, p]))
        for (const p of d.pages) {
          const up = p.parent && byId.get(p.parent)
          out.push({ id: `d${i}:${p.id}`, up: up ? `d${i}:${up.id}` : '', title: p.title, icon: p.icon || '', kind: p.db ? 'db' : up && up.db ? 'row' : 'page', done: true, n: (p.blocks || []).length })
        }
      })
      return out
    },
    view: (it) => {
      const { from, key } = parse(it.id)
      if (from === 'f') {
        const nd = o.live && o.live.nodes.get(key)
        if (!nd) return []
        if (nd.csv) { // Database: CSV as table (first 50 rows)
          const t = parseCsv(nd.csv), rows = t.slice(1, 51), cell = (c) => `<td>${escapeHtml(str(c).trim())}</td>`
          const out = t.length ? htmlToBlocks(`<table><thead><tr>${(t[0] || []).map((c) => `<th>${escapeHtml(str(c).trim())}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map(cell).join('')}</tr>`).join('')}</tbody></table>`) : []
          if (t.length > 51) out.push(newBlock('p', { html: escapeHtml(tt('… {n} more rows', { n: t.length - 51 })) }))
          return out
        }
        return nd.blocks.map(srcOf)
      }
      const d = o.docs[Number(from.slice(1))], p = d && d.pages.find((x) => x.id === key)
      if (!p || p.db) return []
      const title = (id) => { const t = d.pages.find((x) => x.id === id); return t ? t.title || tt('Untitled') : '' }
      return (p.blocks || []).map((b) => (b.type === 'page' ? ipvLine(b, '📄 ' + (title(b.page) || tt('Sub-note')), `${from}:${b.page}`)
        : b.type === 'database' ? ipvLine(b, '🗃️ ' + (title(b.db) || tt('Database')), `${from}:${b.db}`) : b))
    },
    jump: (it, el) => {
      const { from, key } = parse(it.id), a = el.closest('a')
      if (!a) return ''
      if (from !== 'f') return a.getAttribute('data-page') ? `${from}:${a.getAttribute('data-page')}` : ''
      const nd = o.live && o.live.nodes.get(key), t = nd && a.getAttribute('href') ? o.live.linkNode(nd, a.getAttribute('href')) : null
      return t ? 'f:' + t.key : ''
    },
  }
}
function openImportDialog() {
  if (importBusy()) return
  const saved = lsGet(IMPORT_KEY, {}), cur = curPage()
  const where = h('select', null, h('option', { value: '' }, tt('As top-level notes')), cur && !cur.db ? h('option', { value: cur.id }, tt('As sub-notes of “{title}”', { title: cur.title || tt('Untitled') })) : null)
  const fm = h('input', { type: 'checkbox' })
  fm.checked = !!saved.frontmatter
  const body = h('div', { class: 'x-form' },
    h('ul', { class: 'x-note' },
      h('li', null, tt('Markdown · Text (.md .markdown .txt) — you can pick several at once')),
      h('li', null, tt('Notion export zip (“Markdown & CSV” or “HTML”) — including sub-notes, images, and databases')),
      h('li', null, tt('Notion API — straight from an integration secret, no zip (“From Notion…” below). Includes property types, relations, icons and covers')),
      h('li', null, tt('Obsidian vault — the vault folder (“Choose folder…”) or its zip. Includes [[wikilinks]], attachments, callouts and folder notes')),
      h('li', null, tt('offidia document (.html · JSON) — pick the notes to merge into this document')),
      h('li', null, tt('CSV — as a new database')),
      h('li', null, tt('Word (.docx) — headings, lists, tables, formatting, links, and images')),
      h('li', null, tt('Evernote export (.enex) — one page per note, including to-dos and images'))),
    h('label', { class: 'x-row' }, h('span', null, tt('Destination')), where),
    h('label', { class: 'x-row' }, h('span', null, tt('Keep front matter (--- … ---) as a code block')), fm),
    h('p', { class: 'x-note' }, tt('In edit mode you can also drop files or folders onto this window to import them.')))
  const pick = (dir) => {
    const opt = { parent: where.value || null, frontmatter: fm.checked }
    lsSet(IMPORT_KEY, { frontmatter: fm.checked })
    const input = h('input', { type: 'file', style: 'display:none', ...(dir ? { webkitdirectory: '' } : { accept: IMPORT_ACCEPT, multiple: true }) })
    input.addEventListener('change', () => { const list = Array.from(input.files || []); input.remove(); if (dir) importFiles(list, opt); else void offidiaRouteFiles(list, opt) }) // offidia documents to picker
    document.body.append(input)
    input.click() // Inside click (user gesture)
    return true
  }
  modal({ title: tt('Import'), body, actions: [{ label: tt('Cancel') }, { label: tt('From Notion…'), run: () => { void notionImportFlow({ parent: where.value || null }); return true } },
    { label: tt('From offidia…'), run: () => { offidiaPickFile({ parent: where.value || null }); return true } }, // Choose files, then pages (import-offidia.js)
    { label: tt('Choose folder…'), run: () => pick(true) }, { label: tt('Choose file…'), primary: true, run: () => pick(false) }] })
}
/** Dropped folders → File list with paths (relPath). Dot folders not opened (only counts whether .obsidian present).
 *  handles: same folders' handles (File System Access, promises) — used first if present. On file:// pages Chrome blocks
 *  old way (FileSystemDirectoryEntry.readEntries) with EncodingError. Unread gets reason in error */
async function importDirFiles(roots, handles = []) {
  const out = []
  let vault = false, error = ''
  const why = (err) => (err && err.message ? err.message : String(err))
  const hs = await Promise.all(handles)
  if (hs.length === roots.length && hs.every((x) => x && x.kind === 'directory')) {
    const walkH = async (hd, path) => {
      if (hd.kind === 'file') { const f = await hd.getFile(); f.relPath = path; out.push(f); return }
      if (hd.name.startsWith('.')) { if (hd.name === '.obsidian') vault = true; return }
      for await (const c of hd.values()) await walkH(c, path + '/' + c.name)
    }
    try { for (const hd of hs) await walkH(hd, hd.name); return { files: out, vault, error } } catch (err) { out.length = 0; vault = false; error = why(err) } // Retry old way
  }
  const read = (dir) => new Promise((ok) => {
    const r = dir.createReader(), all = []
    const step = () => r.readEntries((list) => { if (!list.length) ok(all); else { all.push(...list); step() } }, (err) => { error = error || why(err); ok(all) }) // 100 at a time
    step()
  })
  const walk = async (en, path) => {
    if (en.isFile) {
      const f = await new Promise((ok) => en.file(ok, (err) => { error = error || why(err); ok(null) }))
      if (f) { f.relPath = path; out.push(f) }
      return
    }
    if (en.name.startsWith('.')) { if (en.name === '.obsidian') vault = true; return }
    for (const c of await read(en)) await walk(c, path + '/' + c.name)
  }
  for (const en of roots) await walk(en, en.name)
  return { files: out, vault, error: out.length ? '' : error }
}
/** If window-dropped files importable, import them (images only inserted as blocks as before).
 *  Even dropped in view mode imports: import enters edit mode (connection notice), confirmed in preview before inserting */
function importDrop(e) {
  const files = Array.from(e.dataTransfer.files || [])
  // Folder (Obsidian vault · Markdown folder): items and handles must be received synchronously during drop handling
  const items = Array.from(e.dataTransfer.items || []).filter((it) => it.kind === 'file')
  const ens = items.map((it) => (it.webkitGetAsEntry ? it.webkitGetAsEntry() : null))
  const dirs = ens.filter((en) => en && en.isDirectory)
  if (dirs.length) {
    const handles = items.filter((_, i) => ens[i] && ens[i].isDirectory).map((it) => (it.getAsFileSystemHandle ? it.getAsFileSystemHandle().catch(() => null) : Promise.resolve(null)))
    // View mode: importFiles enters edit mode (connection notice)
    importDirFiles(dirs, handles).then(({ files: list, vault, error }) => {
      if (!list.length) { toast(error ? tt('Couldn’t read the folder: {error}', { error }) : tt('There are no files to import in the folder'), error ? 6000 : 2800); return }
      importFiles(list, { frontmatter: !!lsGet(IMPORT_KEY, {}).frontmatter, obsidian: vault })
    })
    return true
  }
  if (!files.some((f) => IMPORT_KINDS.test(extOf(f.name)))) return false
  void offidiaRouteFiles(files, { frontmatter: !!lsGet(IMPORT_KEY, {}).frontmatter }) // offidia documents to picker, rest to importFiles
  return true
}

