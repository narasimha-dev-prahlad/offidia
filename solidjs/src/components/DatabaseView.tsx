import { For, Show, createMemo, createSignal } from 'solid-js'
import type { DbProp, Page } from '../types'
import { applyAddAutomations, childPages, createPage, createRowFromTemplate, doc, editing, navigate, pageById, patchDbProps, patchRowProp, safeHttpUrl, uid } from '../store'
import { evalFormula } from '../formula'
import IconView from './IconView'

/** Database: table/board/list/gallery/calendar/timeline/chart/form/feed rendering of the document's views. */
export default function DatabaseView(props: { dbId: string; views?: any[] }) {
  const dbPage = () => pageById(props.dbId)
  const allViews = () => props.views ?? dbPage()?.db?.views ?? []
  const [viewIdx, setViewIdx] = createSignal(0)
  const view = createMemo(() => allViews()[Math.min(viewIdx(), Math.max(0, allViews().length - 1))])
  const edit = () => editing() && !dbPage()?.locked
  const columns = createMemo<DbProp[]>(() => {
    const hidden = new Set<string>(view()?.hidden ?? [])
    return (dbPage()?.db?.props ?? []).filter((p) => !hidden.has(p.id))
  })
  const rows = createMemo(() => {
    let rs = childPages(props.dbId).filter((r: any) => !r.tpl)
    for (const f of view()?.filters ?? []) {
      rs = rs.filter((r) => matchFilter(r, f))
    }
    const sorts = view()?.sorts ?? []
    if (sorts.length) {
      rs = [...rs].sort((a, b) => {
        for (const s of sorts) {
          const pa = dbPage()?.db?.props?.find((p) => p.id === s.prop)
          if (!pa) continue
          const cmp = String(primOf(a, pa)).localeCompare(String(primOf(b, pa)), undefined, { numeric: true })
          if (cmp) return s.desc ? -cmp : cmp
        }
        return 0
      })
    }
    return rs
  })
  const viewType = () => view()?.type || 'table'
  const groupProp = createMemo(() => {
    const propsAll = dbPage()?.db?.props ?? []
    const gid = view()?.group
    return propsAll.find((p) => p.id === gid) ?? propsAll.find((p) => p.type === 'status' || p.type === 'select')
  })

  return (
    <Show when={dbPage()} fallback={<div class="solid-db-empty">⚠️ Deleted database</div>}>
      {(p) => (
        <div>
          <Show when={allViews().length > 1}>
            <div class="solid-db-tabs">
              <For each={allViews()}>
                {(v, i) => (
                  <button type="button" aria-pressed={viewIdx() === i()} onClick={() => setViewIdx(i())}>
                    {v.name || v.type}
                  </button>
                )}
              </For>
            </div>
          </Show>

          <Show when={viewType() === 'board' && groupProp()} fallback={
            <Show when={viewType() === 'list'} fallback={
              <Show when={viewType() === 'gallery'} fallback={
                <Show when={viewType() === 'calendar'} fallback={
                  <Show when={viewType() === 'timeline'} fallback={
                    <Show when={viewType() === 'chart'} fallback={
                      <Show when={viewType() === 'form'} fallback={
                        <Show when={viewType() === 'feed'} fallback={<TableView rows={rows()} columns={columns()} allProps={p().db?.props ?? []} edit={edit()} dbId={props.dbId} subitems={p().db?.subitems} />}>
                          <FeedView rows={rows()} />
                        </Show>
                      }>
                        <FormView dbId={props.dbId} propsAll={p().db?.props ?? []} edit={edit()} />
                      </Show>
                    }>
                      <ChartView rows={rows()} groupProp={groupProp()} propsAll={p().db?.props ?? []} />
                    </Show>
                  }>
                    <TimelineView rows={rows()} propsAll={p().db?.props ?? []} />
                  </Show>
                }>
                  <CalendarView rows={rows()} propsAll={p().db?.props ?? []} />
                </Show>
              }>
                <GalleryView rows={rows()} />
              </Show>
            }>
              <ListView rows={rows()} propsAll={p().db?.props ?? []} />
            </Show>
          }>
            <BoardView rows={rows()} groupProp={groupProp()!} />
          </Show>

          <Show when={edit()}>
            <div class="solid-addbar">
              <button
                type="button"
                onClick={() => {
                  const id = createPage(props.dbId, 'New row')
                  applyAddAutomations(id)
                  navigate(id)
                }}
              >
                + New row
              </button>
              <For each={childPages(props.dbId).filter((r: any) => r.tpl)}>
                {(tpl: any) => (
                  <button
                    type="button"
                    onClick={() => {
                      const id = createRowFromTemplate(tpl.id)
                      if (id) navigate(id)
                    }}
                  >
                    + {tpl.title || 'Template'} template
                  </button>
                )}
              </For>
              <button
                type="button"
                onClick={() => {
                  const name = window.prompt('Property name')
                  if (!name) return
                  const type = (window.prompt('Property type (text, number, select, multi_select, status, checkbox, date, url, email, phone)', 'text') || 'text').trim()
                  const allowed = ['text', 'number', 'select', 'multi_select', 'status', 'checkbox', 'date', 'url', 'email', 'phone']
                  patchDbProps(props.dbId, [...(p().db?.props ?? []), { id: uid('c'), name, type: allowed.includes(type) ? type : 'text' }])
                }}
              >
                + Property
              </button>
            </div>
          </Show>
        </div>
      )}
    </Show>
  )
}

