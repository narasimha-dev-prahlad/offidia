// ---- Table of contents · Breadcrumb ----------------------------------------------------------------
function tocEntries(list = curPage().blocks) {
  return list.filter((b) => isHeading(b.type)).map((b) => ({ id: b.id, level: +b.type[1], text: htmlToText(b.html).trim() })).filter((e) => e.text)
}
defineBlock('toc', {
  live: true,
  sig: () => JSON.stringify(tocEntries()),
  render(b, el) {
    const list = tocEntries(), top = Math.min(3, ...list.map((e) => e.level))
    el.dataset.sig = JSON.stringify(list)
    el.append(h('nav', { class: 'body toc', 'data-norubber': '', 'aria-label': tt('Table of contents') }, list.length
      ? list.map((e) => h('a', { class: 'toc-i', href: '#', style: `--lv:${e.level - top}`, onclick: (ev) => { ev.preventDefault(); scrollToBlock(e.id) } }, e.text))
      : h('div', { class: 'toc-empty' }, tt('Add heading blocks to build a table of contents here'))))
  },
  md(b, pad, list) { const es = tocEntries(list), top = Math.min(3, ...es.map((e) => e.level)); return es.length ? es.map((e) => '  '.repeat(e.level - top) + '- ' + e.text).join('\n') : null },
  html(b, list) { return tocEntries(list).map((e) => `<p>${'&nbsp;'.repeat((e.level - 1) * 4)}${escapeHtml(e.text)}</p>`).join('') },
  slash: [{ t: 'toc', label: tt('Table of contents'), hint: tt('Links to the headings on this note'), icon: '☰', kw: 'toc table of contents outline Table of contents contents outline', make: () => [newBlock('toc'), newBlock('p')] }],
})
const crumbTrail = (p = curPage()) => [...ancestors(p), p]
const crumbText = (q) => `${iconText(q.icon, q.db ? '🗂️' : '📄')} ${q.title || tt('Untitled')}` // Text only(sig/html) 
defineBlock('breadcrumb', {
  live: true,
  sig: () => crumbTrail().map((q) => q.id + '\n' + str(q.icon) + '\n' + crumbText(q)).join('\n'),
  render(b, el) {
    const trail = crumbTrail()
    el.dataset.sig = BLOCK_DEFS.breadcrumb.sig()
    el.append(h('nav', { class: 'body bcrumb', 'data-norubber': '', 'aria-label': tt('Breadcrumb') }, trail.flatMap((q, i) => [
      i ? h('span', { class: 'sep' }, '/') : null,
      h('a', { href: '#p/' + q.id, class: i === trail.length - 1 ? 'cur' : null, title: q.title || tt('Untitled') }, pageIcon(q), ' ', q.title || tt('Untitled'))])))
  },
  md: () => crumbTrail().map((q) => `[${q.title || tt('Untitled')}](#p/${q.id})`).join(' / '),
  html: () => `<p>${crumbTrail().map((q) => escapeHtml(crumbText(q))).join(' / ')}</p>`,
  slash: [{ t: 'breadcrumb', label: tt('Breadcrumb'), hint: tt("Path of this note's parent notes"), icon: '⋯/', kw: 'breadcrumb path Breadcrumb path parent breadcrumb location', make: () => [newBlock('breadcrumb'), newBlock('p')] }],
})

