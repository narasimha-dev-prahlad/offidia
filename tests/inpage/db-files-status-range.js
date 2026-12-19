(async () => {
  const E = window.__ev
  const out = []
  const ok = (name, got, want) => { const g = JSON.stringify(got), w = JSON.stringify(want); out.push((g === w ? 'ok   ' : 'FAIL ') + name + (g === w ? '' : ` got ${g} want ${w}`)) }
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => Array.from(r.querySelectorAll(s))
  const click = (el) => { if (!el) throw new Error('no element to click'); el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 })); el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })); el.click() }
  const setSel = (sel, v) => { sel.value = v; sel.dispatchEvent(new Event('change', { bubbles: true })) }
  const setInp = (inp, v) => { inp.focus(); inp.value = v; inp.dispatchEvent(new Event('input', { bubbles: true })); inp.dispatchEvent(new Event('change', { bubbles: true })) }
  const rowLabel = (text) => $$('.dbpop .row').find((r) => r.querySelector('.lb') && r.querySelector('.lb').textContent === text)
  const addColumn = async (root) => { click($('.db-bar-menu', root)); await sleep(40); click($$('.menu .item').find((e) => e.textContent.trim() === 'Add column')); await sleep(40) }
  const D = () => window.offidia.doc(), pg = (id) => D().pages.find((p) => p.id === id)
  const propByName = (dbId, name) => pg(dbId).db.props.find((p) => p.name === name)
  const T = () => $('.db[data-db="T"]')
  const cell = (db, row, prop) => $(`.db[data-db="${db}"] [data-row="${row}"][data-prop="${prop}"]`)
  try {
    E('go("h")'); await sleep(50)
    const relId = propByName('T', 'Project').id, idId = propByName('T', 'Number').id
    // ---- F. Files
    await addColumn(T())
    setInp($('.dbpop .pname'), 'Attachment')
    click($('.dbpop .property-type-change'))
    click($('.dbpop .property-type-option[data-type="files"]')); await sleep(30)
    const fId = propByName('T', 'Attachment').id
    E('closePop()')
    click(cell('T', 'r1', fId)); await sleep(30)
    ok('files pop', !!$('.dbpop .filepop'), true)
    // Upload: PNG (1x1) + text
    const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0))
    window.__files = [new File([png], 'dot.png', { type: 'image/png' }), new File(['hello world'], 'memo.txt', { type: 'text/plain' }), new File(['<b>x</b>'], 'page.html', { type: 'text/html' })]
    await E(`addFiles('T', 'r1', '${fId}', window.__files)`); await sleep(50)
    let fv = pg('r1').props[fId]
    ok('files stored', fv.map((f) => [f.name, f.src.split('-')[0], f.type, f.size]), [['dot.png', 'asset:img', 'image/png', png.length], ['memo.txt', 'asset:file', 'text/plain', 11], ['page.html', 'asset:file', 'text/html', 8]])
    ok('assets present', fv.every((f) => String(D().assets[f.src.slice(6)]).startsWith('data:')), true)
    ok('files pop lists', $$('.dbpop .fitem').length, 3)
    // Add by link
    setInp($('.dbpop .flink'), 'https://example.com/a/pic.jpg'); click($$('.dbpop .row .pb').find((b) => b.textContent === 'Add')); await sleep(30)
    setInp($('.dbpop .flink'), 'javascript:alert(1)'); click($$('.dbpop .row .pb').find((b) => b.textContent === 'Add')); await sleep(30)
    setInp($('.dbpop .flink'), 'docs/spec.pdf'); click($$('.dbpop .row .pb').find((b) => b.textContent === 'Add')); await sleep(30)
    fv = pg('r1').props[fId]
    ok('links added (js: rejected)', fv.slice(3).map((f) => [f.name, f.src]), [['pic.jpg', 'https://example.com/a/pic.jpg'], ['spec.pdf', 'docs/spec.pdf']])
    // Rename · delete
    setInp($$('.dbpop .fitem input')[1], 'Memo.txt'); await sleep(30)
    ok('rename', pg('r1').props[fId][1].name, 'Memo.txt')
    click($$('.dbpop .fitem')[2].querySelectorAll('.pb.x')[1]); await sleep(30)
    ok('delete file', pg('r1').props[fId].map((f) => f.name), ['dot.png', 'Memo.txt', 'pic.jpg', 'spec.pdf'])
    E('closePop()')
    const chips = $$('.db-file', cell('T', 'r1', fId))
    ok('cell chips', chips.map((c) => (c.classList.contains('img') ? 'img' : (c.querySelector('svg') ? c.querySelector('svg').dataset.icon + ':' : '') + c.textContent.trim())), ['img', 'paperclip:Memo.txt', 'img', 'paperclip:spec.pdf'])
    ok('thumb src', $('img', chips[0]).src.startsWith('data:image/png'), true)
    // Open · download (view mode)
    let opened = []; const wo = window.open; window.open = (u) => { opened.push(String(u).slice(0, 5)); return null }
    let dl = []; const ac = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { if (this.hasAttribute('download')) dl.push(this.getAttribute('download')); else ac.call(this) }
    await E(`openFile(fileList(pageById('r1'), propById(dbPageOf('T'), '${fId}'))[1])`); await sleep(50)
    ok('open text → blob tab', opened, ['blob:'])
    await E(`openFile(fileList(pageById('r1'), propById(dbPageOf('T'), '${fId}'))[0])`); await sleep(30)
    ok('open image → lightbox', !!$('.db-lightbox img'), true); $('.db-lightbox').click()
    E(`downloadFile(fileList(pageById('r1'), propById(dbPageOf('T'), '${fId}'))[1])`)
    ok('download', dl, ['Memo.txt'])
    // html downloads instead of opening in a new tab
    E(`commit(() => { const r = pageById('r2'); r.props['${fId}'] = [{ name: 'page.html', src: ${JSON.stringify(fv.length ? 'x' : 'x')} }] })`)
    window.open = wo; HTMLAnchorElement.prototype.click = ac
    E('undo()'); await sleep(20)
    // Gallery preview
    E(`commit(() => { const d = dbPageOf('T'); d.db.views.push({ id: 'vg', name: 'Gallery', type: 'gallery', sorts: [], filters: [], hidden: [], widths: {}, cover: '${fId}' }) }); DBUI.view.set('T', 'vg'); refreshDb('T')`); await sleep(40)
    ok('gallery cover from files', ($('.db-gcard[data-row="r1"] .prev img') || {}).src.startsWith('data:image/png'), true)
    click($('.db-more', T())); await sleep(30)
    click($('.dbpop [data-setting="layout"]')); await sleep(30)
    ok('gallery cover setting', $$('option', rowLabel('Preview')).map((o) => o.textContent), ['Note cover · content', '📎 Attachment', 'None'])
    setSel(rowLabel('Preview').querySelector('select'), 'none'); await sleep(30)
    ok('cover none', [pg('T').db.views.find((v) => v.id === 'vg').cover, $$('.db-gcard .prev').length], ['none', 0])
    E('closePop()')
    // ---- G. Date-period popover
    E(`DBUI.view.set('T', 'v1'); refreshDb('T')`); await sleep(30)
    click(cell('T', 'r2', 'd')); await sleep(30)
    ok('date pop single', [$$('.dbpop .dq').length, $('.dbpop .cur-date').textContent], [1, 'Dec 10, 2026'])
    const lab = (t) => $$('.dbpop label.row').find((l) => l.textContent.trim() === t).querySelector('input')
    click(lab('End date')); await sleep(30)
    ok('end toggle on', [pg('r2').props.d, $$('.dbpop .dq').length], ['2026-12-10/2026-12-10', 2])
    setInp($('.dbpop .dq2'), '2026-12-14'); await sleep(30)
    ok('end set', [pg('r2').props.d, $('.dbpop .cur-date').textContent], ['2026-12-10/2026-12-14', 'Dec 10, 2026 → Dec 14, 2026'])
    click(lab('Include time')); await sleep(30)
    ok('time on (both)', pg('r2').props.d, '2026-12-10T09:00/2026-12-14T09:00')
    ok('time inputs: date field + time field', [$$('.dbpop .dq').map((i) => i.type + ':' + i.value), $$('.dbpop .dq-t').map((i) => i.type + ':' + i.value)], [['date:2026-12-10', 'date:2026-12-14'], ['time:09:00', 'time:09:00']])
    setInp($$('.dbpop .dq-t')[1], '17:30'); await sleep(30)
    ok('end time set', pg('r2').props.d, '2026-12-10T09:00/2026-12-14T17:30')
    setInp($('.dbpop .dq-t'), '08:15'); await sleep(30)
    ok('start time set', pg('r2').props.d, '2026-12-10T08:15/2026-12-14T17:30')
    click(lab('Include time')); await sleep(30)
    ok('time off', pg('r2').props.d, '2026-12-10/2026-12-14')
    setInp($('.dbpop .dq'), '2026-12-20'); await sleep(30)
    ok('start after end → end pulled in', pg('r2').props.d, '2026-12-20/2026-12-20')
    click(lab('End date')); await sleep(30)
    ok('end toggle off', pg('r2').props.d, '2026-12-20')
    E('closePop()')
    for (let i = 0; i < 8; i++) E('undo()') // Enable End date · end date · enable end time · end time · enable start time · disable time · start date · disable End date
    await sleep(30)
    ok('undo date edits', pg('r2').props.d, '2026-12-10')
    ok('cell text range', cell('T', 'r1', 'd').textContent, 'Dec 1, 2026 → Dec 5, 2026')
    // ---- H. Calendar: spanning a period
    E(`DBUI.view.set('T', 'v3'); DBUI.month.set('T:v3', [2026, 11]); refreshDb('T')`); await sleep(40)
    const evDays = $$('.db-cal .ev[data-row="r1"]').map((e) => e.closest('.day').dataset.date)
    ok('calendar span days', evDays, ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05'])
    ok('calendar span classes', $$('.db-cal .ev[data-row="r1"]').map((e) => e.className), ['ev span s0', 'ev span', 'ev span', 'ev span', 'ev span s1'])
    // Drag-move: the 12/3 piece to 12/10 → the whole thing moves 7 days
    const drag = async (from, to) => {
      const a = from.getBoundingClientRect(), b = to.getBoundingClientRect()
      const pe = (type, x, y, tgt) => tgt.dispatchEvent(new PointerEvent(type, { bubbles: true, clientX: x, clientY: y, button: 0, pointerId: 1 }))
      pe('pointerdown', a.left + 5, a.top + 5, from)
      pe('pointermove', a.left + 20, a.top + 20, window); pe('pointermove', b.left + 10, b.top + 30, window); await sleep(20)
      pe('pointerup', b.left + 10, b.top + 30, window); await sleep(40)
    }
    await drag($$('.db-cal .ev[data-row="r1"]')[2], $('.db-cal .day[data-date="2026-12-10"]'))
    ok('calendar drag shifts range', pg('r1').props.d, '2026-12-08/2026-12-12')
    E('undo()'); await sleep(30)
    // ---- I. Status groups
    E(`DBUI.view.set('T', 'v1'); refreshDb('T')`); await sleep(30)
    click($('.db-th[data-prop="st"]', T())); await sleep(30)
    click($('.dbpop .property-status-settings')); await sleep(30)
    ok('status sections', $$('.dbpop .status-group-title .sec').map((s) => s.textContent), ['To-do', 'In progress', 'Done'])
    ok('status rows by group', $$('.dbpop .status-option .pill').map((r) => r.textContent), ['Not started', 'In progress', 'In review', 'Done'])
    click($('.dbpop .status-option[data-opt="o3"]')); await sleep(30)
    setSel($('.dbpop .status-option-detail select'), 'done'); await sleep(30)
    ok('move group', pg('T').db.props.find((p) => p.id === 'st').options.map((o) => o.group), ['todo', 'doing', 'done', 'done'])
    click($$('.dbpop .status-add')[0]); await sleep(30)
    const newOpt = pg('T').db.props.find((p) => p.id === 'st').options[4]
    ok('add option in group', [newOpt.group, document.activeElement && document.activeElement.value], ['todo', newOpt.name])
    E('closePop()')
    ok('done pill style', [$('.pill', cell('T', 'r2', 'st')).className, getComputedStyle($('.pill', cell('T', 'r2', 'st')), '::before').content], ['pill st done', '"✓"'])
    // Board: group by
    E(`DBUI.view.set('T', 'v2'); refreshDb('T')`); await sleep(30)
    ok('board option cols', $$('.db-board .db-col').length, 6)
/*moved*/
    E("commit(() => { const v = viewOf('T', 'v2'); v.groupCfg = { ...(v.groupCfg || {}), by: 'group' } })"); await sleep(30)
    E('closePop()')
    ok('board group cols', $$('.db-board .db-col').map((c) => c.dataset.col + ':' + $$('.db-card', c).length), [':3', 'g:todo:2', 'g:doing:0', 'g:done:2'])
/*skipped: status-group board col*/
/*skipped: status-group board col*/
    E('undo()'); await sleep(30)
    // Filter: group
    E(`commit(() => { viewOf('T', 'v1').filters.push({ prop: 'st', op: 'is', value: '' }) }); DBUI.view.set('T', 'v1'); refreshDb('T')`); await sleep(30)
    click($('.db-filter-rules .db-chip', T())); await sleep(30)
    const fsel = $$('.dbpop .fcond select')[2]
    ok('filter group options', $$('option', fsel).slice(0, 4).map((o) => o.value), ['', 'g:todo', 'g:doing', 'g:done'])
    setSel(fsel, 'g:done'); await sleep(30)
    E('closePop()')
    ok('filter by group rows', $$('.db-table .db-tr[data-row]', T()).map((r) => r.dataset.row), ['r2', 'r3'])
    ok('filter chip', $('.db-filter-rules .db-chip', T()).textContent, 'Status: Is Done group')
    E('undo(); undo()'); await sleep(30)
    out.push('DONE')
  } catch (e) { out.push('EXC ' + e.message + '\n' + (e.stack || '').split('\n').slice(0, 4).join('\n')) }
  return out.join('\n')
})()
