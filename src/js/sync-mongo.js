// ---- MongoDB server storage (server/src/index.ts) --------------------------------
// When the server serves this app (scoped same-origin), it runs as a Mongo handle after a health check.
// In file mode (file://) it does nothing. The Dropbox · Google Drive code was removed, and
// the stubs below keep the remaining call sites (connect guide · status indicator) from breaking without cloud.
const CLOUD = {}
let cloudHome = ''
let cloudResuming = null
let cloudWantEdit = false
function cloudLink() { return null }
async function cloudConnectFlow() { return null }
function cloudMenuItem() { return null }
function cloudAutoMenuItem() { return null }
function cloudErrMsg(e) { return String((e && e.message) || e || '') }
function cloudDraftPending() { return false }
function cloudStartup() {}
function cloudForget() {}
function cloudTarget() { return '' }
async function cloudResume() { return null }
function cloudAfterDraft() {}
function cloudError(name, message) { const e = new Error(message); e.name = name; return e }
const utf8Len = (s) => (typeof s === 'string' ? new TextEncoder().encode(s).length : s.size)
function cloudLocalEditLabel() { return '' }
function cloudEditLocally() {}

const MONGO = {
  on: false, docId: null, docRev: 0,
  pageRev: {}, pageHash: {}, metaHash: '',
  manifest: {}, assetUrls: {}, assetKnown: new Set(),
  auth: false, draftPending: false, chatsTimer: 0, down: false, failMsg: '', epoch: 0, switching: false,
  chatsPending: null, chatsDocId: null, sseCtl: null, sseTimer: 0, sseWake: null, polling: false, pollAgain: false,
}
const LAST_DOC_KEY = 'offidia:last-doc' // The notebook last opened in this browser (excluded from prefs-sync)
const CACHE_LAST_KEY = 'offidia:cache:last' // Last notebook saved to the offline cache on this device (excluded from prefs-sync)
function mongoCachePut(doc) { try { lsSet('offidia:cache:' + doc.docId, { at: Date.now(), body: docText(doc, docAssetTotal(doc) > DOC_LIMIT.inline) }); lsSet(CACHE_LAST_KEY, doc.docId) } catch { /* Cache is best-effort: quota or serialization failure keeps the old copy */ } }
function mongoOfflineDoc() { const id = lsGet(CACHE_LAST_KEY, ''); if (!id) return null; const c = lsGet('offidia:cache:' + id, null); if (!c || typeof c.body !== 'string') return null; const doc = parseDocText(c.body); return doc ? { docId: doc.docId, doc } : null }
function blankNotebookDoc() { const home = newPage(''); return normalizeDoc({ format: FORMAT, version: 1, docId: uuid(), title: tt('New document'), home: home.id, modified: nowIso(), pages: [home] }) }
const DEFAULT_DOC_KEY = 'offidia:default-doc' // The notebook that opens on a normal start (synced in global prefs, set from the Notebooks popup star)
const MONGO_BASE = (window.offidiaMobile || window.offidiaDesktop) ? 'https://offidia.onrender.com' : '' // Native shell origin is not the server origin; plain web/desktop-file stays same-origin. Render is the app server.

