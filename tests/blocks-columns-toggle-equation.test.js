// Columns · toggle headings · equations (block/inline): create, tidy columns, duplicate, move, reopen round-trip
const { open, check, fails } = require('./lib/blocks-env')
;(async () => {
  const { browser, page, errors, blocks, load } = await open()
  const types = (bl) => bl.map((b) => b.type + (b.indent ? ':' + b.indent : '')).join(' ')
  const slash = async (q, label) => {
    await page.keyboard.type('/' + q)
    await page.waitForSelector('.menu')
    const labels = await page.$$eval('.menu .item .lb', (els) => els.map((e) => e.firstChild.textContent))
    const idx = labels.indexOf(label)
    if (idx < 0) throw new Error('no slash item ' + label + ' in ' + labels.join('|'))
    for (let k = 0; k < idx; k++) await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Enter')
    await page.waitForTimeout(50)
  }
  try {
    // --- Columns
    await load([{ id: 'a', type: 'p', html: '' }, { id: 'z', type: 'p', html: 'after' }])
    await page.click('[data-edit="a"]')
    await slash('3 columns', '3 columns')
    let bl = await blocks()
    check('slash 3 columns', types(bl) === 'columns column:1 p:2 column:1 p:2 column:1 p:2 p', types(bl))
    check('3 col boxes', await page.$$eval('.cols > .col', (e) => e.length) === 3)
    await page.keyboard.type('one'); await page.keyboard.press('Enter'); await page.keyboard.type('one-b')
    bl = await blocks(); check('enter stays in column', types(bl) === 'columns column:1 p:2 p:2 column:1 p:2 column:1 p:2 p', types(bl))
    await page.keyboard.press('Shift+Tab')
    bl = await blocks(); check('shift+tab clamped in column', types(bl) === 'columns column:1 p:2 p:2 column:1 p:2 column:1 p:2 p', types(bl))
    await page.keyboard.press('Tab')
    bl = await blocks(); check('tab indents inside column', bl[3].indent === 3, types(bl))
    await page.keyboard.press('Shift+Tab')
    // type in 2nd column
    await page.click('.cols > .col:nth-child(3) [data-edit]'); await page.keyboard.type('two')
    await page.keyboard.type(' - [x] ')
    await page.click('.cols > .col:nth-child(5) [data-edit]'); await page.keyboard.type('- bullet in col3')
    bl = await blocks(); check('markdown shortcut in column', bl[7].type === 'bullet' && bl[7].indent === 2, bl[7])
    await page.screenshot({ path: 'cols.png' })
    // Tab on block after columns must not get sucked in
    await page.click('[data-edit="z"]'); await page.keyboard.press('Tab')
    bl = await blocks(); check('tab after columns no-op', !bl[bl.length - 1].indent, types(bl))
    // Empty the 3rd column → tidy columns
    await page.click('.cols > .col:nth-child(5) [data-edit]')
    await page.keyboard.press('Control+a'); await page.keyboard.press('Backspace'); await page.keyboard.press('Backspace') // bullet→p
    await page.keyboard.press('Backspace') // merge into previous column's last block → column removed
    bl = await blocks(); check('empty column removed', bl.filter((b) => b.type === 'column').length === 2, types(bl))
    await page.keyboard.press('Control+z')
    bl = await blocks(); check('undo restores column', bl.filter((b) => b.type === 'column').length === 3, types(bl))
    // Adjust column width
    const rz = await (await page.$('.col-rz')).boundingBox()
    await page.mouse.move(rz.x + rz.width / 2, rz.y + rz.height - 3); await page.mouse.down(); await page.mouse.move(rz.x + rz.width / 2 + 80, rz.y + 5, { steps: 5 }); await page.mouse.up()
    bl = await blocks(); const cols = bl.filter((b) => b.type === 'column')
    check('resize widths', cols[0].w > 1 && cols[1].w < 1 && Math.abs(cols[0].w + cols[1].w - 2) < 0.01, cols)
    // Delete the whole column block by selecting blocks: select all, then delete
    // Duplicate a column block (Ctrl+D is per-block) — duplicate inner blocks
    await page.click('.cols > .col:nth-child(1) [data-edit]'); await page.keyboard.press('Control+d')
    bl = await blocks(); check('dup in column', bl[1].type === 'column' && bl[2].indent === 2 && bl[3].indent === 2 && bl[3].html === bl[2].html, types(bl))
    // Drag to make a column: the bottom p 'after' to the right of the first block
    await load([{ id: 'a', type: 'p', html: 'AAA' }, { id: 'b', type: 'p', html: 'BBB' }, { id: 'c', type: 'p', html: 'CCC' }])
    const dragTo = async (fromSel, x, y) => {
      const fb = await (await page.$(fromSel)).boundingBox()
      await page.mouse.move(fb.x + 30, fb.y + fb.height / 2)
      await page.waitForSelector('.gutter:not([hidden])')
      const g = await (await page.$('.g-handle')).boundingBox()
      await page.mouse.move(g.x + g.width / 2, g.y + g.height / 2); await page.mouse.down()
      await page.mouse.move(g.x + 20, g.y + 20, { steps: 3 }); await page.mouse.move(x, y, { steps: 8 }); await page.mouse.up()
      await page.waitForTimeout(60)
      // With motion on (OFFIDIA_MOTION=full), after dropping the block slides into its new place. Wait for that to finish before measuring the next place.
      await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect && a.effect.getTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))))
    }
    let ab = await (await page.$('.blk[data-id="a"]')).boundingBox()
    await dragTo('.blk[data-id="c"]', ab.x + ab.width - 10, ab.y + ab.height / 2)
    bl = await blocks(); check('drag beside → columns', types(bl) === 'columns column:1 p:2 column:1 p:2 p' && bl[2].id === 'a' && bl[4].id === 'c', types(bl))
    // B to the right end of the column block → 3 columns
    let cb = await (await page.$('.blk[data-type=columns]')).boundingBox()
    await dragTo('.blk[data-id="b"]', cb.x + cb.width - 4, cb.y + cb.height / 2)
    bl = await blocks(); check('drag to right edge → 3 cols', types(bl) === 'columns column:1 p:2 column:1 p:2 column:1 p:2', types(bl))
    // B below A in the first column
    ab = await (await page.$('.blk[data-id="a"]')).boundingBox()
    await dragTo('.blk[data-id="b"]', ab.x + 60, ab.y + ab.height - 3)
    bl = await blocks(); check('drag into column; source column tidied', types(bl) === 'columns column:1 p:2 p:2 column:1 p:2' && bl[3].id === 'b', types(bl))
    // B below the column block, outside it
    cb = await (await page.$('.blk[data-type=columns]')).boundingBox()
    await dragTo('.blk[data-id="b"]', cb.x + 60, cb.y + cb.height + 30)
    bl = await blocks(); check('drag out of column', types(bl) === 'columns column:1 p:2 column:1 p:2 p' && bl[5].id === 'b', types(bl))
    // C outside → one column → column block dissolves
    await dragTo('.blk[data-id="c"]', cb.x + 60, cb.y + cb.height + 60)
    bl = await blocks(); check('unwrap single column', types(bl) === 'p p p', types(bl))
    // You can also drop as a child on the upper half inside a block, and move before it at the top edge.
    for (const target of [{ type: 'code', text: '' }, { type: 'table', rows: [['one'], ['two']] }, { type: 'toggle', html: 'closed' }]) {
      await load([{ id: 'target', ...target }, { id: 'move', type: 'p', html: 'move' }])
      const rect = await page.locator('.blk[data-id="target"]').boundingBox()
      await dragTo('.blk[data-id="move"]', rect.x + 55, rect.y + rect.height * 0.35)
      bl = await blocks()
      check(`drag inside ${target.type}`, bl[0].id === 'target' && bl[1].id === 'move' && bl[1].indent === 1 && (target.type !== 'toggle' || bl[0].open), bl)
    }
    await load([{ id: 'target', type: 'code', text: 'one\ntwo\nthree' }, { id: 'move', type: 'p', html: 'move' }])
    const codeRect = await page.locator('.blk[data-id="target"]').boundingBox()
    await dragTo('.blk[data-id="move"]', codeRect.x + 55, codeRect.y + 2)
    bl = await blocks(); check('drag at top edge moves before code block', bl[0].id === 'move' && !bl[0].indent, bl)
    const embedUrl = 'https://example.test/embed'
    await page.route(embedUrl, (route) => route.fulfill({ contentType: 'text/html', body: '<p>Embedded page</p>' }))
    await load([{ id: 'target', type: 'embed', url: embedUrl, height: 160 }, { id: 'move', type: 'p', html: 'move' }])
    const frame = page.locator('.blk[data-id="target"] iframe')
    await page.frameLocator('.blk[data-id="target"] iframe').getByText('Embedded page').waitFor()
    const frameRect = await frame.boundingBox()
    await dragTo('.blk[data-id="move"]', frameRect.x + 55, frameRect.y + 30)
    bl = await blocks(); check('drag inside embedded frame reaches block drop handler', bl[0].id === 'target' && bl[1].indent === 1, bl)
    // --- Toggle headings
    await load([{ id: 'a', type: 'p', html: '' }])
    await page.click('[data-edit="a"]'); await slash('toggle heading', 'Toggle heading 2')
    await page.keyboard.type('Sec'); await page.keyboard.press('Enter'); await page.keyboard.type('child')
    bl = await blocks(); check('toggle heading + child', bl[0].type === 'h2' && bl[0].toggle && bl[0].open && bl[1].indent === 1, bl)
    await page.click('.blk[data-toggle] .marker')
    bl = await blocks(); check('collapsed', !bl[0].open && await page.$$eval('.blk', (e) => e.length) === 1, bl)
    await page.click('.blk[data-toggle] .marker')
    // --- Table of contents + breadcrumb
    await load([{ id: 't', type: 'toc' }, { id: 'bc', type: 'breadcrumb' }, { id: 'h1', type: 'h1', html: 'One' }, { id: 'p', type: 'p', html: 'x' }, { id: 'h2', type: 'h2', html: 'Two', toggle: true }, { id: 'h3', type: 'h3', html: 'Deep', indent: 1 }],
      [{ id: 'p2', title: 'Child', icon: '', parent: 'p1', blocks: [{ id: 'q1', type: 'breadcrumb' }] }])
    let toc = await page.$$eval('.toc-i', (e) => e.map((x) => x.textContent))
    check('toc entries', toc.join(',') === 'One,Two,Deep', toc)
    await page.click('[data-edit="h1"]'); await page.keyboard.press('End'); await page.keyboard.type('!!')
    await page.waitForTimeout(100)
    toc = await page.$$eval('.toc-i', (e) => e.map((x) => x.textContent)); check('toc live update', toc[0] === 'One!!', toc)
    await page.click('.toc-i:nth-child(3)'); await page.waitForTimeout(100)
    bl = await blocks(); check('toc click opens closed toggle', bl[4].open === true && !!(await page.$('.blk[data-id="h3"]')), bl[4])
    await page.screenshot({ path: 'toc.png' })
    await page.evaluate(() => { location.hash = '#p/p2' }); await page.waitForTimeout(100)
    const bc = await page.$$eval('.bcrumb a', (e) => e.map((x) => x.textContent)); check('breadcrumb trail', bc.length === 2 && /Test/.test(bc[0]) && /Child/.test(bc[1]), bc)
    await page.click('.bcrumb a:first-of-type'); await page.waitForTimeout(100)
    check('breadcrumb nav', await page.evaluate(() => location.hash) === '#p/p1')
    // --- Equations
    await load([{ id: 'a', type: 'p', html: '' }])
    await page.click('[data-edit="a"]'); await slash('Equation', 'Block equation')
    await page.waitForSelector('.texpop textarea')
    await page.keyboard.type('\\sum_{i=1}^{n} i = \\frac{n(n+1)}{2}'); await page.keyboard.press('Enter')
    bl = await blocks(); check('block equation', bl[0].type === 'equation' && bl[0].tex === '\\sum_{i=1}^{n} i = \\frac{n(n+1)}{2}', bl)
    check('mathml rendered', await page.$$eval('.eq math munderover, .eq math mfrac', (e) => e.length) === 2)
    await page.keyboard.press('Control+z'); bl = await blocks(); check('undo equation edit', bl[0].tex === '', bl)
    await page.keyboard.press('Control+Shift+z'); bl = await blocks(); check('redo', !!bl[0].tex, bl)
    // inline $$..$$
    await load([{ id: 'a', type: 'p', html: '' }])
    await page.click('[data-edit="a"]'); await page.keyboard.type('mass $$E=mc^2$$ ok')
    bl = await blocks(); check('inline $$ shortcut', bl[0].html === 'mass <span data-tex="E=mc^2">E=mc^2</span> ok', bl[0].html)
    check('inline math rendered', await page.$$eval('.imath math msup', (e) => e.length) === 1)
    // click to edit inline
    await page.click('.imath'); await page.waitForSelector('.texpop textarea')
    await page.keyboard.press('Control+a'); await page.keyboard.type('a^2+b^2'); await page.keyboard.press('Enter')
    bl = await blocks(); check('inline edit', bl[0].html.includes('data-tex="a^2+b^2"'), bl[0].html)
    await page.keyboard.type('Z')
    bl = await blocks(); check('caret after math', /<\/span>Z ok$/.test(bl[0].html), bl[0].html)
    // selection → math via shortcut
    await load([{ id: 'a', type: 'p', html: 'x^2' }])
    await page.click('[data-edit="a"]'); await page.keyboard.press('Control+a'); await page.keyboard.press('Control+Shift+E')
    bl = await blocks(); check('selection → math', bl[0].html === '<span data-tex="x^2">x^2</span>', bl[0].html)
    // reload roundtrip keeps tex & renders
    await page.evaluate(() => window.offidia.loadDoc(window.offidia.docText())); await page.waitForTimeout(50)
    check('math rendered after reload', await page.$$eval('.imath math', (e) => e.length) === 1)
    // TeX converter sample
    const samples = ['\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}', '\\int_0^\\infty e^{-x^2}\\,dx = \\frac{\\sqrt{\\pi}}{2}', '\\alpha\\beta\\Gamma \\leq \\sqrt[3]{x}', 'f(x)=\\begin{cases} 1 & x>0 \\\\ 0 & \\text{otherwise} \\end{cases}', '\\left( \\frac{a}{b} \\right)^2 \\vec{v} \\hat{x} \\mathbb{R} \\lim_{x\\to0}', '\\unknowncmd {', 'x_', '}}^^', '\\frac', '\\begin{matrix}', '\\left(']
    const res = await page.evaluate((list) => { const d = document.createElement('div'); return list.map((t) => { d.innerHTML = '<span data-tex="' + t.replace(/&/g, '&amp;').replace(/"/g, '&quot;') + '"></span>'; return 0 }) }, samples)
    await load(samples.map((tex, i) => ({ id: 'e' + i, type: 'equation', tex })))
    const counts = await page.$$eval('.eq', (els) => els.map((e) => ({ ok: !!e.querySelector('math'), mtable: e.querySelectorAll('mtable').length, err: e.querySelectorAll('.tex-err').length, w: e.querySelector('math') ? e.querySelector('math').getBoundingClientRect().width : 0 })))
    console.log('   tex:', JSON.stringify(counts))
    check('tex samples render', counts.every((c) => c.ok) && counts[0].mtable === 1 && counts[3].mtable === 1 && counts[5].err === 1, counts)
    await page.screenshot({ path: 'math.png' })
  } catch (e) { console.log('EXC', e.stack); check('no exception', false) }
  check('no console errors', errors.length === 0, errors)
  await browser.close()
  process.exit(fails() ? 1 : 0)
})()
