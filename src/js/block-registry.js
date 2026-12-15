// ---- 블록 종류 등록부 ---------------------------------------------------------
// 기본 블록(글·코드·이미지…)은 아래 함수들에 직접 들어 있고, 그 밖의 블록 종류는 defineBlock으로 등록한다(E4 참고).
// 등록한 종류는 모델 기본값·정화·종류 전환·렌더링·검색·내보내기·슬래시 메뉴·블록 메뉴에 자동으로 걸린다.
//   init(b)            새 블록의 기본 필드를 채운다
//   fields             이 종류만 쓰는 필드 이름(다른 종류로 바꿀 때 지운다)
//   normalize(b, out)  신뢰하지 않는 입력 b를 정화해 out에 채운다
//   render(b, el, ctx) .blk 요소 el 안을 채운다. ctx = { edit, text(html, 편집키, 자리표시, 태그) }
//                      블록 안에 편집 영역을 여럿 두려면 편집키를 "블록id:부분…"으로 주고 sync·keydown을 함께 정의한다(표의 칸)
//   sync(b, key, el)   그런 편집 영역의 DOM → 모델
//   keydown(e, el, b, key)  그런 편집 영역의 키 처리
//   plain(b)           검색용 평문
//   md(b, pad, list)   Markdown 한 덩어리(null이면 건너뜀). list: 함께 내보내는 블록들
//   html(b, list)      다른 앱에 붙여 넣을 HTML
//   live, sig(b)       live가 true면 문서가 바뀔 때 sig(b)가 달라진 줄만 다시 그린다(목차·이동 경로처럼 다른 내용을 비추는 블록).
//                      render에서 el.dataset.sig에 같은 값을 적어 둔다
//   container, renderKids(b, el, blocks, i, end, edit)  container가 true면 자식(더 깊이 들여쓴 블록)을 스스로 배치한다(다단)
//   menu(b)            블록 메뉴(⋮⋮)에 덧붙일 항목들
//   slash              슬래시 메뉴 항목 [{ t, label, hint, icon, kw, 그리고 다음 중 하나:
//                        make(지금 블록) → 새 블록(들) [+ after(만든 블록들)] | convert(블록) 그 블록을 바꾼다 | run(블록, 편집 영역) 직접 처리 }]
// 마우스로 블록 안을 누를 때 사각형 선택이 시작되지 않게 하려면 그 요소에 data-norubber 속성을 준다.
const BLOCK_DEFS = {}
const MORE_SLASH = []
function defineBlock(type, def) {
  BLOCK_DEFS[type] = def
  KNOWN_TYPES.add(type)
  for (const it of def.slash || []) MORE_SLASH.push(it)
}
const isHeading = (t) => t === 'h1' || t === 'h2' || t === 'h3'
/** 접고 펼 수 있는 블록인가: 토글 목록, 토글 제목(제목 블록 + toggle:true). 자식은 더 깊이 들여쓴 뒤따르는 블록. */
const isToggle = (b) => !!b && (b.type === 'toggle' || (!!b.toggle && isHeading(b.type)))

function newBlock(type = 'p', extra = {}) {
  const b = { id: uid('b'), type }
  if (BLOCK_DEFS[type]) { if (BLOCK_DEFS[type].init) BLOCK_DEFS[type].init(b) }
  else if (type === 'code') b.text = ''
  else if (type === 'image') { b.src = ''; b.caption = '' }
  else if (type === 'page') b.page = ''
  else if (type === 'database') b.db = ''
  else if (MEDIA_TYPES.has(type)) mediaDefaults(b, type)
  else if (XTYPE_INIT[type]) XTYPE_INIT[type](b)
  else if (type !== 'divider') b.html = ''
  if (type === 'callout') b.icon = '💡'
  return Object.assign(b, extra)
}
function newPage(title = '', parent = null) {
  return { id: uid('p'), title, icon: '', parent, created: nowIso(), blocks: [newBlock('p')] }
}

