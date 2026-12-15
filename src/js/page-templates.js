// ---- 페이지 템플릿 ----------------------------------------------------------------
// 페이지(와 하위 페이지·DB·행)를 통째로 찍어 내는 틀. DB의 "새 행 템플릿"과는 다른 기능이다.
// 내 템플릿은 doc.templates에 사본으로 들어 있고, 고칠 때는 편집용 페이지(page.tplEdit = 템플릿 id)를 문서에 꺼내
// 보통 페이지처럼 고친 뒤 "템플릿에 저장"으로 다시 넣는다(편집용 페이지는 그때 사라진다).
/**
 * 페이지 묶음을 깊이 복제한다: 페이지·블록·동기화 묶음 id를 새로 발급하고, 묶음 안을 가리키는 부모·하위 페이지 블록·
 * 데이터베이스 블록·글 안의 링크(멘션·블록 링크)·버튼 동작·기본 행 템플릿·속성 값을 새 id로 다시 잇는다.
 * 묶음 밖을 가리키는 링크와 자산 참조(asset:키)는 그대로 둔다. 댓글·즐겨찾기는 가져가지 않는다.
 * rootAs를 주면 루트는 그 id의 (이미 있는) 페이지를 뜻한다 — 루트의 블록만 가져다 쓸 때.
 * 반환: { root, pages: [root, ...나머지] }
 */
function clonePageTree(pages, rootId, rootAs = null) {
  const pmap = new Map(pages.map((p) => [p.id, p.id === rootId && rootAs ? rootAs : uid('p')]))
  const bmap = new Map(), smap = new Map()
  for (const p of pages) for (const b of p.blocks || []) bmap.set(b.id, uid('b'))
  const ref = (v) => (typeof v === 'string' && pmap.has(v) ? pmap.get(v) : v)
  const fix = (html) => {
    if (!str(html).includes('data-page')) return html
    const d = INERT.createElement('div')
    d.innerHTML = html
    for (const a of d.querySelectorAll('a[data-page]')) {
      const old = a.getAttribute('data-page'), id = pmap.get(old) || old, blk = a.getAttribute('data-block')
      if (blk != null) {
        const nb = bmap.get(blk) || blk
        if (id === old && nb === blk) continue
        a.setAttribute('href', `#p/${id}/b/${nb}`); a.setAttribute('data-page', id); a.setAttribute('data-block', nb)
      } else if (id !== old) { a.setAttribute('href', '#p/' + id); a.setAttribute('data-page', id) }
    }
    return d.innerHTML
  }
  const block = (b) => {
    const c = { ...b, id: bmap.get(b.id) || uid('b') }
    if (c.type === 'page') c.page = ref(c.page)
    if (c.type === 'database') { c.db = ref(c.db); if (Array.isArray(c.views)) for (const v of c.views) { if (isObj(v) && v.db) v.db = ref(v.db); if (isObj(v) && Array.isArray(v.subOpen)) v.subOpen = v.subOpen.map(ref) } } // 링크된 보기의 하위 항목 펼침 상태
    if (c.type === 'synced') { if (!smap.has(c.sync)) smap.set(c.sync, 's-' + uid('b')); c.sync = smap.get(c.sync) }
    if (c.type === 'button' && Array.isArray(c.actions)) for (const x of c.actions) {
      if (!isObj(x)) continue
      for (const k of ['page', 'parent', 'db']) if (k in x) x[k] = ref(x[k])
      if (Array.isArray(x.blocks)) for (const u of x.blocks) if (isObj(u)) mapBlockHtml(u, fix)
    }
    return mapBlockHtml(c, fix) // 글 · 캡션 · 표의 칸(이미 깊은 사본이라 제자리에서 고친다)
  }
  const now = nowIso()
  const out = pages.map((p) => {
    const c = cloneJson(p)
    c.id = pmap.get(p.id)
    c.parent = pmap.get(p.parent) || null
    c.created = now
    for (const k of ['updated', 'fav', 'tplEdit', 'locked']) delete c[k] // 잠금은 가져가지 않는다: 템플릿으로 만든 페이지·편집용 페이지가 잠긴 채 생기지 않게
    if (isObj(c.db) && pmap.has(c.db.defaultTemplate)) c.db.defaultTemplate = pmap.get(c.db.defaultTemplate)
    if (isObj(c.db) && Array.isArray(c.db.views)) for (const v of c.db.views) if (isObj(v) && Array.isArray(v.subOpen)) v.subOpen = v.subOpen.map(ref) // 하위 항목의 펼침 상태도 사본의 행으로(subitems·deps 설정은 속성 id라 그대로 맞는다)
    // 관계형: 함께 복제된 DB끼리는 사본끼리 잇고, 묶음 밖의 DB와는 한쪽 방향으로 남긴다(밖의 짝 속성은 사본을 모른다)
    if (isObj(c.db) && Array.isArray(c.db.props)) for (const x of c.db.props) if (x.type === 'relation') { if (pmap.has(x.db)) x.db = pmap.get(x.db); else delete x.pair }
    if (isObj(c.props)) for (const [k, v] of Object.entries(c.props)) c.props[k] = Array.isArray(v) ? v.map(ref) : ref(v)
    c.blocks = (c.blocks || []).map(block)
    cmStripPage(c)
    return c
  })
  const root = out[Math.max(0, pages.findIndex((p) => p.id === rootId))]
  return { root, pages: [root, ...out.filter((p) => p !== root)] }
}
/** 페이지들을 parentId의 마지막 자손 뒤에(없으면 맨 끝에) 넣는다(commit 안에서). */
function addPagesUnder(parentId, list) {
  if (!list.length) return
  const all = S.doc.pages
  let at = all.length
  if (parentId && pageById(parentId)) { const d = pageDescendants(parentId); at = all.indexOf(d.length ? d[d.length - 1] : pageById(parentId)) + 1 }
  all.splice(at, 0, ...list)
}
/** 페이지들을 휴지통을 거치지 않고 없앤다(commit 안에서). 편집용 페이지를 거둘 때. */
function removePagesHard(ids) {
  S.doc.pages = S.doc.pages.filter((q) => !ids.has(q.id))
  if (!S.doc.pages.length) S.doc.pages.push(newPage(tt('New note')))
  if (ids.has(S.doc.home)) S.doc.home = S.doc.pages[0].id
}

