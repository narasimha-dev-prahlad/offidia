import { For, Show, createEffect, createMemo, createSignal } from 'solid-js'
import type { Block, Page } from '../types'
import { addBlock, doc, editing, lastCaret, navigate, pageById, patchPage, resolveAsset, restoreHistory, saveAsTemplate, saveHistory, saveRowTemplate, uid } from '../store'
import BlockView from './BlockView'
import DatabaseView from './DatabaseView'
import IconView from './IconView'
import EmojiPicker from './EmojiPicker'

const ADD_TYPES: { type: string; label: string; html?: string; text?: string }[] = [
  { type: 'p', label: '+ Text', html: '' },
  { type: 'h2', label: '+ Heading', html: '' },
  { type: 'bullet', label: '+ Bullet', html: '' },
  { type: 'number', label: '+ Numbered', html: '' },
  { type: 'todo', label: '+ To-do', html: '' },
  { type: 'toggle', label: '+ Toggle', html: '' },
  { type: 'quote', label: '+ Quote', html: '' },
  { type: 'callout', label: '+ Callout', html: '' },
  { type: 'divider', label: '+ Divider' },
  { type: 'code', label: '+ Code', text: '' },
]

const isToggle = (b: { type: string; toggle?: boolean }) =>
  b.type === 'toggle' || (['h1', 'h2', 'h3'].includes(b.type) && !!b.toggle)

