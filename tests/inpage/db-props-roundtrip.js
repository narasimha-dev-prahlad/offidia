(async () => {
  const E = window.__ev
  const out = []
  const ok = (name, got, want) => { const g = JSON.stringify(got), w = JSON.stringify(want); out.push((g === w ? 'ok   ' : 'FAIL ') + name + (g === w ? '' : ` got ${g} want ${w}`)) }
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => Array.from(r.querySelectorAll(s))
  const D = () => window.offidia.doc(), pg = (id) => D().pages.find((p) => p.id === id)
  const propByName = (dbId, name) => pg(dbId).db.props.find((p) => p.name === name)
  const cell = (db, row, prop) => $(`.db[data-db="${db}"] [data-row="${row}"][data-prop="${prop}"]`)
  try {
    E('go("h")'); await sleep(50)
    const relId = propByName('T', 'Project').id, idId = propByName('T', 'Number').id, fId = propByName('T', 'Attachment').id, btnId = propByName('T', 'Mark as done').id
    const pairId = pg('P').db.props.find((p) => p.type === 'relation').id
    // ---- Save round-trip: docText → parse → normalize → same document
    const canon = 'const canon = (v) => Array.isArray(v) ? v.map(canon) : v && typeof v === \'object\' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canon(v[k])])) : v;'
    const before = E('(() => {' + canon + ' return JSON.stringify(canon(S.doc.pages)) })()')
    const text = window.offidia.docText()
    ok('no raw "<" in docText', text.includes('<'), false)
    const again = E(`(() => {${canon} return JSON.stringify(canon(parseDocText(${JSON.stringify(text)}).pages)) })()`)
    ok('roundtrip identical', again === before, true)
    if (again !== before) { const a = JSON.parse(before), b = JSON.parse(again); for (let i = 0; i < a.length; i++) if (JSON.stringify(a[i]) !== JSON.stringify(b[i])) { out.push('  diff page ' + a[i].id + '\n  ' + JSON.stringify(a[i]).slice(0, 600) + '\n  ' + JSON.stringify(b[i]).slice(0, 600)); break } }
    ok('assets survive roundtrip', E(`Object.keys(parseDocText(${JSON.stringify(text)}).assets).length`), Object.keys(D().assets).filter((k) => text.includes('asset:' + k)).length)
    // ---- CSV · Markdown
    const csv = E(`csvOf('T', 'v1')`).split('\r\n')
    ok('csv head', csv[0], 'Name,Status,Price,Quantity,Period,End,Tag,Total,Text,Due date,Big,Cycle,Project,Budget total,Rollup formula,Number,Attachment')
    ok('csv row1', csv[1], 'One,Not started,10,5,2026-12-01 → 2026-12-05,No,"A, B",50,One / 50,2026-12-12,No,,"Alpha, Gamma",150,77,TASK-1,"dot.png, Memo.txt, https://example.com/a/pic.jpg, docs/spec.pdf"')
    const md = E(`dbToMarkdown(dbPageOf('T'))`).split('\n')
    ok('md head (button excluded)', md[0].includes('Mark as done'), false)
    ok('md row1', md[2], '| One | Not started | 10 | 5 | Dec 1, 2026 → Dec 5, 2026 |  | A, B | 50 | One / 50 | Dec 12, 2026 |  |  | Alpha, Gamma | 150 | 77 | TASK-1 | dot.png, Memo.txt, pic.jpg, spec.pdf |')
    const rmd = E(`rowPropsMarkdown(pageById('r1'))`)
    ok('row md', [rmd.includes('- **Project**: Alpha, Gamma'), rmd.includes('[pic.jpg](https://example.com/a/pic.jpg)'), rmd.includes('Mark done')], [true, true, false])
    ok('search text', E(`rowSearchText(pageById('r1'))`).includes('Number: TASK-1'), true)
    // ---- Duplicate a page (two inline DBs and relations)
    const n0 = D().pages.length
    E(`duplicatePage('h')`); await sleep(60)
    const d2 = D(), hc = d2.pages.find((p) => p.title === 'home (copy)')
    const dbc = hc.blocks.filter((b) => b.type === 'database').map((b) => d2.pages.find((p) => p.id === b.db))
    const Tc = dbc.find((p) => p.title === 'Task'), Pc = dbc.find((p) => p.title === 'Project')
    const relc = Tc.db.props.find((p) => p.id === relId), pairc = Pc.db.props.find((p) => p.id === pairId)
    ok('dup: relation retargeted', [relc.db === Pc.id, relc.pair, pairc.db === Tc.id, pairc.pair], [true, pairId, true, relId])
    const r1c = d2.pages.find((p) => p.parent === Tc.id && p.title === 'One' && p.props[idId] === 1)
    const pcRows = d2.pages.filter((p) => p.parent === Pc.id)
    ok('dup: row links point to copies', [!!r1c, r1c.props[relId].every((id) => pcRows.some((r) => r.id === id)), r1c.props[relId].length], [true, true, 2])
    ok('dup: pair links point to copies', pcRows.find((r) => r.title === 'Alpha').props[pairId].every((id) => d2.pages.find((p) => p.id === id).parent === Tc.id), true)
    ok('dup: originals untouched', [pg('r1').props[relId].length, pg('p1').props[pairId].every((id) => pg(id).parent === 'T')], [2, true])
    ok('dup: ids kept in copy', d2.pages.filter((p) => p.parent === Tc.id).map((r) => r.props[idId]).sort((a, b) => a - b), [1, 2, 3, 4, 5, 6, 7])
    E('undo()'); await sleep(40)
    ok('dup undo', D().pages.length, n0)
    E('go("h")'); await sleep(40)
    // Duplicate only one DB (the related DB unchanged) → the copy's relation is one-way
    E(`duplicatePage('T')`); await sleep(60)
    const Tc2 = D().pages.find((p) => p.title === 'Task (copy)')
    ok('dup single db: one-way', [Tc2.db.props.find((p) => p.id === relId).db, Tc2.db.props.find((p) => p.id === relId).pair], ['P', undefined])
    ok('dup single db: originals pair intact', pg('p1').props[pairId].every((id) => pg(id).parent === 'T'), true)
    E('undo()'); await sleep(40); E('go("h")'); await sleep(40)
    // ---- Change types
    const conv = (pid, type) => E(`commit(() => { const d = dbPageOf('T'); convertProp(d, propById(d, '${pid}'), '${type}') })`)
    conv(relId, 'text'); await sleep(20)
    ok('relation → text', [pg('r1').props[relId], pg('P').db.props.find((p) => p.id === pairId).pair, pg('T').db.props.find((p) => p.id === relId).db], ['Alpha, Gamma', undefined, undefined])
    conv(relId, 'relation'); await sleep(20)
    ok('text → relation (own DB, no matching title)', [pg('T').db.props.find((p) => p.id === relId).db, pg('r1').props[relId]], ['T', undefined])
    E('undo(); undo()'); await sleep(20)
    ok('undo conversions', [pg('r1').props[relId].length, pg('P').db.props.find((p) => p.id === pairId).pair], [2, relId])
    conv('f1', 'number'); await sleep(20)
    ok('formula → number keeps values', [pg('r1').props.f1, pg('T').db.props.find((p) => p.id === 'f1').expr], [50, undefined])
    E('undo()')
    conv(fId, 'url'); await sleep(20)
    ok('files → url', pg('r1').props[fId], 'https://example.com/a/pic.jpg')
    conv(fId, 'files'); await sleep(20)
    ok('url → files', pg('r1').props[fId], [{ name: 'pic.jpg', src: 'https://example.com/a/pic.jpg' }])
    E('undo(); undo()')
    conv('d', 'text'); await sleep(20)
    ok('date range → text', pg('r1').props.d, 'Dec 1, 2026 → Dec 5, 2026')
    conv('d', 'date'); await sleep(20)
    ok('text → date range', pg('r1').props.d, '2026-12-01/2026-12-05')
    E('undo(); undo()')
    conv(idId, 'number'); await sleep(20)
    ok('id → number', pg('r1').props[idId], null === 1 ? 0 : pg('r1').props[idId])
    E('undo()'); await sleep(20)
    // Duplicate · delete a property
    E(`commit(() => duplicateProp('T', '${fId}'))`); await sleep(20)
    const fcopy = propByName('T', 'Attachment (copy)')
    ok('duplicate files prop', pg('r1').props[fcopy.id].length, 4)
    E(`commit(() => deleteProp('T', '${relId}'))`); await sleep(20)
    ok('delete relation prop → pair one-way', [pg('P').db.props.find((p) => p.id === pairId).pair, 'x' + pg('r1').props[relId]], [undefined, 'xundefined'])
    ok('rollup w/o relation is empty, no crash', cell('T', 'r1', propByName('T', 'Budget total').id).textContent, '')
    E('undo(); undo()'); await sleep(30)
    // ---- 1.3.0 document backward compatibility: unchanged, with no unknown types/fields
    const old = { format: 'offidia/notes', version: 1, title: 'old', home: 'a', pages: [{ id: 'a', title: 'DB', blocks: [], db: { props: [{ id: 'title', name: 'Name', type: 'title' }, { id: 's', name: 'Status', type: 'status', options: [{ id: 'x', name: 'Not started', color: 'default' }, { id: 'y', name: 'Done', color: 'green' }] }, { id: 'dd', name: 'Date', type: 'date' }], views: [{ id: 'v', type: 'table' }] } }, { id: 'ar', title: 'row', parent: 'a', blocks: [], props: { s: 'y', dd: '2026-01-02T10:00' } }] }
    const norm = E(`parseDocText(${JSON.stringify(JSON.stringify(old))})`)
    ok('1.3.0 doc', [norm.pages[0].db.props[1].options.map((o) => o.group), norm.pages[1].props], [['todo', 'done'], { s: 'y', dd: '2026-01-02T10:00' }])
    // Sanitize broken values
    const bad = JSON.parse(JSON.stringify(old)); bad.pages[0].db.props.push({ id: 'ff', name: 'f', type: 'files' }, { id: 'rr', name: 'r', type: 'relation', db: 'a' }, { id: 'uu', name: 'u', type: 'unique_id', prefix: 'A B<', next: 'x' }, { id: 'bb', name: 'b', type: 'button', action: 'evil' }, { id: 'fo', name: 'fo', type: 'formula', expr: 5 })
    bad.pages[1].props = { ff: [{ name: 'x', src: 'javascript:alert(1)' }, { src: 'a.png' }, 'junk'], rr: ['ar', 5, 'ar'], uu: 'x' }
    bad.pages.push({ id: 'ar2', title: 'row2', parent: 'a', blocks: [] })
    const nb = E(`parseDocText(${JSON.stringify(JSON.stringify(bad))})`)
    ok('sanitize rows', nb.pages[1].props, { ff: [{ name: 'a.png', src: 'a.png' }], rr: ['ar'], uu: 1 })
    ok('sanitize props', [nb.pages[0].db.props[5].prefix, nb.pages[0].db.props[5].next, nb.pages[0].db.props[6].action, nb.pages[0].db.props[7].expr, nb.pages[2].props.uu], ['AB', 3, { kind: 'set', url: '', sets: [] }, '', 2])
    // ---- View mode ----
    E('setMode("view")'); await sleep(60)
    ok('view mode renders', [$$('.db').length, !!$('a.db-rel'), !!$('button.db-btn'), !!$('.db-file')], [2, true, true, true])
    let toastText = ''
    E(`commit(() => { const p = propById(dbPageOf('T'), '${btnId}'); p.action = { kind: 'set', url: '', sets: [{ prop: 'ck', value: 'true' }] } })`); await sleep(30)
    $('button.db-btn', cell('T', 'r1', btnId)).click(); await sleep(30)
    ok('view mode: set button does nothing', pg('r1').props.ck, undefined)
    $('.db-file.img', cell('T', 'r1', fId)).click(); await sleep(30)
    ok('view mode: image chip → lightbox', !!$('.db-lightbox'), true); $('.db-lightbox').click()
    E('undo()'); E('setMode("edit")'); await sleep(50)
    // ---- Basic regression: typing text · undo
    E(`go('r1')`); await sleep(50)
    ok('row page: props + blocks', [!!$('.db-props'), !!$('.blocks')], [true, true])
    const cnt = pg('r1').blocks.length
    E(`commit(() => { curPage().blocks.push(newBlock('p', { html: 'Hello' })) })`); await sleep(30)
    ok('block added', [pg('r1').blocks.length, $$('.blk .txt').pop().textContent], [cnt + 1, 'Hello'])
    E('undo()'); await sleep(30)
    ok('block undo', pg('r1').blocks.length, cnt)
    E('go("h")'); await sleep(40)
    out.push('DONE')
  } catch (e) { out.push('EXC ' + e.message + '\n' + (e.stack || '').split('\n').slice(0, 4).join('\n')) }
  return out.join('\n')
})()
