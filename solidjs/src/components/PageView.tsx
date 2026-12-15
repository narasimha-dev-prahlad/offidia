import { For, Show, createMemo } from 'solid-js'
import type { Page } from '../types'
import { addBlock, editing, patchPage, resolveAsset } from '../store'
import BlockView from './BlockView'
import DatabaseView from './DatabaseView'
import IconView from './IconView'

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
    let run = 0
    let runIndent: number | null = null
    for (const b of p().blocks) {
      if (b.type === 'number' && (b.indent || 0) === runIndent) run++
      else if (b.type === 'number') {
        run = 1
        runIndent = b.indent || 0
      } else {
        run = 0
        runIndent = null
      }
      if (b.type === 'number') m.set(b.id, run)
    }
    return m
  })

  const visible = createMemo(() => p().blocks.filter((b) => !hidden().has(b.id)))
  const coverSrc = () => (p().cover && !p().cover.startsWith('preset:') ? resolveAsset(p().cover) : undefined)
  const coverPreset = () => (p().cover?.startsWith('preset:') ? p().cover.slice(7) : undefined)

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
              onClick={edit() ? () => {
                const v = window.prompt('Page icon (emoji, empty to remove)', p().icon || '')
                if (v != null) patchPage(p(), { icon: v })
              } : undefined}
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
            contentEditable={edit() ? 'true' : 'false'}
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
              <For each={visible()}>{(b) => <BlockView block={b} page={p()} num={numbers().get(b.id)} />}</For>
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

        <Show when={p().comments?.length}>
          <h3 style="margin-top:36px">Comments</h3>
          <For each={p().comments ?? []}>
            {(th) => (
              <div class="solid-fallback" style="margin:8px 0">
                <For each={th.items ?? []}>
                  {(it) => (
                    <div>
                      <div innerHTML={it.text} />
                      <small style="color:var(--faint)">{it.created ? new Date(it.created).toLocaleString() : ''}</small>
                    </div>
                  )}
                </For>
              </div>
            )}
          </For>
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
