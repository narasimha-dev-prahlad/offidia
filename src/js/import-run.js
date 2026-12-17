// ---- Import run (shared): progress window · collapse · live preview · pre-insert check · result ----------------------------------------
// All imports (files · zip · Obsidian vault · Word · Evernote · CSV · offidia documents (whole · selected), Notion API) run in same frame.
//  - importStart(title, o)     One at a time (IMPORT_RUN). Progress window "Collapse" becomes bar in screen corner; document editable meanwhile.
//                             o.source(): preview source — view pages read so far read-only via "Preview" (importPreview)
//                             o.onCancel · o.label · o.stopping: cancel button (importProgress)
//  - importBusy()             If already importing, expand that window, notify, then true (new import not started)
//  - importReady(run, parent)   Check just before inserting: same document? · edit mode? (enter if not) · insert parent still there? (top if not)
//  - importFinish(run, r)     Done: if collapsed do not move spot, bar becomes "Done" (view result); if expanded go to first page and result window
//  - importStop(run)          Failure · cancel: close progress window and preview
// Preview source (source): {
//   list()           → [{ id, up(parent id | ''), title, icon, kind: 'page' | 'db' | 'row' | 'folder', done(fully read), n(redraw when changed),
//                         rows?(database row count — else child count) }] in read order
//   view(item)       → body block list (drawn read-only. _pv: item id to go to on click). Database · folder get child list below
//   jump(item, el)   → item id pointed by clicked link in body | ''
//   assets           → assets not yet inserted into document (key → data) | null }
let IMPORT_RUN = null

/** Progress window. With onCancel, cancel button appears (called once on click, text after unchanged).
 *  o.label · o.stopping: button name and text after click (default "Cancel" · "Cancelling…"). set(text, ratio, sub-line): sub-line below bar (remaining time etc.).
 *  o.collapse: "Collapse" button — window shrinks to small bar in screen corner so document editable during import (click bar to expand).
 *  o.preview(): function Preview button calls. finish(text, button name, click action): collapsed → bar becomes "Ends" look and true (expanded false) */
