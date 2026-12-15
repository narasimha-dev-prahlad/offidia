// ---- Finding cells . DB add event --------------------------------------------------------------
let lastDbRoot = null // Last clicked DB screen: { db, lk, inPage } -- when the same DB is shown in several places (linked view, behind the side pane), pick the cell at that spot
/** From startCellEdit: the cell just being edited. With inProps, the property area of the current page. null if not found (fall back to the existing search). */
function findCell(dbId, rowId, propId, inProps) {
  const q = `[data-row="${CSS.escape(rowId)}"][data-prop="${CSS.escape(propId)}"]`
  if (inProps) return (S.pageId === rowId && ui.page.querySelector('.db-props ' + q)) || null
  const L = lastDbRoot
  if (!L || L.db !== dbId) return null
  for (const root of document.querySelectorAll(`.db[data-db="${CSS.escape(dbId)}"]`)) {
    if ((root.dataset.lk || '') !== L.lk || ui.page.contains(root) !== L.inPage) continue
    const cell = root.querySelector(q)
    if (cell) return cell
  }
  return null
}
function bindDbExtras() {
  document.addEventListener('pointerdown', (e) => {
    const r = e.target.closest && e.target.closest('.db')
    if (r) lastDbRoot = { db: r.dataset.db, lk: r.dataset.lk || '', inPage: ui.page.contains(r) }
  }, true)
  // While a pane is open, Ctrl+Shift+J/K: next/previous row (before the editor's shortcut)
  document.addEventListener('keydown', (e) => {
    if (!PEEK || !(e.ctrlKey || e.metaKey) || !e.shiftKey || e.altKey || $('.modal-back')) return
    const k = (e.key || '').toLowerCase()
    if (k !== 'j' && k !== 'k') return
    e.preventDefault(); e.stopPropagation()
    peekMove(k === 'j' ? 1 : -1)
  }, true)
  // Starting to write on an empty row page clears the template notice
  ui.page.addEventListener('input', () => { const x = ui.page.querySelector('.db-tpl-hint'); if (x && ui.blocks && ui.blocks.textContent.trim()) x.remove() })
}

function addRootDatabase() {
  const pages = createDbPages(null, 'table', tt('New database'))
  commit(() => S.doc.pages.push(...pages), { render: false })
  go(pages[0].id, { focusTitle: 'select' })
}

// ---- Create from the slash menu ----------------------------------------------------------------
/** kind: table|board|list|gallery|calendar (inline) . page (full-page DB + link block) . csv (inline table from CSV) */
function createDbFromSlash(kind, b, el, empty) {
  if (kind === 'linked') { linkedFromSlash(b, el, empty); return }
  if (kind === 'csv') {
    commit(() => syncEditable(el), { render: false }) // Model state with the typed "/..." removed
    const blockId = b.id
    pickFile('.csv,.tsv,text/csv,text/plain', (text, f) => {
      const blk = blockById(blockId)
      if (!blk) return
      const [dbp] = createDbPages(S.pageId, 'table', f.name.replace(/\.(csv|tsv|txt)$/i, ''))
      dbp.db.props = dbp.db.props.filter((p) => p.type === 'title')
      commit(() => {
        const pages = S.doc.pages, desc = pageDescendants(S.pageId)
        pages.splice(pages.indexOf(desc.length ? desc[desc.length - 1] : curPage()) + 1, 0, dbp)
        if (isRich(blk.type) && !htmlToText(blk.html)) { convertBlock(blk, 'database'); blk.db = dbp.id }
        else insertAfter(blk.id, newBlock('database', { db: dbp.id }))
      })
      importCsv(dbp.id, text, { fresh: true })
    })
    return
  }
  const full = kind === 'page'
  const [dbp, ...rows] = createDbPages(S.pageId, full ? 'table' : kind, tt('New database'))
  const list = [dbp, ...rows]
  commit(() => {
    syncEditable(el)
    const pages = S.doc.pages, desc = pageDescendants(S.pageId)
    pages.splice(pages.indexOf(desc.length ? desc[desc.length - 1] : curPage()) + 1, 0, ...list)
    const type = full ? 'page' : 'database'
    if (empty) { convertBlock(b, type); if (full) b.page = dbp.id; else b.db = dbp.id }
    else insertAfter(b.id, newBlock(type, full ? { page: dbp.id } : { db: dbp.id }))
  }, { render: !full })
  if (full) { go(dbp.id, { focusTitle: 'select' }); return }
  const t = document.querySelector(`.db[data-db="${CSS.escape(dbp.id)}"] input.db-title`)
  if (t) { t.focus(); t.select() }
}

function bindDbEvents() {
  document.addEventListener('mousedown', (e) => { if (pop && !pop.el.contains(e.target) && !(menu && menu.el.contains(e.target))) closePop() }, true)
  ui.scroller.addEventListener('scroll', () => closePop(), { passive: true })
  window.addEventListener('resize', () => closePop())
  bindDbExtras()
}