function TableView(props: { rows: Page[]; columns: DbProp[]; allProps: DbProp[]; edit: boolean; dbId: string; subitems?: { parent: string; children?: string } }) {
  const flat = createMemo(() => {
    const sub = props.subitems
    if (!sub?.parent) return props.rows.map((row) => ({ row, depth: 0 }))
    const ids = new Set(props.rows.map((r) => r.id))
    const children = new Map<string, Page[]>()
    const parentIds = (r: Page): string[] => {
      const pv = r.props?.[sub.parent]
      return (Array.isArray(pv) ? pv : pv != null ? [pv] : []).filter((x: any) => typeof x === 'string' && ids.has(x))
    }
    for (const r of props.rows) {
      for (const pv of parentIds(r)) {
        if (!children.has(pv)) children.set(pv, [])
        children.get(pv)!.push(r)
      }
    }
    const out: { row: Page; depth: number }[] = []
    const seen = new Set<string>()
    const walk = (row: Page, d: number) => {
      if (seen.has(row.id)) return
      seen.add(row.id)
      out.push({ row, depth: d })
      for (const ch of children.get(row.id) ?? []) walk(ch, d + 1)
    }
    for (const r of props.rows) {
      if (!parentIds(r).length) walk(r, 0)
    }
    for (const r of props.rows) walk(r, 0)
    return out
  })
  return (
    <Show when={props.rows.length} fallback={<div class="solid-db-empty">No rows in this database yet.</div>}>
      <div class="solid-db">
        <table>
          <thead>
            <tr>
              <For each={props.columns}>{(c) => <th>{c.name}</th>}</For>
            </tr>
          </thead>
          <tbody>
            <For each={flat()}>
              {(it) => (
                <tr>
                  <For each={props.columns}>
                    {(c) => (
                      <td>
                        <Cell row={it.row} prop={c} dbId={props.dbId} edit={props.edit} allProps={props.allProps} depth={it.depth} />
                      </td>
                    )}
                  </For>
                </tr>
              )}
            </For>
          </tbody>
        </table>
      </div>
    </Show>
  )
}

function BoardView(props: { rows: Page[]; groupProp: DbProp }) {
  const groups = () => {
    const gp = props.groupProp
    const opts = gp.options ?? []
    const out: { id: string; name: string; rows: Page[] }[] = opts.map((o) => ({ id: o.id, name: o.name, rows: [] }))
    const extra = new Map<string, Page[]>()
    for (const r of props.rows) {
      const v = r.props?.[gp.id]
      const vals = Array.isArray(v) ? v : v != null ? [v] : []
      if (!vals.length) {
        if (!extra.has('')) extra.set('', [])
        extra.get('')!.push(r)
        continue
      }
      for (const val of vals) {
        const g = out.find((o) => o.id === val)
        if (g) g.rows.push(r)
        else {
          if (!extra.has(String(val))) extra.set(String(val), [])
          extra.get(String(val))!.push(r)
        }
      }
    }
    for (const [id, rs] of extra) out.push({ id, name: id ? gp.options?.find((o) => o.id === id)?.name ?? id : 'No ' + gp.name, rows: rs })
    return out
  }
  return (
    <div class="solid-board">
      <For each={groups()}>
        {(g) => (
          <div class="solid-board-col">
            <div class="solid-board-head"><span class="solid-chip">{g.name}</span> <span style="color:var(--faint)">{g.rows.length}</span></div>
            <For each={g.rows}>
              {(r) => (
                <a class="solid-card" href={'#p/' + r.id} onClick={(e) => { e.preventDefault(); navigate(r.id) }}>
                  <IconView icon={r.icon} /> {r.title || 'Untitled'}
                </a>
              )}
            </For>
          </div>
        )}
      </For>
    </div>
  )
}

