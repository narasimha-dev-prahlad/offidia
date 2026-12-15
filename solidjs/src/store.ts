import { createEffect, createSignal } from 'solid-js'
import { createStore, reconcile } from 'solid-js/store'
import type { Block, Doc, Page } from './types'
import starter from './starter.json'

const KEY = 'offidia-solid:doc:v1'

function load(): Doc {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) {
      const d = JSON.parse(raw)
      if (d && Array.isArray(d.pages) && d.pages.length) return d as Doc
    }
  } catch { /* corrupted copy: fall through to starter */ }
  return structuredClone(starter) as unknown as Doc
}

export const [doc, setDoc] = createStore<Doc>(load())

// Debounced persistence: every store change lands in localStorage shortly after.
let saveTimer: number | undefined
createEffect(() => {
  const snapshot = JSON.stringify(doc)
  clearTimeout(saveTimer)
  saveTimer = window.setTimeout(() => {
    try { localStorage.setItem(KEY, snapshot) } catch { /* quota */ }
  }, 300)
})

// ---- navigation / mode state ----
const fromHash = (): string | null => {
  const m = location.hash.match(/^#p\/([^/]+)/)
  return m ? decodeURIComponent(m[1]) : null
}
const blockFromHash = (): string | null => {
  const m = location.hash.match(/^#p\/[^/]+\/([^/]+)/)
  return m ? decodeURIComponent(m[1]) : null
}
export const [pageId, setPageId] = createSignal<string>(fromHash() || doc.home)
export const [editing, setEditing] = createSignal(false)
export const [expanded, setExpanded] = createSignal<Set<string>>(new Set([doc.home]))

export function navigate(id: string, blockId?: string) {
  setPageId(id)
  const hash = '#p/' + encodeURIComponent(id) + (blockId ? '/' + encodeURIComponent(blockId) : '')
  if (location.hash !== hash) location.hash = hash
  if (blockId) requestAnimationFrame(() => document.getElementById('blk-' + blockId)?.scrollIntoView({ block: 'center' }))
}

window.addEventListener('hashchange', () => {
  const id = fromHash()
  if (id && id !== pageId()) setPageId(id)
  const b = blockFromHash()
  if (b) requestAnimationFrame(() => document.getElementById('blk-' + b)?.scrollIntoView({ block: 'center' }))
})

// ---- tree helpers ----
export const pageById = (id?: string | null) => doc.pages.find((p) => p.id === id)
export const curPage = (): Page | undefined => pageById(pageId()) || pageById(doc.home)
export const childPages = (id: string) => doc.pages.filter((p) => p.parent === id)
export function ancestors(id?: string | null): Page[] {
  const out: Page[] = []
  const seen = new Set<string>()
  for (let q = pageById(pageById(id)?.parent); q && !seen.has(q.id); q = pageById(q.parent)) {
    out.unshift(q)
    seen.add(q.id)
  }
  return out
}
export function toggleExpand(id: string) {
  setExpanded((prev) => {
    const s = new Set(prev)
    if (s.has(id)) s.delete(id)
    else s.add(id)
    return s
  })
}
export function expandAncestors(id: string) {
  setExpanded((prev) => {
    const s = new Set(prev)
    for (const a of ancestors(id)) s.add(a.id)
    s.add(id)
    return s
  })
}

// ---- mutations ----
export const uid = (pre: string) => pre + '-' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36)

function touch(p?: Page) {
  const t = new Date().toISOString()
  setDoc('modified', t)
  if (p) {
    const i = doc.pages.findIndex((x) => x.id === p.id)
    if (i >= 0) setDoc('pages', i, 'updated', t)
  }
}

export function createPage(parent: string | null, title = '', blocks?: Block[]): string {
  const id = uid('p')
  const now = new Date().toISOString()
  const page: Page = {
    id,
    title,
    parent,
    created: now,
    updated: now,
    blocks: blocks ?? [{ id: uid('b'), type: 'p', html: '' }],
  }
  setDoc('pages', [...doc.pages, page])
  return id
}

export function newPage(parent: string | null, title = ''): string {
  const id = createPage(parent, title)
  expandAncestors(id)
  navigate(id)
  return id
}

export function newTodoPage(parent: string | null = null): string {
  const id = createPage(parent, 'To-do list', [
    { id: uid('b'), type: 'todo', html: 'New to-do' },
    { id: uid('b'), type: 'todo', html: '' },
  ])
  expandAncestors(id)
  navigate(id)
  return id
}

export function addBlock(page: Page, block: Partial<Block>, afterId?: string): string {
  const { id: givenId, ...rest } = block as Block
  const b = { id: givenId || uid('b'), ...rest } as Block
  const idx = afterId ? page.blocks.findIndex((x) => x.id === afterId) : page.blocks.length - 1
  const blocks = [...page.blocks]
  blocks.splice(idx + 1, 0, b)
  setDoc('pages', doc.pages.findIndex((x) => x.id === page.id), 'blocks', blocks)
  touch(page)
  return b.id
}

export function deleteBlock(page: Page, blockId: string) {
  setDoc('pages', doc.pages.findIndex((x) => x.id === page.id), 'blocks', page.blocks.filter((b) => b.id !== blockId))
  touch(page)
}

export function patchBlock(page: Page, blockId: string, patch: Partial<Block>) {
  const pi = doc.pages.findIndex((x) => x.id === page.id)
  const bi = page.blocks.findIndex((b) => b.id === blockId)
  if (pi < 0 || bi < 0) return
  setDoc('pages', pi, 'blocks', bi, patch)
  touch(page)
}

export function patchPage(page: Page, patch: Partial<Page>) {
  const pi = doc.pages.findIndex((x) => x.id === page.id)
  if (pi < 0) return
  setDoc('pages', pi, patch)
  touch(page)
}

export function toggleFav(page: Page) {
  if (page.fav) patchPage(page, { fav: undefined })
  else patchPage(page, { fav: Math.max(0, ...doc.pages.map((p) => p.fav || 0)) + 1 })
}

export function deletePage(page: Page) {
  setDoc('pages', doc.pages.filter((p) => p.id !== page.id && p.parent !== page.id))
  if (pageId() === page.id) navigate(doc.home)
}

// asset:key -> data URL stored in the document (same model as legacy).
export function resolveAsset(src?: string): string | undefined {
  if (!src) return undefined
  if (src.startsWith('asset:')) return doc.assets?.[src.slice(6)]
  return src
}

export function exportDoc() {
  const blob = new Blob([JSON.stringify(doc, null, 2)], { type: 'application/json' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = (doc.title || 'offidia').replace(/[^\w-]+/g, '-').toLowerCase() + '.offidia.json'
  a.click()
  URL.revokeObjectURL(a.href)
}

export async function importDoc(file: File): Promise<boolean> {
  try {
    const d = JSON.parse(await file.text())
    if (!d || !Array.isArray(d.pages) || !d.pages.length) return false
    setDoc(reconcile(d as Doc))
    navigate(d.home || d.pages[0].id)
    return true
  } catch {
    return false
  }
}

export function resetDoc() {
  try { localStorage.removeItem(KEY) } catch { /* ignore */ }
  setDoc(reconcile(structuredClone(starter) as unknown as Doc))
  navigate(doc.home)
}
