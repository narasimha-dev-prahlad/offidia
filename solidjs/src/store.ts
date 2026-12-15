import { createEffect, createSignal } from 'solid-js'
import { createStore, reconcile } from 'solid-js/store'
import type { Block, Doc, Page } from './types'
import starter from './starter.json'
import { texToHtml } from './tex'
import { FIREBASE_CONFIG, FCM_SDK } from './firebase-config'

const KEY = 'offidia-solid:doc:v1'

function load(): Doc {
  const raw = (() => { try { return localStorage.getItem(KEY) } catch { return null } })()
  if (raw) {
    try {
      const v = validateDoc(JSON.parse(raw))
      if (v) return v
    } catch { /* fall through: preserve the only copy before seeding starter */ }
    try { localStorage.setItem(KEY + ':corrupt', raw) } catch { /* ignore */ }
  }
  return structuredClone(starter) as unknown as Doc
}

function genId(pre: string): string {
  return pre + '-' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36)
}

const INLINE_OK = new Set(['B', 'I', 'U', 'S', 'CODE', 'A', 'MARK', 'BR', 'SPAN', 'TIME'])
const RENAME: Record<string, string> = { STRONG: 'B', EM: 'I', STRIKE: 'S', DEL: 'S', INS: 'U' }
const DROP_TAGS = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'TEMPLATE', 'NOSCRIPT', 'META', 'LINK', 'TITLE', 'HEAD', 'SVG', 'MATH', 'CANVAS', 'FORM', 'INPUT', 'TEXTAREA', 'SELECT', 'BUTTON', 'VIDEO', 'AUDIO', 'SOURCE'])

export function safeHttpUrl(u?: string): string | undefined {
  if (!u) return undefined
  const v = u.trim()
  if (!v) return undefined
  if (/^(https?:|mailto:|tel:|#)/i.test(v)) return v
  if (/^[a-z][\w+.-]*:/i.test(v)) return undefined
  if (v.startsWith('/')) return v
  return undefined
}

export function safeMediaUrl(u?: string): string | undefined {
  if (!u) return undefined
  const v = u.trim()
  if (/^(https?:|blob:)/i.test(v)) return v
  if (/^data:(image\/[\w.+-]+|audio\/[\w.+-]+|video\/[\w.+-]+|(application\/(pdf|octet-stream)|text\/plain));base64,/i.test(v)) return v
  return undefined
}

function cleanInline(node: Node, inert: Document) {
  for (const child of Array.from(node.childNodes)) {
    if (child.nodeType === 3) continue
    if (child.nodeType !== 1) { child.remove(); continue }
    const el = child as Element
    const tag0 = el.tagName
    if (DROP_TAGS.has(tag0) || tag0 === 'IMG' || tag0 === 'PICTURE') { el.remove(); continue }
    cleanInline(el, inert)
    const tag = RENAME[tag0] || tag0
    if (tag === 'TIME') {
      const d = el.getAttribute('data-date') || ''
      const rm = el.getAttribute('data-remind') || ''
      const t = inert.createElement('time')
      if (/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/.test(d)) t.setAttribute('data-date', d)
      if (/^(0|\d+[mhdw])$/.test(rm)) { t.setAttribute('data-remind', rm); if (rm !== '0') t.setAttribute('class', 'remind') }
      t.append(...Array.from(el.childNodes))
      el.replaceWith(t)
      continue
    }
    const href = tag === 'A' ? safeHttpUrl(el.getAttribute('href') || undefined) : null
    const colorNames = ['gray', 'brown', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'red']
    const rawColor = tag === 'SPAN' ? el.getAttribute('data-color') : null
    const color = rawColor && colorNames.includes(rawColor.endsWith('_bg') ? rawColor.slice(0, -3) : rawColor) ? rawColor : null
    const pageLink = href && href.startsWith('#p/') && el.getAttribute('data-page') === href.slice(3) ? href.slice(3) : null
    const cmark = tag === 'SPAN' ? el.getAttribute('data-comment') : null
    const tex = tag === 'SPAN' ? el.getAttribute('data-tex') : null
    const person = tag === 'SPAN' ? el.getAttribute('data-person') : null
    if (!INLINE_OK.has(tag) || (tag === 'A' && !href) || (tag === 'SPAN' && !color && !cmark && !tex && !person)) { el.replaceWith(...Array.from(el.childNodes)); continue }
    if (tag !== 'BR' && !el.textContent && !el.querySelector('br')) { el.remove(); continue }
    const out = inert.createElement(tag)
    if (href) out.setAttribute('href', href)
    if (color) out.setAttribute('data-color', color)
    if (pageLink) out.setAttribute('data-page', pageLink)
    else if (tag === 'A' && el.getAttribute('data-page') && el.getAttribute('data-block')) {
      out.setAttribute('data-page', el.getAttribute('data-page')!)
      out.setAttribute('data-block', el.getAttribute('data-block')!)
    }
    if (cmark) { out.setAttribute('data-comment', cmark); if (el.hasAttribute('data-resolved')) out.setAttribute('data-resolved', '') }
    if (person) { out.setAttribute('data-person', person); out.setAttribute('class', 'person') }
    if (tex) { out.setAttribute('data-tex', tex.trim()); out.innerHTML = texToHtml(tex.trim()) }
    out.append(...Array.from(el.childNodes))
    el.replaceWith(out)
  }
}

export function sanitizeInline(html: unknown): string {
  const s0 = typeof html === 'string' ? html : ''
  if (!/[<&]/.test(s0)) return s0
  const inert = document.implementation.createHTMLDocument('')
  const root = inert.createElement('div')
  root.innerHTML = s0
  cleanInline(root, inert)
  const out = root.innerHTML
  return out === '<br>' ? '' : out
}

function numOrUndef(v: any): number | undefined {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN
  return Number.isFinite(n) && n > 0 ? n : undefined
}

function validateBlock(b: any): Block {
  if (!b || typeof b !== 'object') return { id: genId('b'), type: 'p', html: '' }
  const nb: Block = { ...b }
  nb.id = typeof b.id === 'string' && b.id ? b.id : genId('b')
  nb.type = typeof b.type === 'string' && b.type ? b.type : 'p'
  const ind = Math.round(numOrUndef(b.indent) ?? 0)
  if (ind > 0) nb.indent = Math.min(8, ind)
  else delete nb.indent
  const w = numOrUndef(b.width)
  if (w) nb.width = w
  else delete nb.width
  const h = numOrUndef(b.height)
  if (h) nb.height = h
  else delete nb.height
  if (typeof nb.html === 'string') nb.html = sanitizeInline(nb.html)
  if (typeof nb.caption === 'string') nb.caption = sanitizeInline(nb.caption)
  if (Array.isArray(nb.rows)) nb.rows = nb.rows.map((r: any) => Array.isArray(r) ? r.map((c: any) => sanitizeInline(c)) : [])
  return nb
}

function validateDoc(raw: any): Doc | null {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.pages) || !raw.pages.length) return null
  const seen = new Set<string>()
  const pages: Page[] = []
  for (const p of raw.pages) {
    if (!p || typeof p !== 'object') continue
    let id = typeof p.id === 'string' && p.id ? p.id : genId('p')
    if (seen.has(id)) id = genId('p')
    seen.add(id)
    const blocks = Array.isArray(p.blocks) ? p.blocks.map(validateBlock) : []
    const comments = Array.isArray(p.comments)
      ? p.comments.map((th: any) => th && typeof th === 'object' ? { ...th, items: Array.isArray(th.items) ? th.items.map((it: any) => it && typeof it === 'object' ? { ...it, text: sanitizeInline(it.text) } : it) : [] } : th)
      : p.comments
    pages.push({ ...p, id, title: typeof p.title === 'string' ? p.title : '', icon: typeof p.icon === 'string' ? p.icon : undefined, blocks, comments })
  }
  if (!pages.length) return null
  const home = pages.some((p) => p.id === raw.home) ? raw.home : pages[0].id
  return {
    ...raw,
    format: typeof raw.format === 'string' ? raw.format : 'offidia/notes',
    version: typeof raw.version === 'number' ? raw.version : 1,
    docId: typeof raw.docId === 'string' && raw.docId ? raw.docId : genId('doc'),
    title: typeof raw.title === 'string' && raw.title ? raw.title : 'Untitled',
    home,
    pages,
  }
}

export const [doc, setDoc] = createStore<Doc>(load())
export const [saveOk, setSaveOk] = createSignal(true)
export const BACKUP_KEY = 'offidia-solid:backup:v1'
export function backupCurrentDoc() {
  try { localStorage.setItem(BACKUP_KEY, JSON.stringify(doc)) } catch { /* quota */ }
}

