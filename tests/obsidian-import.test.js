// Obsidian vault import: folder picker (webkitRelativePath) · vault zip · folder drag-and-drop (webkitGetAsEntry).
// Checks: .obsidian and .trash are skipped, file name becomes the title (a first-line heading is removed only when identical), folder notes, [[wikilinks]] (aliases · headings · name lookup ·
// frontmatter aliases · missing notes · \| in tables), code left as is, ==highlight==, %%comments%% · ^block ids, callouts (per-kind icon and color, fold markers,
// no title, nested callouts), attachment embeds (image widths · inline images · PDF · audio, lookup by name, embedded once only), note embeds → mentions,
// canvas and Excalidraw show a warning, unused attachments become one line, one Undo, and in non-vault Markdown %% and ^ stay as text.
const H = require('./lib/harness'), { ok, eq } = H
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
const b64 = (s) => Buffer.from(s).toString('base64')
const HOME = `---
aliases: [Starts with, Start]
tags: [a]
---
# Welcome
Intro [[Projects/Alpha|Alpha Project]], [[Beta]], [[Missing note]], [[#Section]] and [[Start]].
A ==highlight== and %%hidden comment%% visible end ^abc123
Code \`[[not a link]]\` and \`==not==\`.

> [!warning] Caution
> First line **Bold**
> - List One
> > [!tip]
> > Inner tip

> [!faq]- Folded question
> Answer

> [!info]

> Just Quote

Text with image ![[pic.png|120]] inline.
![[pic.png]]
![[doc.pdf]]
![[song.mp3]]
![[Beta]]
![[Projects/Alpha#Goals]]

%%
multi-line comment
%%

\`\`\`js
const a = [[1]] // ==x== %%y%%
\`\`\`

| a | b |
|---|---|
| [[Beta\\|Rain]] | ![[pic.png]] |

## Section
end`
const VAULT = {
  'Vault/.obsidian/app.json': b64('{"attachmentFolderPath":"attachments"}'),
  'Vault/.obsidian/workspace.json': b64('{}'),
  'Vault/.trash/Old.md': b64('# Old'),
  'Vault/Home.md': b64(HOME),
  'Vault/Beta.md': b64('# Beta\nBeta body links back to [[Start|Earliest]].'),
  'Vault/Projects/Projects.md': b64('Projects index: [[Alpha]]'),
  'Vault/Projects/Alpha.md': b64('# Different heading\nalpha body\n\n![[attachments/pic.png]]'),
  'Vault/Projects/Sub/Gamma.md': b64('Gamma finds [[Alpha]] by name.'),
  'Vault/Notes/Note C.md': b64('just text'),
  'Vault/attachments/pic.png': PNG,
  'Vault/attachments/doc.pdf': b64('%PDF-1.4\n%%EOF\n'),
  'Vault/attachments/song.mp3': b64('ID3fake'),
  'Vault/attachments/unused.bin': b64('xx'),
  'Vault/Board.canvas': b64('{"nodes":[]}'),
  'Vault/Drawing.excalidraw.md': b64('---\nexcalidraw-plugin: parsed\n---\n# Drawing\n'),
}