const tb = (type, html = '', extra) => Object.assign(newBlock(type), type === 'code' ? { text: html } : type === 'divider' ? {} : type === 'page' ? { page: html } : type === 'database' ? { db: html } : { html }, extra)
const tplDb = (id, parent, title, props, views, rows) => [
  { id, title, icon: '', parent, blocks: [], db: normalizeDb({ props, views: views.map((v) => makeView(v, props)) }) },
  ...rows.map(([rt, rp], i) => ({ id: `${id}-r${i}`, title: rt, icon: '', parent: id, blocks: [], props: rp })),
]
const tplToday = () => fmtDate(ymd(new Date()))
/** 기본 제공 템플릿. make()는 [루트, ...하위] 페이지 묶음을 새로 만든다(id는 쓸 때 다시 발급된다). */
const BUILTIN_TEMPLATES = [
  { id: 'builtin:meeting', name: tt('Meeting notes'), icon: '📝', desc: tt('Agenda · Discussion · Decisions · Action items'), make: () => [{ id: 'r', title: tt('Meeting notes'), icon: '📝', parent: null, blocks: [
    tb('p', tt('<b>Date</b> {date}', { date: tplToday() })), tb('p', tt('<b>Attendees</b> ')), tb('p', tt('<b>Location</b> ')),
    tb('h2', tt('Agenda')), tb('number', tt('First topic')), tb('number', tt('Second topic')),
    tb('h2', tt('Discussion')), tb('bullet', ''),
    tb('h2', tt('Decisions')), tb('bullet', ''),
    tb('h2', tt('To-do')), tb('todo', tt('Owner — task (due date)')), tb('todo', ''),
    tb('callout', tt('Next meeting: '), { icon: '🗓️' }),
  ] }] },
  { id: 'builtin:todo', name: tt('To-do list'), icon: '✅', desc: tt('Today · This week · Later'), make: () => [{ id: 'r', title: tt('To-do list'), icon: '✅', parent: null, blocks: [
    tb('h2', tt('Today')), tb('todo', tt('The one most important thing')), tb('todo', ''), tb('todo', ''),
    tb('h2', tt('This week')), tb('todo', ''), tb('todo', ''),
    tb('h2', tt('Later')), tb('todo', ''),
    tb('divider'), tb('callout', tt("Check off what you finish, and move what's left to tomorrow at the end of the day."), { icon: '💡' }),
  ] }] },
  { id: 'builtin:diary', name: tt('Journal'), icon: '📔', desc: tt("What happened today · Highlights · Tomorrow's to-dos"), make: () => [{ id: 'r', title: tt('Journal — {date}', { date: tplToday() }), icon: '📔', parent: null, blocks: [
    tb('quote', tt('Today in one line: ')),
    tb('h3', tt('What happened today')), tb('p', ''),
    tb('h3', tt('Highlights')), tb('bullet', ''),
    tb('h3', tt('What could have gone better')), tb('bullet', ''),
    tb('h3', tt("Tomorrow's to-dos")), tb('todo', ''),
  ] }] },
  { id: 'builtin:project', name: tt('Project plan'), icon: '🚀', desc: tt('Goal · Timeline · Task board · Meeting log (sub-note)'), make: () => [
    { id: 'r', title: tt('Project plan'), icon: '🚀', parent: null, blocks: [
      tb('callout', tt('<b>Goal</b> What will be different when this project is done? Sum it up in one sentence.'), { icon: '🎯' }),
      tb('h2', tt('Overview')), tb('bullet', tt('<b>Background</b> ')), tb('bullet', tt('<b>Scope</b> ')), tb('bullet', tt('<b>People</b> ')),
      tb('h2', tt('Timeline')), tb('number', tt('Prepare — ')), tb('number', tt('Execute — ')), tb('number', tt('Wrap up — ')),
      tb('h2', tt('Tasks')), tb('database', 'tasks'),
      tb('h2', tt('Related notes')), tb('page', 'notes'),
      tb('h2', tt('Risks')), tb('toggle', tt('What if the schedule slips?'), { open: true }), tb('p', tt("Write down how you'll respond."), { indent: 1 }),
    ] },
    ...tplDb('tasks', 'r', tt('Tasks'), [
      { id: 'title', name: tt('Tasks', null, 'prop'), type: 'title' },
      { id: 'c-state', name: tt('Status'), type: 'status', options: [{ id: 'o-todo', name: tt('Not started'), color: 'default' }, { id: 'o-doing', name: tt('In progress'), color: 'blue' }, { id: 'o-done', name: tt('Done'), color: 'green' }] },
      { id: 'c-who', name: tt('Owner'), type: 'text' }, { id: 'c-due', name: tt('Due'), type: 'date' },
    ], ['board', 'table'], [[tt('Gather requirements'), { 'c-state': 'o-doing' }], [tt('Set the schedule'), { 'c-state': 'o-todo' }], [tt('Kickoff meeting'), { 'c-state': 'o-todo' }]]),
    { id: 'notes', title: tt('Meeting log'), icon: '🗒️', parent: 'r', blocks: [
      tb('p', tt('Notes from <a href="#p/r" data-page="r">Project plan</a> meetings, by date.')),
      tb('h3', tplToday()), tb('bullet', ''),
    ] },
  ] },
  { id: 'builtin:reading', name: tt('Reading list'), icon: '📚', desc: tt('Track what to read in a table and a board'), make: () => [
    { id: 'r', title: tt('Reading list'), icon: '📚', parent: null, blocks: [
      tb('p', tt('Collect the books, articles, and videos you want to get to, and track them by status. Open a row to leave notes.')),
      tb('database', 'list'),
    ] },
    ...tplDb('list', 'r', tt('Reading list'), [
      { id: 'title', name: tt('Title'), type: 'title' },
      { id: 'c-state', name: tt('Status'), type: 'status', options: [{ id: 'o-todo', name: tt('To read'), color: 'default' }, { id: 'o-doing', name: tt('Reading'), color: 'blue' }, { id: 'o-done', name: tt('Finished'), color: 'green' }] },
      { id: 'c-kind', name: tt('Type'), type: 'select', options: [{ id: 'o-book', name: tt('Book'), color: 'brown' }, { id: 'o-article', name: tt('Article'), color: 'purple' }, { id: 'o-video', name: tt('Video'), color: 'red' }] },
      { id: 'c-url', name: tt('Link'), type: 'url' }, { id: 'c-score', name: tt('Rating'), type: 'number' }, { id: 'c-done', name: tt('Finished on'), type: 'date' },
    ], ['table', 'board'], [[tt('First thing to read'), { 'c-state': 'o-todo', 'c-kind': 'o-book' }], ['', { 'c-state': 'o-todo' }]]),
  ] },
  { id: 'builtin:weekly', name: tt('Weekly plan'), icon: '🗓️', desc: tt("This week's goals and daily to-dos"), make: () => [{ id: 'r', title: tt('Weekly plan'), icon: '🗓️', parent: null, blocks: [
    tb('callout', tt("<b>This week's goals</b> "), { icon: '🎯' }),
    ...[1, 2, 3, 4, 5].flatMap((i) => [tb('h3', fmtDow(i, 'long')), tb('todo', '')]),
    tb('h3', tt('Weekend')), tb('bullet', ''),
    tb('h2', tt('Reflection')), tb('bullet', tt('What went well: ')), tb('bullet', tt('What to change next week: ')),
  ] }] },
]
const allTemplates = () => [...templatesOf(), ...BUILTIN_TEMPLATES]
const tplById = (id) => templatesOf().find((t) => t.id === id) || null
function tplSource(t) {
  if (!t.make) return { pages: t.pages, root: t.root }
  const pages = t.make()
  for (const p of pages) p.blocks = p.blocks.map((b) => normalizeBlock(b, b.id))
  return { pages, root: pages[0].id }
}

