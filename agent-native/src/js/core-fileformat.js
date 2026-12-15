// ---- File format: find document block / text splice --------------------------------
// indexOf instead of regex: find exact space-prefixed id attribute so lookalikes like data-id are not confused.
const DOC_ATTR = ` id="${DOC_BLOCK_ID}"`
function locateDocBlock(html) {
  const at = html.indexOf(DOC_ATTR)
  if (at < 0) return null
  const start = html.indexOf('>', at + DOC_ATTR.length)
  if (start < 0) return null
  const end = html.indexOf(SCRIPT_CLOSE, start + 1)
  if (end < 0) return null
  return { start: start + 1, end }
}
/** Doc-block body (HTML): empty→empty, none→null      */
function extractDocBlock(html) {
  const l = locateDocBlock(html)
  return l ? html.slice(l.start, l.end).replace(/\r\n/g, '\n').trim() : null
}
/** Swap doc block+<title> in shell; rest untouched */
function spliceDoc(html, body, title) {
  const l = locateDocBlock(html)
  if (!l) throw new Error(tt("Couldn't find the #{id} block", { id: DOC_BLOCK_ID }))
  return retitle(html.slice(0, l.start) + '\n' + body + '\n' + html.slice(l.end), title)
}
/** First <title> in HTML (before doc block; app-code export <title> later) */
function retitle(html, title) {
  const l = locateDocBlock(html), t0 = html.indexOf('<title>'), t1 = t0 < 0 ? -1 : html.indexOf('</title>', t0)
  return t0 >= 0 && t1 > t0 && (!l || t0 < l.start) ? html.slice(0, t0 + 7) + escapeHtml(title) + html.slice(t1) : html
}
let pristineHtml = ''
/** PRISTINE shell cloned at boot as HTML text with empty document block. Document inserted here when saving without file handle. Shell never changes, made once */
function pristineShell() {
  if (!pristineHtml) {
    const clone = PRISTINE.cloneNode(true)
    for (const el of clone.querySelectorAll('[data-transient]')) el.remove()
    clone.getElementById(DOC_BLOCK_ID).textContent = ''
    pristineHtml = '<!DOCTYPE html>\n' + clone.documentElement.outerHTML + '\n'
  }
  return pristineHtml
}
/** Saving without handle: HTML text with document in boot-cloned shell. Very large documents cannot be one text (RangeError): writers get Blob via docOutData */
function serializeFromPristine(doc) { return docOutText(docOut(pristineShell(), doc)) }

// ---- Large documents: images · files in asset blocks outside document block -------------------------------------------
// Document is always one HTML file. But browser (V8) strings cannot exceed 536,870,888 chars, so images · files in one document JSON (and HTML text containing it)
// would block saving and reading at that size. So documents whose written assets exceed DOC_LIMIT.inline put assets one by one right after document block in
// asset blocks (small documents keep them in document JSON "assets" as now — so humans·AI see just one block):
//   [document block]  script type="application/offidia+json" id=offidia-doc  { … no "assets" … }
//   [asset block]  script type="application/offidia+asset" data-key="img-1"  data:image/webp;base64,…   ← one asset per block, no blanks inside
//   (tags exactly as ASSET_TAG · assetBlock write them. Writing tag literally here would close app script there)
// One block holds one asset, so never hits limit. Saving writes pieces joined as Blob (docOutBlob — never joined into one string),
// and large files read in pieces too (readDocFile). At boot, read from DOM one by one (BOOT_ASSETS in core-base.js).
// Asset blocks follow right after document block (only blanks · newlines between): readers look only there. "<" in assets written as %3C (same meaning in data URLs).
// So document size is now memory-bound (DOC_LIMIT.max).
const ASSET_TAG = '<scr' + 'ipt type="' + ASSET_TYPE + '"'
const attrText = (s) => s.replace(/&(quot|lt|gt|amp);/g, (m, e) => ({ quot: '"', lt: '<', gt: '>', amp: '&' })[e])
const assetKeyOf = (tag) => { const m = / data-key="([^"]*)"/.exec(tag); return m ? attrText(m[1]) : '' }
/** One asset block (leading newline). "<" in asset as %3C: so block does not close itself or HTML parser falls into other state */
const assetBlock = (k, v) => '\n' + ASSET_TAG + ' data-key="' + escapeHtml(k) + '">' + (v.indexOf('<') < 0 ? v : v.replace(/</g, '%3C')) + SCRIPT_CLOSE
/**
 * HTML text → { body, assets, shell }. body: the document block's text (null if no block, '' if empty), assets: asset blocks (key → data URL),
 * shell: HTML with the document block emptied and asset blocks removed (the document goes back in here on save — docOut). With no block, shell is the received text unchanged.
 */