function mongoFailText() { return MONGO.failMsg || tt('Mongo server unreachable · temporary browser storage only') }
/** Server-down at boot must say so plainly (banner + status), never fall back to file/WebDAV connect prompts on a Mongo origin. */
function mongoDownBanner() {
  if (!ui.banner || ui.banner.dataset.kind === 'mongo-down') return
  if (!MONGO.down && !MONGO.failMsg) return // failMsg alone (401 sign-in needed) still shows, with its own text
  showBanner('mongo-down', [h('span', null, svgIcon('triangle-alert')), h('span', { class: 'grow' }, MONGO.failMsg || tt('Not connected to MongoDB — you are offline. Showing the local copy; notebooks on the server are unavailable until the connection returns.'))])
}
function mongoUpBannerClear() { if (ui.banner && ui.banner.dataset.kind === 'mongo-down') hideBanner() }
function mongoErr(status, message) {
  const e = new Error(message || 'MongoDB server error')
  e.status = status
  e.name = status === 401 || status === 403 ? 'NotAllowedError' : status === 404 ? 'NotFoundError' : 'MongoError'
  return e
}
async function mongoFetch(path, opt = {}, timeoutMs = 10000, retried = false) {
  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(), timeoutMs)
  try {
    const headers = { ...(opt.headers || {}) }
    if (path !== '/api/health') { const token = await authIdToken(retried); if (token) headers.authorization = 'Bearer ' + token }
    let body = opt.body
    if (opt.json !== undefined) { headers['content-type'] = 'application/json'; body = JSON.stringify(opt.json) }
    const res = await fetch(MONGO_BASE + path, { method: opt.method || 'GET', headers, body, signal: ctl.signal, credentials: MONGO_BASE ? 'omit' : 'same-origin' })
    if (res.status === 401 && !retried && AUTH.mode === 'firebase' && (AUTH.user || nativeAuth())) {
      return mongoFetch(path, opt, timeoutMs, true) // Silent token refresh only; the login gate owns popups (user gesture)
    }
    if (res.status === 304) return opt.raw ? res : null // meta-rev unchanged (ETag); only mongoPoll sends If-None-Match
    if (res.status === 404) throw mongoErr(404, 'Not found')
    if (!res.ok) {
      let msg = 'HTTP ' + res.status, revField = null, codeField = ''
      try { const j = await res.json(); if (j && j.error && j.error.message) msg = j.error.message; revField = j.rev ?? null; codeField = (j.error && j.error.code) || '' } catch { /* Ignore */ }
      if (codeField === 'EMAIL_NOT_ALLOWED' && !AUTH.notAllowed) { AUTH.notAllowed = true; AUTH.notAllowedEmail = AUTH.email || ''; setBlockedEmail(AUTH.notAllowedEmail); void googleSignOut().catch(() => {}).finally(() => location.reload()); toast(tt('This Google account is not allowed'), 4000) } // Reload into the gate: the rendered document must not stay editable for a blocked account
      const err = mongoErr(res.status, msg); err.rev = revField; err.code = codeField; throw err
    }
    if (opt.raw) return res
    const text = await res.text()
    return text ? JSON.parse(text) : null
  } catch (e) {
    // A timeout/network cut is offline, not a corrupt save: name it so the status reads "Offline · Retrying" and the write retry keeps pacing
    if (e && (e.name === 'AbortError' || (e instanceof TypeError && /fetch/i.test(e.message)))) { const err = new Error(e.message || 'Network error'); err.name = 'NetworkError'; err.cause = e; throw err }
    throw e
  } finally { clearTimeout(timer) }
}
const mongoApi = (path, opt) => mongoFetch(path, opt)
/** WS URL on the Mongo server origin (MONGO_BASE in app, same origin on web). */
function mongoWsUrl(path) { const base = (typeof MONGO_BASE === 'string' && MONGO_BASE) || location.origin; return base.replace(/^http/, 'ws') + path }
/** Short-lived ASR ticket from own server; throws Error('server-offline') in file/offline mode. Test seam: window.__asrTicket. */
async function asrTicket(body) {
  if (window.__asrTicket) return window.__asrTicket(body)
  if (typeof mongoApi !== 'function' || !MONGO.on) throw new Error('server-offline')
  const r = await mongoApi('/api/asr/ticket', { method: 'POST', json: body })
  return r && r.ticket
}
function asrTicketFailText(e, fallback) {
  const m = e && e.message ? String(e.message) : ''
  if (m === 'server-offline') return tt('Connect to server to use voice dictation')
  return m || fallback || tt('Voice connection failed')
}

async function mongoProbe(attempt = 0) {
  if (!MONGO_BASE && !/^https?:$/.test(location.protocol)) return false
  try {
    const h = await mongoFetch('/api/health', {}, 8000) // Render free tier cold start can take 30s+; boot paint is render-first so a long probe only delays the banner, not first paint
    if (!h || !h.ok) throw new Error('MongoDB server unhealthy')
    MONGO.on = true; MONGO.down = false; MONGO.failMsg = ''
    mongoUpBannerClear()
    MONGO.auth = !!h.auth
    AUTH.mode = h.mode || (h.auth ? 'firebase' : 'loopback')
    return true
  } catch {
    if (attempt < 2) { await new Promise((r) => setTimeout(r, 800 * (attempt + 1))); return mongoProbe(attempt + 1) } // Cold tunnel / waking radio / Render spin-down can eat early probes; retry before giving up
    MONGO.down = true; MONGO.auth = true; mongoArmRetry(); if (!MONGO.quietRetry) mongoDownBanner(); return false
  }
}
let mongoRetryArmed = false
// Server unreachable at boot must not stick forever: when the network returns (online · app foregrounded) and nothing is unsaved, re-run the boot load. Dirty docs keep the designed draft-merge on next boot instead of a surprise reload.
function mongoArmRetry() {
  if (mongoRetryArmed) return
  mongoRetryArmed = true
  const retry = () => { if (!MONGO.switching && !mongoRetrying && (!MONGO.on || dirty())) void mongoRetryBoot() }
  addEventListener('online', retry)
  document.addEventListener('visibilitychange', () => { if (!document.hidden) retry() })
  setInterval(retry, 6000) // Render free spin-up outlasts a single boot probe; keep retrying while down until the instance wakes
}

