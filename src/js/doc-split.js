// ---- Document splitting: when a document nears the size limit (DOC_LIMIT) it can hold, move some pages to a new document (HTML file) ------------------------
// Large documents store pictures and files as asset blocks in separate chunks (core-fileformat.js), so they are not bound by a single string's limit. The remaining limit is memory:
// The whole document must fit in the tab's memory (DOC_LIMIT.max). Splitting is offered before reaching it, or when the document grows too slow to handle.
// There are several ways in, and one picker (splitPick) and one writer (splitWrite).
//  - While editing: when the size measured at save time passes DOC_LIMIT.warn, warn once (docSizeSeen -- sync-file.js . app-mode-save.js).
//    Adding a picture or file past the limit is refused with a prompt (docRoom). A failed save for size also prompts (docTooBig -- also opens from the status bar).
//    Also reachable from the document menu "Split document..." (splitFlow).
//  - Notion import: when everything read exceeds this document's remaining room, prompt before inserting (import-notion.js notionSplit).
// Picking: choose pages to move to the new document from the page tree (including subpages and database rows). Sensible defaults are preselected (splitAuto).
//   Pages to move are packed into new documents in tree order, each at most DOC_LIMIT.part (splitPack -- a subpage that fits in no single document is split finer).
// Writing: choose one folder and write an HTML file (app + document) per new document (browsers that cannot pick a folder download one by one). Both in the same folder, so
//   links between split documents join as 'file.html#p/page' (offidiaSubset's away). In a new document, a page whose parent is in another document keeps a parent placeholder
//   (title . icon, and for a database its properties . views). This document keeps a notice page with the same id where the top moved page was (database rows are only removed).
const SPLIT = { doc: '', len: -1, pending: 0, warned: '', asking: false } // Size while editing: measured document (docId) . character count (-1: not yet) . assets added since . documents already warned

/** Is this an error caused by the document being too large (string length limit -- the document JSON text itself passed the limit) */
function docTooBigErr(e) { return !!e && ((e.name === 'RangeError' && /string length/i.test(str(e.message))) || e.status === 413) } // Server 413 is the same too-large case
/** Measure the current document's size (document JSON text + characters of assets in use). Assets are not joined into one text. Infinity when it cannot even be made into text */
function docSizeExact() {
  SPLIT.doc = S.doc.docId
  try { SPLIT.len = docText(S.doc, true).length + docAssetTotal(S.doc) } catch (e) { if (!docTooBigErr(e)) throw e; SPLIT.len = Infinity }
  SPLIT.pending = 0
  return SPLIT.len
}
/** Size measured while saving. Near the limit, warn once per document */
function docSizeSeen(len) {
  SPLIT.doc = S.doc.docId; SPLIT.len = len; SPLIT.pending = 0
  if (len < DOC_LIMIT.max * DOC_LIMIT.warn || SPLIT.warned === S.doc.docId) return
  SPLIT.warned = S.doc.docId
  toastAction(tt('The document is now {size}, close to what one document can hold (about {max}). Split it before it goes over', { size: fmtBytes(len), max: fmtBytes(DOC_LIMIT.max) }),
    tt('Split…'), () => void splitFlow(), 15000)
}
/** Is there room for more assets (add text)? If not, refuse (false) and prompt about splitting */
function docRoom(add) {
  if (SPLIT.doc === S.doc.docId && SPLIT.len >= 0 && SPLIT.len + SPLIT.pending + add <= DOC_LIMIT.max) { SPLIT.pending += add; return true }
  if (docSizeExact() + add <= DOC_LIMIT.max) { SPLIT.pending += add; return true } // Past the estimate, measure exactly once (deleted pictures are not saved)
  void docTooBig('add')
  return false
}
/** The document reached its limit: prompt about splitting. why: 'add' (refused what was to be added) | 'save' (could not save) */
async function docTooBig(why) {
  if (SPLIT.asking) return
  SPLIT.asking = true
  try {
    const max = fmtBytes(DOC_LIMIT.max)
    const yes = await modal({ title: tt('Document is full'), body: h('div', null,
      h('p', null, why === 'save' ? tt('The document is larger than one document can hold (about {max}), so it could not be saved.', { max })
        : tt('Adding this would make the document larger than one document can hold (about {max}) and impossible to save, so it was not added.', { max })),
      h('p', null, tt('Move some notes to new documents (HTML files) to split it. Each moved note leaves a link to its file.'))),
    actions: [{ label: tt('Later') }, { label: tt('Split document…'), value: true, primary: true }] })
    if (yes) await splitFlow()
  } finally { SPLIT.asking = false }
}

