import { For, Show, createEffect, createMemo, createSignal } from 'solid-js'
import type { Page } from './types'
import {
  childPages,
  curPage,
  deletePage,
  doc,
  editing,
  expandAncestors,
  expanded,
  exportDoc,
  importDoc,
  navigate,
  newPage,
  newTodoPage,
  pageById,
  pageId,
  patchPage,
  resetDoc,
  setDoc,
  setEditing,
  toggleExpand,
  toggleFav,
} from './store'
import IconView from './components/IconView'
import PageView from './components/PageView'

export default function App() {
  const [query, setQuery] = createSignal('')
  const [sideHidden, setSideHidden] = createSignal(window.innerWidth <= 760)
  let importInput: HTMLInputElement | undefined

  createEffect(() => {
    document.body.classList.toggle('editing', editing())
  })
  createEffect(() => {
    document.body.classList.toggle('side-hidden', sideHidden())
  })
  createEffect(() => {
    const p = curPage()
    document.title = `${p?.title || 'Untitled'} — ${doc.title}`
  })

  const favorites = createMemo(() => doc.pages.filter((p) => p.fav).sort((a, b) => (a.fav || 0) - (b.fav || 0)))
  const roots = createMemo(() => doc.pages.filter((p) => !p.parent))
  const results = createMemo(() => {
    const q = query().trim().toLowerCase()
    if (!q) return []
    return doc.pages
      .filter((p) =>
        (p.title || '').toLowerCase().includes(q) ||
        p.blocks.some((b) => ((b.html || '') + ' ' + (b.text || '')).replace(/<[^>]*>/g, ' ').toLowerCase().includes(q)),
      )
      .slice(0, 30)
  })

  const page = () => curPage()

  return (
    <>
      <aside class="sidebar">
        <div class="side-header">
          <button class="tb-btn" type="button" title="New note" onClick={() => { setEditing(true); newPage(null) }}>＋ New note</button>
          <button class="tb-btn" type="button" title="New to-do page" onClick={() => { setEditing(true); newTodoPage() }}>☑ New to-do</button>
        </div>
        <div class="solid-search">
          <input
            type="search"
            placeholder="Search notes…"
            aria-label="Search notes"
            value={query()}
            onInput={(e) => setQuery(e.currentTarget.value)}
          />
        </div>
        <div class="side-scroll">
          <Show
            when={query().trim()}
            fallback={
              <>
                <Show when={favorites().length}>
                  <div class="side-label">Favorites</div>
                  <For each={favorites()}>{(p) => <FlatNode page={p} />}</For>
                </Show>
                <div class="side-label">Pages</div>
                <div class="tree">
                  <For each={roots()}>{(p) => <TreeNode page={p} depth={0} />}</For>
                </div>
                <Show when={doc.trash?.length}>
                  <div class="side-label">Trash</div>
                  <div class="solid-hint">{doc.trash!.length} deleted item(s) — restore is phase 2</div>
                </Show>
                <Show when={doc.templates?.length}>
                  <div class="side-label">Templates</div>
                  <div class="solid-hint">{doc.templates!.length} template(s) — use is phase 2</div>
                </Show>
              </>
            }
          >
            <div class="tree">
              <For each={results()}>{(p) => <FlatNode page={p} />}</For>
              <Show when={!results().length}><div class="solid-hint">No results for “{query()}”</div></Show>
            </div>
          </Show>
        </div>
        <div class="ws">
          <button
            class="ws-icon"
            type="button"
            title={editing() ? 'Change workspace icon' : doc.icon || '📒'}
            onClick={() => {
              if (!editing()) return
              const v = window.prompt('Workspace icon (emoji, empty to reset to 📒)', doc.icon || '')
              if (v != null) setDoc('icon', v || '📒')
            }}
          >
            <Show when={doc.icon} fallback="📒"><IconView icon={doc.icon} /></Show>
          </button>
          <div class="ws-title">
            <div
              class="ws-name"
              spellcheck={false}
              contentEditable={editing() ? 'true' : 'false'}
              onBlur={(e: any) => {
                const t = e.currentTarget.textContent.replace(/\n/g, ' ').trim()
                if (t && t !== doc.title) setDoc('title', t)
              }}
              onKeyDown={(e: KeyboardEvent) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  ;(e.currentTarget as HTMLElement).blur()
                }
              }}
            >
              {doc.title}
            </div>
          </div>
        </div>
      </aside>

      <main class="main">
        <div class="topbar">
          <button class="tb-btn side-toggle" type="button" title="Toggle sidebar" onClick={() => setSideHidden((v) => !v)}>
            ☰
          </button>
          <nav class="crumbs" aria-label="Breadcrumb">
            <For each={crumbs()}>
              {(p, i) => (
                <span>
                  {i() > 0 ? <span class="sep"> / </span> : null}
                  <a href={'#p/' + p.id} onClick={(e) => { e.preventDefault(); navigate(p.id) }}>{p.title || 'Untitled'}</a>
                </span>
              )}
            </For>
          </nav>
          <span class="status ok" title="Saved in this browser (localStorage)"><span class="dot" />Saved</span>
          <Show when={page()}>
            {(p) => (
              <button
                class="tb-btn"
                type="button"
                title={p().fav ? 'Remove from favorites' : 'Add to favorites'}
                aria-label="Toggle favorite"
                onClick={() => toggleFav(p())}
              >
                {p().fav ? '★' : '☆'}
              </button>
            )}
          </Show>
          <button class="tb-btn" type="button" title="Export document JSON" onClick={() => exportDoc()}>Export</button>
          <button class="tb-btn" type="button" title="Import document JSON" onClick={() => importInput?.click()}>Import</button>
          <input
            ref={importInput}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={async (e) => {
              const f = e.currentTarget.files?.[0]
              if (f && !(await importDoc(f))) window.alert('Could not read that file as an Offidia document.')
              e.currentTarget.value = ''
            }}
          />
          <button
            class="tb-btn"
            type="button"
            title="Reset to the starter document"
            onClick={() => {
              if (window.confirm('Reset to the starter document? Your edits in this browser will be replaced.')) resetDoc()
            }}
          >
            Reset
          </button>
          <Show when={page() && editing() && !page()!.locked}>
            <button
              class="tb-btn"
              type="button"
              title="Delete this page (and its sub-pages)"
              onClick={() => {
                const p = page()!
                if (window.confirm(`Delete “${p.title || 'Untitled'}” and its sub-pages?`)) deletePage(p)
              }}
            >
              Delete page
            </button>
          </Show>
          <button
            class="mode-btn"
            type="button"
            title={editing() ? 'Switch to view mode' : 'Edit mode — saves in this browser'}
            onClick={() => setEditing((v) => !v)}
          >
            {editing() ? 'Done' : '✏️ Edit'}
          </button>
        </div>
        <div class="scroller">
          <Show when={page()} fallback={<article class="page"><p>No page found. <a href={'#p/' + doc.home} onClick={(e) => { e.preventDefault(); navigate(doc.home) }}>Go home</a></p></article>}>
            {(p) => <PageView page={p()} />}
          </Show>
        </div>
      </main>
    </>
  )

  function crumbs(): Page[] {
    const p = curPage()
    if (!p) return []
    const out: Page[] = []
    const seen = new Set<string>()
    for (let q: Page | undefined = p; q && !seen.has(q.id); q = pageById(q.parent)) {
      out.unshift(q)
      seen.add(q.id)
    }
    return out
  }
}

