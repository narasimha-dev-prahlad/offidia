// AI agent database tools: create (inline) · read · add/edit/delete rows · add/convert/delete properties · views · move pages.
// The provider is intercepted and returns pre-scripted tool calls in turn (no network).
const H = require('./lib/harness'), { ok, eq } = H
const { routeOpenAI } = require('./lib/openai-route')
const KEY = 'sk-test-openai-1234567890abcd'
;(async () => {
  const { page, errs } = await H.open({ kind: 'empty+hook', edit: true, ignore: /ERR_NAME_NOT_RESOLVED|ERR_INTERNET_DISCONNECTED|ERR_FILE_NOT_FOUND|ai-rollback-test/ })
  const ev = (s) => page.evaluate((x) => window.__ev(x), s)
  const pages = () => page.evaluate(() => window.offidia.doc().pages)
  const pageOf = async (id) => (await pages()).find((p) => p.id === id)
  await page.evaluate((k) => localStorage.setItem('offidia:ai-providers', JSON.stringify({ openai: { key: k } })), KEY)

  const reqs = []
  let queue = [], seq = 0
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, OPTIONS' }
  await routeOpenAI(page, async (route) => {
    const req = route.request()
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
    reqs.push(JSON.parse(req.postData() || '{}'))
    const r = queue.shift() || { text: '끝' }
    const message = r.calls
      ? { role: 'assistant', content: null, tool_calls: r.calls.map(([name, args]) => ({ id: 'call_' + ++seq, type: 'function', function: { name, arguments: JSON.stringify(args) } })) }
      : { role: 'assistant', content: r.text }
    return route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify({ choices: [{ index: 0, message }] }) })
  })
  const idle = () => page.waitForFunction(() => !document.querySelector('.ai-a.busy'))
  const send = async (text) => { await page.fill('.ai-input', text); await page.press('.ai-input', 'Enter') }
  /** Runs the tool calls one step at a time to the end, then returns their results */
  const run = async (steps, text = '해 줘') => {
    const s0 = seq // picks only the results of the call ids just created (call_<s0+1>…) (in long conversations earlier records are cut)
    queue = [...steps.map((calls) => ({ calls })), { text: '했습니다.' }]
    await send(text)
    await idle()
    const last = reqs[reqs.length - 1]
    return last.messages.filter((m) => m.role === 'tool' && Number(m.tool_call_id.slice(5)) > s0).map((m) => JSON.parse(m.content))
  }
  const rowsOf = async (dbId) => (await pages()).filter((p) => p.parent === dbId)

  await page.keyboard.press('Control+j')
  await page.waitForSelector('.ai-panel')
  ok((await page.evaluate(() => 0)) === 0, 'panel open')
  await page.click('.ai-perm-btn')
  await page.click('.menu.ai-perm-menu .item:has-text("Ask before editing")')

  // ---- 1. Create: inline DB · properties · view · first rows (allow card) ----
  queue = [{ calls: [['create_database', {
    title: 'Tasks', parent_id: 'p-start', inline: true, icon: '✅',
    properties: [
      { name: 'Status', type: 'status' },
      { name: '우선순위', type: 'select', options: ['높음', { name: '중간', color: 'yellow' }, '낮음'] },
      { name: 'Due', type: 'date' }, { name: 'Owner', type: 'text' }, { name: '점수', type: 'number' },
      { name: 'Done', type: 'checkbox' }, { name: 'Tags', type: 'multi_select' },
      { name: '두배', type: 'formula', expression: 'prop("점수") * 2' },
    ],
    views: [{ name: 'Total', type: 'table' }, { name: 'Board', type: 'board', group_by: 'Status' }],
    rows: [
      { title: '기획', values: { Status: 'In progress', 우선순위: '높음', Due: '2026-12-20', 점수: 3, Tags: ['A', 'B'], Owner: '김' } },
      { title: 'Programming', values: { Status: 'Not started', 우선순위: '긴급', Done: true, 점수: '4' } },
    ] }]] }, { text: '만들었습니다.' }]
  await send('Task Databases를 만들어 줘')
  await page.waitForSelector('.ai-ask')
  const card = await page.locator('.ai-ask').textContent()
  await page.screenshot({ path: H.tmp('shot-agent-db-ask.png') })
  ok(/Create database/.test(card) && /Task/.test(card) && /우선순위 \(Select: 높음, 중간, 낮음\)/.test(card) && /두배 \(Equation/.test(card) && /기획/.test(card) && /긴급/.test(card), 'create: card lists properties, views and rows', card.slice(0, 300))
  await page.click('.ai-ask-b:has-text("Allow all in this chat")')
  await idle()
  const all1 = await pages()
  const db = all1.find((p) => p.db && p.title === 'Task')
  ok(db && db.parent === 'p-start' && db.icon === '✅', 'create: database page under the parent', db && { parent: db.parent, icon: db.icon })
  const start = all1.find((p) => p.id === 'p-start')
  ok(start.blocks[start.blocks.length - 1].type === 'database' && start.blocks[start.blocks.length - 1].db === db.id, 'create: inline block at the end of the parent page')
  eq('create: properties', db.db.props.map((p) => [p.name, p.type]), [['Name', 'title'], ['Status', 'status'], ['우선순위', 'select'], ['Due', 'date'], ['Owner', 'text'], ['점수', 'number'], ['Done', 'checkbox'], ['Tags', 'multi_select'], ['두배', 'formula']])
  const P = (name) => db.db.props.find((p) => p.name === name)
  eq('create: status gets default statuses', P('Status').options.map((o) => [o.name, o.group]), [['Not started', 'todo'], ['In progress', 'doing'], ['Done', 'done']])
  eq('create: select options (new value adds an option)', P('우선순위').options.map((o) => o.name), ['높음', '중간', '낮음', '긴급'])
  eq('create: option color kept', P('우선순위').options[1].color, 'yellow')
  eq('create: views', db.db.views.map((v) => [v.name, v.type, v.group ? db.db.props.find((p) => p.id === v.group).name : '']), [['Total', 'table', ''], ['Board', 'board', 'Status']])
  const rows1 = await rowsOf(db.id)
  eq('create: rows in order', rows1.map((r) => r.title), ['기획', 'Programming'])
  const val = (r, name) => r.props[P(name).id]
  const optName = (name, id) => (P(name).options.find((o) => o.id === id) || {}).name
  ok(optName('Status', val(rows1[0], 'Status')) === 'In progress' && val(rows1[0], 'Due') === '2026-12-20' && val(rows1[0], '점수') === 3 && val(rows1[0], 'Tags').length === 2 && val(rows1[1], 'Done') === true && val(rows1[1], '점수') === 4,
    'create: typed values stored like the app does', rows1.map((r) => r.props))
  const made = (await (async () => { const last = reqs[reqs.length - 1]; return JSON.parse(last.messages.filter((m) => m.role === 'tool').pop().content) })())
  ok(made.ok && made.database_id === db.id && made.row_ids.length === 2, 'create: result has database and row ids', made)
  ok(/Databases 만듦 · “Task” · 행 2개/.test(await page.locator('.ai-a:last-child .ai-step').last().textContent()), 'create: step summary')
  ok(await page.evaluate((id) => !!document.querySelector(`.db[data-db="${id}"]`), db.id), 'create: inline database rendered on the page')

  // ---- 2. Read: properties · views · row values (by name) ----
  const [read] = await run([[['read_page', { page_id: db.id }]]])
  eq('read: rows with readable values', read.rows.map((r) => [r.title, r.values]), [
    ['기획', { Status: 'In progress', 우선순위: '높음', Due: '2026-12-20', Owner: '김', 점수: 3, Tags: ['A', 'B'], 두배: '6' }],
    ['Programming', { Status: 'Not started', 우선순위: '긴급', 점수: 4, Done: true, 두배: '8' }]])
  ok(read.properties.find((p) => p.name === 'Status').options.some((o) => o.name === 'Done' && o.group === 'done') && read.properties.find((p) => p.name === '두배').expression === 'prop("점수") * 2', 'read: properties with options, groups and formula', read.properties)
  ok(read.views.find((v) => v.name === 'Board').group_by === 'Status' && read.row_count === 2, 'read: views and row count', read.views)
  const [rowRead] = await run([[['read_page', { page_id: rows1[0].id }]]])
  ok(rowRead.kind === 'row' && rowRead.database_id === db.id && rowRead.values.우선순위 === '높음', 'read: a row page shows its values', rowRead)

  // ---- 3. Edit rows: a bad value fails without asking · a good value changes ----
  const r3 = await run([
    [['update_database_rows', { database_id: db.id, rows: [{ row_id: rows1[1].id, values: { Status: '없는 Status' } }] }]],
    [['update_database_rows', { database_id: db.id, rows: [{ row_id: rows1[1].id, title: 'Programming하기', values: { Status: 'Done', 점수: '5', Due: '2026-12-01/2026-12-05', Done: null } }] }]],
  ])
  ok(r3[0].ok === false && /not a status/.test(r3[0].error), 'update rows: unknown status rejected with the reason', r3[0])
  const dev = await pageOf(rows1[1].id)
  ok(dev.title === 'Programming하기' && optName('Status', val(dev, 'Status')) === 'Done' && val(dev, '점수') === 5 && val(dev, 'Due') === '2026-12-01/2026-12-05' && val(dev, 'Done') === undefined, 'update rows: title and values changed, null clears', dev.props)

  // ---- 4. Properties: add (two-way relation · ID) · rename · change type · option list · format · delete ----
  const r4 = await run([[['update_database_properties', { database_id: db.id,
    add: [{ name: '관련', type: 'relation', relation_database_id: 'self', two_way: true }, { name: '번호', type: 'unique_id', prefix: 'T' }],
    update: [{ property: 'Owner', name: 'Owner자', type: 'select', options: ['김', '이'] }, { property: '우선순위', options: ['높음', '낮음', '긴급'] }, { property: '점수', number_format: 'comma' }],
    delete: ['Done'] }]]])
  ok(r4[0].ok, 'properties: changed', r4[0])
  const db4 = await pageOf(db.id), P4 = (n) => db4.db.props.find((p) => p.name === n)
  eq('properties: names after', db4.db.props.map((p) => p.name), ['Name', 'Status', '우선순위', 'Due', 'Owner자', '점수', 'Tags', '두배', '관련', '번호', '관련 (역방향)'])
  ok(P4('관련').pair === P4('관련 (역방향)').id && P4('관련 (역방향)').db === db.id, 'properties: two-way relation adds the reverse property')
  const rows4 = await rowsOf(db.id)
  eq('properties: unique ids numbered', rows4.map((r) => r.props[P4('번호').id]), [1, 2])
  eq('properties: text → select keeps the value as an option', P4('Owner자').options.find((o) => o.id === rows4[0].props[P4('Owner자').id]).name, '김')
  eq('properties: options list replaced (unused one removed)', P4('우선순위').options.map((o) => o.name), ['높음', '낮음', '긴급'])
  ok(P4('점수').format === 'comma' && !P4('Done') && !rows4.some((r) => P('Done').id in r.props), 'properties: format set, deleted property and its values gone')

  // ---- 5. Add rows: relation by title · matched both ways · body ----
  const r5 = await run([[['add_database_rows', { database_id: db.id, rows: [{ title: '테스트', values: { 관련: ['Programming하기'], Tags: 'B, C' }, markdown: '## 메모\n\n- OK' }] }]]])
  const added = await pageOf(r5[0].row_ids[0])
  const dev5 = await pageOf(rows1[1].id)
  ok(added.props[P4('관련').id][0] === rows1[1].id && dev5.props[P4('관련 (역방향)').id].includes(added.id), 'add rows: relation by title, reverse side updated', { a: added.props, d: dev5.props })
  ok(added.props[P4('번호').id] === 3 && added.blocks.map((b) => b.type).join() === 'h2,bullet', 'add rows: next id number, Markdown body', added)
  const tags5 = (await pageOf(db.id)).db.props.find((p) => p.name === 'Tags')
  eq('add rows: multi_select from a comma list (new option made)', added.props[tags5.id].map((id) => (tags5.options.find((o) => o.id === id) || {}).name), ['B', 'C'])

  // ---- 6. Views: add (calendar) · filter · sort · hide · delete ----
  const r6 = await run([[['update_database_views', { database_id: db.id,
    add: [{ name: '달력', type: 'calendar', date_property: 'Due' }],
    update: [{ view: 'Total', filters: [{ property: 'Status', operator: 'is', value: 'done' }, { group: 'or', filters: [{ property: '점수', operator: 'ge', value: 5 }, { property: '우선순위', operator: 'is', value: '높음' }] }], sorts: [{ property: '점수', direction: 'desc' }], hidden_properties: ['Tags'] }],
    delete: ['Board'] }]]])
  ok(r6[0].ok, 'views: changed', r6[0])
  const db6 = await pageOf(db.id), P6 = (n) => db6.db.props.find((p) => p.name === n), v6 = (n) => db6.db.views.find((v) => v.name === n)
  eq('views: list', db6.db.views.map((v) => [v.name, v.type]), [['Total', 'table'], ['달력', 'calendar']])
  ok(v6('달력').date === P6('Due').id, 'views: calendar uses the date property')
  const f = v6('Total').filters
  ok(f[0].prop === P6('Status').id && f[0].op === 'is' && f[0].value === 'g:done' && f[1].group === 'or' && f[1].items[1].value === P6('우선순위').options.find((o) => o.name === '높음').id, 'views: filters (status group, nested or-group with option ids)', f)
  ok(v6('Total').sorts[0].prop === P6('점수').id && v6('Total').sorts[0].desc && v6('Total').hidden[0] === P6('Tags').id, 'views: sort and hidden property')
  const [rv] = await run([[['read_page', { page_id: db.id }]]])
  eq('views: read back by names', rv.views[0].filters[1], { group: 'or', filters: [{ property: '점수', operator: 'ge', value: 5 }, { property: '우선순위', operator: 'is', value: '높음' }] })

  // ---- 7. Delete row → trash · one undo ----
  const r7 = await run([[['delete_database_rows', { database_id: db.id, row_ids: [rows1[0].id] }]]])
  ok(r7[0].ok && r7[0].deleted === 1 && !(await pageOf(rows1[0].id)) && await ev(`isTrashed(${JSON.stringify(rows1[0].id)})`), 'delete rows: moved to the trash')
  await page.evaluate(() => document.querySelector('.page-title').focus())
  await page.keyboard.press('Control+z')
  ok(!!(await pageOf(rows1[0].id)), 'delete rows: one undo brings it back')

  // ---- 8. Locked DB: structure cannot change, rows can ----
  await ev(`pageById(${JSON.stringify(db.id)}).locked = true`)
  const r8 = await run([
    [['update_database_views', { database_id: db.id, delete: ['달력'] }]],
    [['update_database_rows', { database_id: db.id, rows: [{ row_id: rows1[1].id, values: { 점수: 7 } }] }]],
  ])
  ok(r8[0].ok === false && /locked/.test(r8[0].error) && r8[1].ok, 'locked database: structure refused, rows still editable', r8)
  await ev(`pageById(${JSON.stringify(db.id)}).locked = false`)

  // ---- 9. A failure midway rolls back (no half-changed document left behind) ----
  await ev('window.__renameProp = renameProp; renameProp = () => { throw new Error("ai-rollback-test") }')
  const before9 = JSON.stringify((await pageOf(db.id)).db.props)
  const rev9 = await page.evaluate(() => window.offidia.status().rev)
  const r9 = await run([[['update_database_properties', { database_id: db.id, add: [{ name: 'Add될뻔', type: 'text' }], update: [{ property: 'Due', name: '기한' }] }]]])
  await ev('renameProp = window.__renameProp')
  ok(r9[0].ok === false && /ai-rollback-test/.test(r9[0].error), 'rollback: failure reported to the model', r9[0])
  eq('rollback: properties untouched', JSON.stringify((await pageOf(db.id)).db.props), before9)
  ok(await page.evaluate((r) => window.offidia.status().rev >= r, rev9), 'rollback: app still consistent')

  // ---- 10. Move page: under another page · into a database (becomes a row) · to the top ----
  const r10 = await run([
    [['move_page', { page_id: 'p-start', parent_id: 'p-demo' }]],
    [['move_page', { page_id: 'p-demo', parent_id: 'p-start' }]],
  ])
  ok(r10[0].ok === false && /inside itself/.test(r10[0].error), 'move: cannot move into its own sub-page', r10[0])
  ok(r10[1].ok && (await pageOf('p-demo')).parent === 'p-start', 'move: page moved under another page', r10[1])
  const kids = (await pages()).filter((p) => p.parent === 'p-start').map((p) => p.id)
  ok(kids[kids.length - 1] === 'p-demo', 'move: placed last among the new siblings', kids)
  const r10b = await run([[['move_page', { page_id: 'p-demo', parent_id: db.id }]]])
  const asRow = await pageOf('p-demo')
  ok(r10b[0].ok && r10b[0].kind === 'row' && asRow.parent === db.id && asRow.props && asRow.props[P4('번호').id] === 4, 'move: into a database it becomes a row (with the next ID number)', { r: r10b[0], props: asRow.props })
  const r10c = await run([[['move_page', { page_id: 'p-demo', parent_id: 'root', position: 'first' }]]])
  ok(r10c[0].ok && (await pageOf('p-demo')).parent === null && (await pages()).filter((p) => !p.parent)[0].id === 'p-demo', 'move: back to the top level, first', r10c[0])

  await page.screenshot({ path: H.tmp('shot-agent-db.png') })
  ok(reqs.length > 0 && reqs.map((r) => r._api).every((a) => a === 'responses'), 'OpenAI requests go through the Responses API', [...new Set(reqs.map((r) => r._api))])
  ok(!errs.length, 'no console errors', errs.slice(0, 5))
  await H.closeAll(); process.exit(H.fails() ? 1 : 0)
})()
