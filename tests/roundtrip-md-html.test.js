// Export → import round-trip: what each block keeps and loses (md / html)
const { open } = require('./lib/core-env')
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
const DOC = [
  { id: 'h1', type: 'h1', html: 'Heading 1' }, { id: 'h2', type: 'h2', html: 'Title <i>2</i>' }, { id: 'h3', type: 'h3', html: 'Heading 3' },
  { id: 'th', type: 'h2', html: 'Toggle Title', toggle: true, open: true }, { id: 'thk', type: 'p', html: 'Toggle Title Child', indent: 1 },
  { id: 'x1', type: 'p', html: '<b>Bold</b> <i>Italic</i> <s>Cancel</s> <u>Underline</u> <code>Code</code> <mark>Highlight</mark> <a href="https://x.invalid">Link</a> <span data-color="red">Red</span> <span data-tex="x^2">x^2</span>' },
  { id: 'x2', type: 'p', html: 'Date <time data-date="2026-03-01">2026year, March 1</time> mention <a href="#p/p2" data-page="p2">Two</a> line<br>break a*b_c [x] 1 &lt; 2 $5', color: 'blue' },
  { id: 'b1', type: 'bullet', html: 'Bullet' }, { id: 'b2', type: 'bullet', html: 'Inside', indent: 1 }, { id: 'n1', type: 'number', html: 'Number' }, { id: 'n2', type: 'number', html: 'Number Two' },
  { id: 't1', type: 'todo', html: 'To-do' }, { id: 't2', type: 'todo', html: 'Work done', checked: true },
  { id: 'tg', type: 'toggle', html: 'Toggle', open: true }, { id: 'tgk', type: 'p', html: 'Toggle inside', indent: 1 },
  { id: 'q', type: 'quote', html: 'Quote<br>Second line' },
  { id: 'co', type: 'callout', html: 'Callout <b>Text</b>', icon: '🔥', color: 'red_bg' }, { id: 'cok', type: 'p', html: 'Callout Child', indent: 1 }, { id: 'qk', type: 'quote', html: 'Quote Parent' }, { id: 'qkk', type: 'bullet', html: 'Quote Child', indent: 1 }, { id: 'esc', type: 'p', html: '# Not Title *star* _under_ `backtick` [square brackets](x) $a$ ~~tilde~~ 1. 2 \\ End' }, { id: 'esc2', type: 'p', html: '- Not List' }, { id: 'esc3', type: 'p', html: '1. Not number &lt;b&gt;Not Tags&lt;/b&gt;' },
  { id: 'cd', type: 'code', text: 'let a = 1\n  if (a) {}\n', lang: 'javascript', caption: 'Code <b>Caption</b>', wrap: true },
  { id: 'dv', type: 'divider' },
  { id: 'eq', type: 'equation', tex: '\\frac{1}{2}' },
  { id: 'tb', type: 'table', hrow: true, hcol: true, rows: [['A', 'B'], ['<b>x</b>', 'y | z'], ['Line<br>break', '']] },
  { id: 'tb2', type: 'table', rows: [['Head None', '2'], ['3', '4']] },
  { id: 'cs', type: 'columns' }, { id: 'c1', type: 'column', indent: 1 }, { id: 'k1', type: 'p', html: 'Left', indent: 2 }, { id: 'c2', type: 'column', indent: 1 }, { id: 'k2', type: 'p', html: 'Right', indent: 2 },
  { id: 'im', type: 'image', src: 'https://x.invalid/a.png', caption: 'Image <b>Caption</b>', width: 50, align: 'right' },
  { id: 'im2', type: 'image', src: 'asset:a1', caption: '', width: 40, align: 'center' },
  { id: 'bm', type: 'bookmark', url: 'https://x.invalid', title: 'Bookmark', desc: 'Description', caption: 'Book Caption' },
  { id: 'vd', type: 'video', src: 'https://x.invalid/v.mp4', name: '', caption: '' },
  { id: 'em', type: 'embed', url: 'https://x.invalid/embed', caption: '' },
  { id: 'fl', type: 'file', src: 'https://x.invalid/f.pdf', name: 'f.pdf', caption: '' },
  { id: 'mm', type: 'code', lang: 'mermaid', text: 'graph TD\nA-->B' },
  { id: 'tc', type: 'toc' }, { id: 'bc', type: 'breadcrumb' },
  { id: 'pg', type: 'page', page: 'p2' },
  { id: 'bt', type: 'button', label: 'Button', icon: '', actions: [] },
  { id: 's1', type: 'synced', sync: 'g1', orig: true }, { id: 'sk', type: 'p', html: 'Sync text', indent: 1 },
  { id: 'last', type: 'p', html: 'End', indent: 0 },
]
;(async () => {
  const { page, ok, load, blocks, ev, done } = await open()
  for (const fmt of ['md', 'html']) {
    await load(DOC, [{ id: 'p2', title: 'Two', icon: '', parent: null, blocks: [] }], { assets: { a1: PNG } })
    const src = await blocks()
    const res = await page.evaluate(async (fmt) => {
      // Close only the result window (the progress window's buttons are Preview · Collapse · Cancel — do not press)
      if (!window.__clk) window.__clk = setInterval(() => { const m = [...document.querySelectorAll('.modal-back .modal')].find((x) => !x.querySelector('.x-bar')); const bs = m ? m.querySelectorAll('button') : []; if (bs.length) bs[bs.length - 1].click() }, 40)
      const fs = window.offidia.exportFiles({ format: fmt, scope: 'page' })
      const dec = (d) => (typeof d === 'string' ? d : new TextDecoder().decode(d))
      const main = fs.find((f) => /\.(md|html)$/.test(f.name))
      const text = dec(main.data)
      const files = fs.map((f) => new File([f.data], f.name.split('/').pop()))
      const before = new Set(window.offidia.doc().pages.map((p) => p.id))
      const one = await window.offidia.importFiles([new File([main.data], main.name)])
      const pg = window.offidia.doc().pages.filter((p) => !before.has(p.id))
      // CRLF input
      const before2 = new Set(window.offidia.doc().pages.map((p) => p.id))
      await window.offidia.importFiles([new File([text.replace(/\n/g, '\r\n')], 'crlf-' + main.name)])
      const pg2 = window.offidia.doc().pages.filter((p) => !before2.has(p.id))
      return { names: fs.map((f) => f.name), text, cr: text.includes('\r'), one, pages: pg, crlf: pg2 }
    }, fmt)
    const out = res.pages[0] ? res.pages[0].blocks : []
    ok(!res.cr, fmt + ': exported text has no CR')
    const strip = (bl) => JSON.stringify(bl.map((b) => { const { id, ...r } = b; return r }))
    ok(res.crlf[0] && strip(res.crlf[0].blocks) === strip(out), fmt + ': CRLF input imports the same as LF', res.crlf[0] && res.crlf[0].blocks.length)
    const S = (id) => src.find((b) => b.id === id), O = (pred) => out.find(pred), at = (pred) => out.findIndex(pred)
    const same = (id, pred, keys) => { const a = S(id), b = O(pred) || {}; return keys.every((k) => JSON.stringify(a[k]) === JSON.stringify(b[k])) }
    for (const id of ['esc', 'esc2', 'esc3', 'x1']) if (fmt === 'md' && id === 'x1') ok(O((b) => /<u>Underline<\/u>/.test(b.html || '') && /<mark>Highlight<\/mark>/.test(b.html || '')), 'md: underline · highlight kept'); else ok(same(id, (b) => b.html === S(id).html, ['type', 'html']), fmt + ': literal marks survive (' + id + ')', S(id).html)
    ok(same('tb', (b) => b.type === 'table' && b.hrow, fmt === 'html' ? ['rows', 'hrow', 'hcol'] : ['rows', 'hrow']), fmt + ': table')
    ok(same('tb2', (b) => b.type === 'table' && !b.hrow, ['rows']), fmt + ': headerless table')
    ok(same('eq', (b) => b.type === 'equation', ['tex']), fmt + ': equation')
    ok(same('mm', (b) => b.type === 'code' && b.lang === 'mermaid', ['text', 'lang']), fmt + ': mermaid code')
    ok(same('cd', (b) => b.type === 'code' && b.lang === 'javascript', fmt === 'html' ? ['text', 'lang', 'caption', 'wrap'] : ['text', 'lang']), fmt + ': code' + (fmt === 'html' ? ' + caption + wrap' : ''), O((b) => b.type === 'code'))
    { const i = at((b) => b.type === 'callout'); ok(i >= 0 && out[i].html === S('co').html && out[i].icon === '🔥' && out[i + 1].html === 'Callout Child' && out[i + 1].indent === 1, fmt + ': callout + child', out.slice(i, i + 2)) }
    { const i = at((b) => b.html === 'Quote Parent'); ok(i >= 0 && out[i].type === 'quote' && out[i + 1].type === 'bullet' && out[i + 1].indent === 1, fmt + ': quote + child', out.slice(i, i + 2)) }
    ok(O((b) => b.type === 'quote' && b.html === 'Quote<br>Second line'), fmt + ': quote line break')
    ok(O((b) => b.type === 'todo' && b.checked && b.html === 'Work done'), fmt + ': todo checked')
    if (fmt === 'html') {
      ok(same('th', (b) => b.html === 'Toggle Title', ['type', 'toggle', 'open']), 'html: toggle heading')
      ok(O((b) => /<time data-date="2026-03-01">/.test(b.html || '') && b.color === 'blue'), 'html: date chip + block color')
      { const i = at((b) => b.type === 'columns'); ok(i >= 0 && out.slice(i, i + 5).map((b) => b.type + (b.indent || 0)).join() === 'columns0,column1,p2,column1,p2', 'html: columns', out.slice(i, i + 5)) }
      ok(same('im', (b) => b.type === 'image' && b.width === 50, ['src', 'caption', 'width', 'align']), 'html: image caption · width · align')
      ok(O((b) => b.type === 'toc') && O((b) => b.type === 'breadcrumb'), 'html: toc · breadcrumb')
      ok(same('vd', (b) => b.type === 'video', ['src']), 'html: video by URL')
      ok(O((b) => b.type === 'toggle' && b.open) && O((b) => b.type === 'callout' && b.color === 'red_bg'), 'html: toggle · callout color')
    }
  }
  await done()
})()
