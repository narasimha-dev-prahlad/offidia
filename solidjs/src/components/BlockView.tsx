import { For, Show, Switch, Match, createSignal } from 'solid-js'
import { Dynamic } from 'solid-js/web'
import type { Block, Page } from '../types'
import {
  addBlock,
  ancestors,
  createPage,
  deleteBlock,
  doc,
  editing,
  lastCaret,
  moveBlock,
  navigate,
  pageById,
  patchBlock,
  resolveAsset,
  safeHttpUrl,
  safeMediaUrl,
  sanitizeInline,
} from '../store'
import DatabaseView from './DatabaseView'
import MermaidView from './MermaidView'
import { texToHtml } from '../tex'
import IconView from './IconView'
import EmojiPicker from './EmojiPicker'

const PH: Record<string, string> = {
  p: 'Type something…',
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
const SLASH_TYPES: [string, string][] = [
  ['p', 'Text'], ['h1', 'Heading 1'], ['h2', 'Heading 2'], ['h3', 'Heading 3'],
  ['bullet', 'Bullet list'], ['number', 'Numbered list'], ['todo', 'To-do'], ['toggle', 'Toggle'],
  ['quote', 'Quote'], ['callout', 'Callout'], ['code', 'Code'], ['divider', 'Divider'],
]
let dragId: string | null = null

function Grip(props: { block: Block }) {
  return (
    <span
      class="solid-grip"
      title="Drag to move · Alt+↑/↓ to move · Tab to indent"
      draggable={true}
      onDragStart={(e) => { dragId = props.block.id; e.dataTransfer?.setData('text/plain', props.block.id) }}
      onDragEnd={() => { dragId = null }}
    >
      ⠿
    </span>
  )
}

function blkDragOver(e: DragEvent, id: string) {
  if (dragId && dragId !== id) e.preventDefault()
}
function blkDrop(e: DragEvent, page: Page, id: string) {
  e.preventDefault()
  if (!dragId || dragId === id) return
  const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
  moveBlock(page, dragId, id, e.clientY - r.top > r.height / 2)
  dragId = null
}

export default function BlockView(props: { block: Block; page: Page; num?: number }) {
  const [showEmojiB, setShowEmojiB] = createSignal(false)
  const b = () => props.block
  const edit = () => editing() && !props.page.locked
  const wrap = (inner: any, marker?: any) => (
    <div
      class="blk"
      id={'blk-' + b().id}
      style={`--indent:${b().indent || 0}`}
      {...{ 'data-id': b().id, 'data-type': b().type, ...(colorAttrs(b())) }}
      onDragOver={(e) => blkDragOver(e, b().id)}
      onDrop={(e) => blkDrop(e, props.page, b().id)}
    >
      <Show when={edit()}><Grip block={b()} /></Show>
      {marker}
      {inner}
      <Show when={edit()}>
        <button
          type="button"
          class="blk-del"
          title="Delete block"
          aria-label="Delete block"
          onClick={() => tryDeleteBlock(props.page, b())}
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
              onClick={edit() ? () => setShowEmojiB((v) => !v) : undefined}
              style={edit() ? 'cursor:pointer' : undefined}
            >
              <Show when={b().icon} fallback="💡"><IconView icon={b().icon} /></Show>
            </span>
            <Editable block={b()} page={props.page} />
            <Show when={showEmojiB()}>
              <EmojiPicker
                onPick={(e) => { patchBlock(props.page, b().id, { icon: e }); setShowEmojiB(false) }}
                onRemove={() => { patchBlock(props.page, b().id, { icon: '' }); setShowEmojiB(false) }}
              />
            </Show>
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
              fallback={
                <Show when={b().lang === 'mermaid'} fallback={<pre><code>{b().text ?? ''}</code></pre>}>
                  <MermaidView text={b().text ?? ''} />
                </Show>
              }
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
              onClick={(e) => { e.preventDefault(); const pid = b().page; if (pid) navigate(pid) }}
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
            <div class="toc">
              <For each={props.page.blocks.filter((x) => ['h1', 'h2', 'h3'].includes(x.type))}>
                {(h) => (
                  <a
                    class="toc-i"
                    style={`--lv:${h.type === 'h1' ? 0 : h.type === 'h2' ? 1 : 2}`}
                    href={'#p/' + props.page.id + '/' + h.id}
                    onClick={(e) => { e.preventDefault(); navigate(props.page.id, h.id) }}
                    innerHTML={h.html || 'Untitled'}
                  />
                )}
              </For>
              <Show when={!props.page.blocks.some((x) => ['h1', 'h2', 'h3'].includes(x.type))}><span class="toc-empty">No headings</span></Show>
            </div>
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
        {wrap(<div class="body"><div class="solid-eq" innerHTML={texToHtml(b().tex ?? '')} /></div>)}
      </Match>

      <Match when={b().type === 'image'}>
        {wrap(
          <div class="body solid-img-wrap">
            <Show
              when={safeMediaUrl(resolveAsset(b().src))}
              fallback={<div class="solid-media-fallback">🖼<span>{b().caption || 'Image'}</span><small>{b().src}</small></div>}
            >
              {(src) => (
                <figure style={figureStyle(b())}>
                  <img src={src()} alt={b().caption ?? ''} style={b().width ? `max-width:${b().width}px;width:100%` : 'max-width:100%'} />
                  <Show when={b().caption}><figcaption>{b().caption}</figcaption></Show>
                </figure>
              )}
            </Show>
            <Show when={edit()}>
              <span
                class="solid-img-handle"
                title="Drag to resize"
                aria-label="Drag to resize image"
                onPointerDown={(e) => {
                  e.preventDefault()
                  const wrapEl = (e.currentTarget as HTMLElement).closest('.solid-img-wrap')
                  const img = wrapEl?.querySelector('img')
                  const x0 = e.clientX
                  const w0 = b().width || 560
                  const move = (ev: PointerEvent) => {
                    const nw = Math.max(80, Math.min(900, Math.round(w0 + (ev.clientX - x0))))
                    if (img) (img as HTMLElement).style.maxWidth = nw + 'px'
                  }
                  const up = (ev: PointerEvent) => {
                    window.removeEventListener('pointermove', move)
                    window.removeEventListener('pointerup', up)
                    const nw = Math.max(80, Math.min(900, Math.round(w0 + (ev.clientX - x0))))
                    patchBlock(props.page, b().id, { width: nw })
                  }
                  window.addEventListener('pointermove', move)
                  window.addEventListener('pointerup', up)
                }}
              >
                ⤡
              </span>
              <div style="display:flex;align-items:center;gap:8px;max-width:560px">
                <span style="color:var(--faint);font-size:12px">Width</span>
                <input
                  type="range"
                  min="80"
                  max="700"
                  step="10"
                  value={b().width || 560}
                  aria-label="Image width"
                  onChange={(e) => patchBlock(props.page, b().id, { width: Number(e.currentTarget.value) })}
                />
              </div>
            </Show>
          </div>,
        )}
      </Match>

      <Match when={b().type === 'video'}>
        {wrap(
          <div class="body">
            <Show when={safeMediaUrl(resolveAsset(b().src))} fallback={<MediaFallback block={b()} />}>
              {(src) => <video controls src={src()} style="max-width:100%;border-radius:6px" />}
            </Show>
            <Show when={b().caption}><div class="caption">{b().caption}</div></Show>
          </div>,
        )}
      </Match>

      <Match when={b().type === 'audio'}>
        {wrap(
          <div class="body">
            <Show when={safeMediaUrl(resolveAsset(b().src))} fallback={<MediaFallback block={b()} />}>
              {(src) => <audio controls src={src()} style="width:100%" />}
            </Show>
            <Show when={b().caption}><div class="caption">{b().caption}</div></Show>
          </div>,
        )}
      </Match>

      <Match when={b().type === 'file'}>
        {wrap(
          <div class="body">
            <Show when={safeMediaUrl(resolveAsset(b().src))} fallback={<MediaFallback block={b()} />}>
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
            <Show when={pdfSrc(b())} fallback={<MediaFallback block={b()} />}>
              {(src) => <iframe src={src()} title={b().name ?? 'PDF'} referrerpolicy="no-referrer" style={`width:100%;height:${b().height || 420}px;border:1px solid var(--line);border-radius:6px`} />}
            </Show>
            <Show when={b().caption}><div class="caption">{b().caption}</div></Show>
          </div>,
        )}
      </Match>

      <Match when={b().type === 'embed'}>
        {wrap(
          <div class="body">
            <Show when={embedUrl(b().url)} fallback={
              <a href={safeHttpUrl(b().url)} target="_blank" rel="noreferrer">{b().url}</a>
            }>
              {(u) => <iframe src={u()} title="Embed" allowfullscreen sandbox="allow-scripts allow-same-origin allow-popups allow-presentation" referrerpolicy="no-referrer" style="width:100%;aspect-ratio:16/9;border:0;border-radius:6px" />}
            </Show>
            <Show when={b().caption}><div class="caption">{b().caption}</div></Show>
          </div>,
        )}
      </Match>

      <Match when={b().type === 'bookmark'}>
        {wrap(
          <a class="body solid-bookmark" href={safeHttpUrl(b().url)} target="_blank" rel="noreferrer">
            <Show when={safeMediaUrl(b().thumb)}>{(t) => <img src={t()} alt="" />}</Show>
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
              disabled={!edit()}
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
  const tag = ['h1', 'h2', 'h3'].includes(b().type) ? b().type : 'div'
  const [menu, setMenu] = createSignal(false)
  const [slashQ, setSlashQ] = createSignal('')
  const moveSibling = (dir: 1 | -1) => {
    const blocks = props.page.blocks
    const i = blocks.findIndex((x) => x.id === b().id)
    const t = blocks[i + dir]
    if (i >= 0 && t) moveBlock(props.page, b().id, t.id, dir > 0)
  }
  const noteCaret = (el: HTMLElement) => {
    try {
      const sel = window.getSelection()
      if (!sel || !sel.rangeCount || !sel.anchorNode || !el.contains(sel.anchorNode)) return
      const offOf = (node: Node, off: number) => {
        const r = sel.getRangeAt(0).cloneRange()
        r.selectNodeContents(el)
        r.setEnd(node, off)
        return r.toString().length
      }
      const a = offOf(sel.anchorNode, sel.anchorOffset)
      const f = sel.focusNode ? offOf(sel.focusNode, sel.focusOffset) : a
      lastCaret.key = b().id
      lastCaret.offset = Math.min(a, f)
      lastCaret.end = Math.max(a, f)
    } catch { /* selection gone */ }
  }
  const pickSlash = (type: string) => {
    setMenu(false)
    patchBlock(props.page, b().id, { type, html: '', text: type === 'code' ? '' : undefined })
    requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-edit="${b().id}"]`)?.focus())
  }
  return (
    <div
      class="blk"
      id={'blk-' + b().id}
      style={`--indent:${ind()}`}
      {...{ 'data-id': b().id, 'data-type': b().type, ...(colorAttrs(b())) }}
      onDragOver={(e) => blkDragOver(e, b().id)}
      onDrop={(e) => blkDrop(e, props.page, b().id)}
    >
      <Show when={edit()}><Grip block={b()} /></Show>
      {marker()}
      <Dynamic component={tag}
        class={'txt' + (b().type === 'todo' && b().checked ? ' done' : '')}
        {...{ 'data-edit': b().id, 'data-ph': PH[b().type] ?? '' }}
        spellcheck={false}
        contentEditable={edit()}
        innerHTML={b().html ?? ''}
        onPaste={(e: ClipboardEvent) => {
          if (!edit()) return
          const html = e.clipboardData?.getData('text/html')
          if (html && /<[^>]+>/.test(html)) {
            e.preventDefault()
            document.execCommand('insertHTML', false, sanitizeInline(html))
            return
          }
          const t = e.clipboardData?.getData('text/plain')
          if (t && !/^\s*$/.test(t)) {
            e.preventDefault()
            document.execCommand('insertText', false, t)
          }
        }}
        onInput={(e: any) => {
          noteCaret(e.currentTarget)
          if (!edit()) return
          const t = e.currentTarget.textContent || ''
          if (t.startsWith('/')) { setMenu(true); setSlashQ(t.slice(1)) }
          else { setMenu(false); setSlashQ('') }
        }}
        onKeyUp={(e: any) => noteCaret(e.currentTarget)}
        onClick={(e: any) => noteCaret(e.currentTarget)}
        onBlur={(e: any) => { setMenu(false); saveHtml(props.page, props.block, e.currentTarget.innerHTML) }}
        onKeyDown={(e: KeyboardEvent) => {
          if (!edit()) return
          if (e.key === 'Escape') { setMenu(false); return }
          if (e.key === 'Tab') {
            e.preventDefault()
            const ni = Math.max(0, Math.min(8, ind() + (e.shiftKey ? -1 : 1)))
            patchBlock(props.page, b().id, { indent: ni || undefined })
            return
          }
          if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
            e.preventDefault()
            moveSibling(e.key === 'ArrowUp' ? -1 : 1)
            return
          }
          if ((e.ctrlKey || e.metaKey) && !e.altKey) {
            const k = e.key.toLowerCase()
            if (k === 'b') { e.preventDefault(); document.execCommand('bold'); return }
            if (k === 'i') { e.preventDefault(); document.execCommand('italic'); return }
            if (k === 'u') { e.preventDefault(); document.execCommand('underline'); return }
            if (k === 'k') {
              e.preventDefault()
              const u = window.prompt('Link URL (https://… or #p/…)')
              if (u && safeHttpUrl(u)) document.execCommand('createLink', false, u)
              return
            }
          }
          if (e.key === 'Enter' && !e.shiftKey && b().type !== 'quote') {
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
      <Show when={menu() && edit()}>
        <div class="slash-menu">
          <For each={SLASH_TYPES.filter(([, label]) => label.toLowerCase().includes(slashQ().toLowerCase()))}>
            {([t, label]) => (
              <button type="button" onMouseDown={(e) => { e.preventDefault(); pickSlash(t) }}>{label}</button>
            )}
          </For>
        </div>
      </Show>
      <Show when={edit()}>
        <button type="button" class="blk-del" title="Delete block" aria-label="Delete block" onClick={() => tryDeleteBlock(props.page, b())}>✕</button>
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
      contentEditable={edit()}
      innerHTML={props.block.html ?? ''}
      onBlur={(e: any) => saveHtml(props.page, props.block, e.currentTarget.innerHTML)}
    />
  )
}

function SyncedBlock(props: { block: Block; page: Page; wrap: (inner: any, marker?: any) => any }) {
  const resolved = () => {
    const b = props.block
    if (b.orig) return [] // original content follows as indented blocks, already rendered flat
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

function tryDeleteBlock(page: Page, block: Block) {
  const i = page.blocks.findIndex((x) => x.id === block.id)
  if (i < 0) return
  const base = block.indent || 0
  const ids = [block.id]
  for (let j = i + 1; j < page.blocks.length && (page.blocks[j].indent || 0) > base; j++) ids.push(page.blocks[j].id)
  if (ids.length > 1 && !window.confirm(`Delete this block and its ${ids.length - 1} indented child block(s)?`)) return
  for (const id of ids) deleteBlock(page, id)
}

function pdfSrc(b: Block): string | undefined {
  const v = resolveAsset(b.src)
  if (!v) return undefined
  return /^https:\/\//i.test(v) || v.startsWith('blob:') || v.startsWith('data:application/pdf') ? v : undefined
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

function runActions(b: Block, page: Page) {
  for (const a of b.actions ?? []) {
    switch (a.type) {
      case 'open':
        if (a.page) navigate(a.page)
        break
      case 'url': {
        const u = safeHttpUrl(a.url)
        if (u) window.open(u, '_blank', 'noopener')
        break
      }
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
