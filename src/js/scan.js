// ---- Photo scan: capture, compress, insert image, extract text with AI ------------------------------
// Touch devices use the native camera input. Desktop uses a small getUserMedia sheet with a file fallback.
// Image goes through fileToAsset (compressed, long side <= 1800) and existing sync uploads it to R2.
const SCAN_BUSY = new Set()
let SCAN_CAPTURE = false

function scanPageBlocked(p) {
  if (!p) return tt('No note is open')
  if (p.db) return tt("Can't add to a database note")
  if (p.folder) return tt("Can't add to a folder")
  if (pageLocked(p)) return tt('This note is locked')
  return ''
}

function scanBlocked() {
  if (isTrashView()) return tt('This note is in the trash')
  return aiInsertBlocked()
}

/** Live, unlocked page object; null after undo/redo, notebook switch, trash or lock. */
function scanLivePage(page) {
  if (!page) return null
  const live = pageById(page.id)
  if (!live || live !== page) return null
  return pageLocked(live) ? null : live
}

/** The block being edited, so the photo lands after it. */
function scanFocusedBlockId() {
  const a = document.activeElement
  const row = a && a.closest && a.closest('.blk[data-id]')
  return row ? row.dataset.id : null
}

function scanPickFile(capture, cb) {
  const inp = h('input', { type: 'file', accept: 'image/*', style: 'display:none' })
  if (capture) inp.setAttribute('capture', capture)
  const cleanup = () => inp.remove()
  inp.addEventListener('change', () => {
    const f = inp.files && inp.files[0]
    cleanup()
    if (f) cb(f)
  })
  inp.addEventListener('cancel', cleanup)
  document.body.append(inp)
  inp.click()
}

function scanGrabFrame(video) {
  if (!video.videoWidth || !video.videoHeight) return Promise.resolve(null)
  const c = document.createElement('canvas')
  c.width = video.videoWidth
  c.height = video.videoHeight
  c.getContext('2d').drawImage(video, 0, 0, c.width, c.height)
  return new Promise((resolve) => c.toBlob((blob) => resolve(blob ? new File([blob], 'photo.jpg', { type: 'image/jpeg' }) : null), 'image/jpeg', 0.92))
}

async function openScanCamera(onFile, onPick) {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { onPick(); return }
  let stream = null
  let shot = null
  const video = h('video', { class: 'scan-video', autoplay: true, playsinline: true, muted: true })
  const status = h('div', { class: 'scan-status' }, tt('Starting camera…'))
  const body = h('div', { class: 'scan-cam' }, video, status)
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false })
    video.srcObject = stream
    await video.play().catch(() => {})
    status.remove()
    const choice = await modal({
      title: tt('Take photo'),
      body,
      actions: [
        { label: tt('Cancel'), value: null },
        { label: tt('Choose file'), run: () => { onPick(); return 'file' } },
        { label: tt('Take photo'), primary: true, run: () => { shot = scanGrabFrame(video); return 'shot' } },
      ],
    })
    if (choice !== 'shot') return
    const file = await shot
    if (!file) { toast(tt("Couldn't take the photo")); return }
    onFile(file)
  } catch (e) {
    toast(tt('Could not start the camera'))
    onPick()
  } finally {
    if (stream) for (const t of stream.getTracks()) t.stop()
  }
}

/** Start the scan flow. anchorId: block to insert after (or replace when empty). */
async function scanPhoto(anchorId = null) {
  if (SCAN_CAPTURE) return
  SCAN_CAPTURE = true
  try {
    if (S.mode !== 'edit') {
      await enterEdit()
      if (S.mode !== 'edit') return
    }
    const why = scanBlocked()
    if (why) { toast(why); return }
    const pageId = S.pageId
    const anchor = anchorId || scanFocusedBlockId()
    const take = (file) => { void scanHandleFile(file, pageId, anchor) }
    if (matchMedia('(hover: none)').matches) { scanPickFile('environment', take); return }
    await openScanCamera(take, () => scanPickFile('', take))
  } finally { SCAN_CAPTURE = false }
}

async function scanImageOk(dataUrl) {
  if (!/^data:image\/(png|jpe?g|webp)[;,]/i.test(dataUrl)) return false
  const img = new Image()
  img.src = dataUrl
  try { await img.decode(); return true } catch { return false }
}

function scanPlaceholder() {
  const b = newBlock('p')
  b.html = escapeHtml(tt('Reading text…'))
  return b
}

