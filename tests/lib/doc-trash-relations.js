// Document (fixture) for cross-trash-relations.test.js
const V = (id, type, extra = {}) => ({ id, name: id, type, sorts: [], filters: [], hidden: [], widths: {}, ...extra })
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
module.exports = { format: 'offidia/notes', version: 1, docId: 'm9', title: 'X', home: 'home', assets: { a1: PNG }, pages: [
  { id: 'home', title: 'Home', parent: null, blocks: [{ id: 'hb1', type: 'database', db: 'A' }, { id: 'hb2', type: 'database', db: 'P' }, { id: 'hb3', type: 'database', db: 'A', views: [V('lv1', 'table')] }, { id: 'hb4', type: 'page', page: 'X' }, { id: 's0', type: 'synced', sync: 'g1' }] },
  { id: 'X', title: 'Document', parent: 'home', blocks: [
    { id: 'h', type: 'h2', html: 'Toggle Title', toggle: true },
    { id: 'hk', type: 'p', html: 'kid <time data-date="2020-01-01" data-remind="0">x</time>', indent: 1 },
    { id: 'tb', type: 'table', hrow: true, rows: [['a', 'b'], ['<a href="#p/home" data-page="home">Home</a> zebra', '<a href="#p/X/b/eq" data-page="X" data-block="eq">eq</a>']] },
    { id: 'cs', type: 'columns' }, { id: 'c1', type: 'column', indent: 1 }, { id: 'k1', type: 'p', html: 'left', indent: 2 },
    { id: 'c2', type: 'column', indent: 1 }, { id: 'cd', type: 'code', lang: '', text: 'code', caption: 'cap <a href="#p/X" data-page="X">me</a>', wrap: true, indent: 2 },
    { id: 'eq', type: 'equation', tex: 'x^2' },
    { id: 'im', type: 'image', src: 'asset:a1', width: 100, align: 'center' },
    { id: 's1', type: 'synced', sync: 'g1', orig: true }, { id: 'sk', type: 'p', html: 'synced text', indent: 1 },
    { id: 'bt', type: 'button', label: 'B', icon: '', actions: [{ type: 'insert', where: 'below', blocks: [{ id: 'bt1', type: 'table', rows: [['<a href="#p/X" data-page="X">x</a>']] }] }] },
    { id: 'xd', type: 'database', db: 'A', views: [V('xv', 'board', { group: 'st' })] },
  ] },
  { id: 'A', title: 'Task', parent: 'home', blocks: [], db: { defaultTemplate: 'tp',
    props: [{ id: 'title', name: 'Name', type: 'title' }, { id: 'st', name: 'Status', type: 'status', options: [{ id: 'o1', name: 'Pending', color: 'default', group: 'todo' }, { id: 'o2', name: 'End', color: 'green', group: 'done' }] },
      { id: 'dt', name: 'Period', type: 'date' }, { id: 'rel', name: 'Project', type: 'relation', db: 'P', pair: 'back' }, { id: 'ru', name: 'Budget', type: 'rollup', rel: 'rel', target: 'bud', calc: 'sum' },
      { id: 'fx', name: 'Formula', type: 'formula', expr: 'prop("Budget") * 2' }, { id: 'fl', name: 'Attachment', type: 'files' }, { id: 'uid', name: 'ID', type: 'unique_id', prefix: 'T', next: 4 }],
    views: [V('v1', 'table')] } },
  { id: 'r1', title: 'One', parent: 'A', props: { st: 'o1', dt: '2026-03-01/2026-03-05', rel: ['p1'], fl: [{ name: 'pic.png', src: 'asset:a1' }], uid: 1 }, blocks: [{ id: 'r1b', type: 'p', html: 'row body' }] },
  { id: 'r2', title: 'Two', parent: 'A', props: { st: 'o1', rel: ['p1', 'p2'], uid: 2 }, blocks: [{ id: 'r2b', type: 'p', html: 'two' }] },
  { id: 'r3', title: 'Three', parent: 'A', props: { uid: 3 }, blocks: [] },
  { id: 'tp', title: 'Template', parent: 'A', tpl: true, props: { st: 'o2' }, blocks: [{ id: 'tpb', type: 'p', html: 'from tpl' }] },
  { id: 'P', title: 'Project', parent: 'home', blocks: [], db: { props: [{ id: 'title', name: 'Name', type: 'title' }, { id: 'bud', name: 'Budget', type: 'number' }, { id: 'back', name: 'Task', type: 'relation', db: 'A', pair: 'rel' }], views: [V('pv', 'table')] } },
  { id: 'p1', title: 'Alpha', parent: 'P', props: { bud: 100, back: ['r1', 'r2'] }, blocks: [] },
  { id: 'p2', title: 'Beta', parent: 'P', props: { bud: 50, back: ['r2'] }, blocks: [] },
] }
