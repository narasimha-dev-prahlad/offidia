import { For, Show, Switch, Match } from 'solid-js'
import type { Block, Page } from '../types'
import {
  addBlock,
  ancestors,
  createPage,
  deleteBlock,
  doc,
  editing,
  navigate,
  pageById,
  patchBlock,
  resolveAsset,
} from '../store'
import DatabaseView from './DatabaseView'
import IconView from './IconView'

const PH: Record<string, string> = {
  p: "Type '/' for commands",
  h1: 'Heading 1',
  h2: 'Heading 2',
  h3: 'Heading 3',
  bullet: 'List',
  number: 'List',
  todo: 'To-do',
  toggle: 'Toggle',
  quote: 'Quote',
  callout: 'Type something…',
}
const TEXT_TYPES = ['p', 'h1', 'h2', 'h3', 'bullet', 'number', 'todo', 'toggle', 'quote']

export default function BlockView(props: { block: Block; page: Page; num?: number }) {
  const b = () => props.block
  const edit = () => editing() && !props.page.locked
  const wrap = (inner: any, marker?: any) => (
    <div
      class="blk"
      id={'blk-' + b().id}
      style={`--indent:${b().indent || 0}`}
      {...{ 'data-id': b().id, 'data-type': b().type, ...(colorAttrs(b())) }}
    >
      {marker}
      {inner}
      <Show when={edit()}>
        <button
          type="button"
          class="blk-del"
          title="Delete block"
          aria-label="Delete block"
          onClick={() => deleteBlock(props.page, b().id)}
        >
          ✕
        </button>
      </Show>
    </div>
  )

  return (
    <Switch fallback={wrap(<div class="body"><div class="solid-fallback">{b().type} block</div></div>)}>
      <Match when={TEXT_TYPES.includes(b().type)}>
        <TextBlock block={b()} page={props.page} num={props.num} />
      </Match>

      <Match when={b().type === 'callout'}>
        {wrap(
          <div class="body">
            <span
              class="c-icon"
              title={edit() ? 'Change icon' : undefined}
              onClick={edit() ? () => pickEmoji(b(), props.page) : undefined}
              style={edit() ? 'cursor:pointer' : undefined}
            >
              <Show when={b().icon} fallback="💡"><IconView icon={b().icon} /></Show>
            </span>
            <Editable block={b()} page={props.page} />
          </div>,
        )}
      </Match>

      <Match when={b().type === 'divider'}>
        {wrap(<div class="body"><hr /></div>)}
      </Match>

      <Match when={b().type === 'code'}>
        {wrap(
          <div class="body">
            <span class="lang">{b().lang || 'plain text'}</span>
            <Show
              when={edit()}
              fallback={<pre><code>{b().text ?? ''}</code></pre>}
            >
              <textarea
                class="solid-code-edit"
                rows={Math.max(2, (b().text ?? '').split('\n').length)}
                spellcheck={false}
                value={b().text ?? ''}
                onBlur={(e) => patchBlock(props.page, b().id, { text: e.currentTarget.value })}
              />
            </Show>
            <Show when={b().caption}><div class="caption" innerHTML={b().caption} /></Show>
          </div>,
        )}
      </Match>

      <Match when={b().type === 'table'}>
        {wrap(
          <div class="body">
            <table>
              <For each={b().rows ?? []}>
                {(row, i) => (
                  <tr>
                    <For each={row}>
                      {(cell) =>
                        i() === 0 && b().hrow ? <th innerHTML={cell} /> : <td innerHTML={cell} />
                      }
                    </For>
                  </tr>
                )}
              </For>
            </table>
          </div>,
        )}
      </Match>

      <Match when={b().type === 'page'}>
        {wrap(
          <div class="body">
            <a
              class="plink"
              href={'#p/' + b().page}
              onClick={(e) => { e.preventDefault(); if (b().page) navigate(b().page) }}
            >
              <IconView icon={pageById(b().page)?.icon} /> {pageById(b().page)?.title || 'Untitled'}
            </a>
          </div>,
        )}
      </Match>

      <Match when={b().type === 'database'}>
        {wrap(
          <div class="body">
            <DatabaseView dbId={b().db ?? ''} views={b().views} />
          </div>,
        )}
      </Match>

      <Match when={b().type === 'toc'}>
        {wrap(
          <div class="body">
            <For each={props.page.blocks.filter((x) => ['h1', 'h2', 'h3'].includes(x.type))}>
              {(h) => (
                <div>
                  <a href={'#p/' + props.page.id + '/' + h.id} onClick={(e) => { e.preventDefault(); navigate(props.page.id, h.id) }} innerHTML={h.html || 'Untitled'} />
                </div>
              )}
            </For>
          </div>,
        )}
      </Match>

      <Match when={b().type === 'breadcrumb'}>
        {wrap(
          <div class="body">
            <For each={[...ancestors(props.page.id), props.page]}>
              {(p, i) => (
                <span>
                  {i() > 0 ? ' / ' : ''}
                  <a href={'#p/' + p.id} onClick={(e) => { e.preventDefault(); navigate(p.id) }}>{p.title || 'Untitled'}</a>
                </span>
              )}
            </For>
          </div>,
        )}
      </Match>

      <Match when={b().type === 'columns' || b().type === 'column'}>
        {wrap(
          <div class="body">
            <Show when={edit()}><span class="solid-hint">{b().type === 'columns' ? 'Columns' : 'Column'}</span></Show>
          </div>,
        )}
      </Match>

      <Match when={b().type === 'equation'}>
        {wrap(<div class="body"><div class="solid-eq">{b().tex}</div></div>)}
      </Match>

      <Match when={b().type === 'image'}>
        {wrap(
          <div class="body">
            <Show
              when={resolveAsset(b().src)}
              fallback={<div class="solid-media-fallback">🖼<span>{b().caption || 'Image'}</span><small>{b().src}</small></div>}
            >
              {(src) => (
                <figure style={figureStyle(b())}>
                  <img src={src()} alt={b().caption ?? ''} style={b().width ? `max-width:${b().width}px;width:100%` : 'max-width:100%'} />
                  <Show when={b().caption}><figcaption>{b().caption}</figcaption></Show>
                </figure>
              )}
            </Show>
          </div>,
        )}
      </Match>

      <Match when={b().type === 'video'}>
        {wrap(
          <div class="body">
            <Show when={resolveAsset(b().src)} fallback={<MediaFallback block={b()} />}>
              {(src) => <video controls src={src()} style="max-width:100%;border-radius:6px" />}
            </Show>
            <Show when={b().caption}><div class="caption">{b().caption}</div></Show>
          </div>,
        )}
      </Match>

      <Match when={b().type === 'audio'}>
        {wrap(
          <div class="body">
            <Show when={resolveAsset(b().src)} fallback={<MediaFallback block={b()} />}>
              {(src) => <audio controls src={src()} style="width:100%" />}
            </Show>
            <Show when={b().caption}><div class="caption">{b().caption}</div></Show>
          </div>,
        )}
      </Match>

      <Match when={b().type === 'file'}>
        {wrap(
          <div class="body">
            <Show when={resolveAsset(b().src)} fallback={<MediaFallback block={b()} />}>
              {(src) => (
                <a href={src()} download={b().name ?? ''}>
                  📎 {b().name || 'File'}{b().size ? ` (${b().size} B)` : ''}
                </a>
              )}
            </Show>
          </div>,
        )}
      </Match>

      <Match when={b().type === 'pdf'}>
        {wrap(
          <div class="body">
            <Show when={resolveAsset(b().src)} fallback={<MediaFallback block={b()} />}>
              {(src) => <iframe src={src()} title={b().name ?? 'PDF'} style={`width:100%;height:${b().height || 420}px;border:1px solid var(--line);border-radius:6px`} />}
            </Show>
            <Show when={b().caption}><div class="caption">{b().caption}</div></Show>
          </div>,
        )}
      </Match>

      <Match when={b().type === 'embed'}>
        {wrap(
          <div class="body">
            <Show when={embedUrl(b().url)} fallback={
              <a href={b().url} target="_blank" rel="noreferrer">{b().url}</a>
            }>
              {(u) => <iframe src={u()} title="Embed" allowfullscreen style="width:100%;aspect-ratio:16/9;border:0;border-radius:6px" />}
            </Show>
            <Show when={b().caption}><div class="caption">{b().caption}</div></Show>
          </div>,
        )}
      </Match>

      <Match when={b().type === 'bookmark'}>
        {wrap(
          <a class="body solid-bookmark" href={b().url} target="_blank" rel="noreferrer">
            <Show when={b().thumb}><img src={b().thumb} alt="" /></Show>
            <span>
              <strong>{b().title || b().url}</strong>
              <Show when={b().desc}><br /><span>{b().desc}</span></Show>
              <br /><small>{b().url}</small>
            </span>
          </a>,
        )}
      </Match>

      <Match when={b().type === 'button'}>
        {wrap(
          <div class="body">
            <button type="button" class="solid-action-btn" onClick={() => runActions(b(), props.page)}>
              {b().icon ? b().icon + ' ' : ''}{b().label || 'Button'}
            </button>
          </div>,
        )}
      </Match>

      <Match when={b().type === 'synced'}>
        <SyncedBlock block={b()} page={props.page} wrap={wrap} />
      </Match>
    </Switch>
  )
}

