// ---- More menu, Markdown export ---------------------------------------------
let mdRawTags = false // when exporting to a file: keep underline/highlighter, which Markdown lacks, as <u> <mark> (restored on import)
/** Escape with \ only when a symbol that must stay literal would be read as formatting (leave untouched if import's mdInline reads it literally as-is). */
function mdEsc(t) {
  if (!/[\\`*_[\]$~<]/.test(t) || mdInline(t, true) === sanitizeInline(escapeHtml(t))) return t
  return t.replace(/[\\`*_[\]$~<]/g, '\\$&')
}
/** Prevent a paragraph start from being read as a heading, list, quote, divider, or code fence. list: list-item text (blocks only to-do notation) */
function mdLineEsc(t, list = false) {
  return (list ? /^\[[ xX]?\]\s/ : /^(#{1,6}\s|[-*+]\s|\d+[.)]\s|>|\[[ xX]?\]\s|`{3,}|~{3,}|\$\$|!\[|(-{3,}|\*{3,}|_{3,})\s*$)/).test(t) ? t.replace(/^(\d+)?/, '$1\\') : t
}
function inlineMd(html) {
  const d = INERT.createElement('div')
  d.innerHTML = html || ''
  const wrap = { B: '**', I: '*', S: '~~' }
  // hard: inside wrapping format symbols (** * ~~) always write the same symbol as literal text (so **a*b** does not close wrongly)
  const text = (t, hard) => { const e = mdEsc(t); return e !== t || !hard ? e : t.replace(new RegExp(`[${hard}]`, 'g'), '\\$&') }
  const walk = (n, hard = '') => Array.from(n.childNodes).map((c) => {
    if (c.nodeType === 3) return text(c.data, hard)
    if (c.nodeName === 'BR') return '  \n'
    if (c.nodeName === 'CODE') return '`' + c.textContent + '`'
    if (mdRawTags && (c.nodeName === 'U' || c.nodeName === 'MARK')) { const t = c.nodeName.toLowerCase(); return `<${t}>${walk(c, hard)}</${t}>` }
    if (c.nodeName === 'SPAN' && c.hasAttribute('data-tex')) return '$' + c.getAttribute('data-tex') + '$'
    if (wrap[c.nodeName]) return wrap[c.nodeName] + walk(c, hard + (c.nodeName === 'S' ? '~' : '*')) + wrap[c.nodeName]
    if (c.nodeName === 'A') { const p = c.getAttribute('data-page') && pageById(c.getAttribute('data-page')); return `[${p ? p.title || tt('Untitled') : walk(c, hard)}](${c.getAttribute('href')})` }
    return walk(c, hard)
  }).join('')
  return walk(d)
}
function pageToMarkdown(p) {
  const head = '# ' + (p.title || tt('Untitled')) + '\n\n'
  if (p.db) return head + dbToMarkdown(p) + '\n'
  const props = isRowPage(p) ? rowPropsMarkdown(p) : ''
  return head + (props ? props + '\n\n' : '') + blocksToMarkdown(p.blocks) + '\n'
}
function blocksToMarkdown(list) {
  list = flattenBoxes(exportFlatten(list))
  const base = list.length ? Math.min(...list.map(indentOf)) : 0, all = list
  const out = []
  let prevList = false
  for (const b of list) {
    const pad = '  '.repeat(Math.max(0, indentOf(b) - base)), t = inlineMd(b.html)
    let line, list = false
    switch (b.type) {
      case 'h1': line = '# ' + t; break
      case 'h2': line = '## ' + t; break
      case 'h3': line = '### ' + t; break
      case 'bullet': case 'toggle': line = pad + '- ' + mdLineEsc(t, true); list = true; break
      case 'number': line = pad + '1. ' + mdLineEsc(t, true); list = true; break
      case 'todo': line = pad + `- [${b.checked ? 'x' : ' '}] ` + t + (b.remind ? ` 📅 ${cleanRemind(b.remind)?.date || cleanRemind(b.remind)?.trigger?.pkg || ''}` : ''); list = true; break
      case 'quote': line = pad + '> ' + t; break
      case 'callout': line = pad + `> ${iconText(b.icon, '💡')} ` + t; break
      case 'code': line = '```' + (b.lang || '') + '\n' + (b.text || '') + '\n```' + (b.caption ? '\n\n' + inlineMd(b.caption) : ''); break
      case 'divider': line = '---'; break
      case 'button': line = pad + '`[' + buttonText(b) + ']`'; break
      case 'image': line = /^(https?:|[^:]*$)/.test(b.src || '') ? `![${htmlToText(b.caption)}](${b.src})` : tt('*(Image: {caption})*', { caption: htmlToText(b.caption) || tt('attachment') }); break
      case 'bookmark': case 'video': case 'audio': case 'file': case 'pdf': case 'embed': line = pad + mediaMarkdown(b); break
      case 'page': { const q = pageById(b.page); line = `[${q ? q.title || tt('Untitled') : tt('Deleted note')}](#p/${b.page})`; break }
      case 'database': { const d = blockDb(b); line = d ? (d.title ? `**${d.title}**\n\n` : '') + dbToMarkdown(d, Array.isArray(b.views) ? b.id : '') : ''; break }
      default: { const def = BLOCK_DEFS[b.type]; line = def ? (def.md ? def.md(b, pad, all) : null) : pad + mdLineEsc(t) }
    }
    if (line != null && b.type !== 'todo' && b.remind) line += ` 📅 ${cleanRemind(b.remind)?.date || cleanRemind(b.remind)?.trigger?.pkg || ''}` // Any-block reminder date (todo adds its own above)
    if (line == null) continue
    out.push((out.length && !(list && prevList) ? '\n' : '') + line)
    prevList = list
  }
  return out.join('\n')
}
/** HTML to paste into other apps. Consecutive lists are grouped into <ul>/<ol>; indentation becomes nested lists. */
function blocksToHtml(list) {
  list = flattenBoxes(exportFlatten(list))
  const base = list.length ? Math.min(...list.map(indentOf)) : 0
  const stack = []
  let out = ''
  const closeTo = (ind, tag) => {
    while (stack.length) {
      const top = stack[stack.length - 1]
      if (top.ind > ind || (top.ind === ind && top.tag !== tag)) out += `</${stack.pop().tag}>`
      else break
    }
  }
  for (const b of list) {
    const ind = Math.max(0, indentOf(b) - base), html = b.html || ''
    const rmC = cleanRemind(b.remind), rmSuffix = rmC ? (rmC.date ? `<time data-date="${rmC.date}"${rmC.trigger ? ` data-trigger="${escapeHtml(rmC.trigger.pkg)}"` : ''}${rmC.rm !== '0' ? ` data-remind="${rmC.rm}"` : ''}${rmC.txt ? ` data-txt="${escapeHtml(rmC.txt)}"` : ''}${rmC.speak === false ? ' data-speak="0"' : ''}${rmC.loud === false ? ' data-loud="0"' : ''}${rmC.force ? ' data-force="1"' : ''}${rmC.action ? ` data-act-kind="${rmC.action.kind}" data-act-val="${escapeHtml(rmC.action.value)}"${rmC.action.label ? ` data-act-label="${escapeHtml(rmC.action.label)}"` : ''}` : ''}>${rmC.date}</time>` : `<time data-trigger="${escapeHtml(rmC.trigger.pkg)}"${rmC.txt ? ` data-txt="${escapeHtml(rmC.txt)}"` : ''}${rmC.loud === false ? ' data-loud="0"' : ''}${rmC.force ? ' data-force="1"' : ''}${rmC.action ? ` data-act-kind="${rmC.action.kind}" data-act-val="${escapeHtml(rmC.action.value)}"${rmC.action.label ? ` data-act-label="${escapeHtml(rmC.action.label)}"` : ''}` : ''}>${escapeHtml(rmC.trigger.pkg)}</time>`) : '' // Any-block reminder chip (clipboard HTML)
    const tag = b.type === 'number' ? 'ol' : LIST_TYPES.has(b.type) ? 'ul' : ''
    if (tag) {
      closeTo(ind, tag)
      if (!stack.length || stack[stack.length - 1].ind < ind) { out += `<${tag}>`; stack.push({ tag, ind }) }
      out += `<li>${b.type === 'todo' ? (b.checked ? '[x] ' : '[ ] ') : ''}${html}${rmSuffix}</li>`
      continue
    }
    closeTo(-1)
    switch (b.type) {
      case 'h1': case 'h2': case 'h3': out += `<${b.type}>${html}</${b.type}>`; break
      case 'quote': out += `<blockquote>${html}</blockquote>`; break
      case 'callout': out += `<aside>${escapeHtml(iconText(b.icon, '💡'))} ${html}</aside>`; break
      case 'code': out += `<pre><code${b.lang ? ` class="language-${escapeHtml(b.lang)}"` : ''}>${escapeHtml(b.text || '')}</code></pre>${b.caption ? `<p><small>${b.caption}</small></p>` : ''}`; break
      case 'divider': out += '<hr>'; break
      case 'button': out += `<p>[${escapeHtml(buttonText(b))}]</p>`; break
      case 'image': { const src = resolveSrc(b.src); if (src) out += `<figure><img src="${escapeHtml(src)}"${imageExportAttrs(b)}>${b.caption ? `<figcaption>${b.caption}</figcaption>` : ''}</figure>`; break }
      case 'bookmark': case 'video': case 'audio': case 'file': case 'pdf': case 'embed': out += mediaHtml(b); break
      case 'page': { const q = pageById(b.page); out += `<p>📄 ${escapeHtml(q ? q.title || tt('Untitled') : tt('Deleted note'))}</p>`; break }
      case 'database': { const d = blockDb(b); if (d) out += (d.title ? `<h3>${escapeHtml(d.title)}</h3>` : '') + dbToHtml(d, Array.isArray(b.views) ? b.id : ''); break }
      default: { const def = BLOCK_DEFS[b.type]; out += def ? (def.html ? def.html(b, list) : '') : `<p>${html}</p>` }
    }
    if (rmSuffix) out += rmSuffix
  }
  closeTo(-1)
  return out
}
function openMoreMenu(anchor) {
  if (trashMoreMenu(anchor)) return
  const cur = curPage()
  const act = async (fn) => { if (S.mode !== 'edit') await enterEdit(); fn() } // View mode: enter edit first, like the sidebar row menu; cancelled guide still runs the action in view mode
  const live = cur && !tplEditIds().has(cur.id) // Template-edit working copies: no archive/trash here (sidebar never reaches them)
  openMenu(anchor.getBoundingClientRect(), [
    statusMenuItem(anchor),
    ...undoMenuItems(),
    ...pageToolItems(curPage(), S.mode === 'edit' && !pageLocked(curPage()), anchor),
    ...pageLookItems(anchor),
    { section: tt('Note', null, 'menu') },
    moreMenuFav(),
    { label: tt('Search notes'), icon: '🔍', hint: 'Ctrl+P', action: openSearch },
    { label: tt('View comments'), icon: '💬', hint: cmCountHint(), action: () => cmOpenPanel(anchor) },
    { label: tt('Copy note as Markdown'), icon: 'M', action: async () => { await mdResolveDownloads(); copyText(pageToMarkdown(curPage()), tt('Copied Markdown.')) } },
    ...moreMenuPageX(),
    live && (cur.archived || (!archivedIds().has(cur.id) && S.doc.home !== cur.id && !dbPageOf(cur.id) && !isRowPage(cur))) && { label: cur.archived ? tt('Unarchive') : tt('Archive'), icon: cur.archived ? '📤' : '📦', action: () => act(() => setArchived(cur.id, !cur.archived)) },
    live && { label: tt('Move to trash'), icon: '🗑', danger: true, action: () => act(() => deletePage(cur.id)) },
    hiddenDocumentMenuItem(anchor),
  ].filter(Boolean), { keyboard: true })
  decorateMoreMenu(anchor)
}

/** Mobile (≤760px): save status lives in ⋯ menu instead of topbar (responsive-print.css hides .topbar .status); label and action mirror the status indicator. */
function statusMenuItem(anchor) {
  if (!sideNarrow() || S.mode !== 'edit' || !ui.status) return
  const st = ui.status
  return { label: st.textContent.trim() || tt('Saved'), icon: 'save', danger: st.classList.contains('bad'), action: () => onStatusClick(anchor) }
}
function hiddenDocumentMenuItem(anchor) {
  if (document.body.classList.contains('side-hidden')) {
    return { label: tt('Document settings'), icon: 'settings', action: () => openDocumentMenu(anchor) }
  }
}
function openDocumentMenu(anchor) {
  const rect = (anchor === ui.wsName ? anchor.closest('.ws') : anchor).getBoundingClientRect()
  const items = [
    { control: docStrip(anchor) },
    { section: tt('Document') },
    S.mode === 'edit' && peopleOf().length && { label: tt('Members…'), icon: 'users', hint: tt('Edit names'), action: () => void openPeopleDialog() },
    { section: tt('Settings') },
    ...moreMenuExtra(anchor),
    { label: tt('Privacy Policy'), icon: 'lock', action: () => window.open('https://cr545l.github.io/offidia/privacy.html', '_blank', 'noopener') },
    AUTH.mode === 'firebase' && (AUTH.email || AUTH.user) && { label: tt('Sign out of Google'), icon: 'lock', hint: AUTH.email || '', action: async () => { try { await googleSignOut() } catch { toast(tt('Could not sign out of Google'), 4000); return } location.reload() } },
    mermaidCdnItem(),
    { section: tt('Document actions') },
    !MONGO.on && { label: tt('New document…'), icon: 'square-pen', hint: tt('Blank · standalone file'), action: startNewDocument },
    MONGO.on && { section: tt('Notebooks'), sectionRight: { icon: 'plus', title: tt('New notebook…'), action: () => void startNewDocument() } },
    MONGO.on && { label: tt('Notebook list…'), icon: 'library', action: () => void openNotebookModal() },
    { label: tt('Download a copy'), icon: 'save', hint: tt('A new HTML file with the current content'), action: downloadCopy },
    S.mode === 'edit' && { label: tt('Split document…'), icon: 'copy', hint: tt('Move some notes to new HTML files'), action: () => void splitFlow() },
    { label: tt('Export…'), icon: 'upload', hint: 'Markdown · HTML · PDF', action: openExportDialog },
    { label: tt('Import…'), icon: 'download', hint: tt('Markdown · Notion (zip · API) · Word · Evernote · offidia document'), action: openImportDialog },
    ...moreMenuDocX(),
    ((!F.handle && cloudLink()) || (S.mode === 'view' && F.handle?.cloud)) && { label: cloudLocalEditLabel(), icon: 'cloud-off', action: cloudEditLocally },
    // Connect only here. A page from a file-writable browser or a WebDAV server shows the connection guide (file select · server · cloud…); otherwise go straight to cloud.
    // The menu after connecting (disconnect · connect on open) opens from the top-right status indicator (sync-file.js openConnMenu).
    !F.handle && !MONGO.on && !window.offidiaMobile && !window.offidiaDesktop && { label: tt('Connect to server'), icon: 'cloud', hint: tt('Saves in real time'), action: () => {
      const connections = [
        { label: tt('Connect to server'), icon: 'cloud', action: async () => {
          if (await connectFlow()) setMode('edit')
        } },
        { label: tt('Connect by WebDAV URL'), icon: 'cloud', action: async () => {
          if (await davConnectAddress()) setMode('edit')
        } },
      ]
      openMenu(rect, connections.filter(Boolean), { keyboard: true, cls: 'doc-menu' })
    } },
  ]
  const opened = openMenu(rect, items.filter(Boolean), { keyboard: true, cls: 'doc-menu', minWidth: ui.sidebar.offsetWidth - 16,
    onClose: () => anchor.setAttribute('aria-expanded', 'false') })
  if (opened) anchor.setAttribute('aria-expanded', 'true')
}

function docStrip(anchor) {
  const sbtn = (icon, title, action) => h('button', { class: 'nb-strip-btn', type: 'button', title, 'aria-label': title,
    onclick: (e) => { e.stopPropagation(); closeMenu(); action() } }, svgIcon(icon))
  const kids = [
    h('button', { class: 'nb-strip-main', type: 'button', title: MONGO.on ? tt('Notebook list…') : null, 'aria-label': S.doc.title || tt('Untitled'),
      onclick: () => { if (MONGO.on) void openNotebookModal() } },
      h('span', { class: 'nb-strip-icon' }, docIconNode(str(S.doc.icon) || DOC_ICON_DEFAULT)),
      h('span', { class: 'nb-strip-text' }, h('span', { class: 'nb-strip-name' }, S.doc.title || tt('Untitled')),
        h('small', null, MONGO.on ? tt('Current notebook') : tt('Document')))),
    sbtn('pencil', tt('Rename'), () => void beginDocRename()),
  ]
  if (S.mode === 'edit') kids.push(sbtn('smile', tt('Change icon'), () => pickDocIcon(anchor === ui.wsName ? ui.wsIcon : anchor)))
  if (MONGO.on) kids.push(sbtn('plus', tt('New notebook…'), () => void startNewDocument()))
  return h('div', { class: 'nb-strip' }, kids)
}
async function openNotebookModal() {
  const list = h('div', { class: 'nb-list' }, h('div', { class: 'nb-loading' }, tt('Loading notebooks…')))
  let closeModal = () => {}
  let busy = false
  let modalEl = null
  modal({ title: tt('Notebooks'), body: list, actions: [{ label: tt('Close') }], canDismiss: () => !busy,
    onOpen: ({ el, close }) => { closeModal = close; modalEl = el; el.querySelector('.modal')?.classList.add('nb-modal') } })
  function setBusy(card, on, nb) {
    busy = on
    card.classList.toggle('busy', on)
    if (on) card.setAttribute('aria-busy', 'true'); else card.removeAttribute('aria-busy')
    const wrap = card.querySelector('.nb-opening')
    if (on && !wrap) card.querySelector('.nb-card-mid').append(h('span', { class: 'nb-opening' }, h('span', { class: 'ai-spin' }), h('span', null, tt('Opening {name}…', { name: nb.title || tt('Untitled') }))))
    if (!on && wrap) wrap.remove()
    list.querySelectorAll('button').forEach((b) => { b.disabled = on })
    modalEl?.querySelectorAll('.acts button').forEach((b) => { b.disabled = on })
  }
  let docs = []
  try { docs = (await mongoApi('/api/docs')).docs || [] } catch { closeModal(); toast(tt('Could not load the notebook list'), 4000); return }
  if (!list.isConnected) return
  const paint = () => {
    list.textContent = ''
    for (const nb of docs) list.append(notebookCard(nb, { close: closeModal, paint, setBusy, isBusy: () => busy }))
    list.append(h('button', { class: 'nb-new', type: 'button', onclick: () => { if (busy) return; closeModal(); void startNewDocument() } },
      svgIcon('plus'), h('span', null, tt('New notebook…'))))
  }
  paint()
}
function notebookCard(nb, ctl) {
  const cur = nb.docId === S.doc.docId
  const def = nb.docId === lsGet(DEFAULT_DOC_KEY, '')
  const rawIcon = cur ? str(S.doc.icon) : str(nb.icon)
  const iconEl = !cur && rawIcon.startsWith('asset:') ? docIconNode(DOC_ICON_DEFAULT) : docIconNode(rawIcon || DOC_ICON_DEFAULT)
  const meta = [tt('{n} pages', { n: nb.pageCount || 0 }), nb.modified ? new Date(nb.modified).toLocaleDateString(UI_LOCALE) : ''].filter(Boolean).join(' · ')
  const switchTo = async () => {
    if (ctl.isBusy()) return
    if (cur) { ctl.close(); return }
    ctl.setBusy(card, true, nb)
    let okSwitch = false
    try { okSwitch = await mongoSwitchDoc(nb.docId) } catch { okSwitch = false }
    if (okSwitch) ctl.close()
    else ctl.setBusy(card, false, nb)
  }
  const card = h('div', { class: 'nb-card' + (cur ? ' sel' : ''), dataset: { docId: nb.docId }, tabindex: '0', role: 'button',
    'aria-label': nb.title || tt('Untitled'), onclick: () => void switchTo(),
    onkeydown: (e) => { if (e.target === card && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); void switchTo() } } },
    h('span', { class: 'nb-card-icon' }, iconEl),
    h('span', { class: 'nb-card-mid' }, h('div', { class: 'nb-card-title' }, nb.title || tt('Untitled')), h('div', { class: 'nb-card-meta' }, meta)),
    (cur || def) ? h('span', { class: 'nb-badges' },
      cur ? h('span', { class: 'nb-badge' }, tt('Current')) : null,
      def ? h('span', { class: 'nb-badge def' }, tt('Default')) : null) : null,
    h('button', { class: 'nb-cbtn nb-defbtn' + (def ? ' on' : ''), type: 'button', title: tt('Set as default'), 'aria-label': tt('Set as default'), 'aria-pressed': def ? 'true' : 'false',
      onclick: (e) => { e.stopPropagation(); if (ctl.isBusy()) return; lsSet(DEFAULT_DOC_KEY, nb.docId); ctl.paint() } }, svgIcon('star')),
    h('button', { class: 'nb-cbtn', type: 'button', title: tt('Rename'), 'aria-label': tt('Rename'),
      onclick: (e) => { e.stopPropagation(); if (ctl.isBusy()) return; ctl.close(); void renameNotebook(nb) } }, svgIcon('pencil')),
    h('button', { class: 'nb-cbtn nb-more', type: 'button', title: tt('More'), 'aria-label': tt('More'),
      onclick: (e) => { e.stopPropagation(); if (ctl.isBusy()) return; openMenu(e.currentTarget.getBoundingClientRect(), [
        { label: tt('Download'), icon: 'download', action: () => void downloadNotebook(nb) },
        { label: tt('Delete…'), icon: 'trash-2', danger: true, action: () => { ctl.close(); void deleteNotebookFlow(nb) } },
      ], { cls: 'menu-sel' }) } }, svgIcon('ellipsis')))
  return card
}
async function renameNotebook(nb) {
  const input = h('input', { type: 'text', value: nb.title || '', spellcheck: 'false', 'aria-label': tt('New name') })
  const ok = await modal({ title: tt('Rename'), body: h('div', { class: 'x-form' }, input),
    actions: [{ label: tt('Cancel') }, { label: tt('Save'), value: true, primary: true }],
    onOpen: () => { input.focus(); input.select() } })
  if (!ok) { void openNotebookModal(); return }
  const title = input.value.trim()
  if (!title || title === nb.title) { void openNotebookModal(); return }
  if (nb.docId === S.doc.docId && dirty()) await flush()
  try {
    const assembled = await mongoApi(`/api/docs/${encodeURIComponent(nb.docId)}`)
    const meta = mongoMetaOf(assembled.doc); meta.title = title; meta.assetsManifest = assembled.assetsManifest || {}
    await mongoApi(`/api/docs/${encodeURIComponent(nb.docId)}/meta`, { method: 'PUT', json: { baseRev: assembled.rev, meta } })
    if (nb.docId === S.doc.docId) { S.doc.title = title; MONGO.metaHash = mongoMetaHash(S.doc); renderAll() }
  } catch { toast(tt('Could not rename the notebook'), 4000); void openNotebookModal(); return }
  toast(tt('Saved'), 3000)
  void openNotebookModal()
}
const nbDownloading = new Set()
async function downloadNotebook(nb) {
  if (nbDownloading.has(nb.docId)) return
  nbDownloading.add(nb.docId)
  try {
    if (nb.docId === S.doc.docId) { await downloadCopy(); return }
    const assembled = await mongoApi(`/api/docs/${encodeURIComponent(nb.docId)}`)
    mongoStripDocMeta(assembled.doc)
    const doc = normalizeDoc(assembled.doc)
    if (!doc) throw new Error('bad notebook doc')
    const fails = await mongoMaterializeAssets(assembled.assetsManifest || {}, doc.assets)
    saveText(fileSafe(doc.title || nb.title) + '.html', await docOutData(docOut(pristineShell(), doc)), 'text/html')
    if (fails) toast(tt('Downloaded, but {n} files could not be included', { n: fails }), 4000)
  } catch { toast(tt('Could not download the notebook'), 4000) } finally { nbDownloading.delete(nb.docId) }
}
async function freshNotebook() {
  const home = newPage('')
  const fresh = normalizeDoc({ format: FORMAT, version: 1, docId: uuid(), title: tt('New document'), home: home.id, modified: nowIso(), pages: [home] })
  endRun(); checkpoint()
  closeMenu(); closePop(); hideFmt(); clearBlockSel(); hideGutter()
  if (PEEK) dropPeek()
  MONGO.switching = true
  try { await mongoCreateForNewDoc(fresh) } finally { MONGO.switching = false } // Create in MongoDB first; on failure it restores the previous handle and throws before any swap
  S.doc = fresh; S.undo = []; S.redo = []; S.carried = null; S.detached = false
  S.rev++; S.savedRev = S.rev; S.expanded = new Set([home.id]); S.pageId = home.id
  F.error = null; F.conflict = null
  renderAll(); go(home.id, { replace: true })
}
async function deleteNotebookFlow(nb) {
  const name = nb.title || tt('Untitled')
  const yes = await modal({ title: tt('Delete notebook'), body: h('p', null, tt('Delete notebook “{name}”? All notes in this notebook will be deleted.', { name })),
    actions: [{ label: tt('Cancel') }, { label: tt('Delete'), value: true, danger: true }] })
  if (!yes) { void openNotebookModal(); return }
  const cur = nb.docId === S.doc.docId
  try {
    if (cur) {
      if (dirty()) await flush()
      if (dirty() || F.conflict || F.error) { draftPut(); toast(tt('Could not save, so the notebook was not deleted'), 4000); return }
      mongoFlushChats()
      lsSet(LAST_DOC_KEY, null)
      MONGO.epoch++; mongoSseStop(); clearInterval(F.poll); clearTimeout(F.timer); clearTimeout(MONGO.chatsTimer); clearTimeout(draftTimer)
      MONGO.switching = true
      let rest = null
      try {
        await mongoApi(`/api/docs/${encodeURIComponent(nb.docId)}`, { method: 'DELETE' })
        lsSet('offidia:draft:' + nb.docId, null)
        if (lsGet(DEFAULT_DOC_KEY, '') === nb.docId) lsSet(DEFAULT_DOC_KEY, null)
        rest = ((await mongoApi('/api/docs')).docs || []).filter((d) => d.docId !== nb.docId)
      } catch { rest = null }
      MONGO.switching = false
      if (rest && rest.length && await mongoSwitchDoc(rest[0].docId)) { /* switch to another notebook complete */ }
      else await freshNotebook()
    } else {
      await mongoApi(`/api/docs/${encodeURIComponent(nb.docId)}`, { method: 'DELETE' })
      lsSet('offidia:draft:' + nb.docId, null)
      if (lsGet(DEFAULT_DOC_KEY, '') === nb.docId) lsSet(DEFAULT_DOC_KEY, null)
      if (lsGet(LAST_DOC_KEY, '') === nb.docId) lsSet(LAST_DOC_KEY, S.doc.docId)
      void openNotebookModal()
    }
    toast(tt('Notebook deleted'), 3000)
  } catch { try { mongoAdoptHandle() } catch { /* ignore */ } toast(tt('Could not delete the notebook'), 4000) }
}

