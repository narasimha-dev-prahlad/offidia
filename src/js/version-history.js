// ---- Version history ------------------------------------------------------------------
// Automatic snapshots: while editing continues, every HIST_EVERY after the first change, and when leaving the page, finishing editing, or hiding the tab — only when different from the last
// version's content. The first time a page is edited in a session, also keep its pre-edit appearance (if different from the last version).
// Database pages (row lists) are not recorded. Row pages are recorded like normal pages (including property values).
// Snapshots accumulate independently of the undo stack (quietTouch), and assets are referenced by asset: key instead of being re-embedded.
const HIST_MAX = 50 // Maximum per page
const HIST_EVERY = 10 * 60 * 1000
// Size cap (estimated in characters): a snapshot holds the whole page, so editing a large page for long grows the file by page size × count.
const HIST_PAGE_BYTES = 1.5e6 // History of one page
const HIST_ALL_BYTES = 6e6 // History of the whole document
const HIST_SIZE = new WeakMap() // Snapshots are rebuilt rather than mutated, so remember their sizes
const snapSize = (s) => { let n = HIST_SIZE.get(s); if (n == null) { n = s.bytes || JSON.stringify(s).length; HIST_SIZE.set(s, n) } return n }
const HIST_KINDS = { auto: tt('Auto-saved'), manual: tt('Saved manually'), restore: tt('Before restore'), conflict: tt('conflict copy') } // Only the kind key is stored in the document; the value is display text
const H = { open: null, dirty: new Map() } // open: { id, key, at, used } of the currently open page · dirty: page id → timer
const histKey = (p) => JSON.stringify([p.title || '', p.icon || '', p.blocks || [], p.props || null])
const histHashOf = (state) => String(cyrb53(histKey(state)))
const histOf = (pageId) => historyOf().filter((s) => s.page === pageId)
const histPage = (id) => { const p = pageById(id); return p && !p.db && !tplEditIds().has(p.id) ? p : null } // DB pages and template-editing pages are not recorded
const histBytes = () => histForSave(S.doc).reduce((t, s) => t + snapSize(s), 0)
const blankState = (st) => !st.title && (st.blocks || []).every((b) => b.type === 'p' && !b.html)
/** Thinning: keep one automatic version per day after a day, and one per week after 30 days. If the count (HIST_MAX) or size (HIST_PAGE_BYTES) still
 *  overflows, drop oldest first (manually saved ones later; keep the two most recent). If the whole-document size (HIST_ALL_BYTES) overflows, also drop old versions of other pages. */