function TextBlock(props: { block: Block; page: Page; num?: number }) {
  const b = () => props.block
  const edit = () => editing() && !props.page.locked
  const ind = () => b().indent || 0
  const marker = () => {
    switch (b().type) {
      case 'bullet':
        return <div class="marker">{['•', '◦', '▪'][ind() % 3]}</div>
      case 'number':
        return <div class="marker">{props.num ?? 1}.</div>
      case 'todo':
        return (
          <div class="marker">
            <input
              type="checkbox"
              checked={!!b().checked}
              onChange={(e) => patchBlock(props.page, b().id, { checked: e.currentTarget.checked })}
            />
          </div>
        )
      case 'toggle':
        return (
          <div
            class="marker"
            title="Expand/collapse"
            style="cursor:pointer"
            onClick={() => patchBlock(props.page, b().id, { open: !(b().open ?? false) })}
          >
            <span class="tri" style={`display:inline-block;transition:transform .15s;transform:rotate(${b().open ? 90 : 0}deg)`}>›</span>
          </div>
        )
      default:
        return ['h1', 'h2', 'h3'].includes(b().type) && b().toggle ? (
          <div
            class="marker"
            title="Expand/collapse"
            style="cursor:pointer"
            onClick={() => patchBlock(props.page, b().id, { open: !(b().open ?? false) })}
          >
            <span style={`display:inline-block;transition:transform .15s;transform:rotate(${b().open ? 90 : 0}deg)`}>›</span>
          </div>
        ) : null
    }
  }
  const Tag = (['h1', 'h2', 'h3'].includes(b().type) ? b().type : 'div') as any
  return (
    <div
      class="blk"
      id={'blk-' + b().id}
      style={`--indent:${ind()}`}
      {...{ 'data-id': b().id, 'data-type': b().type, ...(colorAttrs(b())) }}
    >
      {marker()}
      <Tag
        class={'txt' + (b().type === 'todo' && b().checked ? ' done' : '')}
        {...{ 'data-edit': b().id, 'data-ph': PH[b().type] ?? '' }}
        spellcheck={false}
        contentEditable={edit() ? 'true' : 'false'}
        innerHTML={b().html ?? ''}
        onBlur={(e: any) => saveHtml(props.page, props.block, e.currentTarget.innerHTML)}
        onKeyDown={(e: KeyboardEvent) => {
          if (e.key === 'Enter' && !e.shiftKey && edit() && b().type !== 'quote') {
            e.preventDefault()
            saveHtml(props.page, props.block, (e.currentTarget as HTMLElement).innerHTML)
            const nextType = ['bullet', 'number', 'todo'].includes(b().type) ? b().type : 'p'
            const nid = addBlock(props.page, { type: nextType, html: '', indent: b().indent }, b().id)
            requestAnimationFrame(() => {
              document.querySelector<HTMLElement>(`[data-edit="${nid}"]`)?.focus()
            })
          }
        }}
      />
      <Show when={edit()}>
        <button type="button" class="blk-del" title="Delete block" aria-label="Delete block" onClick={() => deleteBlock(props.page, b().id)}>✕</button>
      </Show>
    </div>
  )
}

