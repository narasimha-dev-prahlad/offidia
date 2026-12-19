// Shared by db-prop-cleanup / db-subopen-dup-deps / db-lock-view-mode / db-peek-host / db-scroll-keep:
// document with all property types × all views (full), a document with many rows (big), helpers such as E()/J(), which run expressions in app scope.
'use strict'
const H = require('./harness')
const ok = H.ok
const info = (m, x) => console.log('INFO ' + m + ' ' + JSON.stringify(x === undefined ? '' : x))
const ST = [{ id: 'o1', name: 'To-do', color: 'default', group: 'todo' }, { id: 'o2', name: 'In progress', color: 'blue', group: 'doing' }, { id: 'o3', name: 'Done', color: 'green', group: 'done' }]
const TAGS = [{ id: 't1', name: 'Red', color: 'red' }, { id: 't2', name: 'Blue', color: 'blue' }, { id: 't3', name: 'Green', color: 'green' }]
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mNk+M9Qz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC'
const R = (id, title, props, extra = {}) => ({ id, title, icon: '', parent: 'D', blocks: [{ id: 'bb' + id, type: 'p', html: 'body of ' + title }], props, ...extra })
// Test document: all property types × all views
const full = () => ({ format: 'offidia/notes', version: 1, docId: 'qa3', title: 'T', home: 'H', assets: { img1: PNG },
  pages: [
    { id: 'H', title: 'Host', icon: '', parent: null, blocks: [{ id: 'b1', type: 'p', html: 'hello' }, { id: 'b2', type: 'database', db: 'D' }, { id: 'b3', type: 'p', html: 'after' }] },
    { id: 'D', title: 'Tasks', icon: '', parent: 'H', blocks: [], db: {
      subitems: { parent: 'pp', children: 'cp' }, deps: { blockedBy: 'bp', blocking: 'sp', shift: 'overlap', weekends: false },
      props: [{ id: 'title', name: 'Name', type: 'title' }, { id: 'st', name: 'Status', type: 'status', options: ST }, { id: 'dt', name: 'Date', type: 'date' }, { id: 'num', name: 'Score', type: 'number' },
        { id: 'tag', name: 'Tag', type: 'multi_select', options: TAGS }, { id: 'sel', name: 'Select', type: 'select', options: TAGS.map((o) => ({ ...o, id: 's' + o.id })) }, { id: 'ck', name: 'Check', type: 'checkbox' },
        { id: 'fx', name: 'Formula', type: 'formula', expr: 'prop("Score") * 2' }, { id: 'fxd', name: 'Formula date', type: 'formula', expr: 'dateAdd(prop("Date"), 1, "days")' }, { id: 'fxt', name: 'Formula text', type: 'formula', expr: 'prop("Name") + "!"' },
        { id: 'rel', name: 'Relation', type: 'relation', db: 'P', pair: 'back' }, { id: 'ru', name: 'Rollup', type: 'rollup', rel: 'rel', target: 'pn', calc: 'sum' }, { id: 'rus', name: 'Rollup display', type: 'rollup', rel: 'rel', target: 'title', calc: 'show' },
        { id: 'fl', name: 'File', type: 'files' }, { id: 'btn', name: 'Button', type: 'button', label: 'Mark done', action: { kind: 'set', sets: [{ prop: 'st', value: 'o3' }], url: '' } }, { id: 'uid', name: 'ID', type: 'unique_id', prefix: 'T', next: 7 },
        { id: 'url', name: 'URL', type: 'url' }, { id: 'ct', name: 'Created', type: 'created_time' },
        { id: 'pp', name: 'Parent item', type: 'relation', db: 'D', pair: 'cp' }, { id: 'cp', name: 'Child item', type: 'relation', db: 'D', pair: 'pp' },
        { id: 'bp', name: 'Preceding item', type: 'relation', db: 'D', pair: 'sp' }, { id: 'sp', name: 'Following item', type: 'relation', db: 'D', pair: 'bp' }],
      views: [{ id: 'v1', name: 'Table', type: 'table', subOpen: ['r1'], calc: { num: 'sum' }, rowChecks: true }, { id: 'v2', name: 'Board', type: 'board', group: 'st' }, { id: 'v3', name: 'Gallery', type: 'gallery', cover: 'fl' }, { id: 'v4', name: 'List', type: 'list' },
        { id: 'v5', name: 'Calendar', type: 'calendar', date: 'dt' }, { id: 'v6', name: 'Timeline', type: 'timeline', date: 'dt', timeline: { unit: 'day', cols: ['st', 'fx', 'btn'] } },
        { id: 'v7', name: 'Chart', type: 'chart', chart: { kind: 'bar', x: 'st', y: 'num', agg: 'sum', group: 'sel' } }, { id: 'v8', name: 'Form', type: 'form' },
        { id: 'v9', name: 'Group table', type: 'table', group: 'st', calc: { num: 'sum' } }] } },
    R('r1', 'A Parent', { st: 'o1', dt: '2026-12-01/2026-12-03', num: 1, tag: ['t1', 't2'], sel: 'st1', ck: true, rel: ['q1', 'q2'], fl: [{ name: 'pic.png', src: 'asset:img1', type: 'image/png', size: 90 }, { name: 'doc.pdf', src: 'https://example.com/doc.pdf' }], uid: 1, url: 'https://example.com', cp: ['r2', 'r3'], sp: ['r4'] }),
    R('r2', 'B Child', { st: 'o2', dt: '2026-12-04/2026-12-05', num: 2, tag: ['t3'], uid: 2, pp: ['r1'] }),
    R('r3', 'C Child', { st: 'o3', dt: '2026-12-07', num: 3, uid: 3, pp: ['r1'], ck: true }),
    R('r4', 'D', { st: 'o1', dt: '2026-12-08/2026-12-09', num: 4, uid: 4, bp: ['r1'], sp: ['r5'], sel: 'st2' }),
    R('r5', 'E', { st: 'o1', dt: '2026-12-10', num: 5, uid: 5, bp: ['r4'], rel: ['q2'] }),
    R('r6', '', { num: 6, uid: 6 }),
    { id: 'P', title: 'Projects', icon: '', parent: null, blocks: [], db: { props: [{ id: 'title', name: 'Name', type: 'title' }, { id: 'pn', name: 'Budget', type: 'number' }, { id: 'back', name: 'Tasks', type: 'relation', db: 'D', pair: 'rel' }], views: [{ id: 'pv1', name: 'Table', type: 'table' }] } },
    { id: 'q1', title: 'P1', icon: '', parent: 'P', blocks: [], props: { pn: 10, back: ['r1'] } },
    { id: 'q2', title: 'P2', icon: '', parent: 'P', blocks: [], props: { pn: 20, back: ['r1', 'r5'] } },
    { id: 'L', title: 'Linked', icon: '', parent: null, blocks: [{ id: 'lb', type: 'database', db: 'D', views: [
      { id: 'lv1', name: 'Link Table', type: 'table', subOpen: ['r1'], sorts: [{ prop: 'num', desc: true }], filters: [{ prop: 'num', op: 'gt', value: 0 }, { group: 'or', items: [{ prop: 'num', op: 'lt', value: 100 }, { prop: 'st', op: 'is', value: 'o1' }] }], group: 'sel', subGroup: 'st', calc: { num: 'sum' }, colCalc: { prop: 'num', fn: 'sum' }, order: ['title', 'num', 'st'] },
      { id: 'lv2', name: 'Link Chart', type: 'chart', chart: { kind: 'bar', x: 'st', y: 'num', group: 'sel' } },
      { id: 'lv3', name: 'Link Timeline', type: 'timeline', date: 'dt', timeline: { unit: 'day', cols: ['num'], end: 'dt2' } },
      { id: 'lv4', name: 'Link Form', type: 'form', form: { title: 'F', fields: [{ prop: 'title', required: true }, { prop: 'num' }, { prop: 'st' }] } },
      { id: 'lv5', name: 'Link Gallery', type: 'gallery', cover: 'fl' }] }] },
  ] })