const mongoPageHash = (c) => JSON.stringify([c.page, c.state, c.trashId]) // State included: trash/restore/template moves change no page data, so a page-only hash would skip the PUT and the server would resurrect the page
function mongoCollectPages(doc) {
  const stripped = syncStripped(doc)
  const out = []
  for (const p of stripped.pages || []) out.push({ page: p, state: 'live', trashId: null })
  for (const e of doc.trash || []) for (const p of e.pages || []) out.push({ page: p, state: 'trash', trashId: e.id })
  for (const e of doc.templates || []) for (const p of e.pages || []) out.push({ page: p, state: 'template', trashId: e.id })
  return out
}
const mongoMetaOf = (doc) => ({
  title: doc.title, icon: doc.icon, home: doc.home, modified: doc.modified,
  trashDays: doc.trashDays, people: doc.people, emojis: doc.emojis,
  trashEntries: (doc.trash || []).map(({ pages, ...e }) => e),
  templatesEntries: (doc.templates || []).map(({ pages, ...e }) => e),
  assetsManifest: MONGO.manifest,
})
const mongoMetaHash = (doc) => JSON.stringify(mongoMetaOf(doc))
function mongoStripDocMeta(doc) { if (doc && Array.isArray(doc.history)) doc.history = doc.history.filter((s) => s.page !== '__doc__') }
function mongoBaselineOf(assembled, doc) {
  const pageHash = {}
  for (const c of mongoCollectPages(doc)) pageHash[c.page.id] = mongoPageHash(c)
  return { docRev: assembled.rev || 0, pageRev: { ...(assembled.pageRevs || {}) }, manifest: { ...(assembled.assetsManifest || {}) }, pageHash, metaHash: mongoMetaHash(doc) }
}
function mongoApplyBaselines(b) {
  MONGO.docRev = b.docRev; MONGO.pageRev = b.pageRev; MONGO.manifest = b.manifest
  MONGO.pageHash = b.pageHash; MONGO.metaHash = b.metaHash
  MONGO.assetKnown = new Set(Object.keys(b.manifest))
}
function mongoResetBaselines(assembled, doc) { mongoApplyBaselines(mongoBaselineOf(assembled, doc)) }

async function mongoPreloadAssets() {
  await Promise.allSettled(Object.entries(MONGO.manifest).map(async ([key, hash]) => {
    if (MONGO.assetUrls[key]) return
    try {
      const res = await mongoFetch('/api/assets/' + hash, { raw: true }, 15000, true)
      const blob = await res.blob()
      MONGO.assetUrls[key] = URL.createObjectURL(blob)
    } catch { /* The image stays as a broken picture */ }
  }))
}
async function mongoMaterializeAssets(manifest = MONGO.manifest, into = S.doc.assets) {
  let fails = 0
  for (const [key, hash] of Object.entries(manifest)) {
    if (into[key]) continue
    try {
      const res = await mongoFetch('/api/assets/' + hash, { raw: true }, 30000, true)
      const blob = await res.blob()
      into[key] = await new Promise((resolve, reject) => {
        const r = new FileReader()
        r.onload = () => resolve(r.result)
        r.onerror = reject
        r.readAsDataURL(blob)
      })
    } catch { fails++; /* Omitted from export */ }
  }
  return fails
}
async function mongoSha256Hex(buf) {
  const digest = await crypto.subtle.digest('SHA-256', buf)
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}
async function mongoEnsureAssets(doc) {
  const keys = docAssetKeys(doc).filter((k) => !MONGO.assetKnown.has(k))
  if (!keys.length) return
  const jobs = []
  for (const key of keys) {
    const dataUrl = doc.assets[key]
    if (!dataUrl) continue
    const comma = dataUrl.indexOf(',')
    if (comma < 0) continue
    const mime = dataUrl.slice(5, comma).split(';')[0] || 'application/octet-stream'
    jobs.push({ key, mime, dataUrl })
  }
  if (!jobs.length) return
  const bytesOf = new Map()
  const hashes = []
  for (const j of jobs) {
    const blob = await (await fetch(j.dataUrl)).blob()
    const buf = await blob.arrayBuffer()
    const hash = await mongoSha256Hex(buf)
    bytesOf.set(j.key, { hash, buf, mime: j.mime })
    hashes.push(hash)
    MONGO.manifest[j.key] = hash
  }
  const chk = await mongoApi('/api/assets/check', { method: 'POST', json: { hashes } })
  const missing = new Set(chk.missing || [])
  for (const [key, j] of bytesOf) {
    if (missing.has(j.hash)) {
      await mongoFetch('/api/assets/' + j.hash + '?mime=' + encodeURIComponent(j.mime), { method: 'PUT', body: j.buf }, 60000)
    }
    MONGO.assetKnown.add(key)
  }
}