/** 페이지(와 하위 페이지·DB·행)를 내 템플릿으로 저장한다. 원본은 그대로 둔다. 반환: 템플릿 */
function saveAsTemplate(id) {
  const p = pageById(id)
  if (!p || !needEdit()) return null
  endRun()
  const { root, pages } = clonePageTree([p, ...pageDescendants(id)], id)
  root.parent = null
  delete root.props // DB의 행이었다면 속성 값은 두고 온다
  delete root.tpl
  const tpl = { id: uid('tpl'), name: p.title || tt('Untitled template'), icon: p.icon || '', created: nowIso(), root: root.id, pages }
  commit(() => setExtra('templates', [...templatesOf(), tpl]), { render: false })
  toastAction(tt('Saved “{name}” as a note template', { name: tpl.name }), tt('View templates'), () => openTemplates(), 5000)
  return tpl
}
/** 템플릿으로 새 페이지(하위 페이지까지)를 만들고 연다. 반환: 새 루트 페이지 id */
function newPageFromTemplate(tpl, parentId = null) {
  if (!needEdit()) return null
  if (parentId && !pageById(parentId)) parentId = null
  const src = tplSource(tpl)
  const { root, pages } = clonePageTree(src.pages, src.root)
  root.parent = parentId
  commit(() => {
    addPagesUnder(parentId, pages)
    if (parentId) { S.expanded.add(parentId); lsSet(expandKey(), [...S.expanded]) }
  }, { render: false })
  go(root.id)
  return root.id
}
/** 템플릿의 본문을 지금 있는 페이지에 넣는다. blockId가 있으면 그 블록 자리에(빈 블록이면 바꿔 넣고), 없으면 본문 전체를 바꾼다. */
function fillFromTemplate(tpl, pageId, blockId = null) {
  const p = pageById(pageId)
  if (!p || p.db || !needEdit()) return false
  if (pageLocked(p)) { toast(tt('This note is locked. Unlock it before inserting a template.')); return false }
  const src = tplSource(tpl)
  const asDb = !!src.pages.find((q) => q.id === src.root).db // 루트가 데이터베이스인 템플릿은 인라인 데이터베이스로 넣는다
  const { root, pages } = clonePageTree(src.pages, src.root, asDb ? null : p.id)
  commit(() => {
    let list = root.blocks
    if (asDb) { root.parent = p.id; list = [newBlock('database', { db: root.id })] }
    if (blockId) {
      const anchor = blockById(blockId, p), i = anchor ? p.blocks.indexOf(anchor) : p.blocks.length - 1
      if (anchor) for (const b of list) setIndent(b, indentOf(b) + indentOf(anchor))
      if (anchor && isRich(anchor.type) && !htmlToText(anchor.html)) p.blocks.splice(i, 1, ...list); else p.blocks.splice(i + 1, 0, ...list)
    } else {
      p.blocks = list
      if (!p.title) p.title = root.title
      if (!p.icon) p.icon = root.icon
      if (!asDb) for (const k of ['cover', 'coverPos', 'font', 'smallText', 'fullWidth']) if (root[k] != null && p[k] == null) p[k] = root[k]
    }
    if (!p.blocks.length) p.blocks.push(newBlock('p'))
    addPagesUnder(p.id, asDb ? pages : pages.slice(1))
  })
  return true
}
function renameTemplate(tplId, name) {
  const t = tplById(tplId)
  name = str(name).trim()
  if (!t || !name || name === t.name || !needEdit()) return false
  commit(() => setExtra('templates', templatesOf().map((x) => (x.id === tplId ? { ...x, name } : x))), { render: false })
  renderAll()
  return true
}
function removeTemplate(tplId) {
  if (!tplById(tplId) || !needEdit()) return false
  commit(() => setExtra('templates', templatesOf().filter((x) => x.id !== tplId)), { render: false })
  renderAll()
  return true
}
/** 템플릿 편집용 페이지(와 그 하위 페이지·행)의 id들. 문서에 잠깐 꺼내 둔 작업용 사본이라
 *  검색·알림·내보내기(전체)·사이드바·즐겨찾기·최근·백링크·멘션 후보에는 내놓지 않는다(템플릿 창의 "고치기"로 다시 연다). */
