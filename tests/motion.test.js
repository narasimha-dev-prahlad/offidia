// 움직임(liquid-glass를 따른 재질과 모션): 다른 조작 테스트는 움직임 줄이기로 돌므로, 여기서 켠 채로 확인한다.
// 유리 재질 · 팝업 등장(기준점, 항목 차례) · 닫힌 사본으로 사라지기 · 대화상자 · 알림 · 페이지 이동 · 사이드바 표시 이동 ·
// 보기 탭 밑줄 · 토글 펼치기 · 자리 옮김(블록 · 행 · 트리) · 사이드바 열고 닫기 · 옆 창 닫기 · 할 일 체크 · 단추 이름 글자 ·
// 테마 원형 전환, 그리고 움직임 줄이기에서는 건너뛰는지.
const H = require('./lib/harness'), { chromium, ok, eq } = H
H.prep({ 'motion.html': 'full' })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const DOC = {
  format: 'offidia/notes', version: 1, title: '움직임', home: 'a',
  pages: [
    { id: 'a', title: '첫 Page', parent: null, fav: 1, blocks: [
      { id: 'tg', type: 'toggle', html: 'Toggle' }, { id: 'tg1', type: 'p', html: '안 1', indent: 1 }, { id: 'tg2', type: 'p', html: '안 2', indent: 1 },
      { id: 'td', type: 'todo', html: 'To-do' },
      { id: 'dbb', type: 'database', db: 'db1' }] },
    { id: 'b', title: 'Second Page', parent: null, blocks: [{ id: 'bp', type: 'p', html: 'Second' }] },
    { id: 'a1', title: 'Subpage', parent: 'a', blocks: [] },
    { id: 'a2', title: '손자 Page', parent: 'a1', blocks: [] },
    { id: 'db1', title: 'Table', parent: 'a', blocks: [], db: { props: [{ id: 'title', name: 'Name', type: 'title' }, { id: 'ck', name: '끝', type: 'checkbox' }],
      views: [{ id: 'v1', name: 'Table', type: 'table' }, { id: 'v2', name: 'List', type: 'list' }, { id: 'v3', name: 'Chart', type: 'chart' }] } },
    { id: 'r1', title: 'Row', parent: 'db1', props: {}, blocks: [] },
  ],
}

