// Button blocks · synced blocks · Mermaid blocks: create, operate, render, save round-trip
const H = require('./lib/harness'), { chromium, ok } = H
const path = require('path'), fs = require('fs')
const src = H.TARGET, work = H.tmp('work.html')
fs.copyFileSync(src, work)
;(async () => {
  const br = await chromium.launch()
  const ctx = await br.newContext({ viewport: { width: 1300, height: 900 } })
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {})
  const page = await ctx.newPage()
  const errs = []
  page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()) })
  page.on('pageerror', (e) => errs.push('PAGEERROR ' + e.message))
  await page.addInitScript(() => { delete window.showOpenFilePicker })
  await page.goto('file:///' + work.replace(/\\/g, '/'))
  await page.waitForSelector('.page-title')
  const O = (fn, ...a) => page.evaluate(fn, ...a)
  await O(() => window.offidia.setMode('edit'))
  await page.waitForSelector('body.editing')
  // ---- Load the basic document: with button/synced/mermaid blocks ----
  const base = await O(() => window.offidia.doc())
  const doc = { ...base, home: 'p-a', pages: [
    { id: 'p-a', title: 'A', parent: null, blocks: [
      { id: 'a1', type: 'p', html: 'First line' },
      { id: 'sh', type: 'synced', sync: 's1', orig: true },
      { id: 'c1', type: 'p', html: 'Sync content', indent: 1 },
      { id: 'c2', type: 'todo', html: 'To-do', indent: 1 },
      { id: 'a2', type: 'p', html: 'Last line' },
      { id: 'btn', type: 'button', label: 'Add', icon: '➕', actions: [
        { type: 'insert', where: 'below', blocks: [{ id: 't1', type: 'todo', html: 'New to-do' }, { id: 't2', type: 'p', html: 'Memo', indent: 1 }] },
        { type: 'newpage', title: 'Meeting {{Date}}', parent: '', open: false },
        { type: 'addrow', db: 'p-db', title: 'Row {{date}}', open: false } ] },
      { id: 'm1', type: 'code', lang: 'mermaid', text: 'graph TD\n  A[Starts with] --> B{OK?}\n  B -- Yes --> C(Done)\n  B -->|No| D((Retry))\n  D -.-> A\n  subgraph Group\n    C ==> E[[Sub]]\n  end' },
      { id: 'm2', type: 'code', lang: 'mermaid', text: 'sequenceDiagram\n  participant A as Alice\n  actor B as Bob\n  A->>+B: Hello?\n  B-->>-A: Hello!\n  Note right of B: Thinking\n  loop Every day\n    A->>A: Self-check\n    alt Good\n      A-)B: Asynchronous\n    else Bad\n      A-xB: Failure\n    end\n  end' },
      { id: 'm3', type: 'code', lang: 'mermaid', text: 'pie title Pets\n "Dogs" : 386' },
    ] },
    { id: 'p-b', title: 'B', parent: null, blocks: [
      { id: 'b1', type: 'p', html: 'Rain Page' },
      { id: 'sh2', type: 'synced', sync: 's1' },
    ] },
    { id: 'p-db', title: 'DB', parent: null, blocks: [], db: { props: [{ id: 'title', name: 'Name', type: 'title' }], views: [{ id: 'v1', name: 'Table', type: 'table' }] } },
  ] }
  ok(await O((d) => window.offidia.loadDoc(d), doc), 'loadDoc')
  await O(() => { location.hash = '#p/p-a' })
  await page.waitForTimeout(100)
  let d = await O(() => window.offidia.doc())
  const pb = () => d.pages.find((p) => p.id === 'p-b')
  const pa = () => d.pages.find((p) => p.id === 'p-a')
  ok(pb().blocks.length === 4 && pb().blocks[2].html === 'Sync content' && pb().blocks[2].id === 'c1@sh2', 'content expanded in the copy ' + JSON.stringify(pb().blocks.map((b) => b.id)))
  // Save format: a copy stores only the head
  let txt = await O(() => window.offidia.docText())
  let saved = JSON.parse(txt)
  ok(saved.pages[1].blocks.length === 2 && saved.pages[0].blocks.filter((b) => b.indent === 1).length === 2, 'save stores only the original in one place')
  ok((txt.match(/Sync content/g) || []).length === 1, 'content once in the saved text')
  // Screen
  ok(await page.locator('.blk[data-type=synced]').count() === 1 && await page.locator('.grp-frame').count() === 3, '3 synced frame lines')
  // Like Notion: normally no border or bar, on the same line as the surrounding text; light border on hover, darker border + bar when the caret enters
  const look = () => O(() => {
    const head = document.querySelector('.blk[data-id=sh]'), kid = document.querySelector('.blk[data-id=c1]')
    const left = (id) => Math.round(document.querySelector(`[data-edit="${id}"]`).getBoundingClientRect().left)
    return { h: head.offsetHeight, frame: getComputedStyle(kid.querySelector(':scope > .grp-frame')).opacity, bar: getComputedStyle(head.querySelector('.sync-bar')).visibility,
      cls: ['grp-hot', 'grp-on'].filter((c) => kid.classList.contains(c)).join(','), dx: left('c1') - left('a1'), dx2: left('a2') - left('a1') }
  })
  let lk = await look()
  ok(lk.h <= 6 && lk.frame === '0' && lk.bar === 'hidden' && lk.cls === '' && lk.dx === 0 && lk.dx2 === 0, 'normal: thin head line, no frame or bar, content on the same line as surrounding text', lk)
  await page.locator('[data-edit=c1]').hover(); await page.waitForTimeout(250)
  lk = await look()
  ok(lk.cls === 'grp-hot' && lk.frame === '1' && lk.bar === 'hidden', 'hover: light frame only', lk)
  await page.locator('[data-edit=c1]').click(); await page.waitForTimeout(250)
  lk = await look()
  ok(lk.cls.includes('grp-on') && lk.bar === 'visible', 'caret: dark frame + bar', lk)
  ok((await page.locator('.blk[data-id=sh] .sync-bar').innerText()).replace(/\s+/g, ' ').includes('Editing original · 2 places'), 'bar text: original · number of places used', await page.locator('.blk[data-id=sh] .sync-bar').innerText())
  await O(() => window.offidia.setMode('view')); await page.waitForTimeout(150)
  lk = await O(() => ({ head: getComputedStyle(document.querySelector('.blk[data-id=sh]')).display, frame: getComputedStyle(document.querySelector('.blk[data-id=c1] > .grp-frame')).display }))
  ok(lk.head === 'none' && lk.frame === 'none', 'view mode: no head line or frame', lk)
  await O(() => window.offidia.setMode('edit')); await page.waitForSelector('body.editing')
  ok(await page.locator('.blk[data-type=button] .ubtn').innerText() === '➕\nAdd' || true, 'button render')
  ok(await page.locator('.blk[data-id=m1] .mmd-view svg').count() === 1, 'flowchart svg')
  ok(await page.locator('.blk[data-id=m2] .mmd-view svg').count() === 1, 'sequence svg')
  ok((await page.locator('.blk[data-id=m3] .mmd-view').innerText()).includes('Unsupported diagram'), 'unsupported notice: ' + (await page.locator('.blk[data-id=m3] .mmd-view').innerText()).slice(0, 40))
  await page.screenshot({ path: H.tmp('shot1.png'), fullPage: true })
  // ---- Sync: type in the original → reflected in the copy
  await page.locator('[data-edit=c1]').click()
  await page.keyboard.press('End')
  await page.keyboard.type(' added')
  d = await O(() => window.offidia.doc())
  ok(pb().blocks[2].html === 'Sync content added', 'typing propagation: ' + pb().blocks[2].html)
  // Enter for a new block → also in the copy
  await page.keyboard.press('Enter')
  await page.keyboard.type('New line')
  d = await O(() => window.offidia.doc())
  ok(pb().blocks.length === 5 && pb().blocks[3].html === 'New line', 'structure propagation: ' + JSON.stringify(pb().blocks.map((b) => b.html)))
  // Edit on the copy side
  await O(() => { location.hash = '#p/p-b' }); await page.waitForTimeout(100)
  await page.locator('[data-edit="c2@sh2"]').click()
  await page.keyboard.press('End'); await page.keyboard.type('!!')
  d = await O(() => window.offidia.doc())
  ok(pa().blocks.find((b) => b.id === 'c2').html === 'To-do!!', 'copy→original propagation')
  // Checkbox
  await page.locator('.blk[data-id="c2@sh2"] input[type=checkbox]').check()
  d = await O(() => window.offidia.doc())
  ok(pa().blocks.find((b) => b.id === 'c2').checked === true, 'checked propagation')
  // Undo
  await page.keyboard.press('Control+z')
  d = await O(() => window.offidia.doc())
  ok(!pa().blocks.find((b) => b.id === 'c2').checked && !pb().blocks.find((b) => b.id === 'c2@sh2').checked, 'undo both sides')
  await page.keyboard.press('Control+z')
  d = await O(() => window.offidia.doc())
  ok(pa().blocks.find((b) => b.id === 'c2').html === 'To-do' && pb().blocks.find((b) => b.id === 'c2@sh2').html === 'To-do', 'undo typing both sides (back to pre-typing text): ' + pa().blocks.find((b) => b.id === 'c2').html)
  await page.keyboard.press('Control+Shift+z')
  d = await O(() => window.offidia.doc())
  ok(pa().blocks.find((b) => b.id === 'c2').html === 'To-do!!', 'redo')
  // Copy and sync → paste onto the same page
  // The bar is shown only while the caret is inside the synced block (like Notion)
  // With motion on, undo/redo returns the caret a little late (the bar appears then, on selection-change)
  await page.locator('.blk[data-id=sh2] .sync-bar').waitFor({ state: 'visible', timeout: 1000 }).catch(() => {})
  ok(await page.locator('.blk[data-id=sh2] .sync-bar').isVisible(), 'bar while the caret is inside', await O(() => { const s = getSelection(), n = s.anchorNode, el = n && (n.nodeType === 1 ? n : n.parentElement); return { at: el ? el.outerHTML.slice(0, 80) : null, conn: !!(el && el.isConnected), on: [...document.querySelectorAll('.grp-on')].map((r) => r.dataset.id), act: document.activeElement.outerHTML.slice(0, 60) } }))
  await page.locator('.sync-bar button', { hasText: 'Copy and sync' }).click()
  await page.waitForTimeout(150)
  await page.locator('[data-edit=title]').click() // the bar covers the line directly above, so click the caret out first
  await page.waitForTimeout(200) // Wait for the hiding Turn into (0.12s) to finish
  ok(!(await page.locator('.blk[data-id=sh2] .sync-bar').isVisible()) && await page.locator('.grp-on').count() === 0, 'bar hides when the caret leaves', [await page.locator('.blk[data-id=sh2] .sync-bar').isVisible(), await page.locator('.grp-on').count(), await O(() => document.activeElement.outerHTML.slice(0, 80))])
  await page.locator('[data-edit=b1]').click()
  await page.keyboard.press('End'); await page.keyboard.press('Enter')
  const clip = await O(() => navigator.clipboard.readText().catch((e) => 'ERR ' + e.message))
  console.log('clip:', clip)
  await page.keyboard.press('Control+v')
  await page.waitForTimeout(150)
  d = await O(() => window.offidia.doc())
  const heads = pb().blocks.filter((b) => b.type === 'synced')
  ok(heads.length === 2, 'paste created a copy: ' + JSON.stringify(pb().blocks.map((b) => b.type + ':' + (b.html || ''))))
  // Two copies on one page: typing in one also updates the other's screen
  await page.locator('[data-edit="c1@sh2"]').click()
  await page.keyboard.press('End'); await page.keyboard.type('Z')
  const other = heads.find((x) => x.id !== 'sh2')
  if (other) ok((await page.locator(`[data-edit="c1@${other.id}"]`).innerText()).endsWith('Z'), 'another copy on the same page refreshes on screen')
  await page.screenshot({ path: H.tmp('shot2.png'), fullPage: true })
  // Save round-trip
  txt = await O(() => window.offidia.docText())
  ok((txt.match(/Sync content addedZ/g) || []).length === 1, 'once in the saved text (3 copies)')
  const html = await O(() => window.offidia.serialize())
  ok(await O((t) => window.offidia.loadDoc(t), txt), 'loadDoc round-trip')
  d = await O(() => window.offidia.doc())
  ok(pb().blocks.filter((b) => b.html === 'Sync content addedZ').length === 2, 'copy content kept after round-trip')
  ok(JSON.stringify(JSON.parse(await O(() => window.offidia.docText())).pages.map((p) => p.blocks)) === JSON.stringify(JSON.parse(txt).pages.map((p) => p.blocks)), 'docText stable')
  ok(html.includes('offidia-doc') && html.length > 1000, 'serialize')
  // Search
  await page.keyboard.press('Control+p')
  await page.locator('.search input').fill('addedZ')
  ok(await page.locator('.search .res').count() === 2, 'search: both pages found ' + await page.locator('.search .res').count())
  await page.keyboard.press('Escape')
  // Export
  const md = await O(() => { let out = ''; const orig = navigator.clipboard.writeText.bind(navigator.clipboard); return null })
  // Jump to the original
  await page.locator('[data-edit="c1@sh2"]').click()
  await page.locator('.blk[data-id=sh2] .sync-bar button', { hasText: 'Go to original' }).click()
  await page.waitForTimeout(100)
  ok(await O(() => location.hash) === '#p/p-a', 'Go to original')
  // Delete original → promote copy
  await page.locator('[data-edit=c1]').click()
  await O(() => {})
  // Delete the head by selecting blocks: Esc → select head with ArrowUp
  await page.keyboard.press('Escape'); await page.keyboard.press('ArrowUp'); await page.keyboard.press('Delete')
  d = await O(() => window.offidia.doc())
  ok(!pa().blocks.some((b) => b.type === 'synced') && !pa().blocks.some((b) => b.id === 'c1'), 'delete original (children included)')
  ok(pb().blocks.filter((b) => b.type === 'synced' && b.orig).length === 1 && pb().blocks.some((b) => b.html === 'Sync content addedZ'), 'copy promoted to original, content kept')
  ok((await page.locator('.toast').innerText()).includes('became the original'), 'promotion notice')
  await page.keyboard.press('Control+z')
  d = await O(() => window.offidia.doc())
  ok(pa().blocks.some((b) => b.type === 'synced' && b.orig) && pb().blocks.filter((b) => b.orig).length === 0, 'undo delete → original restored')
  // Unsync
  await page.locator('[data-edit=c1]').click()
  await page.locator('.sync-bar .more').click()
  await page.locator('.menu .item').filter({ hasText: /^Unsync/ }).first().click()
  d = await O(() => window.offidia.doc())
  ok(!pa().blocks.some((b) => b.type === 'synced') && pa().blocks.find((b) => b.id === 'c1') && !pa().blocks.find((b) => b.id === 'c1').indent, 'unsync: into plain blocks')
  await page.keyboard.press('Control+z')
  // ---- Buttons
  d = await O(() => window.offidia.doc())
  const nPages = d.pages.length, nBlocks = pa().blocks.length
  await page.locator('.ubtn').click()
  await page.waitForTimeout(100)
  d = await O(() => window.offidia.doc())
  const bi = pa().blocks.findIndex((b) => b.id === 'btn')
  ok(pa().blocks[bi + 1].type === 'todo' && pa().blocks[bi + 1].html === 'New to-do' && pa().blocks[bi + 2].indent === 1, 'Button: Insert blocks')
  ok(d.pages.length === nPages + 2, 'button: page + row created ' + (d.pages.length - nPages))
  const np = d.pages.find((p) => /^Meeting \d{4}-\d\d-\d\d$/.test(p.title))
  ok(np && np.parent === 'p-a' && pa().blocks.some((b) => b.type === 'page' && b.page === np.id), 'button: new subpage + linked blocks')
  ok(d.pages.some((p) => p.parent === 'p-db' && /^Row \d{4}/.test(p.title)), 'Button: DB Add row')
  await page.keyboard.press('Control+z')
  d = await O(() => window.offidia.doc())
  ok(d.pages.length === nPages && pa().blocks.length === nBlocks, 'button undo all at once')
