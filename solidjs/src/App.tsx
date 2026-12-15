import { For, Show, createEffect, createMemo, createSignal, onCleanup, onMount } from 'solid-js'
import type { Page } from './types'
import {
  canRedo,
  canUndo,
  addBlock,
  childPages,
  collectReminders,
  curPage,
  deletePage,
  doc,
  editing,
  expandAncestors,
  expanded,
  exportCsvForPage,
  exportDoc,
  exportHtml,
  exportMarkdown,
  importDoc,
  importDocx,
  importZipVault,
  importTextFiles,
  navigate,
  newDatabasePage,
  newPage,
  newTodoPage,
  pageById,
  pageId,
  patchPage,
  redo,
  resetDoc,
  safeHttpUrl,
  saveOk,
  setDoc,
  setEditing,
  toggleExpand,
  toggleFav,
  trashPage,
  undo,
  uid,
} from './store'
import IconView from './components/IconView'
import Panels, { type PanelKind } from './components/Panels'
import EmojiPicker from './components/EmojiPicker'
import PageView from './components/PageView'

export default function App() {
  const [query, setQuery] = createSignal('')
  const [panel, setPanel] = createSignal<PanelKind | null>(null)
  const [searchOpen, setSearchOpen] = createSignal(false)
  const [moreMenu, setMoreMenu] = createSignal(false)
  const [showWsEmoji, setShowWsEmoji] = createSignal(false)
  const [newMenu, setNewMenu] = createSignal(false)
  const [fmtBar, setFmtBar] = createSignal<{ x: number; y: number } | null>(null)
  let sideEl: HTMLElement | undefined
  const dueCount = createMemo(() => {
    const today = new Date().toISOString().slice(0, 10)
    return collectReminders().filter((r) => r.date.slice(0, 10) === today).length
  })
  const [sideHidden, setSideHidden] = createSignal(window.innerWidth <= 760)
  let importInput: HTMLInputElement | undefined

  onMount(() => {
    // Floating format toolbar on text selection (edit mode)
    const onSel = () => {
      if (!editing()) { setFmtBar(null); return }
      const sel = window.getSelection()
      if (!sel || sel.isCollapsed || !sel.rangeCount) { setFmtBar(null); return }
      const node = sel.anchorNode
      const el = node instanceof Element ? node : node?.parentElement
      if (!el || !el.closest('[data-edit]')) { setFmtBar(null); return }
      const r = sel.getRangeAt(0).getBoundingClientRect()
      if (!r.width) { setFmtBar(null); return }
      setFmtBar({ x: r.left + r.width / 2, y: r.top })
    }
    document.addEventListener('selectionchange', onSel)
    onCleanup(() => document.removeEventListener('selectionchange', onSel))
  })

  onMount(() => {
    // Sidebar width restore + edge swipe (mobile) + hover peek (desktop)
    try {
      const w = Number(localStorage.getItem('offidia-solid:side-w'))
      if (w && sideEl) sideEl.style.setProperty('--side-w', `${Math.max(200, Math.min(480, w))}px`)
    } catch { /* ignore */ }
    let st: { id: number; x0: number; dx: number; intent: boolean } | null = null
    let peekTimer: number | undefined
    let hideTimer: number | undefined
    const pd = (e: PointerEvent) => {
      if (st || e.pointerType === 'mouse' || !sideHidden() || window.innerWidth > 760 || e.clientX > 28) return
      const t = e.target instanceof Element ? e.target : null
      if (!t || t.closest('button,input,textarea,select,a,[data-edit],.side-rz,.solid-grip')) return
      st = { id: e.pointerId, x0: e.clientX, dx: 0, intent: false }
    }
    const pm = (ev: PointerEvent) => {
      if (ev.pointerType === 'mouse' && sideHidden() && window.innerWidth > 760 && sideEl) {
        const t = ev.target instanceof Element ? ev.target : null
        const onToggle = !!t?.closest('.side-toggle')
        const onSide = !!t && sideEl.contains(t)
        if ((ev.clientX <= 8 || onToggle) && !document.body.classList.contains('side-peek')) {
          clearTimeout(hideTimer); peekTimer = window.setTimeout(() => document.body.classList.add('side-peek'), 120)
        } else if (document.body.classList.contains('side-peek') && !onSide && !onToggle) {
          clearTimeout(peekTimer); hideTimer = window.setTimeout(() => document.body.classList.remove('side-peek'), 320)
        }
        return
      }
      if (!st || ev.pointerId !== st.id) return
      const dx = ev.clientX - st.x0
      st.dx = dx
      if (!st.intent) {
        if (Math.abs(dx) < 10) return
        st.intent = true
        document.body.classList.add('side-peek', 'side-dragging')
      }
      if (sideEl) sideEl.style.transform = `translateX(${Math.min(0, dx - sideEl.offsetWidth)}px)`
    }
    const pu = (ev: PointerEvent) => {
      if (!st || ev.pointerId !== st.id) return
      const s2 = st
      st = null
      document.body.classList.remove('side-dragging', 'side-peek')
      if (sideEl) sideEl.style.removeProperty('transform')
      if (s2.intent && s2.dx > (sideEl?.offsetWidth ?? 260) * 0.4) setSideHidden(false)
    }
    document.addEventListener('pointerdown', pd, { capture: true })
    document.addEventListener('pointermove', pm, { passive: true })
    document.addEventListener('pointerup', pu)
    document.addEventListener('pointercancel', pu)
    onCleanup(() => {
      document.removeEventListener('pointerdown', pd, { capture: true })
      document.removeEventListener('pointermove', pm)
      document.removeEventListener('pointerup', pu)
      document.removeEventListener('pointercancel', pu)
      clearTimeout(peekTimer); clearTimeout(hideTimer)
    })
  })

  onMount(() => {
    // Drop/paste images onto the window inserts an image block
    const addImageFile = async (file: File) => {
      if (!file.type.startsWith('image/')) return
      const pg = curPage()
      if (!pg) return
      try {
        const dataUrl = await new Promise<string>((res, rej) => {
          const r = new FileReader()
          r.onload = () => res(String(r.result))
          r.onerror = rej
          r.readAsDataURL(file)
        })
        const key = uid('a')
        setDoc('assets', { ...(doc.assets ?? {}), [key]: dataUrl })
        addBlock(pg, { type: 'image', src: 'asset:' + key, caption: file.name })
      } catch { /* unreadable file: skip */ }
    }
    const onDragOver = (e: DragEvent) => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault() }
    const onDrop = (e: DragEvent) => {
      const files = Array.from(e.dataTransfer?.files ?? [])
      if (!files.length) return
      e.preventDefault()
      for (const f of files) void addImageFile(f)
    }
    const onPaste = (e: ClipboardEvent) => {
      for (const item of Array.from(e.clipboardData?.items ?? [])) {
        if (item.type.startsWith('image/')) {
          const f = item.getAsFile()
          if (f) void addImageFile(f)
        }
      }
    }
    window.addEventListener('dragover', onDragOver)
    window.addEventListener('drop', onDrop)
    window.addEventListener('paste', onPaste)
    onCleanup(() => {
      window.removeEventListener('dragover', onDragOver)
      window.removeEventListener('drop', onDrop)
      window.removeEventListener('paste', onPaste)
    })
  })

  const onSideRzDown = (e: PointerEvent) => {
    if (e.button !== 0 || !sideEl) return
    const x0 = e.clientX
    const w0 = sideEl.offsetWidth
    let moved = false
    const move = (ev: PointerEvent) => {
      if (Math.abs(ev.clientX - x0) < 3) return
      moved = true
      document.body.classList.add('side-resizing')
      const nw = Math.max(200, Math.min(480, w0 + (ev.clientX - x0)))
      sideEl!.style.setProperty('--side-w', nw + 'px')
    }
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      document.body.classList.remove('side-resizing')
      if (!moved) { setSideHidden(true); return }
      try { localStorage.setItem('offidia-solid:side-w', String(sideEl!.offsetWidth)) } catch { /* ignore */ }
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  createEffect(() => {
    document.body.classList.toggle('editing', editing())
  })
  createEffect(() => {
    document.body.classList.toggle('side-hidden', sideHidden())
  })
  onMount(() => expandAncestors(pageId()))
  createEffect(() => {
    const id = pageId()
    try {
      const cur = JSON.parse(localStorage.getItem('offidia-solid:recent') || '[]') as string[]
      const next = [id, ...cur.filter((x) => x !== id)].slice(0, 6)
      if (next.join() !== cur.join()) localStorage.setItem('offidia-solid:recent', JSON.stringify(next))
    } catch { /* ignore */ }
  })
  const recentPages = createMemo(() => {
    try {
      const ids = JSON.parse(localStorage.getItem('offidia-solid:recent') || '[]') as string[]
      return ids.map((id) => pageById(id)).filter(Boolean) as Page[]
    } catch { return [] }
  })
  onMount(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || !editing()) return
      const k = e.key.toLowerCase()
      if (k !== 'z' && k !== 'y') return
      e.preventDefault()
      if (k === 'y' || e.shiftKey) redo()
      else undo()
    }
    window.addEventListener('keydown', onKey)
    onCleanup(() => window.removeEventListener('keydown', onKey))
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
      <aside class="sidebar" ref={(el) => { sideEl = el }}>
        <div class="side-header">
          <button class="tb-btn" type="button" title="New" aria-label="New" aria-haspopup="menu" aria-expanded={newMenu()} onClick={() => setNewMenu((v) => !v)}>＋</button>
          <Show when={newMenu()}>
            <div class="solid-more-menu" style="top:44px;left:52px;right:auto" role="menu" onClick={() => setNewMenu(false)}>
              <button type="button" role="menuitem" onClick={() => { setEditing(true); newPage(null) }}>New note</button>
              <button type="button" role="menuitem" onClick={() => { setEditing(true); newTodoPage() }}>New to-do</button>
              <button type="button" role="menuitem" onClick={() => { setEditing(true); newDatabasePage() }}>New database</button>
            </div>
          </Show>
        </div>
        <button class="side-btn" type="button" onClick={() => setSearchOpen((v) => !v)}>
          <span class="si">🔍</span> Search <span style="margin-left:auto;font-size:12px;color:var(--faint)">Ctrl+P</span>
        </button>
        <button class="side-btn" type="button" onClick={() => setPanel('library')}>
          <span class="si">📚</span> Library
        </button>
        <Show when={searchOpen() || query().trim()}>
          <div class="solid-search">
            <input
              type="search"
              placeholder="Search notes…"
              aria-label="Search notes"
              ref={(el) => el.focus()}
              value={query()}
              onInput={(e) => setQuery(e.currentTarget.value)}
              onKeyDown={(e) => { if (e.key === 'Escape') { setQuery(''); setSearchOpen(false) } }}
            />
          </div>
        </Show>
        <div class="side-scroll">
          <Show
            when={query().trim()}
            fallback={
              <>
                <Show when={favorites().length}>
                  <div class="side-label">Favorites</div>
                  <For each={favorites()}>{(p) => <FlatNode page={p} />}</For>
                </Show>
                <Show when={recentPages().length > 1}>
                  <div class="side-label">Recent</div>
                  <For each={recentPages()}>{(p) => <FlatNode page={p} />}</For>
                </Show>
                <div class="side-label">Note</div>
                <div class="tree">
                  <For each={roots()}>{(p) => <TreeNode page={p} depth={0} />}</For>
                </div>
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
            onClick={() => { if (editing()) setShowWsEmoji((v) => !v) }}
          >
            <Show when={doc.icon} fallback="📒"><IconView icon={doc.icon} /></Show>
          </button>
          <div class="ws-title">
            <div
              class="ws-name"
              spellcheck={false}
              contentEditable={editing()}
              onBlur={(e: any) => {
                const t = e.currentTarget.textContent.replace(/\n/g, ' ').trim()
                if (t && t !== doc.title) setDoc('title', t)
                else e.currentTarget.textContent = doc.title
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
          <div class="ws-actions">
            <button class="tb-btn" type="button" title="Trash" aria-label="Trash" onClick={() => setPanel('trash')}>🗑</button>
            <button class="tb-btn" type="button" title="Import" aria-label="Import" onClick={() => importInput?.click()}>⇩</button>
          </div>
        </div>
        <div class="side-rz" role="separator" aria-label="Sidebar width" title="Drag to resize" onPointerDown={onSideRzDown} />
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
                  <a href={'#p/' + p.id} onClick={(e) => { e.preventDefault(); expandAncestors(p.id); navigate(p.id) }}><IconView icon={p.icon} /> {p.title || 'Untitled'}</a>
                </span>
              )}
            </For>
          </nav>
          <Show when={editing()}>
            <span class={'status ' + (saveOk() ? 'ok' : 'bad')} title="Saved in this browser (localStorage)"><span class="dot" />{saveOk() ? 'Saved' : 'Save failed'}</span>
          </Show>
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
          <button
            class="tb-btn"
            type="button"
            title="Reminders"
            aria-label="Reminders"
            onClick={() => setPanel('reminders')}
          >
            🔔<Show when={dueCount() > 0}><span class="remind-badge">{dueCount()}</span></Show>
          </button>
          <input
            ref={importInput}
            type="file"
            accept="application/json,.json,.md,.markdown,.txt,.html,.htm,.docx,.zip"
            multiple
            hidden
            onChange={async (e) => {
              const f = e.currentTarget.files?.[0]
              const allFiles = Array.from(e.currentTarget.files ?? [])
              e.currentTarget.value = ''
              if (!f) return
              if (/\.(md|markdown|txt|html?|docx|zip)$/i.test(f.name)) {
                setEditing(true)
                let ok = false
                for (const ff of allFiles) { if (/\.docx$/i.test(ff.name)) ok = (await importDocx(ff)) || ok }
                for (const ff of allFiles) { if (/\.zip$/i.test(ff.name)) ok = (await importZipVault(ff)) || ok }
                const textFiles = allFiles.filter((ff) => /\.(md|markdown|txt|html?|png|jpe?g|gif|webp|svg)$/i.test(ff.name))
                if (textFiles.length) ok = (await importTextFiles(textFiles)) || ok
                if (!ok) window.alert('Could not read those files.')
                return
              }
              let preview = ''
              try {
                const d = JSON.parse(await f.text())
                if (d && Array.isArray(d.pages) && d.pages.length) preview = `Replace the current document with "${d.title || 'Untitled'}" (${d.pages.length} pages)? A backup of the current document is saved in this browser first.`
              } catch { /* importDoc below reports the failure */ }
              if (preview && !window.confirm(preview)) return
              if (!(await importDoc(f))) window.alert('Could not read that file as an Offidia document.')
            }}
          />
          <button
            class="tb-btn"
            type="button"
            title="More"
            aria-label="More"
            aria-haspopup="menu"
            aria-expanded={moreMenu()}
            onClick={() => setMoreMenu((v) => !v)}
          >
            ⋯
          </button>
          <Show when={moreMenu()}>
            <div class="solid-more-menu" role="menu" onClick={() => setMoreMenu(false)}>
              <button type="button" role="menuitem" disabled={!canUndo()} onClick={() => undo()}>Undo <span>Ctrl+Z</span></button>
              <button type="button" role="menuitem" disabled={!canRedo()} onClick={() => redo()}>Redo <span>Ctrl+Shift+Z</span></button>
              <button type="button" role="menuitem" onClick={() => exportDoc()}>Export JSON</button>
              <button type="button" role="menuitem" onClick={() => exportMarkdown()}>Export Markdown</button>
              <button type="button" role="menuitem" onClick={() => exportHtml()}>Export HTML</button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const pg = curPage()
                  if (!pg || !exportCsvForPage(pg)) window.alert('No database on this page. Open a database page or a page with an inline database, then Export CSV.')
                }}
              >
                Export CSV (this page's database)
              </button>
              <button type="button" role="menuitem" onClick={() => setPanel('sync')}>Sync settings…</button>
              <button type="button" role="menuitem" onClick={() => window.print()}>Print / Save as PDF</button>
              <button type="button" role="menuitem" onClick={() => importInput?.click()}>Import…</button>
              <Show when={page() && !page()!.locked}>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    const p = page()!
                    if (window.confirm(`Move “${p.title || 'Untitled'}” and its sub-pages to trash?`)) trashPage(p)
                  }}
                >
                  Move page to trash
                </button>
              </Show>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  if (window.confirm('Reset to the starter document? Your edits in this browser will be replaced.')) resetDoc()
                }}
              >
                Reset to starter document
              </button>
            </div>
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
      <Show when={fmtBar()}>
        {(pos) => (
          <div class="solid-fmtbar" style={`left:${pos().x}px;top:${pos().y}px`}>
            <button type="button" title="Bold" onMouseDown={(e) => { e.preventDefault(); document.execCommand('bold') }}><b>B</b></button>
            <button type="button" title="Italic" onMouseDown={(e) => { e.preventDefault(); document.execCommand('italic') }}><i>I</i></button>
            <button type="button" title="Underline" onMouseDown={(e) => { e.preventDefault(); document.execCommand('underline') }}><u>U</u></button>
            <button
              type="button"
              title="Code"
              onMouseDown={(e) => {
                e.preventDefault()
                const sel = window.getSelection()
                if (!sel || !sel.rangeCount) return
                try {
                  const range = sel.getRangeAt(0)
                  const code = document.createElement('code')
                  code.appendChild(range.extractContents())
                  range.insertNode(code)
                } catch { /* collapsed or partial-node selection */ }
              }}
            >
              {'<>'}
            </button>
            <button
              type="button"
              title="Link"
              onMouseDown={(e) => {
                e.preventDefault()
                const u = window.prompt('Link URL (https://… or #p/…)')
                if (u && safeHttpUrl(u)) document.execCommand('createLink', false, u)
              }}
            >
              🔗
            </button>
          </div>
        )}
      </Show>
      <button type="button" class="solid-fab" title="AI assistant (not ported yet)" aria-label="AI assistant" onClick={() => setPanel('ai')}>✦</button>
      <Show when={showWsEmoji()}>
        <EmojiPicker
          onPick={(e) => { setDoc('icon', e); setShowWsEmoji(false) }}
          onRemove={() => { setDoc('icon', '📒'); setShowWsEmoji(false) }}
        />
      </Show>
      <Show when={panel()}>
        {(k) => <Panels kind={k()} onClose={() => setPanel(null)} />}
      </Show>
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
