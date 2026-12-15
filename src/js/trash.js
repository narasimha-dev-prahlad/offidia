// ---- 휴지통 --------------------------------------------------------------------
const TRASH_DAYS_DEFAULT = 30
let trashSweepAt = 0
const trashDays = () => { const n = S.doc.trashDays; return Number.isFinite(n) && n >= 0 ? n : TRASH_DAYS_DEFAULT }
function setTrashDays(n) {
  n = Math.max(0, Math.min(3650, Math.floor(Number(n)) || 0))
  if (n === TRASH_DAYS_DEFAULT) delete S.doc.trashDays; else S.doc.trashDays = n
  quietTouch()
  return n
}
/** commit 안에서 부른다. 페이지와 그 아래(하위 페이지, DB, DB 행)를 통째로 휴지통에 넣고 항목을 돌려준다. */
function trashPages(id) {
  const p = pageById(id)
  if (!p) return null
  const doomed = [p, ...pageDescendants(id)]
  const ids = new Set(doomed.map((q) => q.id))
  const entry = { id: uid('t'), at: nowIso(), root: id, from: p.parent || null,
    pos: S.doc.pages.filter((q) => q.parent === p.parent).indexOf(p), pages: doomed }
  S.doc.pages = S.doc.pages.filter((q) => !ids.has(q.id))
  if (!S.doc.pages.length) S.doc.pages.push(newPage(tt('New note')))
  if (ids.has(S.doc.home)) { S.doc.home = S.doc.pages[0].id; entry.home = true }
  setExtra('trash', [entry, ...trashOf()])
  for (const q of doomed) { clearTimeout(H.dirty.get(q.id)); H.dirty.delete(q.id) }
  return entry
}
function trashToast(entries) {
  entries = entries.filter(Boolean)
  if (!entries.length) return
  const first = entries[0].pages[0], n = entries.length === 1 ? entries[0].pages.length - 1 : 0
  const what = entries.length > 1 ? tt('{n} rows', { n: entries.length }) : n ? tt('“{title}” and {n} more', { title: titleOf(first), n }) : `“${titleOf(first)}”`
  toastAction(tt('Moved {what} to trash', { what }), tt('Undo'), () => restoreTrash(entries.map((e) => e.id)))
}
/** 페이지 하나를 휴지통으로(묻지 않는다 — 되돌릴 수 있으므로). 보고 있던 페이지면 부모(없으면 시작 페이지)로 간다. */
function trashPage(id) {
  const p = pageById(id)
  if (!p) return null
  const doomed = new Set([id, ...pageDescendants(id).map((d) => d.id)])
  let entry
  commit(() => { entry = trashPages(id) }, { render: false })
  go(doomed.has(S.pageId) ? (p.parent && pageById(p.parent) ? p.parent : S.doc.home) : S.pageId, { replace: true })
  trashToast([entry])
  return entry
}
/** DB 행 여러 개를 휴지통으로(행마다 항목 하나 — 따로 복원할 수 있게). commit은 한 번. */
function trashRows(ids) {
  const entries = []
  dbCommit(() => { for (const id of ids) { const e = trashPages(id); if (e) entries.push(e) } })
  trashToast(entries)
  return entries
}
/** 원래 자리로 복원. 원래 부모가 없으면(지워졌거나 휴지통에 있으면) 최상위로. 실행 취소 한 번. */
function restoreTrash(entryIds, { open = false } = {}) {
  const set = new Set(entryIds)
  const entries = trashOf().filter((t) => set.has(t.id)) // 새것이 앞: 나중에 지운 것부터 되돌려야 형제 사이의 자리가 맞는다
  if (!entries.length) { toast(tt('This item was already restored or permanently deleted')); return false }
  if (!needEdit()) return false
  const viewing = entries.some((t) => t.pages.some((p) => p.id === S.pageId))
  let lost = 0
  depHold = true // 돌아온 행은 지울 때의 날짜 그대로: 종속성 자동 이동으로 다른 행을 밀지 않는다
  try { commit(() => {
    for (const entry of entries) {
      const list = cloneJson(entry.pages), root = list[0] // 사본을 넣는다(휴지통 항목은 실행 취소 스냅샷이 들고 있다)
      const parent = entry.from && pageById(entry.from) ? entry.from : null
      if (entry.from && !parent) lost++
      root.parent = parent
      const pages = S.doc.pages, sibs = pages.filter((q) => q.parent === parent)
      let at
      if (parent === entry.from && entry.pos >= 0 && sibs[entry.pos]) at = pages.indexOf(sibs[entry.pos])
      else if (sibs.length) { const last = sibs[sibs.length - 1], d = pageDescendants(last.id); at = pages.indexOf(d.length ? d[d.length - 1] : last) + 1 }
      else at = parent ? pages.indexOf(pageById(parent)) + 1 : pages.length
      pages.splice(at, 0, ...list)
      if (parent && !dbPageOf(parent)) S.expanded.add(parent)
      dbCacheClear()
      afterRowsRestored(list)
    }
    setExtra('trash', trashOf().filter((t) => !set.has(t.id)))
    lsSet(expandKey(), [...S.expanded])
  }, { render: false }) } finally { depHold = false }
  const root = entries[0].pages[0]
  if (open && !viewing && entries.length === 1) go(root.id); else renderAll()
  const what = entries.length > 1 ? tt('{n} items', { n: entries.length }) : `“${titleOf(root)}”`
  toast(lost ? tt('Restored {what}. Its original location no longer exists, so it was placed at the top level.', { what }) : tt('Restored {what}', { what }), 3500)
  return true
}
/** 휴지통 항목을 지운다(저장·실행 취소 처리는 부르는 쪽이). 딸린 댓글은 페이지와 함께, 자산과 버전 기록은 저장할 때 빠진다. */
function dropTrashEntries(ids) {
  const set = new Set(ids)
  const gone = trashOf().filter((t) => set.has(t.id)), n = gone.length
  if (n) {
    setExtra('trash', trashOf().filter((t) => !set.has(t.id)))
    purgeRelations(new Set(gone.flatMap((t) => t.pages.map((p) => p.id)))) // 이제 되살릴 수 없다: 그 행을 가리키던 관계 값을 치운다
    dbCacheClear()
  }
  return n
}
/** 영구 삭제(사용자가 고른 것). */
function purgeTrash(ids) {
  if (!needEdit()) return false
  commit(() => dropTrashEntries(ids), { render: false })
  if (!curPage()) go(S.doc.home, { replace: true }); else renderAll()
  return true
}
/** 기한이 지난 항목을 조용히 지운다. 지운 개수를 돌려준다(저장 예약은 부르는 쪽이). */
function autoPurgeTrash() {
  const days = trashDays()
  if (!days || !S.doc.trash) return 0
  const limit = Date.now() - days * 864e5
  const old = trashOf().filter((t) => Date.parse(t.at) < limit && !t.pages.some((p) => p.id === S.pageId))
  const ids = new Set(old.flatMap((t) => t.pages.map((p) => p.id)))
  const n = dropTrashEntries(old.map((t) => t.id))
  if (n && S.doc.history) setExtra('history', historyOf().filter((s) => !ids.has(s.page)))
  return n
}
function trashFromLabel(entry) {
  if (!entry.from) return tt('Top level')
  const q = pageById(entry.from)
  if (q) return [...ancestors(q), q].map(titleOf).join(' / ')
  const t = trashedPage(entry.from)
  return t ? tt('{title} (in trash)', { title: titleOf(t) }) : tt('Missing note')
}
function confirmPurge(entries) {
  const one = entries.length === 1 ? entries[0] : null
  const n = entries.reduce((a, t) => a + t.pages.length, 0)
  const body = !one ? tt("Permanently delete all {n} notes in the trash? Their comments and version history will be deleted too, and they can't be recovered from the trash.", { n })
    : one.pages.length > 1 ? tt("Permanently delete “{title}” and its {n} sub-notes? Their comments and version history will be deleted too, and they can't be recovered from the trash.", { title: titleOf(one.pages[0]), n: one.pages.length - 1 })
      : tt("Permanently delete “{title}”? Its comments and version history will be deleted too, and it can't be recovered from the trash.", { title: titleOf(one.pages[0]) })
  return modal({ title: one ? tt('Delete permanently') : tt('Empty trash'), body,
    actions: [{ label: tt('Cancel') }, { label: tt('Delete permanently'), value: true, danger: true }] })
}
function openTrash() {
  if (S.mode === 'edit' && autoPurgeTrash()) { quietTouch(); renderAll() }
  const P = openPanel(tt('🗑 Trash'))
  const q = h('input', { type: 'search', class: 'xp-in grow', placeholder: tt('Search deleted notes (title · content)'), spellcheck: 'false' })
  const after = (n) => tt('Auto-delete after {n} days', { n })
  const opts = [[0, tt('Never auto-delete')], [7, after(7)], [30, after(30)], [90, after(90)], [365, tt('Auto-delete after 1 year')]]
  if (!opts.some(([v]) => v === trashDays())) opts.push([trashDays(), after(trashDays())])
  const days = h('select', { class: 'xp-in', title: tt('Notes that have been in the trash this long are permanently deleted') }, opts.map(([v, l]) => h('option', { value: String(v) }, l)))
  days.value = String(trashDays())
  days.addEventListener('change', () => {
    if (!needEdit()) { days.value = String(trashDays()); return }
    setTrashDays(Number(days.value))
    if (autoPurgeTrash()) { quietTouch(); renderAll() }
    paint()
  })
  const list = h('div', { class: 'xp-list' })
  const empty = h('button', { class: 'xb danger', onclick: async () => {
    const all = trashOf()
    if (!all.length || !needEdit() || !(await confirmPurge(all))) return
    purgeTrash(all.map((t) => t.id)); paint()
  } }, tt('Empty trash'))
  const paint = () => {
    const ql = q.value.trim().toLowerCase(), keep = trashDays()
    const all = trashOf()
    const hits = all.filter((t) => !ql || t.pages.some((p) => titleOf(p).toLowerCase().includes(ql) || p.blocks.some((b) => blockPlain(b).toLowerCase().includes(ql))))
    empty.disabled = !all.length
    list.textContent = ''
    if (!hits.length) { list.append(h('div', { class: 'xp-empty' }, all.length ? tt('No results') : tt('Trash is empty'))); return }
    for (const t of hits) {
      const root = t.pages[0], n = t.pages.length - 1
      const left = keep ? Math.ceil((Date.parse(t.at) + keep * 864e5 - Date.now()) / 864e5) : null
      const kind = root.db ? tt('Database') : dbPageOf(t.from) || (trashedPage(t.from) || {}).db ? tt('Row') : ''
      list.append(h('div', { class: 'xp-row' },
        h('span', { class: 'ic' }, pageIcon(root)),
        h('a', { class: 'main', href: '#p/' + root.id, title: tt('Open (read-only)'), onclick: () => P.close() },
          h('b', null, titleOf(root) + (kind ? ` · ${kind}` : '') + (n ? ' · ' + tt('{n} sub-notes', { n }) : '')),
          h('small', null, tt('Originally in: {from} · Deleted: {when}', { from: trashFromLabel(t), when: fmtWhen(t.at) }) + (left == null ? '' : ' · ' + (left > 0 ? tt('Auto-deletes in {n} days', { n: left }) : tt('Auto-deletes soon'))))),
        h('button', { class: 'xb', onclick: () => { restoreTrash([t.id]); paint() } }, tt('Restore')),
        h('button', { class: 'xb danger', onclick: async () => { if (needEdit() && (await confirmPurge([t]))) { purgeTrash([t.id]); paint() } } }, tt('Delete permanently'))))
    }
  }
  q.addEventListener('input', paint)
  P.body.append(h('div', { class: 'xp-bar' }, q, days, empty), list)
  paint()
  q.focus()
}
/** 휴지통에 있는 페이지를 주소로 열었을 때: 안내 띠 + 읽기 전용 본문 */
function renderTrashView(p) {
  const entry = trashEntryOf(p.id), edit = S.mode === 'edit'
  const root = entry.pages[0]
  ui.page.classList.remove('db-page')
  ui.page.append(h('div', { class: 'x-banner' }, h('span', null, svgIcon('trash-2')),
    h('span', { class: 'grow' }, tt('This note is in the trash (deleted {when}).', { when: fmtWhen(entry.at) }) + (root !== p ? ' ' + tt('It was deleted along with its parent note “{title}”.', { title: titleOf(root) }) : '') + (edit ? '' : ' ' + tt('You can restore or permanently delete it in edit mode.'))),
    edit && h('button', { class: 'primary', onclick: () => restoreTrash([entry.id]) }, root !== p ? tt('Restore with parent') : tt('Restore')),
    edit && h('button', { class: 'danger', onclick: async () => { if (await confirmPurge([entry])) purgeTrash([entry.id]) } }, tt('Delete permanently')),
    h('button', { onclick: openTrash }, tt('Trash'))))
  if (p.icon) ui.page.append(h('div', { class: 'page-icon' }, iconNode(p.icon)))
  ui.page.append(h('h1', { class: 'page-title', 'data-ph': tt('Untitled') }, p.title))
  if (p.db) {
    const rows = entry.pages.filter((q) => q.parent === p.id && !q.tpl)
    ui.page.append(h('div', { class: 'db-missing' }, ...withIcon('database', tt('Database — {n} rows are in the trash with it. Restore it to see the rows in views again.', { n: rows.length }))),
      h('div', { class: 'blocks' }, rows.map((r) => h('div', { class: 'blk', dataset: { type: 'page' } },
        h('div', { class: 'body' }, h('a', { class: 'plink', href: '#p/' + r.id }, h('span', null, pageIcon(r)), h('span', null, titleOf(r))))))))
  } else ui.page.append(roBlocks(p.blocks))
  ui.blocks = h('div', { class: 'blocks', hidden: true }) // 편집 도구(손잡이·선택)가 건드릴 블록이 없게 빈 채로 둔다
  ui.page.append(ui.blocks)
  hideGutter()
}