function normalizeBlock(b, id) {
  const type = str(b.type) || 'p'
  const out = { ...b, id, type }
  const ind = Math.floor(Number(b.indent) || 0)
  if (ind > 0) out.indent = Math.min(8, ind); else delete out.indent
  if (BLOCK_DEFS[type]) { delete out.html; if (BLOCK_DEFS[type].normalize) BLOCK_DEFS[type].normalize(b, out) }
  else if (type === 'code') { out.text = typeof b.text === 'string' ? b.text : htmlToText(b.html); delete out.html; out.lang = str(b.lang) }
  else if (type === 'image') { out.src = safeSrc(b.src); out.caption = sanitizeInline(b.caption) }
  else if (type === 'page') out.page = str(b.page)
  else if (type === 'database') { out.db = str(b.db); delete out.html }
  else if (MEDIA_TYPES.has(type)) normalizeMedia(out, b)
  else if (type === 'button') normalizeButton(out)
  else if (type === 'synced') normalizeSynced(out)
  else if (type !== 'divider') out.html = sanitizeInline(b.html)
  if (type === 'code' || type === 'image') normalizeMediaProps(out, b)
  if (type === 'todo') { if (b.checked) out.checked = true; else delete out.checked }
  // 할 일 알림(todo-remind.js): todo 블록만 {date, rm}을 갖는다. 다른 타입은 지운다.
  if (type === 'todo') { const rm = typeof cleanRemind === 'function' ? cleanRemind(b.remind) : null; if (rm) out.remind = rm; else delete out.remind }
  else delete out.remind
  if (type === 'toggle') { if (b.open) out.open = true; else delete out.open }
  if (isHeading(type)) { if (b.toggle) { out.toggle = true; if (b.open) out.open = true; else delete out.open } else delete out.toggle }
  if (type === 'callout') out.icon = str(b.icon) || '💡'
  const color = validColor(b.color)
  if (color) out.color = color; else delete out.color
  return out
}

/** 블록이 가진 인라인 html 조각들: 글, 캡션, 표의 칸. (댓글 표시·멘션·링크를 찾을 때 쓴다) */
function blockHtmls(b) {
  const out = []
  if (typeof b.html === 'string') out.push(b.html)
  if (typeof b.caption === 'string') out.push(b.caption)
  if (b.type === 'table' && Array.isArray(b.rows)) for (const r of b.rows) if (Array.isArray(r)) for (const c of r) if (typeof c === 'string' && c) out.push(c)
  return out
}
/** 그 조각들을 fn(html)의 결과로 바꾼다(문자열이 아닌 결과는 무시). */
function mapBlockHtml(b, fn) {
  const put = (o, k) => { if (typeof o[k] === 'string' && o[k]) { const v = fn(o[k]); if (typeof v === 'string' && v !== o[k]) o[k] = v } }
  put(b, 'html'); put(b, 'caption')
  if (b.type === 'table' && Array.isArray(b.rows)) for (const r of b.rows) if (Array.isArray(r)) for (let i = 0; i < r.length; i++) put(r, i)
  return b
}
const DOC_ICON_DEFAULT = '📒'
/** 신뢰하지 않는 JSON → 문서. 모르는 필드는 보존한다(형식은 덧붙이기만). 문서가 아니면 null. */
function normalizeDoc(raw) {
  if (!isObj(raw) || !Array.isArray(raw.pages)) return null
  if (raw.format && raw.format !== FORMAT) return null
  const doc = { ...raw, format: FORMAT, version: Number.isInteger(raw.version) ? raw.version : 1 }
  doc.docId = str(raw.docId) || uuid()
  doc.title = str(raw.title) || tt('My notes')
  // 문서 아이콘: 페이지 아이콘과 같은 형식(이모지 | 'asset:키' | 주소). 필드가 없으면(새 문서 · 예전 문서) 기본 아이콘, ""이면 아이콘 없음
  doc.icon = typeof raw.icon === 'string' ? raw.icon : DOC_ICON_DEFAULT
  doc.assets = {}
  // 자산: 이미지·미디어, 그리고 데이터베이스의 파일 속성에 담은 파일(data: 주소)
  if (isObj(raw.assets)) for (const [k, v] of Object.entries(raw.assets)) if (validAssetData(str(v))) doc.assets[k] = v
  // id는 페이지와 블록을 통틀어 유일하다. 중복은 바이트로부터 결정적으로 고친다.
  const seen = new Set()
  const fixId = (id, fallback) => {
    let v = str(id) || fallback
    if (seen.has(v)) { let n = 1; while (seen.has(`${v}~${n}`)) n++; v = `${v}~${n}` }
    seen.add(v)
    return v
  }
  doc.pages = raw.pages.filter(isObj).map((p, i) => {
    const page = { ...p, id: fixId(p.id, `p${i}`), title: str(p.title), icon: str(p.icon), parent: str(p.parent) || null }
    page.blocks = (Array.isArray(p.blocks) ? p.blocks : []).filter(isObj).map((b, j) => normalizeBlock(b, fixId(b.id, `${page.id}-b${j}`)))
    tidyColumns(page.blocks)
    if ('db' in p) { const db = normalizeDb(p.db); if (db) page.db = db; else delete page.db }
    if ('props' in p) { if (isObj(p.props)) page.props = { ...p.props }; else delete page.props }
    if ('comments' in p) { const cm = normalizeComments(p.comments); if (cm) page.comments = cm; else delete page.comments }
    normalizePageLook(page)
    const prm = typeof cleanRemind === 'function' ? cleanRemind(page.remind) : null; if (prm) page.remind = prm; else delete page.remind // 페이지 알림(todo-remind.js)
    return page
  })
  const byId = new Map(doc.pages.map((p) => [p.id, p]))
  for (const p of doc.pages) if (p.parent && (!byId.has(p.parent) || p.parent === p.id)) p.parent = null
  for (const p of doc.pages) { // 부모 순환 끊기
    const chain = new Set([p.id])
    for (let q = byId.get(p.parent); q; q = byId.get(q.parent)) {
      if (chain.has(q.id)) { p.parent = null; break }
      chain.add(q.id)
    }
  }
  normalizeExtras(doc, raw, fixId) // 휴지통 · 페이지 템플릿 · 버전 기록
  normalizeEmojis(doc) // 사용자 이모지
  normalizePeople(doc) // 구성원(가져온 작성자 · 멘션 · 사람 속성 · 댓글 작성자가 가리킨다)
  normalizeDbExtras(doc, byId) // 링크된 보기(블록의 views), 새 행 템플릿
  if (!doc.pages.length) doc.pages.push(newPage(tt('New note')))
  syncEnforce(doc, syncState(doc)) // 동기화 블록: 사본에 원본 내용을 펼친다
  linkedFix(doc) // 링크된 보기: 빈 보기 묶음·겹친 보기 id
  if (!byId.has(doc.home)) doc.home = doc.pages[0].id
  normalizeDbRows(doc)
  return doc
}
/** 문서 JSON 글 → 문서. 시작 문서는 English(doc.json)라 따로 옮기지 않는다.
 *  assets: 문서 블록 밖의 자산 블록에서 읽은 자산(큰 문서 — core-fileformat.js). 문서 JSON에 같은 키가 있으면 그쪽이 앞선다. */
