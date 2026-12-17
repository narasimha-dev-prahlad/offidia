// ---- Button · synced block shared -------------------------------------------------------
// Both blocks are head block + children (following blocks indented deeper). Children are ordinary page blocks, so
// existing editor operations (typing · indenting · dragging · selecting · pasting) work as-is.
const XTYPE_INIT = {
  button: (b) => { b.label = ''; b.icon = ''; b.actions = [] },
  synced: (b) => { b.sync = uid('s'); b.orig = true },
}
const XTYPE_FIELDS = ['label', 'actions', 'editing', 'sync', 'orig', 'mview']
/** Child range of head block [start, end). null if not in page. */
function kidRange(blocks, head) {
  const i = blocks.indexOf(head)
  return i < 0 ? null : [i + 1, subtreeEnd(blocks, i)]
}
/** Create button · synced block from slash menu */
function slashExtra(t, b, el, empty) {
  let id = null
  commit(() => {
    syncEditable(el)
    const nb = empty ? convertBlock(b, t) : insertAfter(b.id, newBlock(t))
    id = nb.id
    if (t === 'synced') id = insertAfter(nb.id, newBlock('p'), { asChild: true }).id
  })
  if (t === 'button') openButtonConfig(id)
  else focusEditable(id, 0)
}
/** Screen bundle outline: marks head · child lines of synced blocks and button templates being edited. */
function decorateGroups() {
  if (!ui.blocks) return
  const p = curPage(), edit = S.mode === 'edit'
  for (const f of $$('.grp-frame', ui.blocks)) f.remove()
  let cur = null
  const mark = (row, cls) => {
    row.classList.add(cls, cur.kind)
    if (cur.kind === 'grp-sync') row.dataset.grp = cur.id // Show outline and bar per mouse · caret (syncUiApply)
    row.style.setProperty('--gi', cur.vis) // Screen indent (differs from model inside columns)
    row.append(h('span', { class: 'grp-frame', 'aria-hidden': 'true' }))
    cur.last = row
  }
  const close = () => { if (cur) cur.last.classList.add('grp-last'); cur = null }
  for (const row of blockRows()) { // Lines inside a column too, in document order
    row.classList.remove('grp-head', 'grp-in', 'grp-last', 'grp-sync', 'grp-tpl', 'grp-hot', 'grp-on')
    delete row.dataset.grp
    const b = blockById(row.dataset.id, p)
    if (!b) continue
    const ind = indentOf(b)
    if (cur && ind <= cur.ind) close()
    if (cur) { if (!row.parentElement.closest('.blk.grp-in')) mark(row, 'grp-in'); continue } // Columns inside bundle: outline on column line only
    const kind = b.type === 'synced' ? 'grp-sync' : b.type === 'button' && b.editing != null && edit ? 'grp-tpl' : null
    if (kind) { cur = { id: b.id, ind, vis: parseFloat(row.style.getPropertyValue('--indent')) || 0, kind, last: row }; mark(row, 'grp-head') }
  }
  close()
  syncUiApply()
}
/** Export · copy use: omit synced head block, write children one level out. Omit button template being edited (button children). */
function exportFlatten(list) {
  if (!list.some((b) => b.type === 'synced' || (b.type === 'button' && b.editing != null))) return list
  const out = [], heads = []
  let skip = -1
  for (const b of list) {
    const ind = indentOf(b)
    if (skip >= 0) { if (ind > skip) continue; skip = -1 }
    while (heads.length && ind <= heads[heads.length - 1]) heads.pop()
    if (b.type === 'synced') { heads.push(ind); continue }
    if (b.type === 'button' && b.editing != null) skip = ind
    out.push(heads.length ? { ...b, indent: ind - heads.length } : b)
  }
  return out
}