// N rows: a parent every 10 rows (3 children), dependency chains in units of 20
const big = (N) => {
const pages = [
  { id: 'H', title: 'Host', icon: '', parent: null, blocks: [{ id: 'b1', type: 'p', html: 'hello world' }, { id: 'b2', type: 'p', html: 'two' }] },
  { id: 'D', title: 'Big', icon: '', parent: 'H', blocks: [], db: {
    subitems: { parent: 'pp', children: 'cp' }, deps: { blockedBy: 'bp', blocking: 'sp', shift: 'overlap', weekends: false },
    props: [{ id: 'title', name: 'Name', type: 'title' }, { id: 'st', name: 'Status', type: 'status', options: ST }, { id: 'dt', name: 'Date', type: 'date' }, { id: 'num', name: 'Score', type: 'number' },
      { id: 'fx', name: 'Formula', type: 'formula', expr: 'prop("Score") * 2 + length(prop("Name"))' },
      { id: 'pp', name: 'Parent item', type: 'relation', db: 'D', pair: 'cp' }, { id: 'cp', name: 'Child item', type: 'relation', db: 'D', pair: 'pp' },
      { id: 'bp', name: 'Preceding item', type: 'relation', db: 'D', pair: 'sp' }, { id: 'sp', name: 'Following item', type: 'relation', db: 'D', pair: 'bp' },
      { id: 'ru', name: 'Rollup', type: 'rollup', rel: 'cp', target: 'num', calc: 'sum' }],
    views: [{ id: 'v1', name: 'Table', type: 'table' }, { id: 'v2', name: 'Board', type: 'board', group: 'st' }, { id: 'v3', name: 'Timeline', type: 'timeline', date: 'dt', timeline: { unit: 'month', cols: [] } },
      { id: 'v4', name: 'Sort filter', type: 'table', sorts: [{ prop: 'fx', desc: true }], filters: [{ prop: 'num', op: 'gt', value: 100 }] }, { id: 'v5', name: 'Group table', type: 'table', group: 'st' }, { id: 'v6', name: 'List', type: 'list' }] } },
]
const d0 = Date.UTC(2026, 0, 1)
const ds = (n) => new Date(d0 + n * 864e5).toISOString().slice(0, 10)
for (let i = 0; i < N; i++) {
  const props = { st: ST[i % 3].id, dt: ds(i % 400) + '/' + ds(i % 400 + 2), num: i }
  // A parent every 10 rows, the rest are some of its children. Dependency chain: i → i+1 (in units of 20)
  if (i % 10 === 0) props.cp = [1, 2, 3].filter((k) => i + k < N).map((k) => 'r' + (i + k)); else if (i % 10 <= 3) props.pp = ['r' + (i - i % 10)]
  if (i % 20 >= 5 && i % 20 < 19 && i + 1 < N) props.sp = ['r' + (i + 1)]
  if (i % 20 > 5 && i % 20 <= 19) props.bp = ['r' + (i - 1)]
  pages.push({ id: 'r' + i, title: 'Row ' + i, icon: '', parent: 'D', blocks: [], props })
}
const DOC = { format: 'offidia/notes', version: 1, docId: 'perf', title: 'T', home: 'H', pages }
return DOC
}
async function boot({ w = 1500, h = 1000 } = {}) {
  const { browser: br, page, errs } = await H.open({ kind: 'empty+hook', name: 'test.html', viewport: { width: w, height: h }, timeout: 6000, ignore: /Failed to load resource|net::ERR|favicon|CORS/i })
  const E = (s) => page.evaluate((x) => window.__ev(x), s)
  const J = async (s) => JSON.parse(await E(`JSON.stringify((${s}) ?? null)`))
  const w8 = (ms = 200) => page.waitForTimeout(ms)
  const load = async (doc, hash, mode = 'edit') => {
    ok(await page.evaluate((d) => offidia.loadDoc(JSON.stringify(d)), doc), 'loadDoc')
    await page.evaluate((hh) => { location.hash = hh }, hash || '#p/' + doc.home); await w8(150)
    await page.evaluate((m) => offidia.setMode(m), mode); await w8(150)
  }
  const doc = () => page.evaluate(() => offidia.doc())
  const pg = async (id) => (await doc()).pages.find((p) => p.id === id)
  const center = async (sel) => { const b = await page.locator(sel).first().boundingBox(); return b && { x: b.x + b.width / 2, y: b.y + b.height / 2, b } }
  const drag = async (from, to, steps = 8) => {
    await page.mouse.move(from.x, from.y); await page.mouse.down()
    await page.mouse.move(from.x + 3, from.y + 8, { steps: 2 })
    await page.mouse.move(to.x, to.y, { steps }); await w8(60)
    await page.mouse.up(); await w8(200)
  }
  const done = async () => { ok(!errs.length, 'no console errors', errs.slice(0, 6)); await br.close(); process.exit(H.fails() ? 1 : 0) }
  return { br, page, E, J, w8, load, doc, pg, center, drag, done, errs }
}
module.exports = { H, ok, info, full, big, boot }