async function mongoSaveDoc() {
  const docId = MONGO.docId, epoch = MONGO.epoch
  await mongoEnsureAssets(S.doc)
  if (epoch !== MONGO.epoch) throw new Error('notebook switching') // Switching notebooks: do not write with the old document
  const collected = mongoCollectPages(S.doc)
  const nowIds = new Set(collected.map((c) => c.page.id))
  for (const pid of Object.keys(MONGO.pageHash)) {
    if (!nowIds.has(pid)) {
      await mongoApi(`/api/docs/${encodeURIComponent(docId)}/pages/${encodeURIComponent(pid)}`, { method: 'PUT', json: { gone: true, basePageRev: MONGO.pageRev[pid] || 0 } })
      delete MONGO.pageHash[pid]
      delete MONGO.pageRev[pid]
    }
  }
  for (const c of collected) {
    const pid = c.page.id
    const hash = mongoPageHash(c)
    if (MONGO.pageHash[pid] === hash) continue
    if (epoch !== MONGO.epoch) throw new Error('notebook switching')
    const refs = new Set()
    for (const m of JSON.stringify(c.page).matchAll(/asset:([A-Za-z0-9_-]+)/g)) refs.add(m[1])
    const assetHashes = [...refs].map((k) => MONGO.manifest[k]).filter(Boolean)
    const r = await mongoApi(`/api/docs/${encodeURIComponent(docId)}/pages/${encodeURIComponent(pid)}`, {
      method: 'PUT',
      json: { basePageRev: MONGO.pageRev[pid] || 0, state: c.state, trashId: c.trashId, page: c.page, assetHashes },
    })
    MONGO.pageRev[pid] = r.pageRev
    MONGO.pageHash[pid] = hash
    if (r.rev) MONGO.docRev = r.rev
  }
  if (epoch !== MONGO.epoch) throw new Error('notebook switching')
  const metaHash = mongoMetaHash(S.doc)
  if (metaHash !== MONGO.metaHash) {
    const putMeta = (baseRev) => mongoApi(`/api/docs/${encodeURIComponent(docId)}/meta`, { method: 'PUT', json: { baseRev, meta: mongoMetaOf(S.doc) } })
    try {
      const r = await putMeta(MONGO.docRev)
      MONGO.metaHash = metaHash
      if (r.rev) MONGO.docRev = r.rev
    } catch (e) {
      if (!e || e.status !== 409 || e.rev == null) throw e
      const r = await putMeta(e.rev)
      MONGO.metaHash = metaHash
      if (r.rev) MONGO.docRev = r.rev
    }
  }
  mongoCachePut(S.doc) // Keep the offline cache at the last saved state, not the boot-time snapshot
  return { rev: MONGO.docRev, size: 1 }
}

function mongoAdoptHandle() {
  F.handle = {
    mongo: true,
    name: 'MongoDB',
    pace: { write: 400, max: 2000, again: 250, retry: 3000, poll: 20000 },
    save: async () => mongoSaveDoc(),
    getFile: async () => { const b = new Blob([''], { type: 'text/html' }); b.rev = MONGO.docRev; b.size = 0; return b },
  }
  F.shell = pristineShell()
  F.stamp = F.seen = { r: MONGO.docRev, s: 0 }
  F.lastBody = ''
  F.lastAssets = {}
  F.size = 1
  startPolling()
  mongoSseStart()
}

async function mongoReloadFromServer(assembled) {
  mongoStripDocMeta(assembled.doc)
  const incoming = normalizeDoc(assembled.doc)
  if (!incoming) return
  incoming.assets = { ...S.doc.assets }
  endRun()
  checkpoint()
  S.doc = incoming
  mongoResetBaselines(assembled, incoming)
  MONGO.manifest = { ...(assembled.assetsManifest || {}) }
  await mongoPreloadAssets()
  S.rev++
  S.savedRev = S.rev
  F.stamp = F.seen = { r: MONGO.docRev, s: 0 }
  F.conflict = null
  F.error = null
  F.savedAt = new Date()
  if (!pageById(S.pageId)) S.pageId = S.doc.home
  renderAll()
}
async function mongoPoll() {
  if (!MONGO.on || !MONGO.docId) return
  if (MONGO.polling) { MONGO.pollAgain = true; return } // single-flight: SSE bursts + interval poll coalesce into one follow-up pass
  MONGO.polling = true
  try { await mongoPollOnce(); if (!dirty() && F.error) { F.error = null; renderStatus() } } finally { MONGO.polling = false } // A good poll clears a stale save error (same contract as the file poll)
  if (MONGO.pollAgain) { MONGO.pollAgain = false; return mongoPoll() }
}
async function mongoPollOnce() {
  if (!MONGO.on || !MONGO.docId) return
  const docId = MONGO.docId, epoch = MONGO.epoch
  const meta = await mongoFetch(`/api/docs/${encodeURIComponent(docId)}/meta-rev`, { headers: { 'if-none-match': '"' + MONGO.docRev + '"' } }, 5000)
  if (epoch !== MONGO.epoch || docId !== MONGO.docId) return
  if (!meta || meta.rev === MONGO.docRev) return
  if (dirty()) return // The next flush reconciles with per-page CAS (the server keeps the conflict version first)
  const assembled = await mongoApi(`/api/docs/${encodeURIComponent(docId)}`)
  if (epoch !== MONGO.epoch || docId !== MONGO.docId) return
  if (dirty()) return
  await mongoReloadFromServer(assembled)
}
function mongoSseStop() {
  clearTimeout(MONGO.sseTimer)
  MONGO.sseTimer = 0
  const wake = MONGO.sseWake
  MONGO.sseWake = null
  if (wake) wake()
  const ctl = MONGO.sseCtl
  MONGO.sseCtl = null
  if (ctl) { try { ctl.abort() } catch { /* already closed */ } }
}
// Live rev-push over fetch-stream (EventSource cannot send the Bearer token). mongoPoll (20s) stays as fallback.
async function mongoSseStart() {
  mongoSseStop()
  if (!MONGO.on || !MONGO.docId) return
  const docId = MONGO.docId, epoch = MONGO.epoch
  const ctl = new AbortController()
  MONGO.sseCtl = ctl
  const live = () => MONGO.sseCtl === ctl && epoch === MONGO.epoch && docId === MONGO.docId && MONGO.on
  let fails = 0
  while (live()) {
    try {
      const headers = {}
      const token = await authIdToken()
      if (token) headers.authorization = 'Bearer ' + token
      const res = await fetch(MONGO_BASE + `/api/docs/${encodeURIComponent(docId)}/events`, { headers, signal: ctl.signal, credentials: MONGO_BASE ? 'omit' : 'same-origin' })
      if (res.status === 404 || res.status === 403) return // doc gone or access lost: the 20s poll surfaces it, reconnecting cannot help
      if (!res.ok || !res.body) throw new Error('SSE ' + res.status)
      fails = 0
      const reader = res.body.getReader(), dec = new TextDecoder()
      let buf = ''
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        buf += dec.decode(value, { stream: true })
        let i
        while ((i = buf.indexOf('\n\n')) >= 0) {
          const block = buf.slice(0, i); buf = buf.slice(i + 2)
          if ((block.startsWith('event: rev') || block.startsWith('event: hello')) && live()) mongoPoll().catch(() => {})
        }
      }
    } catch { /* reconnect below unless stopped */ }
    if (!live()) return
    fails++
    await new Promise((r) => { MONGO.sseWake = r; MONGO.sseTimer = setTimeout(() => { MONGO.sseWake = null; r() }, Math.min(fails * 3000, 30000)) })
  }
}

