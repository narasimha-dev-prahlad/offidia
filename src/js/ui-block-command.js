// ---- Block command (Ctrl+/): open the menu for the current or selected blocks, filter by input ------------
let blockCmd = null // while open { input }
/** Target blocks for the shortcut: the selected blocks if any, otherwise the block with the caret. */
function shortcutTarget() {
  const heads = selHeads()
  if (heads.length) return { ids: heads, caret: null }
  const c = captureCaret()
  const id = c && c.key !== 'title' ? c.key.split(':')[0] : null
  return id && blockById(id) ? { ids: [id], caret: c } : null
}
function openBlockCmd() {
  if (blockCmd) { closeMenu(); return }
  if (S.mode !== 'edit' || pageLocked()) return
  const tg = shortcutTarget()
  const row = tg && rowEl(tg.ids[0])
  if (!row) return
  const { ids, caret } = tg
  const covered = caret ? new Set(ids) : selCovered()
  closeSlash(); hideFmt()
  const reselect = () => selectBlocks(ids, { scroll: false })
  const back = () => { if (caret) focusEditable(caret.key, caret.offset) }
  const all = [
    { section: tt('Turn into') },
    ...SLASH_ITEMS.filter((it) => TEXT_TYPES.has(it.t) || it.t === 'code')
      .map((it) => ({ label: it.label, icon: it.icon, kw: it.kw + ' Switch turn', action: () => { turnInto(ids, it.t, { focusText: !!caret }); if (!caret) focusSink() } })), // i18n-ignore — search keywords
    ...TOGGLE_TURNS.map((it) => ({ label: it.label, icon: it.icon, kw: it.kw + ' Switch turn', action: () => { turnIntoToggleHeading(ids, it.t, { focusText: !!caret }); if (!caret) focusSink() } })), // i18n-ignore — search keywords
    { label: tt('Note', null, 'turn'), icon: '📄', hint: tt("Nested blocks become the note's content"), kw: 'page Convert to page Subpage turn', action: () => turnIntoPage(ids) },
    { section: tt('Actions') },
    { label: tt('Delete'), icon: '🗑', hint: 'Delete', kw: 'delete remove Clear', danger: true, action: () => { reselect(); deleteSelection() } },
    { label: tt('Duplicate'), icon: '⧉', hint: 'Ctrl+D', kw: 'duplicate copy Copy', action: () => { reselect(); duplicateSelection() } },
    { label: tt('Move up'), icon: '↑', hint: 'Ctrl+Shift+↑', kw: 'move up', action: () => { reselect(); moveSelection(-1) } },
    { label: tt('Move down'), icon: '↓', hint: 'Ctrl+Shift+↓', kw: 'move down', action: () => { reselect(); moveSelection(1) } },
    { label: tt('Comment'), icon: '💬', hint: 'Ctrl+Shift+M', kw: 'comment Comment Discussion Memo', action: () => cmOpenForBlock(ids[0]) },
    { label: tt('Copy link to block'), icon: '🔗', kw: 'link copy Copy link', action: () => copyText(blockLinkUrl(S.pageId, ids[0]), tt('Copied link to block.')) },
    { label: tt('Move to'), icon: '↪', hint: tt('To another note'), kw: 'move to Move Move Another page', action: () => { reselect(); openMoveTo(rect) } },
    ...(ids.length === 1 ? [...imageMenuItems(blockById(ids[0])), ...codeMenuItems(blockById(ids[0]))].map((it) => ({ ...it, kw: 'image code Image Code' })) : []),
    ...colorItems((c) => { setBlockColor(ids, c); back() }).map((it) => (it.section ? it : { ...it, kw: 'color Color ' + (it.label === tt('Default') ? 'default Default color' : '') })), // i18n-ignore — search keywords (the Default item is masked by its display name)
  ]
  const rect = row.getBoundingClientRect()
  const input = h('input', { class: 'menu-filter', placeholder: tt('Filter block commands…'), spellcheck: 'false', 'aria-label': tt('Block commands') })
  input.style.left = Math.max(8, Math.min(rect.left, innerWidth - 256)) + 'px'
  input.style.top = Math.max(8, Math.min(rect.bottom + 4, innerHeight - 48)) + 'px'
  document.body.append(input)
  const ctx = { input }
  const m = openMenu(input.getBoundingClientRect(), all, { keyboard: true, onClose: () => {
    if (blockCmd === ctx) blockCmd = null
    input.remove()
    paintBlockSel()
    if (!document.contains(row)) return
    if (caret) back(); else reselect()
  } })
  blockCmd = ctx
  input.addEventListener('input', () => {
    if (menu !== m) return
    const q = input.value.trim().toLowerCase()
    fillMenu(q ? all.filter((it) => !it.section && (it.label + ' ' + (it.kw || '')).toLowerCase().includes(q)) : all)
  })
  input.addEventListener('blur', () => setTimeout(() => { if (menu === m && document.activeElement !== input) closeMenu() }, 0))
  input.focus({ preventScroll: true })
  for (const r of blockRows()) if (covered.has(r.dataset.id)) r.classList.add('bsel')
}
/** Turn a block into a sub-note (Ctrl+Shift+9, block command): same action as "Convert to page" in the block menu. */
const turnIntoPage = (ids) => blocksToPage(ids)
/** Toggle all toggles on the page at once: expand all if any is closed, otherwise collapse all. */
function toggleAllToggles() {
  const p = curPage()
  const tgs = p && !p.db ? p.blocks.filter(isToggle) : [] // toggle list and toggle headings
  if (!tgs.length) return
  const open = tgs.some((b) => !b.open)
  const apply = () => { for (const b of tgs) { if (open) b.open = true; else delete b.open } }
  if (S.mode === 'edit' && !pageLocked(p)) {
    const c = captureCaret(), had = BS.ids.length > 0
    commit(apply, { focus: c ? [c.key, c.offset] : null })
    if (had) { const keep = BS.ids.filter((id) => rowEl(id)); if (keep.length) selectBlocks(keep, { scroll: false }); else clearBlockSel() }
  } else { apply(); renderBlocks() } // view mode: display state only
  toast(open ? tt('Expanded all toggles.') : tt('Collapsed all toggles.'), 1400)
}

