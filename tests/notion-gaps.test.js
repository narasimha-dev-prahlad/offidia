// Filling gaps vs Notion: feed view · gallery card size · page customization (backlinks · page comments) · DB automations ·
// Word (.docx) · Evernote (.enex) import · custom emoji
const H = require('./lib/harness'), { ok, eq } = H
const fs = require('fs'), path = require('path'), crypto = require('crypto')

// ---- Test files: uncompressed zip, docx, enex ----
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0 } return t })()
const crc32 = (b) => { let c = 0xffffffff; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }
function zipStore(files) {
  const parts = [], central = []
  let off = 0
  for (const [name, data] of Object.entries(files)) {
    const nb = Buffer.from(name, 'utf8'), db = Buffer.isBuffer(data) ? data : Buffer.from(data, 'utf8'), crc = crc32(db)
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0x800, 6); lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(db.length, 18); lh.writeUInt32LE(db.length, 22); lh.writeUInt16LE(nb.length, 26)
    parts.push(lh, nb, db)
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(0x800, 8); ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(db.length, 20); ch.writeUInt32LE(db.length, 24); ch.writeUInt16LE(nb.length, 28); ch.writeUInt32LE(off, 42)
    central.push(ch, nb)
    off += 30 + nb.length + db.length
  }
  const cd = Buffer.concat(central), end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Object.keys(files).length, 8); end.writeUInt16LE(Object.keys(files).length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16)
  return Buffer.concat([...parts, cd, end])
}
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAFklEQVR4nGP8z8DwnwEIGBkZGRkYGAAvBwME1pV1RwAAAABJRU5ErkJggg==', 'base64')
const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"'
const P = (style, runs, num) => `<w:p><w:pPr>${style ? `<w:pStyle w:val="${style}"/>` : ''}${num ? `<w:numPr><w:ilvl w:val="${num[1]}"/><w:numId w:val="${num[0]}"/></w:numPr>` : ''}</w:pPr>${runs}</w:p>`
const R = (t, pr = '') => `<w:r>${pr ? `<w:rPr>${pr}</w:rPr>` : ''}<w:t xml:space="preserve">${t}</w:t></w:r>`
const docXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${W}><w:body>
${P('Title', R('Word Title'))}
${P('Heading1', R('First sheet'))}
${P('', R('Medium ') + R('Bold', '<w:b/>') + R(' ') + R('Italic', '<w:i/>') + R(' ') + R('Underline', '<w:u w:val="single"/>') + R(' ') + R('Cancel', '<w:strike/>') + R(' ') + R('Highlight', '<w:highlight w:val="yellow"/>') + R(' ') + `<w:hyperlink r:id="rId5">${R('Link')}</w:hyperlink>`)}
${P('', '')}
${P('', R('Heading 1'), [1, 0])}
${P('', R('Heading 1-1'), [1, 1])}
${P('', R('Heading 2'), [1, 0])}
${P('', R('Number 1'), [2, 0])}
${P('', R('Number 2'), [2, 0])}
<w:tbl><w:tr><w:trPr><w:tblHeader/></w:trPr><w:tc>${P('', R('Name'))}</w:tc><w:tc>${P('', R('Value'))}</w:tc></w:tr><w:tr><w:tc>${P('', R('A'))}</w:tc><w:tc>${P('', R('1'))}</w:tc></w:tr></w:tbl>
${P('', `<w:r><w:drawing><wp:inline><a:graphic><a:graphicData><pic:pic><pic:blipFill><a:blip r:embed="rId6"/></pic:blipFill></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`)}
${P('HTMLPreformatted', R('let a = 1'))}
${P('HTMLPreformatted', R('let b = 2'))}
${P('Quote', R('QuoteOne character'))}
<w:sectPr/></w:body></w:document>`
const DOCX = zipStore({
  '[Content_Types].xml': '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>',
  'word/document.xml': docXml,
  'word/_rels/document.xml.rels': '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId5" Type="hyperlink" Target="https://example.com/a" TargetMode="External"/><Relationship Id="rId6" Type="image" Target="media/image1.png"/></Relationships>',
  'word/styles.xml': `<?xml version="1.0"?><w:styles ${W}><w:style w:styleId="Title"><w:name w:val="Title"/></w:style><w:style w:styleId="Heading1"><w:name w:val="heading 1"/></w:style><w:style w:styleId="Quote"><w:name w:val="Quote"/></w:style><w:style w:styleId="HTMLPreformatted"><w:name w:val="HTML Preformatted"/></w:style></w:styles>`,
  'word/numbering.xml': `<?xml version="1.0"?><w:numbering ${W}><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/></w:lvl><w:lvl w:ilvl="1"><w:numFmt w:val="bullet"/></w:lvl></w:abstractNum><w:abstractNum w:abstractNumId="1"><w:lvl w:ilvl="0"><w:numFmt w:val="decimal"/></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num></w:numbering>`,
  'word/media/image1.png': PNG,
  'docProps/core.xml': '<?xml version="1.0"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Word Document</dc:title></cp:coreProperties>',
})
const md5 = crypto.createHash('md5').update(PNG).digest('hex')
const ENEX = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE en-export SYSTEM "http://xml.evernote.com/pub/evernote-export4.dtd">
<en-export><note><title>SheetViews</title><content><![CDATA[<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE en-note SYSTEM "http://xml.evernote.com/pub/enml2.dtd"><en-note><div>Today things to buy</div><div><en-todo checked="true"/>Milk</div><div><en-todo checked="false"/>Bread</div><div><en-media hash="${md5}" type="image/png"/></div><div style="-en-codeblock:true"><div>x = 1</div><div>y = 2</div></div></en-note>]]></content>
<resource><data encoding="base64">${PNG.toString('base64')}</data><mime>image/png</mime><resource-attributes><file-name>pic.png</file-name></resource-attributes></resource></note>
<note><title>Second Note</title><content><![CDATA[<en-note><div><b>Bold</b> text</div></en-note>]]></content></note></en-export>`

