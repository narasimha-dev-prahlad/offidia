import { For, Show, createMemo, createSignal } from 'solid-js'
import type { DbProp, Page } from '../types'
import { childPages, createPage, editing, navigate, pageById } from '../store'

/** Read-only database table: first-class props and views from the document, rows are child pages. */
export default function DatabaseView(props: { dbId: string; views?: any[] }) {
  const dbPage = () => pageById(props.dbId)
  const allViews = () => props.views ?? dbPage()?.db?.views ?? []
  const [viewIdx, setViewIdx] = createSignal(0)
  const view = createMemo(() => allViews()[Math.min(viewIdx(), Math.max(0, allViews().length - 1))])
  const columns = createMemo<DbProp[]>(() => {
    const hidden = new Set<string>(view()?.hidden ?? [])
    return (dbPage()?.db?.props ?? []).filter((p) => !hidden.has(p.id))
  })
  const rows = createMemo(() => childPages(props.dbId))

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
          <Show
            when={rows().length}
            fallback={<div class="solid-db-empty">No rows in this database yet.</div>}
          >
            <div class="solid-db">
              <table>
                <thead>
                  <tr>
                    <For each={columns()}>{(c) => <th>{c.name}</th>}</For>
                  </tr>
                </thead>
                <tbody>
                  <For each={rows()}>
                    {(row) => (
                      <tr>
                        <For each={columns()}>
                          {(c) => (
                            <td>
                              <Cell row={row} prop={c} dbId={props.dbId} />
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
          <Show when={editing()}>
            <div class="solid-addbar">
              <button
                type="button"
                onClick={() => {
                  const id = createPage(props.dbId, 'New row')
                  navigate(id)
                }}
              >
                + New row
              </button>
            </div>
          </Show>
        </div>
      )}
    </Show>
  )
}

function Cell(props: { row: Page; prop: DbProp; dbId: string }) {
  const c = () => props.prop
  const v = () => props.row.props?.[c().id]
  const optName = (id: any) => c().options?.find((o) => o.id === id)?.name ?? String(id ?? '')

  if (c().type === 'title' || c().id === 'title') {
    return (
      <a href={'#p/' + props.row.id} onClick={(e) => { e.preventDefault(); navigate(props.row.id) }}>
        {props.row.title || 'Untitled'}
      </a>
    )
  }
  const val = v()
  if (val == null || val === '') return <span>—</span>
  switch (c().type) {
    case 'select':
    case 'status':
      return <span class="solid-chip">{optName(val)}</span>
    case 'multi_select':
      return (
        <span>
          <For each={(Array.isArray(val) ? val : [val]) as any[]}>{(id) => <span class="solid-chip" style="margin-right:4px">{optName(id)}</span>}</For>
        </span>
      )
    case 'checkbox':
      return <span>{val ? '☑' : '☐'}</span>
    case 'number':
      return <span>{String(val)}{c().format === 'percent' ? '%' : ''}</span>
    case 'url':
      return <a href={String(val)} target="_blank" rel="noreferrer">{String(val)}</a>
    case 'email':
      return <a href={'mailto:' + String(val)}>{String(val)}</a>
    case 'phone':
      return <span>{String(val)}</span>
    case 'relation': {
      const ids = (Array.isArray(val) ? val : [val]) as string[]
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
    case 'rollup': {
      const ids = (Array.isArray(val) ? val : [val]) as string[]
      const target = c().target
      const texts = ids.map((id) => {
        const pg = pageById(id)
        const tv = target ? pg?.props?.[target] : pg?.title
        return tv == null ? (pg?.title ?? id) : Array.isArray(tv) ? tv.map((t: any) => pageById(t)?.title ?? String(t)).join(', ') : String(tv)
      })
      return <span>{texts.join(', ') || '—'}</span>
    }
    case 'files':
      return <span>{(Array.isArray(val) ? val : []).map((f: any) => f?.name ?? String(f)).join(', ')}</span>
    case 'date':
    case 'created_time':
    case 'last_edited_time':
      return <span>{String(val).slice(0, 16).replace('T', ' ')}</span>
    case 'formula':
      return <span title={c().expr ?? ''} style="color:var(--muted)">ƒx</span>
    case 'button':
      return <span style="color:var(--faint)">{c().label ?? '⚡'}</span>
    case 'id':
      return <span>{c().prefix ?? ''}{String(val)}</span>
    default:
      return <span>{Array.isArray(val) ? val.join(', ') : String(val)}</span>
  }
}
