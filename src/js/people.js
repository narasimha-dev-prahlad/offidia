// ---- Members (people) ---------------------------------------------------------------
// The document's member list: S.doc.people = [{ id: 'u…', name, avatar?, email?, notion? }] (fields absent when empty — compatible with older documents).
//   · People imported from other apps (authors · mentions · person properties · comment authors) all reference this list by id. A name change does not move the references.
//   · avatar: 'asset:key' | https URL | none (first letter of the name). notion: Notion user id (links to the same person on re-import).
//   · Replace the list with a new array on every change (undo snapshots hold the reference — extraSnap).
// References
//   · In-text mention: <span data-person="u…">@Name</span>. Redrawn showing the current name (decoratePeople).
//   · Page: by (creator), editor { id, at } (last editor). editor is valid only when at equals the page's edited time —
//     editing in this app changes the edited time, so it drops out on its own (this app does not know who edited it).
//   · Database: person property (person — value is an array of member ids); creator (created_by) · last editor (last_edited_by) read the page fields above.
//   · Comments: items[].by
const PERSON_TYPES = new Set(['person', 'created_by', 'last_edited_by'])
const PERSON_ID = /^[\w~.-]{1,80}$/
const peopleOf = (doc = S.doc) => (doc && Array.isArray(doc.people) ? doc.people : [])
let PIDX = { src: null, map: new Map(), nameless: new Map() }
function personById(id) {
  const list = peopleOf()
  if (PIDX.src !== list) PIDX = { src: list, map: new Map(list.map((p) => [p.id, p])), nameless: new Map(list.filter((p) => !p.name).map((p, i) => [p.id, i + 1])) }
  return (typeof id === 'string' && PIDX.map.get(id)) || null
}
/** Display name. For a person whose name is unknown (a Notion guest · someone who left the workspace — the Notion API hides names): "Unnamed user N":
 *  the Nth nameless person in the member list, so they remain distinguishable. Fill in names via Document menu › Members… (openPeopleDialog) */
function personLabel(p) {
  if (p.name) return p.name
  personById(p.id) // Sync PIDX with the current list
  return tt('Unnamed user {n}', { n: PIDX.nameless.get(p.id) || 1 })
}
/** Sanitize a member list from an untrusted document (checks only name · avatar · email · Notion id; unknown fields are preserved) */
function normalizePeople(doc) {
  if (!('people' in doc)) return
  const seen = new Set(), out = []
  for (const p of Array.isArray(doc.people) ? doc.people : []) {
    if (!isObj(p) || !PERSON_ID.test(str(p.id)) || seen.has(p.id)) continue
    seen.add(p.id)
    const o = { ...p, id: p.id, name: str(p.name).trim().slice(0, 200) }
    const av = safeSrc(p.avatar)
    if (av && /^(asset:|https:|data:image\/)/i.test(av)) o.avatar = av; else delete o.avatar
    if (str(p.email)) o.email = str(p.email).slice(0, 200); else delete o.email
    if (str(p.notion)) o.notion = str(p.notion); else delete o.notion
    out.push(o)
  }
  if (out.length) doc.people = out; else delete doc.people
}
/** Add or edit members (as a new array · new objects). list: [{ id, … }] — the same id overwrites */
function putPeople(list) {
  if (!list.length) return
  const byId = new Map(peopleOf().map((p) => [p.id, p]))
  for (const p of list) byId.set(p.id, { ...(byId.get(p.id) || {}), ...p })
  S.doc.people = [...byId.values()]
}
const personName = (id) => { const p = personById(id); return p ? personLabel(p) : tt('Unknown user') }
const personColor = (id) => COLOR_NAMES[cyrb53(str(id)) % COLOR_NAMES.length]
const personInitial = (name) => (Array.from(str(name).trim())[0] || '?').toUpperCase()
/** Find by name (case-insensitive). With create, make a new member when absent */
function personByName(name, create = false) {
  name = str(name).trim().replace(/^@/, '')
  if (!name) return null
  const low = name.toLowerCase()
  const hit = peopleOf().find((p) => p.name.toLowerCase() === low)
  if (hit || !create) return hit || null
  const p = { id: uid('u'), name }
  putPeople([p])
  return p
}
/** Shape { id, name, color } so database code treats a person like an option */
function personOpt(id) { const p = personById(id); return p ? { id: p.id, name: personLabel(p), color: personColor(p.id), person: true } : null }
/** Selectable values for a property: person properties use the document's members, others use options */
const propOpts = (p) => (p && PERSON_TYPES.has(p.type) ? peopleOf().map((x) => personOpt(x.id)) : (p && p.options) || [])
/** Member id of the page's creator · last editor (only when valid). '' if none */
const pageCreator = (p) => (p && typeof p.by === 'string' && PERSON_ID.test(p.by) ? p.by : '')
function pageEditor(p) {
  const e = p && isObj(p.editor) ? p.editor : null
  return e && typeof e.id === 'string' && PERSON_ID.test(e.id) && e.at && e.at === (p.updated || p.created) ? e.id : ''
}
/** Avatar (circle): the image if there is one, otherwise the first letter of the name */
function personFace(id, cls = '') {
  const p = personById(id), name = p ? p.name : '', src = p && p.avatar ? safeSrc(resolveSrc(p.avatar)) : ''
  const el = h('span', { class: 'pf' + (cls ? ' ' + cls : '') + (src ? ' img' : ''), 'aria-hidden': 'true', dataset: { c: personColor(id) } }, src ? '' : personInitial(name || '?'))
  if (src) el.style.backgroundImage = `url("${src.replace(/["\\\s]/g, (c) => encodeURIComponent(c))}")`
  return el
}
/** Avatar + name */
function personChip(id, cls = '') {
  const p = personById(id)
  return h('span', { class: 'person' + (p ? '' : ' missing') + (cls ? ' ' + cls : ''), title: p && p.email ? `${personName(id)} <${p.email}>` : personName(id), dataset: { person: id } },
    personFace(id), h('span', { class: 'pn' }, personName(id)))
}

