// ---- Import: Notion API ---------------------------------------------------------------------
// Without Notion export zip, read pages · databases directly with Notion Integration token. No server used.
// · api.notion.com and Notion attachment storage (S3) allow CORS (including Origin null) → browser calls directly even from file:// pages.
// · Token: Internal integration secret (ntn_… · secret_…). Public integration OAuth needs client_secret for token exchange, unusable without server.
//   Integration sees only pages user connected in Notion (⋯ › Connect) and descendants. "Remember in this browser" stores { token } in localStorage NOTION_KEY
//   as { token }. Not in document · saved files · exports.
// · API version pinned by NOTION_VERSION (database = data source bundle, in_trash instead of archived).
//   From 2026-12-01 search · data source queries without filter_properties return title property only, so bump must include that handling.
// · Pace: average 3/sec per integration (varies by plan). Space request starts by NOTION_PACE.gap, 429 · 529 · 5xx waits Retry-After (else progressively longer)
//   then resends. Requests sent one by one sequentially.
// · Uploaded Notion file (image · attachment · icon · cover · file property) URLs expire after 1 hour → download immediately on encounter as assets
//   (skip if larger than NOTION_FILE_MAX). External URLs left as links. Images re-encoded WebP at chosen level (C.o.img)
//   (animated GIF → animated WebP keeping all frames — import-image.js). Large files kept in IndexedDB while reading, not memory (notionAsset).
// · If all read exceeds size insertable into this document (DOC_LIMIT), before inserting offer move to new document, split into folder, insert only remainder (notionSplit · doc-split.js).
// Flow: token → search (pages · data sources integration can see) → pick top items → read (network ends here. Document untouched, nothing left even if cancelled)
//   → insert (single undo).
// Conversion
//  - Blocks: nesting → indent (max 8). Paragraph · headings 1~4 (4→3) · toggle headings · lists · todos · toggles · quotes · callouts · code (caption) · equations · dividers ·
//    table of contents · breadcrumbs · images · videos (YouTube · Vimeo URLs embedded) · audio · PDF · files · bookmarks · link previews · embeds · tables (header row · column) ·
//    columns (2~5, width ratios) · synced blocks · child pages · databases (inline · full page) · page links.
//  - Rich text: bold · italic · underline · strikethrough · code · colors · links · inline equations · mentions (page · database → page mention, date → date chip,
//    person → person mention). Links to Notion pages also imported become page mentions (else Notion URL links).
//  - People (members — people.js): link Notion users as document members (member notion = Notion user id: same person on re-import). Mentions · person properties ·
//    page creators/editors · comment authors all point to that member by id. Names · faces from GET /users (when integration has user-info permission) and
//    user objects attached to values. Without permission linked as nameless member and recorded in skipped. Faces downloaded as assets (URL if fails).
//  - Comments (o.comments): page · row page comments and per-block comments (Notion requires asking per block). Only unresolved come (API does not give resolved comments).
//    One discussion (discussion_id) = one thread. Comment on text part becomes that block comment (API does not say which characters).
//  - One data source = one database (multiple sources in one DB → one each as "DB name · source name"). Row = row page (body when o.bodies).
//    Properties: title · text · number (format) · select · multi-select · status (groups) · date (range) · checkbox · URL · email · phone · files · created/edited times ·
//    ID (prefix) · relation (bidirectional pair) · rollup (calculation). Relation · rollup live only when target database also imported, else remain text · values.
//    Formulas imported as result values (number · text · checkbox · date), not Notion expressions; people · creators · last editors same type (members), confirm · place as text.
//  - Missing: resolved comments · comment attachments, button properties, template buttons, linked databases (original unreadable).
const NOTION_API = 'https://api.notion.com/v1'
const NOTION_VERSION = '2026-03-11'
const NOTION_KEY = 'offidia:notion' // legacy localStorage token: migrate to server once, then erase
const NOTION_OPT_KEY = 'offidia:notion-opt' // { bodies, comments, img } — picker screen choices
const NOTION_HELP = 'https://www.notion.so/profile/integrations'
// par: rows read together (request gap kept). ahead: block lists · views · comments soon to read requested ahead together — waiting one by one leaves turns idle
// during response (0.3~0.6s), Notion limit (~3/sec) underused. held: max block lists received ahead not yet used (notionPump).
// files: files received together (browser opens 6 connections per server). bake: images received encoded (WebP) together — counted separately from receiving, so receiving continues
// while thousand-frame animated images encode. bakeHold: receiving waits briefly when held files awaiting encode exceed this size (memory).
// Block reading waits briefly when files awaiting receive turn reach fileQueue, or front file URL remaining time shorter than fileSlack (Notion file URLs expire ~1 hour)
const NOTION_PACE = { gap: 340, retries: 6, timeout: 30000, fileTimeout: 120000, par: 3, ahead: 6, held: 400, files: 4, bake: 2, bakeHold: 512 * 1024 * 1024, fileQueue: 2000, fileSlack: 15 * 60000 }
const NOTION_FILE_MAX = 20 * 1024 * 1024
const NOTION_MEM_MIN = 256 * 1024 // Larger files not kept in memory while reading (notionAsset)
const NOTION_NUM = { number: 'number', number_with_commas: 'comma', percent: 'percent', won: 'won', dollar: 'dollar' }
const NOTION_ROLLUP = { show_original: 'show', show_unique: 'show_unique', count: 'count', count_all: 'count', count_values: 'count_values',
  unique: 'unique', count_unique_values: 'unique', empty: 'empty', count_empty: 'empty', not_empty: 'not_empty', count_not_empty: 'not_empty',
  percent_empty: 'percent_empty', percent_not_empty: 'percent_not_empty', sum: 'sum', average: 'avg', median: 'median', min: 'min', max: 'max',
  range: 'range', checked: 'checked', unchecked: 'unchecked', percent_checked: 'percent_checked', percent_unchecked: 'percent_unchecked',
  earliest_date: 'earliest', latest_date: 'latest', date_range: 'date_range' }
let notionNext = 0 // Time (ms) next request may go. Shared by all imports (one limit per integration)

// ---- Requests ----
function notionError(status, code, message) { const e = new Error(message); e.name = 'NotionError'; e.status = status; e.code = code || ''; return e }
const notionAbort = () => { const e = new Error(tt('Import canceled')); e.name = 'AbortError'; return e }
/** 404 · 403 · 400: skip only that item, keep reading rest (401 · network errors stop all) */
const notionSkippable = (e) => !!e && e.name === 'NotionError' && (e.status === 404 || e.status === 403 || e.status === 400)
function notionSleep(ms, signal) {
  return new Promise((res, rej) => {
    if (signal.aborted) { rej(notionAbort()); return }
    const on = () => { clearTimeout(t); rej(notionAbort()) }
    const t = setTimeout(() => { signal.removeEventListener('abort', on); res() }, ms)
    signal.addEventListener('abort', on, { once: true })
  })
}
function notionErrText(status, d) {
  const why = d && typeof d.message === 'string' && d.message ? ` (${d.message})` : ''
  if (status === 401) return tt('The secret is invalid or has expired. Copy the internal integration secret from your Notion integration again')
  if (status === 403) return tt('The integration can\'t read content. Turn on "Read content" under Capabilities in the integration settings') + why
  if (status === 404) return tt("Not found. It isn't connected to the integration, or it was deleted")
  if (status === 429) return tt("Hit Notion's request limit. Try again in a moment")
  return tt('Notion error {status}', { status }) + why
}
/** One Notion API request (with pacing · retries) → response JSON. Resume import uses stored response first */
async function notionReq(C, method, path, body) {
  if (C.signal.aborted) throw notionAbort()
  // Secret check and search always ask Notion (few requests, picker must show current state)
  const ck = C.cache && path !== '/users/me' && path !== '/search' ? method + ' ' + path + (body ? ' ' + JSON.stringify(body) : '') : ''
  if (ck) {
    const hit = await notionCached(C, ck)
    if (C.signal.aborted) throw notionAbort()
    if (hit) { C.replayed++; if (hit.err) throw notionError(hit.err[0], hit.err[1], hit.err[2]); return hit.v }
  }
  for (let attempt = 0; ; attempt++) {
    const now = Date.now(), at = Math.max(now, notionNext)
    notionNext = at + NOTION_PACE.gap
    if (at > now) await notionSleep(at - now, C.signal)
    if (C.signal.aborted) throw notionAbort()
    const ctl = new AbortController(), stop = () => ctl.abort(), timer = setTimeout(stop, NOTION_PACE.timeout)
    C.signal.addEventListener('abort', stop, { once: true })
    let res, data = null
    try {
      if (typeof MONGO !== 'undefined' && MONGO.on && typeof mongoFetch === 'function') { // server proxy: stored/transient token stays server-side
        const r = await mongoFetch('/api/import/notion', { method: 'POST', json: { path, method, body: body || null, token: C.token || undefined } }, NOTION_PACE.timeout)
        data = (r && r.data) || null
        const st = Number((r && r.status) || 200)
        res = { status: st, ok: st >= 200 && st < 300, headers: { get: (h) => (String(h).toLowerCase() === 'retry-after' ? (r && r.retryAfter) || null : null) } }
      } else {
        const headers = { Authorization: 'Bearer ' + C.token, 'Notion-Version': NOTION_VERSION }
        if (body) headers['Content-Type'] = 'application/json'
        res = await fetch(NOTION_API + path, { method, headers, body: body ? JSON.stringify(body) : undefined, signal: ctl.signal,
          credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store' })
        data = await res.json().catch(() => null)
      }
    } catch {
      if (C.signal.aborted) throw notionAbort()
      if (attempt < 2) { await notionSleep(1000 * (attempt + 1), C.signal); continue }
      throw notionError(0, 'network', tt("Can't reach Notion (check your network)"))
    } finally { clearTimeout(timer); C.signal.removeEventListener('abort', stop) }
    C.calls++
    // Read-only (search · queries POST but change nothing) so limit · server errors wait then resend
    if ((res.status === 429 || res.status >= 500) && attempt < NOTION_PACE.retries) {
      const ra = Number(res.headers.get('Retry-After'))
      const ms = ra > 0 ? Math.min(60, ra) * 1000 : Math.min(30000, 1000 * 2 ** attempt)
      notionNext = Math.max(notionNext, Date.now() + ms)
      C.waits++
      continue
    }
    C.live = true
    if (!res.ok) {
      const e = notionError(res.status, data && data.code, notionErrText(res.status, data))
      if (ck && notionSkippable(e)) notionCachePut(C, ck, { err: [e.status, e.code, e.message] }) // Skipped items not asked again either
      throw e
    }
    if (ck) notionCachePut(C, ck, { v: isObj(data) ? data : {} })
    return isObj(data) ? data : {}
  }
}

// ---- Resume import ----
// Read responses (JSON) and downloaded files stored in this browser IndexedDB ('offidia-notion'). After stop · error, re-import
// uses stored responses immediately (no Notion request) then asks Notion from there. Deleted when fully imported. Key is secret hash (secret not stored).
// Notion attachment URLs expire ~1 hour later: response with expired URL reused only if that file already received (else ask anew).
const NOTION_IDB = 'offidia-notion'
const NOTION_KEEP_DAYS = 14 // Untouched longer than this deleted
function notionIdbOpen() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { reject(new Error('indexedDB')); return }
    const r = indexedDB.open(NOTION_IDB, 1)
    r.onupgradeneeded = () => { for (const st of ['res', 'file', 'run']) if (!r.result.objectStoreNames.contains(st)) r.result.createObjectStore(st) }
    r.onerror = () => reject(r.error)
    r.onblocked = () => reject(new Error('blocked'))
    r.onsuccess = () => resolve(r.result)
  })
}
/** op: get · put · del (key or range) · keys (range) · count (range) */
function notionIdb(db, store, op, key, val) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, op === 'get' || op === 'keys' || op === 'count' ? 'readonly' : 'readwrite'), st = tx.objectStore(store)
    const r = op === 'get' ? st.get(key) : op === 'put' ? st.put(val, key) : op === 'keys' ? st.getAllKeys(key) : op === 'count' ? st.count(key) : st.delete(key)
    r.onsuccess = () => resolve(r.result)
    r.onerror = () => reject(r.error)
  })
}
const notionScopeRange = (scope) => IDBKeyRange.bound(scope + '\u001f', scope + '\u001f\uffff')
/** Open what this secret stored → C.cache = { db, scope, files: Set(received files), run, res: response count }. Null if IndexedDB unusable (only resume disabled) */
async function notionCacheOpen(C) {
  try {
    const db = await notionIdbOpen(), scope = 'n' + cyrb53(C.token).toString(36)
    for (const k of await notionIdb(db, 'run', 'keys')) {
      const r = await notionIdb(db, 'run', 'get', k)
      if (k !== scope && (!isObj(r) || !(Date.now() - Number(r.upd) < NOTION_KEEP_DAYS * 864e5))) await notionCacheDrop({ db, scope: k })
    }
    const run = await notionIdb(db, 'run', 'get', scope)
    const c = { db, scope, files: new Set(), run: isObj(run) ? run : null, res: 0 }
    if (c.run && !(Date.now() - Number(c.run.upd) < NOTION_KEEP_DAYS * 864e5)) await notionCacheDrop(c)
    for (const k of await notionIdb(db, 'file', 'keys', notionScopeRange(scope))) c.files.add(k.slice(scope.length + 1))
    c.res = await notionIdb(db, 'res', 'count', notionScopeRange(scope))
    C.cache = c
  } catch { C.cache = null }
}
/** Delete everything stored */
async function notionCacheDrop(c) {
  for (const st of ['res', 'file']) await notionIdb(c.db, st, 'del', notionScopeRange(c.scope))
  await notionIdb(c.db, 'run', 'del', c.scope)
  if (c.files) c.files.clear()
  c.run = null; c.res = 0
}
/** Among Notion attachment URLs in response ({ url, expiry_time }), any expiring soon not yet received */
function notionStale(v, files, now = Date.now()) {
  const soon = now + 5 * 60e3
  const walk = (o, d) => {
    if (!o || typeof o !== 'object' || d > 60) return false
    if (typeof o.url === 'string' && typeof o.expiry_time === 'string' && Date.parse(o.expiry_time) < soon && !files.has(o.url.split('?')[0])) return true
    for (const x of Array.isArray(o) ? o : Object.values(o)) if (walk(x, d + 1)) return true
    return false
  }
  return walk(v, 0)
}
/** Stored response ({ v } or { err }). Null if absent or must re-ask */
async function notionCached(C, key) {
  const c = C.cache
  let hit
  try { hit = await notionIdb(c.db, 'res', 'get', c.scope + '\u001f' + key) } catch { return null }
  if (!isObj(hit) || !(isObj(hit.v) || Array.isArray(hit.err))) return null
  return hit.v && notionStale(hit.v, c.files) ? null : hit
}
function notionCachePut(C, key, val) {
  const c = C.cache
  if (c) notionIdb(c.db, 'res', 'put', c.scope + '\u001f' + key, { t: Date.now(), ...val }).catch(() => { /* Storage full → only resume disabled */ })
}
/** Record this import's choices · progress (next picker revives) */
async function notionRunSave(C, pick) {
  const c = C.cache
  if (!c) return
  const rec = { at: c.run && c.run.at ? c.run.at : Date.now(), upd: Date.now(), roots: pick.roots.map(notionRootKey), parent: pick.parent || null, bodies: pick.bodies !== false, comments: pick.comments !== false, img: pick.img || 'small',
    n: Math.max(C.n, c.run && c.run.est === C.est ? Number(c.run.n) || 0 : 0), est: C.est } // Do not shrink previous progress while rewriting
  c.run = rec
  try { await notionIdb(c.db, 'run', 'put', c.scope, rec) } catch { /* Ignore */ }
}
const notionRootKey = (r) => r.kind + ':' + (r.nid || r.ds)
/** Stopped without starting import: no stopped import → delete what searching stored (block position checks) */
function notionCacheIdle(C) {
  const c = C.cache
  C.cache = null
  if (c) (c.run ? Promise.resolve() : notionCacheDrop(c)).catch(() => {}).finally(() => c.db.close())
}
/** Gather list response to end (next_cursor). GET carries cursor in URL, POST in body */
async function notionAll(C, method, path, body, onPage) {
  const out = []
  let cursor = null
  do {
    const r = method === 'GET'
      ? await notionReq(C, 'GET', path + (path.includes('?') ? '&' : '?') + 'page_size=100' + (cursor ? '&start_cursor=' + encodeURIComponent(cursor) : ''))
      : await notionReq(C, 'POST', path, { ...body, page_size: 100, ...(cursor ? { start_cursor: cursor } : null) })
    if (Array.isArray(r.results)) out.push(...r.results)
    if (onPage) await onPage(out.length)
    cursor = r.has_more && typeof r.next_cursor === 'string' && r.next_cursor ? r.next_cursor : null
  } while (cursor)
  return out
}

