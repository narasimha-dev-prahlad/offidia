// The remaining AI agent tools: JSON blocks · block properties · move blocks · turn into a subpage · page settings (unlocking always asks) · comments ·
// trash · duplicate · favorites · page templates · version history · workspace · custom emoji · buttons · synced blocks ·
// databases (button properties · automations · sub-items · row templates · move/duplicate rows · view settings · CSV).
// The provider is intercepted and returns pre-scripted tool calls in turn (no network).
const H = require('./lib/harness'), { ok, eq } = H
const { routeCommandCode } = require('./lib/openai-route')
const KEY = 'sk-test-openai-1234567890abcd'
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')
;(async () => {
  const { page, errs } = await H.open({ kind: 'empty+hook', edit: true, ignore: /ERR_NAME_NOT_RESOLVED|ERR_INTERNET_DISCONNECTED|ERR_FILE_NOT_FOUND|ERR_CONNECTION/ })
  const ev = (s) => page.evaluate((x) => window.__ev(x), s)
  const doc = () => page.evaluate(() => window.offidia.doc())
  const pages = async () => (await doc()).pages
  const pageOf = async (id) => (await pages()).find((p) => p.id === id)
  await page.evaluate((k) => localStorage.setItem('offidia:ai-providers', JSON.stringify({ commandcode: { key: k } })), KEY)
  await page.route('https://img.example.org/**', (route) => route.fulfill({ status: 200, headers: { 'content-type': 'image/png', 'access-control-allow-origin': '*' }, body: PNG }))

  const reqs = []
  let queue = [], seq = 0
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, OPTIONS' }
  await routeCommandCode(page, async (route) => {
    const req = route.request()
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
    reqs.push(JSON.parse(req.postData() || '{}'))
    const r = queue.shift() || { text: 'End' }
    const message = r.calls
      ? { role: 'assistant', content: null, tool_calls: r.calls.map(([name, args]) => ({ id: 'call_' + ++seq, type: 'function', function: { name, arguments: JSON.stringify(args) } })) }
      : { role: 'assistant', content: r.text }
    return route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify({ choices: [{ index: 0, message }] }) })
  })
  const idle = () => page.waitForFunction(() => !document.querySelector('.ai-a.busy'))
  const send = async (text) => { await page.fill('.ai-input', text); await page.press('.ai-input', 'Enter') }
  const results = (s0) => reqs[reqs.length - 1].messages.filter((m) => m.role === 'tool' && Number(m.tool_call_id.slice(5)) > s0).map((m) => JSON.parse(m.content))
  /** Runs the tool calls one step at a time and returns their results. With answer, clicks the button on every approval card that appears */
  const run = async (steps, { text = 'Do it', answer = null } = {}) => {
    const s0 = seq
    queue = [...steps.map((calls) => ({ calls })), { text: 'did.' }]
    await send(text)
    if (answer) {
      for (;;) {
        const which = await Promise.race([page.waitForSelector('.ai-ask').then(() => 'ask'), idle().then(() => 'idle')])
        if (which === 'idle') break
        await page.click(`.ai-ask-b:has-text("${answer}")`)
        await page.waitForFunction(() => !document.querySelector('.ai-ask'))
      }
    }
    await idle()
    return results(s0)
  }
  const one = async (name, args, opt) => (await run([[[name, args]]], opt))[0]

  await page.keyboard.press('Control+j')
  await page.waitForSelector('.ai-panel')

  // ---- 1. Create from JSON blocks ("Allow all in this chat" on the allow card) ----
  const work = await one('create_page', { title: 'Task page', blocks: [
    { type: 'callout', icon: '⚠️', html: 'Important <b>notice</b> text', color: 'yellow_bg' },
    { type: 'toggle', html: 'Folding List', open: true }, { type: 'p', html: 'Toggle inside', indent: 1 },
    { type: 'columns' }, { type: 'column', indent: 1 }, { type: 'p', html: 'Left', indent: 2 }, { type: 'column', indent: 1, w: 2 }, { type: 'p', html: 'Right', indent: 2 },
    { type: 'table', rows: [['Name', 'Value'], ['A', '<span data-color="red">1</span>']], hrow: true },
    { type: 'equation', tex: 'e^{i\\pi}+1=0' },
    { type: 'image', src: 'https://evil.example.net/x.png', caption: 'Hidden Images' },
    { type: 'todo', html: 'To-do One' },
    { type: 'p', html: 'belowMove up removed Title' }, { type: 'p', html: 'attached body text', indent: 1 },
  ] }, { answer: 'Allow all in this chat' })
  ok(work.ok, 'json: page created', work)
  const W = work.page_id
  let wp = await pageOf(W)
  eq('json: block types', wp.blocks.map((b) => b.type), ['callout', 'toggle', 'p', 'columns', 'column', 'p', 'column', 'p', 'table', 'equation', 'p', 'todo', 'p', 'p'])
  ok(wp.blocks[0].icon === '⚠️' && wp.blocks[0].color === 'yellow_bg' && wp.blocks[1].open === true && wp.blocks[6].w === 2 && wp.blocks[8].hrow === true && /data-color="red"/.test(wp.blocks[8].rows[1][1]) && wp.blocks[9].tex === 'e^{i\\pi}+1=0',
    'json: fields kept (icon, color, open, column width, table header and cell color, equation)', wp.blocks.slice(0, 10))
  ok(/<a href="https:\/\/evil\.example\.net\/x\.png">Hidden Images<\/a>/.test(wp.blocks[10].html), 'json: remote image not given by the user becomes a link', wp.blocks[10])
  const bad = await one('insert_blocks', { page_id: W, blocks: [{ type: 'nope' }] })
  ok(bad.ok === false && /unknown block type/.test(bad.error), 'json: unknown type rejected', bad)

  // ---- 2. Read: blocks not fully visible in Markdown carry data ----
  const read = await one('read_page', { page_id: W })
  const rb = (i) => read.blocks[i]
  ok(rb(0).data && rb(0).data.icon === '⚠️' && rb(3).data && rb(8).data.rows && !rb(11).data && rb(11).md === '- [ ] To-do One', 'read: data on callout / columns / table, not on a plain to-do', read.blocks.slice(0, 12))

  // ---- 3. update_blocks: check · color · type · indent (children too) ----
  const ids = wp.blocks.map((b) => b.id)
  const r3 = await one('update_blocks', { page_id: W, changes: [
    { block_id: ids[11], set: { checked: true } },
    { block_id: ids[0], set: { color: null, icon: '💡' } },
    { block_id: ids[1], set: { type: 'h2', toggle: true } },
    { block_id: ids[12], set: { indent: 1 } },
  ] })
  wp = await pageOf(W)
  const B = (id) => wp.blocks.find((b) => b.id === id)
  ok(r3.ok && B(ids[11]).checked === true && !B(ids[0]).color && B(ids[0]).icon === '💡' && B(ids[1]).type === 'h2' && B(ids[1]).toggle === true && B(ids[1]).html === 'Folding List', 'update_blocks: check, remove color, icon, turn into toggle heading', [B(ids[0]), B(ids[1]), B(ids[11])])
  ok(B(ids[12]).indent === 1 && B(ids[13]).indent === 2, 'update_blocks: indent moves the children along', [B(ids[12]), B(ids[13])])
  await one('update_blocks', { page_id: W, changes: [{ block_id: ids[12], set: { indent: 0 } }] })

  // ---- 4. Insert inside · move blocks (to another page: comments too) ----
  await one('insert_blocks', { page_id: W, after_block_id: ids[1], position: 'inside', markdown: '- at the start Child' })
  wp = await pageOf(W)
  ok(wp.blocks[2].type === 'bullet' && wp.blocks[2].indent === 1 && wp.blocks[3].html === 'Toggle inside', 'insert inside: first child of the toggle heading', wp.blocks.slice(1, 4))
  const cm = await one('add_comment', { page_id: W, block_id: ids[8], text: 'Table OK needed' })
  ok(cm.ok && cm.thread_id, 'comment on a block', cm)
  const mv = await one('move_blocks', { page_id: W, block_ids: [ids[8]], to_page_id: 'p-demo', position: 'start' })
  const demo = await pageOf('p-demo'), wp4 = await pageOf(W)
  ok(mv.ok && demo.blocks[0].id === ids[8] && !wp4.blocks.some((b) => b.id === ids[8]), 'move_blocks: table moved to the start of another page', mv)
  ok((demo.comments || []).some((t) => t.id === cm.thread_id) && !(wp4.comments || []).some((t) => t.id === cm.thread_id), 'move_blocks: its comment thread moved too')

  // ---- 5. Comments: page · part of the text (quote) · reply · resolve · delete ----
  const c1 = await one('add_comment', { page_id: W, text: 'Page Total Comment' })
  const c2 = await one('add_comment', { page_id: W, block_id: ids[0], quote: 'notice', text: 'word here' })
  wp = await pageOf(W)
  ok(c1.ok && c2.ok && new RegExp(`<span data-comment="${c2.thread_id}">Guide</span>`).test(wp.blocks[0].html), 'comments: inline comment wraps the quoted text', wp.blocks[0].html)
  await one('add_comment', { page_id: W, thread_id: c2.thread_id, text: 'Replyis' })
  await one('update_comment', { page_id: W, thread_id: c1.thread_id, action: 'resolve' })
  const rc = await one('read_page', { page_id: W })
  const th = (id) => rc.comments.find((t) => t.id === id)
  ok(th(c2.thread_id).kind === 'inline' && th(c2.thread_id).quote === 'Guide' && th(c2.thread_id).comments.length === 2 && th(c1.thread_id).resolved === true, 'comments: read_page lists threads with replies and resolved state', rc.comments)
  await one('update_comment', { page_id: W, thread_id: c2.thread_id, action: 'delete' })
  wp = await pageOf(W)
  ok(!/data-comment/.test(wp.blocks[0].html) && !wp.comments.some((t) => t.id === c2.thread_id), 'comments: deleting the thread removes its mark', wp.blocks[0].html)

  // ---- 6. Turn a block into a subpage ----
  const tp = await one('turn_into_page', { page_id: W, block_ids: [wp.blocks.find((b) => b.html === 'belowMove up removed Title').id] })
  const sub = await pageOf(tp.new_page_ids[0])
  wp = await pageOf(W)
  ok(sub && sub.title === 'belowMove up removed Title' && sub.parent === W && sub.blocks[0].html === 'attached body text' && !sub.blocks[0].indent && wp.blocks.some((b) => b.type === 'page' && b.page === sub.id), 'turn_into_page: title, body and link block', { sub, last: wp.blocks.slice(-2) })

  // ---- 7. Page settings · unlocking asks even when edits are auto-allowed ----
  await one('update_page', { page_id: W, cover: 'preset:ocean', font: 'serif', full_width: true, small_text: true, locked: true })
  wp = await pageOf(W)
  ok(wp.cover === 'preset:ocean' && wp.font === 'serif' && wp.fullWidth && wp.smallText && wp.locked, 'update_page: cover, font, width, small text, lock', wp)
  const lockedEdit = await one('insert_blocks', { page_id: W, markdown: 'Locked on the page write' })
  ok(lockedEdit.ok === false && /locked/.test(lockedEdit.error), 'locked page refuses edits', lockedEdit)
  const s7 = seq
  queue = [{ calls: [['update_page', { page_id: W, locked: false }]] }, { text: 'Unlocked.' }]
  await send('Lock Unlock it')
  await page.waitForSelector('.ai-ask')
  ok(/Unlock page/.test(await page.locator('.ai-ask').textContent()), 'unlock asks even with edits allowed for the chat')
  await page.click('.ai-ask-b:has-text("Allow")')
  await idle()
  ok(results(s7)[0].ok && !(await pageOf(W)).locked, 'unlock: allowed and unlocked')
  const rl = await one('read_page', { page_id: W })
  ok(rl.cover === 'preset:ocean' && rl.font === 'serif' && rl.full_width === true, 'read_page shows page settings', rl)

  // ---- 8. Trash: delete → list → restore; permanent delete always asks ----
  await one('delete_page', { page_id: sub.id })
  const lt = await one('list_trash', {})
  ok(lt.entries.some((e) => e.page_id === sub.id), 'trash: deleted page listed', lt)
  const rs = await one('restore_from_trash', { ids: [sub.id] })
  ok(rs.ok && (await pageOf(sub.id)) && (await pageOf(sub.id)).parent === W, 'trash: restored to where it was', rs)
  await one('delete_page', { page_id: sub.id })
  const pd = await one('delete_permanently', { ids: [sub.id] }, { answer: 'Allow' })
  ok(pd.ok && !(await doc()).trash, 'trash: permanently deleted after asking', pd)

  // ---- 9. Duplicate · favorites · workspace ----
  const dup = await one('duplicate_page', { page_id: W })
  ok(dup.ok && dup.title === 'Task page (Copy)' && (await pageOf(dup.page_id)).blocks.length === (await pageOf(W)).blocks.length, 'duplicate_page', dup)
  await one('set_favorite', { page_ids: [W, 'p-demo'], favorite: true })
  const fo = await one('set_favorite', { page_ids: ['p-demo'], favorite: true, order: true })
  eq('favorites: added and reordered', fo.favorites.map((f) => f.id), ['p-demo', W])
  const uw = await one('update_workspace', { name: 'AI Note', home_page_id: 'p-demo', trash_days: 7 })
  const d9 = await doc()
  ok(uw.ok && d9.title === 'AI Note' && d9.home === 'p-demo' && d9.trashDays === 7, 'workspace: name, start page, trash days', uw)
  const gw = await one('get_workspace', {})
  ok(gw.name === 'AI Note' && gw.start_page.id === 'p-demo' && gw.favorites.length === 2, 'get_workspace', gw)

  // ---- 10. Page templates ----
  const lt10 = await one('list_templates', {})
  ok(lt10.templates.some((t) => t.id === 'builtin:meeting' && t.builtin), 'templates: built-ins listed', lt10)
  const ut = await one('use_template', { template_id: 'builtin:meeting', parent_id: W, title: 'Weekly meeting' })
  const meet = await pageOf(ut.page_id)
  ok(ut.ok && meet.title === 'Weekly meeting' && meet.parent === W && meet.blocks.some((b) => b.type === 'h2'), 'templates: new page from a built-in template', ut)
  const sv = await one('manage_templates', { action: 'save_page', page_id: ut.page_id, name: 'My meeting template' })
  await one('manage_templates', { action: 'rename', template_id: sv.template_id, name: 'Meeting template' })
  ok((await doc()).templates.length === 1 && (await doc()).templates[0].name === 'Meeting template', 'templates: saved and renamed')
  await one('manage_templates', { action: 'delete', template_id: sv.template_id })
  ok(!(await doc()).templates, 'templates: deleted')

  // ---- 11. Version history: save → edit → restore (asks) ----
  const vs = await one('manage_versions', { page_id: 'p-demo', action: 'save' })
  ok(vs.ok && vs.version_id, 'versions: saved', vs)
  await one('insert_blocks', { page_id: 'p-demo', markdown: 'Paragraph to undo', position: 'start' })
  const lv = await one('list_versions', { page_id: 'p-demo' })
  ok(lv.versions.some((v) => v.version_id === vs.version_id), 'versions: listed', lv)
  const rv = await one('manage_versions', { page_id: 'p-demo', action: 'restore', version_id: vs.version_id }, { answer: 'Allow' })
  ok(rv.ok && !(await pageOf('p-demo')).blocks.some((b) => b.html === 'Paragraph to undo'), 'versions: restored after asking', rv)

  // ---- 12. Custom emoji (a link the user gave) ----
  const em = await one('manage_custom_emoji', { action: 'add', name: 'logo', image: 'https://img.example.org/logo.png' }, { text: 'Make an Emoji from these Images https://img.example.org/logo.png' })
  ok(em.ok && em.emojis.includes('logo') && (await doc()).emojis[0].src === 'https://img.example.org/logo.png', 'custom emoji added from a link the user gave', em)
  const em2 = await one('manage_custom_emoji', { action: 'add', name: 'evil', image: 'https://evil.example.net/a.png' })
  ok(em2.ok === false, 'custom emoji: other links refused', em2)

  // ---- 13. Press a button block · synced blocks · unsync ----
  const ib = await one('insert_blocks', { page_id: W, position: 'end', blocks: [
    { type: 'button', label: 'To-do Add', actions: [{ type: 'insert', where: 'below', blocks: [{ type: 'todo', html: 'ButtonThis inserted To-do' }] }, { type: 'url', url: 'https://example.com' }] },
    { type: 'synced' }, { type: 'p', html: 'Text that changes together', indent: 1 },
  ] })
  wp = await pageOf(W)
  const btn = wp.blocks.find((b) => b.type === 'button'), syn = wp.blocks.find((b) => b.type === 'synced')
  ok(ib.ok && btn && syn && syn.orig, 'button and synced blocks inserted', ib)
  const pb = await one('press_button', { page_id: W, block_id: btn.id })
  wp = await pageOf(W)
  const bi = wp.blocks.findIndex((b) => b.id === btn.id)
  ok(pb.ok && wp.blocks[bi + 1].type === 'todo' && wp.blocks[bi + 1].html === 'ButtonThis inserted To-do' && pb.not_run.length === 1, 'press_button: insert step ran, link step reported', pb)
  await one('insert_blocks', { page_id: 'p-demo', position: 'end', blocks: [{ type: 'synced', sync: syn.sync }] })
  let dm = await pageOf('p-demo')
  const copy = dm.blocks.find((b) => b.type === 'synced')
  const ci = dm.blocks.indexOf(copy)
  ok(copy && !copy.orig && dm.blocks[ci + 1] && dm.blocks[ci + 1].html === 'Text that changes together', 'synced copy shows the original content', dm.blocks.slice(ci))
  await one('unsync_block', { page_id: 'p-demo', block_id: copy.id })
  dm = await pageOf('p-demo')
  ok(!dm.blocks.some((b) => b.type === 'synced') && dm.blocks.some((b) => b.html === 'Text that changes together' && !b.indent), 'unsync: copy became normal blocks', dm.blocks.slice(-2))

  // ---- 14. Databases: button properties · automations · sub-items · row templates · handling rows · view settings · CSV ----
  const cd = await one('create_database', { title: 'Work item', parent_id: W, properties: [
    { name: 'Status', type: 'status' }, { name: 'DoneDay', type: 'date' }, { name: 'Score', type: 'number' },
    { name: 'Finish', type: 'button', button_label: 'Done', button_action: { kind: 'set', sets: [{ property: 'Status', value: 'Done' }] } },
  ], rows: [{ title: 'First' }, { title: 'Second' }, { title: 'Third' }] })
  const D = cd.database_id, rows0 = cd.row_ids
  let dbp = await pageOf(D)
  const prop = (n) => dbp.db.props.find((p) => p.name === n)
  ok(prop('Finish').label === 'Done' && prop('Finish').action.kind === 'set' && prop('Finish').action.sets[0].prop === prop('Status').id, 'button property created with its action', prop('Finish'))
  const au = await one('update_database_automations', { database_id: D, add: [{ name: 'DoneDay record', trigger: { type: 'edit', property: 'Status', to: 'Done' }, actions: [{ property: 'DoneDay', now: true }] }] })
  dbp = await pageOf(D)
  ok(au.ok && dbp.db.automations.length === 1 && dbp.db.automations[0].trigger.to === prop('Status').options.find((o) => o.name === 'Done').id, 'automation added (names → ids)', dbp.db.automations)
  await one('update_database_rows', { database_id: D, rows: [{ row_id: rows0[0], values: { Status: 'Done' } }] })
  ok(/^\d{4}-\d{2}-\d{2}/.test(str((await pageOf(rows0[0])).props[prop('Done date').id])), 'automation ran when the status changed')
  await one('press_button', { database_id: D, row_id: rows0[1], property: 'Finish' })
  const r1 = await pageOf(rows0[1])
  ok(r1.props[prop('Status').id] === prop('Status').options.find((o) => o.name === 'Done').id && r1.props[prop('Done date').id], 'press_button on a row: set step ran (and the automation)', r1.props)
  await one('update_database_features', { database_id: D, subitems: { enabled: true } })
  dbp = await pageOf(D)
  ok(dbp.db.subitems && prop('Parent item') && prop('Sub-items'), 'sub-items turned on with a relation pair', dbp.db.subitems)
  await one('update_database_rows', { database_id: D, rows: [{ row_id: rows0[2], values: { 'Parent item': [rows0[0]] } }] })
  ok((await pageOf(rows0[0])).props[prop('Sub-items').id].includes(rows0[2]), 'sub-item parent set; children side updated')
  const mt = await one('manage_row_templates', { database_id: D, action: 'create', title: 'Bug', values: { Score: 5 }, default: true, markdown: '## How to reproduce' })
  const ad = await run([
    [['add_database_rows', { database_id: D, rows: [{ title: 'Built-in templates Row' }] }]],
    [['add_database_rows', { database_id: D, template: 'none', position: 'start', rows: [{ title: 'Templates None' }] }]],
  ])
  const withTpl = await pageOf(ad[0].row_ids[0]), noTpl = await pageOf(ad[1].row_ids[0])
  ok(mt.ok && withTpl.props[prop('Score').id] === 5 && withTpl.blocks[0].type === 'h2' && noTpl.props[prop('Score').id] === undefined, 'row template: default applied, "none" skips it', { withTpl, noTpl })
  ok((await pages()).filter((p) => p.parent === D && !p.tpl)[0].id === ad[1].row_ids[0], 'add rows at the start')
  await one('database_row_actions', { database_id: D, action: 'move', row_ids: [rows0[0]], position: 'end' })
  let order = (await pages()).filter((p) => p.parent === D && !p.tpl).map((p) => p.id)
  ok(order[order.length - 1] === rows0[0], 'row move to the end', order)
  const du = await one('database_row_actions', { database_id: D, action: 'duplicate', row_ids: [rows0[1]] })
  ok(du.ok && du.new_row_ids.length === 1 && (await pageOf(du.new_row_ids[0])).title === 'Second', 'row duplicate', du)
  await one('database_row_actions', { database_id: D, action: 'apply_template', row_ids: [ad[1].row_ids[0]], template: 'Bug' })
  ok((await pageOf(ad[1].row_ids[0])).props[prop('Score').id] === 5, 'apply template to an existing row')
  const vw = await one('update_database_views', { database_id: D,
    update: [{ view: dbp.db.views[0].id, settings: { calc: { Score: 'sum' }, order: ['Score', 'Status'], widths: { Status: 180 } } }],
    add: [{ name: 'Chart', type: 'chart', settings: { chart: { kind: 'bar', x: 'Status', y: 'count' } } }],
    duplicate: [dbp.db.views[0].id] })
  dbp = await pageOf(D)
  const v0 = dbp.db.views[0]
  ok(vw.ok && v0.calc[prop('Score').id] === 'sum' && v0.order[0] === prop('Score').id && v0.widths[prop('Status').id] === 180, 'view settings: calc, column order, width', v0)
  ok(dbp.db.views.length === 3 && dbp.db.views[1].name.endsWith('(Copy)') && dbp.db.views[2].type === 'chart' && dbp.db.views[2].chart.x === prop('Status').id, 'view duplicated and chart view added', dbp.db.views.map((v) => [v.name, v.type]))
  await one('update_database_views', { database_id: D, order: ['Chart'] })
  ok((await pageOf(D)).db.views[0].name === 'Chart', 'view order changed')
  const rd = await one('read_page', { page_id: D })
  const rv0 = rd.views.find((v) => v.id === v0.id)
  ok(rv0.settings.calc.Score === 'sum' && rd.row_templates[0].title === 'Bug' && rd.row_templates[0].default && rd.automations[0].trigger.to === 'Done' && rd.subitems.parent_property === 'Parent item'
    && rd.properties.find((p) => p.name === 'Finish').button_action.sets[0].value === 'Done', 'read_page shows settings, templates, automations, sub-items and button actions by name', { v: rv0, t: rd.row_templates, a: rd.automations })
  const csv = await one('import_csv', { database_id: D, csv: 'Name,Score,Memo\nCSV One,1,A\nCSV Two,2,B' })
  dbp = await pageOf(D)
  ok(csv.ok && csv.imported === 2 && prop('Memo') && (await pages()).some((p) => p.parent === D && p.title === 'CSV Two' && p.props[prop('Score').id] === 2), 'import_csv: rows added, missing property created', csv)

  await page.screenshot({ path: H.tmp('shot-agent-more.png') })
  ok(reqs.length > 0 && reqs.map((r) => r._api).every((a) => a === 'responses'), 'OpenAI requests go through the Responses API', [...new Set(reqs.map((r) => r._api))])
  ok(!errs.length, 'no console errors', errs.slice(0, 5))
  await H.closeAll(); process.exit(H.fails() ? 1 : 0)
})()
function str(v) { return typeof v === 'string' ? v : '' }