function ListView(props: { rows: Page[]; propsAll: DbProp[] }) {
  const dateProp = () => props.propsAll.find((p) => p.type === 'date')
  return (
    <Show when={props.rows.length} fallback={<div class="solid-db-empty">No rows yet.</div>}>
      <div class="solid-list">
        <For each={props.rows}>
          {(r) => (
            <div class="solid-list-row">
              <a href={'#p/' + r.id} onClick={(e) => { e.preventDefault(); navigate(r.id) }}><IconView icon={r.icon} /> {r.title || 'Untitled'}</a>
              <Show when={dateProp() && r.props?.[dateProp()!.id]}>
                <span style="color:var(--muted)">{fmtDate(r.props![dateProp()!.id])}</span>
              </Show>
            </div>
          )}
        </For>
      </div>
    </Show>
  )
}

function GalleryView(props: { rows: Page[] }) {
  return (
    <Show when={props.rows.length} fallback={<div class="solid-db-empty">No rows yet.</div>}>
      <div class="solid-gallery">
        <For each={props.rows}>
          {(r) => (
            <a class="solid-gal-card" href={'#p/' + r.id} onClick={(e) => { e.preventDefault(); navigate(r.id) }}>
              <span class="solid-gal-icon"><IconView icon={r.icon} /></span>
              <span>{r.title || 'Untitled'}</span>
            </a>
          )}
        </For>
      </div>
    </Show>
  )
}

function CalendarView(props: { rows: Page[]; propsAll: DbProp[] }) {
  const dateProp = () => props.propsAll.find((p) => p.type === 'date')
  const groups = createMemo(() => {
    const dp = dateProp()
    const m = new Map<string, Page[]>()
    for (const r of props.rows) {
      const key = dp ? String(r.props?.[dp.id] ?? '').split('/')[0].slice(0, 10) : ''
      const k = key || 'No date'
      if (!m.has(k)) m.set(k, [])
      m.get(k)!.push(r)
    }
    return Array.from(m.entries()).sort((a, b) => a[0].localeCompare(b[0]))
  })
  return (
    <Show when={props.rows.length} fallback={<div class="solid-db-empty">No rows yet.</div>}>
      <For each={groups()}>
        {([day, rs]) => (
          <div class="solid-cal-day">
            <h4>{day}</h4>
            <For each={rs}>
              {(r) => (
                <div><a href={'#p/' + r.id} onClick={(e) => { e.preventDefault(); navigate(r.id) }}>{r.title || 'Untitled'}</a></div>
              )}
            </For>
          </div>
        )}
      </For>
    </Show>
  )
}

function TimelineView(props: { rows: Page[]; propsAll: DbProp[] }) {
  const dateProp = () => props.propsAll.find((p) => p.type === 'date')
  const items = () => {
    const dp = dateProp()
    if (!dp) return []
    const parsed = props.rows.map((r) => {
      const v = String(r.props?.[dp.id] ?? '')
      const [a, b] = v.split('/')
      const start = a ? Date.parse(a) : NaN
      const end = b ? Date.parse(b) : start
      return { r, start, end, a, b: b || a }
    }).filter((x) => Number.isFinite(x.start))
    if (!parsed.length) return []
    const min = Math.min(...parsed.map((x) => x.start))
    const max = Math.max(...parsed.map((x) => x.end), min + 86400000)
    return parsed.sort((x, y) => x.start - y.start).map((x) => ({ ...x, left: ((x.start - min) / (max - min)) * 100, width: Math.max(4, ((x.end - x.start) / (max - min)) * 100) }))
  }
  return (
    <Show when={items().length} fallback={<div class="solid-db-empty">No dated rows yet.</div>}>
      <div class="solid-timeline">
        <For each={items()}>
          {(x) => (
            <div class="solid-tl-row">
              <a class="solid-tl-title" href={'#p/' + x.r.id} onClick={(e) => { e.preventDefault(); navigate(x.r.id) }}>{x.r.title || 'Untitled'}</a>
              <span class="solid-tl-track"><span class="solid-tl-bar" style={`left:${x.left}%;width:${x.width}%`} /></span>
              <span style="color:var(--muted)">{fmtDate(x.a)}{x.b !== x.a ? ' → ' + fmtDate(x.b) : ''}</span>
            </div>
          )}
        </For>
      </div>
    </Show>
  )
}