function importProgress(title, onCancel = null, o = {}) {
  const msg = h('p', { class: 'x-msg' }, tt('Preparing…')), fill = h('i'), sub = h('p', { class: 'x-note x-eta', hidden: true })
  let stopped = false, folded = false, lastFrac = 0, lastNote = ''
  const pillText = h('span', { class: 'imp-n' }), pillFill = h('i'), pillTitle = h('span', { class: 'imp-t' }, title)
  const pvBtn = (cls) => (o.preview ? h('button', { type: 'button', class: cls, title: tt('Preview the notes being imported'), onclick: () => o.preview() }, svgIcon('eye'), cls === 'imp-pv' ? null : ' ' + tt('Preview')) : null)
  const pillMain = h('button', { type: 'button', class: 'imp-main', title: tt('Expand the progress window'), onclick: () => unfold() }, pillTitle, pillText, h('span', { class: 'imp-bar' }, pillFill))
  const pill = h('div', { class: 'imp-pill', role: 'status' }, pillMain, pvBtn('imp-pv'))
  const acts = onCancel || o.collapse || o.preview ? h('div', { class: 'acts' },
    pvBtn('imp-pv-wide'),
    o.collapse ? h('button', { type: 'button', class: 'imp-fold', title: tt('Collapse this window and keep editing while importing'), onclick: () => fold() }, svgIcon('minimize-2'), ' ' + tt('Collapse')) : null,
    onCancel ? h('button', { type: 'button', onclick: (e) => {
      if (stopped) return
      stopped = true; e.currentTarget.disabled = true; msg.textContent = o.stopping || tt('Canceling…'); onCancel()
    } }, o.label || tt('Cancel')) : null) : null
  const back = h('div', { class: 'modal-back' }, h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true' }, h('h2', null, title), msg, h('div', { class: 'x-bar' }, fill), sub, acts))
  document.body.append(back)
  const paintPill = () => {
    const pct = Math.round(lastFrac * 100) + '%', eta = lastNote.split(' · ').filter((x) => !/\d+ \/ \d/.test(x)).join(' · ') // Remaining time only, no "n / total"
    pillText.textContent = eta ? pct + ' · ' + eta : pct
    pillFill.style.width = pct
  }
  const fold = () => { if (folded) return; folded = true; back.remove(); paintPill(); document.body.append(pill) }
  const unfold = () => { if (!folded) return; folded = false; pill.remove(); document.body.append(back) }
  let last = 0
  return {
    async set(text, frac, note) {
      if (!stopped) msg.textContent = text
      if (note !== undefined) { sub.textContent = note || ''; sub.hidden = !note; lastNote = note || '' }
      lastFrac = Math.max(0, Math.min(1, frac))
      fill.style.width = Math.round(lastFrac * 100) + '%'
      if (folded) paintPill()
      // Chance for screen to draw. Hidden tab has nothing to draw, and consecutive timers slowed by Chrome to once a minute (intensive throttling) nearly stops import
      if (!document.hidden && performance.now() - last > 50) { await new Promise((r) => setTimeout(r)); last = performance.now() }
    },
    get folded() { return folded },
    unfold: () => unfold(),
    finish(text, label, run) {
      if (!folded) return false
      pill.textContent = ''
      pill.classList.add('done')
      pill.append(h('button', { type: 'button', class: 'imp-main', onclick: () => { pill.remove(); run() } }, h('span', { class: 'imp-t' }, svgIcon('check'), ' ', text), h('span', { class: 'imp-n' }, label)),
        h('button', { type: 'button', class: 'imp-pv', title: tt('Close'), onclick: () => pill.remove() }, svgIcon('x')))
      return true
    },
    close: () => { back.remove(); if (!pill.classList.contains('done')) pill.remove() },
  }
}

function importBusy() {
  if (!IMPORT_RUN) return false
  IMPORT_RUN.prog.unfold()
  toast(tt('An import is already running'))
  return true
}
function importStart(title, o = {}) {
  const run = { docId: S.doc.docId, pv: null, source: o.source || null }
  run.prog = importProgress(title, o.onCancel || null, { label: o.label, stopping: o.stopping, collapse: true, preview: run.source ? () => importPreview(run) : null })
  IMPORT_RUN = run
  return run
}
/** Check just before inserting (may have changed while collapsed editing: other document opened, view mode switched, insert spot deleted). Parent id to insert under | null. Error if cannot insert */
async function importReady(run, parent) {
  const stale = (msg) => Object.assign(new Error(msg), { quiet: true }) // Caused by user action: notification only (not left as console error)
  if (S.doc.docId !== run.docId) throw stale(tt('Another document was opened during the import, so nothing was added'))
  if (S.mode !== 'edit') { await enterEdit(); if (S.mode !== 'edit') throw stale(tt("Couldn't add to the document because it isn't in edit mode")) }
  if (run.pv) run.pv.close()
  const at = pageById(parent)
  return parent && at && !at.db && !isRowPage(at) ? parent : null
}
function importStop(run) {
  if (IMPORT_RUN === run) IMPORT_RUN = null
  if (run.pv) run.pv.close()
  run.prog.close()
}
/** r: { title(result window title), first(first inserted page id), parent(inserted under), summary(was collapsed) → result window Promise } */
async function importFinish(run, r) {
  if (IMPORT_RUN === run) IMPORT_RUN = null
  if (run.pv) run.pv.close()
  // If collapsed and editing, do not move spot: redraw sidebar only (page too if insert spot is current page), view result from corner bar
  if (run.prog.finish(r.title, tt('View result'), () => r.summary(true))) {
    if (r.parent && r.parent === S.pageId) renderAll(); else renderTree()
    return
  }
  run.prog.close()
  if (r.first && pageById(r.first)) go(r.first); else renderAll()
  await r.summary(false)
}
/** Result window: if was collapsed, include "Open" (to first inserted page) */
function importSummary(title, body, first, folded) {
  return modal({ title, body, actions: folded && first && pageById(first) ? [{ label: tt('Close') }, { label: tt('Open'), primary: true, run: () => { if (pageById(first)) go(first); return true } }] : undefined })
}

// ---- Preview during import (read-only): page tree and bodies read so far. Reflects new reads every second ----
/** Line in body pointing to child page · database (click goes to that item) */
const ipvLine = (b, text, id) => ({ id: b.id, type: 'p', html: escapeHtml(text), ...(b.indent ? { indent: b.indent } : {}), _pv: id || '' })
function importPreview(run) {
  if (run.pv || !run.source) return
  const src = run.source()
  const P = openPanel(tt('Notes being imported'), 'ipv')
  const tree = h('div', { class: 'ipv-tree' }), view = h('div', { class: 'ipv-view' })
  P.body.append(h('p', { class: 'x-note ipv-note' }, tt('Shows the notes read so far, read-only. They are added to the document all at once when reading finishes.')), h('div', { class: 'ipv-split' }, tree, view))
  EXTRA_ASSETS = src.assets || null // Images · files not yet inserted into document
  let sel = '', sigT = '', sigV = '', items = [], byId = new Map(), kids = new Map(), tops = []
  const open = new Map() // Expanded in tree (databases collapsed at first)
  const isOpen = (it) => (open.has(it.id) ? open.get(it.id) : it.kind !== 'db')
  const icon = (it) => h('span', { class: 'ipv-ic' }, it.icon ? iconNode(it.icon) : it.kind === 'db' ? '🗃️' : it.kind === 'folder' ? '📁' : '📄')
  const busy = (it) => (it.done ? null : h('span', { class: 'ipv-busy' }, tt('Reading')))
  const name = (it) => it.title || tt('Untitled')
  const pick = (id) => { sel = id; sigT = sigV = ''; view.scrollTop = 0; paint() }
  const load = () => {
    items = src.list()
    byId = new Map(items.map((it) => [it.id, it]))
    kids = new Map(); tops = []
    for (const it of items) {
      if (!it.up || !byId.has(it.up)) { tops.push(it); continue }
      if (!kids.has(it.up)) kids.set(it.up, [])
      kids.get(it.up).push(it)
    }
  }
  const paintTree = () => {
    const sig = [items.length, items.filter((it) => it.done).length, sel, [...open].join()].join('|')
    if (sig === sigT) return
    sigT = sig
    const top = tree.scrollTop
    tree.textContent = ''
    const walk = (it, depth) => {
      const list = kids.get(it.id) || [], shut = !isOpen(it)
      tree.append(h('div', { class: 'ipv-item' + (it.id === sel ? ' on' : ''), style: `--d:${depth}`, onclick: () => pick(it.id) },
        list.length ? h('button', { type: 'button', class: 'ipv-tw', 'aria-label': shut ? tt('Expand') : tt('Collapse'), onclick: (e) => { e.stopPropagation(); open.set(it.id, shut); paint() } }, svgIcon(shut ? 'chevron-right' : 'chevron-down')) : h('span', { class: 'ipv-tw' }),
        icon(it), h('span', { class: 'ipv-name' }, name(it)),
        it.kind === 'db' ? h('span', { class: 'ipv-kind' }, tt('{n} rows', { n: it.rows != null ? it.rows : list.length })) : null, busy(it)))
      if (!shut) for (const c of list) walk(c, depth + 1)
    }
    for (const it of tops) walk(it, 0)
    if (!tops.length) tree.append(h('p', { class: 'x-note' }, tt('No notes read yet')))
    tree.scrollTop = top
  }
  const paintView = () => {
    const it = byId.get(sel) || items[0]
    const list = it ? kids.get(it.id) || [] : []
    const sig = it ? [it.id, it.n, !!it.done, list.length, list.filter((c) => c.done).length].join('|') : ''
    if (sig === sigV) return
    const keep = it && sigV.split('|')[0] === it.id ? view.scrollTop : 0
    sigV = sig
    view.textContent = ''
    if (!it) { view.append(h('p', { class: 'x-note' }, tt('No notes read yet'))); return }
    const up = it.up && byId.get(it.up)
    view.append(h('div', { class: 'ipv-head' },
      up ? h('button', { type: 'button', class: 'ipv-up', onclick: () => pick(up.id) }, svgIcon('arrow-left'), ' ', name(up)) : null,
      h('h1', null, icon(it), ' ', h('span', { class: 'ipv-h' }, name(it)), busy(it))))
    const blocks = src.view(it) || []
    if (blocks.length) view.append(roBlocks(blocks, (el, b) => { if (b._pv) { el.dataset.pv = b._pv; el.classList.add('ipv-link') } }))
    const lists = it.kind === 'db' || it.kind === 'folder'
    if (lists && list.length) view.append(h('div', { class: 'ipv-rows' }, list.map((c) => h('button', { type: 'button', class: 'ipv-row', onclick: () => pick(c.id) }, icon(c), h('span', { class: 'ipv-name' }, name(c)), busy(c)))))
    if (!blocks.length && !(lists && list.length)) {
      view.append(h('p', { class: 'x-note' }, it.kind === 'db' ? (it.done ? tt('No rows') : tt('Reading rows…')) : it.done ? tt('The note is empty') : tt('Reading the note…')))
    }
    view.scrollTop = keep
  }
  // Clicking child page · database lines and links · mentions goes to that item (received before read-only list blocks clicks)
  view.addEventListener('click', (e) => {
    const it = byId.get(sel) || items[0], el = e.target.closest('[data-pv]')
    const id = el ? el.dataset.pv : it && e.target.closest('a') ? src.jump(it, e.target) : ''
    if (id && byId.has(id)) { e.preventDefault(); e.stopPropagation(); pick(id) }
  }, true)
  const paint = () => { load(); paintTree(); paintView() }
  paint()
  const timer = setInterval(paint, 1000)
  const close0 = P.close
  P.close = () => { clearInterval(timer); EXTRA_ASSETS = null; run.pv = null; close0() }
  run.pv = P
}