// ---- Tree . size ----
const SPLIT_ASSET_RE = /"asset:([^"\\]+)"/g
const splitKeys = (v) => [...new Set([...JSON.stringify(v).matchAll(SPLIT_ASSET_RE)].map((m) => m[1]))]
/** Document (pages) -> tree to split. Item: { p, own(page character count), keys(assets in use), kids, up, depth, sub(size including descendants -- assets counted once), self(size of one page) }.
 *  assetLen(key): asset character count */
function splitModel(doc, assetLen) {
  const items = new Map(), roots = [], order = [], seen = new Set()
  for (const p of doc.pages) {
    const s = JSON.stringify(p)
    items.set(p.id, { p, own: s.length + 8, keys: [...new Set([...s.matchAll(SPLIT_ASSET_RE)].map((m) => m[1]))], kids: [], up: null, depth: 0 })
  }
  for (const it of items.values()) {
    const up = it.p.parent ? items.get(it.p.parent) : null
    if (up && up !== it) { it.up = up; up.kids.push(it) } else roots.push(it)
  }
  const walk = (it, d) => { if (seen.has(it)) return; seen.add(it); it.depth = d; order.push(it); for (const k of it.kids) walk(k, d + 1) }
  for (const r of roots) walk(r, 0)
  for (const it of items.values()) if (!seen.has(it)) { if (it.up) it.up.kids.splice(it.up.kids.indexOf(it), 1); it.up = null; roots.push(it); walk(it, 0) } // Parent cycle (normalization cuts it, but keep the guard)
  const len = (k) => assetLen(k) || 0
  for (let i = order.length - 1; i >= 0; i--) {
    const it = order[i], all = new Set(it.keys)
    let text = it.own
    for (const k of it.kids) { text += k.text; for (const x of k.all) all.add(x) }
    let a = 0
    for (const k of all) a += len(k)
    it.text = text; it.all = all; it.sub = text + a
    it.self = it.own + it.keys.reduce((n, k) => n + len(k), 0)
  }
  return { items, roots, order, len, home: doc.home }
}
/** Selected set (moved: id Set) -> per page whether it moves (children follow their parent) */
function splitEff(M, moved) {
  const eff = new Map()
  for (const it of M.order) eff.set(it.p.id, moved.has(it.p.id) || (!!it.up && eff.get(it.up.p.id)))
  return eff
}
/** Size remaining in this document: fixed (trash, version history and other non-page parts) + unmoved pages + their assets (counted once) */
function splitStay(M, eff, fixed) {
  let n = fixed
  const keys = new Set()
  for (const it of M.order) if (!eff.get(it.p.id)) { n += it.own; for (const k of it.keys) keys.add(k) }
  for (const k of keys) n += M.len(k)
  return n
}
/** Pages to move -> new documents [{ ids, size, tops }]. Packed in tree order; when one new document would pass DOC_LIMIT.part, move to the next.
 *  A child that fits in no single document carries only that page, and its children are packed one by one again (the child's document gets a parent placeholder) */