// ---- In-text mentions ----
/** Sanitize: an untrusted <span data-person> → a clean mention (id-only attribute, text "@Name"). null if not an id */
function cleanPersonChip(src) {
  const id = str(src.getAttribute('data-person'))
  if (!PERSON_ID.test(id)) return null
  const el = INERT.createElement('span')
  el.setAttribute('data-person', id)
  const t = str(src.textContent).trim()
  el.textContent = t ? (t.startsWith('@') ? t : '@' + t) : '@'
  return el
}
/** Decorate a mention with the current name. A single unit in edit mode */
function decoratePeople(root, edit = S.mode === 'edit') {
  for (const s of root.querySelectorAll('span[data-person]')) {
    const id = s.getAttribute('data-person'), p = personById(id)
    const label = '@' + (p ? personLabel(p) : s.textContent.replace(/^@/, '') || tt('Unknown user'))
    if (s.textContent !== label) s.textContent = label
    s.classList.add('pmention')
    s.classList.toggle('missing', !p)
    s.title = p ? (p.email ? `${personLabel(p)} <${p.email}>` : personLabel(p)) : tt('Not a member of this document')
    if (edit && s.contentEditable !== 'false') s.contentEditable = 'false'
  }
}
/** Person item in the "@" menu */
function personLinkItems(q, ctx) {
  const list = peopleOf()
  if (!list.length) return []
  const ql = q.trim().toLowerCase().replace(/^@/, '')
  const score = (p) => { const t = (p.name || '').toLowerCase(); return !ql ? 0 : t === ql ? 3 : t.startsWith(ql) ? 2 : t.includes(ql) || str(p.email).toLowerCase().startsWith(ql) ? 1 : -1 }
  const found = list.map((p) => [p, score(p)]).filter(([, s]) => s >= 0).sort((a, b) => b[1] - a[1] || cmpText(a[0].name, b[0].name)).slice(0, ql ? 6 : 4)
  if (!found.length) return []
  return [{ section: tt('Person') }, ...found.map(([p]) => ({ person: p.id, label: personLabel(p), icon: personFace(p.id), hint: p.email || null, action: () => pickPerson(ctx, p.id) }))]
}
function pickPerson(ctx, id) {
  const el = ctx.el
  if (!blockById(ctx.id) || !document.contains(el)) return
  const end = Math.max(caretOffset(el), ctx.start + ctx.len)
  domEdit(el, () => {
    const r = rangeOf(el, ctx.start, end)
    r.deleteContents()
    const s = document.createElement('span')
    s.setAttribute('data-person', id)
    s.textContent = '@' + personName(id)
    const sp = document.createTextNode(' ')
    r.insertNode(sp)
    r.insertNode(s)
    decoratePeople(el)
    const c = document.createRange()
    c.setStart(sp, 1)
    c.collapse(true)
    getSelection().removeAllRanges()
    getSelection().addRange(c)
  })
}