function Editable(props: { block: Block; page: Page }) {
  const edit = () => editing() && !props.page.locked
  return (
    <div
      class="txt"
      {...{ 'data-edit': props.block.id, 'data-ph': PH[props.block.type] ?? '' }}
      spellcheck={false}
      contentEditable={edit() ? 'true' : 'false'}
      innerHTML={props.block.html ?? ''}
      onBlur={(e: any) => saveHtml(props.page, props.block, e.currentTarget.innerHTML)}
    />
  )
}

function SyncedBlock(props: { block: Block; page: Page; wrap: (inner: any, marker?: any) => any }) {
  const resolved = () => {
    const b = props.block
    if (b.orig) return null // original content follows as indented blocks, already rendered flat
    for (const p of doc.pages) {
      const i = p.blocks.findIndex((x) => x.sync === b.sync && x.orig)
      if (i < 0) continue
      const base = p.blocks[i].indent || 0
      const out: Block[] = []
      for (let j = i + 1; j < p.blocks.length && (p.blocks[j].indent || 0) > base; j++) out.push(p.blocks[j])
      return out
    }
    return []
  }
  return props.wrap(
    <div class="body">
      <Show when={resolved()} fallback={<span class="solid-hint">Synced block</span>}>
        {(kids) => (
          <For each={kids()}>{(k) => <div innerHTML={k.html ?? k.text ?? ''} />}</For>
        )}
      </Show>
    </div>,
  )
}