const NO_IDS = new Set()
/** 꺼내 둔 편집용 페이지들. 고치던 템플릿이 삭제된 것은 뺀다(돌아갈 길이 없으니 보통 페이지처럼 트리에 보인다). */
const tplEditRoots = () => S.doc.pages.filter((p) => p.tplEdit && tplById(p.tplEdit))
function tplEditIds() {
  const roots = tplEditRoots()
  if (!roots.length) return NO_IDS
  const ids = new Set()
  for (const r of roots) { ids.add(r.id); for (const d of pageDescendants(r.id)) ids.add(d.id) }
  return ids
}
/** 템플릿 고치기: 편집용 페이지를 문서에 꺼내 연다(이미 꺼내 둔 것이 있으면 그리로). */
const TPL_BACK = new Map() // 편집용 페이지 id → 돌아갈 페이지 id
function editTemplate(tplId) {
  const t = tplById(tplId)
  if (!t || !needEdit()) return null
  const open = S.doc.pages.find((p) => p.tplEdit === t.id)
  if (open) { go(open.id); return open.id }
  const { root, pages } = clonePageTree(t.pages, t.root)
  root.tplEdit = t.id
  TPL_BACK.set(root.id, S.pageId)
  commit(() => addPagesUnder(null, pages), { render: false })
  go(root.id)
  return root.id
}
/** 편집용 페이지를 거두고 돌아간다. save면 그 내용을 템플릿에 다시 넣는다(템플릿이 없어졌으면 새 템플릿으로). */
function closeTplEdit(pageId, save) {
  const p = pageById(pageId)
  if (!p || !p.tplEdit || !needEdit()) return false
  endRun()
  const t = tplById(p.tplEdit)
  const tree = [p, ...pageDescendants(p.id)], ids = new Set(tree.map((q) => q.id))
  const { root, pages } = clonePageTree(tree, p.id)
  root.parent = null
  const back = TPL_BACK.get(p.id)
  commit(() => {
    if (save && t) setExtra('templates', templatesOf().map((x) => (x.id === t.id ? { ...x, icon: p.icon || '', root: root.id, pages } : x)))
    else if (save) setExtra('templates', [...templatesOf(), { id: uid('tpl'), name: p.title || tt('Untitled template'), icon: p.icon || '', created: nowIso(), root: root.id, pages }])
    removePagesHard(ids)
  }, { render: false })
  TPL_BACK.delete(p.id)
  go(back && pageById(back) ? back : S.doc.home, { replace: true })
  if (save) toastAction(tt('Saved template “{name}”', { name: t ? t.name : p.title || tt('Untitled template') }), tt('View templates'), () => openTemplates(), 4000)
  return true
}
function tplEditBanner(p) {
  const t = tplById(p.tplEdit), edit = S.mode === 'edit'
  return h('div', { class: 'x-banner tpl' }, h('span', null, '🧩'),
    h('span', { class: 'grow' }, t ? tt("You're editing the note template “{name}”. Click “Save to template” to use these changes for notes you create from this template from now on; this editing note will then be removed.", { name: t.name })
      : tt('The template this note was editing has been deleted. You can save it as a new template or keep it as a regular note.')),
    edit && h('button', { class: 'primary', onclick: () => closeTplEdit(p.id, true) }, t ? tt('Save to template') : tt('Save as new template')),
    edit && h('button', { onclick: async () => {
      if (await modal({ title: tt('Cancel editing'), body: tt('Discard the changes made on this editing note? The template will stay as it is.'), actions: [{ label: tt('Keep editing') }, { label: tt('Discard'), value: true, danger: true }] })) closeTplEdit(p.id, false)
    } }, tt('Discard changes')),
    edit && h('button', { title: tt('Unlink from the template and keep this as a regular note'), onclick: () => commit(() => { delete p.tplEdit }) }, tt('Keep as regular note')))
}
/** 템플릿 고르기 · 관리. mode: new(새 페이지) · apply(빈 페이지를 템플릿으로 시작) · insert(/템플릿: 블록 자리에 넣기) */
function openTemplates({ mode = 'new', pageId = null, blockId = null } = {}) {
  if (!needEdit()) return
  const P = openPanel(mode === 'new' ? tt('🧩 Note templates') : mode === 'apply' ? tt('🧩 Start from a template') : tt('🧩 Insert a template'))
  const useLabel = mode === 'new' ? tt('Create note') : mode === 'apply' ? tt('Apply to this note') : tt('Insert here')
  const cur = pageById(S.pageId)
  const under = h('input', { type: 'checkbox' })
  const use = (t) => {
    P.close()
    if (mode === 'new') newPageFromTemplate(t, under.checked && cur ? cur.id : null)
    else fillFromTemplate(t, mode === 'apply' ? pageId : S.pageId, mode === 'insert' ? blockId : null)
  }
  const q = h('input', { type: 'search', class: 'xp-in grow', placeholder: tt('Search templates'), spellcheck: 'false' })
  const list = h('div', { class: 'xp-list' })
  const row = (t) => {
    const mine = !t.make
    let name
    if (mine) {
      name = h('input', { class: 'xp-name', value: t.name, spellcheck: 'false', title: tt('Template name'), 'aria-label': tt('Template name') })
      name.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) name.blur() })
      name.addEventListener('change', () => { if (!renameTemplate(t.id, name.value)) name.value = t.name; else paint() })
    }
    return h('div', { class: 'xp-row', dataset: { tpl: t.id } },
      h('span', { class: 'ic' }, iconNode(t.icon || defaultPageIcon())),
      h('div', { class: 'main' }, mine ? name : h('b', null, t.name),
        h('small', null, mine ? tt('{n} notes · Saved {when}', { n: t.pages.length, when: fmtWhen(t.created) }) : t.desc)),
      h('button', { class: 'xb primary', onclick: () => use(t) }, useLabel),
      mine && h('button', { class: 'xb', title: tt('Rename'), onclick: () => { name.focus(); name.select() } }, tt('Rename')),
      mine && h('button', { class: 'xb', title: tt("Edit the template's content"), onclick: () => { P.close(); editTemplate(t.id) } }, S.doc.pages.some((p) => p.tplEdit === t.id) ? tt('Editing — open') : tt('Edit')),
      mine && h('button', { class: 'xb danger', onclick: async () => {
        const ok = await modal({ title: tt('Delete template'), body: tt('Delete the note template “{name}”? Notes already created from it will stay.', { name: t.name }),
          actions: [{ label: tt('Cancel') }, { label: tt('Delete'), value: true, danger: true }] })
        if (ok) { removeTemplate(t.id); paint() }
      } }, tt('Delete')),
      !mine && h('button', { class: 'xb', title: tt('Copy to my templates and edit'), onclick: () => {
        const src = tplSource(t), c = clonePageTree(src.pages, src.root)
        const nt = { id: uid('tpl'), name: t.name, icon: t.icon || '', created: nowIso(), root: c.root.id, pages: c.pages }
        commit(() => setExtra('templates', [...templatesOf(), nt]), { render: false })
        P.close(); editTemplate(nt.id)
      } }, tt('Copy and edit')))
  }
  const paint = () => {
    const ql = q.value.trim().toLowerCase(), hit = (t) => !ql || (t.name + ' ' + (t.desc || '')).toLowerCase().includes(ql)
    const mine = templatesOf().filter(hit), built = BUILTIN_TEMPLATES.filter(hit)
    list.textContent = ''
    list.append(h('div', { class: 'xp-sec' }, tt('My templates')),
      ...(mine.length ? mine.map(row) : [h('div', { class: 'xp-empty' }, ql ? tt('No results') : tt("None yet. Choose “Save as note template” from a note's ⋯ menu or its menu in the sidebar, and it will show up here."))]),
      h('div', { class: 'xp-sec' }, tt('Built-in templates')), ...(built.length ? built.map(row) : [h('div', { class: 'xp-empty' }, tt('No results'))]))
  }
  q.addEventListener('input', paint)
  P.body.append(h('div', { class: 'xp-bar' }, q,
    mode === 'new' && cur && !cur.db && h('label', { class: 'hist-toggle', title: tt('When off, the note is created at the top level') }, under, tt('Create under “{title}”', { title: titleOf(cur) }))), list)
  paint()
  q.focus()
}
/** 새 빈 페이지의 안내: 그냥 쓰거나 템플릿으로 시작 */
let tplHintEl = null
const isBlankPage = (p) => !p.db && isLivePage(p) && !isRowPage(p) && !pageLocked(p) && p.blocks.length <= 1 && p.blocks.every((b) => b.type === 'p' && !b.html && !indentOf(b))
function renderTplHint(p, edit) {
  tplHintEl = null
  if (!edit || !isBlankPage(p)) return
  tplHintEl = h('div', { class: 'tpl-hint' }, tt('This note is empty. Start writing, or start from a template.'),
    h('div', { class: 'tpl-chips' },
      allTemplates().slice(0, 5).map((t) => h('button', { title: t.desc || tt('My templates'), onclick: () => fillFromTemplate(t, p.id) }, iconNode(t.icon || defaultPageIcon()), ' ' + t.name)),
      h('button', { onclick: () => openTemplates({ mode: 'apply', pageId: p.id }) }, tt('More templates…'))))
  ui.page.append(tplHintEl)
}