function splitPack(M, eff) {
  const cap = DOC_LIMIT.max * DOC_LIMIT.part, parts = []
  let cur = null
  const open = () => { cur = { ids: [], keys: new Set(), size: 0, tops: [] }; parts.push(cur) }
  const one = (it) => { cur.ids.push(it.p.id); cur.size += it.own; for (const k of it.keys) if (!cur.keys.has(k)) { cur.keys.add(k); cur.size += M.len(k) } }
  const tree = (it) => { one(it); for (const k of it.kids) tree(k) }
  const place = (it) => {
    if (cur && cur.size + it.sub <= cap) { cur.tops.push(it); tree(it); return }
    if (it.sub <= cap) { open(); cur.tops.push(it); tree(it); return }
    if (!cur || cur.size + it.self > cap) open()
    cur.tops.push(it)
    one(it)
    for (const k of it.kids) place(k)
  }
  for (const it of M.order) if (eff.get(it.p.id) && !(it.up && eff.get(it.up.p.id))) place(it)
  return parts
}
/** Initial selection. o.mode 'import': fill this document with o.target in tree order and move the rest.
 *  'edit': move largest first until the remaining size reaches o.target (the start page stays; oversized pages are chosen from their children) */
function splitAuto(M, o) {
  const moved = new Set()
  if (o.mode === 'import') {
    let left = o.target
    const fill = (it) => {
      if (it.sub <= left) { left -= it.sub; return }
      if (it.kids.length && it.self <= left) { left -= it.self; for (const k of it.kids) fill(k); return }
      moved.add(it.p.id)
    }
    for (const r of M.roots) fill(r)
    return moved
  }
  let need = splitStay(M, new Map(), o.fixed) - o.target
  const ups = new Set() // Ancestors of the selection: selecting them double-counts
  const under = (it) => { for (let q = it.up; q; q = q.up) if (moved.has(q.p.id)) return true; return false }
  const cands = M.order.filter((it) => it.p.id !== M.home && !it.p.tpl).sort((a, b) => b.sub - a.sub)
  for (const loose of [false, true]) {
    for (const it of cands) {
      if (need <= 0) break
      if (moved.has(it.p.id) || ups.has(it.p.id) || under(it)) continue
      if (!loose && it.kids.length && it.sub > need * 2) continue
      moved.add(it.p.id)
      need -= it.sub
      for (let q = it.up; q; q = q.up) ups.add(q.p.id)
    }
  }
  return moved
}
/** File name per new document (no extension): title of the top moved page (its database for a database row). Several -> '... and n', same name -> (2) ... */
function splitNames(M, parts, eff) {
  const topOf = (it) => { while (it.up && eff.get(it.up.p.id)) it = it.up; return it.up && isObj(it.up.p.db) ? it.up : it }
  const count = new Map()
  return parts.map((pt) => {
    const tops = [...new Set(pt.tops.map(topOf))]
    const t = fileSafe(str(tops[0].p.title).trim() || tt('Untitled')).slice(0, 80)
    const base = tops.length > 1 ? tt('{title} and {n} more', { title: t, n: tops.length - 1 }) : t
    const n = (count.get(base) || 0) + 1
    count.set(base, n)
    return n === 1 ? base : `${base} (${n})`
  })
}

// ---- Picking ----
/** Window for choosing what to split. o: { mode: 'edit' | 'import', room(size this document can keep), fixed, target(size to keep when picking sensibly), size(current size) }
 *  -> { eff, parts, stay } | null */
