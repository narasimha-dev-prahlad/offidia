// ---- Emoji, code languages, page menu -----------------------------------------------
const LANGS = ['plain text', 'javascript', 'typescript', 'python', 'html', 'css', 'json', 'bash', 'powershell', 'sql',
  'java', 'kotlin', 'c', 'cpp', 'csharp', 'go', 'rust', 'swift', 'markdown', 'yaml']
LANGS.push('mermaid') // diagram preview ('Mermaid diagram' section)
function openLangMenu(id, anchor) {
  openMenu(anchor.getBoundingClientRect(), LANGS.map((l) => ({ label: l, action: () => {
    const b = blockById(id)
    lsSet(LAST_LANG_KEY, l === 'plain text' ? '' : l)
    if (b) commit(() => { b.lang = l === 'plain text' ? '' : l }, { focus: [id, 'end'] })
  } })), { keyboard: true })
}
function openPageMenu(id, anchor) {
  if (!pageById(id)) return
  const cur = pageById(id)
  const nKids = (treeKids().get(id) || []).length // Direct-child count shown here: the sidebar badge is hover-only (desktop) / hidden (mobile)
  const act = async (fn) => { if (S.mode !== 'edit') await enterEdit(); fn() } // Cancelled save-target guide: still do the action in view mode (commit works there, draft keeps it) — never drop it silently
  const archItem = (action) => (cur.archived || (S.doc.home !== id && !dbPageOf(id) && !isRowPage(cur))) && { label: cur.archived ? tt('Unarchive') : tt('Archive'), icon: cur.archived ? '📤' : '📦', action }
  const doArchive = () => setArchived(id, !cur.archived)
  const trashItem = (action) => ({ label: tt('Move to trash'), icon: '🗑', danger: true, action })
  if (S.mode !== 'edit') {
    const createSub = async (isFolder) => {
      if (S.mode !== 'edit') await enterEdit()
      addPage(id, { folder: isFolder }) // Same as act: a cancelled guide must not silently drop the add
    }
    const par = pageById(id)
    openMenu(anchor.getBoundingClientRect(), [
      nKids && { section: tt('{n} sub-notes', { n: nKids }) },
      { label: tt('Add sub-note'), icon: '＋', action: () => createSub(false) },
      !dbPageOf(id) && !isRowPage(par) && { label: tt('Add folder'), icon: 'folder', action: () => createSub(true) },
      ...pageMenuExtra(id, anchor),
      archItem(() => act(doArchive)),
      trashItem(() => act(() => deletePage(id))),
    ].filter(Boolean), { keyboard: true })
    return
  }
  openMenu(anchor.getBoundingClientRect(), [
    nKids && { section: tt('{n} sub-notes', { n: nKids }) },
    { label: tt('Add sub-note'), icon: '＋', action: () => addPage(id) },
    !dbPageOf(id) && !isRowPage(pageById(id)) && { label: tt('Add folder'), icon: 'folder', action: () => addPage(id, { folder: true }) },
    { label: tt('Duplicate'), icon: '⧉', action: () => duplicatePage(id) },
    { label: tt('Move up'), icon: '↑', action: () => movePage(id, -1) },
    { label: tt('Move down'), icon: '↓', action: () => movePage(id, 1) },
    ...pageMenuExtra(id, anchor),
    ...pageMenuTplX(id),
    S.doc.home !== id && { label: tt('Set as start note'), icon: '🏠', action: () => commit(() => { S.doc.home = id }) },
    archItem(doArchive),
    trashItem(() => deletePage(id)),
  ].filter(Boolean), { keyboard: true })
}
/** Sidebar row + button: choose what to add under this note (no direct add). */
function openAddMenu(id, anchor) {
  if (!pageById(id)) return
  openMenu(anchor.getBoundingClientRect(), [
    { label: tt('Add sub-note'), icon: '＋', action: () => addPage(id) },
    !dbPageOf(id) && !isRowPage(pageById(id)) && { label: tt('Add folder'), icon: 'folder', action: () => addPage(id, { folder: true }) },
  ].filter(Boolean), { keyboard: true })
}
// ---- Page menu extras: rename, move, favorites, copy link, open in new tab -----------------
const pageUrl = (id) => location.href.split('#')[0] + '#p/' + encodeURIComponent(id)
/** Popover anchor spot: that page's sidebar row if visible, otherwise where the menu was opened. */
function pageAnchor(id, anchor) {
  const row = $$('.tnode', ui.sidebar).find((n) => n.dataset.id === id && n.contains(anchor instanceof Node ? anchor : null))
    || $$('.tnode', ui.tree).find((n) => n.dataset.id === id && n.getClientRects().length > 0) // rows in collapsed or hidden page sections have no spot
  return row || anchor
}
function pageMenuExtra(id, anchor) {
  const p = pageById(id)
  if (!p) return []
  const edit = S.mode === 'edit'
  return [
    edit && !pageLocked(p) && { label: tt('Rename'), icon: '✎', action: () => openRenamePop(id, pageAnchor(id, anchor)) },
    edit && { label: tt('Move to'), icon: '↪', hint: tt('Under another note'), action: () => openMovePop(id, pageAnchor(id, anchor)) },
    edit && { label: isFav(p) ? tt('Remove from favorites') : tt('Add to favorites'), icon: isFav(p) ? '★' : '☆', action: () => toggleFav(id) },
    { label: tt('Copy link'), icon: '🔗', action: () => copyText(pageUrl(id), tt('Copied link to note.')) },
    { label: tt('Open in new tab'), icon: '↗', action: () => window.open(pageUrl(id), '_blank', 'noopener') },
    { label: tt('Export…'), icon: 'upload', action: () => openExportDialog(id) },
  ].filter(Boolean)
}
/** Rename in place: icon button + title input. Enter or outside click applies; Esc cancels. */
function openRenamePop(id, anchor) {
  let draft = null, cancelled = false
  openPop(anchor, () => {
    const p = pageById(id)
    if (!p) return null
    const input = h('input', { type: 'text', class: 'rn-name', placeholder: tt('Untitled'), spellcheck: 'false', 'aria-label': tt('Note title') })
    input.value = draft == null ? p.title : draft
    input.addEventListener('input', () => { draft = input.value })
    input.addEventListener('keydown', (e) => {
      if (e.isComposing || e.keyCode === 229) return
      if (e.key === 'Enter') { e.preventDefault(); closePop() }
      else if (e.key === 'Escape') cancelled = true // the popover closes it
    })
    const setIcon = (em) => { commit(() => { const q = pageById(id); q.icon = em; q.updated = nowIso() }); rebuildPop() }
    return h('div', { class: 'rn' },
      h('button', { class: 'pb', type: 'button', title: tt('Change icon'), onclick: (e) => openEmojiPicker(e.currentTarget, setIcon) }, pageIcon(p)),
      input,
      p.icon ? h('button', { class: 'pb', type: 'button', title: tt('Remove icon'), onclick: () => setIcon('') }, svgIcon('x')) : null)
  }, { focus: '.rn-name', onClose: () => {
    const p = pageById(id)
    const title = draft == null ? null : draft.replace(/\n/g, ' ')
    if (cancelled || !p || title == null || title === p.title || S.mode !== 'edit') return
    commit(() => { p.title = title; p.updated = nowIso() })
  } })
  const el = pop && pop.el.querySelector('.rn-name')
  if (el) el.select()
}
/** Move under another parent (at the end), or to the top level if parentId is null. Not under itself or a sub-page. */
function movePageUnder(id, parentId) {
  const p = pageById(id), t = parentId ? pageById(parentId) : null
  if (!p || (parentId && !t) || (p.parent || null) === (parentId || null)) return false
  if (t && (t.id === id || pageDescendants(id).some((q) => q.id === t.id))) return false
  commit(() => {
    const pages = S.doc.pages, from = p.parent
    pages.splice(pages.indexOf(p), 1)
    p.parent = t ? t.id : null
    pages.push(p)
    p.updated = nowIso()
    const d = p.parent !== from && dbPageOf(p.parent)
    if (d) { delete p.folder; afterRowInsert(d, p) } // moved into a database and became a row: assign an ID number
    if (t) { S.expanded.add(t.id); lsSet(expandKey(), [...S.expanded]) }
  })
  return true
}
function openMovePop(id, anchor) {
  let list = [], active = 0
  openPop(anchor, () => {
    const p = pageById(id)
    if (!p) return null
    const banned = new Set([id, ...pageDescendants(id).map((d) => d.id)])
    const arch = archivedIds() // Archived destinations are hidden from the tree, so they cannot be chosen
    const input = h('input', { type: 'text', class: 'pq', placeholder: tt('Search for a destination…'), spellcheck: 'false', 'aria-label': tt('Destination note') })
    const box = h('div', { class: 'mv-list' })
    const paint = () => [...box.children].forEach((el, i) => el.classList.toggle('active', i === active))
    const choose = (i) => {
      const it = list[i]
      if (!it) return
      closePop()
      if (movePageUnder(id, it.id)) toast(it.id ? tt('Moved under “{title}”.', { title: it.title }) : tt('Moved to the top level.'), 1800)
    }
    const fill = () => {
      const q = input.value.trim().toLowerCase()
      list = []
      const topWords = 'Top-level top root top level' // i18n-ignore — words the input understands
      if (p.parent && (!q || topWords.includes(q))) list.push({ id: null, icon: '⤒', title: tt('Move to top level'), path: '' })
      // Databases and their rows are not in the sidebar tree, so exclude them as destinations
      for (const t of S.doc.pages) {
        if (banned.has(t.id) || arch.has(t.id) || t.id === p.parent || t.db || isRowPage(t)) continue
        const title = t.title || tt('Untitled')
        if (q && !title.toLowerCase().includes(q)) continue
        list.push({ id: t.id, icon: pageIcon(t), title, path: ancestors(t).map((a) => a.title || tt('Untitled')).join(' / ') })
        if (list.length >= 60) break
      }
      active = 0
      box.replaceChildren(...list.map((it, i) => h('div', { class: 'oi', onmousedown: (e) => e.preventDefault(), onclick: () => choose(i), onmousemove: () => { if (active !== i) { active = i; paint() } } },
        h('span', null, it.icon), h('span', { class: 'mv-t' }, it.title), it.path ? h('small', null, it.path) : null)))
      if (!list.length) box.append(h('div', { class: 'pad', style: 'color:var(--faint)' }, tt('No notes to move to')))
      paint()
    }
    input.addEventListener('input', fill)
    input.addEventListener('keydown', (e) => {
      if (e.isComposing || e.keyCode === 229) return
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        if (!list.length) return
        active = (active + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length
        paint()
        box.children[active].scrollIntoView({ block: 'nearest' })
      } else if (e.key === 'Enter') { e.preventDefault(); choose(active) }
    })
    fill()
    return h('div', null, h('div', { class: 'sec' }, tt('Move “{title}”', { title: p.title || tt('Untitled') })), input, box)
  }, { focus: '.pq' })
}