function ChartView(props: { rows: Page[]; groupProp?: DbProp; propsAll: DbProp[] }) {
  const buckets = createMemo(() => {
    const gp = props.groupProp ?? props.propsAll.find((p) => p.type === 'status' || p.type === 'select')
    const np = props.propsAll.find((p) => p.type === 'number')
    const m = new Map<string, number>()
    for (const r of props.rows) {
      const key = gp ? String(primOf(r, gp) || '—') : 'Rows'
      const add = np ? Number(r.props?.[np.id]) || 0 : 1
      m.set(key, (m.get(key) || 0) + add)
    }
    return Array.from(m.entries()).sort((a, b) => b[1] - a[1])
  })
  const max = createMemo(() => Math.max(1, ...buckets().map((b) => b[1])))
  return (
    <Show when={buckets().length} fallback={<div class="solid-db-empty">No data to chart.</div>}>
      <div class="solid-chart">
        <For each={buckets()}>
          {([label, v]) => (
            <div class="solid-chart-row">
              <span class="solid-chart-label">{label}</span>
              <span class="solid-chart-track"><span class="solid-chart-bar" style={`width:${(v / max()) * 100}%`} /></span>
              <span>{v}</span>
            </div>
          )}
        </For>
      </div>
    </Show>
  )
}

function FormView(props: { dbId: string; propsAll: DbProp[]; edit: boolean }) {
  const [vals, setVals] = createSignal<Record<string, any>>({})
  const [done, setDone] = createSignal(false)
  const submit = () => {
    const v = vals()
    const titleProp = props.propsAll.find((p) => p.type === 'title')
    const title = (titleProp && v[titleProp.id]) || 'New row'
    const id = createPage(props.dbId, String(title))
    for (const pr of props.propsAll) {
      if (pr.id !== titleProp?.id && v[pr.id] !== undefined && v[pr.id] !== '') patchRowProp(id, pr.id, v[pr.id])
    }
    applyAddAutomations(id)
    setDone(true)
  }
  return (
    <Show when={editing() && !pageById(props.dbId)?.locked} fallback={<div class="solid-db-empty">Form view: switch to Edit mode to submit a row.</div>}>
      <Show when={!done()} fallback={<div class="solid-db-empty">✓ Row added.</div>}>
        <div class="solid-form">
          <For each={props.propsAll}>
            {(pr) => (
              <label class="solid-form-field">
                <span>{pr.name}</span>
                <Show when={pr.type === 'select' || pr.type === 'status'} fallback={
                  <Show when={pr.type === 'checkbox'} fallback={
                    <input type={pr.type === 'number' ? 'number' : 'text'} onInput={(e) => setVals((s) => ({ ...s, [pr.id]: pr.type === 'number' ? Number(e.currentTarget.value) : e.currentTarget.value }))} />
                  }>
                    <input type="checkbox" onChange={(e) => setVals((s) => ({ ...s, [pr.id]: e.currentTarget.checked }))} />
                  </Show>
                }>
                  <select onChange={(e) => setVals((s) => ({ ...s, [pr.id]: e.currentTarget.value }))}>
                    <option value="">—</option>
                    <For each={pr.options ?? []}>{(o) => <option value={o.id}>{o.name}</option>}</For>
                  </select>
                </Show>
              </label>
            )}
          </For>
          <button type="button" class="solid-action-btn" onClick={submit}>Submit</button>
        </div>
      </Show>
    </Show>
  )
}

function FeedView(props: { rows: Page[] }) {
  const sorted = createMemo(() => [...props.rows].sort((a, b) => String(b.updated ?? '').localeCompare(String(a.updated ?? ''))))
  return (
    <Show when={props.rows.length} fallback={<div class="solid-db-empty">No rows yet.</div>}>
      <ListView rows={sorted()} propsAll={[]} />
    </Show>
  )
}

function matchFilter(row: Page, f: any): boolean {
  const v = row.props?.[f.prop]
  switch (f.op) {
    case 'is': return String(v ?? '') === String(f.value ?? '')
    case 'is_not': return String(v ?? '') !== String(f.value ?? '')
    case 'empty':
    case 'is_empty': return v == null || v === '' || (Array.isArray(v) && !v.length)
    case 'is_not_empty':
    case 'non_empty': return !(v == null || v === '' || (Array.isArray(v) && !v.length))
    case 'contains': return Array.isArray(v) ? v.includes(f.value) : String(v ?? '').includes(String(f.value ?? ''))
    case 'greater_than': return Number(v) > Number(f.value)
    case 'less_than': return Number(v) < Number(f.value)
    default: return true
  }
}