export default function PageView(props: { page: Page }) {
  const p = () => props.page
  let articleEl: HTMLElement | undefined
  createEffect(() => {
    const key = p().blocks.map((b) => b.html || '').join('')
    void key
    requestAnimationFrame(() => {
      articleEl?.querySelectorAll('span[data-person]').forEach((sp) => {
        if (sp.querySelector('.pf')) return
        const pg = doc.pages.find((x) => x.id === sp.getAttribute('data-person'))
        const name = pg?.title || (sp.textContent || '').replace(/^@/, '') || 'Person'
        const icon = pg?.icon
        const pf = document.createElement('span')
        pf.className = 'pf'
        pf.textContent = icon && !icon.startsWith('asset:') && !icon.startsWith('icon:') ? icon : name.slice(0, 1).toUpperCase()
        const pn = document.createElement('span')
        pn.className = 'pn'
        pn.textContent = '@' + name.replace(/^@/, '')
        sp.textContent = ''
        sp.append(pf, pn)
        sp.setAttribute('title', name)
      })
    })
  })
  const edit = () => editing() && !p().locked

  const hidden = createMemo(() => {
    const s = new Set<string>()
    let hideBase: number | null = null
    for (const b of p().blocks) {
      const ind = b.indent || 0
      if (hideBase != null) {
        if (ind > hideBase) {
          s.add(b.id)
          continue
        }
        hideBase = null
      }
      if (isToggle(b) && !(b.open ?? false)) hideBase = ind
    }
    return s
  })

  const numbers = createMemo(() => {
    const m = new Map<string, number>()
    const counters = new Map<number, number>()
    for (const b of p().blocks) {
      if (hidden().has(b.id)) continue
      const ind = b.indent || 0
      if (b.type === 'number') {
        const n = (counters.get(ind) || 0) + 1
        counters.set(ind, n)
        m.set(b.id, n)
        for (const k of Array.from(counters.keys())) if (k > ind) counters.delete(k)
      } else {
        for (const k of Array.from(counters.keys())) if (k >= ind) counters.delete(k)
      }
    }
    return m
  })

  const visible = createMemo(() => p().blocks.filter((b) => !hidden().has(b.id)))
  type RowItem = { kind: 'block'; block: Block } | { kind: 'columns'; cols: { w?: number; blocks: Block[] }[] }
  const grouped = createMemo<RowItem[]>(() => {
    const items: RowItem[] = []
    let cols: { w?: number; blocks: Block[] }[] | null = null
    let cur: { w?: number; blocks: Block[] } | null = null
    for (const b of visible()) {
      if (b.type === 'columns') {
        cols = []
        cur = null
        items.push({ kind: 'columns', cols })
        continue
      }
      if (b.type === 'column' && cols) {
        cur = { w: b.w, blocks: [] }
        cols.push(cur)
        continue
      }
      if (cols && cur && (b.indent || 0) >= 1) {
        cur.blocks.push(b)
        continue
      }
      cols = null
      cur = null
      items.push({ kind: 'block', block: b })
    }
    return items.filter((it) => it.kind !== 'columns' || it.cols.length > 0)
  })
  const backlinks = createMemo(() =>
    doc.pages.filter(
      (pg) => pg.id !== p().id && (pg.blocks ?? []).some((b) => b.page === p().id || (b.html || '').includes(`data-page="${p().id}"`)),
    ),
  )
  const historyEntries = createMemo(() => ((doc.history ?? []) as any[]).filter((h) => h.page === p().id).slice().reverse())
  const [showEmoji, setShowEmoji] = createSignal(false)
  const [replyText, setReplyText] = createSignal<Record<string, string>>({})
  const [newComment, setNewComment] = createSignal('')
  const escT = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  const addReply = (threadId: string) => {
    const t = (replyText()[threadId] || '').trim()
    if (!t) return
    const comments = (p().comments ?? []).map((th: any) =>
      th.id === threadId ? { ...th, items: [...(th.items ?? []), { id: uid('cm'), text: escT(t), created: new Date().toISOString() }] } : th,
    )
    patchPage(p(), { comments } as any)
    setReplyText((m) => ({ ...m, [threadId]: '' }))
  }
  const toggleResolved = (threadId: string) => {
    const comments = (p().comments ?? []).map((th: any) => (th.id === threadId ? { ...th, resolved: !th.resolved } : th))
    patchPage(p(), { comments } as any)
  }
  const addTopComment = () => {
    const t = newComment().trim()
    if (!t) return
    const thread = { id: uid('th'), items: [{ id: uid('cm'), text: escT(t), created: new Date().toISOString() }] }
    patchPage(p(), { comments: [...(p().comments ?? []), thread] } as any)
    setNewComment('')
  }
  const coverSrc = () => { const c = p().cover; return c && !c.startsWith('preset:') ? resolveAsset(c) : undefined }
  const coverPreset = () => { const c = p().cover; return c?.startsWith('preset:') ? c.slice(7) : undefined }

  return (
    <>
      <Show when={p().cover}>
        <div class="page-cover">
          <Show when={coverSrc()} fallback={<div class="solid-cover-preset" style={`background:${presetBg(coverPreset())};height:100%`} />}>
            {(src) => <img src={src()} alt="" style={`object-position:center ${p().coverPos ?? 50}%`} />}
          </Show>
        </div>
      </Show>
      <article
        ref={(el) => { articleEl = el }}
        class={
          'page' +
          (p().font === 'serif' ? ' f-serif' : p().font === 'mono' ? ' f-mono' : '') +
          (p().smallText ? ' small-text' : '') +
          (p().cover ? ' has-cover' : '') +
          (p().fullWidth ? ' full-width' : '')
        }
      >
        <div class="page-head">
          <Show when={p().icon || edit()}>
            <div
              class="page-icon"
              title={edit() ? 'Change icon (emoji)' : undefined}
              style={edit() ? 'cursor:pointer' : undefined}
              onClick={edit() ? () => setShowEmoji((v) => !v) : undefined}
            >
              <Show when={p().icon} fallback={<span style="color:var(--faint);font-size:20px">Add icon</span>}>
                <IconView icon={p().icon} />
              </Show>
            </div>
          </Show>
          <h1
            class="page-title"
            {...{ 'data-ph': 'Untitled' }}
            spellcheck={false}
            contentEditable={edit()}
            onInput={(e: any) => {
              try {
                const sel = window.getSelection()
                if (sel && sel.rangeCount && sel.anchorNode) {
                  const offOf = (node: Node, off: number) => {
                    const r = sel.getRangeAt(0).cloneRange()
                    r.selectNodeContents(e.currentTarget)
                    r.setEnd(node, off)
                    return r.toString().length
                  }
                  const a = offOf(sel.anchorNode, sel.anchorOffset)
                  const f = sel.focusNode ? offOf(sel.focusNode, sel.focusOffset) : a
                  lastCaret.key = '__title__'
                  lastCaret.offset = Math.min(a, f)
                  lastCaret.end = Math.max(a, f)
                }
              } catch { /* ignore */ }
            }}
            onBlur={(e: any) => {
              const t = e.currentTarget.textContent.replace(/\n/g, ' ').trim()
              if (t !== (p().title || '')) patchPage(p(), { title: t })
            }}
            onKeyDown={(e: KeyboardEvent) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                ;(e.currentTarget as HTMLElement).blur()
              }
            }}
          >
            {p().title || ''}
          </h1>
          <Show when={p().updated}>
            <div class="page-meta">
              Last edited {new Date(p().updated!).toLocaleString()}
              <Show when={p().locked}> · 🔒 Locked</Show>
            </div>
          </Show>
        </div>

        <Show
          when={p().db}
          fallback={
            <div class="blocks">
              <For each={grouped()}>
                {(it) =>
                  it.kind === 'block' ? (
                    <BlockView block={it.block} page={p()} num={numbers().get(it.block.id)} />
                  ) : (
                    <div class="solid-columns">
                      <For each={it.cols}>
                        {(col) => (
                          <div class="solid-column" style={`flex:${col.w || 1} 1 0`}>
                            <For each={col.blocks}>
                              {(b) => <BlockView block={{ ...b, indent: Math.max(0, (b.indent || 0) - 2) }} page={p()} num={numbers().get(b.id)} />}
                            </For>
                          </div>
                        )}
                      </For>
                    </div>
                  )
                }
              </For>
            </div>
          }
        >
          <DatabaseView dbId={p().id} />
        </Show>

        <Show when={edit()}>
          <div class="solid-addbar">
            <For each={ADD_TYPES}>
              {(t) => (
                <button
                  type="button"
                  onClick={() => addBlock(p(), { type: t.type, html: t.html, text: t.text })}
                >
                  {t.label}
                </button>
              )}
            </For>
          </div>
        </Show>

        <Show when={p().comments?.length || edit()}>
          <h3 style="margin-top:36px">Comments</h3>
          <For each={p().comments ?? []}>
            {(th: any) => (
              <div class="solid-fallback" style="margin:8px 0">
                <For each={th.items ?? []}>
                  {(it: any) => (
                    <div style="margin:4px 0">
                      <div innerHTML={it.text} />
                      <small style="color:var(--faint)">{it.created ? new Date(it.created).toLocaleString() : ''}</small>
                    </div>
                  )}
                </For>
                <Show when={th.resolved}><small style="color:var(--ok)">Resolved</small></Show>
                <Show when={edit()}>
                  <div class="solid-comment-row">
                    <input
                      type="text"
                      placeholder="Reply…"
                      aria-label="Reply to comment"
                      value={replyText()[th.id] || ''}
                      onInput={(e) => setReplyText((m) => ({ ...m, [th.id]: e.currentTarget.value }))}
                      onKeyDown={(e) => { if (e.key === 'Enter') addReply(th.id) }}
                    />
                    <button type="button" onClick={() => addReply(th.id)}>Reply</button>
                    <button type="button" onClick={() => toggleResolved(th.id)}>{th.resolved ? 'Reopen' : 'Resolve'}</button>
                  </div>
                </Show>
              </div>
            )}
          </For>
          <Show when={edit()}>
            <div class="solid-comment-row">
              <input
                type="text"
                placeholder="Add a comment…"
                aria-label="New comment"
                value={newComment()}
                onInput={(e) => setNewComment(e.currentTarget.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') addTopComment() }}
              />
              <button type="button" onClick={addTopComment}>Comment</button>
            </div>
          </Show>
        </Show>

        <Show when={showEmoji()}>
          <EmojiPicker
            onPick={(e) => { patchPage(p(), { icon: e }); setShowEmoji(false) }}
            onRemove={() => { patchPage(p(), { icon: '' }); setShowEmoji(false) }}
          />
        </Show>
        <Show when={backlinks().length}>
          <h3 style="margin-top:28px">Linked from</h3>
          <For each={backlinks()}>
            {(pg) => (
              <div>
                <a href={'#p/' + pg.id} onClick={(e) => { e.preventDefault(); navigate(pg.id) }}>{pg.title || 'Untitled'}</a>
              </div>
            )}
          </For>
        </Show>

        <Show when={historyEntries().length || edit()}>
          <h3 style="margin-top:28px">Version history</h3>
          <Show when={edit()}>
            <div class="solid-addbar" style="margin:0 0 8px">
              <button type="button" onClick={() => saveHistory(p())}>Save version</button>
              <Show when={pageById(p().parent)?.db}>
                <button type="button" onClick={() => { if (saveRowTemplate(p())) window.alert('Saved as a row template. Use it from the database page toolbar.') }}>Save as row template</button>
              </Show>
              <button type="button" onClick={() => { saveAsTemplate(p()); window.alert('Saved as template. Open Templates in the sidebar to use it.') }}>Save as template</button>
            </div>
          </Show>
          <For each={historyEntries()}>
            {(h: any) => (
              <div class="solid-history-row">
                <span>{h.at ? new Date(h.at).toLocaleString() : ''} · {h.title || 'Untitled'}</span>
                <Show when={edit()}>
                  <button type="button" onClick={() => restoreHistory(h.id)}>Restore</button>
                </Show>
              </div>
            )}
          </For>
          <Show when={!historyEntries().length}><div class="solid-hint">No saved versions yet.</div></Show>
        </Show>
      </article>
    </>
  )
}

function presetBg(name?: string): string {
  const table: Record<string, string> = {
    grid: 'linear-gradient(120deg,#dbeafe,#f3e8ff)',
    dots: 'radial-gradient(circle,#cbd5e1 1px,transparent 1px) 0 0/18px 18px,#f1f5f9',
    waves: 'linear-gradient(120deg,#a5f3fc,#e0e7ff)',
    sunset: 'linear-gradient(120deg,#fed7aa,#fecdd3)',
    forest: 'linear-gradient(120deg,#bbf7d0,#d9f99d)',
  }
  if (name && table[name]) return table[name]
  return 'linear-gradient(120deg,var(--side),var(--callout))'
}
