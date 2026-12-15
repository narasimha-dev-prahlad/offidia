// Markdown converter unit check: literal symbols, symbols in code, paste round-trip (a block per line)
const { open } = require('./lib/core-env')
;(async () => {
  const { page, ok, ev, done } = await open()
  const rt = (html, join) => ev(`(() => { const md = blocksToMarkdown([{ id: 'a', type: 'p', html: ${JSON.stringify(html)} }]); const out = mdToBlocks(md, { join: ${!!join} }); return JSON.stringify({ md, out: out.map((b) => b.type + ':' + b.html) }) })()`).then(JSON.parse)
  const cases = [
    'plain text', 'snake_case_name and a*b', '2 * 3 * 4 = 24', 'a *b* c', 'x **y** z', 'costs $5 and $10', 'math $a$ literal', 'tick ` alone', 'two `ticks` here',
    '<code>C:\\dir\\</code> path', '<code>a*b*c</code> and <b>bold*star</b>', '<code>x</code>\\ back', 'back\\slash', 'a\\*b', '[link](x) text', '[[wiki]]', '~~not strike~~', 'a &lt; b &gt; c &amp; d',
    '&lt;u&gt;not tag&lt;/u&gt;', '# not heading', '#hashtag', '- not list', '+ plus', '1. not number', '1) paren', '&gt; not quote', '[ ] not todo', '[x] not todo', '--- ', '---', '```', '$$ x', '![img](u)',
    '<i>it</i> and <s>st</s> and <a href="https://x.invalid/a_b_c">l_i_n_k</a>', '<span data-tex="a_1*b">a_1*b</span> eq', 'Korean *asterisks* mixed', 'line<br>break *x*',
  ]
  for (const join of [false, true]) for (const c of cases) {
    const r = await rt(c, join)
    if (!join && c.includes('<br>')) continue // paste creates blocks per line
    const want = 'p:' + c.replace(/\s+$/, '')
    ok(r.out.length === 1 && r.out[0] === want, `${join ? 'file' : 'paste'} roundtrip: ${c}`, r)
  }
  // Ordinary text is left untouched
  for (const c of ['plain text', 'snake_case_name and a*b', '2 * 3 * 4 = 24', 'costs $5 and $10', '#hashtag', 'a &lt; b']) {
    const r = await rt(c, false)
    ok(!r.md.includes('\\'), 'no needless escape: ' + c, r.md)
  }
  // [ ] notation in list items
  const l = await ev(`JSON.stringify(mdToBlocks(blocksToMarkdown([{ id: 'a', type: 'bullet', html: '[x] Bullet' }, { id: 'b', type: 'number', html: '[ ] Number' }, { id: 'c', type: 'todo', html: 'To-do', checked: true }])).map((b) => b.type + ':' + b.html + ':' + !!b.checked))`).then(JSON.parse)
  ok(l.join('|') === 'bullet:[x] Bullet:false|number:[ ] Number:false|todo:To-do:true', 'list items starting with [ ]', l)
  // Import side: existing syntax unchanged
  const imp = (md) => ev(`JSON.stringify(mdToBlocks(${JSON.stringify(md)}, { join: true }).map((b) => b.type + ':' + (b.html ?? b.text)))`).then(JSON.parse)
  ok((await imp('`C:\\dir\\` and `x`'))[0] === 'p:<code>C:\\dir\\</code> and <code>x</code>', 'code span ending in backslash', await imp('`C:\\dir\\` and `x`'))
  ok((await imp('\\\\`code`'))[0] === 'p:\\<code>code</code>', 'escaped backslash then code', await imp('\\\\`code`'))
  ok((await imp('``a ` b`` c'))[0] === 'p:<code>a ` b</code> c', 'double backtick code', await imp('``a ` b`` c'))
  ok((await imp('a\r\n\r\n- b\r\n- c\r\n\r\n```js\r\nx\r\n```\r\n')).join('|') === 'p:a|bullet:b|bullet:c|code:x', 'CRLF markdown', await imp('a\r\n\r\n- b\r\n- c\r\n\r\n```js\r\nx\r\n```\r\n'))
  await done()
})()