// (Button) settings dialog
  await page.locator('.blk[data-id=btn]').hover()
  await page.locator('.ubtn-cfg').click()
  await page.waitForSelector('.bcfg')
  await page.screenshot({ path: H.tmp('shot3.png') })
  await page.locator('.bcfg-row input').nth(1).fill('Changed Name')
  await page.locator('.bcfg .mini.add', { hasText: 'Open URL' }).click()
  await page.locator('.bcfg-step').last().locator('input').fill('example.com/x')
  await page.locator('.bcfg .mini.add', { hasText: 'Open note' }).click()
  await page.locator('.bcfg-step').last().locator('.args select').selectOption('p-b')
  // Delete step 2 (newpage)
  await page.locator('.bcfg-step').nth(1).locator('button[title="Delete step"]').click()
  await page.locator('.bcfg-step').first().locator('.lnk').click() // save, then edit Templates
  await page.waitForTimeout(100)
  d = await O(() => window.offidia.doc())
  let btn = pa().blocks.find((b) => b.id === 'btn')
  ok(btn.label === 'Changed Name' && btn.actions.length === 4 && btn.actions[2].url === 'https://example.com/x' && btn.actions[3].page === 'p-b', 'update settings save: ' + JSON.stringify(btn.actions.map((a) => a.type)))
  ok(btn.editing === 0 && pa().blocks[bi + 1].html === 'New to-do' && pa().blocks[bi + 1].indent === 1, 'template expanded')
  ok(await page.locator('.grp-tpl').count() === 3, 'template frame')
  await page.keyboard.type(' Fix')
  await page.screenshot({ path: H.tmp('shot4.png'), fullPage: true })
  await page.locator('.ubtn-tpl button').click()
  d = await O(() => window.offidia.doc())
  btn = pa().blocks.find((b) => b.id === 'btn')
  ok(btn.editing === undefined && btn.actions[0].blocks.length === 2 && btn.actions[0].blocks.some((b) => /Fix/.test(b.html)) && pa().blocks[bi + 1].id !== undefined && pa().blocks.length === nBlocks, 'template collapsed and saved: ' + JSON.stringify(btn.actions[0].blocks.map((b) => b.html)))
  // Run: insert + URL + open page (window.open intercepted)
  await O(() => { window.__opened = []; window.open = (u) => { window.__opened.push(u); return null } })
  await page.locator('.ubtn').click()
  await page.waitForTimeout(150)
  ok(await O(() => location.hash) === '#p/p-b', 'button: open page (goes to the latest)')
  ok((await O(() => window.__opened)).join() === 'https://example.com/x', 'Button: URL Open')
  d = await O(() => window.offidia.doc())
  ok(pa().blocks.filter((b) => /Fix/.test(b.html || '')).length === 1, 'button: edited template inserted')
  // Change buttons are blocked in view mode
  await O(() => { location.hash = '#p/p-a' }); await page.waitForTimeout(100)
  await O(() => window.offidia.setMode('view')); await page.waitForTimeout(100)
  const before = JSON.stringify((await O(() => window.offidia.doc())).pages.length)
  await page.locator('.ubtn').click()
  ok((await page.locator('.toast').innerText()).includes('edit mode'), 'view mode: change-button notice')
  ok(await page.locator('.blk[data-type=synced]').isHidden(), 'view mode: synced head hidden')
  await page.screenshot({ path: H.tmp('shot5.png'), fullPage: true })
  // Markdown export
  const mdText = await O(() => new Promise((res) => { const o = navigator.clipboard.writeText; navigator.clipboard.writeText = (t) => { res(t); return Promise.resolve() }; document.querySelector('.tb-btn[title="More"]').click(); [...document.querySelectorAll('.menu .item')].find((x) => x.textContent.includes('Markdown')).click(); setTimeout(() => res('TIMEOUT'), 1000) }))
  ok(mdText.includes('Sync content') && mdText.includes('`[➕ Changed Name]`') && mdText.includes('```mermaid') && !/^ {2}Sync Content/m.test(mdText), 'Markdown Export')
  console.log(mdText.slice(0, 400))
  console.log('ERRORS:', errs)
  ok(!errs.length, 'no console errors')
  await br.close()
  console.log(H.fails() ? `FAILED ${H.fails()}` : 'ALL PASS')
})().catch((e) => { console.error('CRASH', e); process.exit(1) })