function splitDocHtml(html) {
  const l = locateDocBlock(html)
  if (!l) return { body: null, assets: {}, shell: html }
  const after = l.end + SCRIPT_CLOSE.length, assets = {}
  let i = after
  for (;;) {
    let j = i
    while (j < html.length && html.charCodeAt(j) <= 32) j++
    if (!html.startsWith(ASSET_TAG, j)) break
    const gt = html.indexOf('>', j), end = gt < 0 ? -1 : html.indexOf(SCRIPT_CLOSE, gt + 1)
    if (end < 0) break
    const k = assetKeyOf(html.slice(j, gt + 1)), v = html.slice(gt + 1, end)
    if (k && v) assets[k] = assetTrim(v)
    i = end + SCRIPT_CLOSE.length
  }
  return { body: html.slice(l.start, l.end).replace(/\r\n/g, '\n').trim(), assets, shell: html.slice(0, l.start) + html.slice(l.end, after) + html.slice(i) }
}
// whole: files larger than this not read as one text but scanned in chunks. One text would materialize file-sized string at once, and files over string limit unreadable at all
const DOC_READ = { whole: 64e6, chunk: 16 << 20 }
/**
 * File → same { body, assets, shell } as splitDocHtml. file: File · Blob, a cloud · server handle's file info (text() · blob()), or text.
 * o.assets === false skips asset blocks (when only checking which document it is). If a large file has no document block, shell is null.
 */
async function readDocFile(file, o = {}) {
  if (typeof file === 'string') return splitDocHtml(file)
  let blob = file
  if (!(file instanceof Blob)) {
    if (typeof file.blob === 'function' && !(file.size > 0 && file.size <= DOC_READ.whole)) blob = await file.blob()
    else return splitDocHtml(typeof file.text === 'function' ? await file.text() : new TextDecoder().decode(await file.arrayBuffer()))
  }
  return blob.size <= DOC_READ.whole ? splitDocHtml(await blob.text()) : scanDocBlob(blob, o.assets !== false)
}
/** Scan large file in chunks for document block · asset blocks · shell. All markers ASCII, searched as bytes; found ranges only converted to text */
async function scanDocBlob(blob, want) {
  const N = blob.size, dec = new TextDecoder()
  const bytes = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0))
  const A = bytes(DOC_ATTR), GT = bytes('>'), CL = bytes(SCRIPT_CLOSE), TAG = bytes(ASSET_TAG)
  let cs = 0, cu = new Uint8Array(0) // Buffered chunk: file range [cs, cs + cu.length)
  const load = async (pos) => { cs = pos; cu = new Uint8Array(await blob.slice(pos, Math.min(N, pos + DOC_READ.chunk)).arrayBuffer()) }
  const has = (pos, n) => pos >= cs && pos + n <= cs + cu.length
  const text = (a, b) => (has(a, b - a) ? dec.decode(cu.subarray(a - cs, b - cs)) : blob.slice(a, b).text())
  /** First file position of byte string P from pos. -1 if none */
  async function find(P, pos) {
    if (pos >= N) return -1
    if (!has(pos, P.length)) await load(pos)
    for (;;) {
      let i = pos - cs, next = cs + cu.length
      for (;;) {
        i = cu.indexOf(P[0], i)
        if (i < 0) break
        if (i + P.length > cu.length) { next = cs + i; break } // Straddled chunk end: reread from there
        let t = 1
        while (t < P.length && cu[i + t] === P[t]) t++
        if (t === P.length) return cs + i
        i++
      }
      if (cs + cu.length >= N) return -1
      pos = next
      await load(pos)
    }
  }
  async function startsAt(P, pos) {
    if (pos + P.length > N) return false
    if (!has(pos, P.length)) await load(pos)
    for (let t = 0; t < P.length; t++) if (cu[pos - cs + t] !== P[t]) return false
    return true
  }
  async function skipSpace(pos) {
    for (; pos < N; pos++) { if (!has(pos, 1)) await load(pos); if (cu[pos - cs] > 32) break }
    return pos
  }
  const none = { body: null, assets: {}, shell: null }
  const a = await find(A, 0), g = a < 0 ? -1 : await find(GT, a + A.length), end = g < 0 ? -1 : await find(CL, g + 1)
  if (end < 0) return none
  const start = g + 1, body = (await text(start, end)).replace(/\r\n/g, '\n').trim(), assets = {}
  let i = end + CL.length
  for (;;) {
    const j = await skipSpace(i)
    if (!(await startsAt(TAG, j))) break
    const gt = await find(GT, j), e = gt < 0 ? -1 : await find(CL, gt + 1)
    if (e < 0) break
    if (want) { const k = assetKeyOf(await text(j, gt + 1)), v = e > gt + 1 ? await text(gt + 1, e) : ''; if (k && v) assets[k] = assetTrim(v) }
    i = e + CL.length
  }
  return { body, assets, shell: (await text(0, start)) + SCRIPT_CLOSE + (await text(i, N)) }
}