function primOf(row: Page, pr: DbProp): any {
  if (pr.type === 'title' || pr.id === 'title') return row.title || ''
  const v = row.props?.[pr.id]
  if (v == null) return pr.type === 'created_time' ? row.created : pr.type === 'last_edited_time' ? row.updated : ''
  if (pr.type === 'select' || pr.type === 'status') return pr.options?.find((o) => o.id === v)?.name ?? String(v)
  if (pr.type === 'multi_select' && Array.isArray(v)) return v.map((id: any) => pr.options?.find((o) => o.id === id)?.name ?? String(id)).join(', ')
  if (pr.type === 'checkbox') return Boolean(v)
  if (pr.type === 'number') return Number(v)
  if (pr.type === 'relation' && Array.isArray(v)) return v.map((id: string) => pageById(id)?.title ?? id).join(', ')
  return v
}

function fmtDate(v: any): string {
  if (v == null || v === '') return '—'
  const s = String(v)
  if (s.includes('/')) {
    const [a, b] = s.split('/')
    if (a && b) return `${fmtDate(a)} → ${fmtDate(b)}`
  }
  return s.length > 10 ? s.slice(0, 16).replace('T', ' ') : s
}

function Cell(props: { row: Page; prop: DbProp; dbId: string; edit: boolean; allProps: DbProp[]; depth?: number }) {
  const c = () => props.prop
  const v = () => props.row.props?.[c().id]
  const optName = (id: any) => c().options?.find((o) => o.id === id)?.name ?? String(id ?? '')
  const patch = (val: any) => patchRowProp(props.row.id, c().id, val)
  const edit = () => editing() && !pageById(props.dbId)?.locked

  if (c().type === 'title' || c().id === 'title') {
    return (
      <a href={'#p/' + props.row.id} onClick={(e) => { e.preventDefault(); navigate(props.row.id) }}>
        {props.depth ? <span style="color:var(--faint)">{'↳ '.repeat(props.depth)}</span> : null}
        {props.row.title || 'Untitled'}
      </a>
    )
  }
  if (c().type === 'created_time') return <span>{fmtDate(props.row.created)}</span>
  if (c().type === 'last_edited_time') return <span>{fmtDate(props.row.updated)}</span>
  if (c().type === 'rollup') {
    const relId = c().rel
    const relVal = relId ? props.row.props?.[relId] : undefined
    const ids = (Array.isArray(relVal) ? relVal : relVal != null ? [relVal] : []) as string[]
    if (!ids.length) return <span>—</span>
    let targetProp: DbProp | undefined
    for (const pg of doc.pages) {
      const f = pg.db?.props?.find((pr) => pr.id === c().target)
      if (f) { targetProp = f; break }
    }
    const showOne = (id: string): string => {
      const pg = pageById(id)
      if (!pg) return id
      if (!targetProp) return pg.title || id
      const tv = pg.props?.[targetProp.id]
      if (tv == null || tv === '') return pg.title || id
      if (targetProp.type === 'select' || targetProp.type === 'status') return targetProp.options?.find((o) => o.id === tv)?.name ?? String(tv)
      if (targetProp.type === 'multi_select' && Array.isArray(tv)) return tv.map((t: any) => targetProp!.options?.find((o) => o.id === t)?.name ?? String(t)).join(', ')
      if (Array.isArray(tv)) return tv.map((t: any) => pageById(t)?.title ?? String(t)).join(', ')
      return String(tv)
    }
    return <span>{ids.map(showOne).join(', ')}</span>
  }
  if (c().type === 'formula') {
    const ctx: Record<string, any> = {}
    for (const pr of props.allProps) ctx[pr.name] = primOf(props.row, pr)
    const r = evalFormula(c().expr ?? '', ctx)
    if (r === undefined) return <span title={c().expr ?? ''} style="color:var(--muted)">ƒx</span>
    return <span>{String(r)}{c().format === 'percent' && typeof r === 'number' ? '%' : ''}</span>
  }
  const val = v()
  const renderSwitch = () => {
    if (val == null || val === '') return <span>—</span>
    switch (c().type) {
    case 'select':
    case 'status': {
      if (edit()) {
        return (
          <select value={String(val)} onChange={(e) => patch(e.currentTarget.value || undefined)}>
            <option value="">—</option>
            <For each={c().options ?? []}>{(o) => <option value={o.id}>{o.name}</option>}</For>
          </select>
        )
      }
      return <span class="solid-chip">{optName(val)}</span>
    }
    case 'multi_select': {
      const cur = (Array.isArray(val) ? val : [val]) as string[]
      if (edit()) {
        return (
          <span>
            <For each={cur}>{(id) => <span class="solid-chip" style="margin-right:4px">{optName(id)}</span>}</For>
            <select
              aria-label={'Add ' + c().name}
              onChange={(e) => { const v = e.currentTarget.value; if (v) patch([...cur, v]); e.currentTarget.value = '' }}
            >
              <option value="">+ add</option>
              <For each={(c().options ?? []).filter((o) => !cur.includes(o.id))}>{(o) => <option value={o.id}>{o.name}</option>}</For>
            </select>
          </span>
        )
      }
      return (
        <span>
          <For each={cur}>{(id) => <span class="solid-chip" style="margin-right:4px">{optName(id)}</span>}</For>
        </span>
      )
    }
    case 'checkbox':
      return <input type="checkbox" checked={Boolean(val)} disabled={!edit()} onChange={(e) => patch(e.currentTarget.checked)} />
    case 'number': {
      if (edit()) return <input type="number" value={String(val)} style="width:90px" onBlur={(e) => patch(e.currentTarget.value === '' ? undefined : Number(e.currentTarget.value))} />
      return <span>{String(val)}{c().format === 'percent' ? '%' : ''}</span>
    }
    case 'url': {
      const urlSafe = safeHttpUrl(String(val))
      return urlSafe ? <a href={urlSafe} target="_blank" rel="noreferrer">{String(val)}</a> : <span>{String(val)}</span>
    }
    case 'email':
      return edit() ? <input type="text" value={String(val)} onBlur={(e) => patch(e.currentTarget.value || undefined)} /> : <a href={'mailto:' + String(val)}>{String(val)}</a>
    case 'phone':
      return edit() ? <input type="text" value={String(val)} onBlur={(e) => patch(e.currentTarget.value || undefined)} /> : <span>{String(val)}</span>
    case 'relation': {
      const ids = (Array.isArray(val) ? val : [val]) as string[]
      if (edit() && c().db) {
        return (
          <span>
            <For each={ids}>
              {(id, i) => (
                <span>
                  {i() > 0 ? ', ' : ''}
                  <a href={'#p/' + id} onClick={(e) => { e.preventDefault(); navigate(id) }}>{pageById(id)?.title || id}</a>
                </span>
              )}
            </For>{' '}
            <select
              aria-label={'Add ' + c().name}
              onChange={(e) => { const v = e.currentTarget.value; if (v && !ids.includes(v)) patch([...ids, v]); e.currentTarget.value = '' }}
            >
              <option value="">+ add</option>
              <For each={childPages(c().db!).filter((pg) => !ids.includes(pg.id))}>{(pg) => <option value={pg.id}>{pg.title || 'Untitled'}</option>}</For>
            </select>
          </span>
        )
      }
      return (
        <span>
          <For each={ids}>
            {(id, i) => (
              <span>
                {i() > 0 ? ', ' : ''}
                <a href={'#p/' + id} onClick={(e) => { e.preventDefault(); navigate(id) }}>{pageById(id)?.title || id}</a>
              </span>
            )}
          </For>
        </span>
      )
    }
    case 'files':
      return <span>{(Array.isArray(val) ? val : []).map((f: any) => f?.name ?? String(f)).join(', ')}</span>
    case 'date':
      return edit() ? <input type="text" value={String(val)} placeholder="2026-12-01[/2026-12-09]" onBlur={(e) => patch(e.currentTarget.value || undefined)} /> : <span>{fmtDate(val)}</span>
    case 'id':
    case 'unique_id':
      return <span>{c().prefix ?? ''}{String(val)}</span>
    case 'button':
      return <span style="color:var(--faint)">{c().label ?? '⚡'}</span>
    default:
      return edit() ? <input type="text" value={String(val)} onBlur={(e) => patch(e.currentTarget.value || undefined)} /> : <span>{Array.isArray(val) ? val.join(', ') : String(val)}</span>
    }
  }
  // Function children: Show re-invokes renderSwitch() when edit mode toggles.
  return <Show {...({ when: edit(), fallback: renderSwitch(), children: () => renderSwitch() } as any)} />
}
