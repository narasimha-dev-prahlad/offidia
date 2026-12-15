// Synced blocks · buttons · Mermaid editing flow: mode switching, live updates, grouping · duplicating · ungrouping, page duplication
const H = require('./lib/harness'), { chromium, ok } = H
const path = require('path'), fs = require('fs')
const work = H.tmp('work.html')
fs.copyFileSync(H.TARGET, work)
const D = [
 'flowchart LR\n  A[Client] -->|HTTP| B(API Gateway)\n  B --> C{Auth?}\n  C -- yes --> D[(Database)]\n  C -- no --> E>Reject]\n  D --> F([Done])\n  B --> G[/Input/]\n  G --> H[\\Output\\]\n  H --> I{{Hex}}\n  subgraph Backend [Backend service]\n    D\n    subgraph inner\n      I\n    end\n  end\n  F --o J\n  J --x K\n  K <--> A\n  A & B --> L["Multiple lines<br/>Label (parenthesis)"]',
 'graph BT; a-->b; b-->c; c-->a; a---d; d==>|Bold|e; e-. Dotted line .->f; f-->f',
 'graph RL\n A --> B --> C\n A --> C\n C --> D & E\n classDef x fill:#f00\n class A x\n style B fill:#0f0',
 'sequenceDiagram\n  autonumber\n  participant W as Web\n  participant S as Server\n  participant DB as Databases\n  W->>+S: Login request (id, pw)\n  S->>+DB: User lookup\n  DB-->>-S: Result\n  alt Success\n    S-->>W: 200 OK\n  else Failure\n    S-->>-W: 401\n  end\n  Note over W,S: Token expires in 15 minutes<br/>Reissue required\n  opt Retry\n    W-)S: ping\n  end\n  par Parallel\n    S->>DB: a\n  and\n    S->>W: b\n  end\n  Note left of W: End',
 'graph TD\n A', 'graph', 'sequenceDiagram', 'gantt\n title x', 'classDiagram\n A <|-- B', '',
 'flowchart TD\n  Start([Starts with]) --> In[/Input/]\n  In --> Check{Value > 10?}\n  Check -->|Yes| Big[Big]\n  Check -->|No| Small[Small]\n  Big --> End([End])\n  Small --> End\n  End --> Log[(Log)]\n  Check --> Other\n  Other --> X1 --> X2 --> End',
]
;(async () => {
  const br = await chromium.launch()
  const page = await br.newPage({ viewport: { width: 1400, height: 1000 } })
  const errs = []
  page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()) })
  page.on('pageerror', (e) => errs.push('PAGEERROR ' + e.message))
  await page.addInitScript(() => { delete window.showOpenFilePicker })
  await page.goto('file:///' + work.replace(/\\/g, '/'))
  await page.evaluate(() => window.offidia.setMode('edit'))
  await page.waitForSelector('body.editing')
  const O = (fn, ...a) => page.evaluate(fn, ...a)
  const base = await O(() => window.offidia.doc())
  await O((d) => window.offidia.loadDoc(d), { ...base, home: 'g', pages: [{ id: 'g', title: 'G', parent: null, blocks: D.map((t, i) => ({ id: 'm' + i, type: 'code', lang: 'mermaid', text: t, mview: 'preview' })).concat([{ id: 'x', type: 'p', html: '' }]) }] })
  await page.waitForTimeout(200)
  for (let i = 0; i < D.length; i++) {
    const v = page.locator(`.blk[data-id=m${i}] .mmd-view`)
    const svg = await v.locator('svg').count()
    console.log(i, svg ? 'SVG ' + await v.locator('svg').getAttribute('width') + 'x' + await v.locator('svg').getAttribute('height') : 'MSG ' + JSON.stringify((await v.innerText()).slice(0, 60)))
    if ([0, 3, 10, 1].includes(i)) await v.screenshot({ path: `mmd${i}.png` })
  }
  ok(!(await page.locator('.mmd-view svg').evaluateAll((l) => l.some((s) => /NaN|undefined|Infinity/.test(s.outerHTML)))), 'No NaN in SVG')
  // Mode switching
  await page.locator('.blk[data-id=m4] .mmd-modes button', { hasText: 'Split' }).click()
  ok(await page.locator('.blk[data-id=m4]').getAttribute('data-mview') === 'split' && (await O(() => window.offidia.doc())).pages[0].blocks[4].mview === 'split', 'Mode change saved')
  // Live update
  await page.locator('.blk[data-id=m4] [data-edit]').click()
  await page.keyboard.press('Control+End'); await page.keyboard.type(' --> B[Two]')
  await page.waitForTimeout(500)
  ok((await page.locator('.blk[data-id=m4] .mmd-view svg').innerHTML()).includes('Two'), 'Preview updates after input')
  await page.locator('.blk[data-id=m4] .mmd-modes button', { hasText: 'Code' }).click()
  ok(await page.locator('.blk[data-id=m4] .mmd-view').isHidden(), 'Code only in view')
  await page.keyboard.press('Control+z')
  // Slash: synced block
  await page.locator('[data-edit=x]').click()
  await page.waitForTimeout(400)
  await page.keyboard.type('/')
  console.log('menu after /:', await page.locator('.menu').count())
  await page.keyboard.type('Sync')
  console.log('menu after text:', await page.locator('.menu').count(), await page.locator('.menu .item').allInnerTexts())
  await page.waitForTimeout(100)
  console.log('menu after wait:', await page.locator('.menu').count())
  await page.keyboard.press('Enter')
  await page.keyboard.type('Inner text')
  let d = await O(() => window.offidia.doc())
  let bl = d.pages[0].blocks
  console.log(JSON.stringify(bl.slice(-4)))
  ok(bl[bl.length - 2].type === 'synced' && bl[bl.length - 2].orig && bl[bl.length - 1].html === 'Inner text' && bl[bl.length - 1].indent === 1, 'Slash synced block + input')
  // Leaving an empty block with Backspace → the automatic empty-paragraph refill must not tangle
  await page.keyboard.press('Enter'); await page.keyboard.press('Backspace')
  await page.keyboard.type('Outer text')
  d = await O(() => window.offidia.doc()); bl = d.pages[0].blocks
  console.log(JSON.stringify(bl.slice(-4)))
  ok(bl[bl.length - 1].html === 'Outer text' && !bl[bl.length - 1].indent && bl[bl.length - 2].html === 'Inner text', 'Backspace out of the group')
  // Slash: button
  await page.keyboard.press('Enter'); await page.keyboard.type('/Button'); await page.waitForTimeout(100); await page.keyboard.press('Enter')
  await page.waitForSelector('.bcfg')
  await page.keyboard.type('My Button')
  await page.locator('.bcfg .mini.add', { hasText: 'Insert blocks' }).click()
  await page.locator('.bcfg .acts .primary').click()
  d = await O(() => window.offidia.doc()); bl = d.pages[0].blocks
  ok(bl[bl.length - 1].type === 'button' && bl[bl.length - 1].label === 'My Button' && bl[bl.length - 1].actions.length === 1, 'Slash button + update settings')
  await page.locator('.ubtn').click()
  ok((await page.locator('.toast').innerText()).includes('Skipped'), 'Empty templates guidance')
  // Block menu: group into a synced block (select the outside text instead of m9, m10)
  const outId = bl[bl.length - 2].id
  await O((id) => { document.querySelector(`[data-edit="${id}"]`).focus() }, outId)
  await page.locator(`[data-edit="${outId}"]`).click()
  await page.keyboard.press('Escape')
  await page.locator(`.blk[data-id="${outId}"]`).hover()
  await page.locator('.g-handle').click()
  await page.locator('.menu .item', { hasText: 'Turn into synced block' }).click()
  d = await O(() => window.offidia.doc()); bl = d.pages[0].blocks
  const wi = bl.findIndex((b) => b.id === outId)
  ok(bl[wi - 1].type === 'synced' && bl[wi].indent === 1, 'Block menu: turn into synced block')
  // Duplicate (Ctrl+D) → copy in the same group
  await page.locator(`[data-edit="${outId}"]`).click()
  // The bar turns on via selectionchange (async), so wait until it appears, not right after clicking
  ok(await page.locator(`.blk[data-id="${bl[wi - 1].id}"] .sync-bar`).waitFor({ state: 'visible', timeout: 2000 }).then(() => true, () => false), 'Caret inside grouped blocks → bar')
  await page.locator(`.blk[data-id="${bl[wi - 1].id}"]`).hover()
  await page.locator('.g-handle').click()
  await page.locator('.menu .item', { hasText: 'Duplicate' }).click()
  d = await O(() => window.offidia.doc()); bl = d.pages[0].blocks
  const same = bl.filter((b) => b.type === 'synced' && b.sync === bl[wi - 1].sync)
  ok(same.length === 2 && same.filter((b) => b.orig).length === 1, 'Duplicate = synchronized copy ' + same.length)
  await page.screenshot({ path: H.tmp('shot6.png') })
  // Unsync all copies
  await page.locator(`.blk[data-id="${same[0].id}"]`).hover()
  await page.locator('.g-handle').click()
  await page.locator('.menu .item', { hasText: 'Unsync all copies' }).click()
  d = await O(() => window.offidia.doc()); bl = d.pages[0].blocks
  console.log(JSON.stringify(bl.slice(-8)))
  ok(!bl.some((b) => b.sync === same[0].sync) && bl.filter((b) => b.html === 'Outer text').length === 2, 'Unsync all copies')
  // Page duplicate · regression
  ok(await O(() => { const t = window.offidia.docText(); return window.offidia.loadDoc(t) && JSON.stringify(JSON.parse(window.offidia.docText()).pages.map((p) => p.blocks)) === JSON.stringify(JSON.parse(t).pages.map((p) => p.blocks)) }), 'Serialization round-trip')
  console.log('ERRORS', errs)
  ok(!errs.length, 'No console errors')
  await br.close()
  console.log(H.fails() ? 'FAILED ' + H.fails() : 'ALL PASS')
})().catch((e) => { console.error('CRASH', e); process.exit(1) })