// ---- Build HTML to save ----
/**
 * Prepare to put the document into a shell. shell: HTML to hold this document (document block may be empty or hold another document, as in a received new app — emptied and reused).
 * Returns: { big(assets in an asset block), shell(shell with document block emptied and title changed — F.shell), pre · post(before · after the document block's closing tag),
 *   body(document block text), keys · assets(what to put in), lastAssets(asset blocks to compare with the file), size(character count: text + assets) }
 * Joining into text is docOutText; data to save (text if small, Blob if large) is docOutData.
 */
function docOut(shell, doc) {
  const sh = retitle(splitDocHtml(shell).shell, doc.title), l = locateDocBlock(sh)
  if (!l) throw new Error(tt("Couldn't find the #{id} block", { id: DOC_BLOCK_ID }))
  const d = syncStripped(doc), keys = docAssetKeys(d)
  let total = 0
  for (const k of keys) total += d.assets[k].length
  const big = total > DOC_LIMIT.inline, body = docTextOf(d, big ? [] : keys), lastAssets = {}
  if (big) for (const k of keys) lastAssets[k] = d.assets[k]
  return { big, shell: sh, pre: sh.slice(0, l.start), post: sh.slice(l.end + SCRIPT_CLOSE.length), body, keys: big ? keys : [], assets: d.assets, lastAssets, size: body.length + (big ? total : 0) }
}
/** docOut → one HTML text. Very large documents cannot be one text (RangeError) */
function docOutText(o) {
  let s = o.pre + '\n' + o.body + '\n' + SCRIPT_CLOSE
  for (const k of o.keys) s += assetBlock(k, o.assets[k])
  return s + o.post
}
/** docOut → data to save: small documents text (as before), large documents Blob. File writes · downloads · uploads accept both */
async function docOutData(o) { return o.big ? docOutBlob(o) : docOutText(o) }
// Asset key → { v: asset, b: that asset block Blob }. Large documents rewrite whole file each save, unchanged assets reuse last Blob so
// byte conversion and browser handoff not repeated (browser writes file straight from Blob)
const ASSET_BLOBS = new Map()
async function docOutBlob(o) {
  const parts = [o.pre, '\n' + o.body + '\n' + SCRIPT_CLOSE], used = new Set()
  let fresh = 0
  try {
    for (const k of o.keys) {
      const v = o.assets[k]
      let c = ASSET_BLOBS.get(k)
      if (c && c.v === v) c.v = v // Same content (text may be freshly re-read): keep new text, release old
      else {
        c = { v, b: new Blob([assetBlock(k, v)]) }
        ASSET_BLOBS.set(k, c)
        // New copies piling up: wait until browser drains them, so byte copies made for writing do not pile in memory all at once
        if ((fresh += v.length) >= 64e6) { fresh = 0; await c.b.slice(0, 1).arrayBuffer() }
      }
      parts.push(c.b); used.add(k)
    }
  } catch (err) { ASSET_BLOBS.clear(); throw err }
  for (const k of [...ASSET_BLOBS.keys()]) if (!used.has(k)) ASSET_BLOBS.delete(k)
  parts.push(o.post)
  return new Blob(parts, { type: 'text/html' })
}
/** Byte size of data to save (text · Blob) */
const outBytes = (data) => (typeof data === 'string' ? new TextEncoder().encode(data).length : data.size)