function mongoDraftPayload() {
  const pages = {}
  for (const c of mongoCollectPages(S.doc)) {
    pages[c.page.id] = { page: c.page, pageRev: MONGO.pageRev[c.page.id] || 0, state: c.state, trashId: c.trashId }
  }
  const { assetsManifest, ...meta } = mongoMetaOf(S.doc)
  return { at: Date.now(), baseRev: MONGO.docRev, meta, pages }
}
let mongoDraftChain = Promise.resolve() // Serialized: a slower older PUT must not regress the server draft or delete a newer local copy
function mongoDraftPut() {
  if (!MONGO.on || !MONGO.docId) return Promise.resolve(false)
  const docId = MONGO.docId, payload = mongoDraftPayload()
  mongoDraftChain = mongoDraftChain.then(async () => {
    try {
      await mongoApi(`/api/docs/${encodeURIComponent(docId)}/draft`, { method: 'PUT', json: payload })
      lsSet('offidia:draft:' + docId, null)
      return true // Server acknowledged the draft
    } catch { // Server unreachable: keep one transient local copy until Mongo accepts it (merged on next boot by mongoApplyLocalDraft)
      try { lsSet('offidia:draft:' + docId, { at: Date.now(), body: docText(S.doc, docAssetTotal(S.doc) > DOC_LIMIT.inline) }) } catch { /* Ignore */ }
      return false
    }
  })
  return mongoDraftChain
}
/** Await a server-acknowledged draft PUT (true only on Mongo ack; never for the local-only fallback). OTA reload gates on this. */
async function mongoDraftPutAck(ms = 10000) {
  if (!MONGO.on || !MONGO.docId) return false
  return (await Promise.race([mongoDraftPut(), new Promise((r) => setTimeout(() => r(false), ms))])) === true
}
function mongoDraftClear(docId = MONGO.docId) {
  if (!MONGO.on || !docId) return
  mongoApi(`/api/docs/${encodeURIComponent(docId)}/draft`, { method: 'DELETE' }).catch(() => {})
}
async function mongoPostConflictPage(pid, page, atMs, docId = MONGO.docId) {
  const snap = {
    id: 'conflict-draft-' + pid + '-' + Date.now(), page: pid,
    at: new Date(atMs || Date.now()).toISOString(), kind: 'conflict',
    title: page.title || '', icon: page.icon || '', blocks: page.blocks || [],
    ...(page.props ? { props: page.props } : {}),
  }
  await mongoApi(`/api/docs/${encodeURIComponent(docId)}/versions`, { method: 'POST', json: { snapshot: snap } }).catch(() => {})
}
async function mongoApplyDraft(assembled, docId = MONGO.docId, baseRev = MONGO.docRev, pageRevs = MONGO.pageRev) {
  let draft = null
  try { draft = await mongoApi(`/api/docs/${encodeURIComponent(docId)}/draft`) } catch { return 0 }
  if (!draft || !isObj(draft.pages)) return 0
  const doc = assembled.doc
  const applied = []
  for (const [pid, entry] of Object.entries(draft.pages)) {
    if (!entry || !isObj(entry.page)) continue
    if ((pageRevs[pid] || 0) === (entry.pageRev || 0)) {
      const page = entry.page
      let placed = false
      if (entry.state === 'trash') {
        const e = (doc.trash || []).find((x) => x.id === entry.trashId)
        if (e) { const i = e.pages.findIndex((p) => p.id === pid); if (i >= 0) { e.pages[i] = page; placed = true } }
      } else if (entry.state === 'template') {
        const e = (doc.templates || []).find((x) => x.id === entry.trashId)
        if (e) { const i = e.pages.findIndex((p) => p.id === pid); if (i >= 0) { e.pages[i] = page; placed = true } }
      } else {
        const i = (doc.pages || []).findIndex((p) => p.id === pid)
        if (i >= 0) { doc.pages[i] = page; placed = true }
      }
      if (placed) applied.push(pid)
      else await mongoPostConflictPage(pid, page, draft.at, docId)
    } else {
      await mongoPostConflictPage(pid, entry.page, draft.at, docId)
    }
  }
  if (draft.meta && draft.baseRev === baseRev) {
    for (const k of ['title', 'icon', 'home', 'modified', 'trashDays', 'people', 'emojis']) {
      if (draft.meta[k] !== undefined) doc[k] = draft.meta[k]
    }
    if (Array.isArray(draft.meta.trashEntries)) {
      for (const e of draft.meta.trashEntries) { const cur = (doc.trash || []).find((x) => x.id === e.id); if (cur) Object.assign(cur, e) }
    }
    if (Array.isArray(draft.meta.templatesEntries)) {
      for (const e of draft.meta.templatesEntries) { const cur = (doc.templates || []).find((x) => x.id === e.id); if (cur) Object.assign(cur, e) }
    }
  }
  mongoDraftClear(docId)
  if (applied.length) MONGO.draftPending = true
  return applied.length
}