// Debounced persistence: every store change lands in localStorage shortly after.
let saveTimer: number | undefined
createEffect(() => {
  const snapshot = JSON.stringify(doc)
  clearTimeout(saveTimer)
  saveTimer = window.setTimeout(() => {
    try { localStorage.setItem(KEY, snapshot); setSaveOk(true) } catch { setSaveOk(false) }
    tryAutoHistory()
    scheduleSyncPush()
  }, 300)
})
window.addEventListener('beforeunload', () => {
  clearTimeout(saveTimer)
  try { localStorage.setItem(KEY, JSON.stringify(doc)); setSaveOk(true) } catch { setSaveOk(false) }
})

// ---- navigation / mode state ----
const dec = (s: string): string => { try { return decodeURIComponent(s) } catch { return s } }
const fromHash = (): string | null => {
  const m = location.hash.match(/^#p\/([^/]+)/)
  return m ? dec(m[1]) : null
}
const blockFromHash = (): string | null => {
  const m = location.hash.match(/^#p\/[^/]+\/([^/]+)/)
  return m ? dec(m[1]) : null
}
export const [pageId, setPageId] = createSignal<string>(fromHash() || doc.home)
export const [editing, setEditing] = createSignal(false)
export const [expanded, setExpanded] = createSignal<Set<string>>(new Set([doc.home]))

export function navigate(id: string, blockId?: string) {
  setPageId(id)
  const hash = '#p/' + encodeURIComponent(id) + (blockId ? '/' + encodeURIComponent(blockId) : '')
  if (location.hash !== hash) location.hash = hash
  if (blockId) requestAnimationFrame(() => document.getElementById('blk-' + blockId)?.scrollIntoView({ block: 'center' }))
  else requestAnimationFrame(() => document.querySelector('.scroller')?.scrollTo({ top: 0 }))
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
  pushUndo()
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
  const pi = doc.pages.findIndex((x) => x.id === page.id)
  if (pi < 0) return ''
  const { id: givenId, ...rest } = block as Block
  const b = { id: givenId || uid('b'), ...rest } as Block
  const idx = afterId ? page.blocks.findIndex((x) => x.id === afterId) : page.blocks.length - 1
  const blocks = [...page.blocks]
  blocks.splice(idx < 0 ? blocks.length : idx + 1, 0, b)
  pushUndo()
  setDoc('pages', pi, 'blocks', blocks)
  touch(page)
  return b.id
}

export function deleteBlock(page: Page, blockId: string) {
  const pi = doc.pages.findIndex((x) => x.id === page.id)
  if (pi < 0) return
  pushUndo()
  setDoc('pages', pi, 'blocks', page.blocks.filter((b) => b.id !== blockId))
  touch(page)
}

export function patchBlock(page: Page, blockId: string, patch: Partial<Block>) {
  const pi = doc.pages.findIndex((x) => x.id === page.id)
  const bi = page.blocks.findIndex((b) => b.id === blockId)
  if (pi < 0 || bi < 0) return
  pushUndo()
  setDoc('pages', pi, 'blocks', bi, patch)
  touch(page)
}

export function patchPage(page: Page, patch: Partial<Page>) {
  const pi = doc.pages.findIndex((x) => x.id === page.id)
  if (pi < 0) return
  pushUndo()
  setDoc('pages', pi, patch)
  touch(page)
}

export function toggleFav(page: Page) {
  if (page.fav) patchPage(page, { fav: undefined })
  else patchPage(page, { fav: Math.max(0, ...doc.pages.map((p) => p.fav || 0)) + 1 })
}

export function deletePage(page: Page) {
  const kill = new Set<string>([page.id])
  const addDesc = (id: string) => {
    for (const p of doc.pages) {
      if (p.parent === id && !kill.has(p.id)) {
        kill.add(p.id)
        addDesc(p.id)
      }
    }
  }
  addDesc(page.id)
  const remaining = doc.pages.filter((p) => !kill.has(p.id))
  if (!remaining.length) return // never delete the last page
  pushUndo()
  const newHome = kill.has(doc.home) ? remaining[0].id : doc.home
  setDoc('pages', remaining)
  if (newHome !== doc.home) setDoc('home', newHome)
  if (kill.has(pageId())) navigate(newHome)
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
    const v = validateDoc(JSON.parse(await file.text()))
    if (!v) return false
    backupCurrentDoc()
    setDoc(reconcile(v))
    navigate(v.home)
    return true
  } catch {
    return false
  }
}

export function resetDoc() {
  backupCurrentDoc()
  try { localStorage.removeItem(KEY) } catch { /* ignore */ }
  setDoc(reconcile(structuredClone(starter) as unknown as Doc))
  navigate(doc.home)
}

// ---- Phase 2: undo/redo, block moves, row props, trash/templates/history, reminders, text import/export ----

export interface ReminderItem {
  kind: 'page' | 'todo' | 'date'
  pageId: string
  blockId?: string
  title: string
  date: string
  rm?: string
}

type UndoSnap = string
const [undoStack, setUndoStack] = createSignal<UndoSnap[]>([])
const [redoStack, setRedoStack] = createSignal<UndoSnap[]>([])
export const canUndo = () => undoStack().length > 0
export const canRedo = () => redoStack().length > 0

const deepClone = <T,>(v: T): T => JSON.parse(JSON.stringify(v))

export const lastCaret: { key: string; offset: number; end?: number } = { key: '', offset: 0 }
const snapDoc = (): UndoSnap => JSON.stringify({ pages: doc.pages, title: doc.title, icon: doc.icon, home: doc.home, caret: lastCaret.key ? { ...lastCaret } : undefined })

export function pushUndo() {
  setUndoStack((s) => [...s.slice(-99), snapDoc()])
  setRedoStack([])
}

function restoreCaret(key: string, offset: number, end?: number) {
  const el = (key === '__title__'
    ? document.querySelector('.page-title')
    : document.querySelector(`[data-edit="${key}"]`)) as HTMLElement | null
  if (!el) return
  el.focus()
  const sel = window.getSelection()
  if (!sel) return
  const posAt = (target: number): { node: Node; off: number } | null => {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    let remaining = target
    let node: Node | null
    while ((node = walker.nextNode())) {
      const len = node.textContent?.length || 0
      if (remaining <= len) return { node, off: remaining }
      remaining -= len
    }
    return null
  }
  const startPos = posAt(offset)
  const r = document.createRange()
  if (!startPos) {
    r.selectNodeContents(el)
    r.collapse(false)
  } else {
    r.setStart(startPos.node, startPos.off)
    if (end != null && end > offset) {
      const endPos = posAt(end)
      if (endPos) r.setEnd(endPos.node, endPos.off)
      else r.collapse(false)
    } else {
      r.collapse(true)
    }
  }
  sel.removeAllRanges()
  sel.addRange(r)
}

function applySnap(s: UndoSnap) {
  const d = JSON.parse(s)
  setDoc('pages', d.pages)
  setDoc('title', d.title)
  setDoc('icon', d.icon)
  setDoc('home', d.home)
  if (d.caret?.key) requestAnimationFrame(() => restoreCaret(d.caret.key, d.caret.offset || 0, d.caret.end))
}

export function undo() {
  const s = undoStack()
  if (!s.length) return
  setRedoStack((r) => [...r, snapDoc()])
  setUndoStack(s.slice(0, -1))
  applySnap(s[s.length - 1])
}

export function redo() {
  const s = redoStack()
  if (!s.length) return
  setUndoStack((u) => [...u, snapDoc()])
  setRedoStack(s.slice(0, -1))
  applySnap(s[s.length - 1])
}

export function moveBlock(page: Page, fromId: string, toId: string, after: boolean) {
  const pi = doc.pages.findIndex((x) => x.id === page.id)
  if (pi < 0 || fromId === toId) return
  const blocks = [...page.blocks]
  const fi = blocks.findIndex((b) => b.id === fromId)
  if (fi < 0) return
  const [moved] = blocks.splice(fi, 1)
  let ti = blocks.findIndex((b) => b.id === toId)
  if (ti < 0) return
  if (after) ti++
  blocks.splice(ti, 0, moved)
  pushUndo()
  setDoc('pages', pi, 'blocks', blocks)
  touch(page)
}

export function patchRowProp(rowId: string, propId: string, value: any, _depth = 0) {
  const pi = doc.pages.findIndex((p) => p.id === rowId)
  if (pi < 0) return
  if (_depth === 0) pushUndo()
  const row = doc.pages[pi]
  const oldVal = row.props?.[propId]
  setDoc('pages', pi, 'props', { ...(row.props ?? {}), [propId]: value })
  touch(row)
  if (_depth === 0) shiftDependents(rowId, propId, oldVal, value)
  runAutomations(rowId, 'edit', propId, value, _depth)
}

function parseDateRange(v: any): { start: string; end: string } | null {
  if (typeof v !== 'string') return null
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(v)
  if (!m) return null
  const parts = v.split('/')
  return { start: parts[0].trim(), end: (parts[1] || parts[0]).trim() }
}
function addDays(iso: string, days: number): string {
  const d = new Date(iso + 'T00:00:00')
  d.setDate(d.getDate() + days)
  return d.toISOString().slice(0, 10)
}
function addBusinessDays(iso: string, delta: number, skipWeekends: boolean): string {
  if (!skipWeekends || delta === 0) return addDays(iso, delta)
  let d = new Date(iso + 'T00:00:00')
  const step = delta > 0 ? 1 : -1
  let remaining = Math.abs(delta)
  while (remaining > 0) {
    d.setDate(d.getDate() + step)
    const day = d.getDay()
    if (day !== 0 && day !== 6) remaining--
  }
  return d.toISOString().slice(0, 10)
}
function shiftDependents(rowId: string, propId: string, oldVal: any, newVal: any) {
  const row = pageById(rowId)
  if (!row || !row.parent) return
  const db = pageById(row.parent)
  const deps: any = (db?.db as any)?.deps
  const dateProp = db?.db?.props?.find((pr) => pr.id === propId)
  if (!deps || !dateProp || dateProp.type !== 'date') return
  const o = parseDateRange(oldVal)
  const n = parseDateRange(newVal)
  if (!o || !n) return
  const delta = Math.round((Date.parse(n.start) - Date.parse(o.start)) / 86400000)
  if (!delta) return
  const skipW = deps.weekends === false
  for (const succ of childPages(db!.id)) {
    if (succ.id === rowId) continue
    const blockedBy: any[] = Array.isArray(succ.props?.[deps.blockedBy]) ? succ.props![deps.blockedBy] : []
    const rowBlocking: any[] = Array.isArray(row.props?.[deps.blocking]) ? row.props![deps.blocking] : []
    if (!blockedBy.includes(rowId) && !rowBlocking.includes(succ.id)) continue
    const cur = parseDateRange(succ.props?.[propId])
    if (!cur) continue
    const dur = Math.round((Date.parse(cur.end) - Date.parse(cur.start)) / 86400000)
    const ns = addBusinessDays(cur.start, delta, skipW)
    const ne = addDays(ns, dur)
    patchRowProp(succ.id, propId, dur === 0 ? ns : `${ns}/${ne}`, 99)
  }
}

function runAutomations(rowId: string, trigger: 'edit' | 'add', propId?: string, newVal?: any, depth = 0) {
  if (depth > 3) return
  const row = pageById(rowId)
  if (!row || !row.parent) return
  const db = pageById(row.parent)
  const autos: any[] = (db?.db as any)?.automations ?? []
  for (const au of autos) {
    const trg = au?.trigger
    if (!trg || !Array.isArray(au.actions)) continue
    const hit = (trg.type === 'add' && trigger === 'add') || (trg.type === 'edit' && trigger === 'edit' && trg.prop === propId && String(newVal) === String(trg.to))
    if (!hit) continue
    for (const a of au.actions) {
      if (a?.prop) patchRowProp(rowId, a.prop, a.value, 99)
    }
  }
}

export function applyAddAutomations(rowId: string) {
  runAutomations(rowId, 'add', undefined, undefined, 0)
}

export function patchDbProps(dbPageId: string, props: any[]) {
  const pi = doc.pages.findIndex((p) => p.id === dbPageId)
  if (pi < 0) return
  pushUndo()
  const pg = doc.pages[pi]
  setDoc('pages', pi, 'db', { ...(pg.db as any), props })
  touch(pg)
}

function descendantIds(rootId: string): Set<string> {
  const kill = new Set<string>([rootId])
  const walk = (id: string) => {
    for (const p of doc.pages) {
      if (p.parent === id && !kill.has(p.id)) {
        kill.add(p.id)
        walk(p.id)
      }
    }
  }
  walk(rootId)
  return kill
}

export function trashPage(page: Page) {
  const kill = descendantIds(page.id)
  const remaining = doc.pages.filter((p) => !kill.has(p.id))
  if (!remaining.length) return
  pushUndo()
  const bundle = {
    id: uid('trash'),
    at: new Date().toISOString(),
    root: page.id,
    from: page.parent ?? null,
    pos: 0,
    pages: deepClone(doc.pages.filter((p) => kill.has(p.id))) as Page[],
  }
  const newHome = kill.has(doc.home) ? remaining[0].id : doc.home
  setDoc('pages', remaining)
  setDoc('trash', [...(doc.trash ?? []), bundle])
  if (newHome !== doc.home) setDoc('home', newHome)
  if (kill.has(pageId())) navigate(newHome)
}

export function restoreTrash(bundleId: string) {
  const bundle = (doc.trash ?? []).find((t: any) => t.id === bundleId)
  if (!bundle) return
  pushUndo()
  const existing = new Set(doc.pages.map((p) => p.id))
  const add = (bundle.pages as Page[]).filter((p: Page) => !existing.has(p.id))
  setDoc('pages', [...doc.pages, ...add])
  setDoc('trash', (doc.trash ?? []).filter((t: any) => t.id !== bundleId))
}

export function deleteTrashForever(bundleId: string) {
  pushUndo()
  setDoc('trash', (doc.trash ?? []).filter((t: any) => t.id !== bundleId))
}

export function applyTemplate(templateId: string): string | null {
  const tpl = (doc.templates ?? []).find((t: any) => t.id === templateId)
  if (!tpl || !Array.isArray(tpl.pages) || !tpl.pages.length) return null
  pushUndo()
  const idmap = new Map<string, string>()
  const clones: Page[] = (tpl.pages as Page[]).map((p) => {
    const nid = uid('p')
    idmap.set(p.id, nid)
    return { ...deepClone(p), id: nid }
  })
  for (const c of clones) {
    c.parent = c.parent && idmap.has(c.parent) ? idmap.get(c.parent)! : null
    for (const b of c.blocks ?? []) {
      if (b.page && idmap.has(b.page)) b.page = idmap.get(b.page)!
      if ((b as any).db && idmap.has((b as any).db)) (b as any).db = idmap.get((b as any).db)!
    }
    if (c.props) {
      for (const k of Object.keys(c.props)) {
        const v = c.props[k]
        if (Array.isArray(v)) c.props[k] = v.map((x: any) => (typeof x === 'string' && idmap.has(x) ? idmap.get(x) : x))
      }
    }
  }
  setDoc('pages', [...doc.pages, ...clones])
  const rootNew = idmap.get(tpl.root) || clones[0]?.id
  if (rootNew) {
    expandAncestors(rootNew)
    navigate(rootNew)
  }
  return rootNew ?? null
}

export function saveHistory(page: Page, kind: 'manual' | 'auto' = 'manual') {
  const entry = {
    id: uid('h'),
    page: page.id,
    at: new Date().toISOString(),
    kind,
    title: page.title || '',
    icon: page.icon,
    blocks: deepClone(page.blocks),
    props: page.props ? deepClone(page.props) : undefined,
  }
  setDoc('history', [...(doc.history ?? []).slice(-49), entry])
}

export function restoreHistory(entryId: string) {
  const e = (doc.history ?? []).find((h: any) => h.id === entryId)
  if (!e) return
  const pg = pageById(e.page)
  if (!pg) return
  pushUndo()
  setDoc('pages', doc.pages.findIndex((p) => p.id === pg.id), {
    title: e.title ?? pg.title,
    icon: e.icon ?? pg.icon,
    blocks: deepClone(e.blocks ?? []),
    props: e.props ? deepClone(e.props) : pg.props,
  })
  touch(pg)
}

export function collectReminders(): ReminderItem[] {
  const out: ReminderItem[] = []
  for (const p of doc.pages) {
    if (p.remind?.date) out.push({ kind: 'page', pageId: p.id, title: p.title || 'Untitled', date: p.remind.date, rm: p.remind.rm })
    for (const b of p.blocks ?? []) {
      if (b.type === 'todo' && b.remind?.date && !b.checked) {
        out.push({ kind: 'todo', pageId: p.id, blockId: b.id, title: (b.html || 'To-do').replace(/<[^>]*>/g, '').trim() || 'To-do', date: b.remind.date, rm: b.remind.rm })
      }
      const html = b.html || ''
      for (const m of html.matchAll(/<time[^>]*data-date="([^"]+)"([^>]*)>/gi)) {
        const rm = /data-remind="([^"]*)"/.exec(m[2])?.[1]
        const label = html.slice(m.index, m.index + 200).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60)
        out.push({ kind: 'date', pageId: p.id, blockId: b.id, title: label || 'Date', date: m[1], rm })
      }
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date))
}