// ---- Picking a person property ----
function openPersonPop(dbId, rowId, propId, anchor) {
  let q = '', active = 0, items = []
  const ctx = () => { const dbp = dbPageOf(dbId), row = pageById(rowId), p = dbp && propById(dbp, propId); return dbp && row && p ? { dbp, row, p } : null }
  const cur = () => { const x = ctx(), v = x ? propVal(x.row, x.p) : null; return Array.isArray(v) ? v.filter((id) => typeof id === 'string') : [] }
  const pick = (it) => {
    if (!it || !ctx()) return
    dbCommit(() => {
      const y = ctx()
      const id = it.create ? personByName(it.create, true).id : it.id
      const now = cur()
      setPropVal(y.row, y.p, now.includes(id) ? now.filter((k) => k !== id) : [...now, id])
    })
    q = ''; active = 0
    rebuildPop()
  }
  openPop(anchor, () => {
    if (!ctx()) return null
    const ids = cur()
    const input = h('input', { type: 'text', class: 'oq', placeholder: tt('Search or add a person'), value: q })
    const curBox = h('div', { class: 'cur' }, ids.map((id) => h('span', { class: 'pill person-pill' }, personFace(id), ' ', personName(id),
      h('b', { class: 'x', title: tt('Remove'), onmousedown: (e) => e.preventDefault(), onclick: () => pick({ id }) }, svgIcon('x')))))
    const ql = q.trim().toLowerCase()
    items = peopleOf().filter((p) => !ql || p.name.toLowerCase().includes(ql) || str(p.email).toLowerCase().includes(ql)).sort((a, b) => cmpText(a.name, b.name)).map((p) => ({ id: p.id }))
    if (q.trim() && !peopleOf().some((p) => p.name.toLowerCase() === ql)) items.push({ create: q.trim() })
    if (active >= items.length) active = Math.max(0, items.length - 1)
    const list = h('div', { class: 'olist' }, items.map((it, i) => h('div', { class: 'oi' + (i === active ? ' active' : ''), onmousedown: (e) => e.preventDefault(), onclick: () => pick(it), onmousemove: () => { if (active !== i) { active = i; for (const [k, el] of Array.from(list.children).entries()) el.classList.toggle('active', k === i) } } },
      it.id ? [personChip(it.id), ids.includes(it.id) ? h('span', { class: 'ck' }, svgIcon('check')) : null]
        : [h('span', { class: 'faint' }, tt('Add') + ' '), h('span', { class: 'person' }, h('span', { class: 'pf', dataset: { c: 'gray' } }, personInitial(it.create)), h('span', { class: 'pn' }, it.create))])))
    if (!items.length) list.append(h('div', { class: 'faint pad' }, tt('Type a name to add a person')))
    input.addEventListener('input', () => { q = input.value; active = 0; rebuildPop() })
    input.addEventListener('keydown', (e) => {
      if (e.isComposing || e.keyCode === 229) return
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (items.length) { active = (active + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length; rebuildPop() } }
      else if (e.key === 'Enter') { e.preventDefault(); pick(items[active]) }
      else if (e.key === 'Backspace' && !input.value && ids.length) { e.preventDefault(); pick({ id: ids[ids.length - 1] }) }
    })
    return h('div', { class: 'opop ppop' }, curBox, input, h('div', { class: 'sec' }, tt('Pick or add people (multiple)')), list)
  }, { focus: '.oq', cls: 'wide' })
}

// ---- Merging with another document ----
/** Only members referenced by the pages (when importing part of another document) */
function peopleUsed(list, pages) {
  if (!list.length) return []
  const s = JSON.stringify(pages)
  return list.filter((p) => s.includes('"' + p.id + '"') || s.includes('\\"' + p.id + '\\"'))
}
/** Merge incoming members into this document's members → Map(incoming id → this document's id) (only what changes).
 *  Same person: same Notion id, or same id and name. Empty name · avatar · email are filled from the incoming member */