function saveHtml(page: Page, block: Block, html: string) {
  if (html !== (block.html ?? '')) patchBlock(page, block.id, { html })
}

function colorAttrs(b: Block): Record<string, string> {
  if (!b.color) return {}
  return b.color.endsWith('_bg') ? { 'data-bg': b.color } : { 'data-fg': b.color }
}

function figureStyle(b: Block): string {
  if (b.align === 'center') return 'margin:0 auto;text-align:center'
  if (b.align === 'right') return 'margin-left:auto'
  return 'margin:0'
}

function MediaFallback(props: { block: Block }) {
  const icons: Record<string, string> = { video: '🎬', audio: '🎵', file: '📎', pdf: '📄', image: '🖼' }
  return (
    <div class="solid-media-fallback">
      <span>{icons[props.block.type] ?? '📦'} {props.block.name || props.block.caption || 'Media not in this document'}</span>
      <small>{props.block.src}</small>
    </div>
  )
}

function embedUrl(url?: string): string | undefined {
  if (!url) return undefined
  const yt = url.match(/(?:youtube\.com\/(?:watch\?.*v=|shorts\/)|youtu\.be\/)([A-Za-z0-9_-]{6,})/)
  if (yt) return 'https://www.youtube.com/embed/' + yt[1]
  const vm = url.match(/vimeo\.com\/(\d+)/)
  if (vm) return 'https://player.vimeo.com/video/' + vm[1]
  return undefined
}

function pickEmoji(b: Block, page: Page) {
  const v = window.prompt('Icon (emoji)', b.icon || '')
  if (v != null) patchBlock(page, b.id, { icon: v })
}

function runActions(b: Block, page: Page) {
  for (const a of b.actions ?? []) {
    switch (a.type) {
      case 'open':
        if (a.page) navigate(a.page)
        break
      case 'url':
        if (a.url) window.open(a.url, '_blank', 'noopener')
        break
      case 'newpage': {
        const id = createPage(a.parent ?? page.id, a.title || 'New page')
        if (a.open !== false) navigate(id)
        break
      }
      case 'insert': {
        let after = b.id
        for (const nb of a.blocks ?? []) {
          const { id, ...rest } = nb
          after = addBlock(page, rest, after)
        }
        break
      }
      case 'addrow': {
        const id = createPage(a.db, a.title || 'New row')
        if (a.open) navigate(id)
        break
      }
      default:
        break
    }
  }
}