// ---- Button block ----------------------------------------------------------------
// { type: 'button', label, icon, actions: [steps…], editing?: step number being edited with template expanded }
// Step: { type: 'insert', where: 'below'|'above', blocks: [blocks…] } insert block bundle above/below button (Notion template button)
//       { type: 'open', page } · { type: 'newpage', title, parent, open } · { type: 'url', url } · { type: 'addrow', db, title, open }
// Clicking runs steps in order (all document-changing steps combined into one undo). Page moves once at very end.
// Insert template stays expanded as button children during Template editing (editing); on finish folds into step blocks.
const BTN_ACTIONS = {
  insert: { label: tt('Insert blocks'), make: () => ({ type: 'insert', where: 'below', blocks: [] }) },
  open: { label: tt('Open note'), make: () => ({ type: 'open', page: '' }) },
  newpage: { label: tt('Create sub-note'), make: () => ({ type: 'newpage', title: '', parent: '', open: true }) },
  url: { label: tt('Open URL'), make: () => ({ type: 'url', url: '' }) },
  addrow: { label: tt('Add row to database'), make: () => ({ type: 'addrow', db: '', title: '', open: false }) },
}
/** Date placeholder in title pattern (btnFill understands Korean and English). Guide shows UI-language one. */
const BTN_DATE_TAG = UI_LANG === 'ko' ? '{{Date}}' : '{{date}}' // i18n-ignore — input keyword
function normalizeButton(out) {
  delete out.html
  out.label = str(out.label)
  out.icon = str(out.icon)
  out.actions = (Array.isArray(out.actions) ? out.actions : []).filter((a) => isObj(a) && BTN_ACTIONS[a.type]).map((a) => {
    const n = { ...a }
    if (a.type === 'insert') {
      n.where = a.where === 'above' ? 'above' : 'below'
      n.blocks = (Array.isArray(a.blocks) ? a.blocks : []).filter(isObj).map((t) => normalizeBlock(t, str(t.id) || uid('b')))
    } else if (a.type === 'open') n.page = str(a.page)
    else if (a.type === 'newpage') { n.title = str(a.title); n.parent = str(a.parent); n.open = a.open !== false }
    else if (a.type === 'url') n.url = safeHref(a.url) || ''
    else if (a.type === 'addrow') { n.db = str(a.db); n.title = str(a.title); n.open = !!a.open }
    return n
  })
  const e = out.editing
  if (Number.isInteger(e) && out.actions[e] && out.actions[e].type === 'insert') out.editing = e; else delete out.editing
}
const buttonText = (b) => (b.icon ? b.icon + ' ' : '') + (b.label || tt('New button'))
/** In view mode hide expanded template (button children). */
const tplHidden = (b, edit) => !edit && b.type === 'button' && b.editing != null
/** Title placeholders to current values: {{Date}} · {{Time}} (also date/time) */
const btnFill = (s) => str(s).replace(/\{\{\s*(Date|date|Time|time)\s*\}\}/gi, (m0, k) => {
  const d = new Date(), z = (n) => String(n).padStart(2, '0')
  return /Date|date/i.test(k) ? `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}` : `${z(d.getHours())}:${z(d.getMinutes())}`
})
function buttonRender(el, b, edit) {
  const body = h('div', { class: 'body' },
    h('button', { class: 'ubtn', title: (b.actions || []).map((a, i) => `${i + 1}. ${BTN_ACTIONS[a.type].label}`).join('\n') || null, onclick: () => runButton(b.id) },
      b.icon ? h('span', null, emojiNode(b.icon)) : null, h('span', null, b.label || tt('New button'))))
  if (edit) body.append(h('button', { class: 'ubtn-cfg', title: tt('Button settings'), onclick: () => openButtonConfig(b.id) }, svgIcon('settings')))
  if (edit && b.editing != null) body.append(h('span', { class: 'ubtn-tpl' }, tt('Editing the template for step {step} — the blocks below are inserted when the button is pressed', { step: b.editing + 1 }),
    h('button', { onclick: () => commit(() => tplFinish(curPage(), b)) }, tt('Done'))))
  el.append(body)
}
/** Open tpl (btn kids)→step form Synced: ref (head) only  */
function tplPack(page, b) {
  const blocks = page.blocks, r = kidRange(blocks, b), base = indentOf(b) + 1
  const slice = blocks.slice(r[0], r[1]), inSlice = new Set(slice), out = []
  let skip = -1, lift = -1
  for (const s of slice) {
    const ind = indentOf(s)
    if (skip >= 0) { if (ind > skip) continue; skip = -1 }
    if (lift >= 0 && ind <= lift) lift = -1
    const c = JSON.parse(JSON.stringify(s))
    setIndent(c, ind - base - (lift >= 0 ? 1 : 0))
    if (s.type === 'synced') {
      // Elsewhere synced: ref only; local-only: plain blocks no-loss 
      if (syncFind(S.doc, s.sync).some((x) => !inSlice.has(x.head))) { delete c.orig; out.push(c); skip = ind } else lift = ind
      continue
    }
    out.push(c)
  }
  return out.length === 1 && out[0].type === 'p' && !out[0].html ? [] : out
}
function tplStart(page, b, idx) {
  if (b.editing != null) tplFinish(page, b)
  const a = b.actions[idx]
  if (!a || a.type !== 'insert') return null
  const kids = cloneBlocks(a.blocks && a.blocks.length ? a.blocks : [newBlock('p')])
  for (const k of kids) setIndent(k, indentOf(k) + indentOf(b) + 1)
  page.blocks.splice(page.blocks.indexOf(b) + 1, 0, ...kids)
  b.editing = idx
  return kids[0].id
}
function tplFinish(page, b) {
  const a = b.actions && b.actions[b.editing], r = kidRange(page.blocks, b)
  if (!r) return
  if (a && a.type === 'insert') a.blocks = tplPack(page, b)
  page.blocks.splice(r[0], r[1] - r[0])
  delete b.editing
}
function runButton(id) {
  const page = curPage(), b = blockById(id)
  if (!b || b.type !== 'button') return
  const acts = b.actions || [], edit = S.mode === 'edit'
  if (!acts.length) { if (edit) openButtonConfig(id); else toast(tt('This button has no actions yet')); return }
  const changes = acts.some((a) => a.type === 'insert' || a.type === 'newpage' || a.type === 'addrow')
  if (changes && !edit) { toast(tt('This button changes the document. Press it in edit mode.'), 3500); return }
  if (changes && pageLocked(page)) { toast(tt('This note is locked. Unlock it to use buttons that change the document'), 3500); return }
  let goTo = null, focusId = null, skipped = 0, rows = 0, below = 0 // below: count inserted so far (step order)    
  const urls = []
  const steps = () => acts.forEach((a, idx) => {
    const blocks = page.blocks, at = blocks.indexOf(b)
    if (a.type === 'insert') {
      const list = cloneBlocks(b.editing === idx ? tplPack(page, b) : a.blocks || [])
      if (!list.length) { skipped++; return }
      for (const nb of list) setIndent(nb, indentOf(nb) + indentOf(b))
      if (a.where === 'above') blocks.splice(at, 0, ...list)
      else { blocks.splice(subtreeEnd(blocks, at) + below, 0, ...list); below += list.length }
      const first = list.find((x) => isRich(x.type) || x.type === 'code')
      if (first && !focusId) focusId = first.id
    } else if (a.type === 'open') {
      if (pageById(a.page)) goTo = a.page; else skipped++
    } else if (a.type === 'newpage') {
      const parentId = a.parent && pageById(a.parent) ? a.parent : page.id
      const np = dbPageOf(parentId) ? newRowPage(parentId) : newPage('', parentId)
      np.title = btnFill(a.title)
      insertRowPage(parentId, np)
      if (parentId === page.id) { const lb = newBlock('page', { page: np.id }); setIndent(lb, indentOf(b)); blocks.splice(subtreeEnd(blocks, at) + below++, 0, lb) }
      S.expanded.add(parentId); lsSet(expandKey(), [...S.expanded])
      if (a.open !== false) goTo = np.id
    } else if (a.type === 'url') {
      const href = safeHref(a.url)
      if (href) urls.push(href); else skipped++
    } else if (a.type === 'addrow') {
      if (!dbPageOf(a.db)) { skipped++; return }
      const row = newRowPage(a.db)
      row.title = btnFill(a.title)
      insertRowPage(a.db, row)
      autoOnAdd(a.db, row)
      rows++
      if (a.open) goTo = row.id
    }
  })
  if (changes) { clearBlockSel(); commit(steps) } else steps()
  for (const u of urls) window.open(u, '_blank', 'noopener')
  if (goTo) go(goTo)
  else if (focusId) focusEditable(focusId, 'end')
  if (skipped) toast(tt('Skipped {n} steps with a missing target or no content', { n: skipped }), 3500)
  else if (rows && !goTo) toast(tt('Added {n} rows', { n: rows }))
}
/** Button setup: name·icon·steps      */
function openButtonConfig(id) {
  const b0 = blockById(id)
  if (!b0 || b0.type !== 'button' || S.mode !== 'edit' || $('.modal-back')) return
  closeMenu(); hideFmt(); clearBlockSel()
  if (b0.editing != null) commit(() => tplFinish(curPage(), b0))
  const draft = { label: b0.label || '', icon: b0.icon || '', actions: JSON.parse(JSON.stringify(b0.actions || [])) }
  const pathName = (p) => [...ancestors(p), p].map((q) => q.title || tt('Untitled')).join(' / ')
  const arch = archivedIds()
  const pages = S.doc.pages.filter((p) => !isRowPage(p) && !arch.has(p.id)).map((p) => [p.id, pathName(p)])
  const dbs = S.doc.pages.filter((p) => p.db && !arch.has(p.id)).map((p) => [p.id, pathName(p)])
  const types = Object.entries(BTN_ACTIONS).filter(([t]) => t !== 'addrow' || dbs.length || draft.actions.some((a) => a.type === 'addrow')).map(([t, d]) => [t, d.label])
  const sel = (value, opts, on) => {
    const s = h('select', { onchange: () => on(s.value) }, opts.map(([v, t]) => h('option', { value: v }, t)))
    s.value = opts.some(([v]) => v === value) ? value : opts[0] ? opts[0][0] : ''
    return s
  }
  const inp = (value, ph, on, grow = true) => {
    const i = h('input', { type: 'text', placeholder: ph, spellcheck: 'false', style: grow ? 'flex:1;min-width:140px' : null, oninput: () => on(i.value) })
    i.value = value || ''
    return i
  }
  const chk = (value, label, on) => {
    const c = h('input', { type: 'checkbox', onchange: () => on(c.checked) })
    c.checked = !!value
    return h('label', { class: 'chk' }, c, label)
  }
  const list = h('div')
  const stepEl = (a, i) => {
    const args = h('div', { class: 'args' })
    if (a.type === 'insert') args.append(sel(a.where, [['below', tt('Below the button')], ['above', tt('Above the button')]], (v) => { a.where = v }),
      h('span', null, tt('{n} template blocks', { n: (a.blocks || []).length })),
      h('button', { class: 'mini lnk', onclick: () => finish(i) }, tt('Save and edit template…')))
    else if (a.type === 'open') args.append(sel(a.page, [['', tt('Select a note…')], ...pages], (v) => { a.page = v }))
    else if (a.type === 'newpage') args.append(inp(a.title, tt('Title (blank for Untitled · {tag} supported)', { tag: BTN_DATE_TAG }), (v) => { a.title = v }),
      sel(a.parent, [['', tt('Under this note')], ...pages], (v) => { a.parent = v }), chk(a.open !== false, tt('Open after creating'), (v) => { a.open = v }))
    else if (a.type === 'url') args.append(inp(a.url, 'https://…', (v) => { a.url = v }))
    else if (a.type === 'addrow') args.append(sel(a.db, [['', tt('Select a database…')], ...dbs], (v) => { a.db = v }),
      inp(a.title, tt('Row title ({tag} supported)', { tag: BTN_DATE_TAG }), (v) => { a.title = v }), chk(a.open, tt('Open after creating'), (v) => { a.open = v }))
    const move = (d) => { const j = i + d; if (j < 0 || j >= draft.actions.length) return; draft.actions.splice(j, 0, draft.actions.splice(i, 1)[0]); paint() }
    return h('div', { class: 'bcfg-step' },
      h('div', { class: 'hd' }, h('span', { class: 'no' }, String(i + 1)),
        sel(a.type, types, (v) => { draft.actions[i] = BTN_ACTIONS[v].make(); paint() }),
        h('span', { style: 'flex:1' }),
        h('button', { class: 'mini', title: tt('Move up'), onclick: () => move(-1) }, svgIcon('arrow-up')),
        h('button', { class: 'mini', title: tt('Move down'), onclick: () => move(1) }, svgIcon('arrow-down')),
        h('button', { class: 'mini', title: tt('Delete step'), onclick: () => { draft.actions.splice(i, 1); paint() } }, svgIcon('x'))),
      args)
  }
  const paint = () => {
    list.replaceChildren(...draft.actions.map(stepEl))
    if (!draft.actions.length) list.append(h('p', null, tt('No actions yet. Add steps below. Steps run in order from top to bottom.')))
  }
  const close = () => back.remove()
  /** Save; numeric tpl expands step to edit    */
  const finish = (tpl = null) => {
    const b = blockById(id)
    close()
    if (!b) return
    const n = { label: draft.label.trim(), icon: draft.icon.trim(), actions: draft.actions }
    normalizeButton(n)
    let focusId = null
    commit(() => {
      Object.assign(b, n)
      if (tpl != null) focusId = tplStart(curPage(), b, tpl)
    })
    if (focusId) focusEditable(focusId, 'end')
  }
  const iconIn = inp(draft.icon, '🙂', (v) => { draft.icon = v }, false)
  iconIn.style.width = '56px'
  iconIn.maxLength = 8
  const nameIn = inp(draft.label, tt('New button'), (v) => { draft.label = v })
  const back = h('div', { class: 'modal-back', onmousedown: (e) => { if (e.target === back) close() },
    onkeydown: (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close() } } },
  h('div', { class: 'modal bcfg', role: 'dialog', 'aria-modal': 'true' }, h('h2', null, tt('Button settings')),
    h('div', { class: 'bcfg-row' }, iconIn, nameIn),
    h('div', { class: 'bcfg-row emo' }, ['', '▶️', '➕', '✅', '📝', '📄', '🔗', '⭐', '🚀', '🗓️', '📌'].map((em) =>
      h('button', { class: 'mini', title: em ? null : tt('No icon'), onclick: () => { draft.icon = em; iconIn.value = em } }, em || '∅'))),
    h('div', { class: 'bcfg-sec' }, tt('Actions to run when pressed')),
    list,
    h('div', { class: 'bcfg-row' }, types.map(([t, label]) => h('button', { class: 'mini add', onclick: () => { draft.actions.push(BTN_ACTIONS[t].make()); paint() } }, '＋ ' + label))),
    h('div', { class: 'acts' }, h('button', { onclick: close }, tt('Cancel')), h('button', { class: 'primary', onclick: () => finish() }, tt('Save')))))
  paint()
  document.body.append(back)
  nameIn.focus()
  nameIn.select()
}