;(async () => {
  const browser = await chromium.launch()
  const run = async (motion) => {
    const ctx = await browser.newContext({ viewport: { width: 1300, height: 900 }, reducedMotion: motion, colorScheme: 'light' })
    await ctx.addInitScript(H.noPicker)
    const page = await ctx.newPage()
    const errs = H.watchErrors(page)
    await page.goto(H.url('motion.html'))
    await page.waitForFunction(() => !!window.offidia)
    await page.evaluate(() => window.offidia.setMode('edit'))
    await page.evaluate((d) => { window.offidia.loadDoc(d); location.hash = '#p/a' }, DOC)
    await sleep(500)
    return { ctx, page, errs, ev: (f, a) => page.evaluate(f, a) }
  }
  const ghosts = (ev) => ev(() => document.querySelectorAll('.mo-ghost').length)

  // ================= 움직임 켬 =================
  let { ctx, page, errs, ev } = await run('no-preference')
  // --- 메뉴: 유리 재질, 기준점, 등장, 항목 차례
  await page.click('button[title="More"]')
  const m = await ev(() => {
    const el = document.querySelector('.menu'), cs = getComputedStyle(el)
    return { blur: cs.backdropFilter, radius: cs.borderRadius, anims: cs.animationName.split(', '), stagger: el.classList.contains('mo-in'),
      items: [...el.querySelectorAll(':scope > .item')].slice(0, 3).map((i) => i.getAnimations().length), ox: el.style.getPropertyValue('--mo-ox'), oy: el.style.getPropertyValue('--mo-oy') }
  })
  ok(/blur\(16px\)/.test(m.blur) && /saturate\(1\.5\)/.test(m.blur), '메뉴: 유리(서리 16px · 채도 1.5)', m.blur)
  eq('메뉴: 둥근 모서리 12px', m.radius, '12px')
  ok(m.anims.includes('mo-pop') && m.anims.includes('mo-fade'), '메뉴: 스프링으로 부풀며 나타남', m.anims)
  ok(m.stagger && m.items.every((n) => n > 0), '메뉴: 항목이 차례로', m)
  ok(m.ox && m.oy === '0px', '메뉴: 연 단추 쪽이 Group by점(Move down 열림 → 위쪽)', m)
  await page.keyboard.press('Escape')
  ok(await ev(() => !document.querySelector('.menu')), '닫으면 메뉴는 곧바로 Document에서 빠진다')
  eq('닫힌 Copy이 잠깐 남아 사라진다', await ghosts(ev), 1)
  ok(await ev(() => { const g = document.querySelector('.mo-ghost'); return g.inert && getComputedStyle(g).pointerEvents === 'none' }), 'Copy은 누를 수 없다(inert)')
  await sleep(450)
  eq('Copy은 곧 걷힌다', await ghosts(ev), 0)
  // 메뉴에서 다른 메뉴로 갈아 끼우면(항목이 다음 메뉴를 연다) 사본을 만들지 않는다
  await page.click('button[title="More"]')
  await page.click('.menu .item:has-text("Customize page")')
  await sleep(30)
  ok(await ev(() => !!document.querySelector('.menu')) && await ghosts(ev) === 0, '메뉴 갈아 끼우기: Copy 없이 바뀐다')
  await page.keyboard.press('Escape'); await sleep(450)
  // 펼친 메뉴의 여는 단추를 다시 누르면 닫히기만 한다(다시 열리며 펼침 움직임을 되풀이하지 않는다)
  await page.click('button[title="More"]')
  await page.click('button[title="More"]')
  await sleep(30)
  ok(await ev(() => !document.querySelector('.menu')) && await ghosts(ev) === 1, '여는 단추를 다시 누르면 닫히고 Copy 하나로 사라진다')
  await sleep(450)

  await page.click('.db-tab[data-view="v3"]')
  ok(await ev(() => document.querySelector('.db-body').getAnimations().length > 0), '행이 없는 Chart view: 본문이 부드럽게 나타난다')
  await page.click('.db-tab[data-view="v1"]')
  ok(await ev(() => document.querySelector('.db-tr[data-row="r1"]').getAnimations().length > 0), 'Chart에서 표로 돌아오면 행이 떠오른다')
  await sleep(450)

  // --- 대화상자: 어두워지는 바탕 + 92%에서 떠오름, 닫으면 가라앉으며 사라짐
  await page.click('.ws-name')
  await page.click('.menu .item:has-text("Import")')
  await page.waitForSelector('.modal')
  const d = await ev(() => ({ back: document.querySelector('.modal-back').getAnimations().map((a) => a.animationName), pane: document.querySelector('.modal').getAnimations().map((a) => a.animationName), bg: getComputedStyle(document.querySelector('.modal-back')).backgroundColor }))
  ok(d.back.includes('mo-fade') && d.pane.includes('mo-rise'), '대화상자: 바탕이 어두워지고 창이 떠오른다', d)
  eq('대화상자: 바탕은 30% 검정', d.bg, 'rgba(0, 0, 0, 0.3)')
  await page.click('.modal .acts button:not(.primary)')
  ok(await ev(() => !document.querySelector('.modal-back')), '대화상자: 닫으면 곧바로 빠진다')
  ok(await ev(() => document.querySelectorAll('.mo-ghost').length === 1), '대화상자: Copy으로 가라앉으며 사라진다')
  await sleep(450)
  eq('대화상자 Copy도 걷힌다', await ghosts(ev), 0)

  // --- 페이지 이동: 페이지가 떠오르고, 사이드바 표시가 미끄러져 온다
  await page.click('.tree .tnode[data-id="b"]')
  const nav = await ev(() => ({ page: document.querySelector('.scroller .page').getAnimations().length, lens: document.getAnimations().filter((a) => a.effect && a.effect.pseudoElement === '::before' && a.effect.target.matches('.tnode.on')).length }))
  ok(nav.page > 0, 'Page 이동: Page가 아래에서 떠오른다')
  ok(nav.lens > 0, 'Page 이동: 사이드바의 Current page Show가 미끄러져 온다')
  await sleep(450)
  await page.click('.tree .tnode[data-id="a"]')
  await sleep(450)

  // --- 보기 탭: 밑줄이 이전 탭에서 온다
  await page.click('.db .db-tab:has-text("List")')
  ok(await ev(() => document.getAnimations().some((a) => a.effect && a.effect.pseudoElement === '::after' && a.effect.target.matches('.db-tab.on'))), 'Views 탭: 밑줄이 새 탭으로 이동')
  await sleep(450)

  // --- 토글: 펼치면 안의 블록이 차례로, 표시가 돈다
  await page.click('.blk[data-id="tg"] > .marker')
  await sleep(20)
  const tg = await ev(() => ({ open: document.querySelector('.blk[data-id="tg"]').classList.contains('open'), kids: ['tg1', 'tg2'].map((id) => { const r = document.querySelector(`.blk[data-id="${id}"]`); return r ? r.getAnimations().length : -1 }), marker: document.querySelector('.blk[data-id="tg"] > .marker').getAnimations().length }))
  ok(tg.open && tg.kids.every((n) => n > 0) && tg.marker > 0, 'Toggle: 펼치면 안의 Blocks이 나타나고 Show가 돈다', tg)
  ok(await ev(() => document.querySelector('.blk[data-id="td"]').getAnimations().length > 0), 'Toggle: 아래 Blocks은 미끄러져 내려간다')
  await sleep(450)

  // --- 자리 옮김: 블록을 더하면 새 블록은 떠오르고 아래 블록은 미끄러진다(안의 행은 블록과 함께 움직인다)
  const KNOWN = ['tg', 'tg1', 'tg2', 'td', 'dbb']
  const fadesIn = (el) => el.getAnimations().some((a) => a.effect && a.effect.getKeyframes().some((k) => String(k.opacity) === '0'))
  const slides = (el) => el.getAnimations().some((a) => a.effect && a.effect.getKeyframes().some((k) => /px/.test(k.translate || '')))
  await page.click('.blk[data-id="td"] .txt'); await page.keyboard.press('End'); await page.keyboard.press('Enter')
  await sleep(20)
  const fl = await ev(([known, fi, sl]) => {
    const fadesIn = eval(fi), slides = eval(sl)
    const nb = Array.from(document.querySelectorAll('.blk[data-id]')).find((b) => !known.includes(b.dataset.id))
    const db = document.querySelector('.blk[data-id="dbb"]'), row = db.querySelector('.db-li, .db-tr')
    return { fresh: !!nb && fadesIn(nb), below: slides(db), rowAlone: !!row && row.getAnimations().length > 0, above: document.querySelector('.blk[data-id="tg"]').getAnimations().length }
  }, [KNOWN, fadesIn.toString(), slides.toString()])
  ok(fl.fresh && fl.below && !fl.rowAlone && fl.above === 0, 'Add blocks: 새 Blocks은 떠오르고 아래 Blocks만 미끄러진다', fl)
  await sleep(450)
  // 보기를 바꾸면 새 보기의 행이 떠오른다
  await page.click('.db .db-tab:has-text("Table")')
  await sleep(20)
  ok(await ev(() => { const r = document.querySelector('.db-tr[data-row="r1"]'); return !!r && r.getAnimations().length > 0 }), 'Change views: 새 Views의 행이 떠오른다')
  await sleep(450)

  // --- 사이드바 트리: 펼치거나 접으면 아래 줄이 미끄러진다
  async function treeFold(root, control, { closing = false, next = '' } = {}) {
    if (next) await page.locator(next).waitFor()
    const oldTop = next ? await page.locator(next).evaluate((el) => el.getBoundingClientRect().top) : null
    await page.click(control)
    const state = await ev(({ root, next }) => {
      const branch = document.querySelector(root + ' .mo-tree-branch')
      const animation = branch?.getAnimations()[0]
      if (!animation) return null
      animation.currentTime = 0
      const firstTop = next ? document.querySelector(next).getBoundingClientRect().top : null
      return { firstTop, inert: branch.inert, rows: branch.children.length, frames: animation.effect.getKeyframes().map((k) => k.height) }
    }, { root, next })
    ok(state && state.rows > 0 && state.inert === closing && state.frames[closing ? 1 : 0] === '0px', '사이드바: 하위 List의 Height가 움직인다', { control, state })
    if (next) ok(state && Math.abs(state.firstTop - oldTop) < 1, '사이드바: 뒤따르는 줄의 Starts with 위치가 튀지 않는다', { control, oldTop, state })
    await page.waitForSelector(root + ' .mo-tree-branch', { state: 'detached' })
  }
  const rootToggle = '.tree [data-id="a"] .tw'
  const nextRoot = '.tree [data-id="b"]'
  if (!(await page.locator(rootToggle).evaluate((el) => el.classList.contains('open')))) await treeFold('.tree', rootToggle, { next: nextRoot })
  await treeFold('.tree', '.tree [data-id="a1"] .tw')
  await treeFold('.tree', '.tree [data-id="a1"] .tw', { closing: true })
  await treeFold('.tree', rootToggle, { closing: true, next: nextRoot })
  ok(!(await page.$('.tree [data-id="a1"]')), 'Top level Page를 접으면 Subpage가 List에서 빠진다')
  const reversal = await ev((selector) => {
    const toggle = () => document.querySelector(selector).click()
    const branch = () => document.querySelector('.tree .mo-tree-branch')
    toggle()
    branch().getAnimations()[0].currentTime = 100
    const height = branch().getBoundingClientRect().height
    toggle()
    const closing = branch().getAnimations()[0]
    closing.currentTime = 0
    return { height, reversed: branch().getBoundingClientRect().height, inert: branch().inert }
  }, rootToggle)
  ok(reversal.inert && Math.abs(reversal.height - reversal.reversed) < 1, '사이드바: Turn into 중에 닫아도 Current Height에서 이어진다', reversal)
  await page.waitForSelector('.tree .mo-tree-branch', { state: 'detached' })
  const favToggle = '.side-top [data-id="a"][data-fav] .tw'
  await treeFold('.side-top', favToggle)
  await treeFold('.side-top', favToggle, { closing: true })
  await treeFold('.side-top', '.side-top .side-label:first-child', { closing: true })
  await treeFold('.side-top', '.side-top .side-label:first-child')
  const recentToggle = '.side-top .side-label:has-text("Recent")'
  await treeFold('.side-top', recentToggle, { closing: true })
  await treeFold('.side-top', recentToggle)
  // 페이지 구획: 머리를 누르면 트리 전체가 접히고 펴진다
  const pagesSec = '.side-sec[data-sec="pages"]', pagesToggle = '.side-label[data-sec="pages"]'
  await treeFold(pagesSec, pagesToggle, { closing: true })
  ok(!(await page.$(pagesSec + ' .tree')), 'Page 구획을 접으면 트리가 빠진다')
  await treeFold(pagesSec, pagesToggle)
  ok(!!(await page.$(pagesSec + ' > .tree .tnode[data-id="a"]')), 'Page 구획을 펴면 트리가 제자리에 돌아온다')

  // --- 사이드바 닫고 열기: 사이드바가 미끄러지고, 본문은 남은 너비를 따라 이어서 움직인다
  // (가운데 정렬 본문은 사이드바 너비의 절반만 움직인다 — 첫 프레임에 튀면 안 된다)
  const titleX = () => ev(() => Math.round(document.querySelector('.scroller .page .page-title').getBoundingClientRect().left))
  const sideNow = () => ev(() => new Promise((r) => requestAnimationFrame(() => { const sb = document.querySelector('.sidebar'); r({ hidden: document.body.classList.contains('side-hidden'), drawn: getComputedStyle(sb).display !== 'none', anims: sb.getAnimations().length, x: Math.round(document.querySelector('.scroller .page .page-title').getBoundingClientRect().left) }) })))
  const L0 = await titleX()
  await page.click('.tb-btn[title^="Sidebar"]')
  const sh = await sideNow()
  await sleep(500)
  const L1 = await titleX()
  ok(sh.hidden && sh.drawn && sh.anims > 0, '사이드바 Close: 숨긴 Status로 바뀌고, 다 나갈 때까지 그려 둔 채 미끄러진다', sh)
  ok(Math.abs(L1 - L0) > 20 && Math.abs(sh.x - L0) < Math.abs(L1 - L0) * 0.5, '사이드바 Close: Align center 본문이 튀지 않고 이어서 움직인다', { L0, first: sh.x, L1 })
  ok(await ev(() => { const sb = document.querySelector('.sidebar'); return getComputedStyle(sb).display === 'none' && !sb.classList.contains('mo-side-leaving') }), '사이드바 Close: 다 나가면 숨긴다')
  eq('사이드바: Copy을 만들지 않는다', await ghosts(ev), 0)
  await page.click('.tb-btn[title^="Sidebar"]')
  const so = await sideNow()
  await sleep(500)
  const L2 = await titleX()
  ok(!so.hidden && so.anims > 0, '사이드바 Open: 사이드바가 미끄러져 들어온다', so)
  ok(Math.abs(L2 - L0) <= 1 && Math.abs(so.x - L1) < Math.abs(L2 - L1) * 0.5, '사이드바 Open: 본문이 튀지 않고 제자리로 돌아온다', { L1, first: so.x, L2 })

  // --- 옆 창: 닫으면 그 자리에서 사본이 사라진다
  await page.hover('.db-tr[data-row="r1"] .db-td.title')
  await page.click('.db-tr[data-row="r1"] .db-open')
  await sleep(450)
  ok(await page.$('.peek.side'), 'Side peek 열림')
  await page.click('.peek-bar button[title^="Close"]')
  await sleep(20)
  ok(!(await page.$('.peek')) && await ghosts(ev) === 1, 'Side peek Close: Copy으로 사라진다')
  ok(await ev(() => document.querySelector('.scroller .page').getAnimations().length === 0), 'Side peek Close: 뒤 Page는 다시 떠오르지 않는다')
  await sleep(450)
  eq('Side peek Copy은 끝나면 걷힌다', await ghosts(ev), 0)

  // --- 할 일: 상자가 튀어 오른다
  await page.click('.blk[data-id="td"] .marker input')
  ok(await ev(() => { const b = document.querySelector('.blk[data-id="td"] .marker input'); return b.checked && b.getAnimations().length > 0 }), 'To-do: Checked하면 상자가 튄다')
  await sleep(600)

  // --- 편집 단추: 이름이 바뀌면 글자 하나씩
  await page.click('.mode-btn')
  const lb = await ev(() => ({ text: document.querySelector('.mode-btn').textContent, chars: document.querySelectorAll('.mode-btn .mo-ch').length }))
  ok(lb.text === '✏️ Edit' && lb.chars === 6, '단추 Name: Text 하나씩(Emoji는 한 Text로)', lb)
  await page.evaluate(() => window.offidia.setMode('edit'))
  await sleep(300)
  await page.keyboard.press('Control+j')
  await page.waitForSelector('.ai-panel')
  await sleep(550)
  await page.click('.ai-ib[title="Dock to the right"]')
  ok(await ev(() => document.querySelector('.ai-panel').getAnimations().some((a) => a.id === 'mo-drawer-space')), 'AI 고정 창: 본문이 창과 함께 좁아진다')
  await sleep(450)
  await page.keyboard.press('Escape')
  ok(await ev(() => !document.querySelector('.ai-panel') && document.querySelector('.mo-ai-exit')?.inert && document.querySelector('.main').getAnimations().some((a) => a.id === 'mo-drawer-space')), 'AI 고정 창 Close: Copy이 사라지면서 본문이 넓어진다')
  await sleep(450)

  // --- 페이지 머리: 단추 줄은 제목 근처에 올렸을 때만 차례로 떠오르고, 커버 · 아이콘 · 댓글 칸 · 백링크가 생기고 사라질 때 움직인다
  const HD = { format: 'offidia/notes', version: 1, title: '머리', home: 'h', pages: [
    { id: 'h', title: '머리', parent: null, blocks: [{ id: 'h1', type: 'p', html: '본문' }] },
    { id: 'k', title: 'Link', parent: null, blocks: [{ id: 'k1', type: 'p', html: '<a href="#p/h" data-page="h">머리</a>' }] }] }
  await ev((d) => { window.offidia.loadDoc(d); location.hash = '#p/h' }, HD)
  await sleep(500)
  await page.mouse.move(1250, 850); await sleep(250)
  ok((await page.locator('.page-tools').count()) === 0, '머리: 단추 줄 None(Icons·커버·Comment·알림·Backlinks는 ⋯ 메뉴)')
  await sleep(400)
  await page.click('button[title="More"]'); await page.click('.menu .item:has-text("Add cover")'); await sleep(20)
  const cv = await ev(() => ({ cover: document.querySelector('.page-cover').getAnimations().map((a) => Object.keys(a.effect.getKeyframes()[0]).join()),
    title: document.querySelector('.page-title').getAnimations().length, blocks: document.querySelector('.page > .blocks').getAnimations().length,
    }))
  ok(cv.cover.some((k) => k.includes('height')) && cv.title > 0 && cv.blocks > 0, 'Add cover: 커버가 펼쳐지고 Title · 본문이 따라 미끄러진다', cv)
  await sleep(600)
  await page.click('button[title="More"]'); await page.click('.menu .item:has-text("Add icon")')
  await page.click('.menu.epick .ep-body button >> nth=0'); await sleep(20)
  ok(await ev(() => document.querySelector('.page-icon').getAnimations().some((a) => a.effect.getKeyframes()[0].scale)), 'Add icon: 튀어 오른다')
  await sleep(600)
  await page.click('button[title="More"]'); await page.click('.menu .item:has-text("Add comment")'); await sleep(20)
  ok(await ev(() => { const c = document.querySelector('.cm-page > .cm-compose'); return !!c && c.getAnimations().length > 0 && document.querySelector('.page > .blocks').getAnimations().length > 0 }), 'Add comment: 칸이 떠오르고 본문이 내려간다')
  await sleep(400)
  await page.click('.blk[data-id="h1"] .txt')
  const closingComment = await page.waitForFunction(() => !document.querySelector('.cm-page') && document.querySelectorAll('.mo-ghost').length === 1 && document.querySelector('.page > .blocks').getAnimations().length > 0,
    null, { timeout: 300 }).then(() => true, () => false)
  ok(closingComment, 'Comment 칸 Close: Copy으로 사라지고 본문이 올라온다', closingComment ? undefined : await ev(() => ({
    open: !!document.querySelector('.cm-page'), ghosts: document.querySelectorAll('.mo-ghost').length, animations: document.querySelector('.page > .blocks').getAnimations().length,
  })))
  await sleep(600)
  await page.click('button[title="More"]'); await page.click('.menu .item:has-text("1 backlink")'); await sleep(20)
  const blx = await ev(() => ({ btn: document.querySelector('.backlinks .bl-toggle').getAnimations().some((a) => !!a.effect.getKeyframes()[0].translate),
    tw: document.querySelector('.backlinks .bl-tw').getAnimations().length, items: document.querySelector('.backlinks .bl').getAnimations().map((a) => a.animationName) }))
  ok(blx.btn && blx.tw > 0 && blx.items.includes('mo-item'), 'Backlinks 펼침: 단Add List 머리로 내려가고, Show가 돌고, 항목이 떠오른다', blx)
  await sleep(500)
  await page.click('.backlinks .bl-toggle'); await sleep(20)
  ok(await ev(() => !document.querySelector('.backlinks') && document.querySelectorAll('.mo-ghost').length === 1), 'Backlinks 접음: List은 Copy으로 사라진다')
  await sleep(600)
  await page.hover('figure.page-cover'); await sleep(200)
  await page.click('.cover-tools button:has-text("Remove")'); await sleep(30)
  ok(await ev(() => { const c = document.querySelector('.page-cover'); return !c.hidden && c.getAnimations().length > 0 }), '커버 Remove: 접히는 동안은 그려 둔다')
  await sleep(600)
  ok(await ev(() => document.querySelector('.page-cover').hidden), '커버 Remove: 다 접힌 뒤 숨김')
  await ev((d) => { window.offidia.loadDoc(d); location.hash = '#p/a' }, DOC)
  await sleep(500)

  // --- 테마: 원형 전환, 알림은 튀어 나오고 사라질 때 흐려진다
  await page.mouse.move(600, 300)
  await page.keyboard.press('Control+Shift+L')
  await sleep(60)
  ok(await ev(() => document.documentElement.classList.contains('mo-turn')), 'Theme: 원으로 번지는 Turn into 중')
  await page.waitForFunction(() => getComputedStyle(document.body).backgroundColor === 'rgb(25, 25, 25)', null, { timeout: 3000 })
  // 전환은 0.6초. 여럿을 함께 돌려 느릴 때도 있으니 고정 시간 대신 끝나기를 기다린다(끝나지 않으면 3초 뒤 실패)
  await page.waitForFunction(() => !document.documentElement.classList.contains('mo-turn'), null, { timeout: 3000 }).catch(() => {})
  ok(await ev(() => !document.documentElement.classList.contains('mo-turn')), 'Theme: Turn into이 끝나면 Show를 지운다', await ev(() => document.getAnimations().map((a) => (a.effect && a.effect.pseudoElement) || a.animationName || 'waapi:' + (a.effect && a.effect.target && a.effect.target.className))))
  const t = await ev(() => { const el = document.querySelector('.toast'); return { shown: !el.hidden, anims: el.getAnimations().map((a) => a.animationName), bg: getComputedStyle(el).backgroundColor } })
  ok(t.shown && /rgba\(37, 37, 37, 0\.9\)/.test(t.bg), '알림: 어두운 Theme의 유리', t)
  await page.waitForFunction(() => document.querySelector('.toast').classList.contains('mo-leaving'), null, { timeout: 3000 })
  ok(true, '알림: 사라질 때 흐려지며 커진다(mo-leaving)')
  await page.waitForFunction(() => document.querySelector('.toast').hidden, null, { timeout: 1000 })
  ok(await ev(() => !document.querySelector('.toast').classList.contains('mo-leaving')), '알림: 다 사라진 뒤 숨김')
  // 사본도 어두운 테마로 그린다(테마가 바뀌면 시트를 다시 만든다)
  await page.click('button[title="More"]')
  await page.keyboard.press('Escape')
  ok(await ev(() => document.querySelectorAll('.mo-ghost').length === 1), '어두운 Theme에서도 Copy')
  await sleep(450)
  ok(errs.length === 0, '움직임 켬: Page 오류 None', errs)
  await ctx.close()

  // ================= 움직임 줄이기 =================
  ;({ ctx, page, errs, ev } = await run('reduce'))
  await page.keyboard.press('Control+j')
  await page.waitForSelector('.ai-panel')
  await page.keyboard.press('Escape')
  ok(await ev(() => !document.querySelector('.ai-panel') && !document.querySelector('.mo-ghost')), '움직임 줄이기: AI 채팅은 Copy 없이 닫힌다')
  await page.click('button[title="More"]')
  const r = await ev(() => { const el = document.querySelector('.menu'); return { anims: el.getAnimations().map((a) => a.animationName), stagger: el.classList.contains('mo-in') } })
  ok(r.anims.length === 1 && r.anims[0] === 'mo-fade' && !r.stagger, '움직임 줄이기: 메뉴는 투명도만', r)
  await page.keyboard.press('Escape')
  eq('움직임 줄이기: Copy 없이 바로 닫힘', await ghosts(ev), 0)
  await page.click('.tree .tnode[data-id="b"]')
  ok(await ev(() => document.querySelector('.scroller .page').getAnimations().length === 0 && !document.getAnimations().some((a) => a.effect && a.effect.pseudoElement)), '움직임 줄이기: Page 이동은 그대로')
  await page.click('.tree .tnode[data-id="a"]')
  await sleep(100)
  await page.click('.blk[data-id="td"] .txt'); await page.keyboard.press('End'); await page.keyboard.press('Enter')
  await page.click('.tree .tnode[data-id="a"] .tw')
  await page.click('.tb-btn[title^="Sidebar"]')
  const rd = await ev(() => ({ blocks: document.querySelectorAll('.blk[data-id]').length, hidden: document.body.classList.contains('side-hidden'), waapi: document.getAnimations().filter((a) => !(a instanceof CSSAnimation) && !(a instanceof CSSTransition)).map((a) => a.effect && a.effect.target && a.effect.target.className), ghost: !!document.querySelector('.mo-ghost') }))
  ok(rd.blocks === 4 && rd.hidden && rd.waapi.length === 0 && !rd.ghost, '움직임 줄이기: Add blocks · 트리 · 사이드바는 바로 바뀐다', rd)
  await page.click('.tb-btn[title^="Sidebar"]')
  await page.keyboard.press('Control+Shift+L')
  ok(await ev(() => !document.documentElement.classList.contains('mo-turn') && getComputedStyle(document.body).backgroundColor === 'rgb(25, 25, 25)'), '움직임 줄이기: Theme는 곧바로')
  await page.click('button[title="More"]'); await page.click('.menu .item:has-text("Add cover")')
  ok(await ev(() => !document.querySelector('.page-cover').hidden && document.querySelector('.page-cover').getAnimations().length === 0 && document.querySelector('.page-title').getAnimations().length === 0), '움직임 줄이기: 커버는 곧바로 생긴다')
  await page.click('button[title="More"]'); await page.click('.menu .item:has-text("Add comment")')
  await page.click('.blk[data-id="tg"] .txt'); await sleep(50)
  ok(await ev(() => !document.querySelector('.cm-page') && !document.querySelector('.mo-ghost')), '움직임 줄이기: Comment 칸은 Copy 없이 닫힌다')
  await page.click('.mode-btn')
  ok(await ev(() => !document.querySelector('.mode-btn .mo-ch')), '움직임 줄이기: 단추 Name은 그냥 바뀜')
  ok(errs.length === 0, '움직임 줄이기: Page 오류 None', errs)
  await ctx.close()
  await browser.close()
  process.exit(H.fails() ? 1 : 0)
})().catch((e) => { console.log('FAIL 예외: ' + (e && e.stack || e)); process.exit(1) })
