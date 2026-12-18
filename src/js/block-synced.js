// ---- Synced blocks ---------------------------------------------------------------
// { type: 'synced', sync: bundle id, orig?: true } head block + child blocks. All head blocks with same sync show same contents.
// Storage: contents (children) written in one place only at original (orig), copies write head block only (syncStripped).
// Memory: on load, children expanded into copies too (child id = orig-side id + '@' + copy head id), and on every change
//        changed contents moved to other places (syncEnforce). So editor need not know synced blocks separately.
// Original gone: one remaining copy becomes original. Synced block inside synced block unrolled to ordinary blocks.
const SYNC_STATE = new WeakMap() // Document → { canon: sync id → contents (JSON text), known: head block ids ever seen }
function normalizeSynced(out) {
  delete out.html
  out.sync = str(out.sync) || 's-' + out.id
  if (out.orig) out.orig = true; else delete out.orig
}
function syncFind(doc, sid) {
  const out = []
  for (const page of doc.pages) for (const b of page.blocks || []) if (b.type === 'synced' && b.sync === sid) out.push({ page, head: b })
  return out
}
/** Contents of one place in place-independent shape: indent relative to head, ids with copy suffix removed. */
function syncCanon(page, head) {
  const blocks = page.blocks, r = kidRange(blocks, head), base = indentOf(head) + 1, suf = '@' + head.id
  return blocks.slice(r[0], r[1]).map((b) => {
    const { indent: _i, ...rest } = b
    const c = { ...rest, id: b.id.endsWith(suf) ? b.id.slice(0, -suf.length) : b.id }
    if (indentOf(b) > base) c.indent = indentOf(b) - base
    return c
  })
}
function syncFill(page, head, canon) {
  const blocks = page.blocks, r = kidRange(blocks, head), base = indentOf(head) + 1, suf = '@' + head.id
  // Blocks already at this place keep ids (screen lines · carets continue by id)
  const had = new Set(blocks.slice(r[0], r[1]).map((b) => b.id))
  blocks.splice(r[0], r[1] - r[0], ...canon.map((c) => {
    const { indent, ...rest } = c
    const nb = { ...rest, id: had.has(c.id) ? c.id : c.id + suf }
    setIndent(nb, (indent || 0) + base)
    return nb
  }))
}
/** Sync all synced bundles to match. Returns { changed: places rewritten, promoted: copy promoted to original because original gone } */
function syncEnforce(doc, st) {
  const groups = new Map(), changed = []
  let promoted = false
  for (const page of doc.pages) {
    const blocks = page.blocks
    if (!Array.isArray(blocks)) continue
    let outerEnd = -1
    for (let i = 0; i < blocks.length; i++) {
      const b = blocks[i]
      if (b.type !== 'synced') continue
      if (i < outerEnd) { // Synced block inside synced block: remove head, write children one level out
        const end = subtreeEnd(blocks, i)
        for (let j = i + 1; j < end; j++) setIndent(blocks[j], indentOf(blocks[j]) - 1)
        blocks.splice(i, 1); i--; outerEnd--
        continue
      }
      if (indentOf(b) > 7) setIndent(b, 7) // Leave depth for children to enter
      if (!b.sync) b.sync = 's-' + b.id
      outerEnd = subtreeEnd(blocks, i)
      if (!groups.has(b.sync)) groups.set(b.sync, [])
      groups.get(b.sync).push({ page, head: b })
    }
  }
  const here = S.doc === doc ? S.pageId : null
  for (const [sid, list] of groups) {
    let orig = list.find((x) => x.head.orig) || null
    for (const x of list) if (x !== orig) delete x.head.orig
    const canons = list.map((x) => JSON.stringify(syncCanon(x.page, x.head)))
    const prev = st.canon.get(sid)
    const seen = list.map((x) => st.known.has(x.head.id))
    let src = -1
    if (prev === undefined || !seen.some(Boolean)) {
      // First-seen bundle: original (if it has contents), else first place with contents
      src = orig && canons[list.indexOf(orig)] !== '[]' ? list.indexOf(orig) : canons.findIndex((c) => c !== '[]')
      if (src < 0) src = 0
    } else {
      // Place differing from last time is changed side (current page first if several). First-seen place (paste · duplicate) is receiving side.
      const cand = list.map((x, i) => i).filter((i) => seen[i] && canons[i] !== prev)
      const mine = cand.find((i) => list[i].page.id === here)
      src = mine !== undefined ? mine : cand.length ? cand[0] : -1
    }
    let canon = src >= 0 ? canons[src] : prev
    if (canon === '[]') canon = JSON.stringify([{ id: uid('b'), type: 'p', html: '' }]) // Empty bundle gets one empty paragraph
    if (!orig) { // No original: changed place (or first place) becomes original
      orig = list[src >= 0 ? src : 0]
      orig.head.orig = true
      if (prev !== undefined) promoted = true
    }
    list.forEach((x, i) => {
      if (canons[i] !== canon) { syncFill(x.page, x.head, JSON.parse(canon)); changed.push(x) }
      st.known.add(x.head.id)
    })
    st.canon.set(sid, canon)
  }
  return { changed, promoted }
}
/** Document for storage: remove children at copy places (bundle without original: first place holds contents). Unchanged if nothing to change. */
function syncStripped(doc) {
  const keep = new Map()
  for (const p of doc.pages) for (const b of p.blocks || []) {
    if (b.type === 'synced' && (!keep.has(b.sync) || (b.orig && !keep.get(b.sync).orig))) keep.set(b.sync, b)
  }
  if (!keep.size) return doc
  return { ...doc, pages: doc.pages.map((p) => {
    if (!(p.blocks || []).some((b) => b.type === 'synced' && keep.get(b.sync) !== b)) return p
    const out = []
    let skip = -1
    for (const b of p.blocks) {
      const ind = indentOf(b)
      if (skip >= 0) { if (ind > skip) continue; skip = -1 }
      out.push(b)
      if (b.type === 'synced' && keep.get(b.sync) !== b) skip = ind
    }
    return { ...p, blocks: out }
  }) }
}
function syncState(doc) {
  let st = SYNC_STATE.get(doc)
  if (!st) { st = { canon: new Map(), known: new Set() }; SYNC_STATE.set(doc, st) }
  return st
}
function syncReset(doc) { SYNC_STATE.delete(doc) } // After undo restore: forget the remembered canon so restored contents are not overwritten by the pre-undo future
// On every change (before save · redraw) sync bundles. For non-redrawing changes like typing, also fix other places on same page screen.
changeHooks.unshift(() => {
  const r = syncEnforce(S.doc, syncState(S.doc))
  if (r.promoted) toast(tt('The original synced block was removed, so one of the remaining copies became the original'), 4000)
  const p = curPage()
  if (p && ui.blocks && r.changed.some((x) => x.page === p)) {
    for (const x of r.changed) if (x.page === p) syncRepaint(p, x.head)
    decorateGroups()
    paintBlockSel()
  }
})
function syncRepaint(p, head) {
  const r = kidRange(p.blocks, head), edit = S.mode === 'edit' && !pageLocked(p), live = !(PEEK && p.id === PEEK.hostId) && !pageLocked(p)
  for (let i = r[0]; i < r[1]; i++) {
    const b = p.blocks[i], row = rowEl(b.id), def = BLOCK_DEFS[b.type]
    if (!row) continue
    const fresh = renderBlock(b, 1, edit, undefined, live)
    const m0 = row.querySelector(':scope > .marker'), m1 = fresh.querySelector(':scope > .marker')
    if (b.type === 'number' && m0 && m1) m1.textContent = m0.textContent
    if (def && def.container) { // Columns: redraw lines inside too all at once
      const stop = Math.min(r[1], subtreeEnd(p.blocks, i))
      def.renderKids(b, fresh, p.blocks, i + 1, stop, edit, live)
      i = stop - 1
    }
    row.replaceWith(fresh)
  }
}
/** Synced head block containing block i (null if none) */
function syncOwner(blocks, i) {
  let ind = indentOf(blocks[i])
  for (let j = i - 1; j >= 0 && ind > 0; j--) {
    const k = indentOf(blocks[j])
    if (k < ind) { if (blocks[j].type === 'synced') return blocks[j]; ind = k }
  }
  return null
}
// ---- Screen: like Notion normally same as ordinary text, mouse-over gives faint outline, caret inside (or block selected)
// dark outline and small bar top-left (original/copy · used places · Copy to sync · ⋯) appear.
// Head block line occupies only top edge spot of outline (can drag whole bundle by handle), bar floats above it.
const SYNC_UI = { hot: null, on: null, keep: null } // Bundle mouse is over · bundle with caret · bundle whose bar menu is open (head block id)
function syncRender(el, b, edit) {
  const where = syncFind(S.doc, b.sync), n = where.length, orig = where.find((x) => x.head.orig)
  el.append(h('div', { class: 'sync-bar', role: 'toolbar', 'aria-label': tt('Synced block'), onmousedown: (e) => e.preventDefault() }, // Click while caret stays in text
    h('button', { class: 'sync-tag', title: n > 1 ? tt('Where this block is used') : tt('This block is only used here so far'), onclick: (e) => syncWhereMenu(e.currentTarget, b) },
      svgIcon('refresh-cw'), b.orig ? tt('Editing original') : tt('Editing copy'), n > 1 && h('span', { class: 'n' }, tt('· {n} places', { n })), svgIcon('chevron-down', 'dd')),
    !b.orig && orig && h('button', { title: tt('Go to the original on {page}', { page: orig.page.title || tt('Untitled') }), onclick: () => syncGoTo(orig) }, tt('Go to original'), svgIcon('arrow-up-right')),
    h('span', { class: 'sep' }),
    h('button', { title: shortcutLabel(tt('Copy, then paste elsewhere (Ctrl+V) to create a copy that stays in sync')), onclick: () => syncCopy(b) }, svgIcon('copy'), tt('Copy and sync')),
    edit && h('button', { class: 'more', title: tt('More'), 'aria-label': tt('More'), onclick: (e) => syncMoreMenu(e.currentTarget, b) }, svgIcon('ellipsis'))))
}
/** Menu opened from bar: while open, keep bar shown even if caret leaves */
function syncBarMenu(anchor, b, items) {
  SYNC_UI.keep = b.id
  syncUiUpdate()
  openMenu(anchor.getBoundingClientRect(), items, { keyboard: true, onClose: () => { SYNC_UI.keep = null; syncUiUpdate() } })
}
function syncWhereMenu(anchor, b) {
  syncBarMenu(anchor, b, syncFind(S.doc, b.sync).map((x) => ({ icon: pageIcon(x.page), label: x.page.title || tt('Untitled'),
    hint: (x.head.orig ? tt('Original') : tt('Copy')) + (x.head === b ? tt(' · You are here') : ''), action: () => syncGoTo(x) })))
}
function syncMoreMenu(anchor, b) {
  const n = syncFind(S.doc, b.sync).length
  syncBarMenu(anchor, b, [
    { label: tt('Unsync'), icon: 'unlink', hint: tt('Turn only this one into regular blocks'), action: () => syncUnsync(b.id) },
    n > 1 && { label: tt('Unsync all copies'), icon: 'unlink', hint: tt('Turn all {n} places into regular blocks', { n }), action: () => syncUnsyncAll(b.sync) },
  ].filter(Boolean))
}
/** Screen lines of one bundle (head block id): head line and lines inside (columns as one column line) */
const syncGroupRows = (id) => (id && ui.blocks ? $$(`.blk[data-grp="${CSS.escape(id)}"]`, ui.blocks) : [])
function syncSetCls(cls, key, id) {
  if (SYNC_UI[key] !== id) {
    for (const r of syncGroupRows(SYNC_UI[key])) r.classList.remove(cls)
    SYNC_UI[key] = id
  }
  for (const r of syncGroupRows(id)) r.classList.add(cls) // Redrawn lines: no marks        
}
/** Caret bundle       */
function syncFocusId() {
  if (S.mode !== 'edit' || !ui.blocks) return null
  if (SYNC_UI.keep && syncGroupRows(SYNC_UI.keep).length) return SYNC_UI.keep
  const sel = document.getSelection(), n = sel && sel.rangeCount ? sel.anchorNode : null
  const el = n && (n.nodeType === 1 ? n : n.parentElement)
  const row = el && ui.blocks.contains(el) ? el.closest('.blk[data-grp]') : null
  if (row) return row.dataset.grp
  const picked = BS.ids.length ? ui.blocks.querySelector('.blk[data-grp].bsel') : null
  return picked ? picked.dataset.grp : null
}
function syncUiUpdate() { syncSetCls('grp-on', 'on', syncFocusId()) }
/** Faint outline: handle bundle      */
function syncHover(row) {
  const g = row && S.mode === 'edit' ? row.closest('.blk[data-grp]') : null
  syncSetCls('grp-hot', 'hot', g ? g.dataset.grp : null)
}
/** State onto redraw lines(decorateGroups) */
let syncUiFrame = 0
function syncUiApply() {
  if (!ui.blocks) return
  SYNC_UI.on = syncFocusId()
  for (const r of $$('.blk[data-grp]', ui.blocks)) {
    r.classList.toggle('grp-hot', r.dataset.grp === SYNC_UI.hot)
    r.classList.toggle('grp-on', r.dataset.grp === SYNC_UI.on)
  }
  // Caret blips out+back in redraw: no event; recheck after             
  cancelAnimationFrame(syncUiFrame)
  syncUiFrame = requestAnimationFrame(syncUiUpdate)
}
/** Block after blocks[i]@ind in synced? (screen: 1 indent less)       */
function syncShiftAt(blocks, i, ind) {
  for (let j = i; j >= 0 && ind > 0; j--) {
    const ix = indentOf(blocks[j])
    if (ix >= ind) continue
    if (blocks[j].type === 'synced') return 1
    if (blocks[j].type === 'column') return 0
    ind = ix
  }
  return 0
}
function syncGoTo(x) {
  if (!x || !pageById(x.page.id)) return
  if (x.page.id !== S.pageId) go(x.page.id)
  const rows = syncGroupRows(x.head.id).filter((r) => r.offsetParent) // View: head hidden   
  if (!rows.length) return
  rows[0].scrollIntoView({ block: 'center' })
  for (const r of rows) {
    r.classList.add('grp-flash')
    setTimeout(() => r.classList.remove('grp-flash'), 1400)
  }
}
function syncCopy(b) {
  copyText('offidia-sync:' + b.sync, tt('Synced block copied. Press Ctrl+V where you want to paste it.'))
}
/** Paste "Copy and sync" marker, bundle in doc → copy head block (syncEnforce fills)     */
function syncFromClip(dt) {
  const m = /^offidia-sync:(\S+)$/.exec(str(dt.getData('text/plain')).trim())
  if (!m || !syncFind(S.doc, m[1]).length) return null
  return [{ id: uid('b'), type: 'synced', sync: m[1] }]
}
/** Bind selection as synced original  */
function syncWrap() {
  const ranges = selRanges(), blocks = curPage().blocks
  if (ranges.length !== 1) { toast(tt('Only consecutive blocks can be turned into a synced block')); return }
  const [a, e] = ranges[0]
  const head = newBlock('synced')
  setIndent(head, Math.min(...blocks.slice(a, e).map(indentOf)))
  BS.ids = []
  commit(() => {
    for (let j = a; j < e; j++) setIndent(blocks[j], indentOf(blocks[j]) + 1)
    blocks.splice(a, 0, head)
  })
  toast(tt('Turned into a synced block. Click inside it and use “Copy and sync” to paste it elsewhere.'), 4000)
}
/** Drop head, keep kids plain  */
function syncDissolve(page, head) {
  const blocks = page.blocks, r = kidRange(blocks, head)
  if (!r) return
  for (let j = r[0]; j < r[1]; j++) setIndent(blocks[j], indentOf(blocks[j]) - 1)
  blocks.splice(r[0] - 1, 1)
}
function syncUnsync(id) {
  const b = blockById(id)
  if (!b || b.type !== 'synced') return
  BS.ids = []
  commit(() => syncDissolve(curPage(), b))
}
function syncUnsyncAll(sid) {
  BS.ids = []
  commit(() => { for (const x of syncFind(S.doc, sid)) syncDissolve(x.page, x.head) })
}
function syncMenuItems(one, heads) {
  const blocks = curPage().blocks
  if (one && one.type === 'synced') {
    const where = syncFind(S.doc, one.sync)
    return [
      { label: tt('Copy and sync'), icon: 'copy', hint: tt('Stays in sync wherever it is pasted'), action: () => syncCopy(one) },
      !one.orig && { label: tt('Go to original'), icon: 'arrow-up-right', action: () => syncGoTo(where.find((x) => x.head.orig)) },
      { label: tt('Unsync'), icon: 'unlink', hint: tt('Turn only this one into regular blocks'), action: () => syncUnsync(one.id) },
      where.length > 1 && { label: tt('Unsync all copies'), icon: 'unlink', hint: tt('Turn all {n} places into regular blocks', { n: where.length }), action: () => syncUnsyncAll(one.sync) },
    ].filter(Boolean)
  }
  const idx = heads.map((id) => blockIndex(id))
  if (idx.some((i) => i < 0 || blocks[i].type === 'synced' || syncOwner(blocks, i))) return []
  return [{ label: tt('Turn into synced block'), icon: 'refresh-cw', hint: tt('Blocks that stay in sync across places'), action: syncWrap }]
}

