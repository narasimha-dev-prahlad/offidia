// Motion (material and motion following liquid-glass): other interaction tests run with reduced motion, so check it here with motion on.
// Glass material · popup appearance (origin, item stagger) · disappearing as a closing copy · dialog · toast · page navigation · sidebar indicator movement ·
// View-tab underline · toggle expansion · moving positions (blocks · rows · tree) · sidebar open/close · side pane close · to-do check · button name letters ·
// circular theme transition, and whether reduced motion skips them.
const H = require('./lib/harness'), { chromium, ok, eq } = H
H.prep({ 'motion.html': 'full' })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const DOC = {
  format: 'offidia/notes', version: 1, title: 'Movement', home: 'a',
  pages: [
    { id: 'a', title: 'First Page', parent: null, fav: 1, blocks: [
      { id: 'tg', type: 'toggle', html: 'Toggle' }, { id: 'tg1', type: 'p', html: 'Inside 1', indent: 1 }, { id: 'tg2', type: 'p', html: 'Inside 2', indent: 1 },
      { id: 'td', type: 'todo', html: 'To-do' },
      { id: 'dbb', type: 'database', db: 'db1' }] },
    { id: 'b', title: 'Second Page', parent: null, blocks: [{ id: 'bp', type: 'p', html: 'Second' }] },
    { id: 'a1', title: 'Subpage', parent: 'a', blocks: [] },
    { id: 'a2', title: 'Grandchild Page', parent: 'a1', blocks: [] },
    { id: 'db1', title: 'Table', parent: 'a', blocks: [], db: { props: [{ id: 'title', name: 'Name', type: 'title' }, { id: 'ck', name: 'End', type: 'checkbox' }],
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

  // ================= Motion on =================
  let { ctx, page, errs, ev } = await run('no-preference')
  // --- Menu: glass material, origin, appearance, item stagger
  await page.click('button[title="More"]')
  const m = await ev(() => {
    const el = document.querySelector('.menu'), cs = getComputedStyle(el)
    return { blur: cs.backdropFilter, radius: cs.borderRadius, anims: cs.animationName.split(', '), stagger: el.classList.contains('mo-in'),
      items: [...el.querySelectorAll(':scope > .item')].slice(0, 3).map((i) => i.getAnimations().length), ox: el.style.getPropertyValue('--mo-ox'), oy: el.style.getPropertyValue('--mo-oy') }
  })
  ok(/blur\(16px\)/.test(m.blur) && /saturate\(1\.5\)/.test(m.blur), 'Menu: glass (blur 16px · saturation 1.5)', m.blur)
  eq('Menu: rounded corners 12px', m.radius, '12px')
  ok(m.anims.includes('mo-pop') && m.anims.includes('mo-fade'), 'Menu: appears swelling with a spring', m.anims)
  ok(m.stagger && m.items.every((n) => n > 0), 'Menu: items in sequence', m)
  ok(m.ox && m.oy === '0px', 'Menu: origin at the opening button side (opens downward → upward)', m)
  await page.keyboard.press('Escape')
  ok(await ev(() => !document.querySelector('.menu')), 'Closing removes the menu from the document right away')
  eq('Closing copy lingers briefly, then disappears', await ghosts(ev), 1)
  ok(await ev(() => { const g = document.querySelector('.mo-ghost'); return g.inert && getComputedStyle(g).pointerEvents === 'none' }), 'Copy cannot be clicked (inert)')
  await sleep(450)
  eq('Copy is soon removed', await ghosts(ev), 0)
  // Switching from one menu to another (an item opens the next menu) creates no copy
  await page.click('button[title="More"]')
  await page.click('.menu .item:has-text("Customize note")')
  await sleep(30)
  ok(await ev(() => !!document.querySelector('.menu')) && await ghosts(ev) === 0, 'Menu switch: changes without a copy')
  await page.keyboard.press('Escape'); await sleep(450)
  // Clicking the button that opened an expanded menu again only closes it (does not reopen and replay the opening motion)
  await page.click('button[title="More"]')
  await page.click('button[title="More"]')
  await sleep(30)
  ok(await ev(() => !document.querySelector('.menu')) && await ghosts(ev) === 1, 'Clicking the opening button again closes it and it disappears as one copy')
  await sleep(450)

  await page.click('.db-tab[data-view="v3"]')
  ok(await ev(() => document.querySelector('.db-body').getAnimations().length > 0), 'Chart view with no rows: body appears smoothly')
  await page.click('.db-tab[data-view="v1"]')
  ok(await ev(() => document.querySelector('.db-tr[data-row="r1"]').getAnimations().length > 0), 'Returning from chart to table: rows rise in')
  await sleep(450)

  // --- Dialog: darkening backdrop + rising from 92%, sinks away on close
  await page.click('.ws-name')
  await page.click('.menu .item:has-text("Import")')
  await page.waitForSelector('.modal')
  const d = await ev(() => ({ back: document.querySelector('.modal-back').getAnimations().map((a) => a.animationName), pane: document.querySelector('.modal').getAnimations().map((a) => a.animationName), bg: getComputedStyle(document.querySelector('.modal-back')).backgroundColor }))
  ok(d.back.includes('mo-fade') && d.pane.includes('mo-rise'), 'Dialog: backdrop darkens and the window rises', d)
  eq('Dialog: backdrop is 30% black', d.bg, 'rgba(0, 0, 0, 0.3)')
  await page.click('.modal .acts button:not(.primary)')
  ok(await ev(() => !document.querySelector('.modal-back')), 'Dialog: removed right away on close')
  ok(await ev(() => document.querySelectorAll('.mo-ghost').length === 1), 'Dialog: sinks away as a copy')
  await sleep(450)
  eq('Dialog copy is also removed', await ghosts(ev), 0)

  // --- Page navigation: page rises, sidebar indicator slides in
  await page.click('.tree .tnode[data-id="b"]')
  const nav = await ev(() => ({ page: document.querySelector('.scroller .page').getAnimations().length, lens: document.getAnimations().filter((a) => a.effect && a.effect.pseudoElement === '::before' && a.effect.target.matches('.tnode.on')).length }))
  ok(nav.page > 0, 'Page navigation: page rises from below')
  ok(nav.lens > 0, 'Page navigation: sidebar current-page indicator slides in')
  await sleep(450)
  await page.click('.tree .tnode[data-id="a"]')
  await sleep(450)

  // --- View tabs: underline comes from the previous tab
  await page.click('.db .db-tab:has-text("List")')
  ok(await ev(() => document.getAnimations().some((a) => a.effect && a.effect.pseudoElement === '::after' && a.effect.target.matches('.db-tab.on'))), 'View tabs: underline moves to the new tab')
  await sleep(450)

  // --- Toggle: expanding reveals inner blocks in sequence, marker spins
  await page.click('.blk[data-id="tg"] > .marker')
  await sleep(20)
  const tg = await ev(() => ({ open: document.querySelector('.blk[data-id="tg"]').classList.contains('open'), kids: ['tg1', 'tg2'].map((id) => { const r = document.querySelector(`.blk[data-id="${id}"]`); return r ? r.getAnimations().length : -1 }), marker: document.querySelector('.blk[data-id="tg"] > .marker').getAnimations().length }))
  ok(tg.open && tg.kids.every((n) => n > 0) && tg.marker > 0, 'Toggle: expanding shows the inner blocks and spins the marker', tg)
  ok(await ev(() => document.querySelector('.blk[data-id="td"]').getAnimations().length > 0), 'Toggle: blocks below slide down')
  await sleep(450)

  // --- Moving positions: adding a block makes the new block rise and blocks below slide (rows inside move with their block)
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
  ok(fl.fresh && fl.below && !fl.rowAlone && fl.above === 0, 'Add blocks: new block rises and only blocks below slide', fl)
  await sleep(450)
  // Changing view: rows of the new view rise in
  await page.click('.db .db-tab:has-text("Table")')
  await sleep(20)
  ok(await ev(() => { const r = document.querySelector('.db-tr[data-row="r1"]'); return !!r && r.getAnimations().length > 0 }), 'Change views: rows of the new view rise in')
  await sleep(450)

  // --- Sidebar tree: expanding or collapsing slides the rows below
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
    ok(state && state.rows > 0 && state.inert === closing && state.frames[closing ? 1 : 0] === '0px', 'Sidebar: child list height animates', { control, state })
    if (next) ok(state && Math.abs(state.firstTop - oldTop) < 1, 'Sidebar: following rows do not jump from their start position', { control, oldTop, state })
    await page.waitForSelector(root + ' .mo-tree-branch', { state: 'detached' })
  }
  const rootToggle = '.tree [data-id="a"] .tw'
  const nextRoot = '.tree [data-id="b"]'
  if (!(await page.locator(rootToggle).evaluate((el) => el.classList.contains('open')))) await treeFold('.tree', rootToggle, { next: nextRoot })
  await treeFold('.tree', '.tree [data-id="a1"] .tw')
  await treeFold('.tree', '.tree [data-id="a1"] .tw', { closing: true })
  await treeFold('.tree', rootToggle, { closing: true, next: nextRoot })
  ok(!(await page.$('.tree [data-id="a1"]')), 'Collapsing a top-level page removes subpages from the list')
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
  ok(reversal.inert && Math.abs(reversal.height - reversal.reversed) < 1, 'Sidebar: closing mid-transition continues from the current height', reversal)
  await page.waitForSelector('.tree .mo-tree-branch', { state: 'detached' })
  const favToggle = '.side-top [data-id="a"][data-fav] .tw'
  await treeFold('.side-top', favToggle)
  await treeFold('.side-top', favToggle, { closing: true })
  await treeFold('.side-top', '.side-top .side-label:first-child', { closing: true })
  await treeFold('.side-top', '.side-top .side-label:first-child')
  const recentToggle = '.side-top .side-label:has-text("Recent")'
  await treeFold('.side-top', recentToggle, { closing: true })
  await treeFold('.side-top', recentToggle)
  // Pages section: clicking the head collapses and expands the whole tree
  const pagesSec = '.side-sec[data-sec="pages"]', pagesToggle = '.side-label[data-sec="pages"]'
  await treeFold(pagesSec, pagesToggle, { closing: true })
  ok(!(await page.$(pagesSec + ' .tree')), 'Collapsing the Pages section removes the tree')
  await treeFold(pagesSec, pagesToggle)
  ok(!!(await page.$(pagesSec + ' > .tree .tnode[data-id="a"]')), 'Expanding the Pages section returns the tree to place')

  // --- Sidebar close/open: sidebar slides, body continues following the remaining width
  // (A center-aligned body moves only half the sidebar width — it must not jump on the first frame)
  const titleX = () => ev(() => Math.round(document.querySelector('.scroller .page .page-title').getBoundingClientRect().left))
  const sideNow = () => ev(() => new Promise((r) => requestAnimationFrame(() => { const sb = document.querySelector('.sidebar'); r({ hidden: document.body.classList.contains('side-hidden'), drawn: getComputedStyle(sb).display !== 'none', anims: sb.getAnimations().length, x: Math.round(document.querySelector('.scroller .page .page-title').getBoundingClientRect().left) }) })))
  const L0 = await titleX()
  await page.click('.tb-btn[title^="Sidebar"]')
  const sh = await sideNow()
  await sleep(500)
  const L1 = await titleX()
  ok(sh.hidden && sh.drawn && sh.anims > 0, 'Sidebar close: switches to hidden state and slides out while still drawn until fully out', sh)
  ok(Math.abs(L1 - L0) > 20 && Math.abs(sh.x - L0) < Math.abs(L1 - L0) * 0.5, 'Sidebar close: center-aligned body moves continuously without jumping', { L0, first: sh.x, L1 })
  ok(await ev(() => { const sb = document.querySelector('.sidebar'); return getComputedStyle(sb).display === 'none' && !sb.classList.contains('mo-side-leaving') }), 'Sidebar close: hidden once fully out')
  eq('Sidebar: no copy is created', await ghosts(ev), 0)
  await page.click('.tb-btn[title^="Sidebar"]')
  const so = await sideNow()
  await sleep(500)
  const L2 = await titleX()
  ok(!so.hidden && so.anims > 0, 'Sidebar open: sidebar slides in', so)
  ok(Math.abs(L2 - L0) <= 1 && Math.abs(so.x - L1) < Math.abs(L2 - L1) * 0.5, 'Sidebar open: body returns to place without jumping', { L1, first: so.x, L2 })

  // --- Side pane: on close, the copy disappears in place
  await page.hover('.db-tr[data-row="r1"] .db-td.title')
  await page.click('.db-tr[data-row="r1"] .db-open')
  await sleep(450)
  ok(await page.$('.peek.side'), 'Side peek opened')
  await page.click('.peek-bar button[title^="Close"]')
  await sleep(20)
  ok(!(await page.$('.peek')) && await ghosts(ev) === 1, 'Side peek close: disappears as a copy')
  ok(await ev(() => document.querySelector('.scroller .page').getAnimations().length === 0), 'Side peek close: page behind does not rise again')
  await sleep(450)
  eq('Side peek copy is removed when done', await ghosts(ev), 0)

  // --- To-do: the box bounces up
  await page.click('.blk[data-id="td"] .marker input')
  ok(await ev(() => { const b = document.querySelector('.blk[data-id="td"] .marker input'); return b.checked && b.getAnimations().length > 0 }), 'To-do: checking makes the box bounce')
  await sleep(600)

  // --- Edit button: when the name changes, one letter at a time
  await page.click('.mode-btn')
  const lb = await ev(() => ({ text: document.querySelector('.mode-btn').textContent, chars: document.querySelectorAll('.mode-btn .mo-ch').length }))
  ok(lb.text === '✏️ Edit' && lb.chars === 6, 'Button name: one letter at a time (emoji as one letter)', lb)
  await page.evaluate(() => window.offidia.setMode('edit'))
  await sleep(300)
  await page.keyboard.press('Control+j')
  await page.waitForSelector('.ai-panel')
  await sleep(550)
  await page.click('.ai-ib[title="Dock to the right"]')
  ok(await ev(() => document.querySelector('.ai-panel').getAnimations().some((a) => a.id === 'mo-drawer-space')), 'AI pinned pane: body narrows with the pane')
  await sleep(450)
  await page.keyboard.press('Escape')
  ok(await ev(() => !document.querySelector('.ai-panel') && document.querySelector('.mo-ai-exit')?.inert && document.querySelector('.main').getAnimations().some((a) => a.id === 'mo-drawer-space')), 'AI pinned pane close: body widens as the copy disappears')
  await sleep(450)

  // --- Page head: the button row rises in sequence only when placed near the title, and moves as cover · icon · comment box · backlinks appear and disappear
  const HD = { format: 'offidia/notes', version: 1, title: 'Head', home: 'h', pages: [
    { id: 'h', title: 'Head', parent: null, blocks: [{ id: 'h1', type: 'p', html: 'Body text' }] },
    { id: 'k', title: 'Link', parent: null, blocks: [{ id: 'k1', type: 'p', html: '<a href="#p/h" data-page="h">Head</a>' }] }] }
  await ev((d) => { window.offidia.loadDoc(d); location.hash = '#p/h' }, HD)
  await sleep(500)
  await page.mouse.move(1250, 850); await sleep(250)
  ok((await page.locator('.page-tools').count()) === 0, 'Head: no button row (Icons, cover, Comment, reminder, and Backlinks are in the ⋯ menu)')
  await sleep(400)
  await page.click('button[title="More"]'); await page.click('.menu .item:has-text("Add cover")'); await sleep(20)
  const cv = await ev(() => ({ cover: document.querySelector('.page-cover').getAnimations().map((a) => Object.keys(a.effect.getKeyframes()[0]).join()),
    title: document.querySelector('.page-title').getAnimations().length, blocks: document.querySelector('.page > .blocks').getAnimations().length,
    }))
  ok(cv.cover.some((k) => k.includes('height')) && cv.title > 0 && cv.blocks > 0, 'Add cover: cover unfolds and Title and body slide with it', cv)
  await sleep(600)
  await page.click('button[title="More"]'); await page.click('.menu .item:has-text("Add icon")')
  await page.click('.menu.epick .ep-body button >> nth=0'); await sleep(20)
  ok(await ev(() => document.querySelector('.page-icon').getAnimations().some((a) => a.effect.getKeyframes()[0].scale)), 'Add icon: bounces up')
  await sleep(600)
  await page.click('button[title="More"]'); await page.click('.menu .item:has-text("Add comment")'); await sleep(20)
  ok(await ev(() => { const c = document.querySelector('.cm-page > .cm-compose'); return !!c && c.getAnimations().length > 0 && document.querySelector('.page > .blocks').getAnimations().length > 0 }), 'Add comment: box rises and body moves down')
  await sleep(400)
  await page.click('.blk[data-id="h1"] .txt')
  const closingComment = await page.waitForFunction(() => !document.querySelector('.cm-page') && document.querySelectorAll('.mo-ghost').length === 1 && document.querySelector('.page > .blocks').getAnimations().length > 0,
    null, { timeout: 300 }).then(() => true, () => false)
  ok(closingComment, 'Comment box close: disappears as a copy and body moves up', closingComment ? undefined : await ev(() => ({
    open: !!document.querySelector('.cm-page'), ghosts: document.querySelectorAll('.mo-ghost').length, animations: document.querySelector('.page > .blocks').getAnimations().length,
  })))
  await sleep(600)
  await page.click('button[title="More"]'); await page.click('.menu .item:has-text("1 backlink")'); await sleep(20)
  const blx = await ev(() => ({ btn: document.querySelector('.backlinks .bl-toggle').getAnimations().some((a) => !!a.effect.getKeyframes()[0].translate),
    tw: document.querySelector('.backlinks .bl-tw').getAnimations().length, items: document.querySelector('.backlinks .bl').getAnimations().map((a) => a.animationName) }))
  ok(blx.btn && blx.tw > 0 && blx.items.includes('mo-item'), 'Backlinks expanded: list head moves down, marker spins, items rise in', blx)
  await sleep(500)
  await page.click('.backlinks .bl-toggle'); await sleep(20)
  ok(await ev(() => !document.querySelector('.backlinks') && document.querySelectorAll('.mo-ghost').length === 1), 'Backlinks collapsed: list disappears as a copy')
  await sleep(600)
  await page.hover('figure.page-cover'); await sleep(200)
  await page.click('.cover-tools button:has-text("Remove")'); await sleep(30)
  ok(await ev(() => { const c = document.querySelector('.page-cover'); return !c.hidden && c.getAnimations().length > 0 }), 'Cover removal: stays drawn while collapsing')
  await sleep(600)
  ok(await ev(() => document.querySelector('.page-cover').hidden), 'Cover removal: hidden after fully collapsed')
  await ev((d) => { window.offidia.loadDoc(d); location.hash = '#p/a' }, DOC)
  await sleep(500)

  // --- Theme: circular transition, toast pops in and fades out
  await page.mouse.move(600, 300)
  await page.keyboard.press('Control+Shift+L')
  await sleep(60)
  ok(await ev(() => document.documentElement.classList.contains('mo-turn')), 'Theme: circular spread transition in progress')
  await page.waitForFunction(() => getComputedStyle(document.body).backgroundColor === 'rgb(25, 25, 25)', null, { timeout: 3000 })
  // Transition takes 0.6s. Several running together can be slow, so wait for completion instead of a fixed time (fail after 3s if unfinished)
  await page.waitForFunction(() => !document.documentElement.classList.contains('mo-turn'), null, { timeout: 3000 }).catch(() => {})
  ok(await ev(() => !document.documentElement.classList.contains('mo-turn')), 'Theme: indicator cleared when transition ends', await ev(() => document.getAnimations().map((a) => (a.effect && a.effect.pseudoElement) || a.animationName || 'waapi:' + (a.effect && a.effect.target && a.effect.target.className))))
  const t = await ev(() => { const el = document.querySelector('.toast'); return { shown: !el.hidden, anims: el.getAnimations().map((a) => a.animationName), bg: getComputedStyle(el).backgroundColor } })
  ok(t.shown && /rgba\(37, 37, 37, 0\.9\)/.test(t.bg), 'Toast: glass in dark theme', t)
  await page.waitForFunction(() => document.querySelector('.toast').classList.contains('mo-leaving'), null, { timeout: 3000 })
  ok(true, 'Toast: fades and grows while disappearing (mo-leaving)')
  await page.waitForFunction(() => document.querySelector('.toast').hidden, null, { timeout: 1000 })
  ok(await ev(() => !document.querySelector('.toast').classList.contains('mo-leaving')), 'Toast: hidden after fully gone')
  // Draw the copy in the dark theme too (theme change rebuilds the sheet)
  await page.click('button[title="More"]')
  await page.keyboard.press('Escape')
  ok(await ev(() => document.querySelectorAll('.mo-ghost').length === 1), 'Copy also in dark theme')
  await sleep(450)
  ok(errs.length === 0, 'Motion on: no page errors', errs)
  await ctx.close()

  // ================= Reduced motion =================
  ;({ ctx, page, errs, ev } = await run('reduce'))
  await page.keyboard.press('Control+j')
  await page.waitForSelector('.ai-panel')
  await page.keyboard.press('Escape')
  ok(await ev(() => !document.querySelector('.ai-panel') && !document.querySelector('.mo-ghost')), 'Reduced motion: AI chat closes without a copy')
  await page.click('button[title="More"]')
  const r = await ev(() => { const el = document.querySelector('.menu'); return { anims: el.getAnimations().map((a) => a.animationName), stagger: el.classList.contains('mo-in') } })
  ok(r.anims.length === 1 && r.anims[0] === 'mo-fade' && !r.stagger, 'Reduced motion: menu is opacity only', r)
  await page.keyboard.press('Escape')
  eq('Reduced motion: closes immediately, no copy', await ghosts(ev), 0)
  await page.click('.tree .tnode[data-id="b"]')
  ok(await ev(() => document.querySelector('.scroller .page').getAnimations().length === 0 && !document.getAnimations().some((a) => a.effect && a.effect.pseudoElement)), 'Reduced motion: page navigation unchanged')
  await page.click('.tree .tnode[data-id="a"]')
  await sleep(100)
  await page.click('.blk[data-id="td"] .txt'); await page.keyboard.press('End'); await page.keyboard.press('Enter')
  await page.click('.tree .tnode[data-id="a"] .tw')
  await page.click('.tb-btn[title^="Sidebar"]')
  const rd = await ev(() => ({ blocks: document.querySelectorAll('.blk[data-id]').length, hidden: document.body.classList.contains('side-hidden'), waapi: document.getAnimations().filter((a) => !(a instanceof CSSAnimation) && !(a instanceof CSSTransition)).map((a) => a.effect && a.effect.target && a.effect.target.className), ghost: !!document.querySelector('.mo-ghost') }))
  ok(rd.blocks === 4 && rd.hidden && rd.waapi.length === 0 && !rd.ghost, 'Reduced motion: add blocks, tree, and sidebar change immediately', rd)
  await page.click('.tb-btn[title^="Sidebar"]')
  await page.keyboard.press('Control+Shift+L')
  ok(await ev(() => !document.documentElement.classList.contains('mo-turn') && getComputedStyle(document.body).backgroundColor === 'rgb(25, 25, 25)'), 'Reduced motion: theme changes immediately')
  await page.click('button[title="More"]'); await page.click('.menu .item:has-text("Add cover")')
  ok(await ev(() => !document.querySelector('.page-cover').hidden && document.querySelector('.page-cover').getAnimations().length === 0 && document.querySelector('.page-title').getAnimations().length === 0), 'Reduced motion: cover appears immediately')
  await page.click('button[title="More"]'); await page.click('.menu .item:has-text("Add comment")')
  await page.click('.blk[data-id="tg"] .txt'); await sleep(50)
  ok(await ev(() => !document.querySelector('.cm-page') && !document.querySelector('.mo-ghost')), 'Reduced motion: comment box closes without a copy')
  await page.click('.mode-btn')
  ok(await ev(() => !document.querySelector('.mode-btn .mo-ch')), 'Reduced motion: button name just changes')
  ok(errs.length === 0, 'Reduced motion: no page errors', errs)
  await ctx.close()
  await browser.close()
  process.exit(H.fails() ? 1 : 0)
})().catch((e) => { console.log('FAIL exception: ' + (e && e.stack || e)); process.exit(1) })