function thinHistory(list, pageId) {
  const mine = list.filter((s) => s.page === pageId)
  const now = Date.now(), DAY = 864e5, drop = new Set(), seen = new Set()
  for (let i = mine.length - 1; i >= 0; i--) {
    const s = mine[i], t = Date.parse(s.at) || 0, age = now - t
    if (s.kind === 'manual' || age < DAY) continue
    const bucket = age < 30 * DAY ? 'd' + ymd(new Date(t)) : 'w' + Math.floor(t / (7 * DAY))
    if (seen.has(bucket)) drop.add(s); else seen.add(bucket)
  }
  const left = mine.filter((s) => !drop.has(s))
  for (const pick of [(s) => s.kind !== 'manual', () => true]) {
    while (left.length > HIST_MAX) { const i = left.findIndex(pick); if (i < 0) break; drop.add(left[i]); left.splice(i, 1) }
  }
  let bytes = left.reduce((a, s) => a + snapSize(s), 0)
  for (const pick of [(s) => s.kind !== 'manual', () => true]) {
    while (bytes > HIST_PAGE_BYTES && left.length > 2) { const i = left.slice(0, -2).findIndex(pick); if (i < 0) break; bytes -= snapSize(left[i]); drop.add(left[i]); left.splice(i, 1) }
  }
  let out = drop.size ? list.filter((s) => !drop.has(s)) : list
  let all = out.reduce((a, s) => a + snapSize(s), 0)
  if (all > HIST_ALL_BYTES) {
    const last = new Map() // Keep the most recent version per page
    for (const s of out) last.set(s.page, s)
    const gone = new Set()
    for (const pick of [(s) => s.kind !== 'manual', () => true]) {
      for (const s of [...out].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))) {
        if (all <= HIST_ALL_BYTES) break
        if (gone.has(s) || last.get(s.page) === s || !pick(s)) continue
        gone.add(s); all -= snapSize(s)
      }
    }
    if (gone.size) out = out.filter((s) => !gone.has(s))
  }
  return out
}
/** Stack one snapshot (the caller schedules the save). If identical to the last version, stack nothing and return null. */
function pushSnapshot(pageId, kind, state, at = nowIso()) {
  const mine = histOf(pageId), last = mine[mine.length - 1]
  const same = last && (last.blocks ? histKey(last) === histKey(state) : last.histHash === histHashOf(state))
  if (same) {
    if (kind !== 'manual' || last.kind === 'manual') return null
    const up = { ...last, kind: 'manual' } // Manual save of identical content: only change the marker so it is not thinned out
    setExtra('history', historyOf().map((s) => (s === last ? up : s)))
    mongoPostVersion(up)
    return up
  }
  const snap = { id: uid('h'), page: pageId, at, kind, title: state.title || '', icon: state.icon || '', blocks: cloneJson(state.blocks || []) }
  if (state.props) snap.props = cloneJson(state.props)
  snap.nBlocks = snap.blocks.length
  snap.histHash = histHashOf(snap)
  snap.bytes = JSON.stringify(snap).length
  setExtra('history', thinHistory([...historyOf(), snap], pageId))
  mongoPostVersion(snap)
  return snap
}
function addSnapshot(p, kind) {
  const snap = pushSnapshot(p.id, kind, p)
  if (snap) quietTouch()
  return snap
}
function dropSnapshots(pred) {
  if (!needEdit()) return false
  const all = historyOf()
  const left = all.filter((s) => !pred(s))
  if (left.length === all.length) return false
  for (const s of all) if (!left.includes(s)) mongoDeleteVersion(s.id)
  setExtra('history', left)
  quietTouch()
  return true
}
/** Take the pending automatic snapshot now. */
function histFlush(pageId) {
  if (!H.dirty.has(pageId)) return
  clearTimeout(H.dirty.get(pageId))
  H.dirty.delete(pageId)
  const p = histPage(pageId)
  if (p && !blankState(p)) addSnapshot(p, 'auto')
}
const histFlushSoon = (pageId) => setTimeout(() => histFlush(pageId), 0) // Never touch the document mid-render
/** On every renderPage: if the page changed, snapshot the page being left, and remember the pre-edit appearance of the newly opened page. */
function histOnOpen(p) {
  const id = isLivePage(p) && !p.db ? p.id : null
  if (H.open && H.open.id === id) { if (id && !H.open.used) H.open.key = histKey(p) }
  else {
    const prev = H.open
    H.open = id ? { id, key: histKey(p), at: p.updated || p.created || nowIso(), used: false } : { id: null }
    if (prev && prev.id && H.dirty.has(prev.id)) histFlushSoon(prev.id)
  }
  if (S.mode !== 'edit') for (const k of [...H.dirty.keys()]) histFlushSoon(k)
}
/** Whenever there is a change (changeHooks) */
function histOnChange() {
  const p = histPage(S.pageId)
  if (S.mode !== 'edit' || !p) return
  const o = H.open
  if (o && o.id === p.id && !o.used) {
    o.used = true
    try {
      const [title, icon, blocks, props] = JSON.parse(o.key)
      const before = { title, icon, blocks, props: props || undefined }
      if (!blankState(before)) pushSnapshot(p.id, 'auto', before, o.at)
    } catch { /* ignore */ }
  }
  if (!H.dirty.has(p.id)) H.dirty.set(p.id, setTimeout(() => histFlush(p.id), HIST_EVERY))
}
document.addEventListener('visibilitychange', () => { if (document.hidden && S.doc) for (const k of [...H.dirty.keys()]) histFlush(k) })
function saveVersionNow(pageId = S.pageId) {
  const p = histPage(pageId)
  if (!p) { toast(tt("Version history isn't available for this note")); return null }
  if (!needEdit()) return null
  endRun()
  clearTimeout(H.dirty.get(p.id)); H.dirty.delete(p.id)
  const snap = addSnapshot(p, 'manual')
  toast(snap ? tt('Saved the current version') : tt('Same as the last saved version'))
  return snap || histOf(p.id).pop() || null
}
/** Restore to this version (undoable). The current pre-restore state is also kept as a version. */
async function restoreVersion(snapId) {
  const found = historyOf().find((x) => x.id === snapId)
  const s = found ? await mongoEnsureSnapBlocks(found) : null, p = s && histPage(s.page)
  if (!s || !s.blocks || !p || !needEdit()) return false
  if (pageLocked(p)) { toast(tt('This note is locked. Unlock it to restore.')); return false }
  endRun()
  if (!blankState(p) && pushSnapshot(p.id, 'restore', p)) quietTouch()
  const taken = new Set() // so ids do not collide with blocks moved to other pages in the meantime
  for (const q of S.doc.pages) { taken.add(q.id); if (q !== p) for (const b of q.blocks) taken.add(b.id) }
  const blocks = cloneJson(s.blocks).map((b) => (taken.has(b.id) ? { ...b, id: uid('b') } : b))
  // Synced blocks: a group that also lives on other pages keeps its current content (so old content does not spread to other pages)
  const st = syncState(S.doc), holder = { blocks }
  for (const head of blocks.filter((b) => b.type === 'synced')) {
    const canon = st.canon.get(head.sync)
    if (canon !== undefined && syncFind(S.doc, head.sync).some((x) => x.page !== p)) { delete head.orig; syncFill(holder, head, JSON.parse(canon)) }
  }
  commit(() => {
    p.title = s.title
    p.icon = s.icon
    p.blocks = holder.blocks
    if (s.props && isRowPage(p)) restoreRowProps(p, cloneJson(s.props))
  }, { render: false })
  clearTimeout(H.dirty.get(p.id)); H.dirty.delete(p.id)
  if (S.pageId === p.id) renderAll(); else go(p.id)
  toast(tt('Restored the version from {when}. Press Ctrl+Z to undo.', { when: fmtWhen(s.at) }), 4000)
  return true
}
/** Version restore: row property values go back to their old values. Values for properties that no longer exist are dropped, ID numbers keep their current ones, and relation values are synced on the other side too (both directions). */
function restoreRowProps(row, old) {
  const d = dbPageOf(row.parent)
  if (!d) { row.props = old; return }
  const cur = isObj(row.props) ? row.props : {}, next = {}
  for (const x of d.db.props) {
    if (x.type === 'unique_id') { if (cur[x.id] != null) next[x.id] = cur[x.id] }
    else if (x.type === 'relation') { if (cur[x.id] != null) next[x.id] = cur[x.id] }
    else if (old[x.id] != null) next[x.id] = old[x.id]
  }
  row.props = next
  for (const x of d.db.props) if (x.type === 'relation') setRelation(row, x, Array.isArray(old[x.id]) ? old[x.id] : [])
  dbCacheClear()
}
const blockSig = (b) => JSON.stringify({ ...b, open: undefined })
/**
 * Compare an old version with the current one block by block. Returns: [{ b, d }] — the old version's order with current-only blocks inserted.
 * d: '' same · 'chg' content differs · 'add' only in the old version (deleted since — restoring revives it) · 'del' only in the current version (added since — restoring removes it)
 */
