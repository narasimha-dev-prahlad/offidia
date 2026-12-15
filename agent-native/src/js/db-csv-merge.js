// ---- Merge CSV (into an existing DB) ---------------------------------------------------------------
const csvKeyOfRaw = (p, raw) => {
  raw = str(raw).trim()
  if (!raw) return ''
  if (p.type === 'number') { const n = parseNum(raw); return n == null ? raw : String(n) }
  if (p.type === 'date') return normDateVal(fromText(p, raw)) || parseDateLoose(raw) || raw
  return raw.toLowerCase()
}
const csvKeyOfRow = (row, p) => {
  const v = propVal(row, p)
  if (p.type === 'number') return v == null || v === '' ? '' : String(v)
  if (p.type === 'date') return normDateVal(v) || str(v)
  return valText(row, p).trim().toLowerCase()
}
/** Column-property mapping screen -> mode -> preview summary -> apply (one undo) */
async function mergeCsv(dbId, text) {
  const table = parseCsv(text), dbp0 = dbPageOf(dbId)
  if (!dbp0 || dbLockGuard(dbId)) return
  if (table.length < 2) { toast(tt('No rows to merge (the first line must contain property names)')); return }
  const [head, ...body] = table
  const targets = dbp0.db.props.filter((p) => p.type === 'title' || editableProp(p))
  // Auto-match: property with the same name -> (if the title is not chosen yet) the Name/Name/Title/Title column -> the rest become new properties
  const st = { map: [], mode: 'upsert', key: 'title' }
  const used = new Set()
  head.forEach((name, ci) => {
    const nm = name.trim().toLowerCase()
    const p = targets.find((x) => !used.has(x.id) && x.name.trim().toLowerCase() === nm)
    st.map[ci] = p ? p.id : ''
    if (p) used.add(p.id)
  })
  if (!used.has('title')) { const ci = head.findIndex((x, i) => !st.map[i] && /^(name|Name|Title|title)$/i.test(x.trim())); if (ci >= 0) { st.map[ci] = 'title'; used.add('title') } }
  head.forEach((name, ci) => { if (!st.map[ci]) st.map[ci] = name.trim() ? '+' : '' })
  const keyChoices = () => [...new Set(st.map.filter((m) => m && m !== '+'))].map((id) => propById(dbp0, id)).filter(Boolean)
  const plan = () => {
    const keys = keyChoices()
    const kp = st.mode === 'upsert' ? keys.find((p) => p.id === st.key) || keys[0] || null : null
    const kc = kp ? st.map.lastIndexOf(kp.id) : -1
    const seen = new Set(kp ? dbRows(dbp0).map((r) => csvKeyOfRow(r, kp)).filter(Boolean) : [])
    let add = 0, update = 0
    for (const r of body) { const k = kp ? csvKeyOfRaw(kp, r[kc]) : ''; if (k && seen.has(k)) update++; else { add++; if (k) seen.add(k) } }
    return { kp, kc, add, update, fresh: st.map.filter((m) => m === '+').length, skipped: st.map.filter((m) => !m).length }
  }
  const box = h('div', { class: 'csvm' })
  const paint = () => {
    const pl = plan(), keys = keyChoices()
    const rows = head.map((name, ci) => {
      const sample = body.map((r) => str(r[ci]).trim()).find(Boolean) || ''
      const sel = popSel([['', tt('— Ignore —')], ['+', tt('Create as a new property'), 'plus'], ...targets.map((p) => [p.id, p.name, (DB_TYPES[p.type] || {}).icon])], st.map[ci], (v) => { st.map[ci] = v; paint() })
      return h('div', { class: 'mrow' }, h('div', { class: 'col' }, h('b', null, name.trim() || tt('Column {n}', { n: ci + 1 })), sample ? h('small', null, sample) : null), h('span', { class: 'ar' }, svgIcon('arrow-right')), sel)
    })
    const radio = (val, label) => {
      const r = h('input', { type: 'radio', name: 'csvm-mode' })
      r.checked = st.mode === val
      r.addEventListener('change', () => { st.mode = val; paint() })
      return h('label', { class: 'mode' }, r, label)
    }
    const dup = st.map.some((m, i) => m && m !== '+' && st.map.indexOf(m) !== i)
    box.replaceChildren(...[
      h('div', { class: 'sec' }, tt('Columns → properties ({n} rows)', { n: body.length })), h('div', { class: 'map' }, rows),
      dup ? h('div', { class: 'warn' }, tt('Several columns are mapped to the same property. The value from the later column is kept.')) : null,
      h('div', { class: 'sec' }, tt('Mode')),
      radio('append', tt('Add rows only')),
      radio('upsert', [tt('Update rows with a matching key, add the rest — key:') + ' ', keys.length ? popSel(keys.map((p) => [p.id, p.name]), pl.kp ? pl.kp.id : '', (v) => { st.key = v; st.mode = 'upsert'; paint() }) : h('span', { class: 'faint' }, tt('(no existing property is mapped, so every row will be added)'))]),
      h('div', { class: 'sum' }, tt('{add} to add · {update} to update', { add: pl.add, update: pl.update }), pl.fresh ? ' · ' + tt('{n} new properties', { n: pl.fresh }) : '', pl.skipped ? ' · ' + tt('{n} columns ignored', { n: pl.skipped }) : ''),
      h('div', { class: 'faint note' }, tt("When updating, empty CSV cells don't clear existing values. Options missing from select properties are added automatically.")),
    ].filter(Boolean))
  }
  paint()
  const ok = await modal({ title: tt('Merge CSV'), body: box, actions: [{ label: tt('Cancel') }, { label: tt('Apply'), value: true, primary: true }] })
  if (!ok) return
  const pl = plan()
  let add = 0, update = 0
  dbCommit(() => {
    const dbp = dbPageOf(dbId)
    if (!dbp) return
    const cols = st.map.map((m, ci) => {
      if (!m) return null
      if (m !== '+') return propById(dbp, m) || null
      const p = { id: uid('c'), name: head[ci].trim() || tt('Column {n}', { n: ci + 1 }), type: inferType(body.map((r) => r[ci] ?? '')) }
      if (OPTION_TYPES.has(p.type)) p.options = []
      if (p.type === 'number') p.format = 'number'
      dbp.db.props.push(p)
      return p
    })
    const kp = pl.kp && propById(dbp, pl.kp.id)
    const index = new Map()
    if (kp) for (const r of dbRows(dbp)) { const k = csvKeyOfRow(r, kp); if (k && !index.has(k)) index.set(k, r) }
    const desc = pageDescendants(dbId)
    let after = desc.length ? desc[desc.length - 1].id : null
    for (const r of body) {
      const k = kp ? csvKeyOfRaw(kp, r[pl.kc]) : ''
      let row = k ? index.get(k) : null
      if (row) update++
      else {
        row = newRowPage(dbId)
        insertRowPage(dbId, row, after)
        after = row.id
        if (k) index.set(k, row)
        add++
      }
      cols.forEach((p, ci) => {
        const raw = str(r[ci]).trim()
        if (!p || !raw) return
        if (p.type === 'title') setPropVal(row, p, raw)
        else { const v = fromText(p, raw); if (v != null && v !== '') setPropVal(row, p, v) }
      })
    }
  })
  toast(tt('Merged CSV: {add} added · {update} updated (Ctrl+Z to undo)', { add, update }))
}