function splitPick(M, o) {
  let moved = splitAuto(M, o)
  const open = new Set(M.roots.length <= 3 ? M.roots.filter((r) => r.kids.length) : [])
  const vis = (it) => !it.p.tpl // Row templates go with the database
  const list = h('div', { class: 'ni-list oi-list sp-list', role: 'tree' }), sum = h('div', { class: 'sp-sum' })
  const boxes = new Map()
  let goBtn = null, state = null
  const below = (it) => { const out = []; const walk = (x) => { for (const c of x.kids) { out.push(c); walk(c) } }; walk(it); return out }
  const paint = (focus) => {
    const eff = splitEff(M, moved), some = new Map()
    for (let i = M.order.length - 1; i >= 0; i--) { const it = M.order[i]; some.set(it.p.id, it.kids.some((k) => moved.has(k.p.id) || some.get(k.p.id))) }
    const top = list.scrollTop
    list.textContent = ''
    boxes.clear()
    const walk = (it) => {
      const on = eff.get(it.p.id), box = h('input', { type: 'checkbox' })
      boxes.set(it, box)
      box.checked = on
      box.disabled = !!it.up && eff.get(it.up.p.id) // Moving a parent moves it along
      box.indeterminate = !on && some.get(it.p.id)
      box.addEventListener('change', () => { if (box.checked) { moved.add(it.p.id); for (const d of below(it)) moved.delete(d.p.id) } else moved.delete(it.p.id); paint(it) })
      const kids = it.kids.filter(vis), shut = !open.has(it)
      const tw = kids.length ? h('button', { type: 'button', class: 'oi-tw', 'aria-label': shut ? tt('Expand') : tt('Collapse'),
        onclick: (e) => { e.preventDefault(); e.stopPropagation(); if (shut) open.add(it); else open.delete(it); paint(it) } }, svgIcon(shut ? 'chevron-right' : 'chevron-down')) : h('span', { class: 'oi-tw' })
      list.append(h('label', { class: 'ni-item', role: 'treeitem', style: `--d:${it.depth}`, 'aria-expanded': kids.length ? String(!shut) : null }, tw, box,
        h('span', { class: 'ni-ic' }, iconNode(it.p.icon || defaultPageIcon(it.p))),
        h('span', { class: 'ni-name' }, it.p.title || tt('Untitled')),
        h('span', { class: 'ni-kind' }, (it.p.db ? tt('{n} rows', { n: kids.length }) + ' · ' : '') + fmtBytes(it.sub))))
      if (!shut) for (const k of kids) walk(k)
    }
    for (const r of M.roots) if (vis(r)) walk(r)
    list.scrollTop = top
    if (focus && boxes.has(focus)) boxes.get(focus).focus()
    const stay = splitStay(M, eff, o.fixed), parts = splitPack(M, eff)
    const over = stay > o.room, huge = parts.some((pt) => pt.size > DOC_LIMIT.max)
    state = { eff, parts, stay }
    sum.replaceChildren(...[ // replaceChildren puts null as the text "null": omit empties
      h('p', { class: over ? 'sp-bad' : null }, tt('Left in this document: {stay} / {room}', { stay: fmtBytes(stay), room: fmtBytes(o.room) }) + (over ? ' — ' + tt('move more') : '')),
      h('p', null, parts.length ? tt('Moves to {n} new documents: {sizes}', { n: parts.length, sizes: parts.map((pt) => fmtBytes(pt.size)).join(' · ') }) : tt('Choose notes to move.')),
      huge ? h('p', { class: 'sp-bad' }, tt('A single note is larger than one document can hold, so it cannot be split. Delete some of its files or turn them into links.')) : null].filter(Boolean))
    if (goBtn) goBtn.disabled = over || huge || (o.mode === 'edit' && !parts.length)
  }
  const fsa = typeof window.showDirectoryPicker === 'function'
  const body = h('div', { class: 'x-form cl-form ni-form sp-form' },
    h('p', { class: 'x-note' }, o.mode === 'import'
      ? tt('What was read from Notion is {size}, more than this document can take (about {room}). Choose items to move to new documents. The rest goes into this document.', { size: fmtBytes(o.size), room: fmtBytes(o.room) })
      : tt('This document is {size}; one document can hold about {max}. Choose notes to move to new documents.', { size: fmtBytes(o.size), max: fmtBytes(DOC_LIMIT.max) })),
    h('div', { class: 'x-row sp-tools' }, h('span', { class: 'x-note' }, tt('A chosen note moves with its sub-notes and database rows')),
      h('button', { type: 'button', class: 'sp-auto', onclick: () => { moved = splitAuto(M, o); paint() } }, tt('Choose for me'))),
    list, sum,
    h('p', { class: 'x-note' }, (fsa ? tt('The chosen notes are saved as new HTML files in one folder.') : tt('The chosen notes are downloaded as new HTML files, one at a time.')) + ' '
      + tt('If they are too large, they are split across several files. Kept in the same folder, the split documents link to each other, and this document keeps a link to the file in place of each moved note.')))
  paint()
  return modal({ title: o.mode === 'import' ? tt('Import in parts') : tt('Split document'), body,
    actions: [{ label: o.mode === 'import' ? tt('Stop') : tt('Cancel') }, { label: fsa ? tt('Choose folder and save…') : tt('Download in parts…'), primary: true, run: () => state }],
    onOpen: ({ el }) => { const m = $('.modal', el); if (m) m.classList.add('cl-modal', 'ni-modal', 'oi-modal', 'sp-modal'); goBtn = $('.acts .primary', el); paint() } })
}

