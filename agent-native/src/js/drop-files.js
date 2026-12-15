// ---- Files dragged from outside: insert images, connect HTML files ---------------------------
let dropCover = null, coverTimer = 0
const hasFiles = (e) => !!e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files')
function showDropCover() {
  if (!dropCover) {
    dropCover = h('div', { class: 'drop-cover' }, S.mode === 'edit' ? tt('Drop images or files to add · Drop this HTML file to connect') : tt('Drop files or folders to import · Drop this HTML file to connect'))
    document.body.append(dropCover)
  }
  clearTimeout(coverTimer)
  coverTimer = setTimeout(hideDropCover, 250)
}
function hideDropCover() { clearTimeout(coverTimer); if (dropCover) { dropCover.remove(); dropCover = null } }
/** What to do with a dropped HTML file. 'connect' connectable file: the currently connected file . the file holding this document . an empty shell (offidia with empty document block) . an unreadable document (connection reports it).
 *  'doc' an offidia file holding another document . 'plain' ordinary HTML (no document block -- always imported, since it cannot connect) */
async function dropKind(handle) {
  if (F.handle && F.handle.isSameEntry && (await F.handle.isSameEntry(handle).catch(() => false))) return 'connect'
  let block
  try { block = (await readDocFile(await handle.getFile(), { assets: false })).body } catch { return 'connect' } // Only check which document it is: skip assets
  if (block === null) return 'plain'
  const disk = block ? parseDocText(block) : null
  return !block || !disk || disk.docId === S.doc.docId ? 'connect' : 'doc'
}
function onWindowDrop(e) {
  if (e.defaultPrevented || !hasFiles(e)) return
  e.preventDefault()
  hideDropCover()
  const items = Array.from(e.dataTransfer.items || []).filter((it) => it.kind === 'file')
  const htmlItem = items.find((it) => /\.html?$/i.test((it.getAsFile() || {}).name || ''))
  if (htmlItem && hasFsa && htmlItem.getAsFileSystemHandle) {
    const files = Array.from(e.dataTransfer.files || []) // Cleared when drop handling ends
    htmlItem.getAsFileSystemHandle().then(async (handle) => { // Must be loaded synchronously during drop handling
      if (!handle || handle.kind !== 'file') return
      // Ordinary HTML always, and another offidia document dropped while editing, is imported (offidia documents get a picker . in view mode importing enters edit mode).
      // This document's file . empty shell -> connect. In view mode, dropping another offidia document asks which side the connection should align to
      const kind = await dropKind(handle)
      if (kind === 'plain' || (kind === 'doc' && S.mode === 'edit')) { void offidiaRouteFiles(files, { frontmatter: !!lsGet(IMPORT_KEY, {}).frontmatter }); return }
      if (await adopt(handle, true)) setMode('edit') // What was done (connect . save . load) is reported by adopt
    })
    return
  }
  if (importDrop(e)) return // .md . .zip . .json . .csv ... are imported
  if (mediaDrop(e)) return
  const imgs = Array.from(e.dataTransfer.files || []).filter((f) => f.type.startsWith('image/'))
  if (!imgs.length) return
  if (S.mode !== 'edit') { toast(tt('Switch to edit mode to add images')); return }
  if (pageLocked()) { toast(tt('This note is locked. Unlock it to add images')); return }
  const row = e.target.closest && e.target.closest('.blk')
  insertImages(imgs, row ? row.dataset.id : null)
}

