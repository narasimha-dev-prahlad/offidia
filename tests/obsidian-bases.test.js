// Obsidian bases (.base) → offidia databases.
// Checks: YAML and expression reading, bases selecting the same notes become one database (rows = selected notes, removed from their original folders, empty folders gone),
// views of the main base (column order · hidden columns · sorts · groups · view filters), other bases, embeds, and ```base blocks become linked views (that base's filters: selection · tags · folders),
// property types (types.json · inferred from values · grouped as select), bases that own no notes (time-based · this) do not move notes, and
// if all selected notes are in the database, a linked view (this → the inserted note's name); otherwise a copy-row database (source links · modified time → last-edited filter),
// page dates = file modified times, unreadable bases show a warning, rendering on screen, one Undo.
const H = require('./lib/harness'), { ok, eq } = H
const b64 = (s) => Buffer.from(s).toString('base64')
const task = (status, due, pri, done, tags, body = '') => `---\nstatus: ${status}\ndue: ${due}\npriority: ${pri}\ndone: ${done}\ntags: [${tags.join(', ')}]\n---\n${body}\n`
const TASKS_BASE = `# To-do All
filters:
  and:
    - file.inFolder("Tasks")
properties:
  note.status:
    displayName: Status
views:
  - type: table
    name: All
    order:
      - file.name
      - status
      - due
      - priority
    sort:
      - property: due
        direction: ASC
    columnSize:
      note.status: 140
  - type: table
    name: Board
    groupBy:
      property: note.status
      direction: DESC
  - type: cards
    name: Open
    filters:
      and:
        - 'status != "done"'
        - due < today()
`
const VAULT = {
  'BV/.obsidian/app.json': b64('{}'),
  'BV/.obsidian/types.json': b64(JSON.stringify({ types: { due: 'date', priority: 'number', done: 'checkbox' } })),
  'BV/Tasks/Write report.md': b64(task('doing', '2026-12-01', 2, false, ['work'], 'Report body #urgent see [[Home]]')),
  'BV/Tasks/Fix bug.md': b64(task('todo', '2026-12-20', 1, false, ['work', 'dev'])),
  'BV/Tasks/Archive/Old task.md': b64(task('done', '2026-11-01', 3, true, ['work'])),
  'BV/People/Ann.md': b64('---\nrole: dev\nage: 30\nmanager: "[[Bob]]"\n---\nAnn body'),
  'BV/People/Bob.md': b64('---\nrole: pm\nage: 40\n---\nBob body\n\n```base\nfilters: manager == this\n```\n'),
  'BV/Ideas.md': b64('Just an idea about [[Home]]'),
  'BV/Tasks.base': b64(TASKS_BASE),
  'BV/Bases/Active.base': b64('filters:\n  and:\n    - file.inFolder("Tasks")\n    - status == "doing"\nviews:\n  - type: table\n    name: Doing\n'),
  'BV/Bases/Archive.base': b64("filters: file.inFolder('Tasks/Archive')\nviews:\n  - type: list\n    name: Archived\n"),
  'BV/Bases/Work.base': b64('filters:\n  or:\n    - file.hasTag("dev")\nviews:\n  - type: table\n    name: Dev work\n'),
  'BV/Bases/People.base': b64('filters:\n  and:\n    - file.inFolder("People")\nviews:\n  - type: table\n    name: Everyone\n    order: [file.name, role, age]\n'),
  'BV/Recent.base': b64('filters:\n  and:\n    - file.mtime > now() - "1 week"\nviews:\n  - type: table\n    name: Recent\n'),
  'BV/Bad.base': b64('filters: status == \nviews:\n  - type: table\n'),
  'BV/Home.md': b64('# Home\nTop\n\n![[Tasks.base#Open]]\n\n```base\nfilters: \'role == "dev"\'\nviews:\n  - type: table\n    name: Devs\n```\n\nBacklinks:\n\n```base\nfilters: file.hasLink(this.file)\nviews:\n  - type: list\n    name: Links here\n```\n'),
}