function diffBlocks(oldList, curList) {
  const cur = new Map(curList.map((b, i) => [b.id, i])), old = new Set(oldList.map((b) => b.id))
  const out = []
  let k = 0
  const curOnly = (to) => { for (; k < to; k++) if (!old.has(curList[k].id)) out.push({ b: curList[k], d: 'del' }) }
  for (const b of oldList) {
    const i = cur.get(b.id)
    if (i === undefined) { out.push({ b, d: 'add' }); continue }
    if (i >= k) { curOnly(i); k = i + 1 }
    out.push({ b, d: blockSig(b) === blockSig(curList[i]) ? '' : 'chg' })
  }
  curOnly(curList.length)
  return out
}
const DIFF_LABEL = { add: tt('Block not in the current note — restoring brings it back'), del: tt('Block not in this version — restoring removes it'), chg: tt('Block differs from the current note') }
function openHistory(pageId = S.pageId) {
  const p = histPage(pageId)
  if (!p) { toast(isTrashView() ? tt('This note is in the trash. Restore it to see its version history.') : tt("Database notes don't support version history (row notes do)")); return }
  if ($('.modal.xp.wide')) return
  if (S.mode === 'edit') { endRun(); histFlush(p.id) } // Snapshot edits so far as a version first
  const P = openPanel(tt('🕘 Version history — {title}', { title: titleOf(p) }), 'wide')
  let sel = null, showDiff = true
  const listEl = h('div', { class: 'hist-list' }), view = h('div', { class: 'hist-view' }), foot = h('div', { class: 'xp-bar hist-foot' })
  const edit = () => S.mode === 'edit'
  const paint = () => {
    const mine = histOf(p.id).slice().sort((a, b) => str(b.at).localeCompare(str(a.at)))
    if (sel && !mine.some((s) => s.id === sel)) sel = null
    const cur = sel ? mine.find((s) => s.id === sel) : null
    const item = (id, top, sub) => h('div', { class: 'hist-item' + (sel === id ? ' on' : ''), dataset: { snap: id || '' }, onclick: () => { sel = id; paint() } }, top, h('small', null, sub))
    listEl.textContent = ''
    listEl.append(
      h('button', { class: 'xb primary', style: 'width:100%;margin-bottom:8px', disabled: !edit(), title: edit() ? shortcutLabel('Ctrl+Alt+S') : tt('Only available in edit mode'),
        onclick: () => { const s = saveVersionNow(p.id); if (s) sel = s.id; paint() } }, ico(tt('📌 Save version now'))),
      item(null, tt('Current'), tt('The note as it is now')),
      ...mine.map((s) => item(s.id, fmtWhen(s.at), `${HIST_KINDS[s.kind] || HIST_KINDS.auto} · ` + tt('{n} blocks', { n: s.blocks ? s.blocks.length : (s.nBlocks || 0) }))))
    if (!mine.length) listEl.append(h('div', { class: 'xp-empty' }, tt('No saved versions yet. While you edit, versions are saved automatically every 10 minutes and when you leave the note.')))
    view.textContent = ''
    if (cur && !cur.blocks) mongoEnsureSnapBlocks(cur).then(() => { if (sel === cur.id) paint() }).catch(() => {})
    const state = cur || p
    const rows = cur && showDiff ? (cur.blocks ? diffBlocks(cur.blocks, p.blocks) : []) : (state.blocks || []).map((b) => ({ b, d: '' }))
    const count = (d) => rows.filter((r) => r.d === d).length
    const titleChanged = !!cur && showDiff && (cur.title !== p.title || cur.icon !== p.icon)
    const marks = new Map(rows.map((r) => [r.b, r.d]))
    const toggle = h('input', { type: 'checkbox' })
    toggle.checked = showDiff
    toggle.addEventListener('change', () => { showDiff = toggle.checked; paint() })
    view.append(h('div', { class: 'xp-bar' },
      h('b', { class: 'grow' }, cur ? `${fmtWhen(cur.at)} · ${HIST_KINDS[cur.kind] || ''}` : tt('Current')),
      cur && h('label', { class: 'hist-toggle' }, toggle, tt('Highlight differences from current')),
      cur && h('button', { class: 'xb primary', disabled: !edit(), title: edit() ? tt('Saves the current state as a version, then replaces it with this version') : tt('Only available in edit mode'),
        onclick: () => { restoreVersion(cur.id).then((ok) => { if (ok) P.close() }) } }, tt('Restore this version')),
      cur && h('button', { class: 'xb danger', disabled: !edit(), onclick: () => { dropSnapshots((s) => s.id === cur.id); paint() } }, tt('Delete'))))
    if (cur && showDiff) view.append(h('div', { class: 'hist-legend' },
      h('span', { class: 'd-add' }, tt('Not in current {n}', { n: count('add') })), h('span', { class: 'd-del' }, tt('Not in this version {n}', { n: count('del') })), h('span', { class: 'd-chg' }, tt('Changed {n}', { n: count('chg') })),
      h('em', null, count('add') + count('del') + count('chg') || titleChanged ? tt('— blocks that differ between this version and now (restoring brings back green and removes red)') : tt('— same as the current note'))))
    view.append(h('div', { class: 'hist-prev' },
      h('h1', { class: titleChanged ? 'd-chg' : null, title: titleChanged ? tt('Current title: {title}', { title: (iconText(p.icon) ? iconText(p.icon) + ' ' : '') + titleOf(p) }) : null }, state.icon ? [iconNode(state.icon), ' '] : null, state.title || tt('Untitled')),
      roBlocks(rows.map((r) => r.b), (el, b) => { const d = marks.get(b); if (d) { el.classList.add('d-' + d); el.title = DIFF_LABEL[d] } })))
    const all = histForSave(S.doc)
    foot.textContent = ''
    foot.append(h('span', { class: 'grow' }, tt("This note: {n} versions (max {max}) · Whole document: {total} total, {size} (assets such as images aren't stored again)", { n: mine.length, max: HIST_MAX, total: all.length, size: fmtBytes(histBytes()) })),
      h('button', { class: 'xb', disabled: !edit() || !mine.length, onclick: async () => {
        if (await modal({ title: tt("Clear this note's history"), body: tt("Delete all {n} saved versions of “{title}”? The note's current content stays as it is.", { title: titleOf(p), n: mine.length }), actions: [{ label: tt('Cancel') }, { label: tt('Clear'), value: true, danger: true }] })) { dropSnapshots((s) => s.page === p.id); paint() }
      } }, tt('Clear note history')),
      h('button', { class: 'xb danger', disabled: !edit() || !all.length, onclick: async () => {
        if (await modal({ title: tt('Clear all history'), body: tt('Delete all {n} saved versions ({size}) across all notes in this document? Note content stays as it is, and the file gets smaller.', { n: all.length, size: fmtBytes(histBytes()) }), actions: [{ label: tt('Cancel') }, { label: tt('Clear all'), value: true, danger: true }] })) { dropSnapshots(() => true); paint() }
      } }, tt('Clear all history')))
  }
  P.body.append(h('div', { class: 'hist' }, listEl, view), foot)
  const first = histOf(p.id).slice().sort((a, b) => str(b.at).localeCompare(str(a.at)))[0]
  sel = first ? first.id : null
  paint()
}

