// ---- Tasks ------------------------------------------------------------------------------
// Every to-do block in the document, gathered in one place (sidebar Tasks button, below Library).
// Tabs: open tasks · completed tasks. Grouped by page in document order; search by title or text.
// In edit mode: check, edit (Enter/blur commits, Esc reverts), delete, and add tasks right here.
// One commit per change = one undo step; the owning page's modified time moves. Locked pages are read-only.
// The document can change under the open panel (file/cloud reload), so every edit re-finds page+block by id.
// Synced-copy children (id with '@') duplicate the original: counted once.
const TASKS = { last: 'open' }
const TASKS_MAX = 1000 // Max rows drawn at once (note says to search narrower past this)
/** Pages to gather tasks from: tree order first, then the rest (database rows). Template-edit pages excluded. */
function taskPages() {
  const tplEd = tplEditIds(), arch = archivedIds(), seen = new Set(), out = []
  const add = (p) => { if (!p || seen.has(p.id) || p.tpl || tplEd.has(p.id) || arch.has(p.id) || !Array.isArray(p.blocks)) return; seen.add(p.id); out.push(p) } // Archived notes stay out of Tasks, like reminders
  for (const p of treePages()) add(p)
  for (const p of S.doc.pages) add(p)
  return out
}
const isTaskBlock = (b) => b.type === 'todo' && !String(b.id).includes('@')
/** Every task: [{ page, b }] in document order */
function collectTasks() {
  const out = []
  for (const page of taskPages()) for (const b of page.blocks) if (isTaskBlock(b)) out.push({ page, b })
  return out
}
const taskText = (b) => htmlToText(b.html || '').replace(/\s+/g, ' ').trim()
/** Re-find a task in the current document: { page, b } | null */
function taskLive(pid, bid) {
  const page = pageById(pid), b = page && Array.isArray(page.blocks) ? page.blocks.find((x) => x.id === bid) : null
  return b ? { page, b } : null
}
/** Edit a task's page: commit once, and that page's modified time moves (not the open page's) */
const taskCommit = (page, fn) => commit(() => { fn(); const q = pageById(page.id); if (q && !pageLocked(q)) q.updated = nowIso() }) // Own page's modified time moves, not the open page's
/** Delete one task: children below it stay, one indent up, so hidden content is not deleted with the row */
function taskRemove(blocks, b) {
  const i = blocks.indexOf(b)
  if (i < 0) return
  const end = subtreeEnd(blocks, i)
  for (let j = i + 1; j < end; j++) setIndent(blocks[j], indentOf(blocks[j]) - 1)
  blocks.splice(i, 1)
  if (!blocks.length) blocks.push(newBlock('p'))
}
/** Where a new task goes: right below the page's last task (and its children), same indent; else page end */
function taskAddAt(blocks) {
  for (let i = blocks.length - 1; i >= 0; i--) if (isTaskBlock(blocks[i])) return { at: subtreeEnd(blocks, i), ind: indentOf(blocks[i]) }
  return { at: blocks.length, ind: 0 }
}
function openTasks(tab) {
  // keep: tasks just (un)checked in this tab stay listed. draft: a new task opened with +, not yet on its page { pid, b }
  const st = { tab: tab === 'done' || tab === 'open' ? tab : TASKS.last, keep: new Set(), draft: null }
  const P = openPanel(tt('Tasks'), 'tasks')
  const head = P.body.parentElement.querySelector('.xp-head h2')
  if (head) head.prepend(iconSlot('list-checks'))
  const tabs = h('div', { class: 'lib-tabs', role: 'tablist' })
  const input = h('input', { type: 'search', class: 'xp-in grow', placeholder: tt('Search tasks'), spellcheck: 'false', 'aria-label': tt('Search tasks') })
  const note = h('div', { class: 'lib-note', hidden: true })
  const ro = h('div', { class: 'lib-note tasks-ro', hidden: true }, tt('View mode. Press Edit to check or change tasks.'))
  const list = h('div', { class: 'xp-list tasks-list', 'aria-label': tt('Tasks') })
  const canEdit = (page) => S.mode === 'edit' && !pageLocked(page)
  const isDraft = (bid) => !!(st.draft && st.draft.b.id === bid)
  let editing = null // Task being edited { el, pid, bid, base }; base = sanitized starting text, unchanged = no commit
  /** New task: text present -> put on its page; empty -> withdraw the row (nothing happened) */
  const placeDraft = (el) => {
    const d = st.draft
    st.draft = null
    const html = el.isConnected ? sanitizeInline(el.innerHTML) : ''
    const page = pageById(d.pid)
    if (!page || !canEdit(page) || !htmlToText(html).trim()) { el.closest('.task-row')?.remove(); return }
    taskCommit(page, () => {
      const { at, ind } = taskAddAt(page.blocks)
      d.b.html = html
      setIndent(d.b, ind)
      page.blocks.splice(at, 0, d.b)
    })
  }
  const flush = () => { // Commit the text being edited
    const e = editing
    editing = null
    if (!e) return
    if (isDraft(e.bid)) { placeDraft(e.el); return }
    if (!e.el.isConnected) return
    const html = sanitizeInline(e.el.innerHTML)
    if (html === e.base) return // Clicked without changing anything
    const t = taskLive(e.pid, e.bid)
    if (t && canEdit(t.page) && html !== (t.b.html || '')) taskCommit(t.page, () => { t.b.html = html })
  }
  // Esc while editing: discard only the edit (draft row withdrawn too); otherwise close the panel. Runs before the panel Esc (capture).
  const onEsc = (e) => {
    if (e.key !== 'Escape' || !editing || e.isComposing) return
    e.preventDefault(); e.stopPropagation()
    const { el, pid, bid } = editing
    editing = null
    if (isDraft(bid)) { st.draft = null; el.closest('.task-row')?.remove(); input.focus(); return }
    const t = taskLive(pid, bid)
    el.innerHTML = t ? sanitizeInline(t.b.html || '') : ''
    el.blur()
  }
  window.addEventListener('keydown', onEsc, true)
  const close = P.close
  P.close = () => { flush(); window.removeEventListener('keydown', onEsc, true); close() }
  const openAt = (pid, bid) => {
    P.close()
    if (!pageById(pid)) return
    if (sideNarrow()) setSideHidden(true)
    if (pid !== S.pageId) go(pid)
    if (bid && taskLive(pid, bid)) setTimeout(() => jumpToBlock(bid), 0)
  }
  const row = (t, terms) => {
    const { page, b } = t, pid = page.id, bid = b.id, edit = canEdit(page)
    const cb = h('input', { type: 'checkbox', disabled: !edit, 'aria-label': tt('Done') })
    cb.checked = !!b.checked
    cb.addEventListener('change', () => {
      const on = cb.checked
      flush()
      const x = taskLive(pid, bid)
      if (x && canEdit(x.page)) {
        st.keep.add(bid)
        taskCommit(x.page, () => { if (on) x.b.checked = true; else delete x.b.checked })
      }
      paint()
    })
    const txt = h('span', { class: 'task-txt', spellcheck: 'false' })
    if (edit) { // Editable even while searching (display keeps the original text)
      txt.innerHTML = sanitizeInline(b.html || '')
      txt.contentEditable = 'true'
      txt.dataset.ph = tt('To-do')
      txt.addEventListener('focus', () => { editing = { el: txt, pid, bid, base: sanitizeInline(txt.innerHTML) } })
      txt.addEventListener('blur', () => { if (editing && editing.el === txt) flush() })
      txt.addEventListener('keydown', (e) => {
        if (e.isComposing || e.keyCode === 229) return
        if (e.key === 'Enter') { e.preventDefault(); txt.blur() }
      })
    } else {
      const s = taskText(b)
      if (terms.length) txt.append(...markTerms(s, terms)); else txt.innerHTML = sanitizeInline(b.html || '')
      if (!s) txt.dataset.ph = tt('To-do')
    }
    return h('div', { class: 'xp-row task-row' + (b.checked ? ' done' : ''), dataset: { id: bid, page: pid } },
      h('span', { class: 'task-cb' }, cb), txt,
      h('span', { class: 'task-acts' },
        h('button', { type: 'button', class: 'task-btn', title: tt('View on page'), onclick: () => openAt(pid, bid) }, svgIcon('arrow-up-right')),
        edit && h('button', { type: 'button', class: 'task-btn task-del', title: tt('Delete'), onclick: () => {
          flush()
          const x = taskLive(pid, bid)
          if (x && canEdit(x.page)) taskCommit(x.page, () => taskRemove(x.page.blocks, x.b))
          paint()
        } }, svgIcon('trash-2'))))
  }
  /** +: open an empty row at the end of that page's group and focus it; Enter/blur puts it on the page */
  const addTo = (pid) => {
    flush()
    const page = pageById(pid)
    if (!page || !canEdit(page)) { paint(); return }
    st.draft = { pid, b: newBlock('todo') }
    st.tab = 'open'
    input.value = ''
    paint()
    const el = list.querySelector(`.task-row[data-id="${CSS.escape(st.draft.b.id)}"] .task-txt`)
    if (el) { el.focus(); el.scrollIntoView({ block: 'nearest' }) }
  }
  const paint = () => {
    TASKS.last = st.tab
    const all = collectTasks()
    const nOpen = all.filter((t) => !t.b.checked).length
    tabs.replaceChildren(...[['open', tt('Open'), nOpen], ['done', tt('Done'), all.length - nOpen]].map(([key, label, n]) =>
      h('button', { type: 'button', role: 'tab', 'aria-selected': String(key === st.tab), dataset: { tab: key },
        onclick: () => { flush(); st.tab = key; st.keep.clear(); paint() } }, label, h('small', null, String(n)))))
    const anyEdit = S.mode === 'edit'
    ro.hidden = anyEdit
    const terms = input.value.trim().toLowerCase().split(/\s+/).filter(Boolean)
    const want = (t) => st.keep.has(t.b.id) || (st.tab === 'done' ? !!t.b.checked : !t.b.checked)
    const match = (t) => { if (!terms.length) return true; const s = (taskText(t.b) + ' ' + titleOf(t.page)).toLowerCase(); return terms.every((w) => s.includes(w)) }
    const shown = all.filter((t) => want(t) && match(t))
    const cut = shown.slice(0, TASKS_MAX)
    note.hidden = cut.length === shown.length
    note.textContent = note.hidden ? '' : tt('Showing {shown} of {n}. Search to narrow down.', { n: shown.length, shown: cut.length })
    const groups = new Map()
    for (const t of cut) { if (!groups.has(t.page)) groups.set(t.page, []); groups.get(t.page).push(t) }
    const dp = st.draft && pageById(st.draft.pid)
    if (dp && st.tab === 'open') { if (!groups.has(dp)) groups.set(dp, []); groups.get(dp).push({ page: dp, b: st.draft.b }) } // The new-task row sits at the end of its page group
    else st.draft = null
    const out = []
    for (const [page, ts] of groups) {
      const path = ancestors(page).map(titleOf).join(' / ')
      out.push(h('div', { class: 'tasks-group', dataset: { page: page.id } },
        h('div', { class: 'tasks-ghead' },
          h('button', { type: 'button', class: 'tasks-page', title: tt('Open page'), onclick: () => openAt(page.id) },
            h('span', { class: 'ic' }, pageIcon(page)), h('b', null, ...markTerms(titleOf(page), terms)), path && h('small', null, path)),
          st.tab === 'open' && canEdit(page) && h('button', { type: 'button', class: 'task-btn task-add', title: tt('Add to-do'), onclick: () => addTo(page.id) }, svgIcon('plus'))),
        ...ts.map((t) => row(t, terms))))
    }
    list.replaceChildren(...(out.length ? out : [h('div', { class: 'xp-empty' }, terms.length ? tt('No results')
      : st.tab === 'done' ? tt('No completed tasks') : tt('No open tasks. Make one on a page with [] or /todo.'))]))
  }
  input.addEventListener('input', () => { flush(); paint() })
  P.body.append(tabs, h('div', { class: 'xp-bar' }, input), ro, note, list)
  paint()
  input.focus()
  return P
}
