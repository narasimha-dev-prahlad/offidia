// Export (Markdown · HTML · CSV · zip · PDF screen) and import (Notion zip · md · csv · offidia document merge)
const H = require('./lib/harness'), { chromium, ok } = H
const fs = require('fs'), path = require('path'), { readZip } = require('./lib/zip')
const SRC = H.TARGET, DIR = H.tmp('test'), FIX = H.fixture('export-import')
fs.mkdirSync(DIR, { recursive: true })
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
const DOC = {
  format: 'offidia/notes', version: 1, title: '시험 공간', home: 'p1', assets: { 'img-t1': PNG },
  pages: [
    { id: 'p1', title: '루트: Page/1', icon: '🏠', parent: null, blocks: [
      { id: 'b1', type: 'p', html: '<b>굵게</b> and <a href="#p/p2" data-page="p2">옛 Title</a> 멘션, <span data-color="red">Red</span>' },
      { id: 'b2', type: 'h2', html: 'Title 둘' },
      { id: 'b3', type: 'bullet', html: '하나' },
      { id: 'b4', type: 'bullet', html: '둘', indent: 1 },
      { id: 'b5', type: 'todo', html: 'To-do', checked: true },
      { id: 'b6', type: 'number', html: 'First' },
      { id: 'b7', type: 'toggle', html: 'Toggle' },
      { id: 'b8', type: 'p', html: 'Toggle 안', indent: 1 },
      { id: 'b9', type: 'quote', html: 'Quote<br>Second 줄' },
      { id: 'b10', type: 'callout', html: 'Callout', icon: '🔥', color: 'blue_bg' },
      { id: 'b11', type: 'code', text: 'const a = 1 < 2\n', lang: 'javascript' },
      { id: 'b12', type: 'divider' },
      { id: 'b13', type: 'image', src: 'asset:img-t1', caption: 'Images Description' },
      { id: 'b14', type: 'page', page: 'p2' },
      { id: 'b15', type: 'database', db: 'db1' },
    ] },
    { id: 'p2', title: '하위 (둘)', icon: '', parent: 'p1', blocks: [{ id: 'c1', type: 'p', html: '부모는 <a href="#p/p1" data-page="p1">x</a>' }, { id: 'c2', type: 'page', page: 'p3' }] },
    { id: 'p3', title: '손자', icon: '', parent: 'p2', blocks: [{ id: 'd1', type: 'p', html: '끝' }] },
    { id: 'db1', title: '책', icon: '', parent: 'p1', blocks: [], db: { props: [
      { id: 'title', name: 'Name', type: 'title' },
      { id: 'c-s', name: 'Status', type: 'select', options: [{ id: 'o1', name: 'Reading', color: 'blue' }, { id: 'o2', name: 'Done', color: 'green' }] },
      { id: 'c-n', name: '점수', type: 'number' }, { id: 'c-d', name: 'Date', type: 'date' }, { id: 'c-c', name: 'OK', type: 'checkbox' }],
    views: [{ id: 'v1', name: '표', type: 'table' }] } },
    { id: 'r1', title: '책 하나', icon: '', parent: 'db1', props: { 'c-s': 'o1', 'c-n': 4, 'c-d': '2026-12-11', 'c-c': true }, blocks: [{ id: 'e1', type: 'p', html: '행 본문, "따옴표"' }] },
    { id: 'r2', title: '책, 둘', icon: '', parent: 'db1', props: { 'c-s': 'o2', 'c-n': 5 }, blocks: [] },
    { id: 'r3', title: '책 셋', icon: '', parent: 'db1', props: { 'c-s': 'o2' }, blocks: [] },
    { id: 'q1', title: '다른 Top level', icon: '', parent: null, blocks: [{ id: 'f1', type: 'p', html: '혼자' }] },
  ],
}
;(async () => {
  fs.copyFileSync(SRC, path.join(DIR, 'offidia.html'))
  const browser = await chromium.launch()
  const ctx = await browser.newContext({ viewport: { width: 1200, height: 900 }, acceptDownloads: true })
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message))
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|net::ERR|favicon|CORS|Access to fetch/i.test(m.text())) errors.push('console: ' + m.text()) })
  await page.addInitScript(() => { delete window.showOpenFilePicker })
  await page.goto('file:///' + path.join(DIR, 'offidia.html').replace(/\\/g, '/'))
  await page.waitForSelector('.blk')
  const load = async (doc = DOC, at = doc.home) => { await page.evaluate(([d, at]) => { window.offidia.loadDoc(d); location.hash = '#p/' + at }, [doc, at]); await page.waitForTimeout(80) }
  const doc = () => page.evaluate(() => window.offidia.doc())
  const exportFiles = (o) => page.evaluate((o) => window.offidia.exportFiles(o).map((f) => ({ name: f.name, text: typeof f.data === 'string' ? f.data : null, size: f.data.length })), o)
  const zipB64 = (o) => page.evaluate(async (o) => {
    const blob = await window.offidia.zip(window.offidia.exportFiles(o))
    const u = new Uint8Array(await blob.arrayBuffer()); let s = ''
    for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192))
    return btoa(s)
  }, o)
  const importPaths = (paths, opt) => page.evaluate(async ([list, opt]) => {
    const files = list.map(([name, b64]) => new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], name))
    const p = window.offidia.importFiles(files, opt)
    // Close the result dialog when it appears
    const t = setInterval(() => { const b = [...document.querySelectorAll('.modal .acts button')].find((x) => x.textContent === 'OK'); if (b) b.click() }, 50)
    try { return await p } finally { clearInterval(t) }
  }, [paths.map((p) => [path.basename(p), fs.readFileSync(p).toString('base64')]), opt || {}])
  const closeModal = async () => { await page.evaluate(() => { const b = [...document.querySelectorAll('.modal .acts button')].find((x) => x.textContent === 'OK'); if (b) b.click() }) }

  await page.evaluate(() => window.offidia.setMode('edit'))
  ok(await page.evaluate(() => window.offidia.status().mode) === 'edit', 'Edit 모드')
  await load()

  // ---------- Markdown export ----------
  let files = await exportFiles({ format: 'md', scope: 'page', images: false, csv: false })
  ok(files.length === 1 && files[0].name === '루트 Page 1.md', 'md: one Page (Image·CSV None) = one file', files.map((f) => f.name))
  const md1 = files[0].text
  ok(md1.startsWith('# 루트: Page/1\n') && md1.includes('**굵게** and 하위 (둘) 멘션') && !md1.includes('#p/'), 'md: Scope 밖 멘션은 Title Text', md1.slice(0, 200))
  ok(md1.includes('| Name |') && !md1.includes('![') , 'md: CSV 끔 → 표는 본문에, Image 끔 → Image None')
  files = await exportFiles({ format: 'md', scope: 'page' })
  ok(files.map((f) => f.name).sort().join('|') === ['루트 Page 1.md', '루트 Page 1/img-t1.png', '루트 Page 1/책.csv'].sort().join('|'), 'md: 한 Page + Image + CSV', files.map((f) => f.name))
  files = await exportFiles({ format: 'md', scope: 'subtree' })
  const names = files.map((f) => f.name)
  ok(['루트 Page 1.md', '루트 Page 1/하위 (둘).md', '루트 Page 1/하위 (둘)/손자.md', '루트 Page 1/책.csv', '루트 Page 1/책/책 하나.md', '루트 Page 1/책/책, 둘.md', '루트 Page 1/img-t1.png'].every((n) => names.includes(n)) && names.length === 8, 'md: 하위 Contains Folder 구조', names)
  const mdRoot = files.find((f) => f.name === '루트 Page 1.md').text
  ok(mdRoot.includes('[하위 (둘)](루트%20Page%201/하위%20%28둘%29.md)') && mdRoot.includes('![Images Description](루트%20Page%201/img-t1.png)') && mdRoot.includes('[책](루트%20Page%201/책.csv)'), 'md: 상대 Path Link(멘션·Page·Image·DB)', mdRoot)
  const mdSub = files.find((f) => f.name.endsWith('하위 (둘).md')).text
  ok(mdSub.includes('[루트: Page/1](../루트%20Page%201.md)') && mdSub.includes('[손자](하위%20%28둘%29/손자.md)'), 'md: 하위 → 부모 상대 Path', mdSub)
  const csv = files.find((f) => f.name.endsWith('책.csv')).text
  ok(csv.includes('Name,Status,점수,Date,OK') && csv.includes('"책, 둘",Done,5,,No') && csv.includes('책 하나,Reading,4,2026-12-11,Yes'), 'md: CSV 내용', csv)
  ok(files.find((f) => f.name.endsWith('책 하나.md')).text.includes('Status: Reading\n점수: 4'), 'md: Row page Properties 줄')
  files = await exportFiles({ format: 'md', scope: 'all' })
  ok(files.some((f) => f.name === '다른 Top level.md') && files.length === 9, 'md: Total Task 공간', files.map((f) => f.name))

  // Verify the zip (read it directly, including CRC)
  fs.writeFileSync(path.join(DIR, 'out-md.zip'), Buffer.from(await zipB64({ format: 'md', scope: 'all' }), 'base64'))
  let pz = {}
  try { const z = readZip(fs.readFileSync(path.join(DIR, 'out-md.zip'))); pz = { bad: z.bad, names: z.names, comp: z.comp, utf8: z.utf8, txt: z.read('루트 Page 1.md').toString('utf8').slice(0, 20) } } catch (e) { pz = { err: e.message } }
  ok(pz.bad === null && pz.names && pz.names.length === 9 && pz.comp.includes(8) && pz.utf8 && pz.txt.startsWith('# 루트'), 'zip: 검증(CRC, UTF-8 Name, deflate)', pz)

  // ---------- Re-import the exported Markdown zip (round-trip) ----------
  await load({ format: 'offidia/notes', version: 1, title: '빈', home: 'z', pages: [{ id: 'z', title: '빈 Page', parent: null, blocks: [] }] })
  const undoLen = async () => page.evaluate(() => window.offidia.status().rev)
  let r = await importPaths([path.join(DIR, 'out-md.zip')])
  let d = await doc()
  const byTitle = (t) => d.pages.find((p) => p.title === t)
  ok(r && r.pages === 4 && r.databases === 1 && r.rows === 3 && r.images === 1, 'round-trip: result summary', r)
  const P1 = byTitle('루트: Page/1'), P2 = byTitle('하위 (둘)'), P3 = byTitle('손자'), DB = byTitle('책')
  ok(P1 && P2 && P3 && DB && P2.parent === P1.id && P3.parent === P2.id && DB.parent === P1.id && !!DB.db, 'round-trip: hierarchy', d.pages.map((p) => [p.title, p.parent]))
  const types = P1 ? P1.blocks.map((b) => b.type) : []
  ok(['p', 'h2', 'bullet', 'bullet', 'todo', 'number', 'bullet', 'p', 'quote', 'callout', 'code', 'divider', 'image', 'page', 'database'].join() === types.join(), '왕복: Blocks Type', types)
  if (P1) {
    ok(P1.blocks[0].html.includes(`data-page="${P2.id}"`) && P1.blocks[0].html.includes('<b>굵게</b>'), '왕복: 멘션 재Connections', P1.blocks[0].html)
    ok(P1.blocks[3].indent === 1 && P1.blocks[4].checked === true && P1.blocks[7].indent === 1, 'round-trip: indent·checked')
    ok(P1.blocks[8].html === 'Quote<br>Second 줄' && P1.blocks[9].icon === '🔥' && P1.blocks[9].html === 'Callout', 'round-trip: quote line break·callout', [P1.blocks[8], P1.blocks[9]])
    ok(P1.blocks[10].text === 'const a = 1 < 2\n' && P1.blocks[10].lang === 'javascript', 'round-trip: Code', P1.blocks[10])
    ok(/^asset:/.test(P1.blocks[12].src) && d.assets[P1.blocks[12].src.slice(6)] && P1.blocks[12].caption === 'Images Description', '왕복: Image 자산', P1.blocks[12])
    ok(P1.blocks[13].page === P2.id && P1.blocks[14].db === DB.id, 'round-trip: page link·inline DB blocks')
  }
  const rows = d.pages.filter((p) => DB && p.parent === DB.id)
  ok(rows.map((x) => x.title).join('|') === '책 하나|책, 둘|책 셋' && rows[0].blocks.length === 1 && rows[0].blocks[0].html === '행 본문, "따옴표"', '왕복: 행과 행 본문(Properties 줄 Remove)', rows.map((x) => [x.title, x.blocks]))
  ok(DB && DB.db.props.map((p) => p.name).join() === 'Name,Status,점수,Date,OK' && rows[0].props && Object.keys(rows[0].props).length === 4, '왕복: DB Properties', DB && [DB.db.props, rows[0].props])
  ok(P2 && P2.blocks[0].html.includes(`data-page="${P1.id}"`) && P2.blocks[1].type === 'page' && P2.blocks[1].page === P3.id, '왕복: 하위 → 부모 멘션')
  // One undo
  await closeModal()
  await page.keyboard.press('Control+z')
  await page.waitForTimeout(100)
  d = await doc()
  ok(d.pages.length === 1 && d.pages[0].id === 'z', 'import cancelled once restores', d.pages.map((p) => p.title))
  await page.keyboard.press('Control+Shift+z')
  await page.waitForTimeout(100)
  ok((await doc()).pages.length === 9, '다시 실행')

  // ---------- Notion Markdown & CSV zip (via UI: ⋯ → Import → file picker) ----------
  await load({ format: 'offidia/notes', version: 1, title: '빈', home: 'z', pages: [{ id: 'z', title: '빈 Page', parent: null, blocks: [{ id: 'zb', type: 'p', html: '' }] }] })
  await page.click('.ws-name')
  await page.click('.menu .item:has-text("Import")')
  await page.waitForSelector('.modal .x-form')
  await page.screenshot({ path: path.join(DIR, 'shot-import.png') })
  await page.selectOption('.modal .x-row select', { index: 1 }) // Move the current page down
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('.modal .acts button.primary')])
  await chooser.setFiles(path.join(FIX, 'notion-md.zip'))
  await page.waitForSelector('.modal:has-text("Import complete")')
  await page.screenshot({ path: path.join(DIR, 'shot-import-done.png') })
  const doneText = await page.textContent('.modal')
  ok(/Imported 3 notes/.test(doneText) && /1 database \(3 rows\)/.test(doneText) && /1 image/.test(doneText) && /1 skipped item/.test(doneText), '노션 md: 결과 요약 대화상자', doneText)
  await closeModal()
  d = await doc()
  const N = byTitle('프로젝트 노트'), NS = byTitle('하위 페이지'), ND = byTitle('더 깊은 페이지'), NDB = byTitle('읽을 책')
  ok(N && NS && ND && NDB && N.parent === 'z' && NS.parent === N.id && ND.parent === NS.id && NDB.parent === N.id, 'Notion md: hash-stripped titles and hierarchy', d.pages.map((p) => [p.title, p.parent]))
  ok(d.pages[0].blocks.some((b) => b.type === 'page' && b.page === (N && N.id)), '노션 md: Related to on the page Link Blocks')
  if (N) {
    const t = N.blocks.map((b) => b.type + (b.indent ? b.indent : ''))
    ok(t.join() === 'p,h2,bullet,bullet1,bullet2,todo,todo,number,number,quote,callout,code,divider,table,image,page,database,p', '노션 md: Blocks 변환', t)
    ok(N.blocks[0].html === '첫 문단은 두 줄로 이어집니다. <b>굵게</b> <i>기울임</i> <s>취소</s> <code>코드</code> <a href="https://example.com/a_b_c">링크</a> 그리고 snake_case_name.', 'Notion md: paragraph joining and inline formats', N.blocks[0].html)
    ok(N.blocks[6].checked === true && !N.blocks[5].checked, 'Notion md: to-do')
    ok(N.blocks[9].html === '인용 첫 줄<br>인용 둘째 줄', 'Notion md: quote merging', N.blocks[9].html)
    ok(N.blocks[10].type === 'callout' && N.blocks[10].icon === '💡' && N.blocks[10].html === '콜아웃 내용입니다', 'Notion md: <aside> callout', N.blocks[10])
    ok(N.blocks[11].lang === 'python' && N.blocks[11].text === 'def hi():\n    return "*not italic*"', '노션 md: Code 펜스', N.blocks[11])
    ok(N.blocks[13].type === 'table' && JSON.stringify(N.blocks[13].rows.slice(0,2)) === JSON.stringify([['이름','값'],['a','1']]) && N.blocks[13].hrow === true, '노션 md: 표 → table Blocks(수정된 기대)', N.blocks[13])
    ok(/^asset:/.test(N.blocks[14].src) && N.blocks[14].caption === '', '노션 md: Image 자산(File name Caption은 버림)', N.blocks[14])
    ok(N.blocks[15].page === NS.id && N.blocks[16].db === NDB.id, 'Notion md: subpage·DB blocks')
    ok(N.blocks[17].html === `본문 속 <a href="#p/${NS.id}" data-page="${NS.id}">하위 페이지</a> 멘션과 없는 파일.`, 'Notion md: body mention, missing file stays text', N.blocks[17].html)
  }
  const nrows = d.pages.filter((p) => NDB && p.parent === NDB.id)
  ok(nrows.length === 3 && NDB.db.props.map((p) => p.name).join() === '이름,상태,점수,태그', '노션 md: _all.csv 사용', NDB && NDB.db.props)
  ok(nrows[0] && nrows[0].blocks.map((b) => b.type).join() === 'p,bullet' && nrows[0].blocks[0].html === '행 본문 메모입니다.', '노션 md: 행 본문 Connections + Properties 줄 Remove', nrows[0] && nrows[0].blocks)
  ok(nrows[2] && nrows[2].blocks.length === 1 && nrows[2].blocks[0].html === '잘린 이름의 본문.', 'Notion md: truncated file names also link to rows', nrows[2] && nrows[2].blocks)
  ok(NS && NS.blocks[0].html.includes(`data-page="${N.id}"`), '노션 md: ../ Link')
  await page.keyboard.press('Control+z'); await page.waitForTimeout(100)
  d = await doc()
  ok(d.pages.length === 1 && d.pages[0].blocks.length === 1, 'UI import cancelled once', d.pages.map((p) => p.title))

  // Part-split zip
  r = await importPaths([path.join(FIX, 'notion-parts.zip')])
  ok(r && r.pages === 3 && r.databases === 1 && r.rows === 3 && r.images === 1, 'Notion Part split (zip in zip)', r)
  await page.keyboard.press('Control+z'); await page.waitForTimeout(100)

  // ---------- Notion HTML zip ----------
  r = await importPaths([path.join(FIX, 'notion-html.zip')])
  d = await doc()
  const HN = byTitle('HTML 노트'), HS = byTitle('하위'), HD = byTitle('표')
  ok(r && r.pages === 2 && r.databases === 1 && r.rows === 2 && r.images === 1 && r.skipped.some((s) => s.includes('Table of contents')), '노션 html: 요약', r)
  ok(HN && HS && HD && HS.parent === HN.id && HD.parent === HN.id && HN.icon === '🧪' && !!HD.db, 'Notion html: hierarchy·icons·DB', d.pages.map((p) => [p.title, p.parent]))
  if (HN) {
    const t = HN.blocks.map((b) => b.type + (b.indent ? b.indent : ''))
    ok(t.join() === 'p,bullet,bullet1,todo,callout,code,image,page,database', '노션 html: Blocks', t)
    ok(/^asset:/.test(HN.blocks[6].src) && HN.blocks[7].page === HS.id && HN.blocks[8].db === HD.id && HN.blocks[3].checked === true, '노션 html: Image·Link·Checked')
  }
  const hrows = d.pages.filter((p) => HD && p.parent === HD.id)
  ok(hrows.length === 2 && hrows[0].title === '행 하나' && hrows[0].blocks.length === 1 && hrows[0].blocks[0].html === '행 하나의 본문', 'Notion html: table → DB, row bodies', hrows)
  ok(HD && HD.db.props.map((p) => p.name + ':' + p.type).join() === 'Name:title,Tags:multi_select,Done:checkbox,Score:number', '노션 html: Properties 유형 추론', HD && HD.db.props.map((p) => p.name + ':' + p.type))
  ok(HS && HS.blocks[0].html.includes(`data-page="${HN.id}"`), '노션 html: 상대 Link → 멘션')
  await page.keyboard.press('Control+z'); await page.waitForTimeout(100)

  // ---------- Multiple loose files + front matter ----------
  r = await importPaths([path.join(FIX, 'alpha.md'), path.join(FIX, 'beta.md'), path.join(FIX, 'memo.txt'), path.join(FIX, 'people.csv')], { frontmatter: true })
  d = await doc()
  const A = byTitle('프런트 제목'), B = byTitle('Beta 문서'), M = byTitle('memo'), PC = byTitle('people')
  ok(r && r.pages === 3 && r.databases === 1 && A && B && M && PC && !!PC.db, 'loose files: md·txt·csv', [r, d.pages.map((p) => p.title)])
  if (A) {
    const t = A.blocks.map((b) => b.type)
    ok(t.join() === 'code,p,h1,p,p,h3,divider' && A.blocks[0].lang === 'yaml' && A.blocks[0].text.includes('tags: [a, b]'), '프런트매터 보존(Code Blocks) + Title', [t, A.blocks[0]])
    ok(A.blocks[1].html === `본문은 <a href="#p/${B.id}" data-page="${B.id}">Beta 문서</a>를 가리킨다.`, 'loose-file links → mentions', A.blocks[1].html)
    ok(A.blocks[2].html === 'Setext 제목' && A.blocks[3].html === '한 줄<br>강제 줄바꿈', 'setext title · forced line break', [A.blocks[2], A.blocks[3]])
    ok(A.blocks[4].html === '<b>밑줄굵게</b> <i>밑줄기울임</i> <b><i>둘다</i></b> <u>밑줄</u> *별표*', 'inline: __ _ *** <u> escapes', A.blocks[4].html)
  }
  ok(B && B.blocks.length === 2 && B.blocks[0].type === 'code' && B.blocks[0].lang === 'javascript' && B.blocks[0].text === 'const x = `a`' && B.blocks[1].src === 'https://example.com/x.png' && B.blocks[1].caption === '캡션 글', '~~~ fence (CRLF) · remote image caption', B && B.blocks)
  ok(M && M.blocks.map((b) => b.type + ':' + b.html).join('|') === 'h1:그냥 글|p:줄 둘', 'txt: 줄마다 Blocks', M && M.blocks)
  ok(d.pages.filter((p) => PC && p.parent === PC.id).length === 2, 'csv → 새 DB')
  await page.keyboard.press('Control+z'); await page.waitForTimeout(100)
  r = await importPaths([path.join(FIX, 'alpha.md')])
  d = await doc()
  ok(byTitle('프런트 제목') && byTitle('프런트 제목').blocks[0].type === 'p', '프런트매터 무시(Default)')
  await page.keyboard.press('Control+z'); await page.waitForTimeout(100)

  // ---------- HTML export → re-import ----------
  await load()
  files = await exportFiles({ format: 'html', scope: 'page' })
  ok(files.length === 1 && files[0].name === '루트 Page 1.html', 'html: one Page = one file', files.map((f) => f.name))
  const html1 = files[0].text
  fs.writeFileSync(path.join(DIR, 'out-page.html'), html1)
  ok(html1.includes('<h1 class="page-title">루트: Page/1</h1>') && html1.includes('src="data:image/png;base64,') && !html1.includes('contenteditable') && !/<script/i.test(html1) && html1.includes('<details><summary>Toggle</summary><div class="kids"><p>Toggle 안</p></div></details>'), 'html: 독립 Document(Edit기·스크립트 None, Image 내장, Toggle)', html1.slice(html1.indexOf('<body'), html1.indexOf('<body') + 600))
  ok(html1.includes('<ul class="todo"><li class="done"><input type="checkbox" disabled checked><span>To-do</span></li></ul>') && html1.includes('class="tk-keyword"') && html1.includes('<table class="collection-content">') && html1.includes('data-color="blue_bg"'), 'html: To-do·Code 색칠·DB 표·색')
  files = await exportFiles({ format: 'html', scope: 'subtree', csv: true })
  ok(files.length === 8 && files.some((f) => f.name === '루트 Page 1/책.csv') && files.some((f) => f.name === '루트 Page 1/책/책 하나.html'), 'html: 하위 Contains + CSV', files.map((f) => f.name))
  ok(files.find((f) => f.name === '루트 Page 1.html').text.includes('href="루트%20Page%201/하위%20%28둘%29.html"') && files.find((f) => f.name.endsWith('손자.html')).text.includes('class="xcrumbs"'), 'html: 상대 Link와 Path Show')
  fs.writeFileSync(path.join(DIR, 'out-html.zip'), Buffer.from(await zipB64({ format: 'html', scope: 'subtree', csv: false }), 'base64'))
  // Open the exported HTML in a browser
  const view = await ctx.newPage()
  await view.goto('file:///' + path.join(DIR, 'out-page.html').replace(/\\/g, '/'))
  ok(await view.evaluate(() => document.querySelector('.page-title').textContent === '루트: Page/1' && document.querySelector('figure img').naturalWidth === 1 && getComputedStyle(document.querySelector('.callout')).display === 'flex'), 'html: 브라우저에서 열림')
  await view.screenshot({ path: path.join(DIR, 'shot-export-html.png'), fullPage: true })
  await view.close()
  await load({ format: 'offidia/notes', version: 1, title: '빈', home: 'z', pages: [{ id: 'z', title: '빈 Page', parent: null, blocks: [] }] })
  r = await importPaths([path.join(DIR, 'out-html.zip')])
  d = await doc()
  const X1 = byTitle('루트: Page/1'), X2 = byTitle('하위 (둘)'), XD = byTitle('책')
  ok(r && X1 && X2 && XD && X2.parent === X1.id && !!XD.db && X1.icon === '🏠' && d.pages.filter((p) => p.parent === XD.id).length === 3, 'html 왕복: 계층·DB·Icons', [r, d.pages.map((p) => [p.title, p.parent])])
  if (X1) {
    const t = X1.blocks.map((b) => b.type + (b.indent ? b.indent : ''))
    ok(t.slice(0, 13).join() === 'p,h2,bullet,bullet1,todo,number,toggle,p1,quote,callout,code,divider,image' && X1.blocks.some((b) => b.type === 'page' && b.page === X2.id), 'html 왕복: Blocks', t)
    ok(X1.blocks[0].html.includes(`data-page="${X2.id}"`) && X1.blocks[0].html.includes('data-color="red"') && X1.blocks[4].checked === true && X1.blocks[9].icon === '🔥', 'html 왕복: 멘션·색·Checked·Callout', X1.blocks[0].html)
  }
  const xr = d.pages.find((p) => p.title === '책 하나')
  ok(xr && xr.parent === XD.id && xr.blocks.length === 1 && xr.props && Object.keys(xr.props).length === 4, 'html 왕복: 행 본문·Properties(href로 Connections)', xr)
  await page.keyboard.press('Control+z'); await page.waitForTimeout(100)

  // ---------- offidia JSON / HTML merge ----------
  await load()
  fs.writeFileSync(path.join(DIR, 'other.json'), JSON.stringify({ ...DOC, title: 'Different document', assets: { 'img-t1': PNG.replace('AAAAB', 'AAAAC'), 'img-new': PNG } }))
  r = await importPaths([path.join(DIR, 'other.json')])
  d = await doc()
  const ids = d.pages.map((p) => p.id), bids = d.pages.flatMap((p) => p.blocks.map((b) => b.id))
  ok(r && r.pages === 8 && d.pages.length === 16 && new Set(ids).size === 16 && new Set([...ids, ...bids]).size === ids.length + bids.length, 'JSON 합치기: id 충돌 → 새 id', [r, ids])
  const m1 = d.pages[8], m2 = d.pages[9]
  ok(m1.title === '루트: Page/1' && m1.id !== 'p1' && m2.parent === m1.id && m1.blocks[0].html.includes(`data-page="${m2.id}"`) && m1.blocks[13].page === m2.id && m1.blocks[14].db === d.pages[11].id && d.pages[12].parent === d.pages[11].id, 'JSON 합치기: 참조(부모·멘션·Link·DB) 다시 잇기', [m1.blocks[0], m1.blocks[13], m1.blocks[14]])
  ok(m1.blocks[12].src === 'asset:img-t1-2' && d.assets['img-t1-2'] && d.assets['img-t1'] === PNG, 'JSON merge: asset key collision', m1.blocks[12])
  await page.keyboard.press('Control+z'); await page.waitForTimeout(100)
  ok((await doc()).pages.length === 8, 'JSON 합치기 실행 Cancel')
  fs.writeFileSync(path.join(DIR, 'copy.html'), await page.evaluate(() => window.offidia.serialize()))
  r = await importPaths([path.join(DIR, 'copy.html')])
  ok(r && r.pages === 8 && (await doc()).pages.length === 16, 'offidia HTML File에서 합치기', r)
  await page.keyboard.press('Control+z'); await page.waitForTimeout(100)
  fs.writeFileSync(path.join(DIR, 'tool.py'), 'print(1)\n')
  r = await importPaths([path.join(DIR, 'tool.py')])
  ok(r && r.pages === 0 && r.skipped.length === 1 && (await doc()).pages.length === 8, '지원하지 않는 File은 Skipped', r)
  ok(await page.evaluate(() => !!document.querySelector('.modal')) === false, '대화상자 닫힘')

  // ---------- Drag and drop ----------
  const dropped = await page.evaluate(async (b64) => {
    const dt = new DataTransfer()
    dt.items.add(new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], 'beta.md', { type: 'text/markdown' }))
    const ev = new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt })
    document.querySelector('.page').dispatchEvent(ev)
    for (let i = 0; i < 100 && !document.querySelector('.modal'); i++) await new Promise((r) => setTimeout(r, 30))
    for (let i = 0; i < 100 && !/Import complete/.test((document.querySelector('.modal') || {}).textContent || ''); i++) await new Promise((r) => setTimeout(r, 30))
    return (document.querySelector('.modal') || {}).textContent || ''
  }, fs.readFileSync(path.join(FIX, 'beta.md')).toString('base64'))
  ok(/Imported 1 note/.test(dropped), 'File 끌어 놓기로 Import', dropped)
  await closeModal()
  ok(await page.evaluate(() => document.querySelector('.page-title').textContent) === 'Beta 문서', '가져온 Go to page')
  await page.keyboard.press('Control+z'); await page.waitForTimeout(100)

  // ---------- Export dialog (UI) + download ----------
  await load()
  await page.click('.ws-name')
  await page.click('.menu .item:has-text("Export")')
  await page.waitForSelector('.modal .x-form')
  await page.selectOption('.modal .x-row:nth-child(1) select', 'md')
  await page.selectOption('.modal .x-row:nth-child(2) select', 'subtree')
  await page.screenshot({ path: path.join(DIR, 'shot-export.png') })
  let [dl] = await Promise.all([page.waitForEvent('download'), page.click('.modal .acts button.primary')])
  ok(dl.suggestedFilename() === '루트_ Page_1.zip', '대화상자: zip Download', dl.suggestedFilename())
  await dl.saveAs(path.join(DIR, 'dl.zip'))
  let dz = {}
  try { const z = readZip(fs.readFileSync(path.join(DIR, 'dl.zip'))); dz = { bad: z.bad, n: z.names.length } } catch (e) { dz = { err: e.message } }
  ok(dz.bad === null && dz.n === 8, 'dialog: received zip verified', dz)
  await page.click('.ws-name')
  await page.click('.menu .item:has-text("Export")')
  ok(await page.evaluate(() => document.querySelector('.modal .x-row:nth-child(2) select').value) === 'subtree', '대화상자: Latest Select 기억')
  await page.selectOption('.modal .x-row:nth-child(1) select', 'html')
  await page.selectOption('.modal .x-row:nth-child(2) select', 'page')
  ;[dl] = await Promise.all([page.waitForEvent('download'), page.click('.modal .acts button.primary')])
  ok(dl.suggestedFilename() === '루트 Page 1.html', '대화상자: HTML 한 File Download', dl.suggestedFilename())
  const menuText = await page.evaluate(() => { document.querySelector('button[title="More"]').click(); const t = document.querySelector('.menu').textContent; document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); return t })
  await page.click('.ws-name')
  const docMenuText = await page.textContent('.doc-menu')
  ok(/Copy note as Markdown/.test(menuText) && !/Copy document JSON/.test(docMenuText) && /Download a copy/.test(docMenuText), 'Page menu는 Markdown Copy, Document 메뉴는 Download a copy(Document JSON Copy는 None)', { menuText, docMenuText })
  await page.keyboard.press('Escape')

  // ---------- PDF (print) ----------
  await page.evaluate(() => { window.__printed = 0; window.print = () => { window.__printed++ } })
  await page.click('.ws-name')
  await page.click('.menu .item:has-text("Export")')
  await page.selectOption('.modal .x-row:nth-child(1) select', 'pdf')
  ok(await page.evaluate(() => document.querySelectorAll('.modal .x-row')[3].hidden), '대화상자: PDF에서는 CSV Options 숨김')
  await page.selectOption('.modal .x-row:nth-child(2) select', 'subtree')
  await page.click('.modal .acts button.primary')
  await page.waitForFunction(() => window.__printed === 1)
  await page.emulateMedia({ media: 'print' })
  const pr = await page.evaluate(() => ({
    arts: document.querySelectorAll('.print-root article.xp').length, cls: document.body.classList.contains('x-printing'),
    app: getComputedStyle(document.getElementById('app')).display, root: getComputedStyle(document.querySelector('.print-root')).display,
    open: document.querySelector('.print-root details').open, title: document.title,
    brk: getComputedStyle(document.querySelectorAll('.print-root article.xp')[1]).breakBefore,
    link: document.querySelector('.print-root a[href^="#x-"]').getAttribute('href'), has: !!document.getElementById('x-p2'),
  }))
  ok(pr.arts === 7 && pr.cls && pr.app === 'none' && pr.root === 'block' && pr.open && pr.brk === 'page' && pr.link === '#x-p2' && pr.has && pr.title === '루트: Page/1', 'PDF: print copy (app hidden, subpages joined, page breaks, toggles expanded)', pr)
  await page.emulateMedia({ media: 'screen' })
  ok(await page.evaluate(() => getComputedStyle(document.querySelector('.print-root')).display) === 'none', 'PDF: 화면에서는 Copy이 안 보임')
  await page.emulateMedia({ media: null })
  const pdf = await page.pdf({ path: path.join(DIR, 'out.pdf'), format: 'A4' }) // afterprint fires when done
  const pages = (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length
  ok(pdf.length > 5000 && pages >= 7, 'PDF: real PDF render (≥ 7 pages)', { size: pdf.length, pages })
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')))
  ok(await page.evaluate(() => !document.querySelector('.print-root') && !document.body.classList.contains('x-printing') && /시험 공간/.test(document.title)), 'PDF: 인쇄 뒤 정리')

  // ---------- Paste (legacy Markdown parser) regression ----------
  await load({ format: 'offidia/notes', version: 1, title: 't', home: 'p1', pages: [{ id: 'p1', title: '시험', parent: null, blocks: [{ id: 'b1', type: 'p', html: '' }] }] })
  await page.click('.blk[data-id="b1"] .txt')
  await page.evaluate(() => {
    const dt = new DataTransfer()
    dt.setData('text/plain', '# Title\n줄 하나\n줄 둘 **굵게** <u>Text</u>\n- List\n  - 안쪽\n[] To-do\n```js\nlet a\n```\n| a | b |\n|---|---|\n| 1 | 2 |\n---')
    document.querySelector('.blk[data-id="b1"] .txt').dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: dt }))
  })
  await page.waitForTimeout(100)
  d = await doc()
  const pb = d.pages[0].blocks.map((b) => b.type + (b.indent ? b.indent : '') + ':' + (b.html || b.text || ''))
  ok(pb.join('|') === 'h1:Title|p:줄 하나|p:줄 둘 <b>굵게</b> &lt;u&gt;Text&lt;/u&gt;|bullet:List|bullet1:안쪽|todo:To-do|code:let a|table:|divider:' && JSON.stringify(d.pages[0].blocks.find((b) => b.type === 'table').rows) === JSON.stringify([['a','b'],['1','2']]), '붙여넣기: 줄마다 Blocks + 표는 table Blocks 하나', pb)
  await page.keyboard.press('Control+z'); await page.waitForTimeout(80)
  ok((await doc()).pages[0].blocks.length === 1, '붙여넣기 실행 Cancel')

  // ---------- Regression: input, undo, serialization round-trip ----------
  await page.click('.blk[data-id="b1"] .txt')
  await page.keyboard.type('안녕 hello')
  await page.waitForTimeout(1200)
  ok((await doc()).pages[0].blocks[0].html === '안녕 hello', '글 입력')
  await page.keyboard.press('Control+z'); await page.waitForTimeout(80)
  ok((await doc()).pages[0].blocks[0].html === '', '입력 실행 Cancel(입력 전 빈 Blocks으로 돌아옴)', (await doc()).pages[0].blocks)
  await load()
  const ser = await page.evaluate(() => window.offidia.serialize())
  const before = await page.evaluate(() => JSON.stringify(window.offidia.doc().pages, (k, v) => (k === 'updated' ? undefined : v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v)))
  ok(ser.includes('id="offidia-doc"') && !ser.includes('class="xdoc print-root"') && !/<body[^>]*x-printing/.test(ser), '직렬화에 인쇄용 Copy이 섞이지 않음')
  const back = await page.evaluate((html) => { const m = html.match(/id="offidia-doc">([\s\S]*?)<\/script>/); const okk = window.offidia.loadDoc(m[1]); return okk && JSON.stringify(window.offidia.doc().pages, (k, v) => (k === 'updated' ? undefined : v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v)) }, ser)
  ok(back === before, 'serialization → loadDoc round-trip')
  await page.click('.tnode:has-text("다른 Top level")')
  ok(await page.evaluate(() => document.querySelector('.page-title').textContent) === '다른 Top level', 'Open page')
  ok(errors.length === 0, 'no console errors', errors)
  await browser.close()
  console.log(H.fails() ? `\n${H.fails()} FAILED` : '\nALL PASS')
  process.exit(H.fails() ? 1 : 0)
})().catch((e) => { console.error(e); process.exit(2) })
