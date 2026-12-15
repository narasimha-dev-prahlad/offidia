// ---- 더 보기 메뉴, Markdown 내보내기 ---------------------------------------------
let mdRawTags = false // 파일로 내보낼 때: Markdown에 없는 밑줄·형광펜을 <u> <mark>로 남긴다(가져올 때 되살아난다)
/** 글자 그대로여야 할 기호가 서식으로 읽힐 때만 \를 붙인다(가져오기의 mdInline이 그대로 읽으면 건드리지 않는다). */
function mdEsc(t) {
  if (!/[\\`*_[\]$~<]/.test(t) || mdInline(t, true) === sanitizeInline(escapeHtml(t))) return t
  return t.replace(/[\\`*_[\]$~<]/g, '\\$&')
}
/** 문단의 첫머리가 제목·목록·인용·구분선·코드 울타리로 읽히지 않게. list: 목록 항목의 글(할 일 표기만 막는다) */
function mdLineEsc(t, list = false) {
  return (list ? /^\[[ xX]?\]\s/ : /^(#{1,6}\s|[-*+]\s|\d+[.)]\s|>|\[[ xX]?\]\s|`{3,}|~{3,}|\$\$|!\[|(-{3,}|\*{3,}|_{3,})\s*$)/).test(t) ? t.replace(/^(\d+)?/, '$1\\') : t
}
function inlineMd(html) {
  const d = INERT.createElement('div')
  d.innerHTML = html || ''
  const wrap = { B: '**', I: '*', S: '~~' }
  // hard: 감싼 서식 기호(** * ~~) 안에서는 같은 기호를 늘 글자로 적는다(**a*b** 가 잘못 닫히지 않게)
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
      case 'todo': line = pad + `- [${b.checked ? 'x' : ' '}] ` + t + (b.remind ? ` 📅 ${b.remind.date}` : ''); list = true; break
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
    if (line == null) continue
    out.push((out.length && !(list && prevList) ? '\n' : '') + line)
    prevList = list
  }
  return out.join('\n')
}
/** 다른 앱에 붙여 넣을 HTML. 이어지는 목록은 <ul>/<ol>로 묶고 들여쓰기는 안쪽 목록으로. */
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
    const tag = b.type === 'number' ? 'ol' : LIST_TYPES.has(b.type) ? 'ul' : ''
    if (tag) {
      closeTo(ind, tag)
      if (!stack.length || stack[stack.length - 1].ind < ind) { out += `<${tag}>`; stack.push({ tag, ind }) }
      out += `<li>${b.type === 'todo' ? (b.checked ? '[x] ' : '[ ] ') : ''}${html}</li>`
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
  }
  closeTo(-1)
  return out
}
function openMoreMenu(anchor) {
  if (trashMoreMenu(anchor)) return
  openMenu(anchor.getBoundingClientRect(), [
    ...pageToolItems(curPage(), S.mode === 'edit' && !pageLocked(curPage()), anchor),
    ...pageLookItems(anchor),
    { section: tt('Note', null, 'menu') },
    moreMenuFav(),
    { label: tt('Search notes'), icon: '🔍', hint: 'Ctrl+P', action: openSearch },
    { label: tt('View comments'), icon: '💬', hint: cmCountHint(), action: () => cmOpenPanel(anchor) },
    { label: tt('Copy note as Markdown'), icon: 'M', action: () => copyText(pageToMarkdown(curPage()), tt('Copied Markdown.')) },
    ...moreMenuPageX(),
    hiddenDocumentMenuItem(anchor),
  ].filter(Boolean), { keyboard: true })
  decorateMoreMenu(anchor)
}

