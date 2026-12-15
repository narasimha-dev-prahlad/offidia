// 교차 시나리오 스모크 테스트: w09(그룹·계산·필터 묶음) × w10(차트·양식·타임라인) × w11(선택·열 순서·옆 창·링크된 보기·템플릿)
const H = require('./lib/harness'), { chromium, ok } = H
const fs = require('fs'), path = require('path')
const SRC = H.TARGET
const COPY = path.resolve(H.dir, 'copy-x1.html')
fs.copyFileSync(SRC, COPY)
const opt = (id, name, color = 'default') => ({ id, name, color })
const today = new Date(), pad = (n) => String(n).padStart(2, '0')
const D0 = (off) => { const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + off); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` }
const V = (id, type, extra = {}) => ({ id, name: id, type, sorts: [], filters: [], hidden: [], widths: { title: 150, 'c-st': 90, 'c-tag': 90, 'c-n': 80, 'c-d': 90, 'c-ck': 60, 'c-t': 70 }, ...extra })
const doc = {
  format: 'offidia/notes', version: 1, docId: 'x1', title: 'X', home: 'home',
  pages: [
    { id: 'home', title: '홈', parent: null, blocks: [{ id: 'b1', type: 'p', html: 'hi' }, { id: 'bo', type: 'database', db: 'db1' },
      { id: 'bl', type: 'database', db: 'db1', views: [
        V('lv1', 'table'),
        V('lv2', 'chart', { chart: { kind: 'bar', x: 'c-st', y: 'count' } }),
        V('lv3', 'timeline', { date: 'c-d', timeline: { unit: 'day', cols: [] } }),
        V('lv4', 'form'),
        V('lv5', 'list', { group: 'c-ck', filters: [{ group: 'or', items: [{ prop: 'c-st', op: 'is', value: 's3' }, { prop: 'c-n', op: 'gt', value: 1000 }] }] }),
        V('lv6', 'board', { group: 'c-st', subGroup: 'c-ck' }),
        V('lv7', 'gallery', { group: 'c-st', open: 'center' }),
      ] }] },
    { id: 'db1', title: '프로젝트', parent: 'home', blocks: [], db: {
      defaultTemplate: 't1',
      props: [{ id: 'title', name: 'Name', type: 'title' },
        { id: 'c-st', name: 'Status', type: 'status', options: [opt('s1', 'Not started'), opt('s2', 'In progress', 'blue'), opt('s3', 'Done', 'green')] },
        { id: 'c-tag', name: 'Tags', type: 'multi_select', options: [opt('t1', 'Red', 'red'), opt('t2', 'Blue', 'blue')] },
        { id: 'c-n', name: '금액', type: 'number', format: 'comma' },
        { id: 'c-d', name: 'Date', type: 'date' },
        { id: 'c-ck', name: 'OK', type: 'checkbox' },
        { id: 'c-t', name: '메모', type: 'text' }],
      views: [V('v1', 'table', { group: 'c-st', calc: { 'c-n': 'sum' } })] } },
    ...[
      ['r1', '가', { 'c-st': 's1', 'c-tag': ['t1'], 'c-n': 100, 'c-d': D0(0), 'c-ck': true, 'c-t': 'apple' }],
      ['r2', '나', { 'c-st': 's2', 'c-tag': ['t1', 't2'], 'c-n': 250, 'c-d': D0(2), 'c-t': 'banana' }],
      ['r3', '다', { 'c-st': 's2', 'c-n': 1200, 'c-d': D0(-4), 'c-ck': true, 'c-t': 'apple' }],
      ['r4', '라', { 'c-st': 's3', 'c-tag': ['t2'], 'c-n': 50, 'c-d': D0(5) }],
      ['r5', '마', { 'c-n': 5, 'c-t': 'cherry' }],
      ['r6', '바', { 'c-st': 's1', 'c-n': -30, 'c-d': D0(-3) }],
    ].map(([id, title, props]) => ({ id, title, parent: 'db1', blocks: [], props, created: '2026-12-01T00:00:00.000Z' })),
    { id: 't1', title: 'Built-in templates', parent: 'db1', tpl: true, props: { 'c-n': 999, 'c-t': 'tplmemo', 'c-d': D0(1) }, blocks: [{ id: 'tb1', type: 'p', html: 'TPLBODY' }], created: '2026-12-01T00:00:00.000Z' },
  ], assets: {},
}
let browser
const errs = []
;(async () => {
  browser = await chromium.launch()
  const page = await browser.newPage({ viewport: { width: 1500, height: 2600 } })
  page.on('pageerror', (e) => errs.push('pageerror: ' + e.message + '\n' + (e.stack || '')))
  page.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text()) })
  await page.addInitScript(() => { delete window.showOpenFilePicker; try { localStorage.clear() } catch {} })
  await page.goto('file:///' + COPY.replace(/\\/g, '/'))
  await page.waitForFunction(() => window.offidia)
  const w = (ms = 70) => page.waitForTimeout(ms)
  await page.evaluate((d) => window.offidia.loadDoc(d), doc); await w()
  await page.evaluate(() => { location.hash = '#p/home' }); await w()
  await page.evaluate(() => window.offidia.setMode('edit')); await w(150)
  const D = () => page.evaluate(() => window.offidia.doc())
  const dbv = async (id) => (await D()).pages.find((p) => p.id === 'db1').db.views.find((v) => v.id === id)
  const lv = async (id) => (await D()).pages.find((p) => p.id === 'home').blocks.find((b) => b.id === 'bl').views.find((v) => v.id === id)
  const rows = async () => (await D()).pages.filter((p) => p.parent === 'db1' && !p.tpl)
  const O = '.db:not(.linked)', L = '.db.linked'
  const setSel = async (label, value) => { await page.locator(`.dbpop label.row:has(.lb:text-is("${label}")) select`).selectOption(value); await w() }
  const esc = async () => { await page.keyboard.press('Escape'); await w() }
  const closePeek = async () => { if (await page.$('.peek')) { await page.click('.peek-bar button[title^="Close"]'); await w() } }
  const ltab = async (id) => { await page.click(`${L} .db-tab[data-view="${id}"]`); await w(120) }
  const X = async (sel) => (await page.locator(sel).first().boundingBox()).x

  console.log('# 1. Group된 표 × Select·열 reordered·Side peek·Templates')
  ok(await page.locator(`${O} .db-tr[data-row]`).count() === 6, 'Original 표: 행 6 (Templates 제외)')
  const gh = await page.locator(`${O} .db-grp > .db-gh`).allInnerTexts()
  ok(gh.length === 4 && /Not started\s*2/.test(gh[0]) && /In progress\s*2/.test(gh[1]) && /Done\s*1/.test(gh[2]) && /No Status\s*1/.test(gh[3]), 'Group Count(Templates 제외): ' + JSON.stringify(gh))
  ok((await page.locator(`${O} .db-calc:not(.grp) .db-tf[data-prop="c-n"] b`).innerText()) === '1,575', 'Total Total 1,575 (Templates 999 제외): ' + await page.locator(`${O} .db-calc:not(.grp) .db-tf[data-prop="c-n"] b`).innerText())
  ok(await page.locator(`${O} .db-tr[data-row] .db-ck input`).count() === 6, 'Group 안 행마다 Checkbox')
  const guts = await page.$$eval(`${O} .db-table .db-tr`, (els) => els.map((e) => e.querySelectorAll(':scope > .db-gut').length))
  ok(guts.every((n) => n === 2), '머리글·행·Calculate 줄 All 왼쪽 칸 2개: ' + guts.join(''))
  const xTd = await X(`${O} .db-tr[data-row="r1"] .db-td[data-prop="c-n"]`), xGrp = await X(`${O} .db-calc.grp .db-tf[data-prop="c-n"]`), xTot = await X(`${O} .db-calc:not(.grp) .db-tf[data-prop="c-n"]`), xTh = await X(`${O} .db-th[data-prop="c-n"]`)
  ok(Math.abs(xTd - xGrp) < 1 && Math.abs(xTd - xTot) < 1 && Math.abs(xTd - xTh) < 1, `Calculate 줄 Sort td=${xTd} grp=${xGrp} tot=${xTot} th=${xTh}`)
  const xGh = await X(`${O} .db-grp > .db-gh .tg`), xTitle = await X(`${O} .db-th[data-prop="title"]`)
  ok(Math.abs(xGh - xTitle) <= 4, `Group 머리글 여백 gh=${xGh} title=${xTitle}`)
  // 선택 + Shift 범위(그룹을 넘어)
  await page.click(`${O} .db-tr[data-row="r1"] .db-ck input`, { force: true }); await w()
  await page.click(`${O} .db-tr[data-row="r3"] .db-ck input`, { force: true, modifiers: ['Shift'] }); await w()
  const sel = await page.$$eval(`${O} .db-tr.sel`, (els) => els.map((e) => e.dataset.row))
  ok(sel.join() === 'r1,r6,r2,r3', 'Shift Scope(화면 reordered, Group 넘어): ' + sel.join())
  await page.screenshot({ path: path.join(H.dir, 'x1-a.png'), clip: { x: 250, y: 200, width: 1250, height: 1300 } })
  ok(/4 selected/.test(await page.locator('.db-selbar').innerText()), 'Task 막대 4개')
  // 일괄 속성 편집 → 그룹 이동
  await page.click('.db-selbar button:has-text("Edit property")'); await w()
  await page.click('.menu .item:has-text("Status")'); await w()
  await page.click('.dbpop .bpop .oi:has-text("Done")'); await w(120)
  ok((await rows()).filter((r) => r.props['c-st'] === 's3').length === 5, '일괄 Edit → Done 5')
  ok(/Done\s*5/.test((await page.locator(`${O} .db-grp > .db-gh`).allInnerTexts()).join('|')), 'Group 다시 묶임')
  await page.keyboard.press('Control+z'); await w(120)
  ok((await rows()).filter((r) => r.props['c-st'] === 's3').length === 1, '일괄 Edit 실행 Cancel')
  if (await page.$('.db-selbar button.x')) { await page.click('.db-selbar button.x'); await w() }
  ok(!(await page.$('.db-selbar')), 'Select 해제')
  // 열 순서 끌기(그룹화된 표)
  const drag = async (fromSel, toSel, toX = 0.2) => {
    const a = await page.locator(fromSel).first().boundingBox(), b = await page.locator(toSel).first().boundingBox()
    await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2); await page.mouse.down()
    await page.mouse.move(a.x + a.width / 2 + 8, a.y + a.height / 2 + 2, { steps: 2 })
    await page.mouse.move(b.x + b.width * toX, b.y + b.height / 2, { steps: 6 }); await page.mouse.up(); await w(120)
  }
  await drag(`${O} .db-th[data-prop="c-n"] .pn`, `${O} .db-th[data-prop="c-st"]`)
  ok(((await dbv('v1')).order || []).slice(0, 3).join() === 'title,c-n,c-st', '열 reordered save: ' + JSON.stringify((await dbv('v1')).order))
  const calcOrder = await page.$$eval(`${O} .db-calc.grp`, (els) => Array.from(els[0].querySelectorAll('.db-tf')).map((e) => e.dataset.prop).slice(0, 3).join())
  ok(calcOrder === 'title,c-n,c-st', 'Calculate 줄도 같은 열 reordered: ' + calcOrder)
  ok(await page.locator(`${O} .db-grp`).count() === 4 && !(await page.$('.dbpop')), '끌기 뒤 Group 유지·메뉴 안 열림')
  // 그룹 머리글 + → 그룹 값 + 기본 템플릿
  let n0 = (await rows()).length
  await page.locator(`${O} .db-grp[data-g="s2"] > .db-gh .ga`).click({ force: true }); await w(150)
  let all = await rows(), nr = all.find((r) => !/^r\d$/.test(r.id))
  ok(all.length === n0 + 1 && nr && nr.props['c-st'] === 's2' && nr.props['c-n'] === 999 && nr.props['c-t'] === 'tplmemo' && nr.blocks.length === 1 && nr.blocks[0].html === 'TPLBODY' && nr.blocks[0].id !== 'tb1',
    'Group + : Group 값(s2) + Built-in templates 값·본문: ' + JSON.stringify(nr && { p: nr.props, b: nr.blocks }))
  ok(await page.$(`${O} .db-cell-input`), '새 행 Title 칸 Edit Starts with')
  await page.keyboard.type('새행'); await page.keyboard.press('Enter'); await w(); await esc()
  const newId = nr.id
  // 옆 창
  await page.hover(`${O} .db-tr[data-row="r1"] .db-td.title`)
  await page.click(`${O} .db-tr[data-row="r1"] .db-open`); await w(120)
  ok(await page.$('.peek.side') && (await page.textContent('.peek .page-title')) === '가', 'Group된 표에서 Side peek Open')
  ok(/^1 \/ 7$/.test(await page.textContent('.peek-bar .pos')), '창의 위치(Templates 제외 7행): ' + await page.textContent('.peek-bar .pos'))
  await closePeek()

  console.log('# 2. Linked view × Group·Calculate·Filter')
  ok(await page.locator(`${L} .db-tr[data-row]`).count() === 7 && await page.locator(`${L} .db-grp`).count() === 0, 'Link된 표: 7행, No grouping')
  await page.click(`${L} .db-more`); await page.click('.dbpop [data-setting="group"]'); await w(); await setSel('Group by', 'c-ck'); await esc()
  ok((await lv('lv1')).group === 'c-ck' && (await dbv('v1')).group === 'c-st', 'Group update settings은 Linked view에만 save')
  ok(await page.locator(`${L} .db-grp`).count() === 2 && await page.locator(`${O} .db-grp`).count() === 4, '화면도 각각')
  await page.click(`${L} .db-calc:not(.grp) .db-tf[data-prop="c-n"]`); await w()
  await page.click('.menu .item:has-text("Average")'); await w()
  ok((await lv('lv1')).calc['c-n'] === 'average' && (await dbv('v1')).calc['c-n'] === 'sum', 'Calculate도 Linked view에만')
  // 그룹 접기(편집 모드 = 보기에 저장)
  await page.locator(`${L} .db-grp > .db-gh .tg`).first().click(); await w()
  ok(((await lv('lv1')).groupCfg || {}).collapsed && !(await dbv('v1')).groupCfg, 'Collapse Status도 Linked view에 save: ' + JSON.stringify((await lv('lv1')).groupCfg))
  await page.locator(`${L} .db-grp > .db-gh .tg`).first().click(); await w()
  // 링크된 표의 선택(그룹 안) → 원본 화면에도 칠해짐
  await page.click(`${L} .db-tr[data-row="r2"] .db-ck input`, { force: true }); await w()
  ok(await page.locator('.db-tr.sel[data-row="r2"]').count() === 2, '같은 DB의 두 화면 Select all Show')
  await page.click('.db-selbar button.x'); await w()
  // 필터 묶음(또는)이 든 링크된 목록 + 그룹
  await ltab('lv5')
  const lis = await page.$$eval(`${L} .db-li[data-row]`, (els) => els.map((e) => e.dataset.row).sort())
  ok(lis.join() === 'r3,r4', 'Link된 List: Filter Group by(Done or >1000) → r3,r4: ' + lis.join())
  ok(await page.locator(`${L} .db-chip.grp`).count() === 1, 'Group by 칩')
  await page.click(`${L} .db-li[data-row="r4"]`, { modifiers: ['Control'] }); await w()
  ok(await page.locator(`${L} .db-li.sel`).count() === 1 && await page.$('.db-selbar'), 'Group된 List Ctrl+클릭 Select')
  await page.click('.db-selbar button.x'); await w()
  await page.click(`${L} .db-li[data-row="r4"] .lt`); await w(120)
  ok(await page.$('.peek.side') && (await page.textContent('.peek .page-title')) === '라', 'Group된 List → Side peek')
  ok(/^\d \/ 2$/.test(await page.textContent('.peek-bar .pos')), '창의 Previous/Next은 Linked view의 Filter를 따른다: ' + await page.textContent('.peek-bar .pos'))
  await closePeek()
  // 보드(가로 줄)
  await ltab('lv6')
  ok(await page.locator(`${L} .db-lane`).count() === 2, 'Link된 Board 가로 줄 2')
  await page.click(`${L} .db-card[data-row="r1"]`, { modifiers: ['Control'] }); await w()
  await page.click(`${L} .db-card[data-row="r2"]`, { modifiers: ['Shift'] }); await w()
  ok(await page.locator(`${L} .db-card.sel`).count() >= 2, 'Board 가로 줄에서 Ctrl/Shift Select: ' + await page.locator(`${L} .db-card.sel`).count())
  await page.click('.db-selbar button.x'); await w()
  await page.click(`${L} .db-card[data-row="r1"] .ct`); await w(150)
  ok(await page.$('.peek.side'), 'Board 카드 → Side peek'); await closePeek()
  // 갤러리(그룹) + 가운데 창
  await ltab('lv7')
  ok(await page.locator(`${L} .db-grp`).count() >= 3, 'Link된 Gallery Group')
  await page.click(`${L} .db-gcard[data-row="r2"] .ct`); await w(150)
  ok(await page.$('.peek.center'), 'Gallery(Open pages in: Center peek) → Center peek'); await closePeek()

  console.log('# 3. Linked view × Chart·Timeline·Form × Open·Templates')
  await ltab('lv2')
  ok(await page.$(`${L} .ch-svg`), 'Link된 Chart 그려짐')
  await page.locator(`${L} .ch-bar`).first().click({ force: true }); await w(120)
  const links = await page.locator('.dbpop .rowlink[data-row]').count()
  ok(links > 0 && !(await page.$('.dbpop .rowlink[data-row="t1"]')), 'Chart 행 List(data-row, Templates None): ' + links)
  await page.locator('.dbpop .rowlink[data-row]').first().click(); await w(150)
  ok(await page.$('.peek.side'), 'Chart 행 List → Side peek(Full page로 가지 않음)')
  ok((await page.evaluate(() => location.hash)) === '#p/home', 'URL는 그대로'); await closePeek()
  // 차트 설정이 링크된 보기에 저장
  await page.click(`${L} .db-more`); await w()
  const vpTxt = await page.locator('.dbpop .vpop').innerText()
  ok(/Layout/.test(vpTxt) && !/Property visibility/.test(vpTxt) && /Merge CSV/.test(vpTxt), 'Chart view update settings: Layout 있음 · Property visibility None · CSV 합치기 있음')
  await page.click('.dbpop [data-setting="layout"]')
  ok(await page.locator('.dbpop label:has-text("Open notes in")').isVisible(), 'Chart Layout에서 Open pages in update settings')
  const cols = await page.locator('.dbpop .vpop .layouts').first().evaluate((e) => getComputedStyle(e).gridTemplateColumns.split(' ').length)
  ok(cols === 4 && await page.locator('.dbpop .vpop .layouts').first().locator('.lay').count() === 9, 'Layout 9개(Feed Contains), 4열: ' + cols)
  await page.locator('.dbpop .vpop .layouts').nth(1).locator('button').nth(1).click(); await w()
  ok(JSON.stringify((await lv('lv2')).chart) !== JSON.stringify(doc.pages[0].blocks[2].views[1].chart), 'Chart update settings 변경이 Linked view에 save: ' + JSON.stringify((await lv('lv2')).chart).slice(0, 80))
  await esc()
  // 타임라인
  await ltab('lv3')
  const bars = await page.$$eval(`${L} .tl-barx`, (els) => els.map((e) => e.dataset.row))
  ok(bars.length === 6 && !bars.includes('t1'), 'Timeline 막대 6(Templates Date가 있어도 막대 None, 새 행은 Templates Date): ' + bars.join())
  await page.click(`${L} .db-more`)
  ok(!(await page.$(`${L} .db-group`)) && await page.$('.dbpop [data-setting="group"]'), 'Timeline Group는 View settings에서 Open')
  await page.click('.dbpop [data-setting="group"]'); await w()
  ok(!/Sub-group/.test(await page.locator('.dbpop').innerText()), 'Timeline Group 팝오버: Sub-group None')
  await setSel('Group by', 'c-st'); await esc()
  ok((await lv('lv3')).group === 'c-st' && await page.locator(`${L} .tl-g`).count() === 4, 'Timeline Group 4: ' + await page.locator(`${L} .tl-g`).count())
  await page.locator(`${L} .tl-g .tg`).first().click(); await w(120)
  ok((((await lv('lv3')).groupCfg || {}).collapsed || []).join() === 's1' && await page.locator(`${L} .tl-barx[data-row="r1"]`).count() === 0, 'Timeline Group Collapse')
  await page.locator(`${L} .tl-g .tg`).first().click(); await w(120)
  // 빈 곳 클릭 → 날짜 + 그룹 값 + 템플릿
  n0 = (await rows()).length
  const tb = await page.locator(`${L} .tl-row.addrow .tl-track`).first().boundingBox(), scb = await page.locator(`${L} .tl-scroll`).boundingBox()
  await page.mouse.click(scb.x + scb.width / 2, tb.y + tb.height / 2); await w(150)
  all = await rows(); const tr = all.find((r) => !/^r\d$/.test(r.id) && r.id !== newId)
  ok(all.length === n0 + 1 && tr && tr.props['c-st'] === 's1' && /^\d{4}-\d\d-\d\d$/.test(tr.props['c-d']) && tr.props['c-d'] !== D0(1) && tr.props['c-n'] === 999 && tr.blocks[0] && tr.blocks[0].html === 'TPLBODY',
    'Timeline 빈 곳: 누른 Date(Templates Date보다 우선) + Group 값 + Templates: ' + JSON.stringify(tr && tr.props))
  await esc(); await closePeek()
  // 막대: Ctrl+클릭 선택, 클릭 → 옆 창
  const bb = await page.locator(`${L} .tl-barx[data-row="r1"]`).boundingBox()
  await page.keyboard.down('Control'); await page.mouse.click(bb.x + bb.width / 2, bb.y + bb.height / 2); await page.keyboard.up('Control'); await w()
  ok(await page.locator(`${L} .tl-row.sel[data-row="r1"]`).count() === 1 && await page.$('.db-selbar'), 'Timeline 막대 Ctrl+클릭 → Select')
  await page.click('.db-selbar button.x'); await w()
  await page.mouse.click(bb.x + bb.width / 2, bb.y + bb.height / 2); await w(150)
  ok(await page.$('.peek.side') && (await page.textContent('.peek .page-title')) === '가', 'Timeline 막대 클릭 → Side peek'); await closePeek()
  await page.screenshot({ path: path.join(H.dir, 'x1-b.png'), clip: { x: 250, y: 200, width: 1250, height: 1700 } })
  // 타임라인 보기 설정
  await page.click(`${L} .db-more`); await w()
  const tlTxt = await page.locator('.dbpop .vpop').innerText()
  ok(/Group/.test(tlTxt) && /Status/.test(tlTxt) && !/Property visibility/.test(tlTxt), 'Timeline view update settings 항목')
  await page.click('.dbpop [data-setting="layout"]')
  ok(await page.locator('.dbpop label:has-text("Date field")').isVisible(), 'Timeline Date field은 Layout에서 update settings')
  await esc()
  // 양식
  await ltab('lv4')
  if (await page.$(`${L} .fm-mode[data-mode="fill"]`)) { await page.click(`${L} .fm-mode[data-mode="fill"]`); await w(120) }
  n0 = (await rows()).length
  await page.locator(`${L} .fm-field[data-prop="title"] input`).fill('Form행'); await w()
  await page.click(`${L} .fm-submit`); await w(200)
  all = await rows(); const fr = all.find((r) => r.title === 'Form행')
  ok(all.length === n0 + 1 && fr && fr.props['c-n'] === 999 && fr.blocks[0] && fr.blocks[0].html === 'TPLBODY', 'Form Submit → 행 + Built-in templates: ' + JSON.stringify(fr && fr.props))
  ok(await page.$(`${L} .fm-done button[data-row="${fr && fr.id}"]`), '"Open the new row"에 data-row')
  await page.click(`${L} .fm-done button[data-row]`); await w(150)
  ok(await page.$('.peek.side') && (await page.textContent('.peek .page-title')) === 'Form행', 'Open the new row → Side peek'); await closePeek()

  console.log('# 4. Properties·Delete option가 Linked view까지 정리')
  await ltab('lv5')
  await page.click(`${O} .db-th[data-prop="c-st"] .pn`); await w(120)
  await page.click('.dbpop .property-status-settings')
  await page.click('.dbpop .status-option[data-opt="s3"]')
  await page.click('.dbpop .status-option-detail .status-delete'); await w(120)
  let f5 = (await lv('lv5')).filters
  ok(f5.length === 1 && f5[0].items.length === 1 && f5[0].items[0].prop === 'c-n', 'Delete option → Linked view의 Filter Group by에서 그 Where만 빠짐: ' + JSON.stringify(f5))
  await page.click('.dbpop .pb.danger:has-text("Delete property")'); await w(200)
  const d2 = await D(), lvs = d2.pages.find((p) => p.id === 'home').blocks.find((b) => b.id === 'bl').views
  ok(lvs.every((v) => v.group !== 'c-st' && v.subGroup !== 'c-st') && !lvs.find((v) => v.id === 'lv3').groupCfg, 'Properties Delete → Linked view의 Group·Group update settings 정리')
  ok(!lvs.find((v) => v.id === 'lv2').chart.x || lvs.find((v) => v.id === 'lv2').chart.x !== 'c-st', 'Chart x축 정리: ' + JSON.stringify(lvs.find((v) => v.id === 'lv2').chart))
  ok(!(await dbv('v1')).group && !((await dbv('v1')).order || []).includes('c-st') || !(await dbv('v1')).group, 'Original Views Group 정리')
  for (const id of ['lv1', 'lv2', 'lv3', 'lv4', 'lv5', 'lv6', 'lv7']) { await ltab(id) }
  ok(errs.length === 0, 'Properties Delete 뒤 모든 Linked view 렌더 오류 None')
  await page.keyboard.press('Control+z'); await w(150); await page.keyboard.press('Control+z'); await w(150)
  ok((await lv('lv6')).group === 'c-st' && (await lv('lv5')).filters[0].items.length === 2 && (await dbv('v1')).group === 'c-st', '실행 Cancel 2번 → Restore')

  console.log('# 5. View settings reordered · save 왕복 · Views 모드')
  await ltab('lv1')
  await page.click(`${L} .db-more`); await w()
  const t = await page.locator('.dbpop .vpop').innerText()
  const idx = ['Layout', 'Property visibility', 'Filter', 'Sort', 'Group', 'Duplicate view', 'Export as CSV', 'Merge CSV'].map((k) => t.indexOf(k))
  ok(idx.every((i, k) => i >= 0 && (k === 0 || i > idx[k - 1])), 'View settings reordered: Layout → Property visibility → Filter → Sort → Group → Duplicate → CSV: ' + idx.join())
  await page.click('.dbpop [data-setting="visibility"]')
  ok(await page.locator('.dbpop .vpop .ptog .grip').count() === 6, 'Property visibility 줄의 reordered 손잡이')
  await esc()
  const before = JSON.stringify((await D()).pages.find((p) => p.id === 'home').blocks.find((b) => b.id === 'bl').views)
  const ser = await page.evaluate(() => window.offidia.serialize())
  ok(ser.startsWith('<!DOCTYPE html>') && ser.includes('"lv3"') && ser.includes('"defaultTemplate"') && ser.includes('"tpl"'), 'serialize에 Linked view·Templates')
  ok(await page.evaluate(() => window.offidia.loadDoc(window.offidia.doc())), 'loadDoc 왕복')
  const after = JSON.stringify((await D()).pages.find((p) => p.id === 'home').blocks.find((b) => b.id === 'bl').views)
  ok(before === after, 'Linked view(Group·Calculate·Chart·Timeline·Filter Group by) 정규화 왕복 동일')
  if (before !== after) console.log(before, '\n', after)
  await page.evaluate(() => { location.hash = '#p/home' }); await w(120)
  await page.evaluate(() => window.offidia.setMode('view')); await w(150)
  ok(await page.locator(`${O} .db-ck`).count() === 0 && await page.locator(`${O} .db-grp`).count() === 4, 'Views 모드: Checkbox None, Group 유지')
  const xv = await X(`${O} .db-tr[data-row="r1"] .db-td[data-prop="c-n"]`), xvc = await X(`${O} .db-calc:not(.grp) .db-tf[data-prop="c-n"]`)
  ok(Math.abs(xv - xvc) < 1, 'Views 모드 Calculate 줄 Sort')
  await page.click(`${O} .db-tr[data-row="r2"] .db-td.title`); await w(150)
  ok(await page.$('.peek.side'), 'Views 모드: Group된 표 Title 클릭 → Side peek'); await page.keyboard.press('Escape'); await w()
  for (const id of ['lv2', 'lv3', 'lv4', 'lv5', 'lv6', 'lv7']) { await ltab(id) }
  await page.click(`${L} .db-gcard[data-row="r1"]`); await w(150)
  ok(await page.$('.peek.center'), 'Views 모드 Gallery → Center peek'); await page.keyboard.press('Escape'); await w()
  await ltab('lv3')
  await page.locator(`${L} .tl-barx[data-row="r1"]`).click({ force: true }); await w(150)
  ok(await page.$('.peek.side'), 'Views 모드 Timeline 막대 → Side peek'); await page.keyboard.press('Escape'); await w()
  await page.screenshot({ path: path.join(H.dir, 'x1-end.png') })

  ok(errs.length === 0, '콘솔 오류 0 ' + errs.join('\n'))
  console.log(H.fails() ? `${H.fails()} FAILED` : 'ALL OK')
  await browser.close()
  process.exit(H.fails() ? 1 : 0)
})().catch(async (e) => { console.log('CRASH', e); console.log(errs.join('\n')); if (browser) await browser.close(); process.exit(2) })
