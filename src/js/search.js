// ---- Search (Ctrl+P) ----------------------------------------------------------
// The search query must contain every word obtained by splitting on whitespace. Filters: scope (title + content / title only / within the current page),
// location (under which page), kind (page / database / row), date (modified·created), sort. With no query, most recent pages first.
const blockPlain = (b) => (BLOCK_DEFS[b.type] ? (BLOCK_DEFS[b.type].plain ? BLOCK_DEFS[b.type].plain(b) : '') : b.type === 'code' ? (b.text || '') + codeCapPlain(b) : MEDIA_TYPES.has(b.type) ? mediaPlain(b) : htmlToText(b.html || b.caption || b.label || ''))
const pageKind = (p) => (p.db ? 'db' : isRowPage(p) ? 'row' : 'page')
const dayStart = (d = new Date()) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
/** Fragments of text with occurrences of the terms wrapped in <mark>. */
function markTerms(text, terms) {
  if (!terms.length || !text) return [text]
  const re = new RegExp('(' + terms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')', 'gi')
  return text.split(re).map((part, i) => (i % 2 ? h('mark', null, part) : part)).filter((x) => x !== '')
}
/** Go to a search result's block: same behavior as a block link (jumpToBlock). */
const revealBlock = (id) => jumpToBlock(id)
function openSearch() {
  if ($('.modal-back')) return
  closeMenu(); closePop(); hideFmt()
  const st = { scope: 'all', under: null, kind: '', field: 'updated', range: '', from: '', to: '', sort: 'rel', picking: false, saved: '' }
  const input = h('input', { spellcheck: 'false' })
  const results = h('div', { class: 'results' })
  const bar = h('div', { class: 'sf' })
  const tplEd = tplEditIds(), arch = archivedIds()
  const index = S.doc.pages.filter((p) => !p.tpl && !tplEd.has(p.id) && !arch.has(p.id)).map((p) => ({ p, title: (p.title || '').toLowerCase(), blocks: null })) // Row templates·archived pages are not searched
  // Comments are searched too: a block comment goes to that block, a page discussion to the page
  const commentsOf = (p) => (Array.isArray(p.comments) ? p.comments.map((t) => ({ id: t.block && blockById(t.block, p) ? t.block : null, text: cmSearchText({ comments: [t] }).trim() })).map((c) => ({ id: c.id, text: c.text && '💬 ' + c.text })) : [])
  const propsOf = (p) => (isRowPage(p) ? [{ id: null, text: rowSearchText(p).trim() }] : []) // A row's property values (including relation, file, and formula results)
  const blocksOf = (it) => it.blocks || (it.blocks = [...it.p.blocks.map((b) => ({ id: b.id, text: blockPlain(b) })), ...commentsOf(it.p), ...propsOf(it.p)].filter((b) => b.text.trim()))
  const recent = recentIds()
  const stamp = (p, field) => Date.parse(field === 'created' ? p.created : p.updated || p.created) || 0
  let list = [], rows = [], active = 0
  const paint = () => rows.forEach((el, i) => el.classList.toggle('active', i === active))
  const sel = (pairs, value, onchange, title) => {
    const s = h('select', { title, class: value && value !== pairs[0][0] ? 'on' : null }, pairs.map(([v, l]) => h('option', { value: v }, l)))
    s.value = value
    s.addEventListener('change', () => { onchange(s.value); renderBar(); render(); input.focus() })
    return s
  }
  const renderBar = () => {
    const under = st.under && pageById(st.under)
    const date = (key) => { const d = h('input', { type: 'date', title: key === 'from' ? tt('From this date') : tt('Until this date') }); d.value = st[key]; d.addEventListener('change', () => { st[key] = d.value; render() }); return d }
    bar.replaceChildren(...[
      sel([['all', tt('Title + content')], ['title', tt('Title only')], ['page', tt('In current note')]], st.scope, (v) => { st.scope = v }, tt('Range', null, 'scope')),
      st.scope === 'page' ? null : h('button', { type: 'button', class: under ? 'on' : null, title: tt('Search only under a specific note'),
        onclick: () => { if (under) st.under = null; else { st.picking = true; st.saved = input.value; input.value = '' } renderBar(); render(); input.focus() } },
      under ? [pageIcon(under), ' ' + tt('Under {title}', { title: under.title || tt('Untitled') }), svgIcon('x', 'dd')] : [tt('All locations'), svgIcon('chevron-down', 'dd')]),
      st.scope === 'page' ? null : sel([['', tt('All types')], ['page', tt('Note')], ['db', tt('Database', null, 'filter')], ['row', tt('Database rows')]], st.kind, (v) => { st.kind = v }, tt('Type')),
      st.scope === 'page' ? null : sel([['', tt('Any date')], ['today', tt('Today')], ['7', tt('Last 7 days')], ['30', tt('Last 30 days')], ['custom', tt('Custom…')]], st.range, (v) => { st.range = v }, tt('Date')),
      st.scope !== 'page' && st.range ? sel([['updated', tt('By last edited')], ['created', tt('By created')]], st.field, (v) => { st.field = v }, tt('Date field')) : null,
      ...(st.scope !== 'page' && st.range === 'custom' ? [date('from'), date('to')] : []),
      st.scope === 'page' ? null : sel([['rel', tt('Best match')], ['updated', tt('Last edited')], ['created', tt('Recently created')], ['name', tt('Name')]], st.sort, (v) => { st.sort = v }, tt('Sort'))].filter(Boolean))
    bar.hidden = st.picking
    input.placeholder = st.picking ? tt('Search under which note? Pick a note') : st.scope === 'page' ? tt('Find in current note') : tt('Search note titles and content')
  }
  const inRange = (p) => {
    if (!st.range) return true
    const t = stamp(p, st.field)
    if (!t) return false
    if (st.range === 'today') return t >= dayStart()
    if (st.range === '7' || st.range === '30') return t >= Date.now() - Number(st.range) * 864e5
    const a = st.from ? dayStart(new Date(st.from + 'T00:00')) : -Infinity, b = st.to ? dayStart(new Date(st.to + 'T00:00')) + 864e5 : Infinity
    return t >= a && t < b
  }
  const snippet = (text, terms) => {
    const low = text.toLowerCase()
    const at = Math.max(0, Math.min(...terms.map((t) => low.indexOf(t)).filter((i) => i >= 0)))
    const from = Math.max(0, at - 24)
    return (from ? '…' : '') + text.slice(from, at + 90).replace(/\s+/g, ' ') + (text.length > at + 90 ? '…' : '')
  }
  const pathOf = (p) => ancestors(p).map((a) => a.title || tt('Untitled')).join(' / ')
  const compute = () => {
    const q = input.value.trim().toLowerCase(), terms = q.split(/\s+/).filter(Boolean)
    if (st.picking) return { terms, hits: index.filter((it) => terms.every((t) => it.title.includes(t))).map((it) => ({ p: it.p, pick: true })) }
    if (st.scope === 'page') {
      const it = index.find((x) => x.p.id === S.pageId)
      const hits = !it || !terms.length ? [] : blocksOf(it).filter((b) => { const low = b.text.toLowerCase(); return terms.every((t) => low.includes(t)) })
        .map((b) => ({ p: it.p, block: b.id, text: b.text }))
      return { terms, hits, inPage: true }
    }
    const hits = []
    for (const it of index) {
      const p = it.p
      if (st.kind && pageKind(p) !== st.kind) continue
      if (st.under && p.id !== st.under && !ancestors(p).some((a) => a.id === st.under)) continue
      if (!inRange(p)) continue
      const hit = { p, score: 0, block: null, text: '' }
      if (terms.length) {
        const inTitle = terms.filter((t) => it.title.includes(t)).length
        let body = null
        if (st.scope === 'all') {
          const bl = blocksOf(it)
          // If all terms are in one block, show that block; otherwise show the first block containing any term
          body = bl.find((b) => { const low = b.text.toLowerCase(); return terms.every((t) => low.includes(t)) }) || bl.find((b) => { const low = b.text.toLowerCase(); return terms.some((t) => low.includes(t)) }) || null
          if (inTitle < terms.length) {
            const all = bl.map((b) => b.text.toLowerCase()).join('\n')
            if (!terms.every((t) => it.title.includes(t) || all.includes(t))) continue
          }
        } else if (inTitle < terms.length) continue
        hit.score = (it.title === q ? 100 : it.title.startsWith(q) ? 70 : it.title.includes(q) ? 50 : inTitle === terms.length ? 40 : inTitle * 5) + (body ? 10 : 0)
        if (body) { hit.block = body.id; hit.text = body.text }
      }
      hits.push(hit)
    }
    const rank = (p) => { const i = recent.indexOf(p.id); return i < 0 ? 1e9 : i }
    const by = {
      rel: (a, b) => (terms.length ? b.score - a.score : rank(a.p) - rank(b.p)),
      updated: (a, b) => stamp(b.p, 'updated') - stamp(a.p, 'updated'),
      created: (a, b) => stamp(b.p, 'created') - stamp(a.p, 'created'),
      name: (a, b) => cmpText(a.p.title || tt('Untitled'), b.p.title || tt('Untitled')),
    }
    hits.sort(by[st.sort]) // Stable sort: ties keep document order
    return { terms, hits }
  }
  const render = () => {
    const { terms, hits, inPage } = compute()
    list = hits.slice(0, 50)
    active = 0
    const out = []
    rows = list.map((it, i) => {
      const p = it.p, path = inPage ? '' : pathOf(p)
      const dated = st.sort === 'updated' || st.sort === 'created'
      const when = !it.pick && !inPage && (dated || st.range) ? stamp(p, dated ? st.sort : st.field) : 0
      const row = h('div', { class: 'res', onclick: () => choose(i), onmousemove: () => { if (active !== i) { active = i; paint() } } },
        h('span', null, inPage ? '¶' : pageIcon(p)),
        h('div', { class: 'rb' }, inPage ? markTerms(snippet(it.text, terms), terms) : markTerms(p.title || tt('Untitled'), it.pick ? [] : terms),
          path ? h('small', null, path) : null,
          !inPage && it.text ? h('small', null, markTerms(snippet(it.text, terms), terms)) : null),
        when ? h('span', { class: 'rd' }, new Date(when).toLocaleDateString(UI_LOCALE)) : null)
      // With neither query nor filters: show recently opened pages first
      if (!inPage && !it.pick && !terms.length && st.sort === 'rel') {
        const isRecent = recent.includes(p.id), prev = list[i - 1]
        if (i === 0 && isRecent) out.push(h('div', { class: 'sec' }, tt('Recent notes')))
        else if (!isRecent && prev && recent.includes(prev.p.id)) out.push(h('div', { class: 'sec' }, tt('All notes')))
      }
      out.push(row)
      return row
    })
    if (!list.length) out.push(h('div', { class: 'res', style: 'color:var(--faint)' }, inPage && !terms.length ? tt('Type something to find') : tt('No results')))
    else if (hits.length > list.length) out.push(h('div', { class: 'sec' }, tt('Showing {n} of {total} results', { total: hits.length, n: list.length })))
    results.replaceChildren(...out)
    paint()
  }
  const close = () => back.remove()
  const choose = (i) => {
    const it = list[i]
    if (!it) return
    if (it.pick) { st.under = it.p.id; st.picking = false; input.value = st.saved; renderBar(); render(); input.focus(); return }
    close()
    if (it.p.id !== S.pageId || !it.block) go(it.p.id)
    else if (sideNarrow()) setSideHidden(true)
    if (it.block) revealBlock(it.block)
  }
  const back = h('div', { class: 'modal-back', style: 'place-items:start center;padding-top:12vh', onmousedown: (e) => { if (e.target === back) close() } },
    h('div', { class: 'modal search' }, input, bar, results))
  input.addEventListener('input', render)
  back.addEventListener('keydown', (e) => {
    if (e.isComposing || e.keyCode === 229) return
    if (e.key === 'Escape') {
      e.preventDefault()
      if (st.picking) { st.picking = false; input.value = st.saved; renderBar(); render(); input.focus() } else close()
      return
    }
    if (e.target !== input) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (list.length) { active = (active + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length; paint(); rows[active].scrollIntoView({ block: 'nearest' }) } }
    else if (e.key === 'Enter') { e.preventDefault(); choose(active) }
  })
  document.body.append(back)
  renderBar()
  render()
  if (!(matchMedia('(pointer:coarse)').matches || innerWidth <= 900)) input.focus() // Mobile: do not auto-open the keyboard
}