// ---- Markdown export / text+html import ----
function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}
function mdInline(html: string): string {
  const s = html
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<b>(.*?)<\/b>/gi, '**$1**')
    .replace(/<strong>(.*?)<\/strong>/gi, '**$1**')
    .replace(/<i>(.*?)<\/i>/gi, '*$1*')
    .replace(/<code>(.*?)<\/code>/gi, '`$1`')
    .replace(/<a href="([^"]*)"[^>]*>(.*?)<\/a>/gi, '[$2]($1)')
    .replace(/<[^>]*>/g, '')
  return s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').trim()
}
function htmlOf(b: Block): string {
  return mdInline(b.html ?? '')
}

export function exportMarkdown() {
  const lines: string[] = []
  let num = 0
  for (const p of doc.pages) {
    lines.push(`# ${p.title || 'Untitled'}`, '')
    for (const b of p.blocks ?? []) {
      if (b.type !== 'number') num = 0
      switch (b.type) {
        case 'h1': lines.push(`# ${htmlOf(b)}`, ''); break
        case 'h2': lines.push(`## ${htmlOf(b)}`, ''); break
        case 'h3': lines.push(`### ${htmlOf(b)}`, ''); break
        case 'bullet': lines.push(`${'  '.repeat(b.indent || 0)}- ${htmlOf(b)}`); break
        case 'number': lines.push(`${'  '.repeat(b.indent || 0)}${++num}. ${htmlOf(b)}`); break
        case 'todo': lines.push(`${'  '.repeat(b.indent || 0)}- [${b.checked ? 'x' : ' '}] ${htmlOf(b)}`); break
        case 'quote':
        case 'callout': lines.push(`> ${htmlOf(b)}`, ''); break
        case 'divider': lines.push('---', ''); break
        case 'code': lines.push('```' + (b.lang || ''), b.text ?? '', '```', ''); break
        case 'table': {
          for (const [i, row] of (b.rows ?? []).entries()) {
            lines.push('| ' + row.map((c) => mdInline(c).replace(/\|/g, '\\|')).join(' | ') + ' |')
            if (i === 0 && b.hrow) lines.push('| ' + row.map(() => '---').join(' | ') + ' |')
          }
          lines.push('')
          break
        }
        case 'page': lines.push(`- [${pageById(b.page)?.title || 'Untitled'}](#p/${b.page})`); break
        case 'image': lines.push(`![${b.caption || ''}](${b.src || ''})`, ''); break
        case 'bookmark': lines.push(`- [${b.title || b.url}](${b.url || ''})`); break
        case 'equation': lines.push('$$', b.tex || '', '$$', ''); break
        case 'database': lines.push(`> Database: ${pageById(b.db)?.title || b.db}`, ''); break
        default:
          if (b.html) lines.push(htmlOf(b), '')
          break
      }
    }
    lines.push('', '---', '')
  }
  const blob = new Blob([lines.join('\n')], { type: 'text/markdown' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = (doc.title || 'offidia').replace(/[^\w-]+/g, '-').toLowerCase() + '.md'
  a.click()
  URL.revokeObjectURL(a.href)
}

function normKey(s: string): string {
  let t = s.trim()
  try { t = decodeURIComponent(t) } catch { /* keep raw */ }
  return t.replace(/^\.\//, '').split('#')[0].toLowerCase()
}

function inlineToHtml(s: string, linkMap?: Map<string, string>, assetMap?: Map<string, string>): string {
  let h = esc(s)
  h = h.replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<i>$2</i>').replace(/`([^`]+)`/g, '<code>$1</code>')
  const keyOf = (target: string) => normKey(target)
  h = h.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (_m, alt, target) => {
    const key = assetMap?.get(keyOf(target)) || assetMap?.get((keyOf(target).split('/').pop() || ''))
    const safeAlt = String(alt).replace(/"/g, '&quot;')
    if (key) return `<img src="asset:${key}" alt="${safeAlt}">`
    const safe = safeHttpUrl(target) || '#'
    return `<a href="${safe}">${alt}</a>`
  })
  h = h.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_m, t, u) => {
    const base = (keyOf(u).split('/').pop() || '')
    const mapped = linkMap?.get(keyOf(u)) || linkMap?.get(base) || linkMap?.get(base.replace(/\.(md|markdown)$/, '')) || linkMap?.get(base.replace(/\.(md|markdown)$/, '').replace(/\s+/g, '-'))
    if (mapped) return `<a href="#p/${mapped}">${t}</a>`
    const safe = /^(https?:|mailto:|#)/i.test(u) ? u : '#'
    return `<a href="${safe}">${t}</a>`
  })
  return h
}

export async function importTextDoc(file: File, ctx?: { linkMap?: Map<string, string>; assetMap?: Map<string, string>; pageId?: string }): Promise<boolean> {
  try {
    const raw = await file.text()
    const name = file.name.replace(/\.[^.]+$/, '') || 'Imported'
    let title = name
    const blocks: Block[] = []
    const push = (type: string, extra: Partial<Block> = {}) => blocks.push({ id: uid('b'), type, ...extra } as Block)
    if (/\.html?$/i.test(file.name)) {
      const t = /<title[^>]*>(.*?)<\/title>/i.exec(raw)?.[1]
      if (t) title = t.replace(/<[^>]*>/g, '').trim() || title
      const body = raw
        .replace(/<script[\s\S]*?<\/script>/gi, '')
        .replace(/<style[\s\S]*?<\/style>/gi, '')
        .replace(/<\/(p|div|li|h[1-6]|tr)>/gi, '\n')
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<[^>]*>/g, '')
      for (const line of body.split('\n')) {
        const s2 = line.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').trim()
        if (s2) push('p', { html: esc(s2) })
      }
    } else {
      let inCode = false
      let codeLang = ''
      let codeBuf: string[] = []
      const flushCode = () => { if (codeBuf.length || inCode) push('code', { text: codeBuf.join('\n'), lang: codeLang || undefined }); codeBuf = []; inCode = false }
      for (const line of raw.split(/\r?\n/)) {
        const fence = /^```(\w*)\s*$/.exec(line)
        if (fence) {
          if (inCode) flushCode()
          else { inCode = true; codeLang = fence[1] }
          continue
        }
        if (inCode) { codeBuf.push(line); continue }
        const trimmed = line.trim()
        const imgLine = /^!\[([^\]]*)\]\(([^)]+)\)\s*$/.exec(trimmed)
        if (imgLine) {
          const target = imgLine[2].trim()
          const key = ctx?.assetMap?.get(normKey(target)) || ctx?.assetMap?.get(normKey(target).split('/').pop() || '')
          if (key) push('image', { src: 'asset:' + key, caption: imgLine[1] || undefined })
          else if (safeHttpUrl(target)) push('image', { src: target, caption: imgLine[1] || undefined })
          else push('p', { html: inlineToHtml(trimmed, ctx?.linkMap, ctx?.assetMap) })
          continue
        }
        const h = /^(#{1,3})\s+(.*)$/.exec(trimmed)
        if (h) {
          const lvl = trimmed.startsWith('###') ? 3 : trimmed.startsWith('##') ? 2 : 1
          if (!title || title === name) title = h[2].trim() || title
          push('h' + lvl, { html: inlineToHtml(h[2], ctx?.linkMap, ctx?.assetMap) })
          continue
        }
        if (/^\s*---+\s*$/.test(line)) { push('divider'); continue }
        const todo = /^(\s*)- \[( |x|X)\]\s+(.*)$/.exec(line)
        if (todo) { push('todo', { html: inlineToHtml(todo[3], ctx?.linkMap, ctx?.assetMap), checked: todo[2].toLowerCase() === 'x' }); continue }
        const bullet = /^(\s*)- +(.*)$/.exec(line)
        if (bullet) { push('bullet', { html: inlineToHtml(bullet[2], ctx?.linkMap, ctx?.assetMap) }); continue }
        const numM = /^\s*\d+\.\s+(.*)$/.exec(line)
        if (numM) { push('number', { html: inlineToHtml(numM[1], ctx?.linkMap, ctx?.assetMap) }); continue }
        const quote = /^>\s?(.*)$/.exec(line)
        if (quote) { push('quote', { html: inlineToHtml(quote[1], ctx?.linkMap, ctx?.assetMap) }); continue }
        if (line.trim()) push('p', { html: inlineToHtml(line.trim(), ctx?.linkMap, ctx?.assetMap) })
      }
      if (inCode) flushCode()
    }
    if (!blocks.length) blocks.push({ id: uid('b'), type: 'p', html: '' })
    pushUndo()
    let id: string
    if (ctx?.pageId) {
      id = ctx.pageId
      const now = new Date().toISOString()
      setDoc('pages', [...doc.pages, { id, title, parent: null, created: now, updated: now, blocks }])
    } else {
      id = createPage(null, title, blocks)
    }
    expandAncestors(id)
    navigate(id)
    return true
  } catch {
    return false
  }
}

export function saveAsTemplate(page: Page) {
  const ids = descendantIds(page.id)
  const pages = deepClone(doc.pages.filter((p) => ids.has(p.id))) as Page[]
  const tpl = {
    id: uid('tpl'),
    name: page.title || 'Untitled template',
    icon: page.icon,
    created: new Date().toISOString(),
    root: page.id,
    pages,
  }
  pushUndo()
  setDoc('templates', [...(doc.templates ?? []), tpl])
}

export function newDatabasePage(parent: string | null = null): string {
  const id = createPage(parent, 'Untitled database', [])
  const pi = doc.pages.findIndex((p) => p.id === id)
  if (pi >= 0) {
    setDoc('pages', pi, 'db', {
      props: [{ id: 'title', name: 'Name', type: 'title' }],
      views: [{ id: uid('v'), name: 'Table', type: 'table', sorts: [], filters: [], hidden: [], widths: {} }],
    })
  }
  expandAncestors(id)
  navigate(id)
  return id
}

// ---- Auto history + simplified whole-document sync + HTML/CSV export + row templates ----

let autoHistBusy = false
function tryAutoHistory() {
  if (autoHistBusy) return
  try {
    const pg = curPage()
    if (!pg) return
    const t = Date.now()
    let map: Record<string, number> = {}
    try { map = JSON.parse(localStorage.getItem('offidia-solid:autohist') || '{}') } catch { /* ignore */ }
    if (t - (map[pg.id] || 0) < 15 * 60000) return
    map[pg.id] = t
    try { localStorage.setItem('offidia-solid:autohist', JSON.stringify(map)) } catch { /* ignore */ }
    autoHistBusy = true
    saveHistory(pg, 'auto')
    autoHistBusy = false
  } catch { autoHistBusy = false }
}

export interface SyncSettings {
  base: string
  token: string
  enabled: boolean
}

function loadSyncSettings(): SyncSettings {
  try {
    const v = JSON.parse(localStorage.getItem('offidia-solid:sync') || '')
    if (v && typeof v === 'object') return { base: String(v.base || ''), token: String(v.token || ''), enabled: Boolean(v.enabled) }
  } catch { /* ignore */ }
  return { base: '', token: '', enabled: false }
}

export const [syncSettings, setSyncSettings] = createSignal<SyncSettings>(loadSyncSettings())
export const [syncBusy, setSyncBusy] = createSignal(false)

export function saveSyncSettings(s: SyncSettings) {
  setSyncSettings(s)
  try { localStorage.setItem('offidia-solid:sync', JSON.stringify(s)) } catch { /* ignore */ }
  startPolling()
}

let fbAppPromise: any = null
let fbAuthMod: any = null

async function fbApp() {
  if (!fbAppPromise) {
    fbAppPromise = (async () => {
      const appMod = await import(FCM_SDK + '/firebase-app.js')
      return appMod.initializeApp(FIREBASE_CONFIG)
    })().catch((e) => { fbAppPromise = null; throw e })
  }
  return fbAppPromise
}

async function fbModules() {
  if (fbAuthMod) return fbAuthMod
  const app = await fbApp()
  const authMod = await import(FCM_SDK + '/firebase-auth.js')
  fbAuthMod = { auth: authMod.getAuth(app), ...authMod }
  return fbAuthMod
}

export async function firebaseIdToken(force = false): Promise<string | null> {
  try {
    const m = await fbModules()
    const u = m.auth.currentUser
    return u ? await u.getIdToken(force) : null
  } catch {
    return null
  }
}

export async function firebaseEmail(): Promise<string> {
  try {
    const m = await fbModules()
    return m.auth.currentUser?.email || ''
  } catch {
    return ''
  }
}

export async function firebaseRedirectResult(): Promise<string> {
  try {
    const m = await fbModules()
    const res = await m.getRedirectResult(m.auth)
    if (res?.user) {
      const tok = await res.user.getIdToken()
      saveSyncSettings({ ...syncSettings(), token: tok })
      return res.user.email || ''
    }
  } catch { /* no redirect sign-in pending */ }
  return ''
}

export async function firebaseSignIn(): Promise<string> {
  const m = await fbModules()
  const provider = new m.GoogleAuthProvider()
  provider.setCustomParameters({ prompt: 'select_account' })
  try {
    const cred = await m.signInWithPopup(m.auth, provider)
    const tok = await cred.user.getIdToken()
    saveSyncSettings({ ...syncSettings(), token: tok })
    return cred.user.email || ''
  } catch (e: any) {
    const code = e?.code || ''
    if (['auth/popup-blocked', 'auth/internal-error', 'auth/operation-not-supported-in-this-environment'].includes(code)) {
      await m.signInWithRedirect(m.auth, provider)
      await new Promise(() => { /* navigating to Google */ })
    }
    throw e
  }
}

export async function firebaseSignOut() {
  try {
    const m = await fbModules()
    await m.signOut(m.auth)
  } catch { /* ignore */ }
  saveSyncSettings({ ...syncSettings(), token: '' })
}

export async function firebaseEnablePush(): Promise<string | null> {
  if (!('serviceWorker' in navigator) || !('Notification' in window)) return null
  if ((await Notification.requestPermission()) !== 'granted') return null
  const app = await fbApp()
  const msgMod = await import(FCM_SDK + '/firebase-messaging.js')
  const messaging = msgMod.getMessaging(app)
  const registration = await navigator.serviceWorker.register('/firebase-messaging-sw.js')
  msgMod.onMessage(messaging, (payload: any) => {
    const n = payload?.notification || {}
    registration.showNotification(n.title || 'Offidia', { body: n.body || '', data: payload?.data || {} }).catch(() => {})
  })
  const token = await msgMod.getToken(messaging, { vapidKey: FIREBASE_CONFIG.vapidKey, serviceWorkerRegistration: registration })
  if (token) {
    try { localStorage.setItem('offidia-solid:fcm-token', token) } catch { /* ignore */ }
  }
  return token || null
}

async function syncFetch(path: string, opt: any = {}): Promise<Response> {
  const doFetch = async () => {
    const { base, token } = syncSettings()
    const headers: Record<string, string> = { ...(opt.headers || {}) }
    if (token) headers.Authorization = 'Bearer ' + token
    return fetch(base.replace(/\/$/, '') + path, { ...opt, headers })
  }
  let res = await doFetch()
  if (res.status === 401 || res.status === 403) {
    const fresh = await firebaseIdToken(true).catch(() => null)
    if (fresh && fresh !== syncSettings().token) {
      saveSyncSettings({ ...syncSettings(), token: fresh })
      res = await doFetch()
    }
  }
  return res
}

async function syncFetchText(path: string): Promise<string> {
  const res = await syncFetch(path)
  if (!res.ok) throw new Error('Server ' + res.status)
  return res.text()
}

async function syncFetchJson(path: string, opt: any = {}): Promise<any> {
  const txt = await syncFetchText(path)
  return txt ? JSON.parse(txt) : {}
}

let syncPushTimer: number | undefined
function scheduleSyncPush() {
  if (!syncSettings().enabled) return
  clearTimeout(syncPushTimer)
  syncPushTimer = window.setTimeout(() => { void syncPush() }, 5000)
}

interface SyncBase {
  docRev: number
  pageRev: Record<string, number>
  manifest: Record<string, string>
  pageHash: Record<string, string>
  metaHash: string
}

const baseKey = (docId: string) => 'offidia-solid:sync-base:' + docId

function loadBase(docId: string): SyncBase | null {
  try {
    const v = JSON.parse(localStorage.getItem(baseKey(docId)) || 'null')
    if (v && typeof v === 'object') return { docRev: v.docRev || 0, pageRev: v.pageRev || {}, manifest: v.manifest || {}, pageHash: v.pageHash || {}, metaHash: v.metaHash || '' }
  } catch { /* ignore */ }
  return null
}

function saveBase(docId: string, b: SyncBase) {
  try { localStorage.setItem(baseKey(docId), JSON.stringify(b)) } catch { /* ignore */ }
}

const pageHashOf = (page: any) => JSON.stringify(page)

function stripSynced(d: any): any {
  const keep = new Map<string, any>()
  for (const pg of d.pages || []) for (const b of pg.blocks || []) {
    if (b.type === 'synced' && b.sync && (!keep.has(b.sync) || (b.orig && !keep.get(b.sync).orig))) keep.set(b.sync, b)
  }
  if (!keep.size) return d
  return {
    ...d,
    pages: (d.pages || []).map((pg: any) => {
      if (!(pg.blocks || []).some((b: any) => b.type === 'synced' && keep.get(b.sync) !== b)) return pg
      const out: any[] = []
      let skip = -1
      for (const b of pg.blocks) {
        const ind = b.indent || 0
        if (skip >= 0) { if (ind > skip) continue; skip = -1 }
        out.push(b)
        if (b.type === 'synced' && keep.get(b.sync) !== b) skip = ind
      }
      return { ...pg, blocks: out }
    }),
  }
}

function collectPages(d: any): { page: any; state: string; trashId: string | null }[] {
  const stripped = stripSynced(d)
  const out: { page: any; state: string; trashId: string | null }[] = []
  for (const pg of stripped.pages || []) out.push({ page: pg, state: 'live', trashId: null })
  for (const e of d.trash || []) for (const pg of e.pages || []) out.push({ page: pg, state: 'trash', trashId: e.id })
  for (const e of d.templates || []) for (const pg of e.pages || []) out.push({ page: pg, state: 'template', trashId: e.id })
  return out
}

function metaOf(d: any, manifest: Record<string, string>) {
  return {
    title: d.title, icon: d.icon, home: d.home, modified: d.modified,
    trashDays: d.trashDays, people: d.people, emojis: d.emojis,
    trashEntries: (d.trash || []).map(({ pages: _p, ...e }: any) => e),
    templatesEntries: (d.templates || []).map(({ pages: _p, ...e }: any) => e),
    assetsManifest: manifest,
  }
}

const metaHashOf = (d: any, manifest: Record<string, string>) => JSON.stringify(metaOf(d, manifest))

async function sha256Hex(buf: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', buf)
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('')
}

async function ensureAssets(base: SyncBase) {
  const assets: Record<string, string> = (doc as any).assets || {}
  const keys = Object.keys(assets).filter((k) => !(k in base.manifest) && typeof assets[k] === 'string' && assets[k].startsWith('data:'))
  if (!keys.length) return
  const jobs: { key: string; hash: string; buf: ArrayBuffer; mime: string }[] = []
  for (const key of keys) {
    const dataUrl = assets[key]
    const comma = dataUrl.indexOf(',')
    if (comma < 0) continue
    const mime = dataUrl.slice(5, comma).split(';')[0] || 'application/octet-stream'
    try {
      const buf = await (await fetch(dataUrl)).arrayBuffer()
      const hash = await sha256Hex(buf)
      base.manifest[key] = hash
      jobs.push({ key, hash, buf, mime })
    } catch { /* skip unreadable asset */ }
  }
  if (!jobs.length) return
  let missing = new Set(jobs.map((j) => j.hash))
  try {
    const res = await syncFetch('/api/assets/check', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ hashes: jobs.map((j) => j.hash) }) })
    if (res.ok) {
      const chk = await res.json()
      missing = new Set<string>((chk.missing || []).filter((h: string) => jobs.some((j) => j.hash === h)))
    }
  } catch { /* upload all below */ }
  for (const j of jobs) {
    if (!missing.has(j.hash)) continue
    const res = await syncFetch(`/api/assets/${j.hash}?mime=${encodeURIComponent(j.mime)}`, { method: 'PUT', body: j.buf })
    if (!res.ok) throw new Error('Asset upload ' + res.status)
  }
}

async function importPushWhole(): Promise<boolean> {
  const res = await syncFetch(`/api/docs/${encodeURIComponent(doc.docId)}/import`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ doc: JSON.parse(JSON.stringify(doc)) }),
  })
  if (!res.ok) return false
  const mr = await syncFetchJson(`/api/docs/${encodeURIComponent(doc.docId)}/meta-rev`).catch(() => null)
  const assembled = await syncFetchJson(`/api/docs/${encodeURIComponent(doc.docId)}`).catch(() => null)
  const manifest: Record<string, string> = assembled?.assetsManifest || {}
  const base: SyncBase = { docRev: mr?.rev || 0, pageRev: mr?.pageRevs || {}, manifest, pageHash: {}, metaHash: '' }
  for (const c of collectPages(doc)) base.pageHash[c.page.id] = pageHashOf(c.page)
  base.metaHash = metaHashOf(doc, manifest)
  saveBase(doc.docId, base)
  return true
}

export async function syncPush(): Promise<boolean> {
  if (syncBusy()) return false
  setSyncBusy(true)
  const docId = doc.docId
  try {
    const mrRes = await syncFetch(`/api/docs/${encodeURIComponent(docId)}/meta-rev`)
    if (mrRes.status === 404) return await importPushWhole()
    if (!mrRes.ok) return false
    const base: SyncBase = loadBase(docId) || { docRev: 0, pageRev: {}, manifest: {}, pageHash: {}, metaHash: '' }
    await ensureAssets(base)
    const collected = collectPages(doc)
    const nowIds = new Set(collected.map((c) => c.page.id))
    for (const pid of Object.keys(base.pageHash)) {
      if (nowIds.has(pid)) continue
      const res = await syncFetch(`/api/docs/${encodeURIComponent(docId)}/pages/${encodeURIComponent(pid)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ gone: true, basePageRev: base.pageRev[pid] || 0 }),
      })
      if (!res.ok) return false
      delete base.pageHash[pid]
      delete base.pageRev[pid]
    }
    for (const c of collected) {
      const pid = c.page.id
      const hash = pageHashOf(c.page)
      if (base.pageHash[pid] === hash) continue
      const refs = new Set<string>()
      for (const m of JSON.stringify(c.page).matchAll(/asset:([A-Za-z0-9_-]+)/g)) refs.add(m[1])
      const assetHashes = Array.from(refs).map((k) => base.manifest[k]).filter(Boolean)
      const res = await syncFetch(`/api/docs/${encodeURIComponent(docId)}/pages/${encodeURIComponent(pid)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ basePageRev: base.pageRev[pid] || 0, state: c.state, trashId: c.trashId, page: c.page, assetHashes }),
      })
      if (!res.ok) return false
      const r = await res.json().catch(() => ({}))
      if (r.pageRev) base.pageRev[pid] = r.pageRev
      base.pageHash[pid] = hash
      if (r.rev) base.docRev = r.rev
    }
    const metaHash = metaHashOf(doc, base.manifest)
    if (metaHash !== base.metaHash) {
      const putMeta = (baseRev: number) => syncFetch(`/api/docs/${encodeURIComponent(docId)}/meta`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ baseRev, meta: metaOf(doc, base.manifest) }),
      })
      let res = await putMeta(base.docRev)
      if (res.status === 409) {
        const body409 = await res.clone().json().catch(() => ({}))
        if (typeof body409.rev === 'number') res = await putMeta(body409.rev)
      }
      if (!res.ok) return false
      const r = await res.json().catch(() => ({}))
      if (r.rev) base.docRev = r.rev
      base.metaHash = metaHash
    }
    // Draft (best effort): crash-recovery copy for other clients, legacy format.
    try {
      const pages: Record<string, any> = {}
      for (const c of collected) pages[c.page.id] = { page: JSON.parse(JSON.stringify(c.page)), pageRev: base.pageRev[c.page.id] || 0, state: c.state, trashId: c.trashId }
      const { assetsManifest: _m, ...metaNoManifest } = metaOf(doc, base.manifest)
      await syncFetch(`/api/docs/${encodeURIComponent(docId)}/draft`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ at: Date.now(), baseRev: base.docRev, meta: metaNoManifest, pages }),
      })
    } catch { /* draft is best-effort */ }
    saveBase(docId, base)
    return true
  } catch {
    return false
  } finally {
    setSyncBusy(false)
  }
}

function isDirtyNow(base: SyncBase): boolean {
  const collected = collectPages(doc)
  const nowIds = new Set(collected.map((c) => c.page.id))
  for (const c of collected) if (pageHashOf(c.page) !== base.pageHash[c.page.id]) return true
  for (const pid of Object.keys(base.pageHash)) if (!nowIds.has(pid)) return true
  return metaHashOf(doc, base.manifest) !== base.metaHash
}

let pollTimer: number | undefined
function startPolling() {
  clearInterval(pollTimer)
  pollTimer = undefined
  if (!syncSettings().enabled || typeof window === 'undefined') return
  pollTimer = window.setInterval(async () => {
    if (document.hidden || syncBusy()) return
    try {
      const base = loadBase(doc.docId)
      if (!base) return
      const mrRes = await syncFetch(`/api/docs/${encodeURIComponent(doc.docId)}/meta-rev`)
      if (!mrRes.ok) return
      const mr = await mrRes.json().catch(() => null)
      if (mr && mr.rev !== base.docRev && !isDirtyNow(base)) await syncPull()
    } catch { /* next tick retries */ }
  }, 30000)
}

export async function syncPull(): Promise<boolean> {
  if (syncBusy()) return false
  setSyncBusy(true)
  const docId = doc.docId
  try {
    const mrRes = await syncFetch(`/api/docs/${encodeURIComponent(docId)}/meta-rev`)
    if (!mrRes.ok) return false
    const mr = await mrRes.json().catch(() => null)
    const base = loadBase(docId)
    if (base && mr && mr.rev === base.docRev) return true // already up to date
    const assembled = await syncFetchJson(`/api/docs/${encodeURIComponent(docId)}`)
    const serverDoc: any = assembled?.doc ?? assembled
    if (!serverDoc || !Array.isArray(serverDoc.pages)) return false
    const manifest: Record<string, string> = assembled?.assetsManifest || serverDoc.assetsManifest || {}
    serverDoc.assets = { ...(serverDoc.assets || {}) }
    for (const [key, hash] of Object.entries(manifest)) {
      if (serverDoc.assets[key]) continue
      try {
        const res = await syncFetch(`/api/assets/${encodeURIComponent(hash)}`)
        if (!res.ok) continue
        const blob = await res.blob()
        serverDoc.assets[key] = await new Promise<string>((resolve, reject) => {
          const r = new FileReader()
          r.onload = () => resolve(String(r.result))
          r.onerror = reject
          r.readAsDataURL(blob)
        })
      } catch { /* keep placeholder */ }
    }
    let draft: any = null
    try { draft = await syncFetchJson(`/api/docs/${encodeURIComponent(docId)}/draft`) } catch { /* no draft */ }
    const serverCollected = collectPages(serverDoc)
    const candOf = (pid: string) => {
      const srv = serverCollected.find((c) => c.page.id === pid)
      const d = draft?.pages?.[pid]
      if (d && draft.baseRev === assembled.rev && (d.pageRev || 0) === (assembled.pageRevs?.[pid] || 0) && pageHashOf(d.page) !== (srv ? pageHashOf(srv.page) : undefined)) {
        return { page: d.page, state: d.state || srv?.state || 'live', trashId: d.trashId ?? srv?.trashId ?? null }
      }
      return srv
    }
    const localCollected = collectPages(doc)
    const merged = new Map<string, { page: any; state: string; trashId: string | null }>()
    const conflicts: { page: any; state: string; trashId: string | null }[] = []
    const allIds = new Set<string>([...localCollected.map((c) => c.page.id), ...serverCollected.map((c) => c.page.id)])
    for (const pid of allIds) {
      const local = localCollected.find((c) => c.page.id === pid)
      const cand = candOf(pid)
      const lh = local ? pageHashOf(local.page) : undefined
      const sh = cand ? pageHashOf(cand.page) : undefined
      const bh = base?.pageHash?.[pid]
      if (local && cand) {
        if (lh === sh) merged.set(pid, local)
        else if (bh !== undefined && lh === bh) merged.set(pid, cand)
        else if (bh !== undefined && sh === bh) merged.set(pid, local)
        else { merged.set(pid, local); conflicts.push(cand) }
      } else if (local && !cand) {
        if (!(bh !== undefined && lh === bh)) merged.set(pid, local) // unchanged locally + gone remotely: accept deletion
      } else if (cand) {
        if (bh === undefined) merged.set(pid, cand) // deleted locally since baseline: do not resurrect
      }
    }
    const regroup = (state: string, serverOrder: any[], localOrder: any[]) => {
      const inState = Array.from(merged.values()).filter((m) => m.state === state)
      const byPid = new Map(inState.map((m) => [m.page.id, m.page]))
      const out: any[] = []
      const seen = new Set<string>()
      for (const c of [...serverOrder, ...localOrder]) {
        const pg = byPid.get(c.page.id)
        if (pg && !seen.has(c.page.id)) { out.push(pg); seen.add(c.page.id) }
      }
      for (const m of inState) if (!seen.has(m.page.id)) out.push(m.page)
      return out
    }
    const entryUnion = (localEntries: any[], serverEntries: any[]) => {
      const map = new Map<string, any>()
      for (const e of localEntries || []) map.set(e.id, e)
      for (const e of serverEntries || []) map.set(e.id, { ...(map.get(e.id) || {}), ...e })
      return Array.from(map.values())
    }
    const localMetaChanged = base ? metaHashOf(doc, base.manifest) !== base.metaHash : false
    const metaSource = !localMetaChanged ? serverDoc : doc
    const historyEntries: any[] = []
    for (const c of conflicts) {
      const entry = {
        id: 'conflict-' + c.page.id + '-' + Date.now(),
        page: c.page.id,
        at: new Date().toISOString(),
        kind: 'conflict',
        title: c.page.title || '',
        icon: c.page.icon,
        blocks: c.page.blocks || [],
        ...(c.page.props ? { props: c.page.props } : {}),
      }
      historyEntries.push(entry)
      try {
        await syncFetch(`/api/docs/${encodeURIComponent(docId)}/versions`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ snapshot: entry }),
        })
      } catch { /* local history copy still kept */ }
    }
    const mergedDoc: any = {
      ...metaSource,
      pages: regroup('live', serverCollected.filter((c) => c.state === 'live'), localCollected.filter((c) => c.state === 'live')),
      trash: entryUnion((doc as any).trash || [], serverDoc.trash || []).map((e: any) => ({
        ...e,
        pages: regroup('trash', [], []).filter((pg: any) => merged.get(pg.id)?.trashId === e.id),
      })),
      templates: entryUnion((doc as any).templates || [], serverDoc.templates || []).map((e: any) => ({
        ...e,
        pages: regroup('template', [], []).filter((pg: any) => merged.get(pg.id)?.trashId === e.id),
      })),
      assets: { ...serverDoc.assets, ...((doc as any).assets || {}) },
      history: [...((doc as any).history || []), ...historyEntries],
    }
    const v = validateDoc(mergedDoc)
    if (!v) return false
    backupCurrentDoc()
    setDoc(reconcile(v))
    if (!pageById(pageId())) navigate(v.home)
    const newBase: SyncBase = {
      docRev: assembled.rev || mr?.rev || 0,
      pageRev: { ...(assembled.pageRevs || {}) },
      manifest: { ...manifest },
      pageHash: {},
      metaHash: metaHashOf(v, manifest),
    }
    for (const c of serverCollected) newBase.pageHash[c.page.id] = pageHashOf(c.page)
    saveBase(docId, newBase)
    return true
  } catch {
    return false
  } finally {
    setSyncBusy(false)
  }
}

startPolling()

export function createRowFromTemplate(tplId: string): string | null {
  const tpl = pageById(tplId)
  if (!tpl || !tpl.parent) return null
  const blocks = (tpl.blocks ?? []).map((b) => ({ ...deepClone(b), id: uid('b') }))
  const id = createPage(tpl.parent, tpl.title || 'New row', blocks)
  const pi = doc.pages.findIndex((p) => p.id === id)
  if (pi >= 0 && tpl.props) setDoc('pages', pi, 'props', deepClone(tpl.props))
  applyAddAutomations(id)
  return id
}

function csvPrim(row: Page, pr: any): string {
  const val = row.props?.[pr.id]
  if (pr.type === 'title' || pr.id === 'title') return row.title || ''
  if (val == null || val === '') return pr.type === 'created_time' ? String(row.created ?? '') : pr.type === 'last_edited_time' ? String(row.updated ?? '') : ''
  if (pr.type === 'select' || pr.type === 'status') return pr.options?.find((o: any) => o.id === val)?.name ?? String(val)
  if (pr.type === 'multi_select' && Array.isArray(val)) return val.map((id: any) => pr.options?.find((o: any) => o.id === id)?.name ?? String(id)).join(', ')
  if (pr.type === 'relation' && Array.isArray(val)) return val.map((id: string) => pageById(id)?.title ?? id).join(', ')
  if (pr.type === 'files' && Array.isArray(val)) return val.map((f: any) => f?.name ?? '').join(', ')
  if (Array.isArray(val)) return val.join(', ')
  return String(val)
}

export function exportCsvForPage(page: Page): boolean {
  const dbId = page.db ? page.id : page.blocks?.find((b) => b.type === 'database')?.db
  const dbPage = dbId ? pageById(dbId) : undefined
  if (!dbPage?.db) return false
  const props = dbPage.db.props
  const escCsv = (s: string) => (/[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s)
  const lines = [props.map((pr: any) => escCsv(pr.name)).join(',')]
  for (const r of childPages(dbPage.id)) lines.push(props.map((pr: any) => escCsv(csvPrim(r, pr))).join(','))
  const blob = new Blob([lines.join('\n')], { type: 'text/csv' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = (dbPage.title || 'database').replace(/[^\w-]+/g, '-').toLowerCase() + '.csv'
  a.click()
  URL.revokeObjectURL(a.href)
  return true
}

export function exportHtml() {
  const escT = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  const blockHtml = (b: Block): string => {
    switch (b.type) {
      case 'h1': case 'h2': case 'h3': return `<${b.type}>${sanitizeInline(b.html ?? '')}</${b.type}>`
      case 'quote': return `<blockquote>${sanitizeInline(b.html ?? '')}</blockquote>`
      case 'callout': return `<blockquote><b>${escT(b.icon && !b.icon.startsWith('asset:') && !b.icon.startsWith('icon:') ? b.icon + ' ' : '')}</b>${sanitizeInline(b.html ?? '')}</blockquote>`
      case 'divider': return '<hr>'
      case 'code': return `<pre><code>${escT(b.text ?? '')}</code></pre>`
      case 'todo': return `<p>${b.checked ? '☑' : '☐'} ${sanitizeInline(b.html ?? '')}</p>`
      case 'bullet': return `<p>• ${sanitizeInline(b.html ?? '')}</p>`
      case 'number': return `<p>${sanitizeInline(b.html ?? '')}</p>`
      case 'page': return `<p><a href="#p/${escT(b.page ?? '')}">${escT(pageById(b.page)?.title || 'Untitled')}</a></p>`
      case 'image': {
        const src = resolveAsset(b.src)
        return src && safeMediaUrl(src) ? `<figure><img src="${escT(src)}" alt="${escT(b.caption ?? '')}"></figure>` : `<p>🖼 ${escT(b.caption || b.src || '')}</p>`
      }
      case 'bookmark': return `<p><a href="${escT(safeHttpUrl(b.url) ?? '#')}">${escT(b.title || b.url || '')}</a></p>`
      case 'equation': return `<p><i>${escT(b.tex ?? '')}</i></p>`
      case 'table': return '<table>' + (b.rows ?? []).map((r) => '<tr>' + r.map((c) => `<td>${sanitizeInline(c)}</td>`).join('') + '</tr>').join('') + '</table>'
      case 'database': {
        const dbp = pageById(b.db ?? '')
        if (!dbp?.db) return '<p>[database]</p>'
        const head = '<tr>' + dbp.db.props.map((pr: any) => `<th>${escT(pr.name)}</th>`).join('') + '</tr>'
        const body = childPages(dbp.id).map((r) => '<tr>' + dbp.db!.props.map((pr: any) => `<td>${escT(csvPrim(r, pr))}</td>`).join('') + '</tr>').join('')
        return `<table>${head}${body}</table>`
      }
      default:
        return b.html ? `<p>${sanitizeInline(b.html)}</p>` : ''
    }
  }
  const sections = doc.pages.map((p) => `<section><h2>${escT(p.title || 'Untitled')}</h2>${(p.blocks ?? []).map(blockHtml).join('\n')}</section>`).join('\n')
  const html = `<!DOCTYPE html>\n<html lang="en"><head><meta charset="UTF-8"><title>${escT(doc.title || 'offidia')}</title><style>body{font-family:ui-sans-serif,system-ui,sans-serif;color:#37352f;max-width:780px;margin:40px auto;padding:0 20px;line-height:1.6}table{border-collapse:collapse}td,th{border:1px solid #ddd;padding:6px 10px;text-align:left}pre{background:#f7f6f3;padding:12px;border-radius:6px;overflow-x:auto}img{max-width:100%}blockquote{border-left:3px solid #ddd;margin-left:0;padding-left:14px;color:#555}</style></head><body><h1>${escT(doc.title || 'offidia')}</h1>\n${sections}\n</body></html>`
  const blob = new Blob([html], { type: 'text/html' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = (doc.title || 'offidia').replace(/[^\w-]+/g, '-').toLowerCase() + '.html'
  a.click()
  URL.revokeObjectURL(a.href)
}

export async function importTextFiles(files: File[]): Promise<boolean> {
  const mdFiles = files.filter((f) => /\.(md|markdown|txt|html?)$/i.test(f.name))
  const imgFiles = files.filter((f) => f.type.startsWith('image/'))
  if (!mdFiles.length && !imgFiles.length) return false
  const readDataUrl = (f: File) => new Promise<string>((res, rej) => {
    const r = new FileReader()
    r.onload = () => res(String(r.result))
    r.onerror = rej
    r.readAsDataURL(f)
  })
  const assetMap = new Map<string, string>()
  for (const f of imgFiles) {
    try {
      const key = uid('a')
      const dataUrl = await readDataUrl(f)
      setDoc('assets', { ...(doc.assets ?? {}), [key]: dataUrl })
      assetMap.set(normKey(f.name), key)
    } catch { /* skip unreadable image */ }
  }
  if (!mdFiles.length) {
    const blocks: Block[] = imgFiles.map((f) => ({ id: uid('b'), type: 'image', src: 'asset:' + assetMap.get(normKey(f.name)), caption: f.name }))
    pushUndo()
    const id = createPage(null, 'Imported images', blocks)
    expandAncestors(id)
    navigate(id)
    return true
  }
  const linkMap = new Map<string, string>()
  const pageIds = new Map<File, string>()
  for (const f of mdFiles) {
    const pid = uid('p')
    pageIds.set(f, pid)
    const base = normKey(f.name)
    const stem = base.replace(/\.(md|markdown)$/, '')
    linkMap.set(base, pid)
    linkMap.set(stem, pid)
    linkMap.set(stem.split('/').pop() || stem, pid)
    linkMap.set(stem.replace(/\s+/g, '-'), pid)
  }
  let ok = false
  for (const f of mdFiles) {
    ok = (await importTextDoc(f, { linkMap, assetMap, pageId: pageIds.get(f) })) || ok
  }
  return ok
}

async function unzipEntries(buf: ArrayBuffer): Promise<{ name: string; data: ArrayBuffer }[]> {
  const bytes = new Uint8Array(buf)
  let eocd = -1
  for (let i = bytes.length - 22; i >= 0; i--) {
    if (bytes[i] === 0x50 && bytes[i + 1] === 0x4b && bytes[i + 2] === 0x05 && bytes[i + 3] === 0x06) { eocd = i; break }
  }
  if (eocd < 0) return []
  const dv = new DataView(buf)
  const total = Math.min(dv.getUint16(eocd + 10, true), 300)
  let off = dv.getUint32(eocd + 16, true)
  const dec = new TextDecoder()
  const out: { name: string; data: ArrayBuffer }[] = []
  for (let n = 0; n < total; n++) {
    if (off + 46 > bytes.length || dv.getUint32(off, true) !== 0x02014b50) break
    const method = dv.getUint16(off + 10, true)
    const compSize = dv.getUint32(off + 20, true)
    const nameLen = dv.getUint16(off + 28, true)
    const extraLen = dv.getUint16(off + 30, true)
    const commentLen = dv.getUint16(off + 32, true)
    const localOff = dv.getUint32(off + 42, true)
    const name = dec.decode(bytes.subarray(off + 46, off + 46 + nameLen))
    off += 46 + nameLen + extraLen + commentLen
    if (compSize > 20 * 1024 * 1024) continue
    const lName = dv.getUint16(localOff + 26, true)
    const lExtra = dv.getUint16(localOff + 28, true)
    const startPos = localOff + 30 + lName + lExtra
    const comp = bytes.subarray(startPos, startPos + compSize)
    try {
      if (method === 0) out.push({ name, data: comp.slice().buffer })
      else if (method === 8 && typeof DecompressionStream !== 'undefined') {
        const stream = new Blob([comp as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
        out.push({ name, data: await new Response(stream).arrayBuffer() })
      }
    } catch { /* skip unreadable entry */ }
  }
  return out
}

async function unzipDocxXml(buf: ArrayBuffer): Promise<string | null> {
  const entries = await unzipEntries(buf)
  const doc = entries.find((e) => e.name === 'word/document.xml')
  return doc ? new TextDecoder().decode(doc.data) : null
}

export async function importDocx(file: File): Promise<boolean> {
  try {
    const xml = await unzipDocxXml(await file.arrayBuffer())
    if (!xml) return false
    const blocks: Block[] = []
    const decode = (t: string) => t.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    for (const para of xml.split(/<w:p(?:\s|>)/).slice(1)) {
      const style = /<w:pStyle[^>]*w:val="([^"]+)"/.exec(para)?.[1] || ''
      const text = Array.from(para.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g)).map((m) => decode(m[1])).join('').trim()
      if (!text) continue
      const hm = /Heading([123])|Title/i.exec(style)
      if (hm) blocks.push({ id: uid('b'), type: 'h' + (hm[1] || '1'), html: esc(text) })
      else blocks.push({ id: uid('b'), type: 'p', html: esc(text) })
    }
    if (!blocks.length) return false
    const firstHead = blocks.find((b) => b.type.startsWith('h'))
    const title = (firstHead?.html || '').replace(/<[^>]*>/g, '').trim() || file.name.replace(/\.docx$/i, '')
    pushUndo()
    const id = createPage(null, title, blocks)
    expandAncestors(id)
    navigate(id)
    return true
  } catch {
    return false
  }
}

export async function importZipVault(file: File): Promise<boolean> {
  try {
    const entries = await unzipEntries(await file.arrayBuffer())
    const mimeFor = (name: string): string => {
      const ext = name.split('.').pop()?.toLowerCase() || ''
      const table: Record<string, string> = {
        md: 'text/markdown', markdown: 'text/markdown', txt: 'text/plain', html: 'text/html', htm: 'text/html',
        png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml',
      }
      return table[ext] || ''
    }
    const files: File[] = []
    for (const e of entries) {
      if (e.name.startsWith('__MACOSX/') || e.name.split('/').pop()?.startsWith('._')) continue
      const mime = mimeFor(e.name)
      if (!mime) continue
      const base = e.name.split('/').pop() || e.name
      files.push(new File([e.data], base, { type: mime }))
    }
    if (!files.length) return false
    return await importTextFiles(files)
  } catch {
    return false
  }
}

export function saveRowTemplate(page: Page): string | null {
  if (!page.parent) return null
  const db = pageById(page.parent)
  if (!db?.db) return null
  const blocks = deepClone(page.blocks ?? []).map((b: Block) => ({ ...b, id: uid('b') }))
  const id = createPage(page.parent, page.title || 'Template', blocks)
  const pi = doc.pages.findIndex((p) => p.id === id)
  if (pi >= 0) setDoc('pages', pi, { tpl: true, props: deepClone(page.props ?? {}) } as any)
  return id
}