function mergePeople(list) {
  const umap = new Map(), put = []
  const byId = new Map(peopleOf().map((p) => [p.id, p])), byNotion = new Map()
  for (const p of byId.values()) if (p.notion) byNotion.set(p.notion, p)
  for (const p of list) {
    if (!isObj(p) || !PERSON_ID.test(str(p.id))) continue
    const same = byId.get(p.id), hit = (p.notion && byNotion.get(p.notion)) || (same && same.name === p.name ? same : null)
    if (hit) {
      if (hit.id !== p.id) umap.set(p.id, hit.id)
      const fill = {}
      for (const k of ['name', 'avatar', 'email']) if (!hit[k] && p[k]) fill[k] = p[k]
      if (Object.keys(fill).length) { const q = { ...hit, ...fill }; put.push(q); byId.set(q.id, q) }
      continue
    }
    let id = p.id
    if (byId.has(id)) { id = uid('u'); umap.set(p.id, id) }
    const q = { ...p, id }
    put.push(q)
    byId.set(id, q)
    if (q.notion) byNotion.set(q.notion, q)
  }
  putPeople(put)
  return umap
}
/** Change the id of person mentions in text */
function remapPersonHtml(html, umap) {
  if (!umap.size || !str(html).includes('data-person')) return html
  const d = INERT.createElement('div')
  d.innerHTML = html
  for (const s of d.querySelectorAll('span[data-person]')) { const id = umap.get(s.getAttribute('data-person')); if (id) s.setAttribute('data-person', id) }
  return d.innerHTML
}
/** Change one page's member references (creator · last editor · person property values · comment authors). personProps: this page(row)'s person property ids */
function remapPersonRefs(q, umap, personProps) {
  if (!umap.size) return q
  const m = (id) => umap.get(id) || id
  if (typeof q.by === 'string') q.by = m(q.by)
  if (isObj(q.editor) && typeof q.editor.id === 'string') q.editor = { ...q.editor, id: m(q.editor.id) }
  if (isObj(q.props) && personProps && personProps.length) { q.props = { ...q.props }; for (const pid of personProps) if (Array.isArray(q.props[pid])) q.props[pid] = q.props[pid].map(m) }
  if (Array.isArray(q.comments)) q.comments = q.comments.map((t) => (isObj(t) && Array.isArray(t.items) && t.items.some((c) => isObj(c) && umap.has(c.by)) ? { ...t, items: t.items.map((c) => (isObj(c) && umap.has(c.by) ? { ...c, by: m(c.by) } : c)) } : t))
  if (isObj(q.db) && Array.isArray(q.db.views)) { // Person-typed filter values in views keep old member ids on merge
    const personPropIds = new Set((q.db.props || []).filter((x) => PERSON_TYPES.has(x.type)).map((x) => x.id))
    const walkF = (f) => { if (!isObj(f)) return; if (personPropIds.has(f.prop) && typeof f.value === 'string') f.value = m(f.value); if (Array.isArray(f.items)) f.items.forEach(walkF); if (isObj(f.and)) walkF(f.and) }
    q.db.views = q.db.views.map((v) => { if (!isObj(v)) return v; const nv = { ...v }; let filters = v.filters; if (Array.isArray(filters)) { filters = JSON.parse(JSON.stringify(filters)); filters.forEach(walkF) } else if (isObj(filters)) { filters = JSON.parse(JSON.stringify(filters)); walkF(filters) } nv.filters = filters; return nv })
  }
  return q
}