;(async () => {
  const T = await H.open({ kind: 'empty+hook', edit: true })
  const { page } = T
  const ev = (s) => page.evaluate((x) => window.__ev(x), s)
  const doc = () => page.evaluate(() => window.offidia.doc())

  // ---- Reading: YAML · expressions ----
  const y = await ev(`obsYaml(${JSON.stringify(TASKS_BASE)})`)
  eq('yaml: nested maps · lists · quoted strings · comments', [y.filters.and, y.properties['note.status'].displayName, y.views.length, y.views[0].order, y.views[0].sort, y.views[1].groupBy, y.views[2].filters.and],
    [['file.inFolder("Tasks")'], 'Status', 3, ['file.name', 'status', 'due', 'priority'], [{ property: 'due', direction: 'ASC' }], { property: 'note.status', direction: 'DESC' }, ['status != "done"', 'due < today()']])
  eq('yaml: flow lists · maps, block text, scalars', await ev(`obsYaml("a: [1, 'x, y', \\"q\\"]\\nb: {k: v, n: 2}\\nc: |\\n  line1\\n  line2\\nd: true\\ne: ~\\nf: 2026-01-02\\n- bad")`),
    { a: [1, 'x, y', 'q'], b: { k: 'v', n: 2 }, c: 'line1\nline2', d: true, e: null, f: '2026-01-02' })
  const evalOn = (expr, props, extra = '') => ev(`(() => { const me = { name: 'A.md', basename: 'A', path: 'P/Q/A.md', folder: 'P/Q', ext: 'md', props: ${JSON.stringify(props)}, tags: ['proj/alpha', 'x'], links: ['home'] ${extra} }
    return obsEval(obsParse(${JSON.stringify(expr)}), { me, self: { ...me, basename: 'Home', props: { owner: 'kim' } }, base: { formulas: { twice: 'n * 2' } } }) })()`)
  eq('expr: comparisons · logic · methods · file functions · this · formula', await Promise.all([
    evalOn('status == "done" && n >= 3', { status: 'done', n: 3 }),
    evalOn('!(status == "done") || list.contains("b")', { status: 'x', list: ['a', 'b'] }),
    evalOn('file.inFolder("P") && file.hasTag("proj") && !file.hasTag("pro")', {}),
    evalOn('file.hasLink(this.file) && owner == this.owner', { owner: 'kim' }),
    evalOn('formula.twice > 5 && date(due) < date("2027-01-01") && due + "1 day" > date("2026-12-31")', { n: 3, due: '2026-12-31' }),
    evalOn('related.contains("B") && name.lower().startsWith("ab")', { related: ['[[B|bee]]'], name: 'ABC' }),
    evalOn('boss == this && file.mtime > now() - "1 week" && file.ctime < now()', { boss: '[[Home]]' }, ', mtime: Date.now() - 864e5'),
  ]), [true, true, true, true, true, true, true])
  eq('zip: entries carry their modified time (DOS time, 2-second steps)', await ev(`(async () => { const t0 = Date.now(), b = await zipBuild([{ name: 'a.md', data: 'x' }]), en = zipRead(new Uint8Array(await b.arrayBuffer()))[0]
    return Math.abs(en.mtime - t0) <= 4000 })()`), true)
  eq('expr: file times unknown (no file) cannot be used', await ev('(() => { try { obsEval(obsParse("file.mtime > now()"), { me: { props: {} } }); return "no" } catch (e) { return e.obs ? "unsupported" : String(e) } })()'), 'unsupported')

  // ---- Import ----
  await page.evaluate(() => { window.__closer = setInterval(() => { const b = [...document.querySelectorAll('.modal .acts button')].find((x) => x.textContent === 'OK'); if (b) b.click() }, 50) })
  const n0 = (await doc()).pages.length
  // File modified times: Home · Ideas are two days ago, the rest 2026-01-01
  const OLD = '2026-01-01T09:00:00.000Z', RECENT = await page.evaluate(() => new Date(Date.now() - 2 * 864e5).toISOString())
  const r = await page.evaluate(async ([vault, old, recent]) => {
    const files = Object.entries(vault).map(([path, data]) => {
      const f = new File([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], path.split('/').pop(), { lastModified: Date.parse(/\/(Home|Ideas)\.md$/.test(path) ? recent : old) })
      Object.defineProperty(f, 'webkitRelativePath', { value: path })
      return f
    })
    return window.offidia.importFiles(files)
  }, [VAULT, OLD, RECENT])
  eq('import: counts (two databases of moved notes + two of copies; rows are not pages)', r && [r.databases, r.rows, r.pages, r.obsidian], [4, 9, 8, true])
  const sk = (r && r.skipped) || []
  ok(sk.some((s) => /Bad\.base — Could not import the Obsidian base: Could not read a filter expression/.test(s)), 'skipped: unreadable base', sk)
  ok(sk.every((s) => s.startsWith('BV/Bad.base')), 'skipped: fully translated bases are not reported', sk)
  const d = await doc(), fresh = d.pages.slice(n0)
  const P = (t) => fresh.filter((p) => p.title === t)
  const isCopy = (p) => !!(p.blocks[0] && /^Original:/.test(p.blocks[0].html || ''))
  const O = (t) => fresh.find((p) => p.title === t && !isCopy(p)) // original note (not a copy row)
  const tasks = P('Tasks')[0], people = P('People')[0]
  eq('databases: one per group of bases, titled after the main base (the folders they emptied are gone)', [P('Tasks').length, !!(tasks && tasks.db), P('People').length, !!(people && people.db), P('Archive').length],
    [1, true, 1, true, 1])
  const bases = P('Bases')[0], home = O('Home'), bv = P('BV')[0], ideas = O('Ideas')
  eq('placement: the main base file becomes the database page (paths stay vault-relative under the chosen folder page)', [bv.parent, tasks.parent, people.parent], [null, bv.id, bases.id])
  const rows = fresh.filter((p) => p.parent === tasks.id), prow = fresh.filter((p) => p.parent === people.id)
  eq('rows: the notes the bases pick move in (body kept)', [rows.map((p) => p.title).sort(), prow.map((p) => p.title).sort(), P('Ann')[0].blocks[0].html], [['Fix bug', 'Old task', 'Write report'], ['Ann', 'Bob'], 'Ann body'])
  eq('times: pages take the file\'s modified time', [rows[0].created, rows[0].updated, ideas.updated], [OLD, OLD, RECENT])

  // Properties
  const props = Object.fromEntries(tasks.db.props.map((p) => [p.name, p]))
  eq('props: names · types (types.json, display name, grouped text → select, tags, folder for folder filters)', tasks.db.props.map((p) => [p.name, p.type]),
    [['Name', 'title'], ['Status', 'select'], ['due', 'date'], ['priority', 'number'], ['done', 'checkbox'], ['tags', 'multi_select'], ['Folder', 'text']])
  const opt = (p, id) => (p.options.find((o) => o.id === id) || {}).name
  const wr = rows.find((p) => p.title === 'Write report'), ot = rows.find((p) => p.title === 'Old task')
  eq('props: row values', [opt(props['Status'], wr.props[props['Status'].id]), wr.props[props.due.id], wr.props[props.priority.id], wr.props[props.done.id], wr.props[props.tags.id].map((x) => opt(props.tags, x)), ot.props[props.done.id], ot.props[props['Folder'].id]],
    ['doing', '2026-12-01', 2, undefined, ['work', 'urgent'], true, 'Tasks/Archive'])
  const pp = Object.fromEntries(people.db.props.map((p) => [p.name, p]))
  eq('props: guessed from values, wikilink value → its name', [pp.role.type, pp.age.type, pp.manager.type, P('Ann')[0].props[pp.manager.id], P('Bob')[0].props[pp.age.id]], ['text', 'number', 'text', 'Bob', 40])

  // Main base views
  const V = Object.fromEntries(tasks.db.views.map((v) => [v.name, v]))
  eq('views: names and types', tasks.db.views.map((v) => [v.name, v.type]), [['All', 'table'], ['Board', 'table'], ['Open', 'gallery']])
  eq('views: columns · hidden · sort · width', [V.All.order, V.All.hidden.length, V.All.sorts, V.All.widths[props['Status'].id]],
    [['title', props['Status'].id, props.due.id, props.priority.id], 3, [{ prop: props.due.id, desc: false }], 140])
  eq('views: group (folder column hidden when the view shows all)', [V.Board.group, V.Board.groupCfg && V.Board.groupCfg.sort, V.Board.hidden], [props['Status'].id, 'desc', [props['Folder'].id]])
  const doneId = props['Status'].options.find((o) => o.name === 'done').id
  eq('views: base filter that holds for every row is dropped, view filter translated (relative date stays relative)', V.Open.filters,
    [{ prop: props['Status'].id, op: 'is_not', value: doneId }, { prop: props.due.id, op: 'before', value: 'today' }])
  eq('views: main base filter (all rows) adds nothing', [V.All.filters, V.Board.filters], [[], []])

  // Other bases → linked views
  const linked = (t) => { const pg = P(t)[0]; return pg && pg.blocks.find((b) => b.type === 'database') }
  const act = linked('Active'), arc = linked('Archive'), work = linked('Work')
  const doingId = props['Status'].options.find((o) => o.name === 'doing').id, devId = props.tags.options.find((o) => o.name === 'dev').id
  ok(act && arc && work && [act, arc, work].every((b) => b.db === tasks.id), 'linked: other bases on the same notes become linked views of the database', [act, arc, work])
  eq('linked: their own filters (select · folder · tag)', [act.views.map((v) => [v.name, v.type, v.filters]), arc.views[0].type, arc.views[0].filterOp, arc.views[0].filters.map((f) => [f.op, f.value]), work.views[0].filters],
    [[['Doing', 'table', [{ prop: props['Status'].id, op: 'is', value: doingId }]]], 'list', 'or', [['is', 'Tasks/Archive'], ['starts', 'Tasks/Archive/']], [{ prop: props.tags.id, op: 'has', value: devId }]])
  ok(bases.folder === true && bases.blocks.length === 0, 'folder page is a pure container for the base pages and the database', [bases.folder, bases.blocks.length])

  // Inside notes: embeds · ```base
  const hb = home.blocks.filter((b) => b.type === 'database')
  eq('embed: ![[Tasks.base#Open]] → linked view with that view first', hb[0] && [hb[0].db, hb[0].views.map((v) => v.name)], [tasks.id, ['Open', 'All', 'Board']])
  eq('code block base on notes of another base → linked view of that database', hb[1] && [hb[1].db, hb[1].views[0].name, hb[1].views[0].filters], [people.id, 'Devs', [{ prop: pp.role.id, op: 'is', value: 'dev' }]])
  eq('home keeps its own text in order', home.blocks.filter((b) => b.type === 'p').map((b) => b.html), ['Top', 'Backlinks:'])
  ok(ideas.parent === bv.id && !ideas.props && !isCopy(ideas), 'notes stay where they were when only bases that do not own notes pick them')

  // Bases that own no notes → copy-row database
  const copyOf = (pg) => { const m = /data-page="([^"]+)"/.exec(pg.blocks[0].html); return m ? fresh.find((x) => x.id === m[1]) : null }
  const back = fresh.find((p) => p.db && p.parent === home.id)
  const backRows = back ? fresh.filter((p) => p.parent === back.id) : []
  eq('backlinks (this) base with free notes → inline database of copies under the note it sits in', [!!back && back.title, hb[2] && hb[2].db === back.id && !hb[2].views, backRows.map((p) => p.title).sort(), backRows.map((p) => copyOf(p) && copyOf(p).id).sort()],
    ['Links here', true, ['Ideas', 'Write report'], [ideas.id, wr.id].sort()])
  const bp = Object.fromEntries(back.db.props.map((p) => [p.name, p]))
  const bwr = backRows.find((p) => p.title === 'Write report')
  eq('copies: property values and modified time come from the note', [bp.status.type, bwr.props[bp.status.id], bwr.props[bp.priority.id], bwr.updated, bp['Link'] && bp['Link'].type, back.db.views[0].hidden.includes(bp['Link'].id)],
    ['text', 'doing', 2, OLD, 'multi_select', true])
  const rec = P('Recent')[0], recRows = rec && rec.db ? fresh.filter((p) => p.parent === rec.id) : []
  const rp = rec && rec.db ? Object.fromEntries(rec.db.props.map((p) => [p.name, p])) : {}
  eq('time-only base → database of copies at its place; file.mtime → last edited time, still relative', [recRows.map((p) => p.title).sort(), recRows.every((p) => p.updated === RECENT),
    rp['Modified'] && rp['Modified'].type, rec && rec.db.views[0].filters], [['Home', 'Ideas'], true, 'last_edited_time', [{ prop: rp['Modified'] && rp['Modified'].id, op: 'after', value: 'one_week_ago' }]])
  const bob = P('Bob')[0], bl = bob.blocks.find((b) => b.type === 'database')
  eq('this-based base whose picks are all rows → linked view, this → the note it sits in', bl && [bl.db, bl.views[0].filters], [people.id, [{ prop: pp.manager.id, op: 'is', value: 'Bob' }]])

  // Screen
  await page.evaluate((id) => { location.hash = '#p/' + id }, P('Active')[0].id)
  await page.waitForTimeout(400)
  eq('render: linked view shows only its rows', await page.evaluate(() => [...document.querySelectorAll('.db .db-tr[data-row] .db-td.title')].map((x) => x.textContent.replace('Open', '').trim())), ['Write report'])
  await page.evaluate((id) => { location.hash = '#p/' + id }, tasks.id)
  await page.waitForTimeout(400)
  eq('render: database page shows all rows sorted by due', await page.evaluate(() => [...document.querySelectorAll('.db .db-tr[data-row] .db-td.title')].map((x) => x.textContent.replace('Open', '').trim())), ['Old task', 'Write report', 'Fix bug'])
  await page.evaluate((id) => { location.hash = '#p/' + id }, rec.id)
  await page.waitForTimeout(400)
  eq('render: copies edited within a week pass the last-edited filter', (await page.evaluate(() => [...document.querySelectorAll('.db .db-tr[data-row] .db-td.title')].map((x) => x.textContent.replace('Open', '').trim()))).sort(), ['Home', 'Ideas'])

  // One Undo
  await page.evaluate(() => document.activeElement && document.activeElement.blur())
  await page.keyboard.press('Control+z'); await page.waitForTimeout(250)
  eq('undo: one step removes it all', (await doc()).pages.length, n0)

  ok(!T.errs.length, 'no console errors', T.errs.slice(0, 5))
  await T.browser.close(); process.exit(H.fails() ? 1 : 0)
})().catch(async (e) => { console.log('FAIL exception: ' + (e && e.stack || e)); await H.closeAll(); process.exit(1) })