// Size fitting one document (document JSON text plus images · file characters). Large documents store assets separately (above), unbound by one-string limit, so remaining limit is
// memory: whole document must sit in this tab memory, with brief copies while inserting · changing · saving. So tab JavaScript memory limit
// (Chrome performance.memory.jsHeapSizeLimit, about 4GB on 64-bit) half, or 1GB if unknown, never over 2GB. Guide to split before exceeding (doc-split.js).
// part: fill split-made new document only up to this much (room to write more later). warn: notify during editing at this size. inline: assets written larger than this go to asset blocks (above)
const DOC_LIMIT = { max: (() => { const m = (performance.memory && performance.memory.jsHeapSizeLimit) || 0; return m ? Math.min(2e9, Math.max(5e8, Math.floor(m / 2))) : 1e9 })(),
  part: 0.8, warn: 0.85, inline: 64e6 }
/** Document JSON text. One page one chunk, one block one line — easy for humans·AI to read and diff. noAssets: omit assets (when putting in asset blocks · comparing) */
function docText(doc, noAssets) {
  const d = syncStripped(doc) // Synced-block contents written only at original
  return docTextOf(d, noAssets ? [] : docAssetKeys(d))
}
/** Document JSON text (document d with synced blocks stripped, asset keys to embed) */
function docTextOf(d, keys) {
  const { format: _f, version, pages, assets, ...rest } = d
  const head = { format: FORMAT, version: version || 1, ...rest }
  const L = ['{']
  for (const [k, v] of Object.entries(head)) if (v !== undefined && !X_KEYS.includes(k)) L.push(`  ${JSON.stringify(k)}: ${JSON.stringify(v)},`)
  L.push('  "pages": [')
  pages.forEach((p, i) => {
    const { blocks, ...meta } = p
    L.push('    ' + JSON.stringify(meta).slice(0, -1) + ', "blocks": [')
    blocks.forEach((b, j) => L.push('      ' + JSON.stringify(b) + (j < blocks.length - 1 ? ',' : '')))
    L.push('    ]}' + (i < pages.length - 1 ? ',' : ''))
  })
  L.push('  ]' + (keys.length ? ',' : ''))
  if (keys.length) {
    L.push('  "assets": {')
    keys.forEach((k, i) => L.push(`    ${JSON.stringify(k)}: ${JSON.stringify(assets[k])}` + (i < keys.length - 1 ? ',' : '')))
    L.push('  }')
  }
  docTextExtras(L, d) // Trash·tpl·history
  L.push('}')
  // <: no closing script tag inside doc block    
  return L.join('\n').replace(/</g, '\\u003c')
}
function usedAssets(doc) {
  const used = new Set()
  const re = /"asset:([^"\\]+)"/g
  const s = JSON.stringify(doc.pages) + extraAssetText(doc) + (doc.emojis ? JSON.stringify(doc.emojis) : '') // User emoji pics   
    + (doc.icon ? JSON.stringify(doc.icon) : '') // Icon uploads  
    + (doc.people ? JSON.stringify(doc.people) : '') // Faces 
  let m
  while ((m = re.exec(s))) used.add(m[1])
  return used
}
/** Keys to write,in-doc order */
function docAssetKeys(doc) { const used = usedAssets(doc); return Object.keys(doc.assets || {}).filter((k) => used.has(k)) }
/** Asset char sum */
function docAssetTotal(doc) { let n = 0; for (const k of docAssetKeys(doc)) n += doc.assets[k].length; return n }
/** Same-doc check: JSON text + assets, compared singly (order-free)            */
function docSame(a, b) {
  const x = syncStripped(a), y = syncStripped(b)
  if (docTextOf(x, []) !== docTextOf(y, [])) return false
  const kx = docAssetKeys(x), ky = docAssetKeys(y)
  return kx.length === ky.length && kx.every((k) => y.assets[k] === x.assets[k])
}
/** Asset sets equal?     */
function sameAssets(a, b) {
  a = a || {}; b = b || {}
  const ka = Object.keys(a)
  return ka.length === Object.keys(b).length && ka.every((k) => b[k] === a[k])
}