// ---- Value helpers ----
/** Notion id (hyphenated or not) → 32 lowercase chars without hyphens. Else '' */
const notionId = (s) => { const x = str(s).replace(/-/g, '').toLowerCase(); return /^[0-9a-f]{32}$/.test(x) ? x : '' }
const notionUrl = (nid) => 'https://www.notion.so/' + nid
const notionPlain = (arr) => (Array.isArray(arr) ? arr.map((r) => str(isObj(r) ? r.plain_text : '')).join('') : '')
const notionLive = (o) => isObj(o) && !o.in_trash && !o.archived
/** Title of page · database · data source */
function notionTitleOf(o) {
  if (!isObj(o)) return ''
  if (Array.isArray(o.title)) return notionPlain(o.title)
  for (const v of Object.values(isObj(o.properties) ? o.properties : {})) if (isObj(v) && v.type === 'title') return notionPlain(v.title)
  return ''
}
/** 'red' · 'red_background' → block · text color name ('red' · 'red_bg'). 'default' is null */
const notionColor = (c) => { c = str(c); return !c || c === 'default' ? null : validColor(c.replace(/_background$/, '_bg')) }
const notionOptColor = (c) => (COLOR_NAMES.includes(c) ? c : 'default')
const notionDate = (s) => (/^\d{4}-\d{2}-\d{2}/.test(str(s)) ? normDatePart(s) : '') // Times with offset in this computer time
function notionDateVal(d) { if (!isObj(d)) return ''; const a = notionDate(d.start), b = notionDate(d.end); return a ? (b ? `${a}/${b}` : a) : '' }
const notionChip = (iso) => `<time data-date="${iso}">${escapeHtml(fmtDate(iso))}</time>`
const notionUserName = (u) => str(isObj(u) ? u.name : '').trim()
/** Remember user object (may be id-only partial) in C.users → Notion user id (no hyphens). Else ''.
 *  name: name to use when object has none. ref: person content points to (face downloaded) */
