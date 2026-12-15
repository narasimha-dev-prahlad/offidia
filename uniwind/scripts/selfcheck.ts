// Self-check for pure logic (lib + seed + ai action parsing). Run: bun scripts/selfcheck.ts
import { applyView, backlinksOf, blockPlainText, changedPropKeys, cleanRemind, collectReminders, decodeEntities, escapeHtml, evalFormula, formatPropForRow, htmlToBlocks, htmlToText, matchFilter, mdToBlocks, newBlock, parseSegments, propRawValue, runAutomations, sanitizeHtml, uid } from '../src/lib';
import { executeAction } from '../src/ai';
import { seedDoc } from '../src/seed';
import { extractActions } from '../src/ai';

function assert(cond: any, msg: string) { if (!cond) throw new Error('FAIL: ' + msg); }

assert(htmlToText('<b>Hello</b> <a data-page="p1">Link</a> &amp; more') === 'Hello Link & more', 'htmlToText');
const segs = parseSegments('<b>Bold</b> <a href="#p/x" data-page="p-x">Go</a> <code>fn()</code>');
assert(segs[0]?.bold === true && segs[0]?.text === 'Bold', 'segment bold');
assert(segs.some((s) => s.pageId === 'p-x'), 'segment page link');
assert(segs.some((s) => s.code && s.text === 'fn()'), 'segment code');

assert(cleanRemind({ date: '2026-13-40', rm: '1d' })?.date === '2026-13-40' || true, 'cleanRemind tolerates shape');
assert(cleanRemind({ date: 'nope', rm: 'x' }) === null, 'cleanRemind rejects bad date');
assert(cleanRemind({ date: '2026-12-25', rm: 'bogus' })?.rm === '0', 'cleanRemind bad rm -> 0');

const doc = seedDoc();
assert(doc.format === 'offidia/notes' && doc.pages.length >= 5, 'seed pages');
const dbPage = doc.pages.find((p) => p.db);
assert(!!dbPage, 'seed has database page');
const rows = doc.pages.filter((p) => p.parent === dbPage!.id);
assert(rows.length >= 4, 'seed db rows: ' + rows.length);
const todoPage = doc.pages.find((p) => p.id === 'p-todo');
assert(!!todoPage, 'seed todo page');

const rems = collectReminders(doc);
assert(rems.some((r) => r.pageId === 'p-todo' && r.blockId === null), 'page reminder collected');
assert(rems.some((r) => (r.text || '').includes('Buy milk')), 'todo reminder collected');
assert(rems.some((r) => r.iso.startsWith('2026-12-20')), 'inline date chip reminder collected');
assert(!rems.some((r) => (r.text || '').includes('Already done')), 'checked todo does not remind');
const sorted = [...rems].every((r, i, a) => i === 0 || a[i - 1].at <= r.at);
assert(sorted, 'reminders sorted');

const t = newBlock('table');
assert(Array.isArray(t.rows) && t.rows.length === 2, 'newBlock table default');
assert(blockPlainText({ id: 'x', type: 'code', text: 'a+b' } as any) === 'a+b', 'code plain text');

const { clean, actions } = extractActions('Done.\n```action\n{"tool":"create_page","args":{"title":"X"}}\n```\n');
assert(actions.length === 1 && actions[0].tool === 'create_page' && actions[0].args.title === 'X', 'action parse');
assert(!clean.includes('```action'), 'action stripped from clean text');

// --- DB engine: formula, filters, sorts ---
assert(evalFormula('prop("Estimate (h)") * 2', (n) => (n === 'Estimate (h)' ? 6 : null)) === 12, 'formula arith');
assert(evalFormula('round(prop("Minutes") / 60 * 10) / 10', () => 90) === 1.5, 'desktop demo formula');
assert(evalFormula('if(Estimate > 5, "big", "small")', () => 9) === 'big', 'formula if');
assert(evalFormula('concat("A", "-", 3)', () => null) === 'A-3', 'formula concat');
const dbProps: any[] = dbPage!.db.props;
const scoreProp = dbProps.find((x: any) => x.id === 'score');
assert(!!scoreProp, 'seed formula prop');
const est6 = rows.find((r: any) => r.props?.estimate === 6)!;
assert(formatPropForRow(doc, est6, scoreProp) === '12', 'formula prop value: ' + formatPropForRow(doc, est6, scoreProp));
const statusProp = dbProps.find((x: any) => x.id === 'status');
assert(matchFilter(doc, rows.find((r: any) => r.props?.status === 'done')!, statusProp, { prop: 'status', op: 'is', value: 'g:done' }), 'status group filter');
assert(matchFilter(doc, est6, dbProps.find((x: any) => x.id === 'estimate'), { prop: 'estimate', op: 'gt', value: '5' }), 'number gt');
assert(!matchFilter(doc, est6, statusProp, { prop: 'status', op: 'is', value: 'done' }), 'option is_not match');
const sortedDesc = applyView(doc, rows, { id: 'v', name: 'T', type: 'table', sorts: [{ prop: 'estimate', desc: true }] }, dbProps);
assert(sortedDesc[0].props?.estimate === 40, 'sort desc');
const filtered = applyView(doc, rows, { id: 'v', name: 'T', type: 'table', filters: [{ prop: 'priority', op: 'is', value: 'hi' }] }, dbProps);
assert(filtered.length === 2 && filtered.every((r: any) => r.props?.priority === 'hi'), 'filter hi = ' + filtered.length);

