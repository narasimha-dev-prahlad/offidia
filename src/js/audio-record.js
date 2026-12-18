// ---- Audio notes: record from the topbar ⋯ menu ---------------------------------
// Browser: getUserMedia + MediaRecorder, chunks mirrored to IndexedDB so a tab
// crash/reload can recover the recording. Android app: native AudioRecordService
// (microphone foreground service) so recording survives screen-off; JS peeks the
// prefs result and acks only after the block is inserted.
const AR_MAX = 100 * 1024 * 1024 // mirrors MEDIA_MAX in block-media.js: larger recordings are refused, not linked
const AR_EMBED_MAX = 32 * 1024 * 1024 // native base64 fallback cap (bridge payload); bigger files retry the upload instead
let arState = null
let arWake = null
let arWakeGen = 0
const arHandlingIds = new Set() // recording ids with a handle pass in flight (peek/ack dedupe)
let arRecoveryChecked = false
const arHandledIds = new Set() // recording ids already inserted this session (peek/ack dedupe)
const arNotifiedIds = new Set() // path-fallback failures already toasted this session (no toast spam per poll)

function arNativeRec() {
  try {
    const np = window.Capacitor?.Plugins?.OffidiaNative
    return np && typeof np.startAudioRecord === 'function' ? np : null
  } catch { return null }
}
function arExt(mime) {
  if (/mp4|aac|m4a/.test(mime)) return 'm4a'
  if (/ogg/.test(mime)) return 'ogg'
  if (/wav/.test(mime)) return 'wav'
  return 'webm'
}
function arBaseName(page) {
  try { return exportName(titleOf(page)) } catch { return '' }
}
function arName(mime, base, when) {
  const d = when ? new Date(when) : new Date(), p2 = (n) => String(n).padStart(2, '0')
  const stamp = `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}.${p2(d.getMinutes())}`
  return `${base || 'Audio recording'} ${stamp}.${arExt(mime)}`
}
function arFmt(ms) {
  const s = Math.floor(ms / 1000)
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}
function arElapsed(st) {
  return Math.max(0, (st.pauseAt || Date.now()) - (st.t0 || Date.now()) - st.pausedMs)
}
/** Blob → embedded asset fields. Same embed branch as fileToMedia, minus the size modal. null on failure. */
async function arEmbedBlob(blob, name) {
  if (blob.size > AR_MAX) { toast(tt('Recording too large')); return null }
  let data
  try { data = await readAsDataURL(blob) } catch { toast(tt("Couldn't read the recording")); return null }
  if (!validAssetData(data)) data = 'data:application/octet-stream;base64,' + data.slice(data.indexOf(',') + 1)
  const key = 'file-' + cyrb53(data).toString(36)
  if (!S.doc.assets[key] && !docRoom(data.length)) return null
  S.doc.assets[key] = data
  return { src: 'asset:' + key, name, size: blob.size }
}
/** Hand the finished blob to the user as a download (embed failed: never silently drop a recording). */
function arDownloadBlob(blob, name) {
  const u = URL.createObjectURL(blob)
  const a = h('a')
  a.setAttribute('href', u)
  a.setAttribute('download', name)
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(u), 4000)
}
/** Insert audio block + empty transcript paragraph below it, at anchor (or page end). */
function arInsertAudio(pageId, anchorId, media) {
  const p = pageId ? pageById(pageId) : curPage() // Never land on the wrong page when the target is gone
  if (!p) return ''
  const audio = newBlock('audio', media), transcript = newBlock('p')
  commit(() => {
    const blocks = p.blocks
    const i = anchorId ? blocks.findIndex((b) => b.id === anchorId) : -1
    if (i < 0) { blocks.push(audio, transcript); return }
    const anchor = blocks[i]
    setIndent(audio, indentOf(anchor))
    setIndent(transcript, indentOf(anchor))
    const emptySpot = (anchor.type === 'p' && !htmlToText(anchor.html)) || (MEDIA_TYPES.has(anchor.type) && !isLinkMedia(anchor.type) && !anchor.src)
    if (emptySpot) blocks.splice(i, 1, audio, transcript)
    else blocks.splice(i + 1, 0, audio, transcript)
  }, p === curPage() ? { focus: [transcript.id, 0] } : {})
  return audio.id
}
function arB64Blob(b64, mime) {
  const bin = atob(b64), arr = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i)
  return new Blob([arr], { type: mime })
}
// ---- Browser chunk journal (IndexedDB): tab crash/reload recovery -----------------
function arIdbOpen() {
  return new Promise((res, rej) => {
    if (typeof indexedDB === 'undefined') { rej(new Error('no indexedDB')); return }
    const rq = indexedDB.open('offidia-audio-record', 1)
    rq.onupgradeneeded = () => {
      const db = rq.result
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta')
      if (!db.objectStoreNames.contains('chunks')) db.createObjectStore('chunks')
    }
    rq.onsuccess = () => res(rq.result)
    rq.onerror = () => rej(rq.error)
    rq.onblocked = () => rej(new Error('indexedDB blocked'))
  })
}
async function arIdb(store, mode, fn) {
  const db = await arIdbOpen()
  return new Promise((res, rej) => {
    const tx = db.transaction(store, mode)
    let out
    const rq = fn(tx.objectStore(store))
    if (rq) { rq.onsuccess = () => { out = rq.result }; rq.onerror = () => rej(rq.error) }
    tx.oncomplete = () => { db.close(); res(out) }
    tx.onerror = () => { db.close(); rej(tx.error) }
  })
}
const arIdbPut = (store, key, val) => arIdb(store, 'readwrite', (s) => s.put(val, key)).catch(() => {})
const arIdbGet = (store, key) => arIdb(store, 'readonly', (s) => s.get(key)).catch(() => null)
async function arIdbChunks(id) {
  const db = await arIdbOpen()
  const rows = await new Promise((res, rej) => {
    const out = []
    const rq = db.transaction('chunks').objectStore('chunks').openCursor(IDBKeyRange.bound(id + ':', id + ':\uffff'))
    rq.onsuccess = () => { const c = rq.result; if (c) { out.push(c.value); c.continue() } else res(out) }
    rq.onerror = () => rej(rq.error)
  })
  db.close()
  return rows.sort((a, b) => a.n - b.n)
}
async function arIdbClearSession(id) {
  if (!id) return
  try {
    const db = await arIdbOpen()
    await new Promise((res) => {
      const tx = db.transaction(['meta', 'chunks'], 'readwrite')
      const metaStore = tx.objectStore('meta')
      const mrq = metaStore.get('session')
      mrq.onsuccess = () => { const m = mrq.result; if (m && m.id === id) metaStore.delete('session') } // Only clear the pointer if it still names this session
      const rq = tx.objectStore('chunks').openCursor(IDBKeyRange.bound(id + ':', id + ':\uffff'))
      rq.onsuccess = () => { const c = rq.result; if (c) { c.delete(); c.continue() } }
      tx.oncomplete = () => res()
      tx.onerror = () => res()
    })
    db.close()
  } catch { /* IndexedDB unavailable: nothing journaled */ }
}
/** Recover a browser recording interrupted by tab close/crash/reload. True when a session was consumed. */
async function arRecoverPending() {
  if (arState) return false
  let meta = null
  try { meta = await arIdbGet('meta', 'session') } catch { return false }
  if (!meta || !meta.id) return false
  let rows = []
  try { rows = await arIdbChunks(meta.id) } catch { return false }
  if (!rows.length) { await arIdbClearSession(meta.id); return false }
  const type = meta.mime || 'audio/webm'
  const blob = new Blob(rows.map((r) => r.blob), { type })
  const name = arName(type, meta.nameBase || '', meta.at)
  const media = await arEmbedBlob(blob, name)
  if (media) {
    if (!arInsertAudio(meta.pageId, meta.anchorId, media)) { toast(tt("Couldn't save the recording"), 5000); return false } // Journal kept for a later retry
    toast(tt('Audio added'))
    await arIdbClearSession(meta.id)
  } else {
    arDownloadBlob(blob, name)
    toast(tt('Downloaded the recording instead'))
    // Journal kept: a WebView without a download listener may have swallowed the click; recovery can retry the embed
  }
  return true
}
function arCheckRecovery() {
  if (arRecoveryChecked || arState) return
  void (async () => {
    let meta = null
    try { meta = await arIdb('meta', 'readonly', (s) => s.get('session')) } catch { return } // Transient IDB failure: do not latch, retry on next visibility
    arRecoveryChecked = true
    if (meta && meta.id && !arState) toastAction(tt('Recover interrupted recording'), tt('Recover'), () => void arRecoverPending(), 15000)
  })()
}
// ---- Screen wake lock (browser recording only) ------------------------------------
async function arWakeLock(on) {
  try {
    if (on) {
      if (arWake && !arWake.released) return
      arWake = null // Browser auto-releases on hide; the stale handle must not block reacquire
      if (!navigator.wakeLock) return
      const gen = ++arWakeGen
      const w = await navigator.wakeLock.request('screen')
      if (gen !== arWakeGen) { await w.release().catch(() => {}); return } // Released/cancelled while requesting: do not leak the late handle
      arWake = w
      if (w.addEventListener) w.addEventListener('release', () => { if (arWake === w) arWake = null })
    } else {
      arWakeGen++
      const w = arWake
      arWake = null
      if (w) await w.release().catch(() => {})
    }
  } catch { /* Unsupported or denied (hidden tab): recording continues without it */ }
}
// ---- Native result: peek, handle once, ack after successful insert ----------------
async function arPeekNative(np) {
  try {
    if (typeof np.peekAudioRecord === 'function') return await np.peekAudioRecord()
    if (typeof np.consumeAudioRecord === 'function') return await np.consumeAudioRecord() // Older APK: destructive read
  } catch { /* Plugin unavailable */ }
  return null
}
async function arAckNative(np, id) {
  try { if (np && typeof np.ackAudioRecord === 'function') await np.ackAudioRecord({ id: id || '' }) } catch { /* Stays pending for the next pass */ }
}
function arRetryNative(np) {
  try { if (np && typeof np.retryAudioRecord === 'function') np.retryAudioRecord().catch(() => {}) } catch { /* unavailable */ }
}
/** Native result (R2 hash, or on-device file fallback) → insert into its target page. True when consumed. */
async function arHandleNativeResult(r) {
  const np = arNativeRec()
  if (!r || r.state === 'saving' || (!r.hash && !r.path && !r.error)) return false
  if (r.id && arHandledIds.has(r.id)) { await arAckNative(np, r.id); return true }
  if (r.id && arHandlingIds.has(r.id)) return true // Another pass (poll/visibility race) owns this id right now
  if (r.id) arHandlingIds.add(r.id)
  const ackDone = async () => { if (r.id) { arHandledIds.add(r.id); arNotifiedIds.delete(r.id); arHandlingIds.delete(r.id) } await arAckNative(np, r.id || '') }
  const pageId = r.pageId || '', anchorId = r.anchorId || ''
  const name = r.name || arName(r.mime || 'audio/mp4', arBaseName(pageById(pageId)))
  if (r.hash) { // Hash present only when the upload actually succeeded (native contract)
    MONGO.manifest[r.hash] = r.hash // self-map: page-save validation resolves asset:<hash> through the manifest
    MONGO.assetKnown.add(r.hash)
    try { const res = await mongoFetch('/api/assets/' + r.hash, { raw: true }, 30000, true); MONGO.assetUrls[r.hash] = URL.createObjectURL(await res.blob()) } catch { /* Preload fills it on next load */ }
    if (!arInsertAudio(pageId, anchorId, { src: 'asset:' + r.hash, name, size: r.size || 0 })) { if (r.id) arHandlingIds.delete(r.id); toast(tt("Couldn't save the recording"), 5000); return true }
    toast(tt('Audio added'))
    await ackDone()
    return true
  }
  if (r.path) {
    const alreadyNotified = !!(r.id && arNotifiedIds.has(r.id)) // Suppress repeat toasts, never repeat attempts: a transient fail may heal by next foreground
    const blob = await (async () => {
      try {
        const f = np && await np.readAudioFile({ path: r.path })
        return f && f.base64 ? arB64Blob(f.base64, r.mime || 'audio/mp4') : null
      } catch { return null }
    })()
    const media = blob ? await arEmbedBlob(blob, name) : null
    if (media && arInsertAudio(pageId, anchorId, media)) { toast(tt('Audio added')); await ackDone(); return true }
    if (r.id) { arNotifiedIds.add(r.id); arHandlingIds.delete(r.id) }
    arRetryNative(np)
    if (!alreadyNotified) toast(tt('Recording saved on this device, but could not be added to the note'), 5000)
    return true // No ack: pending kept for upload retry on foreground/online
  }
  toast(tt("Couldn't save the recording"), 5000)
  await ackDone()
  return true
}
/** Result left by a notification stop (or app restart): insert/retry when no recorder modal owns it. */
async function arConsumePending() {
  const np = arNativeRec()
  if (!np || (arState && arState.mode === 'native')) return
  const r = await arPeekNative(np)
  if (!r) return
  if (r.state === 'saving' || (r.path && !r.hash && (r.size || 0) > AR_EMBED_MAX)) { arRetryNative(np); return }
  await arHandleNativeResult(r)
}
function arStopTracks(st) {
  if (st.stream) st.stream.getTracks().forEach((t) => { try { t.stop() } catch { /* already stopped */ } })
}
function arCleanup(st) {
  clearInterval(st.timer)
  clearInterval(st.poll)
  arStopTracks(st)
  void arWakeLock(false)
  if (st.sessionId) void arIdbClearSession(st.sessionId)
  if (arState === st) arState = null
}
async function arStartBrowser(st) {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || typeof MediaRecorder === 'undefined') return false
  try {
    st.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })
    st.rec = new MediaRecorder(st.stream, st.mime ? { mimeType: st.mime } : undefined)
  } catch { arStopTracks(st); return false }
  st.sessionId = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : 'r' + Date.now()
  st.chunkN = 0
  const prevSession = await arIdbGet('meta', 'session')
  if (prevSession && prevSession.id && prevSession.id !== st.sessionId) void arIdbClearSession(prevSession.id) // Sweep an orphaned journal before taking the single meta slot
  void arIdbPut('meta', 'session', { id: st.sessionId, pageId: st.pageId, anchorId: st.anchorId, mime: st.mime, nameBase: st.nameBase, at: Date.now() })
  st.rec.ondataavailable = (e) => {
    if (!e.data || !e.data.size) return
    st.chunks.push(e.data)
    if (st.sessionId) void arIdbPut('chunks', st.sessionId + ':' + String(st.chunkN).padStart(8, '0'), { n: st.chunkN++, blob: e.data })
  }
  st.rec.onerror = () => { toast(tt("Couldn't save the recording"), 5000); arCancel(st) }
  st.rec.onstop = () => void arFinishBrowser(st)
  try { st.rec.start(1000) } catch { arStopTracks(st); return false }
  st.t0 = Date.now() // Timer starts when capture actually starts, not at permission prompt
  return true
}
async function arFinishBrowser(st) {
  arStopTracks(st)
  if (st.discard || st.done) return
  st.done = true
  const type = (st.rec && st.rec.mimeType) || st.mime || (st.chunks[0] || {}).type || 'audio/webm'
  const blob = new Blob(st.chunks, { type })
  const name = arName(type, st.nameBase)
  const media = blob.size ? await arEmbedBlob(blob, name) : null
  if (media && arInsertAudio(st.pageId, st.anchorId, media)) toast(tt('Audio added'))
  else if (blob.size) { arDownloadBlob(blob, name); toast(tt('Downloaded the recording instead')) }
  if (st.close) st.close()
}
function arCancel(st) {
  if (st.done) return
  st.discard = true
  st.done = true
  if (st.mode === 'native') { const np = arNativeRec(); if (np) np.cancelAudioRecord().catch(() => {}) }
  else if (st.rec && st.rec.state !== 'inactive') { try { st.rec.stop() } catch { /* already stopped */ } }
  arStopTracks(st)
  if (st.close) st.close()
}
function arStop(st, statusEl, buttons) {
  if (st.done) return
  if (st.mode === 'native') {
    st.savingAt = Date.now()
    statusEl.textContent = tt('Saving…')
    buttons.forEach((b) => { if (b) b.disabled = true })
    const np = arNativeRec()
    if (np) np.stopAudioRecord().catch(() => {})
    return // The poll finishes the flow once the service writes its final result
  }
  if (st.rec && st.rec.state !== 'inactive') {
    try { if (st.pauseAt) st.rec.resume(); st.rec.stop() } catch { void arFinishBrowser(st) }
  }
}
function arPauseToggle(st, btn, statusEl) {
  if (!st.rec || st.done) return
  try {
    if (st.pauseAt) { st.pausedMs += Date.now() - st.pauseAt; st.pauseAt = 0; st.rec.resume(); btn.textContent = tt('Pause'); statusEl.textContent = tt('Recording') }
    else { st.pauseAt = Date.now(); st.rec.pause(); btn.textContent = tt('Resume'); statusEl.textContent = tt('Paused') }
  } catch { /* Recorder state race */ }
}
async function arFinishNative(st, r) {
  if (st.done) return
  st.done = true
  await arHandleNativeResult(r)
  if (st.close) st.close()
}
async function arPollNative(st) {
  if (st.done || st.mode !== 'native') return
  const np = arNativeRec()
  if (!np) return
  if (st.savingAt && Date.now() - st.savingAt > 300000) {
    st.done = true
    arRetryNative(np) // Result stays pending; foreground/visibility pass retries and inserts
    toast(tt("Couldn't save the recording"), 5000)
    if (st.close) st.close()
    return
  }
  if (st.bigPathAt && Date.now() - st.bigPathAt > 300000) { st.done = true; arRetryNative(np); toast(tt("Couldn't save the recording"), 5000); if (st.close) st.close(); return }
  const r = await arPeekNative(np)
  if (!r || r.state === 'saving') return // Service still uploading; saving state carries the file path
  if (r.path && !r.hash && (r.size || 0) > AR_EMBED_MAX) {
    if (!st.bigPathAt) st.bigPathAt = Date.now()
    if (!st.retried) { st.retried = true; arRetryNative(np) }
    return // Too large for the bridge embed: wait for the retry upload result
  }
  if (r.hash || r.path || r.error) await arFinishNative(st, r)
}
async function openAudioRecorder(anchorId) {
  const page = curPage()
  if (!page || arState) return
  const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'].find((m) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(m)) || ''
  const st = { pageId: page.id, anchorId: anchorId || '', nameBase: arBaseName(page), mode: 'browser', mime, chunks: [], stream: null, rec: null, t0: 0, pausedMs: 0, pauseAt: 0, savingAt: 0, retried: false, sessionId: '', chunkN: 0, timer: 0, poll: 0, close: null, done: false, discard: false }
  const np = arNativeRec()
  if (np) {
    let nativeErr = ''
    try {
      const r = await np.startAudioRecord({ pageId: st.pageId, anchorId: st.anchorId, nameBase: st.nameBase })
      if (r && r.ok === false) throw new Error(r.error || 'native unavailable')
      st.mode = 'native'
      st.t0 = Date.now()
    } catch (e) {
      nativeErr = String((e && e.message) || e || '')
      if (/already/i.test(nativeErr)) { toast(tt('Already recording')); return }
      if (!await arStartBrowser(st)) {
        if (/permission/i.test(nativeErr) && typeof toastAction === 'function') toastAction(tt('Microphone permission denied'), tt('Open settings'), () => { try { if (np.openAppSettings) np.openAppSettings() } catch { /* unavailable */ } }, 8000)
        else toast(tt('Could not start the microphone'))
        return
      }
    }
  } else if (!await arStartBrowser(st)) { toast(tt('Could not start the microphone')); return }
  arState = st
  if (st.mode === 'browser') void arWakeLock(true)
  const timeEl = h('div', { class: 'ar-time' }, '00:00')
  const statusEl = h('div', { class: 'ar-status' }, tt('Recording'))
  const cancelBtn = h('button', { class: 'ar-btn ar-cancel', onclick: () => arCancel(st) }, tt('Cancel'))
  const pauseBtn = st.mode === 'browser' ? h('button', { class: 'ar-btn', onclick: () => arPauseToggle(st, pauseBtn, statusEl) }, tt('Pause')) : null
  const stopBtn = h('button', { class: 'ar-btn ar-stop', onclick: () => arStop(st, statusEl, [pauseBtn, stopBtn, cancelBtn]) }, tt('Stop'))
  const body = h('div', { class: 'ar-box' }, timeEl, statusEl, h('div', { class: 'ar-btns' }, pauseBtn, stopBtn, cancelBtn))
  st.timer = setInterval(() => { timeEl.textContent = arFmt(arElapsed(st)) }, 250)
  if (st.mode === 'native') st.poll = setInterval(() => void arPollNative(st), 1000)
  try { await modal({ title: tt('Record audio'), body, actions: [], canDismiss: () => !!st.done, onOpen: ({ close }) => { st.close = close } }) } finally { arCleanup(st) }
}
// Notification-stop results land while the app is away; pick them up on return. Wake lock is auto-released on hide, so reacquire.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return
  if (arState && arState.mode === 'browser') void arWakeLock(true)
  void arConsumePending()
  arCheckRecovery()
})
setTimeout(() => arCheckRecovery(), 800)