function parseDocText(text, assets) {
  try {
    const raw = JSON.parse(text)
    if (assets && isObj(raw) && Object.keys(assets).length) raw.assets = { ...assets, ...(isObj(raw.assets) ? raw.assets : null) }
    return normalizeDoc(raw)
  } catch { return null }
}
/** 이 HTML 파일이 열릴 때 담고 있던 문서(문서 블록 + 자산 블록). 블록이 비었거나 읽을 수 없으면 null */
const bootDoc = () => (BOOT_BLOCK ? parseDocText(BOOT_BLOCK, BOOT_ASSETS) : null)

/** docId를 주지 않으면 새로 만든다. 빈 셸은 파일 위치에서 얻은 id를 줘서, 저장 전 새로고침해도
 *  같은 문서로 인식되게 한다(임시본, 기억한 파일 핸들이 docId로 찾아지므로). */
function starterDoc(docId = uuid()) {
  const home = 'p-start', demo = 'p-demo'
  const B = (type, html, extra) => Object.assign(newBlock(type), type === 'code' ? { text: html } : type === 'page' ? { page: html } : { html }, extra)
  return normalizeDoc({
    format: FORMAT, version: 1, docId, title: tt('My notes'), home, modified: nowIso(),
    pages: [
      { id: home, title: tt('Getting started'), icon: '👋', parent: null, created: nowIso(), blocks: [
        B('p', tt('offidia is a note app in <b>a single HTML file</b>. Your document, the viewer, and the editor all live inside this file.')),
        B('callout', tt('Click <b>Edit</b> in the top right and choose this HTML file you have open. From then on, every change is saved to this file in real time. (Chrome · Edge)'), { icon: '✏️' }),
        B('h2', tt('In edit mode')),
        B('bullet', tt('Type <code>/</code> to open the block menu.')),
        B('bullet', tt('At the start of a line, type <code>#</code> <code>-</code> <code>1.</code> <code>[]</code> <code>&gt;</code> <code>```</code> <code>---</code> to format it like Markdown.')),
        B('bullet', tt('Select text to bring up the formatting toolbar. <code>Ctrl+B</code> <code>Ctrl+I</code> <code>Ctrl+U</code> <code>Ctrl+E</code> (code) <code>Ctrl+K</code> (link)')),
        B('bullet', tt('Indent with <code>Tab</code> · <code>Shift+Tab</code>, and drag the ⋮⋮ handle to the left of a line to move a block. Click the handle to open its menu (delete, duplicate, turn into, color).')),
        B('bullet', tt('Press <code>Esc</code> to select the current block. Drag from an empty area, or drag across text into other blocks, to select several blocks. You can move, copy, or delete selected blocks all at once.')),
        B('bullet', tt('Link to other notes with <code>[[</code> or <code>@</code>. On the linked note, open <b>Backlinks</b> from the ⋯ menu to see the list below its title.')),
        B('bullet', tt('Create a database with <code>/table</code> <code>/board</code> <code>/calendar</code>. Each row is a note with its own properties (select, date, number…).')),
        B('bullet', tt('<code>Ctrl+Z</code> undo · <code>Ctrl+Shift+Z</code> redo · <code>Ctrl+P</code> search notes · <code>Ctrl+S</code> save now')),
        B('h2', tt('Real-time file saving')),
        B('number', tt('The first time you enter edit mode, choose this HTML file once to grant write access.')),
        B('number', tt('Shortly after each edit, <b>only the document block</b> of the file is rewritten. The app code stays byte-for-byte the same.')),
        B('number', tt("If another program changes the file, it's detected and reloaded. If both sides changed, you're asked which version to keep.")),
        B('todo', tt('Take notes in a single HTML file'), { checked: true }),
        B('todo', tt('Try creating a sub-note')),
        B('toggle', tt('What about Firefox · Safari?')),
        B('p', tt('They lack the API for writing files directly (File System Access), so <code>Ctrl+S</code> downloads a new file. Unsaved changes are kept temporarily in this browser.'), { indent: 1 }),
        B('page', demo),
      ] },
      { id: demo, title: tt('Block tour'), icon: '🧩', parent: home, created: nowIso(), blocks: [
        B('p', tt('<b>Bold</b>, <i>italic</i>, <u>underline</u>, <s>strikethrough</s>, <code>code</code>, <mark>highlight</mark>, <a href="https://example.com">link</a>.')),
        B('quote', tt('Simple things last.')),
        B('divider'),
        B('h3', tt('List')),
        B('bullet', tt('An item')),
        B('bullet', tt('A nested item'), { indent: 1 }),
        B('bullet', tt('Even deeper'), { indent: 2 }),
        B('number', tt('First')),
        B('number', tt('Second')),
        B('h3', tt('Code')),
        B('code', tt('function hello(name) {\n  return `Hello, ${name}!`\n}'), { lang: 'javascript' }),
        B('callout', tt('Callouts hold content that should stand out.'), { icon: '💡' }),
        B('h3', tt('Database')),
        Object.assign(newBlock('database'), { db: 'p-books' }),
      ] },
      { id: 'p-books', title: tt('Books to read'), icon: '', parent: demo, created: nowIso(), blocks: [], db: {
        props: [
          { id: 'title', name: tt('Name'), type: 'title' },
          { id: 'c-state', name: tt('Status'), type: 'status', options: [{ id: 'o-todo', name: tt('To read'), color: 'default' }, { id: 'o-doing', name: tt('Reading'), color: 'blue' }, { id: 'o-done', name: tt('Finished'), color: 'green' }] },
          { id: 'c-tags', name: tt('Genre'), type: 'multi_select', options: [{ id: 'o-sci', name: tt('Science'), color: 'purple' }, { id: 'o-essay', name: tt('Essay'), color: 'orange' }, { id: 'o-dev', name: tt('Programming'), color: 'blue' }] },
          { id: 'c-score', name: tt('Rating'), type: 'number' },
          { id: 'c-date', name: tt('Started'), type: 'date' },
        ],
        views: [{ id: 'v-table', name: tt('Table'), type: 'table' }, { id: 'v-board', name: tt('Board'), type: 'board', group: 'c-state' }, { id: 'v-cal', name: tt('Calendar'), type: 'calendar', date: 'c-date' }],
      } },
      { id: 'p-book1', title: tt('The Science of Cooking'), icon: '🍳', parent: 'p-books', created: nowIso(), props: { 'c-state': 'o-doing', 'c-tags': ['o-sci'], 'c-score': 4, 'c-date': new Date().toISOString().slice(0, 10) },
        blocks: [B('p', tt('Each row is a note. Leave your notes here.'))] },
      { id: 'p-book2', title: tt('Walking Slowly'), icon: '', parent: 'p-books', created: nowIso(), props: { 'c-state': 'o-done', 'c-tags': ['o-essay'], 'c-score': 5 }, blocks: [] },
      { id: 'p-book3', title: tt('Designing Small Programs'), icon: '', parent: 'p-books', created: nowIso(), props: { 'c-state': 'o-todo', 'c-tags': ['o-dev', 'o-sci'] }, blocks: [] },
    ],
  })
}
