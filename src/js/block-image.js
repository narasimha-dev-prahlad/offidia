// ---- Images ------------------------------------------------------------------
function pickImages(cb) {
  const inp = h('input', { type: 'file', accept: 'image/*', multiple: true, ...(matchMedia('(hover: none)').matches ? { capture: 'environment' } : {}) })
  inp.addEventListener('change', () => cb(Array.from(inp.files || [])))
  inp.click()
}
function readAsDataURL(file) {
  return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsDataURL(file) })
}
/** Large photos shrunk before inserting — every byte goes inside this HTML file. */
async function shrink(dataUrl, type) {
  if (!/^image\/(png|jpeg|webp)$/.test(type)) return dataUrl
  const img = new Image()
  img.src = dataUrl
  await img.decode()
  const scale = Math.min(1, 1800 / Math.max(img.naturalWidth, img.naturalHeight))
  if (scale === 1 && dataUrl.length < 1.2e6) return dataUrl
  const c = document.createElement('canvas')
  c.width = Math.round(img.naturalWidth * scale)
  c.height = Math.round(img.naturalHeight * scale)
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height)
  const out = c.toDataURL(type === 'image/png' ? 'image/png' : 'image/webp', 0.86)
  return out.length < dataUrl.length ? out : dataUrl
}
async function fileToAsset(file) {
  const raw = await readAsDataURL(file)
  const data = await shrink(raw, file.type).catch(() => raw)
  const key = 'img-' + cyrb53(data).toString(36)
  if (!S.doc.assets[key] && !docRoom(data.length)) return '' // Exceeds size fitting one document: do not insert, ask about splitting (doc-split.js)
  S.doc.assets[key] = data
  return 'asset:' + key
}
async function insertImages(files, afterId) {
  if (isTrashView()) return
  const srcs = []
  for (const f of files) { const src = await fileToAsset(f); if (!src) break; srcs.push(src) }
  if (!srcs.length) return
  const nbs = srcs.map((src) => newBlock('image', { src }))
  commit(() => {
    const blocks = curPage().blocks
    const anchor = afterId && blockById(afterId)
    if (!anchor) { blocks.push(...nbs); return }
    for (const nb of nbs) setIndent(nb, indentOf(anchor))
    const i = blockIndex(anchor.id)
    if (anchor.type === 'p' && !htmlToText(anchor.html)) blocks.splice(i, 1, ...nbs)
    else blocks.splice(i + 1, 0, ...nbs)
  })
}
async function setImage(id, file) {
  const src = await fileToAsset(file)
  const b = blockById(id)
  if (b && src) commit(() => { b.src = src })
}
// Bring images from other sites (pasted from Notion etc.) into this file.
// Browser security: only when that site allows cross-origin reads (CORS). Otherwise leave as link and notify.
const isRemote = (src) => /^https?:/i.test(src || '')
async function fetchAsAsset(url) {
  try {
    const res = await fetch(url, { mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer' })
    if (res.ok) { const blob = await res.blob(); if (/^image\//.test(blob.type)) return await fileToAsset(blob) }
  } catch { /* Denied, network error */ }
  try { // Server hiding file type: read as image, try canvas transfer
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.referrerPolicy = 'no-referrer'
    img.src = url
    await img.decode()
    const c = document.createElement('canvas')
    c.width = img.naturalWidth
    c.height = img.naturalHeight
    c.getContext('2d').drawImage(img, 0, 0)
    const blob = await new Promise((res) => c.toBlob(res, 'image/png'))
    if (blob) return await fileToAsset(blob)
  } catch { /* Canvas tainted by cross-origin */ }
  return null
}
/** Notion image proxy (notion.so/image/<original address>) also retried with original address. */
function imageCandidates(url) {
  const out = [url]
  const m = url.match(/^https:\/\/(?:www\.)?notion\.so\/image\/([^?]+)/i)
  if (m) { try { const inner = decodeURIComponent(m[1]); if (/^https?:/i.test(inner)) out.push(inner) } catch { /* Ignore */ } }
  return out
}
const embedding = new Set()
/** Private files on sites like Notion copied via signed temporary addresses (usually expire within 1 hour). */
function isSignedUrl(u) { return /[?&](X-Amz-Signature|X-Amz-Expires|Expires|Signature|se|sig)=/i.test(u || '') }
async function embedRemoteImages(urls, missing = 0) {
  urls = [...new Set(urls.filter((u) => isRemote(u) && !embedding.has(u)))]
  if (!urls.length) return
  urls.forEach((u) => embedding.add(u))
  toast(tt('Embedding {n} images in this file…', { n: urls.length }), 10000)
  const got = new Map()
  try {
    await Promise.all(urls.map(async (u) => {
      for (const c of imageCandidates(u)) { const src = await fetchAsAsset(c); if (src) { got.set(u, src); return } }
    }))
  } finally { urls.forEach((u) => embedding.delete(u)) }
  // Document may have changed meanwhile, so find same address in current document and replace (no undo step created)
  const changed = []
  for (const p of S.doc.pages) for (const b of p.blocks) if (b.type === 'image' && got.has(b.src)) { b.src = got.get(b.src); if (p.id === S.pageId) changed.push(b) }
  if (got.size) { touched(); for (const b of changed) refreshRow(b) }
  const linked = urls.length - got.size, fail = linked + missing
  const signed = urls.filter((u) => !got.has(u) && isSignedUrl(u)).length
  if (fail) {
    const msg = [linked ? tt("Couldn't embed {n} images in this file because the source site doesn't allow it (kept as links).", { n: fail }) : tt("Couldn't embed {n} images in this file because the source site doesn't allow it.", { n: fail })]
    if (signed) msg.push(tt('{n} of them are temporary URLs that will expire soon.', { n: signed }))
    msg.push(tt('Copy and paste the image directly, or drag and drop the file, to embed it.'))
    toast(msg.join(' '), 9000)
  } else toast(tt('Embedded {n} images in this file', { n: got.size }))
}
/** Redraw one block line only (so other block carets untouched). */
function refreshRow(b) {
  const row = rowEl(b.id)
  if (!row) return
  const fresh = renderBlock(b, 0, S.mode === 'edit' && !pageLocked(), parseFloat(row.style.getPropertyValue('--indent')) || 0, !(PEEK && curPage().id === PEEK.hostId) && !pageLocked())
  fresh.classList.toggle('bsel', row.classList.contains('bsel'))
  row.replaceWith(fresh)
}

