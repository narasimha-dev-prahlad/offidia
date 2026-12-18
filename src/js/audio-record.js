// ---- Audio notes: record from the topbar ⋯ menu ---------------------------------
// Browser: getUserMedia + MediaRecorder. Android app: native AudioRecordService
// (microphone foreground service) so recording survives screen-off; the modal
// polls consumeAudioRecord for the finished result.
const AR_MAX = 100 * 1024 * 1024 // mirrors MEDIA_MAX in block-media.js: larger recordings are refused, not linked
let arState = null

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
function arName(mime) {
  const d = new Date(), p2 = (n) => String(n).padStart(2, '0')
  return `Audio ${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}.${p2(d.getMinutes())}.${arExt(mime)}`
}
function arFmt(ms) {
  const s = Math.floor(ms / 1000)
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}
function arElapsed(st) {
  return ((st.pauseAt || Date.now()) - st.t0 - st.pausedMs)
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
/** Insert audio block + empty transcript paragraph below it, at anchor (or page end). */
function arInsertAudio(pageId, anchorId, media) {
  const p = pageById(pageId) || curPage()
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
/** Native result (R2 hash, or on-device file fallback) → insert into its target page. True when consumed. */
async function arHandleNativeResult(r) {
  if (!r || (!r.hash && !r.path && !r.error)) return false
  const pageId = r.pageId || '', anchorId = r.anchorId || '', name = r.name || arName(r.mime || 'audio/mp4')
  if (r.hash) {
    MONGO.manifest[r.hash] = r.hash // self-map: page-save validation resolves asset:<hash> through the manifest
    MONGO.assetKnown.add(r.hash)
    try { const res = await mongoFetch('/api/assets/' + r.hash, { raw: true }, 30000, true); MONGO.assetUrls[r.hash] = URL.createObjectURL(await res.blob()) } catch { /* Preload fills it on next load */ }
    arInsertAudio(pageId, anchorId, { src: 'asset:' + r.hash, name, size: r.size || 0 })
    toast(tt('Audio added'))
    return true
  }
  if (r.path) {
    const np = arNativeRec()
    try {
      const f = np && await np.readAudioFile({ path: r.path })
      const media = f && f.base64 ? await arEmbedBlob(arB64Blob(f.base64, r.mime || 'audio/mp4'), name) : null
      if (media) { arInsertAudio(pageId, anchorId, media); toast(tt('Audio added')); return true }
    } catch { /* Fall through to the error toast */ }
    toast(tt('Recording saved on this device, but could not be added to the note'), 5000)
    return true
  }
  toast(tt("Couldn't save the recording"), 5000)
  return true
}
/** Result left by a notification stop (or app restart): insert when no recorder modal owns it. */
async function arConsumePending() {
  const np = arNativeRec()
  if (!np || (arState && arState.mode === 'native')) return
  try { await arHandleNativeResult(await np.consumeAudioRecord()) } catch { /* Plugin unavailable */ }
}
function arStopTracks(st) {
  if (st.stream) st.stream.getTracks().forEach((t) => { try { t.stop() } catch { /* already stopped */ } })
}
function arCleanup(st) {
  clearInterval(st.timer)
  clearInterval(st.poll)
  arStopTracks(st)
  if (arState === st) arState = null
}
async function arStartBrowser(st) {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || typeof MediaRecorder === 'undefined') return false
  try {
    st.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })
    st.rec = new MediaRecorder(st.stream, st.mime ? { mimeType: st.mime } : undefined)
  } catch { return false }
  st.rec.ondataavailable = (e) => { if (e.data && e.data.size) st.chunks.push(e.data) }
  st.rec.onerror = () => { toast(tt("Couldn't save the recording"), 5000); arCancel(st) }
  st.rec.onstop = () => void arFinishBrowser(st)
  try { st.rec.start(1000) } catch { arStopTracks(st); return false }
  return true
}
async function arFinishBrowser(st) {
  arStopTracks(st)
  if (st.discard || st.done) return
  st.done = true
  const type = (st.rec && st.rec.mimeType) || st.mime || (st.chunks[0] || {}).type || 'audio/webm'
  const blob = new Blob(st.chunks, { type })
  const media = blob.size ? await arEmbedBlob(blob, arName(type)) : null
  if (media) { arInsertAudio(st.pageId, st.anchorId, media); toast(tt('Audio added')) }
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
    return // The poll finishes the flow once the service writes its result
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
  if (st.savingAt && Date.now() - st.savingAt > 300000) { st.done = true; toast(tt("Couldn't save the recording"), 5000); if (st.close) st.close(); return }
  const np = arNativeRec()
  if (!np) return
  let r = null
  try { r = await np.consumeAudioRecord() } catch { return }
  if (r && (r.hash || r.path || r.error)) await arFinishNative(st, r)
}
async function openAudioRecorder(anchorId) {
  const page = curPage()
  if (!page || arState) return
  const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'].find((m) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(m)) || ''
  const st = { pageId: page.id, anchorId: anchorId || '', mode: 'browser', mime, chunks: [], stream: null, rec: null, t0: Date.now(), pausedMs: 0, pauseAt: 0, savingAt: 0, timer: 0, poll: 0, close: null, done: false, discard: false }
  const np = arNativeRec()
  if (np) {
    try {
      const r = await np.startAudioRecord({ pageId: st.pageId, anchorId: st.anchorId })
      if (r && r.ok === false) throw new Error(r.error || 'native unavailable')
      st.mode = 'native'
    } catch { if (!await arStartBrowser(st)) { toast(tt('Microphone permission denied'), 5000); return } }
  } else if (!await arStartBrowser(st)) { toast(tt('Could not start the microphone')); return }
  arState = st
  const timeEl = h('div', { class: 'ar-time' }, '00:00')
  const statusEl = h('div', { class: 'ar-status' }, tt('Recording'))
  const cancelBtn = h('button', { class: 'ar-btn ar-cancel', onclick: () => arCancel(st) }, tt('Cancel'))
  const pauseBtn = st.mode === 'browser' ? h('button', { class: 'ar-btn', onclick: () => arPauseToggle(st, pauseBtn, statusEl) }, tt('Pause')) : null
  const stopBtn = h('button', { class: 'ar-btn ar-stop', onclick: () => arStop(st, statusEl, [pauseBtn, stopBtn, cancelBtn]) }, tt('Stop'))
  const body = h('div', { class: 'ar-box' }, timeEl, statusEl, h('div', { class: 'ar-btns' }, pauseBtn, stopBtn, cancelBtn))
  st.timer = setInterval(() => { timeEl.textContent = arFmt(arElapsed(st)) }, 250)
  if (st.mode === 'native') st.poll = setInterval(() => void arPollNative(st), 1000)
  await modal({ title: tt('Record audio'), body, actions: [], canDismiss: () => !!st.done, onOpen: ({ close }) => { st.close = close } })
  arCleanup(st)
}
// Notification-stop results land while the app is away; pick them up on return.
document.addEventListener('visibilitychange', () => { if (!document.hidden) void arConsumePending() })