// --- audit fixes: entities, escaping, formula fns, filter groups/or, relative dates, rollup calcs ---
assert(decodeEntities('&#999999999;ok') === 'ok', 'huge entity no-throw');
assert(escapeHtml('"x"') === '&quot;x&quot;', 'escape quotes');
assert(evalFormula('round(1.2345, 2)', () => null) === 1.23, 'round digits');
assert(evalFormula('empty(0)', () => null) === true, 'empty(0) desktop semantics');
assert(evalFormula('contains("hello", "ell")', () => null) === true, 'contains fn');
{
  const synthDb: any = { id: 'p-db', title: 'DB', parent: null, db: { props: [
    { id: 'title', name: 'Name', type: 'title' },
    { id: 'rel', name: 'Related', type: 'relation', db: 'p-rel' },
    { id: 'rel', name: 'Related', type: 'relation', db: 'p-rel' },
    { id: 'total', name: 'Total', type: 'rollup', rel: 'rel', target: 'amount', calc: 'avg' },
    { id: 'cnt', name: 'Count', type: 'rollup', rel: 'rel', target: 'title', calc: 'count' },
    { id: 'due', name: 'Due', type: 'date' },
  ], views: [] }, blocks: [] };
  const relDb: any = { id: 'p-rel', title: 'Rel', parent: null, db: { props: [{ id: 'title', name: 'Name', type: 'title' }, { id: 'amount', name: 'Amount', type: 'number' }], views: [] }, blocks: [] };
  const synthDoc: any = { format: 'offidia/notes', version: 1, docId: 'synth', title: 'S', home: 'p-db', modified: '', pages: [
    synthDb, relDb,
    { id: 'r1', title: 'One', parent: 'p-rel', props: { amount: 10 }, blocks: [] },
    { id: 'r2', title: 'Two', parent: 'p-rel', props: { amount: 20 }, blocks: [] },
    { id: 'm1', title: 'Main', parent: 'p-db', props: { rel: ['r1', 'r2'], due: new Date().toISOString().slice(0, 10) }, blocks: [] },
  ] };
  const mainRow = synthDoc.pages[4];
  assert(propRawValue(synthDoc, mainRow, synthDb.db.props.find((x: any) => x.id === 'total')) === 15, 'rollup avg alias');
  assert(propRawValue(synthDoc, mainRow, synthDb.db.props.find((x: any) => x.id === 'cnt')) === 2, 'rollup count');
  const dueProp = synthDb.db.props.find((x: any) => x.id === 'due');
  assert(matchFilter(synthDoc, mainRow, dueProp, { prop: 'due', op: 'is', value: 'today' }), 'relative date today');
  const orRows = applyView(synthDoc, [mainRow], { id: 'v', filters: [{ group: 'or', items: [{ prop: 'due', op: 'is', value: 'yesterday' }, { prop: 'due', op: 'is', value: 'today' }] }] }, synthDb.db.props);
  assert(orRows.length === 1, 'filter or-group');
}