function hiddenDocumentMenuItem(anchor) {
  if (document.body.classList.contains('side-hidden')) {
    return { label: tt('Document settings'), icon: 'settings', action: () => openDocumentMenu(anchor) }
  }
}
function openDocumentMenu(anchor) {
  const rect = (anchor === ui.wsName ? anchor.closest('.ws') : anchor).getBoundingClientRect()
  const items = [
    { section: tt('Document') },
    { label: tt('Rename'), icon: '✎', action: beginDocRename },
    S.mode === 'edit' && { label: tt('Change icon'), icon: 'smile', action: () => pickDocIcon(anchor === ui.wsName ? ui.wsIcon : anchor) },
    S.mode === 'edit' && peopleOf().length && { label: tt('Members…'), icon: 'users', hint: tt('Edit names'), action: () => void openPeopleDialog() },
    { section: tt('Settings') },
    ...moreMenuExtra(anchor),
    { label: tt('Privacy Policy'), icon: 'lock', action: () => window.open('https://cr545l.github.io/offidia/privacy.html', '_blank', 'noopener') },
    mermaidCdnItem(),
    { section: tt('Document actions') },
    !MONGO.on && { label: tt('New document…'), icon: 'square-pen', hint: tt('Blank · standalone file'), action: startNewDocument },
    MONGO.on && { section: tt('Notebooks') },
    MONGO.on && { label: tt('Notebook list…'), action: () => void openNotebookListMenu(rect) },
    MONGO.on && { label: tt('New notebook…'), icon: 'square-pen', action: () => void startNewDocument() },
    { label: tt('Download a copy'), icon: 'save', hint: tt('A new HTML file with the current content'), action: downloadCopy },
    S.mode === 'edit' && { label: tt('Split document…'), icon: 'copy', hint: tt('Move some notes to new HTML files'), action: () => void splitFlow() },
    { label: tt('Export…'), icon: 'upload', hint: 'Markdown · HTML · PDF', action: openExportDialog },
    { label: tt('Import…'), icon: 'download', hint: tt('Markdown · Notion (zip · API) · Word · Evernote · offidia document'), action: openImportDialog },
    ...moreMenuDocX(),
    ((!F.handle && cloudLink()) || (S.mode === 'view' && F.handle?.cloud)) && { label: cloudLocalEditLabel(), icon: 'cloud-off', action: cloudEditLocally },
    // 잇기만 여기에. 파일을 쓸 수 있는 브라우저나 WebDAV 서버가 내준 페이지는 연결 안내(파일 선택 · 서버 · 클라우드…), 아니면 바로 클라우드.
    // 이은 뒤의 메뉴(끊기 · 열 때 바로 연결)는 오른쪽 위 상태 표시를 눌러 연다(sync-file.js의 openConnMenu).
    (!F.handle || window.offidiaMobile) && !MONGO.on && { label: tt('Connect to server'), icon: 'cloud', hint: tt('Saves in real time'), action: () => {
      const connections = window.offidiaMobile?.connectionMenu() ?? [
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
  if (window.offidiaMobile) items.push(...window.offidiaMobile.documentMenu())
  const opened = openMenu(rect, items.filter(Boolean), { keyboard: true, cls: 'doc-menu', minWidth: ui.sidebar.offsetWidth - 16,
    onClose: () => anchor.setAttribute('aria-expanded', 'false') })
  if (opened) anchor.setAttribute('aria-expanded', 'true')
}

async function openNotebookListMenu(rect) {
  let docs = []
  try { docs = (await mongoApi('/api/docs')).docs || [] } catch { toast(tt('Could not load the notebook list'), 4000); return }
  const items = [
    { section: tt('Notebooks') },
    ...docs.map((nb) => ({ label: nb.title || tt('Untitled'), checked: nb.docId === S.doc.docId, hint: nb.modified ? new Date(nb.modified).toLocaleDateString(UI_LOCALE) : '', action: () => openNotebookActionMenu(rect, nb) })),
    { label: tt('New notebook…'), icon: 'square-pen', action: () => void startNewDocument() },
  ]
  openMenu(rect, items, { keyboard: true, cls: 'doc-menu', minWidth: ui.sidebar.offsetWidth - 16 })
}
function openNotebookActionMenu(rect, nb) {
  const cur = nb.docId === S.doc.docId
  const items = [
    { section: nb.title || tt('Untitled') },
    !cur && { label: tt('Open'), action: () => void mongoSwitchDoc(nb.docId) },
    { label: tt('Rename'), icon: 'pencil', action: () => void renameNotebook(nb, rect) },
    { label: tt('Delete…'), icon: 'trash-2', danger: true, action: () => void deleteNotebookFlow(nb, rect) },
  ].filter(Boolean)
  openMenu(rect, items, { keyboard: true, cls: 'doc-menu', minWidth: ui.sidebar.offsetWidth - 16 })
}
async function renameNotebook(nb, rect) {
  const input = h('input', { type: 'text', value: nb.title || '', spellcheck: 'false', 'aria-label': tt('New name') })
  const ok = await modal({ title: tt('Rename'), body: h('div', { class: 'x-form' }, input),
    actions: [{ label: tt('Cancel') }, { label: tt('Save'), value: true, primary: true }],
    onOpen: () => { input.focus(); input.select() } })
  if (!ok) return
  const title = input.value.trim()
  if (!title || title === nb.title) { void openNotebookListMenu(rect); return }
  if (nb.docId === S.doc.docId && dirty()) await flush()
  try {
    const assembled = await mongoApi(`/api/docs/${encodeURIComponent(nb.docId)}`)
    const meta = mongoMetaOf(assembled.doc); meta.title = title; meta.assetsManifest = assembled.assetsManifest || {}
    await mongoApi(`/api/docs/${encodeURIComponent(nb.docId)}/meta`, { method: 'PUT', json: { baseRev: assembled.rev, meta } })
    if (nb.docId === S.doc.docId) { S.doc.title = title; MONGO.metaHash = mongoMetaHash(S.doc); renderAll() }
  } catch { toast(tt('Could not rename the notebook'), 4000); return }
  toast(tt('Saved'), 3000)
  void openNotebookListMenu(rect)
}
async function freshNotebook() {
  const home = newPage('')
  const fresh = normalizeDoc({ format: FORMAT, version: 1, docId: uuid(), title: tt('New document'), home: home.id, modified: nowIso(), pages: [home] })
  endRun(); checkpoint()
  closeMenu(); closePop(); hideFmt(); clearBlockSel(); hideGutter()
  if (PEEK) dropPeek()
  S.doc = fresh; S.undo = []; S.redo = []; S.carried = null; S.detached = false
  S.rev++; S.savedRev = S.rev; S.expanded = new Set([home.id]); S.pageId = home.id
  F.error = null; F.conflict = null
  await mongoCreateForNewDoc(fresh)
  renderAll(); go(home.id, { replace: true })
}
async function deleteNotebookFlow(nb, rect) {
  const name = nb.title || tt('Untitled')
  const yes = await modal({ title: tt('Delete notebook'), body: h('p', null, tt('Delete notebook “{name}”? All notes in this notebook will be deleted.', { name })),
    actions: [{ label: tt('Cancel') }, { label: tt('Delete'), value: true, danger: true }] })
  if (!yes) return
  const cur = nb.docId === S.doc.docId
  try {
    if (cur) {
      if (dirty()) await flush()
      if (dirty() || F.conflict || F.error) { draftPut(); toast(tt('Could not save, so the notebook was not deleted'), 4000); return }
      mongoFlushChats()
      lsSet(LAST_DOC_KEY, null)
      MONGO.epoch++; clearInterval(F.poll); clearTimeout(F.timer); clearTimeout(MONGO.chatsTimer); clearTimeout(draftTimer)
      MONGO.switching = true
      let rest = null
      try {
        await mongoApi(`/api/docs/${encodeURIComponent(nb.docId)}`, { method: 'DELETE' })
        lsSet('offidia:draft:' + nb.docId, null)
        rest = ((await mongoApi('/api/docs')).docs || []).filter((d) => d.docId !== nb.docId)
      } catch { rest = null }
      MONGO.switching = false
      if (rest && rest.length && await mongoSwitchDoc(rest[0].docId)) { /* 다른 노트북으로 전환 완료 */ }
      else await freshNotebook()
    } else {
      await mongoApi(`/api/docs/${encodeURIComponent(nb.docId)}`, { method: 'DELETE' })
      lsSet('offidia:draft:' + nb.docId, null)
      if (lsGet(LAST_DOC_KEY, '') === nb.docId) lsSet(LAST_DOC_KEY, S.doc.docId)
      void openNotebookListMenu(rect)
    }
    toast(tt('Notebook deleted'), 3000)
  } catch { try { mongoAdoptHandle() } catch { /* 무시 */ } toast(tt('Could not delete the notebook'), 4000) }
}

