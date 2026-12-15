import type { Doc } from './types';

// Compact starter document, same JSON shape as src/doc.json (desktop).
// Used only until the server returns a real notebook, or fully offline.
export function seedDoc(): Doc {
  const now = new Date().toISOString();
  return {
    format: 'offidia/notes',
    version: 1,
    docId: 'offidia-demo',
    title: 'Offidia',
    icon: '📒',
    home: 'p-start',
    modified: now,
    pages: [
      {
        id: 'p-start', title: 'Getting started', icon: '👋', parent: null, created: now, updated: now,
        blocks: [
          { id: 'b-s1', type: 'p', html: 'Offidia is a note app. This copy runs as a <b>Uniwind + Capacitor</b> frontend against the same MongoDB server as the desktop file.' },
          { id: 'b-s2', type: 'callout', icon: '✏️', html: 'Tap any text to edit it. Press Enter for a new block, or type <code>/</code> for block types.' },
          { id: 'b-s3', type: 'h2', html: 'Basics' },
          { id: 'b-s4', type: 'bullet', html: 'Sidebar: favorites, page tree, reminders, trash, templates' },
          { id: 'b-s5', type: 'bullet', html: 'To-do pages and reminders feed the same inbox as date chips' },
          { id: 'b-s6', type: 'bullet', html: 'Databases: table, board, list, gallery, calendar and form views' },
          { id: 'b-s7', type: 'todo', html: 'Try checking this to-do', checked: false },
          { id: 'b-s8', type: 'todo', html: 'Add a reminder with the bell on a to-do', checked: false, remind: { date: tomorrow(), rm: '0' } },
          { id: 'b-s9', type: 'page', page: 'p-demo' },
          { id: 'b-s10', type: 'page', page: 'p-tasks-db' },
          { id: 'b-s11', type: 'page', page: 'p-todo' },
          { id: 'b-s12', type: 'synced', sync: 's-demo' },
        ],
      },
      {
        id: 'p-demo', title: 'Block tour', icon: '🧩', parent: 'p-start', created: now, updated: now, fav: 1,
        blocks: [
          { id: 'b-d1', type: 'p', html: '<b>Bold</b>, <i>italic</i>, <code>code</code>, <s>strike</s> and a <a href="#p/p-start" data-page="p-start">page link</a>.' },
          { id: 'b-d2', type: 'quote', html: 'Simple things last.' },
          { id: 'b-d3', type: 'toc' },
          { id: 'b-d4', type: 'divider' },
          { id: 'b-d5', type: 'h3', html: 'Lists' },
          { id: 'b-d6', type: 'bullet', html: 'An item' },
          { id: 'b-d7', type: 'bullet', html: 'Nested item', indent: 1 },
          { id: 'b-d8', type: 'number', html: 'First' },
          { id: 'b-d9', type: 'number', html: 'Second' },
          { id: 'b-d10', type: 'h3', html: 'Code' },
          { id: 'b-d11', type: 'code', text: "function hello(name) {\n  return `Hello, ${name}!`;\n}", lang: 'javascript' },
          { id: 'b-d12', type: 'callout', icon: '💡', html: 'Callouts hold content that should stand out.' },
          { id: 'b-d13', type: 'toggle', html: 'Toggle — children fold away', open: true },
          { id: 'b-d14', type: 'p', html: 'This line hides when the toggle above is closed.', indent: 1 },
          { id: 'b-d15', type: 'table', hrow: true, rows: [['Block', 'How to add'], ['Text', 'Type, then Enter'], ['Database', 'Sidebar + menu']] },
          { id: 'b-d16', type: 'equation', tex: 'E = mc^2' },
          { id: 'b-d17', type: 'bookmark', url: 'https://example.com/', title: 'Example Domain', desc: 'A web bookmark shows a link as a card.' },
          { id: 'b-d18', type: 'todo', html: 'Something done', checked: true },
          { id: 'b-d19', type: 'todo', html: 'Something left' },
          { id: 'b-d20', type: 'image', src: 'https://picsum.photos/seed/offidia/800/400', caption: 'Remote image block', width: 560, align: 'center' },
          { id: 'b-d21', type: 'button', label: 'Add a to-do', icon: '➕', actions: [{ type: 'insert', where: 'below', blocks: [{ id: 'b-d22', type: 'todo', html: 'New to-do' }] }] },
          { id: 'b-d24', type: 'video', src: 'https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4', name: 'flower.mp4', caption: 'Video block (web player)' },
          { id: 'b-d25', type: 'audio', src: 'https://interactive-examples.mdn.mozilla.net/media/cc0-audio/t-rex-roar.mp3', name: 't-rex-roar.mp3', caption: 'Audio block (web player)' },
          { id: 'b-d26', type: 'columns' },
          { id: 'b-d27', type: 'column', indent: 1, w: 1 },
          { id: 'b-d28', type: 'p', html: '<b>Left column</b>', indent: 2 },
          { id: 'b-d29', type: 'bullet', html: 'Any block in a column', indent: 2 },
          { id: 'b-d30', type: 'column', indent: 1 },
          { id: 'b-d31', type: 'p', html: '<b>Right column</b>', indent: 2 },
          { id: 'b-d32', type: 'callout', html: 'Second column content', icon: '↔️', indent: 2 },
          { id: 'b-d33', type: 'synced', sync: 's-demo', orig: true },
          { id: 'b-d34', type: 'p', html: 'Synced original — copies update everywhere.', indent: 1 },
          { id: 'b-d23', type: 'breadcrumb' },
        ],
      },
      {
        id: 'p-proj', title: 'Website redesign', icon: '🚀', parent: 'p-start', created: now, updated: now, fav: 2, cover: 'preset:Ocean',
        blocks: [
          { id: 'b-p1', type: 'callout', icon: '📢', color: 'yellow_bg', html: 'Launch day is <b>Friday, January 29</b>.' },
          { id: 'b-p2', type: 'h2', html: 'Tasks' },
          { id: 'b-p3', type: 'database', db: 'p-tasks-db' },
        ],
      },
      {
        id: 'p-tasks-db', title: 'Tasks', icon: '📋', parent: 'p-proj', created: now, updated: now,
        db: {
          props: [
            { id: 'title', name: 'Task', type: 'title' },
            { id: 'status', name: 'Status', type: 'status', options: [
              { id: 'todo', name: 'Not started', color: 'gray', group: 'todo' },
              { id: 'doing', name: 'In progress', color: 'blue', group: 'doing' },
              { id: 'done', name: 'Done', color: 'green', group: 'done' },
            ] },
            { id: 'priority', name: 'Priority', type: 'select', options: [
              { id: 'hi', name: 'High', color: 'red' }, { id: 'mid', name: 'Medium', color: 'yellow' }, { id: 'lo', name: 'Low', color: 'gray' },
            ] },
            { id: 'due', name: 'Due', type: 'date' },
            { id: 'estimate', name: 'Estimate (h)', type: 'number' },
            { id: 'score', name: 'Score ×2', type: 'formula', expr: 'prop("Estimate (h)") * 2' },
          ],
          views: [
            { id: 'v-table', name: 'Table', type: 'table', sorts: [], filters: [], hidden: [], widths: {} },
            { id: 'v-board', name: 'Board', type: 'board', sorts: [], filters: [], hidden: [], widths: {}, group: 'status' },
            { id: 'v-list', name: 'List', type: 'list', sorts: [], filters: [], hidden: [], widths: {} },
            { id: 'v-gallery', name: 'Gallery', type: 'gallery', sorts: [], filters: [], hidden: [], widths: {} },
            { id: 'v-calendar', name: 'Calendar', type: 'calendar', sorts: [], filters: [], hidden: [], widths: {} },
                        { id: 'v-form', name: 'Form', type: 'form', sorts: [], filters: [], hidden: [], widths: {} },
            { id: 'v-timeline', name: 'Timeline', type: 'timeline', date: 'due', sorts: [], filters: [], hidden: [], widths: {} },
            { id: 'v-chart', name: 'Chart', type: 'chart', group: 'status', sorts: [], filters: [], hidden: [], widths: {} },
            { id: 'v-feed', name: 'Feed', type: 'feed', sorts: [], filters: [], hidden: [], widths: {} },
          ],
          automations: [{ id: 'au-seed', name: 'New tasks start at Medium priority', trigger: { type: 'add' }, actions: [{ prop: 'priority', value: 'mid' }] }],
        },
        blocks: [],
      },
      row('p-task-1', 'Finalize mockups', 'p-tasks-db', { status: 'doing', priority: 'hi', due: '2026-12-16', estimate: 6 }),
      row('p-task-2', 'Build deadline', 'p-tasks-db', { status: 'todo', priority: 'mid', due: '2027-01-08', estimate: 40 }),
      row('p-task-3', 'Launch site', 'p-tasks-db', { status: 'todo', priority: 'hi', due: '2027-01-29', estimate: 12 }),
      row('p-task-4', 'Kickoff notes ready', 'p-tasks-db', { status: 'done', priority: 'lo', due: '2026-12-01', estimate: 2 }),
      {
        id: 'p-todo', title: 'To-dos', icon: 'icon:square-check', parent: 'p-start', created: now, updated: now, fav: 3,
        remind: { date: tomorrow(), rm: '0' },
        blocks: [
          { id: 'b-t1', type: 'todo', html: 'Buy milk', checked: false, remind: { date: tomorrow(), rm: '1h' } },
          { id: 'b-t2', type: 'todo', html: 'Call the design team at <time data-date="2026-12-20T10:00" data-remind="0">10:00</time>', checked: false },
          { id: 'b-t3', type: 'todo', html: 'Already done', checked: true },
        ],
      },
    ],
    trash: [
      { id: 'trash-demo', at: now, root: 'p-old', from: null, pos: 0, pages: [
        { id: 'p-old', title: 'Old note (in trash)', icon: '🗂️', parent: null, created: now, updated: now, blocks: [{ id: 'b-old1', type: 'p', html: 'Restore me from Trash.' }] },
      ] },
    ],
    templates: [
      { id: 'tpl-meeting', name: 'Meeting notes', icon: '📝', created: now, root: 'tpl-root', pages: [
        { id: 'tpl-root', title: 'Meeting notes', icon: '📝', parent: null, created: now, updated: now, blocks: [
          { id: 'b-tpl1', type: 'p', html: 'Attendees: ' },
          { id: 'b-tpl2', type: 'h2', html: 'Decisions' },
          { id: 'b-tpl3', type: 'todo', html: 'Action item' },
        ] },
      ] },
    ],
    history: [],
  };
}

function tomorrow(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return d.toISOString().slice(0, 10);
}

function row(id: string, title: string, parent: string, props: Record<string, any>) {
  const now = new Date().toISOString();
  return {
    id, title, icon: '□', parent, created: now, updated: now, props,
    blocks: [{ id: id + '-b1', type: 'p', html: '' }],
  } as Doc['pages'][number];
}