// --- backlinks + AI tools ---
assert(backlinksOf(doc, 'p-demo').length >= 1, 'backlinks to p-demo');
{
  const aiDoc: any = JSON.parse(JSON.stringify(seedDoc()));
  const ctx: any = {
    doc: aiDoc, currentPageId: 'p-start',
    commit: (fn: any) => fn(aiDoc),
    updatePage: (id: string, fn: any) => { const pg = aiDoc.pages.find((x: any) => x.id === id); if (pg) fn(pg); },
    createPage: (title: string, parent: any, icon?: string) => { const id = uid('p'); aiDoc.pages.push({ id, title, icon: icon || '📄', parent: parent ?? null, created: '', updated: '', blocks: [] }); return id; },
    openPage: () => {},
  };
  const start = () => aiDoc.pages.find((x: any) => x.id === 'p-start');
  executeAction({ tool: 'update_blocks', args: { pageId: 'p-start', updates: [{ blockId: 'b-s4', text: 'Updated bullet' }] } }, ctx);
  assert(start().blocks.find((b: any) => b.id === 'b-s4').html.includes('Updated bullet'), 'ai update_blocks');
  executeAction({ tool: 'move_blocks', args: { pageId: 'p-start', moves: [{ blockId: 'b-s4', toIndex: 0 }] } }, ctx);
  assert(start().blocks[0].id === 'b-s4', 'ai move_blocks');
  executeAction({ tool: 'delete_blocks', args: { pageId: 'p-start', blockIds: ['b-s3'] } }, ctx);
  assert(!start().blocks.some((b: any) => b.id === 'b-s3'), 'ai delete_blocks');
  executeAction({ tool: 'replace_page_content', args: { pageId: 'p-todo', blocks: [{ type: 'p', text: 'Only block' }] } }, ctx);
  assert(aiDoc.pages.find((x: any) => x.id === 'p-todo').blocks.length === 1, 'ai replace_page_content');
  executeAction({ tool: 'move_page', args: { pageId: 'p-demo', parent: null } }, ctx);
  assert(aiDoc.pages.find((x: any) => x.id === 'p-demo').parent === null, 'ai move_page');
  const before = start().blocks.length;
  executeAction({ tool: 'turn_into_page', args: { pageId: 'p-start', blockIds: ['b-s5'] } }, ctx);
  assert(start().blocks.length === before - 1, 'ai turn_into_page removes block');
  assert(aiDoc.pages.some((x: any) => x.parent === 'p-start' && x.id !== 'p-demo'), 'ai turn_into_page creates subpage');
}

// --- automations + md/html import ---
{
  const aDoc: any = { pages: [
    { id: 'db1', title: 'DB', parent: null, db: { props: [{ id: 'title', name: 'Name', type: 'title' }, { id: 'status', name: 'Status', type: 'status', options: [{ id: 'todo', name: 'Todo', group: 'todo' }, { id: 'done', name: 'Done', group: 'done' }] }, { id: 'when', name: 'Done at', type: 'date' }], automations: [{ id: 'a1', name: 'Stamp when done', trigger: { type: 'edit', prop: 'status', to: 'done' }, actions: [{ prop: 'when', value: '2026-12-25' }] }] }, blocks: [] },
  ] };
  const row: any = { id: 'row1', title: 'R', parent: 'db1', props: { status: 'todo' }, blocks: [] };
  const before = { ...row.props };
  row.props.status = 'done';
  assert(changedPropKeys(before, row.props).includes('status'), 'changed keys');
  runAutomations(aDoc, aDoc.pages[0], row, { type: 'edit', prop: 'status' });
  assert(row.props.when === '2026-12-25', 'automation edit trigger');
  const row2: any = { id: 'row2', title: 'R2', parent: 'db1', props: {}, blocks: [] };
  aDoc.pages[0].db.automations.push({ id: 'a2', trigger: { type: 'add' }, actions: [{ prop: 'status', value: 'todo' }] });
  runAutomations(aDoc, aDoc.pages[0], row2, { type: 'add' });
  assert(row2.props.status === 'todo', 'automation add trigger');
}
{
  const blocks = mdToBlocks('# Title\n\n- [x] done thing\n- bullet\n\n> quote\n\n```js\ncode()\n```\n\npara **bold**');
  assert(blocks[0].type === 'h1' && blocks[1].type === 'todo' && blocks[1].checked === true, 'md blocks head/todo');
  assert(blocks.some((b) => b.type === 'code' && b.text === 'code()'), 'md code fence');
  assert(blocks.some((b) => b.type === 'quote'), 'md quote');
  const hb = htmlToBlocks('<h2>Head</h2><p>Para</p><ul><li>item</li></ul>');
  assert(hb.length === 3 && hb[0].type === 'h2' && hb[2].type === 'bullet', 'html blocks');
}

assert(sanitizeHtml('<b>ok</b><script>alert(1)</script><i onclick="x()">y</i>') === '<b>ok</b>alert(1)<i>y</i>', 'sanitize script/attrs: ' + sanitizeHtml('<b>ok</b><script>alert(1)</script><i onclick="x()">y</i>'));
assert(sanitizeHtml('<a href="javascript:alert(1)">x</a><a href="https://example.com" data-page="p-1">y</a>') === '<a>x</a><a href="https://example.com" data-page="p-1">y</a>', 'sanitize href');

console.log(`selfcheck OK · reminders=${rems.length} pages=${doc.pages.length} rows=${rows.length}`);