function scanInsertBlocks(page, anchorId, blocks, replaceEmpty = false) {
  const i = anchorId ? blockIndex(anchorId, page) : -1
  const anchor = i >= 0 ? page.blocks[i] : null
  const empty = anchor && ((anchor.type === 'p' && !htmlToText(anchor.html)) || (anchor.type === 'image' && !resolveSrc(anchor.src)))
  if (empty && replaceEmpty) {
    for (const b of blocks) setIndent(b, indentOf(anchor))
    page.blocks.splice(i, 1, ...blocks)
    return
  }
  const pos = anchor ? subtreeEnd(page.blocks, i) : page.blocks.length
  const base = anchor ? indentOf(anchor) : 0
  for (const b of blocks) setIndent(b, indentOf(b) + base)
  page.blocks.splice(pos, 0, ...blocks)
}

function scanDropPlaceholder(page, id) {
  const live = scanLivePage(page)
  if (!live) return
  const j = blockIndex(id, live)
  if (j < 0) return
  live.blocks.splice(j, 1)
  touched()
  renderAll()
}

async function scanRunOcr(page, placeholderId, dataUrl) {
  const fail = (msg) => { scanDropPlaceholder(page, placeholderId); toast(msg) }
  let jpeg
  try { jpeg = await scanJpegDataUrl(dataUrl) } catch { fail(tt("Couldn't read this image")); return }
  let text
  try { text = await aiExtractImageText(jpeg) } catch (e) {
    fail(str(e && e.message) || tt("Couldn't read text from the image"))
    return
  }
  const live = scanLivePage(page)
  if (!live) return
  const pi = blockIndex(placeholderId, live)
  if (pi < 0) return
  const blocks = mdToBlocks(text, { join: true })
  if (!blocks.length) { fail(tt('No text found in the image')); return }
  const ind = indentOf(live.blocks[pi])
  for (const b of blocks) setIndent(b, indentOf(b) + ind)
  commit(() => { const j = blockIndex(placeholderId, live); if (j >= 0) live.blocks.splice(j, 1, ...blocks) })
}

async function scanHandleFile(file, pageId, anchorId) {
  const doc = S.doc
  const page = pageById(pageId)
  if (!page) { toast(tt('No note is open')); return }
  const why = scanPageBlocked(page)
  if (why) { toast(why); return }
  const had = new Set(Object.keys(doc.assets || {}))
  let src = ''
  try { src = await fileToAsset(file) } catch { toast(tt("Couldn't read this image")); return }
  if (!src) return // docRoom showed its own dialog
  if (S.doc !== doc) return
  const key = src.slice(6)
  const dropNew = () => { if (!had.has(key)) delete doc.assets[key] }
  const dataUrl = doc.assets[key] || ''
  const okImage = dataUrl ? await scanImageOk(dataUrl) : false
  if (S.doc !== doc) return
  if (!okImage) { dropNew(); toast(tt("Couldn't read this image")); return }
  if (S.mode !== 'edit') { dropNew(); toast(tt('Switch to edit mode to add to the note')); return }
  const target = pageById(pageId)
  if (!target) { dropNew(); toast(tt('No note is open')); return }
  const why2 = scanPageBlocked(target)
  if (why2) { dropNew(); toast(why2); return }
  const img = newBlock('image', { src })
  const ph = scanPlaceholder()
  commit(() => { scanInsertBlocks(target, anchorId, [img, ph], true) })
  await scanRunOcr(target, ph.id, dataUrl)
}

function scanImageData(b) {
  if (!b || !b.src) return ''
  if (b.src.startsWith('asset:')) return assetData(b.src.slice(6)) || ''
  return /^(data|blob):/i.test(b.src) ? resolveSrc(b.src) || '' : ''
}

async function scanExtractText(blockId) {
  if (SCAN_BUSY.has(blockId)) return
  SCAN_BUSY.add(blockId)
  try {
    if (S.mode !== 'edit') {
      await enterEdit()
      if (S.mode !== 'edit') return
    }
    const why = scanBlocked()
    if (why) { toast(why); return }
    const page = curPage()
    const b = page && blockById(blockId, page)
    if (!b || b.type !== 'image') return
    const dataUrl = scanImageData(b)
    if (!dataUrl) { toast(tt('No image to read')); return }
    const ph = scanPlaceholder()
    commit(() => { scanInsertBlocks(page, blockId, [ph], false) })
    await scanRunOcr(page, ph.id, dataUrl)
  } finally { SCAN_BUSY.delete(blockId) }
}