;(async () => {
  const T = await H.open({ kind: 'empty+hook', edit: true })
  const { page } = T
  const ev = (s) => page.evaluate((x) => window.__ev(x), s)
  const doc = () => page.evaluate(() => window.offidia.doc())
  // When the import result window appears, click "OK" to close it
  const closer = () => page.evaluate(() => { window.__closer = setInterval(() => { const b = [...document.querySelectorAll('.modal .acts button')].find((x) => x.textContent === 'OK'); if (b) b.click() }, 50) })
  await closer()
  const n0 = (await doc()).pages.length

  // ---- 1) Folder picker: webkitRelativePath per file ----
  const r1 = await page.evaluate(async (vault) => {
    const files = Object.entries(vault).map(([path, data]) => {
      const f = new File([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], path.split('/').pop())
      Object.defineProperty(f, 'webkitRelativePath', { value: path })
      return f
    })
    return window.offidia.importFiles(files)
  }, VAULT)
  eq('folder: counts (the chosen folder is a page too)', r1 && [r1.pages, r1.images, r1.files, r1.obsidian], [9, 1, 2, true])
  const sk = (r1 && r1.skipped) || []
  ok(sk.length === 3 && sk.some((s) => /Board\.canvas — Obsidian canvases could not be imported/.test(s)) && sk.some((s) => /Drawing\.excalidraw\.md — Excalidraw drawings can't be imported/.test(s)) &&
    sk.some((s) => /^1 attachments aren't used by any note and were not imported: .*unused\.bin$/.test(s)), 'folder: canvas · Excalidraw · unused attachment are reported, .obsidian/.trash silently skipped', sk)
  const d1 = await doc()
  const fresh = d1.pages.slice(n0)
  const P = (t) => fresh.find((p) => p.title === t)
  const vault = P('Vault'), home = P('Home'), beta = P('Beta'), proj = P('Projects'), alpha = P('Alpha'), sub = P('Sub'), gamma = P('Gamma'), notes = P('Notes'), noteC = P('Note C')
  ok(vault && home && beta && proj && alpha && sub && gamma && notes && noteC && !P('Old') && !P('Drawing') && !P('Welcome'), 'folder: titles are file names (no trash)', fresh.map((p) => p.title))
  eq('folder: the chosen folder is the top page; tree below it as on disk (folder note is the folder page)', [vault.parent, home.parent, beta.parent, proj.parent, alpha.parent, sub.parent, gamma.parent, noteC.parent],
    [null, vault.id, vault.id, vault.id, proj.id, proj.id, sub.id, notes.id])
  ok(vault.folder === true && vault.blocks.length === 0, 'folder: the top page is a pure container (contents derived, no kid blocks)', [vault.folder, vault.blocks.length])
  const B = home.blocks
  const txt = (b) => (b && b.html) || ''
  eq('title: a first heading that differs from the file name stays as a heading', [B[0].type, B[0].html], ['h1', 'Welcome'])
  const intro = txt(B[1]), [l1, l2, l3] = intro.split('<br>')
  const ment = (id) => `data-page="${id}"`
  ok(intro.split('<br>').length === 3, 'vault: lines without a blank line between are line breaks in one paragraph', intro)
  ok(l1.includes(ment(alpha.id)) && intro.includes(ment(beta.id)) && intro.includes('Missing note') && !intro.includes('Missing note</a>') &&
    intro.includes('Section') && (l1.match(new RegExp(ment(home.id), 'g')) || []).length === 1 && !l1.includes('[['), 'wikilinks: alias · name · missing → text · heading → text · frontmatter alias', l1)
  eq('highlight, comment and block id', l2, 'A <mark>highlight</mark> and visible end')
  ok(l3.includes('<code>[[not a link]]</code>') && l3.includes('<code>==not==</code>'), 'inline code is left alone', l3)
  const call = B.findIndex((b) => b.type === 'callout')
  const c1 = B[call]
  eq('callout: icon · color · title', [c1.icon, c1.color, c1.html], ['icon:triangle-exclamation-point:orange', 'orange_bg', '<b>Caution</b>'])
  eq('callout: body is indented under it (nested callout without a title takes its first line)', B.slice(call + 1, call + 4).map((b) => [b.type, b.indent || 0, b.html, b.icon || '']),
    [['p', 1, 'First line <b>Bold</b>', ''], ['bullet', 1, 'List One', ''], ['callout', 1, 'Inner tip', 'icon:flame:green']])
  const c2 = B[call + 4], c3 = B[call + 6]
  eq('callout: folded marker, alias type, empty body', [c2.type, c2.icon, c2.html, B[call + 5].html, B[call + 5].indent, c3.type, c3.icon, c3.html],
    ['callout', 'icon:circle-question-mark:yellow', '<b>Folded question</b>', 'Answer', 1, 'callout', 'icon:info:blue', 'Info'])
  eq('plain quote stays a quote', [B[call + 7].type, B[call + 7].html], ['quote', 'Just Quote'])
  const rest = B.slice(call + 8)
  eq('embeds: inline image is split out, width, pdf, audio, note embeds → mentions', rest.slice(0, 9).map((b) => b.type), ['p', 'image', 'p', 'image', 'pdf', 'audio', 'p', 'p', 'code'])
  const img = rest[1], img2 = rest[3], pdf = rest[4], mp3 = rest[5]
  ok(txt(rest[0]) === 'Text with image' && txt(rest[2]) === 'inline.' && img.width === 120 && !img2.width && img.src === img2.src && /^asset:img-/.test(img.src) &&
    alpha.blocks.some((b) => b.type === 'image' && b.src === img.src), 'embeds: one image asset, found by name and by path', [rest[0], rest[2], img, img2])
  ok(/^asset:file-/.test(pdf.src) && pdf.name === 'doc.pdf' && pdf.size === 15 && /^asset:file-/.test(mp3.src) && mp3.name === 'song.mp3' &&
    /^data:application\/pdf;base64,/.test(d1.assets[pdf.src.slice(6)]) && /^data:audio\/mpeg;base64,/.test(d1.assets[mp3.src.slice(6)]), 'embeds: pdf · audio become file assets', [pdf, mp3])
  ok(txt(rest[6]).includes(ment(beta.id)) && txt(rest[7]).includes(ment(alpha.id)), 'embeds: ![[note]] and ![[note#heading]] → mention lines', [rest[6], rest[7]])
  ok(!B.some((b) => /multi-line comment/.test(b.html || '')), 'multi-line comment is dropped')
  eq('code block is kept verbatim', rest[8].text, 'const a = [[1]] // ==x== %%y%%')
  const table = B.find((b) => b.type === 'table')
  ok(table && table.rows[1][0].includes(ment(beta.id)) && table.rows[1][1] === 'pic.png', 'table: [[Beta\\|Rain]] in a cell → mention', table && table.rows)
  ok(B.some((b) => b.type === 'h2' && b.html === 'Section'), 'later headings stay')
  ok(txt(beta.blocks[0]).includes(ment(home.id)) && beta.blocks[0].html.startsWith('Beta body') && !beta.blocks.some((b) => b.type === 'h1'), 'same-name first heading is dropped; alias link with label', beta.blocks)
  ok(proj.blocks.some((b) => (b.type === 'page' && b.page === alpha.id) || (b.html || '').includes(ment(alpha.id))) && txt(gamma.blocks[0]).includes(ment(alpha.id)), 'folder note body; link found by name from another folder', [proj.blocks, gamma.blocks])
  eq('folder note: the first heading that differs from the name is kept', [alpha.blocks[0].type, alpha.blocks[0].html], ['h1', 'Different heading'])

  // Screen: callout icons render as line icons
  await page.evaluate((id) => { location.hash = '#p/' + id }, home.id)
  await page.waitForTimeout(300)
  ok(await page.evaluate(() => document.querySelectorAll('.blk .c-icon .pgi').length >= 3), 'callout icons render as line icons')

  // One Undo
  await page.evaluate(() => document.activeElement && document.activeElement.blur())
  await page.keyboard.press('Control+z'); await page.waitForTimeout(250)
  eq('one undo removes the whole vault', (await doc()).pages.length, n0)

  // ---- 2) Vault zip: same result ----
  const r2 = await page.evaluate(async (vault) => {
    const blob = await window.offidia.zip(Object.entries(vault).map(([name, data]) => ({ name, data: Uint8Array.from(atob(data), (c) => c.charCodeAt(0)) })))
    return window.offidia.importFiles([new File([blob], 'Vault.zip')])
  }, VAULT)
  eq('zip: same counts (the folder wrapping a zip is skipped)', r2 && [r2.pages, r2.images, r2.files, r2.obsidian, r2.skipped.length], [8, 1, 2, true, 3])
  await page.keyboard.press('Control+z'); await page.waitForTimeout(250)

  // ---- 3) Folder drag-and-drop: directory entries via webkitGetAsEntry (fake) ----
  const r3 = await page.evaluate(async (vault) => {
    const root = { name: 'Vault', isDirectory: true, isFile: false, kids: new Map() }
    let opened = []
    for (const [path, data] of Object.entries(vault)) {
      const segs = path.split('/').slice(1)
      let dir = root
      for (const s of segs.slice(0, -1)) {
        if (!dir.kids.has(s)) dir.kids.set(s, { name: s, isDirectory: true, isFile: false, kids: new Map() })
        dir = dir.kids.get(s)
      }
      const name = segs[segs.length - 1]
      dir.kids.set(name, { name, isDirectory: false, isFile: true, file: (okf) => okf(new File([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], name)) })
    }
    const wire = (d) => {
      d.createReader = () => {
        opened.push(d.name)
        const list = [...d.kids.values()]
        let i = 0
        return { readEntries: (okf) => { const part = list.slice(i, i + 2); i += 2; setTimeout(() => okf(part)) } } // deliver a little at a time
      }
      for (const k of d.kids.values()) if (k.isDirectory) wire(k)
    }
    wire(root)
    const before = window.offidia.doc().pages.length
    const handled = window.__ev('importDrop')({ dataTransfer: { files: [], items: [{ kind: 'file', webkitGetAsEntry: () => root }] } })
    for (let t = 0; t < 100 && window.offidia.doc().pages.length === before; t++) await new Promise((r) => setTimeout(r, 50))
    await new Promise((r) => setTimeout(r, 200))
    const d = window.offidia.doc()
    return { handled, added: d.pages.length - before, opened, files: Object.keys(d.assets).filter((k) => k.startsWith('file-')).length }
  }, VAULT)
  ok(r3.handled === true && r3.added === 9 && !r3.opened.includes('.obsidian') && !r3.opened.includes('.trash') && r3.files === 2, 'drop folder: imports the vault without opening dot folders', r3)
  const d3 = await doc()
  const h3 = d3.pages.slice(-9).find((p) => p.title === 'Home'), v3 = d3.pages.slice(-9).find((p) => p.title === 'Vault')
  ok(v3 && v3.parent === null && h3 && h3.parent === v3.id, 'drop folder: the dropped folder is the top page', [v3, h3 && h3.parent])
  ok(h3 && !h3.blocks.some((b) => /\^abc|hidden/.test(b.html || '')) && h3.blocks[0].html === 'Welcome', 'drop folder: read as a vault (.obsidian seen while walking)', h3 && h3.blocks.slice(0, 3))

  // ---- 4) Non-vault Markdown: %% and ^ stay as text, wikilinks and callouts are read ----
  eq('plain markdown keeps %% and ^', await ev(`obsidianPre('a 50%% b %% c\\nE = mc ^2', false)`), 'a 50%% b %% c\nE = mc ^2')
  eq('vault markdown drops them', await ev(`obsidianPre('a %%x%% b ^blk1', true)`), 'a b')
  const r4 = await page.evaluate(async () => window.offidia.importFiles([new File(['# Plain\n\nsee [[Other]]\n\n> [!note] Memo\n> Body text\n'], 'Plain.md'), new File(['hi'], 'Other.md')]))
  const d4 = await doc(), plain = d4.pages.find((p) => p.title === 'Plain'), other = d4.pages.find((p) => p.title === 'Other')
  ok(r4 && !r4.obsidian && plain && other && plain.blocks[0].html.includes(`data-page="${other.id}"`) && plain.blocks[1].type === 'callout' && plain.blocks[1].icon === 'icon:pencil:blue',
    'plain markdown: wikilink and callout still work', plain && plain.blocks)

  // ---- 5) Import window: folder picker button · guidance ----
  await page.evaluate(() => clearInterval(window.__closer))
  await ev('openImportDialog()')
  await page.waitForSelector('.modal .acts')
  ok(await page.evaluate(() => [...document.querySelectorAll('.modal .acts button')].some((b) => b.textContent === 'Choose folder…') && /Obsidian vault/.test(document.querySelector('.modal').textContent)), 'dialog: folder button and Obsidian line')
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('.modal .acts button:has-text("Choose folder…")')])
  ok(await chooser.element().evaluate((el) => el.hasAttribute('webkitdirectory') && el.webkitdirectory), 'dialog: folder picker opens a directory chooser')

  ok(!T.errs.length, 'no console errors', T.errs.slice(0, 5))
  await T.browser.close(); process.exit(H.fails() ? 1 : 0)
})().catch(async (e) => { console.log('FAIL exception: ' + (e && e.stack || e)); await H.closeAll(); process.exit(1) })