function notionUser(C, u, name = '', ref = true) {
  const nid = notionId(isObj(u) ? u.id : '')
  if (!nid) return ''
  const had = C.users.get(nid) || {}, nm = notionUserName(u) || str(name).trim()
  C.users.set(nid, { name: had.name || nm, avatar: had.avatar || httpUrl(isObj(u) ? str(u.avatar_url) : ''),
    email: had.email || (isObj(u) && isObj(u.person) ? str(u.person.email) : '') })
  if (ref) C.seen.add(nid)
  return nid
}
function notionLang(l) {
  l = str(l).toLowerCase().trim()
  if (l in LANG_ALIAS) return LANG_ALIAS[l]
  return l === 'shell' ? 'bash' : l
}
/** URL pointing to Notion page → its id (https://www.notion.so/name-id · /id · app.notion.com/p/id) */
function notionLinkId(href) {
  let u
  try { u = new URL(href, 'https://www.notion.so') } catch { return '' }
  if (!/(^|\.)notion\.(so|site|com)$/i.test(u.hostname)) return ''
  const m = u.pathname.match(/([0-9a-f]{32}|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\/?$/i)
  return m ? notionId(m[1]) : ''
}
function notionLink(href, inner) {
  const nid = notionLinkId(href)
  if (nid) return `<a data-notion="${nid}">${inner}</a>` // On insert page mention (imported page) or Notion URL
  if (href.startsWith('#')) return inner // Block anchor inside Notion page: overlaps #p/… paths in offidia, so text only
  const safe = safeHref(href.startsWith('/') ? 'https://www.notion.so' + href : href)
  return safe ? `<a href="${escapeHtml(safe)}">${inner}</a>` : inner
}
function notionMention(r) {
  const m = isObj(r.mention) ? r.mention : {}, v = isObj(m[m.type]) ? m[m.type] : {}, txt = escapeHtml(str(r.plain_text))
  switch (m.type) {
    case 'page': case 'database': { const nid = notionId(v.id); return nid ? `<a data-notion="${nid}">${txt || tt('Untitled')}</a>` : txt }
    case 'date': { const a = notionDate(v.start), b = notionDate(v.end); return a ? notionChip(a) + (b ? ' → ' + notionChip(b) : '') : txt }
    case 'link_preview': case 'link_mention': { const url = httpUrl(v.url || v.href || r.href); return url ? `<a href="${escapeHtml(url)}">${txt || escapeHtml(url)}</a>` : txt }
    case 'user': { const nid = notionId(v.id); return nid ? `<span data-nuser="${nid}">${txt}</span>` : txt } // On insert member mention (text is "@name" — "@Anonymous" without permission)
    default: return txt // Template mention · custom emoji (:name:)
  }
}
/** Rich-text array → inline HTML (normalizeBlock sanitizes on insert) */
function notionRich(arr) {
  let s = ''
  for (const r of Array.isArray(arr) ? arr : []) {
    if (!isObj(r)) continue
    const a = isObj(r.annotations) ? r.annotations : {}
    let inner = ''
    if (r.type === 'equation') { const tex = str(isObj(r.equation) ? r.equation.expression : '').trim(); if (tex) inner = `<span data-tex="${escapeHtml(tex)}">${escapeHtml(tex)}</span>` }
    else if (r.type === 'mention') inner = notionMention(r)
    else inner = escapeHtml(str(isObj(r.text) ? r.text.content : r.plain_text)).replace(/\n/g, '<br>')
    if (!inner) continue
    if (r.type !== 'equation') {
      if (a.code) inner = `<code>${inner}</code>`
      if (a.strikethrough) inner = `<s>${inner}</s>`
      if (a.underline) inner = `<u>${inner}</u>`
      if (a.italic) inner = `<i>${inner}</i>`
      if (a.bold) inner = `<b>${inner}</b>`
    }
    const col = notionColor(a.color)
    if (col) inner = `<span data-color="${col}">${inner}</span>`
    const href = r.type === 'text' && isObj(r.text) && isObj(r.text.link) ? str(r.text.link.url) : ''
    if (href) inner = notionLink(href, inner)
    s += inner
  }
  return s
}
/** One property value → text (no relation target DB · rollup value · unknown type) */
function notionPropText(C, v) {
  if (!isObj(v)) return ''
  const x = v[v.type]
  switch (v.type) {
    case 'title': case 'rich_text': return notionPlain(x)
    case 'number': return typeof x === 'number' ? String(x) : ''
    case 'select': case 'status': return isObj(x) ? str(x.name) : ''
    case 'multi_select': return (Array.isArray(x) ? x : []).map((o) => str(o && o.name)).filter(Boolean).join(', ')
    case 'date': { const d = notionDateVal(x); return d ? fmtDateRange(d) : '' }
    case 'checkbox': return x ? '✓' : ''
    case 'url': case 'email': case 'phone_number': case 'created_time': case 'last_edited_time': return str(x)
    case 'people': return (Array.isArray(x) ? x : []).map(notionUserName).filter(Boolean).join(', ')
    case 'created_by': case 'last_edited_by': return notionUserName(x)
    case 'files': return (Array.isArray(x) ? x : []).map((f) => str(f && f.name)).filter(Boolean).join(', ')
    case 'formula': { const f = notionFormulaVal(x); return f === true ? '✓' : f === false || f === undefined ? '' : String(f) }
    case 'relation': return (Array.isArray(x) ? x : []).map((r) => notionTitleById(C, notionId(r && r.id))).filter(Boolean).join(', ')
    case 'rollup': { const r = notionRollupVal(C, x); return r === undefined ? '' : String(r) }
    case 'unique_id': return isObj(x) && Number.isInteger(x.number) ? (x.prefix ? x.prefix + '-' : '') + x.number : ''
    case 'verification': return isObj(x) ? ({ verified: tt('Verified', null, 'verification'), expired: tt('Expired', null, 'verification'), unverified: '' })[x.state] ?? str(x.state) : ''
    case 'place': return isObj(x) ? str(x.name) || str(x.address) : ''
    default: return ''
  }
}
// Shape Notion uses when formula returns date as text (dates beyond relations): '@September 18, 2026' · '@September 18, 2026 3:00 PM'
const NOTION_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const NOTION_TEXT_DATE = new RegExp(`^@?(${NOTION_MONTHS.join('|')}) (\\d{1,2}), (\\d{4})(?: (\\d{1,2}):(\\d{2}) ?(AM|PM))?$`)
function notionTextDate(s) {
  const m = NOTION_TEXT_DATE.exec(str(s).trim())
  if (!m) return ''
  let out = m[3] + '-' + pad2(NOTION_MONTHS.indexOf(m[1]) + 1) + '-' + pad2(+m[2])
  if (m[4]) out += 'T' + pad2((+m[4] % 12) + (m[6] === 'PM' ? 12 : 0)) + ':' + m[5]
  return out
}
function notionFormulaVal(f) {
  if (!isObj(f)) return undefined
  if (f.type === 'number') return typeof f.number === 'number' && Number.isFinite(f.number) ? f.number : undefined
  if (f.type === 'boolean') return f.boolean === true
  if (f.type === 'date') return notionDateVal(f.date) || undefined
  return str(f.string) || undefined
}
function notionRollupVal(C, r) {
  if (!isObj(r)) return undefined
  if (r.type === 'number') return typeof r.number === 'number' && Number.isFinite(r.number) ? r.number : undefined
  if (r.type === 'date') return notionDateVal(r.date) || undefined
  if (r.type === 'array') return (Array.isArray(r.array) ? r.array : []).map((v) => notionPropText(C, v)).filter(Boolean).join(', ') || undefined
  return undefined
}
/** Title of imported page · page seen in search */
function notionTitleById(C, nid) {
  const nd = C.nodes.get(nid)
  if (nd) return nd.title || tt('Untitled')
  const k = C.known.get(nid)
  return k ? notionTitleOf(k) || tt('Untitled') : ''
}

// ---- Files ----
/** Download one Notion-uploaded file as asset (same file once). Failure recorded in skipped, '' */
/** quiet: even if undownloadable, not recorded in skipped nor counted as file (member faces) */
async function notionFetchAsset(C, url, kind, label, quiet = false) {
  if (!/^https:\/\//i.test(url)) return ''
  const key0 = url.split('?')[0]
  if (!C.files.has(key0)) C.files.set(key0, notionFetchAsset1(C, url, key0, kind, label, quiet)) // Also wait for in-flight receives
  return C.files.get(key0)
}
/** Time (ms) Notion file URL expires: S3 signature (X-Amz-Date + X-Amz-Expires). Unsigned (non-expiring URL) Infinity */
function notionDue(url) {
  const q = new URLSearchParams(String(url).split('?')[1] || ''), d = /^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z$/.exec(q.get('X-Amz-Date') || ''), sec = Number(q.get('X-Amz-Expires'))
  if (!d || !(sec > 0)) return /[?&]X-Amz-/i.test(url) ? Date.now() + 3600e3 : Infinity
  return Date.UTC(+d[1], d[2] - 1, +d[3], +d[4], +d[5], +d[6]) + sec * 1000
}
/** Semaphore: t = { n: in use, q: waiting }. Turn → fn. Finished hands turn to next. w: queued while waiting (peeking at front) */
async function notionTurn(C, t, max, fn, w = {}) {
  if (t.n >= max) await new Promise((r) => { w.go = r; t.q.push(w) })
  else t.n++
  try { return await fn() } finally {
    const next = t.q.shift()
    if (next) next.go(); else t.n--
    notionWake(C)
  }
}
/** Must block reading wait: many files awaiting receive turn, or front file URL expiring soon */
const notionFull = (C) => C.dl.q.length >= NOTION_PACE.fileQueue || (C.dl.q.length > 0 && C.dl.q[0].due - Date.now() < NOTION_PACE.fileSlack)
/** Wake waiters: block reading (C.room — notionFileLater) · receiving waiting for bake size to shrink (C.bakeWait) */
function notionWake(C) {
  while (C.room.length && !notionFull(C)) C.room.shift()()
  while (C.bakeWait.length && C.bakeBytes <= NOTION_PACE.bakeHold) C.bakeWait.shift()()
}
/** Wait until woken (put wake fn in list). Not re-polled by timer; woken when file finishes: hidden-tab consecutive timers slowed by Chrome
 *  to once a minute (intensive throttling), so leaving long import in other tab nearly stops block reading */
function notionPark(C, list) {
  return new Promise((res, rej) => {
    if (C.signal.aborted) { rej(notionAbort()); return }
    const on = () => rej(notionAbort())
    C.signal.addEventListener('abort', on, { once: true })
    list.push(() => { C.signal.removeEventListener('abort', on); res() })
  })
}
// Files met while reading blocks (images · attachments · icons · covers · file properties) received later in background: file receiving · image encoding unrelated to Notion request limit,
// so block reading not stopped meanwhile. Placeholder (NOTION_LATER + URL) left there, replaced by result after reading by notionSettle.
const NOTION_LATER = '\u0001nf:'
/** Entrust one file for background receive → placeholder ('' if not URL). Wait until files awaiting receive turn shrink when many */
async function notionFileLater(C, url, kind, label) {
  if (!/^https:\/\//i.test(url)) return ''
  const tok = NOTION_LATER + url.split('?')[0]
  if (C.later.has(tok)) return tok
  while (notionFull(C)) await notionPark(C, C.room)
  const p = notionFetchAsset(C, url, kind, label).then((v) => { C.got.set(tok, v); return v })
  p.catch((e) => { if (e && e.name !== 'AbortError' && !C.fileErr) { C.fileErr = e; C.ctl.abort() } }) // No storage (NotionTooBig) etc.: reading stops too
  C.later.set(tok, p)
  return tok
}
/** Placeholder → result received so far ('' if not yet), else as-is */
const notionNow = (C, s) => (typeof s === 'string' && s.startsWith(NOTION_LATER) ? C.got.get(s) || '' : s)
/** After reading: wait all background files, replace placeholders with results. Undownloaded image · attachment blocks and file property values removed (recorded in skipped) */
async function notionSettle(C) {
  if (C.later.size) {
    C.settling = true
    let end = false
    const all = Promise.all(C.later.values()).finally(() => { end = true })
    all.catch(() => {})
    while (!end) {
      await C.prog.set(tt('Downloading files… {n} / {total}', { n: C.got.size.toLocaleString(UI_LOCALE), total: C.later.size.toLocaleString(UI_LOCALE) }),
        0.95 + 0.02 * (C.got.size / C.later.size), C.frameNote) // Sub-line: animated image encoding in progress
      await Promise.race([all, notionSleep(500, C.signal)]).catch(() => {})
      if (C.signal.aborted) break
    }
    C.settling = false
    if (C.fileErr) throw C.fileErr
    await all
  }
  for (const nd of C.order) {
    if (nd.icon) nd.icon = notionNow(C, nd.icon)
    if (nd.cover) nd.cover = notionNow(C, nd.cover)
    if (nd.blocks && nd.blocks.length) {
      const gone = new Set()
      nd.blocks = nd.blocks.filter((b) => {
        if (b.type === 'callout' && b.icon) b.icon = notionNow(C, b.icon) || '💡'
        if (typeof b.src === 'string' && b.src.startsWith(NOTION_LATER)) { b.src = notionNow(C, b.src); if (!b.src) { gone.add(b.id); return false } }
        return true
      })
      if (gone.size && nd.cms) for (const t of nd.cms) if (gone.has(t.block)) t.block = '' // That block comments become page comments
    }
    if (nd.files) for (const k of Object.keys(nd.files)) nd.files[k] = nd.files[k].map((f) => ({ ...f, src: notionNow(C, f.src) })).filter((f) => f.src)
  }
}
async function notionFetchAsset1(C, url, key0, kind, label, quiet) {
  const c = C.cache, fk = c ? c.scope + '\u001f' + key0 : '', lv = IMPORT_WEBP[C.o.img] ? C.o.img : ''
  if (c && c.files.has(key0)) {
    let hit = null
    try { hit = await notionIdb(c.db, 'file', 'get', fk) } catch { /* Receive anew */ }
    if (isObj(hit) && hit.msg) { if (!quiet) C.skipped.push(hit.msg); return '' }
    if (isObj(hit) && hit.key && validAssetData(hit.data)) {
      let { key, data } = hit
      // Image received before shrinking but shrinking chosen this time: shrink now, update stored too (so not shrunk again next time. lv = shrunk level)
      let stored = true // Is IndexedDB copy same as current data? (if so drop from memory, re-read on insert)
      if (kind === 'image' && lv && !hit.lv) {
        const sm = await notionTurn(C, C.bk, NOTION_PACE.bake, () => notionShrink(C, data, label))
        if (sm) { data = sm; key = 'img-' + cyrb53(data).toString(36) }
        stored = await notionIdb(c.db, 'file', 'put', fk, { key, data, lv }).then(() => true, () => !sm) // If write failed, shrink again next time
      }
      notionAsset(C, key, data, stored ? fk : '')
      if (!quiet) C.stats.files++
      C.replayed++
      return 'asset:' + key
    }
  }
  const keep = (rec) => (c ? notionIdb(c.db, 'file', 'put', fk, rec).then(() => { c.files.add(key0); return true }, () => false) : Promise.resolve(false))
  const failed = () => { if (C.signal.aborted) throw notionAbort(); if (!quiet) C.skipped.push(tt("{label} — couldn't download the file uploaded to Notion", { label })); return '' }
  // 1) Receive (NOTION_PACE.files at a time): before URLs expire. Wait briefly if too many awaiting encode
  let blob = null, msg = ''
  try {
    blob = await notionTurn(C, C.dl, NOTION_PACE.files, async () => {
      while (C.bakeBytes > NOTION_PACE.bakeHold) await notionPark(C, C.bakeWait)
      const ctl = new AbortController(), stop = () => ctl.abort(), timer = setTimeout(stop, NOTION_PACE.fileTimeout)
      C.signal.addEventListener('abort', stop, { once: true })
      try {
        const res = await fetch(url, { signal: ctl.signal, credentials: 'omit', referrerPolicy: 'no-referrer' })
        if (!res.ok) throw new Error('HTTP ' + res.status)
        const len = Number(res.headers.get('Content-Length'))
        let b = null
        if (len > NOTION_FILE_MAX) b = null
        else if (res.body && res.body.getReader) { // No Content-Length: count bytes while streaming and abort past the cap instead of buffering everything first
          const reader = res.body.getReader(), parts = []
          let total = 0
          for (;;) { const { done, value } = await reader.read(); if (done) break; total += value.length; if (total > NOTION_FILE_MAX) { ctl.abort(); break } parts.push(value) }
          b = total > NOTION_FILE_MAX ? null : new Blob(parts, { type: (res.headers.get('Content-Type') || '').split(';')[0].trim() })
        } else b = await res.blob()
        C.live = true
        if (!b || b.size > NOTION_FILE_MAX) { msg = tt("{label} — left out because it's too large ({size}; the limit is {max})", { label, size: fmtBytes(b ? b.size : len), max: fmtBytes(NOTION_FILE_MAX) }); return null }
        return b
      } finally {
        clearTimeout(timer); C.signal.removeEventListener('abort', stop)
        // Cut unread bodies (cursor-skipped files · failed responses): left held, connection held, browser per-server connections (6) all full
        // then later file receives all queue then fail by timeout. Cutting after reading done does nothing
        ctl.abort()
      }
    }, { due: notionDue(url) })
  } catch { return failed() }
  if (msg) { if (!quiet) C.skipped.push(msg); keep({ msg }); return '' }
  // 2) Encode (NOTION_PACE.bake at a time): images re-encoded WebP at chosen level. Not-shrunk things (small images · animated PNG · 'Do not shrink') stay original
  const type = IMG_EXT[extOf(nameOfUrl(url))]
  if (kind === 'image' && !/^image\//.test(blob.type) && type) blob = new Blob([blob], { type }) // Image with unspecified format
  const size = blob.size
  C.bakeBytes += size
  let got = null
  try {
    got = await notionTurn(C, C.bk, NOTION_PACE.bake, async () => {
      const sm = kind === 'image' ? await notionShrink(C, blob, label) : ''
      const data = sm || await readAsDataURL(blob)
      if (!validAssetData(data) || (kind === 'image' && !/^data:image\//i.test(data))) throw new Error('Format') // i18n-ignore — the catch right below swallows it, so it never reaches the screen
      const key = (kind === 'image' ? 'img-' : 'file-') + cyrb53(data).toString(36)
      const stored = await keep({ key, data, ...(kind === 'image' && lv ? { lv } : null) })
      return [key, data, stored ? fk : '']
    })
  } catch { return failed() } finally { C.bakeBytes -= size; blob = null; notionWake(C) }
  notionAsset(C, got[0], got[1], got[2]) // No storage place → stop here when size exceeded
  if (!quiet) C.stats.files++
  return 'asset:' + got[0]
}
/** Store one asset (same key once). fk: key this data stays in IndexedDB (resume store) as.
 *  Large files (NOTION_MEM_MIN+) not held in memory: Notion workspace files reach several GB, exceed tab memory (~3.5GB) and stop silently.
 *  Only size (C.alen) recorded, read from IndexedDB on insert (notionLoad). Small ones kept in memory for preview.
 *  No storage (IndexedDB unusable) → all in memory, so stops at one document limit (C.budget) (NotionTooBig) */
function notionAsset(C, key, data, fk) {
  if (C.alen.has(key)) return
  if (!fk && C.size + data.length > C.budget) { const e = new Error('NotionTooBig'); e.name = 'NotionTooBig'; throw e }
  C.alen.set(key, data.length)
  C.size += data.length
  if (fk && data.length >= NOTION_MEM_MIN) C.afk.set(key, fk)
  else C.assets[key] = data
}
/** Gather assets to insert (keys): memory ones, IndexedDB-offloaded ones → { key: data } */
async function notionLoad(C, keys) {
  const out = {}
  for (const k of keys) {
    if (Object.hasOwn(C.assets, k)) { out[k] = C.assets[k]; continue }
    const fk = C.afk.get(k)
    const rec = fk && C.cache ? await notionIdb(C.cache.db, 'file', 'get', fk).catch(() => null) : null
    if (isObj(rec) && validAssetData(str(rec.data))) out[k] = rec.data
  }
  return out
}
/** Shrink image at chosen level (C.o.img) (import-image.js) → data URL | '' (left as-is). src: Blob or data URL.
 *  Animated images can take long (thousands of frames), progress window notified per frame encoded */
async function notionShrink(C, src, label) {
  if (!IMPORT_WEBP[C.o.img]) return ''
  try {
    const blob = typeof src === 'string' ? await (await fetch(src)).blob() : src
    if (!(await importCanWebp())) { // Browser unable to encode WebP (Safari): shrink only large photo size as before. Animated images left as-is (would become one frame)
      if (await importAnimated(blob)) return ''
      const raw = typeof src === 'string' ? src : await readAsDataURL(blob), out = await shrink(raw, blob.type).catch(() => raw)
      return out !== raw && out.length < raw.length ? out : ''
    }
    const onFrame = (i, n) => { if (n >= 30 && (i % 15 === 0 || i === n)) C.frameNote = i === n ? '' : tt('{label} — converting animation to WebP {i} / {n}', { label, i, n }) } // notionSettle shows
    const out = await importImageBlob(blob, C.o.img, { signal: C.signal, onFrame })
    return out ? await readAsDataURL(out) : ''
  } catch {
    if (C.signal.aborted) throw notionAbort()
    return ''
  }
}
/** File object ({ type: 'file' | 'external' | 'file_upload', … }) → src. Notion uploads assets, external URLs as-is */
async function notionFileSrc(C, f, kind, label) {
  if (!isObj(f)) return ''
  if (f.type === 'external') return httpUrl(isObj(f.external) ? f.external.url : '')
  if (f.type === 'file') return notionFileLater(C, str(isObj(f.file) ? f.file.url : ''), kind, label) // Placeholder (notionSettle)
  return ''
}
// Notion default icons ("Icons" tab in Notion icon picker) are name · color, not image files ({type:'icon', icon:{name, color}}, formerly
// https://www.notion.so/icons/name_color.svg URL). Images are Notion's, not stored; replaced by nearest offidia line icon (Lucide):
// table below (same meaning, different name) → same name · old name → search by name words (pageIconFor). Color as text color of same name
// (Notion gray is default color, lightgray is gray).
// Table matched side by side with Notion icon images (Notion publishes no name list). Some Notion names mean different things:
// check is cheque, mobile is mobile over baby crib, token is star in circle.
const NOTION_ICON_MAP = {
  document: 'file-text', drafts: 'file-pen-line', compose: 'square-pen', chat: 'message-circle', comment: 'message-circle-plus',
  conversation: 'messages-square', thought: 'message-circle-more', people: 'users', graduate: 'graduation-cap', sync: 'refresh-cw',
  warning: 'triangle-alert', alert: 'circle-alert', 'exclamation-mark': 'circle-alert', fire: 'flame', attachment: 'paperclip', music: 'eighth-notes',
  mobile: 'baby', check: 'banknote', checkmark: 'circle-check', 'checkmark-square': 'square-check', token: 'circle-star', library: 'landmark',
  notification: 'bell-dot', tree: 'tree-deciduous', airplane: 'plane', train: 'train-front', close: 'x', add: 'circle-plus',
  translate: 'languages', flash: 'zap', emoji: 'face-slightly-smiling', robot: 'bot', location: 'navigation', gear: 'settings', redirect: 'arrow-big-right',
  'arrow-right': 'circle-arrow-right', 'arrow-left': 'circle-arrow-left', grid: 'layout-grid', timeline: 'chart-gantt', movie: 'clapperboard',
  'video-camera': 'video', 'playback-play': 'play', 'photo-landscape': 'image', delete: 'trash-2', 'question-mark': 'circle-help',
  'help-alternate': 'circle-help', 'star-of-life': 'asterisk', 'user-circle': 'circle-user', profile: 'circle-user-round', shop: 'store',
  bag: 'shopping-bag', print: 'printer', computer: 'monitor', cursor: 'mouse-pointer-2', verified: 'badge-check', 'book-closed': 'book',
  column: 'columns-2', row: 'rows-2', 'calendar-month': 'calendar-days', 'clock-alternate': 'clock', 'first-aid': 'briefcase-medical',
  'heart-outline': 'heart', 'bookmark-outline': 'bookmark', bullseye: 'target',
}
const NOTION_ICON_COLOR = { gray: '', lightgray: 'gray' } // Rest (brown … red) same name
const NOTION_ICON_URL = /^https:\/\/(?:www\.)?notion\.so\/icons\/([a-z0-9_-]+?)_(gray|lightgray|brown|yellow|orange|green|blue|purple|pink|red)\.svg(?:[?#].*)?$/i
/** Notion default icon name · color → 'icon:name:color' ('' with skipped item if nothing similar) */
async function notionNativeIcon(C, name, color, label) {
  await loadPageIcons()
  const key = str(name).toLowerCase().trim().replace(/[\s_]+/g, '-')
  const hit = (Object.hasOwn(NOTION_ICON_MAP, key) && pageIconName(NOTION_ICON_MAP[key])) || pageIconFor(key)
  if (!hit) { C.skipped.push(tt('Icon of {label} — no icon similar to the Notion icon “{name}” was found', { label, name: str(name) })); return '' }
  C.stats.icons++
  const c = str(color).toLowerCase()
  return pageIconValue(hit, Object.hasOwn(NOTION_ICON_COLOR, c) ? NOTION_ICON_COLOR[c] : c)
}
async function notionIcon(C, ic, label) {
  if (!isObj(ic)) return ''
  if (ic.type === 'emoji') return str(ic.emoji)
  if (ic.type === 'icon') return isObj(ic.icon) ? notionNativeIcon(C, ic.icon.name, ic.icon.color, label) : ''
  const nat = ic.type === 'external' && NOTION_ICON_URL.exec(str(isObj(ic.external) ? ic.external.url : ''))
  if (nat) return notionNativeIcon(C, nat[1], nat[2], label)
  if (ic.type === 'custom_emoji') return notionFileLater(C, str(isObj(ic.custom_emoji) ? ic.custom_emoji.url : ''), 'image', tt('Icon of {label}', { label }))
  return notionFileSrc(C, ic, 'image', tt('Icon of {label}', { label }))
}
/** Icon · cover · created/edited times · created/edited by */
async function notionLook(C, nd, o) {
  const label = nd.title || tt('Untitled')
  nd.icon = await notionIcon(C, o.icon, label)
  if (isObj(o.cover)) nd.cover = await notionFileSrc(C, o.cover, 'image', tt('Cover of {label}', { label }))
  if (str(o.created_time)) nd.created = o.created_time
  if (str(o.last_edited_time)) nd.updated = o.last_edited_time
  if (isObj(o.created_by)) nd.by = notionUser(C, o.created_by)
  if (isObj(o.last_edited_by)) nd.editor = notionUser(C, o.last_edited_by)
}

// ---- Reading: search → top items ----
function notionCtx(token) {
  const ctl = new AbortController()
  return { token, ctl, signal: ctl.signal, calls: 0, waits: 0, salt: Math.random().toString(36).slice(2, 6), prog: null, o: { bodies: true, comments: true },
    users: new Map(), seen: new Set(), avatars: new Map(), noUsers: false, noComments: false, cmAttach: 0, // Members (Notion user id → name · face · email), comments
    known: new Map(), sources: new Map(), dbIds: new Set(), blockPage: new Map(), roots: [],
    nodes: new Map(), dbs: new Map(), order: [], assets: {}, alen: new Map(), afk: new Map(), files: new Map(), skipped: [], // Assets: notionAsset
    stats: { pages: 0, dbs: 0, rows: 0, files: 0, icons: 0, comments: 0 }, est: 1, n: 0, size: 0, budget: Infinity, // size: characters in stored files (data URL)
    up: new Map(), dsDb: new Map(), // Parents not found by search (item → parent page · data source), data source → database: used estimating remainder
    pre: new Map(), preQ: [], preN: 0, preHeld: 0, keyOf: new Map(), rootN: 0, reqPre: new Map(), // Pre-reading (notionPump)
    later: new Map(), got: new Map(), dl: { n: 0, q: [] }, bk: { n: 0, q: [] }, bakeBytes: 0, bakeWait: [], room: [], fileErr: null, settling: false, frameNote: '', // Background-received files (notionFileLater)
    cache: null, replayed: 0, live: false, lastTick: 0, // Resume import, remaining-time measuring:
    estK: { page: 1, row: 0 }, nK: { page: 0, row: 0 }, rate: { page: [0, 0], row: [0, 0] }, lastKind: 'page', eta: { end: 0, at: 0, shown: 0, text: '' } }
}
/** Find all pages · data sources integration can see, unseen-parent ones among them as top items (C.roots) */
async function notionScan(C) {
  const all = await notionAll(C, 'POST', '/search', {}, (n) => C.prog.set(tt('Finding pages in Notion… {n}', { n }), Math.min(0.8, 0.05 + n / 3000)))
  for (const o of all) {
    if (!notionLive(o)) continue
    const nid = notionId(o.id)
    if (!nid) continue
    if (o.object === 'page') C.known.set(nid, o)
    else if (o.object === 'data_source') { C.sources.set(nid, o); const db = notionId(isObj(o.parent) ? o.parent.database_id : ''); if (db) C.dbIds.add(db) }
  }
  const seen = (nid) => !!nid && (C.known.has(nid) || C.sources.has(nid) || C.dbIds.has(nid))
  // Child page in columns · toggles has block parent: walk up blocks to page holding that block
  const pageOfBlock = async (bid, depth = 0) => {
    if (!bid || depth > 12) return ''
    if (C.blockPage.has(bid)) return C.blockPage.get(bid)
    let out = ''
    try { const b = await notionReq(C, 'GET', '/blocks/' + bid); out = await parentOf(b.parent, depth + 1) } catch (e) { if (!notionSkippable(e)) throw e }
    C.blockPage.set(bid, out)
    return out
  }
  const parentOf = async (par, depth = 0) => {
    if (!isObj(par)) return ''
    if (par.type === 'page_id') return notionId(par.page_id)
    if (par.type === 'data_source_id') return notionId(par.data_source_id)
    if (par.type === 'database_id') return notionId(par.database_id)
    if (par.type === 'block_id') { await C.prog.set(tt('Checking where notes belong…'), 0.85); return pageOfBlock(notionId(par.block_id), depth) }
    return ''
  }
  const roots = []
  for (const [nid, p] of C.known) {
    const par = await parentOf(p.parent)
    if (par) C.up.set(nid, par)
    if (seen(par)) continue
    roots.push({ kind: 'page', nid, title: notionTitleOf(p), icon: isObj(p.icon) && p.icon.type === 'emoji' ? str(p.icon.emoji) : '', obj: p })
  }
  const dbDone = new Set()
  for (const [nid, s] of C.sources) {
    const db = notionId(isObj(s.parent) ? s.parent.database_id : '')
    const par = await parentOf(s.database_parent)
    if (db) C.dsDb.set(nid, db)
    if (par) { C.up.set(nid, par); if (db) C.up.set(db, par) }
    if (db && dbDone.has(db)) continue
    if (db) dbDone.add(db)
    if (seen(par)) continue
    roots.push({ kind: 'db', nid: db, ds: nid, title: notionTitleOf(s), icon: isObj(s.icon) && s.icon.type === 'emoji' ? str(s.icon.emoji) : '' })
  }
  roots.sort((a, b) => (a.title || '').localeCompare(b.title || '', 'ko', { numeric: true }))
  C.roots = roots
}

// ---- Reading: pages · blocks · databases ----
/** Progress. step: items read (page · data source · row counts 1). 0 changes text only. kind: 'page' (incl. data source) | 'row' */
async function notionTick(C, what, step = 1, kind = 'page', head = '') { // head: text instead of front part ('… Reading…')
  if (step) {
    C.n += step
    C.nK[kind] += step
    const now = Date.now()
    // Remaining time: time spent on front items in actually-asked spans (excluding spans using only stored responses) added per kind (page · row) cumulative.
    // Long-body pages and rows vary tenfold+, so undivided kinds swing largely by what is read now
    if (C.live && C.lastTick) { const r = C.rate[C.lastKind]; r[0] += now - C.lastTick; r[1]++ }
    C.live = false
    C.lastTick = now
    C.lastKind = kind
    if (C.pick && C.n % 50 === 0) notionRunSave(C, C.pick) // Keep where read even if window simply closed
  }
  const s = C.stats
  // Stored file size: also shown past 1/4 of insertable size into this document (split at end if exceeded — notionSplit)
  const files = !s.files ? '' : C.size > C.budget ? tt('Files {files} · {size} — larger than this document, so it will be split when inserted', { files: s.files, size: fmtBytes(C.size) })
    : C.size > C.budget / 4 ? tt('Files {files} · {size} / {max}', { files: s.files, size: fmtBytes(C.size), max: fmtBytes(C.budget) })
      : tt('Files {files} · {size}', { files: s.files, size: fmtBytes(C.size) })
  await C.prog.set((head || tt('Reading {what}…', { what: what || tt('Untitled') })) + ' · ' + tt('Notes {pages} · Databases {dbs} · Rows {rows}', { pages: s.pages, dbs: s.dbs, rows: s.rows }) + (files ? ' · ' + files : ''),
    Math.min(0.95, 0.03 + 0.92 * Math.min(1, C.n / C.est)), notionEta(C))
}
/** Progress window sub-line: '120 / 900 items · about 6 minutes remaining · ends around 3:42 PM'.
 *  Remaining = remaining pages × per-page average + remaining rows × per-row average (cumulative from start). End time follows slowly with 30s constant, text changes every 3s only */
function notionEta(C, now = Date.now()) {
  const num = (n) => n.toLocaleString(UI_LOCALE)
  const done = tt('{n} / {total}', { n: num(C.n), total: num(Math.max(C.n, C.est)) })
  if (C.n >= C.est) return done + ' · ' + tt('Almost done reading')
  const R = C.rate, cnt = R.page[1] + R.row[1]
  if (cnt < 8) return done + ' · ' + (C.replayed && !cnt ? tt('Reusing {n} saved responses (resuming)', { n: num(C.replayed) }) : tt('Estimating time left…'))
  const all = (R.page[0] + R.row[0]) / cnt, per = (k) => (R[k][1] >= 5 ? R[k][0] / R[k][1] : all)
  let left = Math.max(0, C.estK.page - C.nK.page) * per('page') + Math.max(0, C.estK.row - C.nK.row) * per('row')
  if (!left) left = (C.est - C.n) * all // When per-kind estimates miss
  const e = C.eta, target = now + left
  e.end = e.at ? e.end + (target - e.end) * (1 - Math.exp(-Math.max(0, now - e.at) / 30000)) : target
  e.at = now
  if (!e.text || now - e.shown >= 3000) {
    e.shown = now
    e.text = tt('About {left} left · done around {at}', { left: notionDur(e.end - now), at: new Date(e.end).toLocaleTimeString(UI_LOCALE, { hour: 'numeric', minute: '2-digit' }) })
  }
  return done + ' · ' + e.text
}
/** Remaining-time text. Rounded to 5 min over 10 min, 10 min over 1 hour (hides small wobble) */
function notionDur(ms) {
  let m = Math.round(ms / 60000)
  if (m < 1) return tt('under a minute')
  m = m >= 60 ? Math.round(m / 10) * 10 : m >= 10 ? Math.round(m / 5) * 5 : m
  if (m < 60) return tt('{n} min', { n: m })
  return m % 60 ? tt('{h} h {m} min', { h: Math.floor(m / 60), m: m % 60 }) : tt('{h} h', { h: m / 60 })
}
/** Items to read below chosen top item { page(pages · data sources), row }. Count following search-result parents. Pages in row bodies only when bodies read */
function notionEstimate(C, roots, bodies) {
  const want = new Set(roots.flatMap((r) => [r.nid, r.ds]).filter(Boolean)), memo = new Map()
  const where = (nid, depth = 0) => { // 0 outside · 1 inside · 2 inside but in row body
    if (want.has(nid) || want.has(C.dsDb.get(nid) || '')) return 1
    if (memo.has(nid)) return memo.get(nid)
    memo.set(nid, 0) // Cycle guard
    const up = C.up.get(nid)
    let w = up && depth < 80 ? where(up, depth + 1) : 0
    if (w === 1 && C.sources.has(C.up.get(up) || '')) w = 2 // Parent is row
    memo.set(nid, w)
    return w
  }
  const out = { page: 0, row: 0 }
  for (const nid of [...C.known.keys(), ...C.sources.keys()]) {
    const w = where(nid)
    if (w === 1 || (w === 2 && bodies)) out[C.sources.has(C.up.get(nid) || '') ? 'row' : 'page']++ // Parent data source → row
  }
  if (out.page + out.row < roots.length) out.page = roots.length - out.row
  return out
}
/** Do several jobs n at a time together (notionReq paces requests). One failure stops rest too */
async function notionPool(C, items, n, fn) {
  let i = 0, bad = null
  const worker = async () => {
    while (!bad && i < items.length) {
      const x = items[i++]
      try { await fn(x) } catch (e) { if (!bad) { bad = e; if (e.name !== 'AbortError') C.ctl.abort() } throw e }
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, Math.min(n, items.length)) }, worker))
}
function notionNode(C, kind, nid, parentNid, title) {
  const nd = { kind, nid, id: uid('p'), parentNid: parentNid || null, root: !parentNid, title: title || '', icon: '', blocks: [] }
  C.nodes.set(nid, nd)
  C.order.push(nd)
  return nd
}
/** First-read-as-top item later met inside another page: move under that page */
function notionAdopt(nd, parentNid) { if (nd.root && parentNid && parentNid !== nd.nid) { nd.root = false; nd.parentNid = parentNid } }
async function notionPage(C, nid, parentNid, title0 = '', obj = null) {
  nid = notionId(nid)
  if (!nid) return null
  const had = C.nodes.get(nid)
  if (had) { notionAdopt(had, parentNid); notionDrop(C, nid); return had }
  let p = isObj(obj) && obj.properties ? obj : C.known.get(nid)
  if (!p) {
    try { p = await notionReq(C, 'GET', '/pages/' + nid) } catch (e) { if (!notionSkippable(e)) throw e; notionDrop(C, nid); C.skipped.push(`${title0 || tt('Note', null, 'kind')} — ${e.message}`); return null }
  }
  if (!notionLive(p)) { notionDrop(C, nid); return null }
  const nd = notionNode(C, 'page', nid, parentNid, notionTitleOf(p) || title0)
  await notionTick(C, nd.title)
  await notionLook(C, nd, p)
  await notionBody(C, nd)
  await notionComments(C, nd)
  nd.done = true // Preview: fully read
  C.stats.pages++
  return nd
}
/** Page (row) and block comments → nd.cms: [{ block: offidia block id | '', items: [{ text, created, by: Notion user id }] }].
 *  Notion page-id query gives page comments only, so ask once per block. No comment-read permission on integration (403) → record once, stop asking */
async function notionComments(C, nd) {
  if (!C.o.comments || C.noComments) return
  const targets = [[nd.nid, ''], ...(nd.bmap || [])], disc = new Map(), lists = new Array(targets.length)
  if (targets.length > 1) await notionTick(C, tt('{title} — comments', { title: nd.title || tt('Untitled') }), 0)
  await notionPool(C, targets.map((_, i) => i), NOTION_PACE.ahead, async (i) => {
    if (C.noComments) return
    try { lists[i] = await notionAll(C, 'GET', '/comments?block_id=' + targets[i][0]) } catch (e) {
      if (!notionSkippable(e)) throw e
      if (e.status === 403 && !C.noComments) { C.noComments = true; C.skipped.push(tt('Comments — the integration cannot read comments, so they were not imported. Turn on “Read comments” under Capabilities in the Notion integration settings')) }
    }
  })
  if (C.noComments) return
  for (let i = 0; i < targets.length; i++) {
    const ob = targets[i][1], list = lists[i] || []
    for (const c of list) {
      if (!isObj(c) || c.object !== 'comment') continue
      const did = str(c.discussion_id) || str(c.id)
      if (!disc.has(did)) disc.set(did, { block: ob, items: [] })
      const att = Array.isArray(c.attachments) ? c.attachments.length : 0, text = notionPlain(c.rich_text).trim()
      C.cmAttach += att
      if (!text && !att) continue
      const by = notionUser(C, c.created_by, isObj(c.display_name) ? str(c.display_name.resolved_name) : '')
      disc.get(did).items.push({ text: text || tt('(attachment)'), created: str(c.created_time), by })
    }
  }
  nd.cms = [...disc.values()].filter((t) => t.items.length).map((t) => ({ ...t, items: t.items.sort((a, b) => a.created.localeCompare(b.created)) }))
}
/** Workspace member names · faces (GET /users). No user-info permission on integration → 403: only what values carry (usually id only) */
async function notionUsers(C) {
  try { for (const u of await notionAll(C, 'GET', '/users')) notionUser(C, u, '', false) } catch (e) { if (!notionSkippable(e)) throw e; C.noUsers = true }
}
/** Download referenced user face (URL as-is if fails) */
async function notionAvatars(C) {
  for (const nd of C.order) for (const b of nd.blocks || []) for (const s of blockHtmls(b)) for (const m of s.matchAll(/data-nuser="([0-9a-f]{32})"/g)) C.seen.add(m[1])
  const list = [...C.seen].filter((nid) => (C.users.get(nid) || {}).avatar)
  await notionPool(C, list, NOTION_PACE.par, async (nid) => {
    const url = C.users.get(nid).avatar
    C.avatars.set(nid, (await notionFetchAsset(C, url, 'image', '', true)) || url)
  })
}
/** Page · row body. Unreadable (permission · deleted) → keep only read so far, record in skipped */
async function notionBody(C, nd) {
  try { await notionBlocks(C, nd.nid, 0, nd) } catch (e) { if (!notionSkippable(e)) throw e; C.skipped.push(tt("{title} — couldn't read all of the content ({error})", { title: nd.title || tt('Untitled'), error: e.message })) }
}
async function notionBlocks(C, parentId, ind, nd) {
  const list = (await notionKids(C, parentId)).filter(notionLive)
  for (const b of list) await notionBlock(C, b, ind, nd)
}
// ---- Pre-reading ----
// Mover reads blocks one by one in document (depth-first) order. Then turns idle during responses, Notion limit underused.
// So on receiving a list (mover or pre-reader), its child lists (blocks with children · child pages · row bodies) queued, earliest in document order
// requested ahead NOTION_PACE.ahead at a time. Document order measured by key: list key + '.' + spot inside (base36 4 digits) — text order is depth-first order.
// Moving order (C.order · block order) untouched: reader only takes via notionKids. Pause when held lists reach NOTION_PACE.held (memory).
// Request URLs same as non-pre-read (so stored responses — resume — reused): blocks received id as-is, page · row bodies hyphenless id
const notionPos = (i) => i.toString(36).padStart(4, '0')
const notionNewKey = (C) => 'r' + notionPos(C.rootN++) // Top item (later reads later)
/** Id of child list to read when moving block b. '' if none */
function notionKidsOf(C, b) {
  const t = str(b.type)
  if (t === 'child_page') { const nid = notionId(b.id); return nid && !C.nodes.has(nid) ? nid : '' } // Body (notionBody)
  if (!b.has_children || t === 'child_database' || t === 'template') return ''
  if (t === 'synced_block') { const v = isObj(b.synced_block) ? b.synced_block : {}; return notionId(isObj(v.synced_from) ? v.synced_from.block_id : '') || str(b.id) }
  return str(b.id)
}
/** Got child list of list id: queue child lists inside it with document-order spots (databases queried ahead) */
function notionSeen(C, id, list) {
  const k = C.keyOf.get(notionId(id) || id) || notionNewKey(C)
  let i = 0
  for (const b of list) {
    if (!notionLive(b)) continue
    const bk = k + '.' + notionPos(i++), kid = notionKidsOf(C, b)
    if (b.type === 'child_database') { const bid = notionId(b.id); if (bid) { C.keyOf.set(bid, bk); if (!C.dbs.has(bid)) notionReqAhead(C, '/databases/' + bid) } } // Row key (notionSource)
    if (kid) { C.keyOf.set(notionId(kid) || kid, bk); notionQueue(C, kid, bk) }
  }
  notionPump(C)
}
/** Queue one child list (inserted in key order) */
function notionQueue(C, id, key) {
  if (C.pre.has(id)) return
  const e = { id, key, st: 'q', p: null } // st: q waiting turn · run asking · done received · taken taken
  C.pre.set(id, e)
  let lo = 0, hi = C.preQ.length
  while (lo < hi) { const mid = (lo + hi) >> 1; if (C.preQ[mid].key < key) lo = mid + 1; else hi = mid }
  C.preQ.splice(lo, 0, e)
}
function notionPump(C) {
  while (C.preN < NOTION_PACE.ahead && C.preN + C.preHeld < NOTION_PACE.held && C.preQ.length && !C.signal.aborted) {
    const e = C.preQ.shift()
    if (e.st !== 'q') continue // Reader took it first
    e.st = 'run'
    C.preN++
    const got = () => { if (e.st === 'run') { e.st = 'done'; C.preHeld++ } }
    e.p = notionAll(C, 'GET', `/blocks/${e.id}/children`)
    e.p.then((list) => { got(); notionSeen(C, e.id, list) }, got).finally(() => { C.preN--; notionPump(C) })
  }
}
/** Child list: use ahead-requested if any (failure as-is), else ask now. Re-read same list (synced block copy) asks then */
async function notionKids(C, id) {
  const e = C.pre.get(id)
  if (e && (e.st === 'run' || e.st === 'done')) {
    if (e.st === 'done') C.preHeld--
    const p = e.p
    e.st = 'taken'; e.p = null
    notionPump(C)
    return p
  }
  if (e) e.st = 'taken'
  else C.pre.set(id, { id, key: '', st: 'taken', p: null })
  const list = await notionAll(C, 'GET', `/blocks/${id}/children`)
  notionSeen(C, id, list)
  return list
}
/** Held list no longer used (already read · unreadable page): drop held */
function notionDrop(C, id) {
  const e = C.pre.get(id)
  if (!e || e.st === 'taken') return
  if (e.st === 'done') C.preHeld--
  e.st = 'taken'; e.p = null
  notionPump(C)
}
/** Pre-request non-block query (GET) — databases · data sources. notionReqPre fetches */
function notionReqAhead(C, path) {
  if (C.reqPre.has(path)) return
  const p = notionReq(C, 'GET', path)
  p.catch(() => {})
  C.reqPre.set(path, p)
}
function notionReqPre(C, path) {
  const p = C.reqPre.get(path)
  if (p) { C.reqPre.delete(path); return p }
  return notionReq(C, 'GET', path)
}
/** One block (and children) → offidia blocks in nd.blocks */
async function notionBlock(C, b, ind, nd) {
  const t = str(b.type), v = isObj(b[t]) ? b[t] : {}, out = nd.blocks, label = nd.title || tt('Untitled')
  const add = (type, extra = {}) => {
    const nb = newBlock(type, extra)
    setIndent(nb, ind)
    const col = notionColor(v.color)
    if (col) nb.color = col
    out.push(nb)
    // Blocks to ask comments on: Notion block → first-made offidia block. Child pages · databases asked by that page, synced copy content by original
    if (t !== 'child_page' && t !== 'child_database' && !nd.inSync) { const m = nd.bmap || (nd.bmap = new Map()); if (!m.has(b.id)) m.set(b.id, nb.id) }
    return nb
  }
  const kids = (i = ind + 1) => (b.has_children ? notionBlocks(C, b.id, i, nd) : null)
  const rich = (k = 'rich_text') => notionRich(v[k])
  switch (t) {
    case 'paragraph': add('p', { html: rich() }); return kids()
    case 'heading_1': case 'heading_2': case 'heading_3': case 'heading_4': {
      const nb = add('h' + Math.min(3, +t.slice(-1)), { html: rich() })
      if (v.is_toggleable) nb.toggle = true
      return kids()
    }
    case 'bulleted_list_item': add('bullet', { html: rich() }); return kids()
    case 'numbered_list_item': add('number', { html: rich() }); return kids()
    case 'to_do': add('todo', { html: rich(), ...(v.checked ? { checked: true } : null) }); return kids()
    case 'toggle': add('toggle', { html: rich() }); return kids()
    case 'quote': add('quote', { html: rich() }); return kids()
    case 'callout': add('callout', { html: rich(), icon: (await notionIcon(C, v.icon, label)) || '💡' }); return kids()
    case 'code': { const cap = rich('caption'); add('code', { text: notionPlain(v.rich_text), lang: notionLang(v.language), ...(cap ? { caption: cap } : null) }); return }
    case 'equation': add('equation', { tex: str(v.expression).trim() }); return
    case 'divider': add('divider'); return
    case 'table_of_contents': add('toc'); return
    case 'breadcrumb': add('breadcrumb'); return
    case 'image': {
      const fname = nameOfUrl(v.type === 'file' && isObj(v.file) ? str(v.file.url) : '')
      const src = await notionFileSrc(C, v, 'image', tt('Image in {label}', { label }) + (fname ? ` “${fname}”` : ''))
      if (src) add('image', { src, caption: rich('caption') })
      return
    }
    case 'video': case 'audio': case 'pdf': case 'file': {
      const ext = v.type === 'external' ? httpUrl(isObj(v.external) ? v.external.url : '') : ''
      const em = ext && t !== 'file' ? embedInfo(ext) : null
      if (em && em.kind !== 'link' && !mediaTypeOfUrl(ext)) { add('embed', { url: ext, caption: rich('caption') }); return } // YouTube · Vimeo-like URLs
      const name = str(v.name) || nameOfUrl(ext || str(isObj(v.file) ? v.file.url : ''))
      const src = await notionFileSrc(C, v, 'file', tt('{kind} in {label}', { label, kind: MEDIA_META[t].label }) + (name ? ` “${name}”` : ''))
      if (src) add(t, { src, name, caption: rich('caption') })
      return
    }
    case 'bookmark': case 'link_preview': { const url = httpUrl(v.url); if (url) add('bookmark', { url, caption: rich('caption') }); return }
    case 'embed': { const url = httpUrl(v.url); if (url) add('embed', { url, caption: rich('caption') }); return }
    case 'table': {
      const rows = (await notionKids(C, b.id)).filter((r) => isObj(r) && r.type === 'table_row')
        .map((r) => (isObj(r.table_row) && Array.isArray(r.table_row.cells) ? r.table_row.cells : []).map((c) => notionRich(c)))
      if (rows.length) add('table', { rows, ...(v.has_column_header ? { hrow: true } : null), ...(v.has_row_header ? { hcol: true } : null) })
      return
    }
    case 'column_list': return notionColumns(C, b, ind, nd)
    case 'column': return kids(ind) // Column met outside columns: content only
    case 'child_page': { const c = await notionPage(C, b.id, nd.nid, str(v.title)); if (c) add('page', { page: c.id }); return }
    case 'child_database': {
      for (const d of await notionDatabase(C, b.id, nd.nid, str(v.title))) {
        if (d.link) add('database', { nlink: d.link, nviews: d.views, nlabel: tt('{page} › Linked view', { page: label }) })
        else if (d.full) add('page', { page: d.id })
        else add('database', { db: d.id })
      }
      return
    }
    case 'link_to_page': {
      const nid = notionId(v.page_id || v.database_id)
      if (nid) add('p', { html: `<a data-notion="${nid}">${escapeHtml(notionTitleById(C, nid) || tt('Untitled'))}</a>` })
      return
    }
    case 'synced_block': {
      // Original (no synced_from) and copy share bundle id. Copy also pre-reads original content (for original unreadable) — syncEnforce aligns on overlap
      const from = notionId(isObj(v.synced_from) ? v.synced_from.block_id : '')
      const head = add('synced', { sync: `s-n${C.salt}-${from || notionId(b.id)}` })
      if (from) delete head.orig
      if (from) {
        nd.inSync = (nd.inSync || 0) + 1
        try { await notionBlocks(C, from, ind + 1, nd) } catch (e) { if (!notionSkippable(e)) throw e; await kids() } finally { nd.inSync-- }
      } else await kids()
      return
    }
    case 'tab': return kids(ind)
    case 'template': C.skipped.push(tt("{label} — template buttons aren't imported", { label })); return
    default:
      C.skipped.push(tt("{label} — block that can't be imported ({type})", { label, type: t === 'unsupported' ? str(v.block_type) || t : t || '?' }))
      return kids(ind) // Keep inner content
  }
}
/** Columns: columns block only when 2~5 columns and not too deep (else flatten column contents in order). Width ratios (sum 1) → column w (default 1) */
async function notionColumns(C, b, ind, nd) {
  const cols = (await notionKids(C, b.id)).filter((c) => isObj(c) && c.type === 'column')
  if (cols.length < 2 || cols.length > 5 || ind > 4) { for (const c of cols) if (c.has_children) await notionBlocks(C, c.id, ind, nd); return }
  const at = (type, i, extra) => { const nb = newBlock(type, extra); setIndent(nb, i); nd.blocks.push(nb); return nb }
  at('columns', ind)
  for (const c of cols) {
    const cb = at('column', ind + 1), r = Number(isObj(c.column) ? c.column.width_ratio : 0)
    if (r > 0 && Math.abs(r * cols.length - 1) > 0.01) cb.w = Math.round(r * cols.length * 1000) / 1000
    const n0 = nd.blocks.length
    if (c.has_children) await notionBlocks(C, c.id, ind + 2, nd)
    if (nd.blocks.length === n0) at('p', ind + 2, { html: '' }) // Empty column also keeps spot
  }
}
async function notionDatabase(C, dbId, parentNid, title0 = '') {
  dbId = notionId(dbId)
  if (!dbId) return []
  if (C.dbs.has(dbId)) { const list = C.dbs.get(dbId); for (const d of list) notionAdopt(d, parentNid); return list }
  const list = []
  C.dbs.set(dbId, list)
  let db
  try { db = await notionReqPre(C, '/databases/' + dbId) } catch (e) {
    if (!notionSkippable(e)) throw e
    C.skipped.push(tt("{title} — couldn't read it. It isn't connected to the integration, or it's a linked view of another database", { title: title0 || tt('Database') }))
    return list
  }
  if (!notionLive(db)) return list
  const srcs = (Array.isArray(db.data_sources) ? db.data_sources : []).filter((s) => isObj(s) && notionId(s.id))
  for (const s of srcs) if (!C.nodes.has(notionId(s.id))) notionReqAhead(C, '/data_sources/' + notionId(s.id)) // Together while reading views
  const views = await notionViewsOf(C, dbId) // null: views unread (then one table view)
  const mine = new Set(srcs.map((s) => notionId(s.id)))
  const own = (sid) => (views || []).filter((v) => notionId(v.data_source_id) === sid)
  const foreign = (views || []).filter((v) => { const sid = notionId(v.data_source_id); return sid && !mine.has(sid) })
  for (const s of srcs) {
    const sid = notionId(s.id)
    // Linked-view container holds empty data source with no views ("New database"): not imported
    if (foreign.length && !own(sid).length) continue
    const nd = await notionSource(C, s.id, parentNid, db, srcs.length > 1 ? str(s.name) : '')
    if (!nd) continue
    if (views) nd.nviews = own(sid)
    list.push(nd)
  }
  if (foreign.length && list.length) {
    // View showing another database inside original database: offidia databases show only own rows
    const title = notionTitleOf(db) || title0 || tt('Database')
    for (const v of foreign) C.skipped.push(tt("{db} › View “{view}” — views that show another database couldn't be imported", { db: title, view: str(v.name) || '?' }))
  } else if (foreign.length) {
    // Linked view: one linked block. Original may differ per tab (view) (in Notion tab order, view db is that tab original)
    list.push({ link: [...new Set(foreign.map((v) => notionId(v.data_source_id)))], views: foreign })
  }
  return list
}
/** Views of database (container) (GET /views → one by one GET /views/{id}). Null if unread */
async function notionViewsOf(C, dbId) {
  let items
  try { items = await notionAll(C, 'GET', '/views?database_id=' + dbId) } catch (e) { if (!notionSkippable(e)) throw e; return null }
  const ids = items.map((it) => notionId(isObj(it) ? it.id : '')).filter(Boolean), out = new Array(ids.length)
  await notionPool(C, ids.map((_, i) => i), NOTION_PACE.ahead, async (i) => { // Views asked together (order kept)
    try { const v = await notionReq(C, 'GET', '/views/' + ids[i]); if (isObj(v) && v.object === 'view') out[i] = v } catch (e) { if (!notionSkippable(e)) throw e }
  })
  return out.filter(Boolean)
}
/** Originals pointed by linked views not yet read: read that database as top item (original connected to integration) */
async function notionLinkSources(C) {
  const tried = new Set()
  for (;;) {
    const want = []
    for (const nd of C.order) for (const b of nd.blocks) if (b.nlink) for (const sid of b.nlink) if (!C.nodes.has(sid) && !tried.has(sid)) { tried.add(sid); want.push([b, sid]) }
    if (!want.length) return
    for (const [b, sid] of want) {
      if (C.nodes.has(sid)) continue
      let db = notionId(C.sources.has(sid) && isObj(C.sources.get(sid).parent) ? C.sources.get(sid).parent.database_id : '')
      if (!db) try { const ds = await notionReq(C, 'GET', '/data_sources/' + sid); db = notionId(isObj(ds.parent) ? ds.parent.database_id : '') } catch (e) { if (!notionSkippable(e)) throw e }
      if (db) await notionDatabase(C, db, null)
      if (!C.nodes.has(sid)) C.skipped.push(tt("{label} — couldn't read the source database. Connect the source database to the integration too", { label: b.nlabel || tt('Linked view') }))
    }
  }
}
/** One data source → database node and row nodes. File properties · relations over 25 read now (file URLs expire soon) */
async function notionSource(C, dsId, parentNid, db, name) {
  dsId = notionId(dsId)
  const had = C.nodes.get(dsId)
  if (had) { notionAdopt(had, parentNid); return had }
  let ds
  try { ds = await notionReqPre(C, '/data_sources/' + dsId) } catch (e) { if (!notionSkippable(e)) throw e; C.skipped.push(`${name || notionTitleOf(db) || tt('Database')} — ${e.message}`); return null }
  const title = [notionTitleOf(db || ds), name].filter(Boolean).join(' · ') || tt('Untitled')
  const nd = notionNode(C, 'db', dsId, parentNid, title)
  nd.full = !!db && db.is_inline === false // Full-page database: link only on parent page (inline spreads table in place)
  nd.schema = isObj(ds.properties) ? ds.properties : {}
  await notionTick(C, title)
  await notionLook(C, nd, db || ds)
  let rows = []
  try { rows = await notionAll(C, 'POST', `/data_sources/${dsId}/query`, {}, (n) => notionTick(C, tt('{title} ({n} rows)', { title, n }), 0)) } catch (e) {
    if (!notionSkippable(e)) throw e
    C.skipped.push(tt("{title} — couldn't read the rows ({error})", { title, error: e.message }))
  }
  nd.rows = []
  for (const r of rows) {
    if (!notionLive(r) || r.object !== 'page') continue
    const rid = notionId(r.id)
    let rn = C.nodes.get(rid)
    if (rn) { if (!rn.root || rn.kind !== 'page') continue; rn.kind = 'row'; rn.root = false; rn.parentNid = dsId } // Row first read as top item
    else { rn = notionNode(C, 'row', rid, dsId, notionTitleOf(r)); rn.fresh = true }
    rn.raw = r
    nd.rows.push(rn)
  }
  if (C.o.bodies) { // Row bodies (notionBody) also ahead: after database block spot, in row order
    const dk = C.keyOf.get(notionId(db ? db.id : dsId)) || notionNewKey(C)
    nd.rows.forEach((rn, i) => { if (rn.fresh) { C.keyOf.set(rn.nid, dk + '.' + notionPos(i)); notionQueue(C, rn.nid, dk + '.' + notionPos(i)) } })
    notionPump(C)
  }
  await notionPool(C, nd.rows, NOTION_PACE.par, async (rn) => {
    rn.files = {}; rn.rels = {}
    if (rn.fresh) { await notionTick(C, rn.title, 1, 'row'); await notionLook(C, rn, rn.raw) }
    for (const [pname, v] of Object.entries(isObj(rn.raw.properties) ? rn.raw.properties : {})) {
      if (!isObj(v)) continue
      if (v.type === 'files') {
        const list = []
        for (const f of Array.isArray(v.files) ? v.files : []) {
          const fname = str(f && f.name) || nameOfUrl(str(f && f.file && f.file.url) || str(f && f.external && f.external.url)) || tt('File')
          const src = await notionFileSrc(C, f, 'file', `${title} › ${rn.title || tt('Untitled')} › ${fname}`)
          if (src) list.push({ name: fname, src })
        }
        rn.files[pname] = list
      } else if (v.type === 'relation' && v.has_more && str(v.id)) {
        try {
          const items = await notionAll(C, 'GET', `/pages/${rn.nid}/properties/${encodeURIComponent(decodeURIComponentSafe(v.id))}`)
          rn.rels[pname] = items.map((x) => notionId(isObj(x) && isObj(x.relation) ? x.relation.id : '')).filter(Boolean)
        } catch (e) { if (!notionSkippable(e)) throw e }
      }
    }
    for (const v of Object.values(isObj(rn.raw.properties) ? rn.raw.properties : {})) if (isObj(v) && v.type === 'people') for (const u of Array.isArray(v.people) ? v.people : []) notionUser(C, u) // Names · faces
    if (rn.fresh && C.o.bodies) { await notionBody(C, rn); await notionComments(C, rn) }
    rn.done = true
    C.stats.rows++
  })
  nd.done = true
  C.stats.dbs++
  return nd
}
const decodeURIComponentSafe = (s) => { try { return decodeURIComponent(s) } catch { return s } }

// ---- Inserting: nodes → pages ----
function notionOpts(list) { return (Array.isArray(list) ? list : []).filter(isObj).map((o) => ({ id: uid('o'), name: str(o.name), color: notionOptColor(o.color), nid: str(o.id) })) }
/** Status group (todo · in progress · done) → option group. Recognized by name, else by position (first todo, last done) */
function notionStatusOpts(cfg) {
  const opts = notionOpts(cfg.options), groups = (Array.isArray(cfg.groups) ? cfg.groups : []).filter(isObj)
  groups.forEach((g, gi) => {
    const nm = str(g.name).toLowerCase()
    const grp = /complete|done|Done/.test(nm) ? 'done' : /progress|doing|in progress/.test(nm) ? 'doing' : /to.?do|not started|start|to-do/.test(nm) ? 'todo'
      : gi === 0 ? 'todo' : gi === groups.length - 1 ? 'done' : 'doing'
    for (const oid of Array.isArray(g.option_ids) ? g.option_ids : []) { const o = opts.find((x) => x.nid === oid); if (o) o.group = grp }
  })
  return opts
}
/** Option value ({ id, name, color }) → property option id. Appended if absent */
function notionOptId(p, o) {
  if (!isObj(o)) return ''
  const name = str(o.name)
  let hit = (o.id && p.options.find((x) => x.nid === o.id)) || p.options.find((x) => x.name === name)
  if (!hit) { if (!name) return ''; hit = { id: uid('o'), name, color: o.color ? notionOptColor(o.color) : nextOptColor(p) }; p.options.push(hit) }
  return hit.id
}
/** First pass: schema → properties (relations · rollups kept as text, linked in second pass) */
function notionDbProps(C, nd) {
  const props = [], conv = new Map() // Notion property name → { p, how, cfg, sid }
  const sample = (name, pick) => { for (const r of nd.rows || []) { const v = isObj(r.raw.properties) ? r.raw.properties[name] : null; const x = isObj(v) ? pick(v) : ''; if (x) return x } return '' }
  /** Are all (at least one) text-formula values Notion date texts */
  const textDates = (name) => {
    let n = 0
    for (const r of nd.rows || []) {
      const v = isObj(r.raw.properties) ? r.raw.properties[name] : null, f = isObj(v) && isObj(v.formula) ? v.formula : null
      const x = f && f.type === 'string' ? str(f.string).trim() : ''
      if (!x) continue
      if (!notionTextDate(x)) return false
      n++
    }
    return n > 0
  }
  for (const [name, s] of Object.entries(nd.schema)) {
    if (!isObj(s)) continue
    const t = str(s.type), cfg = isObj(s[t]) ? s[t] : {}
    let how = t
    const p = { id: t === 'title' ? 'title' : uid('c'), name: str(s.name) || name, type: 'text' }
    switch (t) {
      case 'title': p.type = 'title'; break
      case 'number': p.type = 'number'; p.format = NOTION_NUM[cfg.format] || 'number'; break
      case 'select': case 'multi_select': p.type = t; p.options = notionOpts(cfg.options); break
      case 'status': p.type = 'status'; p.options = notionStatusOpts(cfg); break
      case 'date': case 'checkbox': case 'url': case 'email': case 'files': case 'created_time': case 'last_edited_time': p.type = t; break
      case 'phone_number': p.type = 'phone'; break
      case 'people': p.type = 'person'; break
      case 'created_by': case 'last_edited_by': p.type = t; break // Read row page by · editor
      case 'unique_id': p.type = 'unique_id'; p.prefix = cleanPrefix(cfg.prefix); p.next = 1; break
      case 'formula': {
        const ft = sample(name, (v) => (isObj(v.formula) ? str(v.formula.type) : ''))
        if (ft === 'string' && textDates(name)) { p.type = 'date'; how = 'formuladate' } else p.type = { number: 'number', boolean: 'checkbox', date: 'date' }[ft] || 'text'
        break
      }
      case 'rollup': p.type = { number: 'number', date: 'date' }[sample(name, (v) => (isObj(v.rollup) ? str(v.rollup.type) : ''))] || 'text'; break
      case 'button': C.skipped.push(tt("{page} › {prop} — button properties aren't imported", { page: nd.title, prop: p.name })); continue
      default: break // Text · relation (second pass) · checkbox · place · unknown types
    }
    props.push(p)
    conv.set(name, { p, how, cfg, sid: str(s.id) })
  }
  nd.props = props
  nd.conv = conv
}
/** Schema property: by id (ignore percent-encoding diffs), else by name */
function notionConvBy(nd, sid, name) {
  const xs = [...nd.conv.values()], dec = decodeURIComponentSafe(sid)
  return (sid && xs.find((x) => x.sid === sid || decodeURIComponentSafe(x.sid) === dec)) || (name && xs.find((x) => x.p.name === name)) || null
}
/** Second pass: relation whose target database also comes → relation (pair if bidirectional), rollup via that relation → rollup */
function notionDbLinks(C, nds) {
  for (const nd of nds) for (const x of nd.conv.values()) {
    if (x.how !== 'relation') continue
    const target = C.nodes.get(notionId(x.cfg.data_source_id))
    if (!target || target.kind !== 'db') { x.how = 'reltext'; continue }
    x.target = target
    Object.assign(x.p, { type: 'relation', db: target.id })
    const dual = isObj(x.cfg.dual_property) ? x.cfg.dual_property : null
    const mate = dual && target.conv ? notionConvBy(target, str(dual.synced_property_id), str(dual.synced_property_name)) : null
    if (mate) x.p.pair = mate.p.id
  }
  for (const nd of nds) for (const x of nd.conv.values()) {
    if (x.how !== 'rollup') continue
    const rel = notionConvBy(nd, str(x.cfg.relation_property_id), str(x.cfg.relation_property_name))
    const tgt = rel && rel.how === 'relation' ? notionConvBy(rel.target, str(x.cfg.rollup_property_id), str(x.cfg.rollup_property_name)) : null
    const calc = NOTION_ROLLUP[str(x.cfg.function)]
    if (!tgt || !calc) { x.how = 'rollstatic'; continue } // No target or unknown calculation: use Notion-calculated value
    Object.assign(x.p, { type: 'rollup', rel: rel.p.id, target: tgt.p.id, calc, format: 'number' })
  }
}
/** One row property value */
function notionRowProps(C, nd, rn) {
  const out = {}, P = isObj(rn.raw.properties) ? rn.raw.properties : {}
  const rowIds = (name, v) => ((rn.rels && rn.rels[name]) || (Array.isArray(v.relation) ? v.relation : []).map((r) => notionId(r && r.id))).filter(Boolean)
  for (const [name, x] of nd.conv) {
    const v = P[name], p = x.p
    if (!isObj(v)) continue
    let val
    switch (x.how) {
      case 'title': case 'created_time': case 'last_edited_time': case 'created_by': case 'last_edited_by': case 'rollup': continue // Title · times · creators/editors are page fields, rollups calculated
      case 'rich_text': val = notionPlain(v.rich_text); break
      case 'number': val = typeof v.number === 'number' && Number.isFinite(v.number) ? v.number : undefined; break
      case 'select': case 'status': val = notionOptId(p, v[x.how]); break
      case 'multi_select': val = (Array.isArray(v.multi_select) ? v.multi_select : []).map((o) => notionOptId(p, o)).filter(Boolean); break
      case 'people': val = [...new Set((Array.isArray(v.people) ? v.people : []).map((u) => C.member(notionUser(C, u))).filter(Boolean))]; break
      case 'date': val = notionDateVal(v.date); break
      case 'checkbox': val = v.checkbox === true; break
      case 'url': case 'email': case 'phone_number': val = str(v[x.how]); break
      case 'files': val = rn.files ? rn.files[name] : undefined; break
      case 'unique_id': val = isObj(v.unique_id) && Number.isInteger(v.unique_id.number) && v.unique_id.number > 0 ? v.unique_id.number : undefined; break
      case 'relation': val = [...new Set(rowIds(name, v).map((i) => C.nodes.get(i)).filter((t) => t && t.kind === 'row' && t.parentNid === x.target.nid).map((t) => t.id))]; break
      case 'reltext': val = rowIds(name, v).map((i) => notionTitleById(C, i)).filter(Boolean).join(', '); break
      case 'formula': val = notionFormulaVal(v.formula); break
      case 'formuladate': val = notionTextDate(isObj(v.formula) ? v.formula.string : ''); break
      case 'rollstatic': val = notionRollupVal(C, v.rollup); break
      default: val = notionPropText(C, v)
    }
    // Formula · calculated values only when matching property type (result type can differ per row)
    if (p.type === 'number' && typeof val !== 'number') val = undefined
    else if (p.type === 'checkbox') val = val === true
    else if (p.type === 'date' && typeof val !== 'string') val = undefined
    else if (p.type === 'text' && val !== undefined && typeof val !== 'string') val = val === true ? '✓' : val === false ? '' : String(val)
    if (val === undefined || val === '' || val === false || (Array.isArray(val) && !val.length)) continue
    out[p.id] = val
  }
  return out
}
// ---- Views: Notion views (GET /views/{id}) → offidia views ----
const NOTION_VIEW_TYPE = { table: 'table', board: 'board', list: 'list', gallery: 'gallery', calendar: 'calendar', timeline: 'timeline', chart: 'chart', form: 'form' }
const NOTION_TL_UNIT = { hours: 'day', day: 'day', week: 'week', bi_week: 'week', month: 'month', quarter: 'quarter', year: 'year', '5_years': 'year' }
const NOTION_GROUP_BY = { relative: 'relative', day: 'day', week: 'week', month: 'month', year: 'year' }
const NOTION_TEXT_OPS = { contains: 'contains', does_not_contain: 'not_contains', equals: 'is', does_not_equal: 'is_not', starts_with: 'starts' }
const NOTION_NUM_OPS = { equals: 'eq', does_not_equal: 'ne', greater_than: 'gt', less_than: 'lt', greater_than_or_equal_to: 'ge', less_than_or_equal_to: 'le' }
const NOTION_DATE_OPS = { equals: 'is', before: 'before', after: 'after', on_or_before: 'on_before', on_or_after: 'on_after' }
// Valueless period op → [from this day, to this day]
const NOTION_DATE_SPAN = { past_week: ['one_week_ago', 'today'], next_week: ['today', 'one_week_from_now'], past_month: ['one_month_ago', 'today'],
  next_month: ['today', 'one_month_from_now'], past_year: ['one_year_ago', 'today'], next_year: ['today', 'one_year_from_now'] }
/** Status group name → offidia status group */
function notionStatusGroup(name) {
  const nm = str(name).toLowerCase()
  return /complete|done|Done/.test(nm) ? 'done' : /progress|doing|in progress/.test(nm) ? 'doing' : /to.?do|not started|start|to-do/.test(nm) ? 'todo' : ''
}
/** One condition: property p, Notion filter type key (key) and below { op: value } → offidia condition (or group). Null if unmovable */
function notionCond(C, p, key, c) {
  if (!isObj(c)) return null
  const [op, val] = Object.entries(c)[0] || []
  const one = (o, value = '') => ({ prop: p.id, op: o, value })
  if (op === 'is_empty') return one('empty')
  if (op === 'is_not_empty') return one('not_empty')
  const any = (vals, o) => { const xs = vals.map((x) => one(o, x)); return xs.length === 1 ? xs[0] : { group: /not/.test(o) ? 'and' : 'or', items: xs } }
  if (key === 'relation') { // Relations filtered by linked row titles (relations · relations moved as text both)
    const t = (op === 'contains' || op === 'does_not_contain') && notionTitleById(C, notionId(val))
    return t ? one(op === 'contains' ? 'contains' : 'not_contains', t) : null
  }
  if (key === 'people' || key === 'created_by' || key === 'last_edited_by') { // Person: Notion user id → member ("me" cannot be moved)
    const nid = (op === 'contains' || op === 'does_not_contain') && notionId(val)
    return nid ? one(op === 'contains' ? 'has' : 'has_not', C.member(nid)) : null
  }
  switch (opKind(p.type)) {
    case 'checkbox': return typeof val === 'boolean' && (op === 'equals' || op === 'does_not_equal') ? one(val === (op === 'equals') ? 'checked' : 'unchecked') : null
    case 'number': return NOTION_NUM_OPS[op] && typeof val === 'number' && Number.isFinite(val) ? one(NOTION_NUM_OPS[op], val) : null
    case 'option': case 'multi': {
      const multi = opKind(p.type) === 'multi'
      const o = multi ? { contains: 'has', does_not_contain: 'has_not' }[op] : { equals: 'is', does_not_equal: 'is_not', group_equals: 'is', group_does_not_equal: 'is_not' }[op]
      if (!o) return null
      const ids = (Array.isArray(val) ? val : [val]).map((nm) => {
        const hit = !/^group_/.test(op) && (p.options || []).find((x) => x.name === str(nm))
        if (hit) return hit.id
        const g = p.type === 'status' && notionStatusGroup(nm) // 2026-03-11 also accepts status group names
        return g ? 'g:' + g : ''
      })
      return ids.length && ids.every(Boolean) ? any(ids, o) : null
    }
    case 'date': {
      if (NOTION_DATE_SPAN[op]) { const [a, b] = NOTION_DATE_SPAN[op]; return { group: 'and', items: [one('on_after', a), one('on_before', b)] } }
      const d = isRelDate(val) ? val : notionDate(val)
      return NOTION_DATE_OPS[op] && d ? one(NOTION_DATE_OPS[op], d) : null
    }
    default: return NOTION_TEXT_OPS[op] && (typeof val === 'string' || typeof val === 'number') && String(val) ? one(NOTION_TEXT_OPS[op], String(val)) : null
  }
}
/** Notion filter → offidia filter node. Unmovable conditions dropped inside "and" (widens result), whole group null inside "or" (dropping one narrows result) */
function notionFilterNode(C, nd, f, lost) {
  if (!isObj(f)) return null
  for (const join of ['and', 'or']) {
    if (!Array.isArray(f[join])) continue
    const items = []
    for (const x of f[join]) {
      const n = notionFilterNode(C, nd, x, lost)
      if (!n) { if (join === 'or') return null; lost.filter = true; continue }
      if (join === 'and' && n.group === 'and') items.push(...n.items); else items.push(n)
    }
    return { group: join, items }
  }
  if (f.timestamp) { const p = nd.props.find((q) => q.type === f.timestamp); return p ? notionCond(C, p, 'date', f[f.timestamp]) : null } // Created · edited times
  const x = notionConvBy(nd, str(f.property), str(f.property)), p = x && nd.props.includes(x.p) ? x.p : null
  const key = Object.keys(f).find((k) => k !== 'property' && k !== 'type' && isObj(f[k])) || ''
  let c = f[key]
  if (key === 'formula' && isObj(c)) c = Object.values(c).find(isObj) || null
  if (key === 'rollup' && isObj(c)) {
    const k2 = ['any', 'every', 'number', 'date'].find((k) => isObj(c[k]))
    c = k2 ? c[k2] : null
    if (c && (k2 === 'any' || k2 === 'every')) c = Object.values(c).find(isObj) || null
  }
  return p ? notionCond(C, p, key, c) : null
}
/** One Notion view → offidia view. Unmoved settings recorded in skipped */
function notionViewOf(C, nd, nv) {
  if (!isObj(nv)) return null
  const cfg = isObj(nv.configuration) ? nv.configuration : {}, lost = {}, name = str(nv.name).trim()
  const P = (ref) => { if (!ref) return null; const x = notionConvBy(nd, str(ref), str(ref)); return x && nd.props.includes(x.p) ? x.p : null }
  let type = NOTION_VIEW_TYPE[str(nv.type)] || 'table'
  if (type !== str(nv.type)) lost.type = true
  const dateOf = (ref) => { const p = P(ref); return p && p.type === 'date' ? p : null }
  if ((type === 'calendar' || type === 'timeline') && !dateOf(cfg.date_property_id || cfg.date_property_name) && !nd.props.some((p) => p.type === 'date')) { type = 'table'; lost.type = true }
  const v = makeView(type, nd.props)
  v.name = name || VIEW_TYPES[type].label
  for (const s of Array.isArray(nv.sorts) ? nv.sorts : []) {
    const p = isObj(s) ? (s.property ? P(s.property) : nd.props.find((q) => q.type === s.timestamp)) : null
    if (p) v.sorts.push({ prop: p.id, desc: s.direction === 'descending' }); else lost.sort = true
  }
  if (isObj(nv.filter)) {
    const top = notionFilterNode(C, nd, nv.filter, lost)
    if (!top) lost.filter = true
    else if (top.group) { v.filters = top.items; if (top.group === 'or') v.filterOp = 'or' } else v.filters = [top]
  }
  // Visible properties · column order · widths. Tables hide only properties turned off in list; cards (board · gallery · list …) show only on properties
  const list = (Array.isArray(cfg.properties) ? cfg.properties : []).filter(isObj)
  if (list.length) {
    const seen = new Set(), shown = new Set(), order = []
    for (const x of list) {
      const p = P(x.property_id || x.property_name)
      if (!p || seen.has(p.id)) continue
      seen.add(p.id); order.push(p.id)
      if (x.visible !== false) shown.add(p.id)
      if (type === 'table' && Number.isFinite(x.width)) v.widths[p.id] = Math.round(x.width)
    }
    v.hidden = nd.props.filter((p) => p.type !== 'title' && !shown.has(p.id) && (type !== 'table' || seen.has(p.id))).map((p) => p.id)
    if (order.length > 1) v.order = order
  }
  const grp = (g) => {
    const p = isObj(g) && P(g.property_id || g.property_name)
    if (!p) return null
    const c = {}
    if (g.group_by === 'group' && p.type === 'status') c.by = 'group'
    else if (NOTION_GROUP_BY[g.group_by] && p.type === 'date') c.by = NOTION_GROUP_BY[g.group_by]
    if (Number(g.range_size) > 0) c.step = Number(g.range_size)
    const so = isObj(g.sort) ? g.sort.type : ''
    if (so === 'ascending') c.sort = 'asc'; else if (so === 'descending') c.sort = 'desc'
    if (g.hide_empty_groups === true) c.hideEmpty = true
    return { p, c }
  }
  const g = grp(cfg.group_by)
  if (g) { v.group = g.p.id; if (Object.keys(g.c).length) v.groupCfg = g.c }
  else { if (isObj(cfg.group_by)) lost.group = true; if (type !== 'board') delete v.group }
  const sg = type === 'board' && g ? grp(cfg.sub_group_by) : null
  if (sg && sg.p.id !== v.group) { v.subGroup = sg.p.id; if (Object.keys(sg.c).length) v.subGroupCfg = sg.c }
  if (type === 'board' && !v.group) { v.type = type = 'table'; v.name = name || VIEW_TYPES.table.label; lost.type = true }
  if (type === 'calendar' || type === 'timeline') { const d = dateOf(cfg.date_property_id || cfg.date_property_name); if (d) v.date = d.id }
  if (type === 'timeline') {
    const end = dateOf(cfg.end_date_property_id || cfg.end_date_property_name), zoom = isObj(cfg.preference) ? str(cfg.preference.zoom_level) : ''
    const cols = (Array.isArray(cfg.table_properties) ? cfg.table_properties : []).filter((x) => isObj(x) && x.visible !== false).map((x) => P(x.property_id || x.property_name)).filter((p) => p && p.type !== 'title').map((p) => p.id)
    v.timeline = { unit: NOTION_TL_UNIT[zoom] || 'month', cols: [...new Set(cols)], ...(end && end.id !== v.date ? { end: end.id } : null), ...(cfg.show_table === false ? { table: false } : null) }
  }
  if (type === 'gallery') {
    const cv = isObj(cfg.cover) ? cfg.cover : null, cp = cv && cv.type === 'property' ? P(cv.property_id) : null
    if (cp && cp.type === 'files') v.cover = cp.id
    if (cfg.cover_size === 'small' || cfg.cover_size === 'large') v.card = cfg.cover_size
  }
  const what = [lost.filter && tt('Filter'), lost.sort && tt('Sort'), lost.group && tt('Group')].filter(Boolean)
  const where = tt('{db} › View “{view}”', { db: nd.title || tt('Database'), view: v.name })
  if (lost.type) C.skipped.push(tt("{where} — Notion's {type} view was imported as a {to} view", { where, type: str(nv.type) || '?', to: VIEW_TYPES[type].label }))
  if (what.length) C.skipped.push(tt("Some conditions of {where} couldn't be imported ({what})", { where, what: what.join(' · ') }))
  return v
}
/** Insert read nodes into document — single undo. Returns: first opened page id */
/** Read nodes → pages (not yet inserted into document). Top item parent is o.parent */
function notionBuild(C, o) {
  const nodes = C.order
  if (!nodes.length) return null
  const dbs = nodes.filter((nd) => nd.kind === 'db')
  // Members: Notion users → this document members (earlier-imported same person → that member). Only referenced people added (putPeople below)
  const had = new Map(peopleOf().filter((x) => x.notion).map((x) => [x.notion, x.id])), mem = new Map()
  C.member = (nid) => { if (!nid) return ''; if (!mem.has(nid)) mem.set(nid, had.get(nid) || uid('u')); return mem.get(nid) }
  for (const nd of dbs) notionDbProps(C, nd)
  notionDbLinks(C, dbs)
  // Notion links · mentions → page mentions (imported pages) or Notion URLs. Person mentions → member mentions
  const target = (nid) => C.nodes.get(nid) || (C.dbs.get(nid) || []).map((d) => (d.link ? d.link.map((x) => C.nodes.get(x)).find(Boolean) : d)).find(Boolean) || null // Linked view → its (first) original
  const fix = (html) => {
    if (!str(html).includes('data-notion') && !str(html).includes('data-nuser')) return html
    const d = INERT.createElement('div')
    d.innerHTML = html
    for (const sp of d.querySelectorAll('span[data-nuser]')) {
      const nid = sp.getAttribute('data-nuser'), t = sp.textContent.replace(/^@/, '').trim()
      if (t && t !== 'Anonymous') notionUser(C, { id: nid }, t) // Without permission Notion writes "@Anonymous"
      sp.removeAttribute('data-nuser')
      sp.setAttribute('data-person', C.member(nid))
    }
    for (const a of d.querySelectorAll('a[data-notion]')) {
      const nid = a.getAttribute('data-notion'), t = target(nid)
      a.removeAttribute('data-notion')
      if (t) { a.setAttribute('href', '#p/' + t.id); a.setAttribute('data-page', t.id); a.textContent = t.title || tt('Untitled') }
      else a.setAttribute('href', notionUrl(nid))
    }
    return d.innerHTML
  }
  const pages = nodes.map((nd) => {
    const page = { id: nd.id, title: nd.title, icon: nd.icon || '', parent: null, created: nd.created || nowIso(), blocks: [] }
    if (nd.updated) page.updated = nd.updated
    if (nd.cover) page.cover = nd.cover
    if (nd.by) page.by = C.member(nd.by)
    if (nd.editor) page.editor = { id: C.member(nd.editor), at: page.updated || page.created } // Edited in this app → at mismatches and drops (pageEditor)
    if (nd.cms && nd.cms.length) {
      page.comments = nd.cms.map((t) => ({ id: uid('cm'), ...(t.block ? { block: t.block } : null),
        items: t.items.map((c) => ({ id: uid('ci'), text: c.text, created: c.created || nowIso(), ...(c.by ? { by: C.member(c.by) } : null) })) }))
      C.stats.comments += page.comments.reduce((n, t) => n + t.items.length, 0)
    }
    page.blocks = nd.blocks.map((b) => normalizeBlock(mapBlockHtml(b, fix), b.id))
    tidyColumns(page.blocks)
    normalizePageLook(page)
    nd.page = page
    return page
  })
  for (const nd of nodes) {
    const par = nd.parentNid ? C.nodes.get(nd.parentNid) : null
    nd.page.parent = par ? par.id : o.parent
  }
  // Break parent cycle (not in Notion trees, but top-item moving needs guard)
  const byId = new Map(pages.map((p) => [p.id, p]))
  for (const p of pages) {
    const seen = new Set([p.id])
    for (let q = byId.get(p.parent); q; q = byId.get(q.parent)) { if (seen.has(q.id)) { p.parent = o.parent; break } seen.add(q.id) }
  }
  for (const nd of dbs) {
    for (const rn of nd.rows) { rn.page.props = notionRowProps(C, nd, rn); if (!rn.page.title) rn.page.title = notionTitleOf(rn.raw) }
    for (const p of nd.props) {
      if (p.options) for (const op of p.options) delete op.nid
      if (p.type === 'unique_id') p.next = Math.max(1, ...nd.rows.map((rn) => Number(rn.page.props[p.id]) || 0)) + 1
    }
    nd.page.blocks = []
    const views = (nd.nviews || []).map((nv) => notionViewOf(C, nd, nv)).filter(Boolean)
    nd.page.db = normalizeDb({ props: nd.props, views: views.length ? views : [makeView('table', nd.props)] })
  }
  // Linked view: points to first tab original database page, view bundle held by block (tab showing other original is view db).
  // Tabs with unread originals dropped; no tabs left → block dropped (recorded in skipped)
  const srcNode = (sid) => { const t = C.nodes.get(notionId(sid)); return t && t.kind === 'db' && t.page && t.page.db ? t : null }
  for (const nd of nodes) {
    if (!nd.page.blocks.some((b) => b.nlink)) continue
    nd.page.blocks = nd.page.blocks.filter((b) => {
      if (!b.nlink) return true
      const nviews = Array.isArray(b.nviews) ? b.nviews : [], first = b.nlink.map(srcNode).find(Boolean)
      delete b.nlink; delete b.nviews; delete b.nlabel
      if (!first) return false
      const views = []
      for (const nv of nviews) {
        const t = srcNode(nv.data_source_id), v = t && notionViewOf(C, t, nv)
        if (v) { v.db = t.page.id; views.push(v) }
      }
      b.db = views.length ? views[0].db : first.page.id
      b.views = normLinkedViews({ db: b.db, views }, (id) => (pages.find((p) => p.id === id) || { db: { props: [] } }).db.props)
      return true
    })
  }
  C.mem = mem // Notion users referenced this import → member ids (notionPeople)
  return pages
}
/** Members referenced by this import (after notionBuild): names · faces · emails as found this time (old values if unknown).
 *  Unknown-name person is nameless member — filled on re-import with permission on */
function notionPeople(C) {
  const people = [...C.mem].map(([nid, id]) => {
    const u = C.users.get(nid) || {}, old = personById(id) || {}, q = { ...old, id, notion: nid, name: u.name || old.name || '' }
    const av = C.avatars.get(nid) || old.avatar
    if (av) q.avatar = av
    if (u.email || old.email) q.email = u.email || old.email
    return q
  })
  C.stats.people = people.length
  C.stats.nameless = people.filter((q) => !q.name).length // People whose names Notion hid (guests · left workspace): summary hints as members…
  if (people.length && C.noUsers && people.some((q) => !q.name)) C.skipped.push(tt('Members — the integration cannot read user information, so some names are unknown. Turn on “Read user information” under Capabilities in the Notion integration settings and import again to fill in the names of the same members'))
  if (C.cmAttach) C.skipped.push(tt('{n} comment attachments were not imported', { n: C.cmAttach }))
  return people
}
/** Insert read things under this document o.parent — single undo. First inserted page id */
function notionApply(C, o) {
  const pages = notionBuild(C, o)
  if (!pages) return null
  const roots = C.order.filter((nd) => nd.page.parent === o.parent && nd.kind !== 'row')
  const people = notionPeople(C)
  endRun()
  checkpoint()
  putPeople(people)
  Object.assign(S.doc.assets, C.assets)
  let at = S.doc.pages.length
  if (o.parent) { const desc = pageDescendants(o.parent); at = S.doc.pages.indexOf(desc.length ? desc[desc.length - 1] : pageById(o.parent)) + 1 }
  S.doc.pages.splice(at, 0, ...pages)
  if (o.parent && !pageById(o.parent).folder) for (const nd of roots) pageById(o.parent).blocks.push(nd.kind === 'db' && !nd.full ? newBlock('database', { db: nd.id }) : newBlock('page', { page: nd.id }))
  touched()
  return roots.length ? roots[0].id : pages[0].id
}

// ---- Run ----
/** Read and insert from chosen top items. pick: { roots, parent, bodies } → summary or null (cancel · failure) */
async function notionRun(C, pick) {
  const target = pageById(pick.parent)
  C.o = { parent: target && !target.db ? target.id : null, bodies: pick.bodies !== false, comments: pick.comments !== false, img: IMPORT_WEBP_LEVELS.includes(pick.img) ? pick.img : 'small' }
  C.budget = DOC_LIMIT.max - docSizeExact() // Size still insertable into this document (doc-split.js)
  if (pick.fresh && C.cache) { try { await notionCacheDrop(C.cache) } catch { C.cache = null } } // From start
  C.estK = notionEstimate(C, pick.roots, C.o.bodies)
  C.est = Math.max(1, C.estK.page + C.estK.row)
  C.pick = pick
  await notionRunSave(C, pick)
  const run = importStart(tt('Importing from Notion'), { onCancel: () => C.ctl.abort(), ...(C.cache ? { label: tt('Stop'), stopping: tt('Stopping…') } : {}), source: () => notionPreviewSource(C) })
  const prog = run.prog
  C.prog = prog
  let first = null
  try {
    await notionUsers(C)
    for (const r of pick.roots) {
      if (r.kind === 'db') { if (r.nid) await notionDatabase(C, r.nid, null, r.title); else await notionSource(C, r.ds, null, null, '') }
      else await notionPage(C, r.nid, null, r.title, r.obj)
    }
    await notionLinkSources(C)
    await notionSettle(C) // Background-received files
    await notionAvatars(C)
    const total = C.size + notionTextLen(C)
    if (total > C.budget) first = await notionSplit(C, run, total) // Cannot all fit this document: split-save to new document, insert remainder
    else {
      await prog.set(tt('Adding to document…'), 0.97)
      Object.assign(C.assets, await notionLoad(C, [...C.afk.keys()]))
      C.o.parent = await importReady(run, C.o.parent)
      first = notionApply(C, C.o)
    }
  } catch (err) {
    if (C.fileErr && (!err || err.name === 'AbortError')) err = C.fileErr // Background file failure stopped reading
    if (!C.signal.aborted) C.ctl.abort() // Background files stop too
    importStop(run)
    const kept = !!C.cache // Read things kept: re-import resumes there
    if (kept) await notionRunSave(C, pick)
    if (err && err.name === 'AbortError') {
      toast(kept ? tt('Notion import stopped. The document was not changed. Import again to resume where it stopped') : tt("Notion import canceled. The document wasn't changed"), 6000)
      return null
    }
    if (err && err.name === 'NotionTooBig') {
      await modal({ title: tt('Too large for one document'), body: h('div', null,
        h('p', null, tt('The imported files reached {size}, so the import stopped before exceeding what one document can hold (about {max}). The document was not changed.', { size: fmtBytes(C.size), max: fmtBytes(C.budget) })),
        h('p', { class: 'x-note' }, tt('Choose stronger image reduction, or split the top-level items and import them into new documents.') + (kept ? ' ' + tt('What was read stays in this browser, so importing again resumes where it stopped.') : ''))) })
      return null
    }
    if (!(err && err.quiet)) console.error(err)
    toast(tt("Couldn't import from Notion: {error}", { error: err && err.message ? err.message : err }) + (kept ? ' · ' + tt('Import again to resume from what was already read') : ''), 8000)
    return null
  }
  if (C.cache) { const c = C.cache; C.cache = null; notionCacheDrop(c).catch(() => { /* Deleted as stale on next open */ }).finally(() => c.db.close()) }
  const kinds = (k) => C.order.filter((nd) => nd.kind === k).length
  const s = { pages: kinds('page'), dbs: kinds('db'), rows: kinds('row'), files: C.stats.files, people: C.stats.people || 0, comments: C.stats.comments }
  const got = [s.pages ? tt('{n} notes', { n: s.pages }) : '', s.dbs ? tt('{n} databases ({rows})', { n: s.dbs, rows: tt('{n} rows', { n: s.rows }) }) : '', s.files ? tt('{n} files', { n: s.files }) : '',
    s.people ? tt('{n} members', { n: s.people }) : '', s.comments ? tt('{n} comments', { n: s.comments }) : ''].filter(Boolean)
  const out = { pages: s.pages, databases: s.dbs, rows: s.rows, files: s.files, people: s.people, comments: s.comments, icons: C.stats.icons, skipped: C.skipped.slice(), requests: C.calls, ...(C.split ? { split: C.split.files.slice() } : {}) }
  const title = got.length ? tt('Notion import complete') : tt('Nothing was imported')
  const summary = (folded) => importSummary(title, h('div', null,
    h('p', null, got.length ? tt('Imported {items}. Undo (Ctrl+Z) once to revert.', { items: got.join(' · ') }) : tt('No importable notes were found.')),
    C.split && C.split.files.length ? h('div', { class: 'x-msg' }, h('p', null, (C.split.dir ? tt('It was too large for one document, so it was split into {n} new documents saved in the ‘{dir}’ folder.', { n: C.split.files.length, dir: C.split.dir })
      : tt('It was too large for one document, so it was split into {n} new documents and downloaded.', { n: C.split.files.length })) + ' ' + tt('In this document, the moved items were replaced with links to those files.')),
      h('ul', null, C.split.files.map((x, i) => h('li', null, `${x} · ${fmtBytes(C.split.sizes[i])}`)))) : null,
    C.stats.icons ? h('p', { class: 'x-msg' }, tt('{n} built-in Notion icons were replaced with similar line icons. Click an icon to pick a different one.', { n: C.stats.icons })) : null,
    C.stats.nameless && !C.noUsers ? h('p', { class: 'x-msg' }, tt("Notion didn't share the names of {n} members, so they came in as ‘Unnamed user’ (guests or people who left the workspace). Fill in names under the document menu › Members…; they stay when you import from Notion again.", { n: C.stats.nameless })) : null,
    C.skipped.length ? h('details', { class: 'x-skip', open: C.skipped.length <= 8 }, h('summary', null, tt('{n} skipped items', { n: C.skipped.length })),
      h('ul', null, C.skipped.slice(0, 300).map((x) => h('li', null, x)))) : null), first, folded)
  await importFinish(run, { title, first, parent: C.o.parent, summary })
  return out
}

/** Size estimate of text to insert (blocks · properties): assets excluded */
function notionTextLen(C) {
  let n = 0
  for (const nd of C.order) n += 300 + JSON.stringify(nd.blocks || []).length + (nd.raw && isObj(nd.raw.properties) ? JSON.stringify(nd.raw.properties).length : 0)
  return n
}
/** All read does not fit this document: offer move to new document (doc-split.js), split-save to folder, insert remainder. First inserted page id.
 *  Closing unchosen equals abort (read things remain, re-import arrives here immediately) */
async function notionSplit(C, run, total) {
  await run.prog.set(tt('Too large for one document — choosing where to split…'), 0.97)
  run.prog.unfold()
  const pages = notionBuild(C, { parent: null })
  const src = { pages, home: pages[0].id, people: notionPeople(C) } // Members: per split document only people it references (offidiaSubset)
  const M = splitModel(src, (k) => C.alen.get(k) || 0)
  const plan = await splitPick(M, { mode: 'import', room: C.budget, fixed: 0, size: total, target: Math.max(0, C.budget - DOC_LIMIT.max * (1 - DOC_LIMIT.part)) })
  if (!plan) throw notionAbort()
  const out = await splitWrite(M, plan, { doc: src, from: splitHere(), prog: run.prog, asset: (keys) => notionLoad(C, keys) })
  if (!out) throw notionAbort()
  C.split = out
  await run.prog.set(tt('Adding to document…'), 0.97)
  const { keep, stubs, away } = splitRest(M, plan, out)
  const list = pages.filter((p) => keep.has(p.id)).map((p) => stubs.get(p.id) || p)
  const sub = splitSubset({ pages: list, home: list[0].id, people: src.people, assets: await notionLoad(C, splitKeys([list, src.people])) }, keep, away, { skipped: [] })
  C.o.parent = await importReady(run, C.o.parent)
  const R = { pages: 0, dbs: 0, rows: 0, templates: 0, emojis: 0, skipped: [], first: null }
  offidiaApply(sub, C.o, R)
  return R.first
}
/** Source for preview during import (importPreview): read nodes (C.order) — child page · database blocks as lines to those nodes */
function notionPreviewSource(C) {
  return {
    assets: C.assets,
    list: () => C.order.map((nd) => ({ id: nd.nid, up: nd.parentNid && C.nodes.has(nd.parentNid) ? nd.parentNid : '', title: nd.title, icon: notionNow(C, nd.icon), kind: nd.kind,
      done: !!nd.done, n: nd.blocks ? nd.blocks.length : 0 })),
    view: (it) => {
      const nd = C.nodes.get(it.id)
      if (!nd || nd.kind === 'db') return []
      const byId = new Map(C.order.map((x) => [x.id, x]))
      return nd.blocks.map((b) => {
        if (b.type === 'page') { const t = byId.get(b.page); return ipvLine(b, (t && t.kind === 'db' ? '🗃️ ' : '📄 ') + (t ? t.title || tt('Untitled') : tt('Sub-note')), t && t.nid) }
        if (b.type === 'database') {
          const t = b.nlink ? b.nlink.map((x) => C.nodes.get(x)).find(Boolean) : byId.get(b.db)
          return ipvLine(b, '🗃️ ' + (t ? (t.title || tt('Untitled')) + (b.nlink ? ' · ' + tt('Linked view') : '') : b.nlabel || tt('Database')), t && t.nid)
        }
        if (typeof b.src === 'string' && b.src.startsWith(NOTION_LATER)) return { ...b, src: notionNow(C, b.src) } // File receiving in background (empty spot if not yet)
        if (b.type === 'callout' && b.icon && b.icon.startsWith(NOTION_LATER)) return { ...b, icon: notionNow(C, b.icon) || '💡' }
        return b
      })
    },
    jump: (it, el) => { const a = el.closest('a[data-notion]'); return a ? a.getAttribute('data-notion') : '' },
  }
}
/** Server-stored Notion token present? (status only, token itself never returns to browser) */
async function notionServerHas() { const r = await mongoApi('/api/settings/notion-token'); return !!(r && r.hasKey) }
/** Dialog flow: secret → picker → import. opt: { parent } */
async function notionImportFlow(opt = {}) {
  if (importBusy()) return null
  if (S.mode !== 'edit') { await enterEdit(); if (S.mode !== 'edit') { toast(tt('Switch to edit mode to import')); return null } }
  let err = ''
  for (;;) {
    const got = await notionTokenDialog(err)
    if (!got) return null
    if (!got.token && !(typeof MONGO !== 'undefined' && MONGO.on && await notionServerHas().catch(() => false))) { err = tt('Enter the internal integration secret'); continue }
    const C = notionCtx(got.token)
    C.prog = importProgress(tt('Connecting to Notion'), () => C.ctl.abort())
    let me
    try {
      me = await notionReq(C, 'GET', '/users/me')
      if (got.token && got.remember && typeof MONGO !== 'undefined' && MONGO.on) {
        let stored = false
        try { await mongoApi('/api/settings/notion-token', { method: 'PUT', json: { token: got.token } }); stored = true } catch { /* keep legacy copy below */ }
        lsSet(NOTION_KEY, stored ? null : { token: got.token })
      } else if (got.token && got.remember) lsSet(NOTION_KEY, { token: got.token }) // file mode: no server, legacy local copy only
      else lsSet(NOTION_KEY, null)
      await notionCacheOpen(C)
      await notionScan(C)
    } catch (e) {
      C.prog.close()
      notionCacheIdle(C)
      if (e && e.name === 'AbortError') return null
      if (e && (e.status === 401 || e.status === 403)) { err = e.message; continue }
      toast(tt("Couldn't connect to Notion: {error}", { error: e && e.message ? e.message : e }), 6000)
      return null
    }
    C.prog.close()
    const pick = await notionPickDialog(C, me, opt)
    if (!pick) { notionCacheIdle(C); return null }
    return notionRun(C, pick)
  }
}
/** Script API: offidia.importNotion({ token, parent?, bodies?, comments?, images?, only?, resume? }) — no dialog (progress window · summary shown).
 *  only: Notion page · database ids to import (all top items integration can see if absent).
 *  images: image shrink 'small' (default) | 'normal' | 'keep' (import-image.js).
 *  resume: false discards responses stored by previous stop, from start (default resume) */
async function notionImportApi(opt = {}) {
  if (!isObj(opt) || !str(opt.token).trim()) throw new Error(tt('importNotion: token is required'))
  if (importBusy()) return null
  if (S.mode !== 'edit') { await enterEdit(); if (S.mode !== 'edit') { toast(tt('Switch to edit mode to import')); return null } }
  const C = notionCtx(str(opt.token).trim())
  C.prog = importProgress(tt('Connecting to Notion'), () => C.ctl.abort())
  await notionCacheOpen(C)
  try { await notionScan(C) } catch (e) {
    C.prog.close()
    notionCacheIdle(C)
    if (!(e && e.name === 'AbortError')) toast(tt("Couldn't connect to Notion: {error}", { error: e && e.message ? e.message : e }), 6000)
    return null
  }
  C.prog.close()
  let roots = C.roots
  if (Array.isArray(opt.only)) {
    roots = []
    for (const id of opt.only.map(notionId).filter(Boolean)) {
      const r = C.roots.find((x) => x.nid === id || x.ds === id)
      if (r) roots.push(r)
      else if (C.sources.has(id)) roots.push({ kind: 'db', nid: notionId(C.sources.get(id).parent && C.sources.get(id).parent.database_id), ds: id, title: notionTitleOf(C.sources.get(id)) })
      else if (C.dbIds.has(id)) roots.push({ kind: 'db', nid: id, title: '' })
      else roots.push({ kind: 'page', nid: id, title: notionTitleById(C, id), obj: C.known.get(id) })
    }
  }
  return notionRun(C, { roots, parent: opt.parent || null, bodies: opt.bodies !== false, comments: opt.comments !== false, img: IMPORT_WEBP_LEVELS.includes(opt.images) ? opt.images : 'small', fresh: opt.resume === false })
}

// ---- Dialog ----
function notionTokenDialog(err) {
  const saved = lsGet(NOTION_KEY, null), had = isObj(saved) ? str(saved.token) : ''
  const inp = h('input', { type: 'password', class: 'cl-key ni-token', value: '', placeholder: 'ntn_…', autocomplete: 'off', spellcheck: 'false',
    'aria-label': tt('Internal integration secret'), 'data-lpignore': 'true', 'data-1p-ignore': 'true' })
  const keep = h('input', { type: 'checkbox', class: 'ni-keep' })
  keep.checked = !!had
  if (had && typeof MONGO !== 'undefined' && MONGO.on && typeof mongoApi === 'function') mongoApi('/api/settings/notion-token', { method: 'PUT', json: { token: had } }).then(() => lsSet(NOTION_KEY, null)).catch(() => { /* keep legacy copy for next try */ })
  const body = h('div', { class: 'x-form cl-form ni-form' },
    h('p', { class: 'x-note' }, tt('The secret is stored encrypted on the server, tied to your sign-in. It is never sent back to the browser. Paste it once, or leave the field empty to use the saved secret.')),
    h('ol', { class: 'cl-steps' },
      h('li', null, h('a', { class: 'cl-link', href: NOTION_HELP, target: '_blank', rel: 'noopener noreferrer' }, tt('Open Notion integrations') + ' ', svgIcon('arrow-up-right')),
        h('p', { class: 'x-note' }, ttParts('Create a new integration. Set the type to {type} and turn on only {cap}.', { type: h('b', null, tt('Internal', null, 'notion')), cap: h('b', null, tt('Read content')) }))),
      h('li', null, ttParts('On the Notion page to import, go to ⋯ › {connect} and add the integration. Its sub-notes and databases are shared too.', { connect: h('b', null, tt('Connect', null, 'notion')) })),
      h('li', null, ttParts("Copy the integration's {secret} and paste it below.", { secret: h('b', null, tt('Internal integration secret')) }))),
    err ? h('p', { class: 'cl-keyerr' }, err) : null,
    h('label', { class: 'cl-field' }, tt('Internal integration secret'), inp),
    h('label', { class: 'x-row' }, h('span', null, tt('Remember on the server')), keep),
    h('p', { class: 'x-note' }, tt('Stored encrypted on the server, tied to your sign-in.')))
  body.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.isComposing || e.target !== inp) return
    e.preventDefault()
    const btn = body.closest('.modal') && body.closest('.modal').querySelector('.acts .primary')
    if (btn) btn.click()
  })
  return modal({ title: tt('Import from Notion'), body, actions: [{ label: tt('Cancel') }, { label: tt('Next'), primary: true, run: () => ({ token: inp.value.trim(), remember: keep.checked }) }],
    onOpen: ({ el }) => { const m = $('.modal', el); if (m) m.classList.add('cl-modal'); inp.focus(); inp.select() } })
}
function notionPickDialog(C, me, opt) {
  const ws = isObj(me) && isObj(me.bot) ? str(me.bot.workspace_name) : ''
  if (!C.roots.length) {
    return modal({ title: tt('No notes to import'), body: h('div', null,
      h('p', null, ws ? tt("The integration ({ws}) can't see any notes.", { ws }) : tt("The integration can't see any notes.")),
      h('p', { class: 'x-note' }, tt('On the Notion page to import, go to ⋯ › Connections, add the integration, and try again.'))) }).then(() => null)
  }
  const saved = lsGet(NOTION_OPT_KEY, {}), cur = curPage(), run = C.cache && C.cache.run
  const was = run && Array.isArray(run.roots) ? new Set(run.roots) : null // Choices of previous stopped import
  const boxes = C.roots.map((r) => h('input', { type: 'checkbox', checked: was ? was.has(notionRootKey(r)) : true }))
  const all = h('input', { type: 'checkbox', checked: true, 'aria-label': tt('Select all') })
  const count = h('span', null)
  const paint = () => { const n = boxes.filter((b) => b.checked).length; count.textContent = tt('{n} of {total} selected', { n, total: boxes.length }); all.checked = n === boxes.length; all.indeterminate = n > 0 && n < boxes.length }
  all.addEventListener('change', () => { for (const b of boxes) b.checked = all.checked; paint() })
  for (const b of boxes) b.addEventListener('change', paint)
  paint()
  const list = h('div', { class: 'ni-list' }, C.roots.map((r, i) => h('label', { class: 'ni-item' }, boxes[i],
    h('span', { class: 'ni-ic' }, iconNode(r.icon || (r.kind === 'db' ? 'icon:table' : defaultPageIcon()))),
    h('span', { class: 'ni-name' }, r.title || tt('Untitled')),
    h('span', { class: 'ni-kind' }, r.kind === 'db' ? tt('Database') : tt('Note', null, 'kind')))))
  const where = h('select', null, h('option', { value: '' }, tt('As top-level notes')), cur && !cur.db ? h('option', { value: cur.id }, tt('As sub-notes of “{title}”', { title: cur.title || tt('Untitled') })) : null)
  where.value = opt.parent && cur && opt.parent === cur.id && !cur.db ? cur.id : ''
  const bodies = h('input', { type: 'checkbox' }), comments = h('input', { type: 'checkbox' })
  bodies.checked = run ? run.bodies !== false : saved.bodies !== false
  comments.checked = run ? run.comments !== false : saved.comments !== false
  const img = h('select', { class: 'ni-img' }, h('option', { value: 'small' }, tt('Reduce to WebP (recommended)')), h('option', { value: 'normal' }, tt('Reduce to WebP slightly')), h('option', { value: 'keep' }, tt("Don't reduce")))
  img.value = run && IMPORT_WEBP_LEVELS.includes(run.img) ? run.img : IMPORT_WEBP_LEVELS.includes(saved.img) ? saved.img : 'small'
  const resume = h('input', { type: 'checkbox', class: 'ni-resume', checked: true })
  const when = run ? new Date(Number(run.upd)).toLocaleString(UI_LOCALE, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : ''
  const body = h('div', { class: 'x-form cl-form ni-form' },
    h('p', { class: 'x-note' }, (ws ? `${ws} · ` : '') + tt('The integration can see {n} top-level items. Sub-notes, databases and images under the selected items are imported too.', { n: C.roots.length })),
    run ? h('div', { class: 'ni-again' },
      h('p', null, tt('An import stopped on {when}.', { when }) + (run.n > 0 && run.est > 0 ? ' ' + tt('{n} of {total} items were read.', { n: Math.min(run.n, run.est).toLocaleString(UI_LOCALE), total: run.est.toLocaleString(UI_LOCALE) }) : '')
        + ' ' + tt('{res} saved responses and {files} files will be reused, and reading resumes where it stopped.', { res: C.cache.res.toLocaleString(UI_LOCALE), files: C.cache.files.size.toLocaleString(UI_LOCALE) })),
      h('label', { class: 'x-row' }, h('span', null, tt('Resume import')), resume)) : null,
    h('label', { class: 'x-row ni-all' }, count, all),
    list,
    h('label', { class: 'x-row' }, h('span', null, tt('Destination')), where),
    h('label', { class: 'x-row' }, h('span', null, tt('Also import database row content')), bodies),
    h('label', { class: 'x-row' }, h('span', null, tt('Also import comments'), h('small', { class: 'ni-sub' }, tt('Notion returns comments one block at a time, so this takes longer'))), comments),
    h('label', { class: 'x-row' }, h('span', null, tt('Images'), h('small', { class: 'ni-sub' }, tt('Re-encoded as WebP before going into the document. Animated GIFs keep every frame'))), img),
    h('p', { class: 'x-note' }, C.cache ? tt('Notion limits requests per second for each integration, so many notes can take a while. If you stop midway, the document is not changed, and what was read stays in this browser so you can resume later.')
      : tt('Notion limits how many requests each integration can make per second. Many notes can take a few minutes, and canceling midway leaves the document unchanged.')))
  return modal({ title: tt('Items to import from Notion'), body, actions: [{ label: tt('Cancel') }, { label: tt('Import'), primary: true, run: () => {
    const roots = C.roots.filter((_, i) => boxes[i].checked)
    if (!roots.length) { toast(tt('Choose items to import')); return null }
    lsSet(NOTION_OPT_KEY, { bodies: bodies.checked, comments: comments.checked, img: img.value })
    return { roots, parent: where.value || null, bodies: bodies.checked, comments: comments.checked, img: img.value, fresh: !!run && !resume.checked }
  } }], onOpen: ({ el }) => { const m = $('.modal', el); if (m) m.classList.add('cl-modal', 'ni-modal') } })
}