function mongoApplyLocalDraft(assembled, docId) {
  // Merge, once only, a draft that remained only in this browser before server mode into the server document (if a server draft exists, the server wins).
  const key = 'offidia:draft:' + docId
  const d = lsGet(key, null)
  if (!d || typeof d.body !== 'string') return false
  const doc = parseDocText(d.body)
  if (!doc || doc.docId !== docId || docText(doc, true) === docText(assembled.doc, true)) { lsSet(key, null); return false }
  const serverAt = Date.parse(assembled.doc.modified || '') || 0
  if (d.at && d.at < serverAt) { lsSet(key, null); return false } // If the server document is newer, the server wins
  if (Array.isArray(doc.pages)) assembled.doc.pages = doc.pages
  if (doc.trash) assembled.doc.trash = doc.trash
  if (doc.templates) assembled.doc.templates = doc.templates
  for (const k of ['title', 'icon', 'home', 'modified', 'trashDays', 'people', 'emojis']) if (doc[k] !== undefined) assembled.doc[k] = doc[k]
  lsSet(key, null)
  MONGO.draftPending = true
  return true
}
async function mongoFinishLoad(assembled, docId, deferBaselines = false) {
  mongoStripDocMeta(assembled.doc)
  const normalized = normalizeDoc(assembled.doc)
  if (!normalized) return null
  const serverDrafts = await mongoApplyDraft(assembled, docId, assembled.rev, assembled.pageRevs || {})
  let localApplied = false
  if (serverDrafts) lsSet('offidia:draft:' + docId, null)
  else localApplied = mongoApplyLocalDraft(assembled, docId)
  const afterDraft = normalizeDoc(assembled.doc)
  const baselines = mongoBaselineOf(assembled, normalized) // Baseline is the server document before the draft was applied: applied pages are flush targets
  if (!deferBaselines) {
    for (const u of Object.values(MONGO.assetUrls)) URL.revokeObjectURL(u)
    MONGO.assetUrls = {}
    mongoApplyBaselines(baselines)
    const preloadDocId = docId
    void Promise.resolve().then(() => mongoPreloadAssets()).then(() => {
      if (S.doc && S.doc.docId === preloadDocId && Object.keys(MONGO.assetUrls).length && typeof renderAll === 'function') renderAll()
    }).catch(() => {})
  }
  return { normalized, afterDraft, localApplied, baselines }
}

