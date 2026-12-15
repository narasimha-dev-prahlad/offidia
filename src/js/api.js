// ---- Script API: for agents and tools ------------------------------------------------
// Document returned by doc(): { format, version, docId, title, home, modified, pages, assets, trash?, trashDays?, templates?, history? }
//  - pages[]: { id, title, icon, parent, blocks, created?, updated?, cover?, coverPos?, font?, smallText?, fullWidth?, locked?, fav?, comments?, db?, props?, tpl?, tplEdit? }
//  - trash · templates · history are stored separately from live pages (trash/template pages are not in pages). See header comment of "Trash · Page templates · Version history: shared".
//  - Added API (xApi): isTrashed(id) · livePages() · trash.{list, add, restore, purge, empty, days} ·
//    templates.{list, saveFrom, create, apply, rename, remove} · history.{list, save, restore, remove, clear, bytes}
window.offidia = Object.freeze({
  version: APP_VERSION,
  doc: () => JSON.parse(JSON.stringify(S.doc)),
  docText: () => docText(S.doc),
  // Saving gives whole HTML to be written as one text. Large documents (asset blocks) same shape, but exceeding one-text limit (about 530 million chars) throws RangeError
  serialize: () => docOutText(docOut(F.shell || pristineShell(), S.doc)),
  /** Replace whole document (undoable). Without docId keeps current. false on failure. */
  loadDoc(json) {
    let raw = json
    if (typeof raw === 'string') { try { raw = JSON.parse(raw) } catch { return false } }
    const d = normalizeDoc(raw)
    if (!d) return false
    if (!(isObj(raw) && raw.docId)) d.docId = S.doc.docId
    endRun(); checkpoint()
    d.assets = { ...S.doc.assets, ...d.assets }
    S.doc = d
    if (!pageById(S.pageId)) S.pageId = d.home
    touched(); renderAll()
    return true
  },
  /** Connect to file handle already granted write permission (no prompt). */
  attachHandle: (handle) => adopt(handle, false),
  flush: () => flush(),
  /** Export file list [{name, data}] — o: { format: 'md'|'html', scope: 'page'|'subtree'|'all', images, csv } (does not download) */
  exportFiles: (o) => exportBuild(exportOpts(o)),
  /** Run export (download · PDF opens print window) */
  export: (o) => runExport(o),
  /** Import File array (one undo) → { pages, databases, rows, images, skipped } */
  importFiles: (files, opt) => importFiles(files, opt),
  /** Import via Notion API (one undo) — opt: { token, parent?, bodies?, only?: [Notion ids] } → { pages, databases, rows, files, skipped, requests } | null */
  importNotion: (opt) => notionImportApi(opt),
  /** Fetch pages chosen in another offidia document (one undo) — src: File | HTML · JSON text | document object,
   *  opt: { parent?, only?: [page ids — including their descendants], templates?, emojis? } → { pages, databases, rows, templates, emojis, skipped } | null */
  importOffidia: (src, opt) => offidiaImportApi(src, opt),
  zip: (files) => zipBuild(files),
  ...xApi(), // isTrashed · livePages · trash · templates · history
  setMode: (m) => (m === 'edit' ? enterEdit() : exitEdit()),
  status: () => ({ mode: S.mode, connected: !!F.handle, file: F.handle ? F.handle.name : null, cloud: F.handle && F.handle.cloud ? F.handle.cloud : null, dav: !!(F.handle && F.handle.dav), mongo: !!(F.handle && F.handle.mongo), dirty: dirty(),
    conflict: F.conflict ? F.conflict.kind : null, error: F.error ? String(F.error) : null, rev: S.rev, savedRev: S.savedRev, detached: S.detached }),
  /** FCM push token (null before registration) and start registration. Sending server sends with this token. */
  pushToken: () => fcmToken(),
  pushRegister: () => fcmInit(),
})

void boot()