// ---- Editing members (Document menu › Members…) ----
// Some people imported from other apps have unknown names: the Notion API hides the names of guests · people who left the workspace (person properties · authors get only the id,
// mention text is "@Anonymous", GET /users/{id} returns 404). Names are filled in here; when the Notion id matches, re-importing still links to the same member, and
// for people Notion gives no name to, the filled-in name remains (notionPeople · mergePeople). To help recognize who they are, also show the pages they created · edited and
// counts of mentions · person properties, plus a few recent page titles.
/** Where each member is referenced in this document → Map(id → { made, edited, mentions, props, recent: [[time, title]] }) */
function personUses() {
  const out = new Map(), get = (id) => { if (!out.has(id)) out.set(id, { made: 0, edited: 0, mentions: 0, props: 0, recent: [] }); return out.get(id) }
  const personProps = new Map() // Database page id → person property ids
  for (const p of S.doc.pages) if (p.db && Array.isArray(p.db.props)) personProps.set(p.id, p.db.props.filter((x) => x.type === 'person').map((x) => x.id))
  for (const p of S.doc.pages) {
    const by = pageCreator(p), ed = pageEditor(p), at = p.updated || p.created || ''
    if (by) { const u = get(by); u.made++; u.recent.push([at, p.title]) }
    if (ed && ed !== by) { const u = get(ed); u.edited++; u.recent.push([at, p.title]) }
    for (const b of p.blocks || []) if (typeof b.html === 'string' && b.html.includes('data-person')) for (const m of b.html.matchAll(/data-person="([^"]+)"/g)) get(m[1]).mentions++
    for (const k of personProps.get(p.parent) || []) for (const id of Array.isArray(p.props && p.props[k]) ? p.props[k] : []) get(id).props++
  }
  return out
}
async function openPeopleDialog() {
  const list = peopleOf()
  if (!list.length) { toast(tt('This document has no members')); return }
  const uses = personUses(), num = (n) => n.toLocaleString(UI_LOCALE)
  const rows = list.map((p) => {
    const u = uses.get(p.id) || { made: 0, edited: 0, mentions: 0, props: 0, recent: [] }
    const input = h('input', { type: 'text', class: 'pd-name', value: p.name || '', placeholder: personLabel(p), maxlength: 200, 'aria-label': tt('Name') })
    const facts = [u.made && tt('Created {n} notes', { n: num(u.made) }), u.edited && tt('Last edited {n} notes', { n: num(u.edited) }),
      u.mentions && tt('{n} mentions', { n: num(u.mentions) }), u.props && tt('In {n} person properties', { n: num(u.props) })].filter(Boolean)
    const titles = [...new Set(u.recent.sort((a, b) => cmpText(b[0], a[0])).map((x) => str(x[1]).trim()).filter(Boolean))].slice(0, 3)
    return { p, input, el: h('div', { class: 'pd-row' + (p.name ? '' : ' nameless') }, personFace(p.id),
      h('div', { class: 'pd-main' }, input,
        h('div', { class: 'pd-facts' }, [facts.join(' · ') || tt('Not referenced in this document'), p.email ? ' · ' + p.email : ''].join('')),
        titles.length ? h('div', { class: 'pd-recent' }, tt('Recent: {titles}', { titles: titles.map((t) => '“' + t + '”').join(', ') })) : null)) }
  })
  const nameless = list.filter((p) => !p.name).length
  const body = h('div', { class: 'pd' },
    h('p', { class: 'x-note' }, nameless ? tt("{n} members have no name. Notion doesn't share the names of guests or people who left the workspace. Use the notes they created to fill in the names. Names you fill in stay when you import from Notion again.", { n: nameless })
      : tt("You can edit names. For people whose names Notion doesn't share, your edits stay when you import from Notion again.")),
    h('div', { class: 'pd-list' }, rows.map((r) => r.el)))
  const yes = await modal({ title: tt('Members'), body, actions: [{ label: tt('Cancel') }, { label: tt('Save'), value: true, primary: true }],
    onOpen: ({ el }) => { const m = $('.modal', el); if (m) m.classList.add('pd-modal'); const first = el.querySelector('.pd-row.nameless .pd-name') || el.querySelector('.pd-name'); if (first) first.focus() } })
  if (!yes) return
  const put = []
  for (const r of rows) { const name = r.input.value.trim().slice(0, 200); if (name !== (r.p.name || '')) put.push({ ...r.p, name }) }
  if (!put.length) return
  endRun()
  checkpoint() // One undo step (the member list is held in extraSnap)
  putPeople(put)
  quietTouch() // Leave the page's edited time as-is (so the last-editor display is not dropped — pageEditor)
  renderAll()
  toast(tt('Renamed {n} members', { n: put.length }))
}