;(async () => {
  fs.writeFileSync(H.tmp('Report.docx'), DOCX)
  fs.writeFileSync(H.tmp('Notebook.enex'), ENEX)
  const { browser, page, errs } = await H.open({ edit: true })
  const ev = (f, a) => page.evaluate(f, a)
  const doc = () => ev(() => window.offidia.doc())
  const load = async (d, at = d.home) => { await ev(([d, at]) => { window.offidia.loadDoc(d); location.hash = '#p/' + at }, [d, at]); await page.waitForTimeout(80) }
  const pageOf = async (id) => (await doc()).pages.find((p) => p.id === id)
  const byTitle = async (t) => (await doc()).pages.find((p) => p.title === t)

  // ---------- Database setup: status · checkbox · date · text ----------
  const DB = {
    format: 'offidia/notes', version: 1, title: 'Gap', home: 'home',
    pages: [
      { id: 'home', title: 'Home', parent: null, blocks: [{ id: 'hb1', type: 'p', html: 'Here DB' }, { id: 'hb2', type: 'database', db: 'db1' }] },
      { id: 'db1', title: 'Day', parent: 'home', blocks: [], db: {
        props: [{ id: 'title', name: 'Name', type: 'title' },
          { id: 'st', name: 'Status', type: 'status', options: [{ id: 'o1', name: 'Not started', color: 'default', group: 'todo' }, { id: 'o2', name: 'In progress', color: 'blue', group: 'doing' }, { id: 'o3', name: 'Done', color: 'green', group: 'done' }] },
          { id: 'ck', name: 'End', type: 'checkbox' }, { id: 'dt', name: 'Finished date', type: 'date' }, { id: 'tx', name: 'Memo', type: 'text' }],
        views: [{ id: 'v1', name: 'Table', type: 'table' }, { id: 'v2', name: 'Feed', type: 'feed' }, { id: 'v3', name: 'Gallery', type: 'gallery' }] } },
      { id: 'r1', title: 'First task', parent: 'db1', props: { st: 'o1' }, blocks: [{ id: 'r1b1', type: 'h2', html: 'Body text Title' }, { id: 'r1b2', type: 'bullet', html: 'An item' }, { id: 'r1b3', type: 'p', html: 'Link <a href="#p/home" data-page="home">Home</a>' }] },
      { id: 'r2', title: 'Second Task', parent: 'db1', props: { st: 'o2', tx: 'Memo text' }, blocks: [] },
    ],
  }
  await load(DB)
  const dbRoot = '.blk[data-type=database] .db'

  // ---------- Feed view ----------
  await page.click(`${dbRoot} .db-tab:has-text("Feed")`)
  await page.waitForSelector(`${dbRoot} .db-feed .db-fcard`)
  eq('Feed: 2 cards', await page.locator(`${dbRoot} .db-fcard`).count(), 2)
  ok((await page.textContent(`${dbRoot} .db-fcard[data-row="r1"] .fd-body`)).includes('Body text Title'), 'Feed: renders the body')
  ok(await ev(() => { const b = document.querySelector('.db-fcard[data-row="r1"] .fd-body'); return b.inert && !b.querySelector('[data-id]') && !b.querySelector('[contenteditable]') }), 'Feed: body is read-only (no data-id/contenteditable, inert)')
  ok(await ev(() => !document.querySelector('.db-fcard[data-row="r2"] .fd-body')), 'Feed: empty body is not rendered')
  ok((await page.textContent(`${dbRoot} .db-fcard[data-row="r2"] .fd-props`)).includes('Memo text'), 'Feed: properties with values are visible')
  ok(await ev(() => { const rows = [...document.querySelectorAll('.blocks .blk[data-id]')].map((r) => r.dataset.id); return rows.includes('hb1') && !rows.includes('r1b1') }), 'Rows inside the feed do not count as current-page blocks')
  // Block selection (Ctrl+A twice) does not grab feed rows
  await page.click('.blk[data-id="hb1"] .txt')
  await page.keyboard.press('Control+a'); await page.keyboard.press('Control+a')
  ok(await ev(() => !document.querySelector('.fd-body .bsel')), 'Feed rows do not mix into the total block selection')
  await page.keyboard.press('Escape')
  // View settings: hide body
  await page.click(`${dbRoot} .db-tab.on`)
  await page.waitForSelector('.dbpop .vpop')
  await page.click('.dbpop [data-setting="layout"]')
  await page.waitForSelector('.vsettings-back')
  await page.click('.dbpop label:has-text("Show note content") input')
  await page.waitForTimeout(60)
  eq('Feed: body hidden saved', (await pageOf('db1')).db.views.find((v) => v.id === 'v2').feed, { body: false })
  ok(await ev(() => !document.querySelector('.db-feed .fd-body')), 'Feed: hidden body reflected')
  await page.keyboard.press('Escape')
  // Clicking a card opens the row
  await page.click(`${dbRoot} .db-fcard[data-row="r2"] .fd-head`)
  await page.waitForFunction(() => [...document.querySelectorAll('.page-title')].some((t) => t.textContent === 'Second Task'))
  ok(true, 'Feed: clicking a card opens the row')
  await page.keyboard.press('Escape')
  await page.waitForTimeout(100)

  // ---------- Gallery card size ----------
  await load(DB)
  await page.click(`${dbRoot} .db-tab:has-text("Gallery")`)
  await page.waitForSelector(`${dbRoot} .db-gallery .db-gcard`)
  const w0 = await ev(() => document.querySelector('.db-gallery .db-gcard').getBoundingClientRect().width)
  await page.click(`${dbRoot} .db-tab.on`)
  await page.waitForSelector('.dbpop .vpop')
  await page.click('.dbpop [data-setting="layout"]')
  await page.waitForSelector('.vsettings-back')
  await page.selectOption('.dbpop label:has-text("Card size") select', 'small')
  await page.waitForTimeout(60)
  eq('Gallery: Card size save', (await pageOf('db1')).db.views.find((v) => v.id === 'v3').card, 'small')
  await page.keyboard.press('Escape')
  const w1 = await ev(() => document.querySelector('.db-gallery .db-gcard').getBoundingClientRect().width)
  ok(w1 < w0, 'Gallery: Small narrows the cards', [w0, w1])

  // ---------- Automations ----------
  await load(DB)
  await page.click(`${dbRoot} .db-tab:has-text("Table")`) // View select is screen state, so the previous Gallery remains
  await page.waitForSelector(`${dbRoot} .db-table`)
  ok(await page.isVisible(`${dbRoot} .db-auto`), 'Automations: ⚡ button in the DB bar')
  await page.click(`${dbRoot} .db-auto`)
  await page.waitForSelector('.dbpop .auto-pop')
  await page.click('.dbpop .pb:has-text("New automation")')
  await page.waitForSelector('.dbpop .auto-edit')
  await page.fill('.dbpop .auto-name', 'Done Processing')
  await page.keyboard.press('Enter')
  await page.selectOption('.dbpop .auto-edit label:has(.lb:text-is("Trigger")) select', 'edit')
  await page.selectOption('.dbpop .auto-edit label:has(.lb:text-is("Property")) select', 'ck')
  await page.selectOption('.dbpop .auto-edit label:has(.lb:text-is("Changed to")) select', '1')
  await page.selectOption('.dbpop .auto-act select >> nth=0', 'st')
  await page.selectOption('.dbpop .auto-act select >> nth=1', 'o3')
  await page.click('.dbpop .pb:has-text("Add an action")')
  await page.selectOption('.dbpop .auto-act >> nth=1 >> select >> nth=0', 'dt')
  await page.waitForTimeout(60)
  let au = (await pageOf('db1')).db.automations
  eq('Automations: model', au && au.map((a) => ({ name: a.name, trigger: a.trigger, actions: a.actions })), [{ name: 'Done Processing', trigger: { type: 'edit', prop: 'ck', to: true }, actions: [{ prop: 'st', value: 'o3' }, { prop: 'dt', now: true }] }])
  await page.keyboard.press('Escape')
  // Checking sets status = done, date = today
  const today = await ev(() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` })
  await page.click(`${dbRoot} .db-table [data-row="r1"][data-prop="ck"]`)
  await page.waitForTimeout(80)
  let r1 = await pageOf('r1')
  ok(r1.props.ck === true && r1.props.st === 'o3' && r1.props.dt === today, 'Automations: Checked → Status Done · Today Date', r1.props)
  await page.keyboard.press('Control+z')
  await page.waitForTimeout(80)
  r1 = await pageOf('r1')
  ok(!r1.props.ck && r1.props.st === 'o1' && !r1.props.dt, 'Automations: one undo reverts everything together', r1.props)
  // Does not run when changing to another value (unchecking)
  await ev(() => { const d = window.offidia.doc(); const r = d.pages.find((p) => p.id === 'r2'); r.props.ck = true; window.offidia.loadDoc(d); location.hash = '#p/home' })
  await page.waitForTimeout(80)
  await page.click(`${dbRoot} .db-table [data-row="r2"][data-prop="ck"]`)
  await page.waitForTimeout(80)
  const r2 = await pageOf('r2')
  ok(!r2.props.ck && r2.props.st === 'o2', 'Automations: does not run when the Where value does not match', r2.props)
  // Page-added trigger + disabling
  await ev(() => { const d = window.offidia.doc(); d.pages.find((p) => p.id === 'db1').db.automations.push({ id: 'a2', name: 'New task', trigger: { type: 'add' }, actions: [{ prop: 'tx', value: 'Auto Memo' }] }); window.offidia.loadDoc(d); location.hash = '#p/home' })
  await page.waitForTimeout(80)
  await page.click(`${dbRoot} .db-bar-menu`); await page.locator('.menu .item:has-text("New")').first().click()
  await page.keyboard.press('Escape')
  await page.waitForTimeout(80)
  let rows = (await doc()).pages.filter((p) => p.parent === 'db1')
  ok(rows.length === 3 && rows.some((r) => r.props && r.props.tx === 'Auto Memo' && r.id !== 'r1' && r.id !== 'r2'), 'Automations: new row → memo filled', rows.map((r) => r.props))
  await page.click(`${dbRoot} .db-auto`)
  await page.waitForSelector('.dbpop .auto-item')
  eq('Automations: 2 in the list', await page.locator('.dbpop .auto-item').count(), 2)
  await page.click('.dbpop .auto-item:has-text("New task") input[type=checkbox]')
  await page.waitForTimeout(60)
  ok((await pageOf('db1')).db.automations.find((a) => a.id === 'a2').off === true, 'Automations: turn off save')
  await page.keyboard.press('Escape')
  await page.click(`${dbRoot} .db-bar-menu`); await page.locator('.menu .item:has-text("New")').first().click()
  await page.keyboard.press('Escape')
  await page.waitForTimeout(80)
  rows = (await doc()).pages.filter((p) => p.parent === 'db1')
  ok(rows.length === 4 && rows.filter((r) => r.props && r.props.tx === 'Auto Memo').length === 1, 'Automations: disabled automation does not run')
  // Normalization: actions pointing at missing properties are dropped; re-normalizing gives the same result
  const norm = await ev(() => { const d = window.offidia.doc(); const db = d.pages.find((p) => p.id === 'db1').db; db.automations.push({ id: 'bad', trigger: { type: 'edit', prop: 'nope' }, actions: [{ prop: 'st', value: 'o1' }] }, { id: 'bad2', trigger: { type: 'add' }, actions: [{ prop: 'nope', value: 1 }] }); window.offidia.loadDoc(d); const a = window.offidia.doc(); window.offidia.loadDoc(a); return [a.pages.find((p) => p.id === 'db1').db.automations.map((x) => x.id), JSON.stringify(window.offidia.doc().pages.find((p) => p.id === 'db1').db) === JSON.stringify(a.pages.find((p) => p.id === 'db1').db)] })
  eq('Automations: invalid automations dropped in normalization · idempotent', norm, [[(await pageOf('db1')).db.automations[0].id, 'a2'], true])

  // ---------- Page customization: backlinks · page comments ----------
  await load({ format: 'offidia/notes', version: 1, title: 't', home: 'a', pages: [
    { id: 'a', title: 'A', parent: null, blocks: [{ id: 'ab', type: 'p', html: 'Body text' }] },
    { id: 'b', title: 'B', parent: null, blocks: [{ id: 'bb', type: 'p', html: '<a href="#p/a" data-page="a">A</a> Link' }] }] })
  // No button row above the title: Add icon · Add cover · Add comment · page reminder · backlinks are in the ⋯ menu
  ok((await page.locator('.page-tools').count()) === 0, 'Button row: none above the Title')
  await page.click('button[title="More"]')
  for (const t of ['Add icon', 'Add cover', 'Add comment', 'Add note reminder', 'backlink']) ok((await page.locator('.menu .item', { hasText: t }).count()) >= 1, '⋯ menu item: ' + t)
  await page.keyboard.press('Escape')
  ok(!(await page.isVisible('.backlinks')), 'Backlinks: collapsed by default, only in the ⋯ menu')
  ok(!(await page.isVisible('.cm-page')), 'Page comment box: closed by default')
  // Expanding via the backlinks menu item shows the list under the title (collapse again with the head button)
  await page.click('button[title="More"]')
  await page.click('.menu .item:has-text("1 backlink")')
  ok(await page.isVisible('.backlinks .bl-list'), 'Backlinks: expanded from menu → list, button moves to the list head')
  await page.click('.backlinks .bl-toggle')
  ok(!(await page.isVisible('.backlinks')), 'Backlinks: collapsed again from the list head')
  // Add comment: box opens, and clicking elsewhere while empty closes it
  await page.click('button[title="More"]')
  await page.click('.menu .item:has-text("Add comment")')
  ok(await ev(() => !!document.activeElement.closest('.cm-page > .cm-compose')), 'Add comment: box opens under the Title and takes focus')
  await page.click('.blk[data-id="ab"] .txt'); await page.waitForTimeout(80)
  ok(!(await page.isVisible('.cm-page')), 'Add comment: closes when leaving it empty')
  await page.click('button[title="More"]')
  await page.click('.menu .item:has-text("Customize note")')
  await page.click('.menu .item:has-text("Show expanded")')
  eq('Backlinks: Show expanded save', (await pageOf('a')).backlinks, 'open')
  ok(await page.isVisible('.backlinks .bl-list'), 'Backlinks: expanded shows the list')
  await page.click('.menu .item:has-text("Hide") >> nth=0')
  ok(!(await page.isVisible('.backlinks')), 'Backlinks: Hide')
  await page.click('.menu .item:has-text("Hide") >> nth=1')
  eq('Page Comment Hide save', (await pageOf('a')).discussion, 'off')
  await page.click('button[title="More"]')
  ok((await page.locator('.menu .item', { hasText: 'Add comment' }).count()) === 0, 'Page Comment hidden → no Add comment in menu')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  const rt = await ev(() => { const d = window.offidia.doc(); d.pages[0].backlinks = 'weird'; d.pages[0].discussion = 'on'; window.offidia.loadDoc(d); const p = window.offidia.doc().pages[0]; return [p.backlinks, p.discussion] })
  eq('Customize page: unknown values dropped in normalization', rt, [null, null].map(() => undefined))

  // ---------- Word · Evernote import ----------
  await load({ format: 'offidia/notes', version: 1, title: 'Empty', home: 'z', pages: [{ id: 'z', title: 'Empty Page', parent: null, blocks: [{ id: 'zb', type: 'p', html: '' }] }] })
  await page.click('.ws-name')
  await page.click('.menu .item:has-text("Import")')
  await page.waitForSelector('.modal .x-form')
  ok((await page.textContent('.modal .x-form')).includes('Word (.docx)'), 'Import guidance mentions Word · Evernote')
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('.modal .acts button.primary')])
  await chooser.setFiles([H.tmp('Report.docx'), H.tmp('Notebook.enex')])
  await page.waitForSelector('.modal:has-text("Import complete")')
  const doneText = await page.textContent('.modal')
  await ev(() => { const b = [...document.querySelectorAll('.modal .acts button')].find((x) => x.textContent === 'OK'); if (b) b.click() })
  const wd = await byTitle('Word Document')
  ok(!!wd, 'Word: document title (properties) becomes a page', doneText)
  if (wd) {
    const t = (b) => (b.html || b.text || '').replace(/<[^>]+>/g, '')
    const types = wd.blocks.map((b) => b.type + (b.indent ? '@' + b.indent : '')).join(',')
    eq('Word: block structure', types, 'h1,h1,p,bullet,bullet@1,bullet,number,number,table,image,code,quote')
    const para = wd.blocks[2].html
    ok(/<b>Bold<\/b>/.test(para) && /<i>Italic<\/i>/.test(para) && /<u>Underline<\/u>/.test(para) && /<s>Cancel<\/s>/.test(para) && /<mark>Highlight<\/mark>/.test(para) && /<a href="https:\/\/example\.com\/a">Link<\/a>/.test(para), 'Word: inline formatting and links', para)
    const tb = wd.blocks.find((b) => b.type === 'table')
    ok(tb && tb.hrow && JSON.stringify(tb.rows) === JSON.stringify([['Name', 'Value'], ['A', '1']]), 'Word: table (header row)', tb)
    const im = wd.blocks.find((b) => b.type === 'image')
    ok(im && /^asset:/.test(im.src), 'Word: images become assets', im)
    const code = wd.blocks.find((b) => b.type === 'code')
    eq('Word: consecutive code paragraphs become one code block', code && code.text, 'let a = 1\nlet b = 2')
    eq('Word: Title-style text', t(wd.blocks[0]), 'Word Title')
  }
  const nb = await byTitle('Notebook'), n1 = await byTitle('SheetViews'), n2 = await byTitle('Second Note')
  ok(nb && n1 && n2 && n1.parent === nb.id && n2.parent === nb.id, 'Evernote: notes under the notebook page', [nb && nb.id, n1 && n1.parent, n2 && n2.parent])
  if (n1) {
    const todos = n1.blocks.filter((b) => b.type === 'todo')
    ok(todos.length === 2 && todos[0].checked === true && !todos[1].checked && /Milk/.test(todos[0].html) && /Bread/.test(todos[1].html), 'Evernote: to-do boxes', todos)
    const im = n1.blocks.find((b) => b.type === 'image')
    ok(im && /^asset:/.test(im.src), 'Evernote: attachment images (found by MD5 hash)', n1.blocks.map((b) => b.type))
    const code = n1.blocks.find((b) => b.type === 'code')
    eq('Evernote: Code Blocks', code && code.text, 'x = 1\ny = 2')
  }
  if (n2) ok(/<b>Bold<\/b>/.test(n2.blocks[0].html), 'Evernote: formatting', n2.blocks)
  await page.keyboard.press('Control+z')
  await page.waitForTimeout(100)
  ok((await doc()).pages.length === 1, 'Import: restored with one undo')

  // ---------- Custom emoji ----------
  fs.writeFileSync(H.tmp('logo.png'), PNG)
  await load({ format: 'offidia/notes', version: 1, title: 'e', home: 'e1', pages: [{ id: 'e1', title: 'Emoji', parent: null, blocks: [{ id: 'eb', type: 'p', html: '' }] }] })
  await page.click('button[title="More"]')
  await page.click('.menu .item:has-text("Add icon")')
  await page.waitForSelector('.menu.epick .ep-custom .ep-add')
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('.menu.epick .ep-custom .ep-add')])
  await fc.setFiles(H.tmp('logo.png'))
  await page.waitForSelector('.dbpop .pq')
  eq('Custom emoji: name suggested from file name', await page.inputValue('.dbpop .pq'), 'logo')
  await page.fill('.dbpop .pq', 'company-logo')
  await page.keyboard.press('Enter')
  await page.waitForTimeout(80)
  let d = await doc()
  ok(Array.isArray(d.emojis) && d.emojis.length === 1 && d.emojis[0].name === 'company-logo' && /^asset:/.test(d.emojis[0].src) && d.assets[d.emojis[0].src.slice(6)], 'Custom emoji: saved in the document', d.emojis)
  await page.click('button[title="More"]')
  await page.click('.menu .item:has-text("Add icon")')
  await page.waitForSelector('.menu.epick input')
  await page.keyboard.type('Company')
  await page.waitForSelector('.menu.epick .ep-custom button[data-emoji="company-logo"]')
  await page.keyboard.press('Enter')
  await page.waitForTimeout(80)
  d = await doc()
  ok(d.pages[0].icon === d.emojis[0].src && (await page.isVisible('.page-icon img')), 'Custom emoji: found by search as a page icon')
  // The asset stays in the saved copy (the emoji list uses it even after removal from the icon)
  await ev(() => { const x = window.offidia.doc(); x.pages[0].icon = ''; window.offidia.loadDoc(x) })
  const kept = await ev(() => { const html = window.offidia.serialize(); const key = window.offidia.doc().emojis[0].src.slice(6); return html.includes('"' + key + '"') })
  ok(kept, 'Custom emoji: image asset kept in saved copy even when not used as an icon')
  // Right-click → Delete
  await page.click('button[title="More"]')
  await page.click('.menu .item:has-text("Add icon")')
  await page.waitForSelector('.menu.epick .ep-custom button[data-emoji]')
  await page.click('.menu.epick .ep-custom button[data-emoji]', { button: 'right' })
  await page.click('.menu .item:has-text("Delete")')
  ok(!(await doc()).emojis, 'Custom emoji: Delete')

  ok(errs.length === 0, 'No page errors', errs)
  await browser.close()
  process.exit(H.fails() ? 1 : 0)
})().catch((e) => { console.log('FAIL exception: ' + (e && e.stack || e)); process.exit(1) })