// ---- Writing ----
/** Current document's file name (links returning from split documents). '' when unknown */
function splitHere() { return F.handle && !F.handle.cloud ? F.handle.name : !S.detached && /\.html?$/i.test(FILE_NAME) ? FILE_NAME : '' }
const splitHref = (file, id) => encodeURIComponent(file) + '#p/' + id
const splitFileOf = (href) => { try { return decodeURIComponent(href.split('#')[0]) } catch { return href } }
/** Placeholder page (same id). kind 'up': parent of a page whose parent is in another document, in the new document (properties . views for a database, so rows show),
 *  'moved': spot of a top moved page in this document. href: link to the file holding the body */
function splitStubPage(p, kind, href) {
  const q = { id: p.id, title: p.title, icon: p.icon || '', parent: p.parent || null, created: p.created || nowIso(), blocks: [] }
  if (kind === 'up' && p.db) q.db = p.db
  if (kind === 'up' && isObj(p.props)) q.props = p.props
  const text = kind === 'up' ? (p.db ? '' : tt("This note's content is in another document.")) : tt('This note was moved to a new document.')
  if (text) q.blocks.push(normalizeBlock({ type: 'callout', icon: kind === 'up' ? '📄' : '📦', html: escapeHtml(text) + (href ? ` <a href="${escapeHtml(href)}">${escapeHtml(splitFileOf(href))} ↗</a>` : '') }, uid('b')))
  return q
}
/** Document keeping only the chosen pages via offidiaSubset (away: pages in another file -> links). First, a database block pointing at a non-database placeholder becomes a subpage line */
function splitSubset(raw, ids, away, R) {
  const isDb = new Set(raw.pages.filter((p) => isObj(p.db)).map((p) => p.id)), has = new Set(raw.pages.map((p) => p.id))
  const src = (b, v) => (isObj(v) && v.db ? v.db : b.db)
  const fix = (b) => {
    if (b.type !== 'database' || !has.has(b.db) || isDb.has(b.db)) return b
    const views = Array.isArray(b.views) ? b.views.filter((v) => isDb.has(src(b, v))) : []
    if (views.length) return { ...b, db: src(b, views[0]), views }
    return { id: b.id, type: 'page', page: b.db, ...(b.indent ? { indent: b.indent } : {}) }
  }
  const pages = raw.pages.map((p) => (Array.isArray(p.blocks) && p.blocks.some((b) => fix(b) !== b) ? { ...p, blocks: p.blocks.map(fix) } : p))
  return offidiaSubset({ ...raw, pages }, ids, { emojis: true, away }, R)
}
/** One new document: those pages + parent placeholders. o: { doc(source -- emoji, members, icons), name, asset(keys) -> { key: data }, away } */
async function splitPartDoc(M, part, o) {
  const ids = new Set(part.ids), ups = new Set()
  for (const id of part.ids) for (let q = M.items.get(id).up; q && !ids.has(q.p.id); q = q.up) { ids.add(q.p.id); ups.add(q.p.id) }
  const keys = new Set()
  const pages = M.order.filter((it) => ids.has(it.p.id)).map((it) => {
    if (!ups.has(it.p.id)) { for (const k of it.keys) keys.add(k); return it.p }
    const q = splitStubPage(it.p, 'up', o.away(it.p.id))
    for (const k of splitKeys(q)) keys.add(k)
    return q
  })
  const emojis = Array.isArray(o.doc.emojis) && o.doc.emojis.length ? o.doc.emojis : null
  if (emojis) for (const k of splitKeys(emojis)) keys.add(k)
  const people = peopleOf(o.doc) // Members (person mentions . person properties . authors): offidiaSubset keeps only people this document points to
  if (people.length) for (const k of splitKeys(people)) keys.add(k)
  const icon = typeof o.doc.icon === 'string' && !o.doc.icon.startsWith('asset:') ? o.doc.icon : DOC_ICON_DEFAULT
  const raw = { docId: uuid(), title: o.name, icon, home: part.ids[0], modified: nowIso(), ...(emojis ? { emojis } : {}), ...(people.length ? { people } : {}), pages, assets: await o.asset([...keys]) }
  return splitSubset(raw, ids, o.away, { skipped: [] })
}
/** Write the new documents as chosen. o: { doc, asset, from(this document's file name), prog(progress window) } -> { files, where(page id -> file), dir, sizes } | null (cancelled) */
async function splitWrite(M, plan, o) {
  const { parts, eff } = plan
  if (!parts.length) return { files: [], where: new Map(), dir: '', sizes: [] }
  const names = splitNames(M, parts, eff)
  let dir = null
  if (typeof window.showDirectoryPicker === 'function') {
    try { dir = await window.showDirectoryPicker({ id: PICKER_ID, mode: 'readwrite' }) } catch (err) { if (err && err.name === 'AbortError') return null; throw err }
    const taken = new Set()
    for (let i = 0; i < names.length; i++) { // Files already in the folder are never overwritten
      let n = names[i], k = 2
      while (taken.has(n.toLowerCase()) || (await dir.getFileHandle(n + '.html').then(() => true, () => false))) n = `${names[i]} ${k++}`
      taken.add(n.toLowerCase())
      names[i] = n
    }
  }
  const files = names.map((n) => n + '.html'), where = new Map()
  parts.forEach((pt, i) => { for (const id of pt.ids) where.set(id, files[i]) })
  for (let i = 0; i < parts.length; i++) {
    await o.prog.set(tt('Saving new document {i} / {n}… · {name}', { i: i + 1, n: parts.length, name: files[i] }), Math.min(0.95, 0.05 + (0.9 * i) / parts.length))
    const away = (id) => { const f = where.get(id); return f ? (f === files[i] ? null : splitHref(f, id)) : o.from && M.items.has(id) ? splitHref(o.from, id) : null }
    const html = await docOutData(docOut(pristineShell(), await splitPartDoc(M, parts[i], { doc: o.doc, name: names[i], asset: o.asset, away }))) // Large documents become Blob
    if (dir) {
      const fh = await dir.getFileHandle(files[i], { create: true }), w = await fh.createWritable()
      try { await w.write(html) } catch (err) { try { await w.abort() } catch { /* Ignore */ } throw err }
      await w.close()
    } else if (!(await splitDownload(html, files[i], i, parts.length))) return null
  }
  return { files, where, dir: dir ? dir.name : '', sizes: parts.map((pt) => pt.size) }
}
/** Browser that cannot pick a folder: download one by one (asked each time, so several downloads are not blocked) */
async function splitDownload(html, name, i, n) {
  const ok = await modal({ title: tt('New document {i} / {n}', { i: i + 1, n }), body: tt('Downloading ‘{name}’. Keep the split documents in the same folder so their links work.', { name }),
    actions: [{ label: tt('Cancel') }, { label: tt('Download'), value: true, primary: true }] })
  if (!ok) return false
  const a = h('a', { href: URL.createObjectURL(new Blob([html], { type: 'text/html' })), download: name })
  document.body.append(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
  return true
}
/** What stays in this document: unmoved pages + notice pages at the spots of top moved pages (same id -- links to that page . subpage lines pointing there continue).
 *  Database rows . row templates are removed without placeholders. -> { keep(id Set), stubs(id -> notice page), away } */
function splitRest(M, plan, out) {
  const { eff } = plan, keep = new Set(), stubs = new Map()
  const away = (id) => (out.where.has(id) ? splitHref(out.where.get(id), id) : null)
  for (const it of M.order) {
    const id = it.p.id
    if (!eff.get(id)) { keep.add(id); continue }
    if (it.up && eff.get(it.up.p.id)) continue
    if (it.p.tpl || (it.up && isObj(it.up.p.db))) continue
    stubs.set(id, splitStubPage(it.p, 'moved', away(id)))
    keep.add(id)
  }
  return { keep, stubs, away }
}

// ---- While editing: document menu "Split document..." . when full ----
async function splitFlow() {
  if (importBusy() || !needEdit()) return null
  endRun()
  const extra = [S.doc.trash || null, S.doc.templates || null, histForSave(S.doc), S.doc.emojis || null, S.doc.people || null] // What stays in this document from outside the pages
  const fixed = splitKeys(extra).reduce((n, k) => n + str(S.doc.assets[k]).length, 0) + JSON.stringify(extra).length
  const M = splitModel(S.doc, (k) => str(S.doc.assets[k]).length)
  const size = splitStay(M, new Map(), fixed)
  const plan = await splitPick(M, { mode: 'edit', room: DOC_LIMIT.max, fixed, target: DOC_LIMIT.max * 0.7, size })
  if (!plan) return null
  const prog = importProgress(tt('Splitting document'))
  let out
  try {
    out = await splitWrite(M, plan, { doc: S.doc, from: splitHere(), prog, asset: async (keys) => Object.fromEntries(keys.filter((k) => S.doc.assets[k]).map((k) => [k, S.doc.assets[k]])) })
  } catch (err) {
    prog.close()
    console.error(err)
    toast(tt("Couldn't save the split documents: {error}", { error: err && err.message ? err.message : err }), 8000)
    return null
  }
  if (!out) { prog.close(); toast(tt('Split canceled. The document was not changed')); return null }
  await prog.set(tt('Removing the moved notes from this document…'), 0.97)
  const { keep, stubs, away } = splitRest(M, plan, out)
  commit(() => {
    const sub = splitSubset({ ...S.doc, assets: {}, pages: S.doc.pages.map((p) => stubs.get(p.id) || p) }, keep, away, { skipped: [] })
    S.doc.pages = sub.pages
    if (!S.doc.pages.some((p) => p.id === S.doc.home)) S.doc.home = S.doc.pages[0].id
  }, { render: false })
  dbCacheClear()
  prog.close()
  go(pageById(S.pageId) ? S.pageId : S.doc.home, { replace: true })
  const after = splitStay(splitModel(S.doc, (k) => str(S.doc.assets[k]).length), new Map(), fixed)
  await modal({ title: tt('Document split'), body: h('div', null,
    h('p', null, out.dir ? tt('Saved {n} new documents in the ‘{dir}’ folder.', { n: out.files.length, dir: out.dir }) : tt('Downloaded {n} new documents.', { n: out.files.length })),
    h('ul', null, out.files.map((f, i) => h('li', null, `${f} · ${fmtBytes(out.sizes[i])}`))),
    h('p', null, tt('This document went from {before} to {after}. Each moved note was replaced with a link to its file (Ctrl+click to open it in edit mode).', { before: fmtBytes(size), after: fmtBytes(after) })),
    h('p', { class: 'x-note' }, tt('Undo (Ctrl+Z) reverts the changes to this document. The saved files stay.'))) })
  return { files: out.files, dir: out.dir }
}