function FlatNode(props: { page: Page }) {
  const on = () => pageId() === props.page.id
  return (
    <div class={'tnode' + (on() ? ' on' : '')} data-id={props.page.id} onClick={() => { expandAncestors(props.page.id); navigate(props.page.id) }}>
      <span class="tw" />
      <span class="tt"><IconView icon={props.page.icon} /> {props.page.title || 'Untitled'}</span>
    </div>
  )
}

function TreeNode(props: { page: Page; depth: number }) {
  const kids = () => childPages(props.page.id)
  const open = () => expanded().has(props.page.id)
  const on = () => pageId() === props.page.id
  return (
    <>
      <div
        class={'tnode' + (on() ? ' on' : '')}
        style={`--d:${props.depth}`}
        {...{ 'data-id': props.page.id }}
        onClick={() => navigate(props.page.id)}
      >
        <span
          class={'tw' + (open() ? ' open' : '')}
          onClick={(e) => { e.stopPropagation(); if (kids().length) toggleExpand(props.page.id) }}
        >
          {kids().length ? '›' : ''}
        </span>
        <span class="tt"><IconView icon={props.page.icon} /> {props.page.title || 'Untitled'}</span>
        <Show when={editing() && !props.page.locked}>
          <span class="ta">
            <button type="button" title="Add sub-note" aria-label="Add sub-note" onClick={(e) => { e.stopPropagation(); newPage(props.page.id) }}>＋</button>
          </span>
        </Show>
      </div>
      <Show when={open()}>
        <For each={kids()}>{(k) => <TreeNode page={k} depth={props.depth + 1} />}</For>
      </Show>
    </>
  )
}