async function mongoBootDoc(embedded, retried403 = false) {
  try {
    if (!MONGO.on && !(await mongoProbe())) return null // Boot pre-check may already have probed this page load
    if (!(await authGateIfNeeded())) return null
    const cachedList = AUTH.docsList; AUTH.docsList = null
    const [list, defDoc] = await Promise.all([
      cachedList ? Promise.resolve(cachedList) : mongoApi('/api/docs'),
      mongoApi('/api/prefs/global').then((g) => { const v = g && g.data && g.data[DEFAULT_DOC_KEY]; return (typeof v === 'string' && v) ? v : '' }).catch(() => lsGet(DEFAULT_DOC_KEY, '')), // Server global prefs are authoritative when reachable; local key is fallback
    ])
    const docs = list.docs || []
    const lastDoc = lsGet(LAST_DOC_KEY, '')
    MONGO.docId = defDoc && docs.some((d) => d.docId === defDoc) ? defDoc
      : lastDoc && docs.some((d) => d.docId === lastDoc) ? lastDoc
      : docs[0] ? docs[0].docId : ''
    let assembled = (list.docs || []).some((d) => d.docId === MONGO.docId)
      ? await mongoApi(`/api/docs/${encodeURIComponent(MONGO.docId)}`)
      : null
    if (!assembled) { // Empty server: create one blank notebook (never the embedded starter document)
      const blank = blankNotebookDoc(); MONGO.docId = blank.docId
      await mongoApi(`/api/docs/${encodeURIComponent(MONGO.docId)}/import`, { method: 'POST', json: { doc: blank } })
      assembled = await mongoApi(`/api/docs/${encodeURIComponent(MONGO.docId)}`)
    }
    await prefsSeed(MONGO.docId)
    if (typeof aiMigrateLocalKey === 'function') await aiMigrateLocalKey().catch(() => { /* offline: legacy copy kept for next boot */ })
    const loaded = await mongoFinishLoad(assembled, MONGO.docId)
    if (!loaded) return null
    const { normalized, afterDraft } = loaded
    mongoAdoptHandle()
    lsSet(LAST_DOC_KEY, MONGO.docId)
    const chatDocId = MONGO.docId
    void mongoApi(`/api/chats/${encodeURIComponent(chatDocId)}`).then((chats) => {
      if (chats && Array.isArray(chats.chats) && chats.chats.length) lsSet('offidia:ai-chats:' + chatDocId, chats.chats)
    }).catch(() => { /* Keep chats in the local cache */ })
    try {
      const savedLang = lsGet('offidia:lang', null)
      if (savedLang && savedLang !== UI_LANG && !sessionStorage.getItem('offidia:lang-reload')) {
        sessionStorage.setItem('offidia:lang-reload', '1')
        location.reload()
      }
    } catch { /* Ignore */ }
    mongoCachePut(afterDraft || normalized)
    return afterDraft || normalized
  } catch (err) {
    console.warn('[offidia] MongoDB load failed', err)
    if (AUTH.mode === 'firebase' && err && err.status === 403 && !retried403) {
      await authGateIfNeeded() // Blocked-account gate; web redirect reloads the page, native resolves after an allowed sign-in
      return mongoBootDoc(embedded, true)
    }
    if (err && err.status === 401) { // Server reachable, signed out: not "offline" — prompt sign-in instead of the mongo-down text
      MONGO.failMsg = tt('Sign in with Google to continue'); MONGO.down = false; MONGO.auth = true; mongoDownBanner(); return null
    }
    MONGO.failMsg = err && err.status === 403 ? tt('This Google account is not allowed') : ''
    MONGO.down = true; MONGO.on = false; MONGO.auth = true; mongoArmRetry(); if (!MONGO.quietRetry) mongoDownBanner() // Probe succeeded but the load failed: keep retrying so a transient error never sticks on the splash
    return null
  }
}
let mongoRetrying = false // One boot load at a time: online + foreground can fire together (mongoArmRetry), and a parallel loser would flip MONGO.on back off
async function mongoRetryBoot() {
  if ((!MONGO_BASE && !/^https?:$/.test(location.protocol)) || MONGO.switching || mongoRetrying) return false
  if (MONGO.on && !dirty()) return false
  mongoRetrying = true
  try {
    AUTH.notAllowed = false
    if (!MONGO.on && !(await mongoProbe())) { renderStatus(); return false }
    if (dirty()) { // Offline edits: push them as the server draft, then reload so boot merges the draft over the server doc (never lose typing)
      const rev = S.rev
      const ok = await mongoDraftPutAck(10000)
      if (!ok || S.rev !== rev) { renderStatus(); return false }
      location.reload(); return true
    }
    const sd = await mongoBootDoc(S.doc)
    if (!sd || !MONGO.on) { renderStatus(); return false }
    if (document.getElementById('splash')) { location.reload(); return true } // Boot stopped at the sign-in gate (below) and never built the shell: reload into the normal boot path
    if (dirty()) { renderStatus(); return false } // Edited during the load: keep the live doc (flush + draft reconcile it), never adopt over it
    S.doc = sd; S.carried = null; S.detached = false
    if (!pageById(S.pageId)) S.pageId = S.doc.home
    renderAll(); setHash(S.pageId, true)
    if (MONGO.draftPending) { MONGO.draftPending = false; S.savedRev = S.rev - 1; void flush() }
    return true
  } finally { mongoRetrying = false }
}

async function mongoCreateForNewDoc(doc) {
  mongoSseStop()
  const prevId = MONGO.docId
  MONGO.docId = doc.docId
  try {
    await mongoApi(`/api/docs/${encodeURIComponent(doc.docId)}/import`, { method: 'POST', json: { doc } })
    const assembled = await mongoApi(`/api/docs/${encodeURIComponent(doc.docId)}`)
    const normalized = normalizeDoc(assembled.doc)
    if (normalized) mongoResetBaselines(assembled, normalized)
  } catch (err) {
    MONGO.docId = prevId
    if (prevId) mongoAdoptHandle()
    throw err
  }
  S.detached = false
  mongoAdoptHandle()
  lsSet(LAST_DOC_KEY, doc.docId)
  renderStatus()
}

