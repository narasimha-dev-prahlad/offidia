// ---- 버전 기록 ------------------------------------------------------------------
// 자동 스냅샷: 편집이 이어지면 첫 변경 뒤 HIST_EVERY마다, 그리고 페이지를 떠나거나 편집을 마치거나 탭을 가릴 때 — 마지막
// 버전과 내용이 다를 때만. 세션에서 페이지를 처음 고칠 때는 고치기 전 모습도(마지막 버전과 다르면) 남긴다.
// 데이터베이스 페이지(행 목록)는 대상이 아니다. 행 페이지는 보통 페이지처럼 기록된다(속성 값 포함).
// 스냅샷은 실행 취소 스택과 무관하게 쌓이고(quietTouch), 자산은 다시 담지 않고 asset:키로 가리킨다.
const HIST_MAX = 50 // 페이지당 최대 개수
const HIST_EVERY = 10 * 60 * 1000
// 용량 상한(글자 수로 어림): 스냅샷은 페이지 전체를 담으므로 큰 페이지를 오래 고치면 파일이 페이지 크기 × 개수만큼 커진다.
const HIST_PAGE_BYTES = 1.5e6 // 페이지 하나의 기록
const HIST_ALL_BYTES = 6e6 // 문서 전체의 기록
const HIST_SIZE = new WeakMap() // 스냅샷은 고치지 않고 새로 만들므로 크기를 기억해 둔다
const snapSize = (s) => { let n = HIST_SIZE.get(s); if (n == null) { n = s.bytes || JSON.stringify(s).length; HIST_SIZE.set(s, n) } return n }
const HIST_KINDS = { auto: tt('Auto-saved'), manual: tt('Saved manually'), restore: tt('Before restore'), conflict: tt('conflict copy') } // 키(kind)만 문서에 저장되고 값은 화면 글
const H = { open: null, dirty: new Map() } // open: 지금 연 페이지의 { id, key, at, used } · dirty: 페이지 id → 타이머
const histKey = (p) => JSON.stringify([p.title || '', p.icon || '', p.blocks || [], p.props || null])
const histHashOf = (state) => String(cyrb53(histKey(state)))
const histOf = (pageId) => historyOf().filter((s) => s.page === pageId)
const histPage = (id) => { const p = pageById(id); return p && !p.db && !tplEditIds().has(p.id) ? p : null } // DB 페이지와 템플릿 편집용 페이지는 기록하지 않는다
const histBytes = () => histForSave(S.doc).reduce((t, s) => t + snapSize(s), 0)
const blankState = (st) => !st.title && (st.blocks || []).every((b) => b.type === 'p' && !b.html)
/** 솎아내기: 하루가 지난 자동 버전은 날마다 하나, 30일이 지난 것은 주마다 하나만 남긴다. 그래도 개수(HIST_MAX)나 용량(HIST_PAGE_BYTES)이
 *  넘치면 오래된 것부터(직접 저장한 것은 나중에, 가장 최근 둘은 남긴다). 문서 전체 용량(HIST_ALL_BYTES)이 넘치면 다른 페이지의 오래된 것도 지운다. */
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
    const last = new Map() // 페이지마다 가장 최근 것은 남긴다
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
/** 스냅샷 하나를 쌓는다(저장 예약은 부르는 쪽이). 마지막 버전과 같으면 쌓지 않고 null. */
function pushSnapshot(pageId, kind, state, at = nowIso()) {
  const mine = histOf(pageId), last = mine[mine.length - 1]
  const same = last && (last.blocks ? histKey(last) === histKey(state) : last.histHash === histHashOf(state))
  if (same) {
    if (kind !== 'manual' || last.kind === 'manual') return null
    const up = { ...last, kind: 'manual' } // 같은 내용을 직접 저장: 솎아내지 않게 표시만 바꾼다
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
/** 밀린 자동 스냅샷을 지금 남긴다. */
function histFlush(pageId) {
  if (!H.dirty.has(pageId)) return
  clearTimeout(H.dirty.get(pageId))
  H.dirty.delete(pageId)
  const p = histPage(pageId)
  if (p && !blankState(p)) addSnapshot(p, 'auto')
}
const histFlushSoon = (pageId) => setTimeout(() => histFlush(pageId), 0) // 그리는 도중에는 문서를 건드리지 않는다
/** renderPage 때마다: 페이지가 바뀌었으면 떠난 페이지의 스냅샷을 남기고, 새로 연 페이지의 고치기 전 모습을 기억한다. */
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
/** 변경이 있을 때마다(changeHooks) */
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
    } catch { /* 무시 */ }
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
/** 이 버전으로 복원(실행 취소 가능). 복원 전의 지금 상태도 버전으로 남긴다. */
async function restoreVersion(snapId) {
  const found = historyOf().find((x) => x.id === snapId)
  const s = found ? await mongoEnsureSnapBlocks(found) : null, p = s && histPage(s.page)
  if (!s || !s.blocks || !p || !needEdit()) return false
  if (pageLocked(p)) { toast(tt('This note is locked. Unlock it to restore.')); return false }
  endRun()
  if (!blankState(p) && pushSnapshot(p.id, 'restore', p)) quietTouch()
  const taken = new Set() // 그사이 다른 페이지로 옮겨 간 블록과 id가 겹치지 않게
  for (const q of S.doc.pages) { taken.add(q.id); if (q !== p) for (const b of q.blocks) taken.add(b.id) }
  const blocks = cloneJson(s.blocks).map((b) => (taken.has(b.id) ? { ...b, id: uid('b') } : b))
  // 동기화 블록: 다른 페이지에도 자리가 있는 묶음은 지금 내용을 그대로 둔다(옛 내용이 다른 페이지까지 번지지 않게)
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
/** 버전 복원: 행의 속성 값을 옛 값으로. 지금 없는 속성의 값은 버리고, ID 번호는 지금 것을 지키고, 관계형은 상대 쪽(양방향)도 함께 맞춘다. */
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
 * 옛 버전과 지금을 블록 단위로 견준다. 반환: [{ b, d }] — 옛 버전의 순서에 지금만 있는 블록을 끼워 넣은 목록.
 * d: '' 같음 · 'chg' 내용이 다름 · 'add' 옛 버전에만 있음(그 뒤 삭제됨 — 복원하면 되살아난다) · 'del' 지금만 있음(그 뒤 추가됨 — 복원하면 사라진다)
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
  if (S.mode === 'edit') { endRun(); histFlush(p.id) } // 지금까지 고친 것을 먼저 버전으로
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