async function mongoSwitchDoc(targetId) {
  if (!MONGO.on || !targetId || targetId === MONGO.docId || MONGO.switching) return false
  MONGO.switching = true
  const prevId = MONGO.docId
  const snap = { docRev: MONGO.docRev, pageRev: MONGO.pageRev, manifest: MONGO.manifest, pageHash: MONGO.pageHash, metaHash: MONGO.metaHash, assetKnown: MONGO.assetKnown, assetUrls: MONGO.assetUrls, draftPending: MONGO.draftPending, chatsPending: MONGO.chatsPending, chatsDocId: MONGO.chatsDocId }
  const prevDoc = S.doc, prevPageId = S.pageId, prevExpanded = S.expanded, prevRev = S.rev, prevSavedRev = S.savedRev, prevUndo = S.undo, prevRedo = S.redo, prevCarried = S.carried, prevDetached = S.detached
  let flipped = false
  try {
    if (dirty() || F.conflict) await flush()
    if (dirty() || F.conflict || F.error) draftPut() // Auto-save over manual save: unsaved edits ride along as this notebook's server draft (applied on its next load) — a failed flush must not trap the user in this notebook
    mongoFlushChats()
    MONGO.epoch++
    mongoSseStop()
    clearInterval(F.poll); clearTimeout(F.timer); clearTimeout(MONGO.chatsTimer); clearTimeout(draftTimer)
    await prefsSeed(targetId)
    const assembled = await mongoApi(`/api/docs/${encodeURIComponent(targetId)}`)
    const loaded = await mongoFinishLoad(assembled, targetId, true)
    if (!loaded) throw new Error('normalize failed')
    endRun(); checkpoint()
    closeMenu(); closePop(); hideFmt(); clearBlockSel(); hideGutter()
    if (PEEK) dropPeek()
    S.undo = []; S.redo = []
    for (const u of Object.values(MONGO.assetUrls)) URL.revokeObjectURL(u)
    MONGO.assetUrls = {}
    MONGO.docId = targetId; flipped = true
    mongoApplyBaselines(loaded.baselines)
    S.doc = loaded.afterDraft || loaded.normalized; mongoCachePut(S.doc)
    S.carried = null; S.detached = false
    S.rev++; S.savedRev = S.rev
    S.expanded = new Set([S.doc.home])
    S.pageId = S.doc.home
    mongoAdoptHandle()
    lsSet(LAST_DOC_KEY, targetId)
    try {
      const chats = await mongoApi(`/api/chats/${encodeURIComponent(targetId)}`)
      if (chats && Array.isArray(chats.chats) && chats.chats.length) lsSet('offidia:ai-chats:' + targetId, chats.chats)
    } catch { /* Keep chats in the local cache */ }
    await mongoPreloadAssets()
    renderAll(); setHash(S.pageId, true)
    if (MONGO.draftPending || loaded.localApplied) {
      MONGO.draftPending = false
      mongoDraftPut()
      S.savedRev = S.rev - 1
      await flush()
      if (dirty()) toast(tt('The draft is kept on the server'), 4000)
    }
    return true
  } catch (err) {
    MONGO.epoch++
    if (flipped) { MONGO.docId = prevId; Object.assign(MONGO, snap); S.doc = prevDoc; S.pageId = prevPageId; S.expanded = prevExpanded; S.rev = prevRev; S.savedRev = prevSavedRev; S.undo = prevUndo; S.redo = prevRedo; S.carried = prevCarried; S.detached = prevDetached; lsSet(LAST_DOC_KEY, prevId); MONGO.assetUrls = {}; try { await mongoPreloadAssets() } catch { /* Keep the restored notebook */ } if (snap.chatsPending) MONGO.chatsTimer = setTimeout(() => mongoFlushChats(), 1200) }
    mongoAdoptHandle(); renderAll(); renderStatus()
    toast(tt('Could not open the notebook'), 4000)
    return false
  } finally { MONGO.switching = false }
}

function mongoSyncChats(list) {
  if (!MONGO.on || !MONGO.docId) return
  MONGO.chatsPending = list.slice(0, AI_MAX_CHATS); MONGO.chatsDocId = MONGO.docId
  clearTimeout(MONGO.chatsTimer)
  MONGO.chatsTimer = setTimeout(() => mongoFlushChats(), 1200)
}
function mongoFlushChats() {
  clearTimeout(MONGO.chatsTimer); MONGO.chatsTimer = 0
  const docId = MONGO.chatsDocId, list = MONGO.chatsPending
  MONGO.chatsPending = null; MONGO.chatsDocId = null
  if (!list || !docId || docId !== MONGO.docId) return
  mongoApi(`/api/chats/${encodeURIComponent(docId)}`, { method: 'PUT', json: { chats: list } }).catch(() => {})
}

function mongoPostVersion(snap) {
  if (!MONGO.on || !MONGO.docId) return
  mongoApi(`/api/docs/${encodeURIComponent(MONGO.docId)}/versions`, {
    method: 'POST',
    json: { snapshot: { id: snap.id, page: snap.page, at: snap.at, kind: snap.kind, title: snap.title || '', icon: snap.icon || '', blocks: snap.blocks || [], ...(snap.props ? { props: snap.props } : {}), histHash: snap.histHash || '' } },
  }).catch(() => {})
}
function mongoDeleteVersion(id) {
  if (!MONGO.on || !MONGO.docId) return
  mongoApi(`/api/docs/${encodeURIComponent(MONGO.docId)}/versions/${encodeURIComponent(id)}`, { method: 'DELETE' }).catch(() => {})
}
async function mongoEnsureSnapBlocks(snap) {
  if (!snap || snap.blocks) return snap
  if (!MONGO.on || !MONGO.docId) return snap
  try {
    const full = await mongoApi(`/api/docs/${encodeURIComponent(MONGO.docId)}/versions/${encodeURIComponent(snap.id)}`)
    if (full) { snap.blocks = full.blocks || []; if (full.props) snap.props = full.props }
  } catch { /* Leave as-is */ }
  return snap
}
