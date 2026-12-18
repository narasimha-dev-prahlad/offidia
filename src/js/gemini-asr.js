// ---- Gemini Live transcription via own server (mic dictation) -----------------------------------
// Browser sends 16 kHz PCM frames to /api/asr/gemini (ticket auth, no key, no ?key= URL);
// server opens BidiGenerateContent upstream with its own key + setup frame, advances
// model×key slots server-side pre-transcript, forwards serverContent verbatim.
// Cumulative text = committed VERBATIM finals + current interim.
const TRANSCRIBE_MODELS = ['meta', 'gemini-transcribe-1', 'gemini-3.5-transcribe', 'gemini-transcribe-live-1', 'gemini-3.5-transcribe-live']
const TRANSCRIBE_LIVE_MODELS = ['gemini-transcribe-live-1', 'gemini-3.5-transcribe-live']
const GEMINI_ASR_SESSION_MS = 570000 // 9.5 min proactive reconnect (server cap 10 min)
/** Allowlist reader for offidia:transcribe-model pref; any other value behaves as meta. */
function geminiTranscribePref(v) {
  let val = v
  if (val === undefined) { try { val = lsGet('offidia:transcribe-model', 'meta') } catch { val = 'meta' } }
  return TRANSCRIBE_MODELS.includes(val) ? val : 'meta'
}
function transcribeModelPref(v) { return geminiTranscribePref(v) }
/** Live model for mic dictation from any pref value; '' for meta. Batch pref maps to its Live sibling. */
function geminiLiveSibling(v) {
  const p = geminiTranscribePref(v)
  if (p === 'gemini-transcribe-1') return 'gemini-transcribe-live-1'
  if (p === 'gemini-3.5-transcribe') return 'gemini-3.5-transcribe-live'
  return TRANSCRIBE_LIVE_MODELS.includes(p) ? p : ''
}
/** Batch model for audio transcription; meta defaults to gemini-transcribe-1, Live maps to batch sibling. */
function geminiBatchSibling(v) {
  const p = geminiTranscribePref(v)
  if (p === 'gemini-3.5-transcribe-live' || p === 'gemini-3.5-transcribe') return 'gemini-3.5-transcribe'
  return 'gemini-transcribe-1'
}
function geminiAudioModel(v) { return geminiBatchSibling(v) }
function geminiOtherBatch(m) { return m === 'gemini-3.5-transcribe' ? 'gemini-transcribe-1' : 'gemini-3.5-transcribe' }
/** Ordered batch models for audio; gemini-3.5-transcribe skipped beyond its 3600 s limit. Mirror of server/src/asr.ts. */
function geminiBatchChain(v, duration) {
  const first = geminiBatchSibling(v)
  return [first, geminiOtherBatch(first)].filter((m) => !(m === 'gemini-3.5-transcribe' && isFinite(duration) && duration > 3600))
}
function geminiPcmB64(int16) {
  const bytes = new Uint8Array(int16.buffer, int16.byteOffset, int16.byteLength)
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}
/**
 * Start one Gemini Live dictation session through the server proxy.
 * Callbacks: onPartial(cumulative), onFinal(cumulative) once, onError(message) once —
 * exactly one terminal fires. Returns stop() immediately (ticket fetch async): sends
 * audioStreamEnd, keeps reading until proxy close or 8 s timeout. Never auto-sends.
 */
function geminiAsrStart({ model, onPartial, onFinal, onError, sessionMs } = {}) {
  let ws = null, stream = null, ctx = null, src = null, sp = null, gain = null
  let setupDone = false, wsEstablished = false, intentionalReconnect = false, connecting = false
  let pending = [], maxPending = 360
  let done = false, stopped = false, endSent = false, endTimer = null, sessionTimer = null
  let committed = '', interim = '', lastCumulative = '', gotTranscript = false, reconnectFails = 0
  const finish = (fn, arg) => {
    if (done) return
    done = true
    if (endTimer) { clearTimeout(endTimer); endTimer = null }
    if (sessionTimer) { clearTimeout(sessionTimer); sessionTimer = null }
    if (fn) fn(arg)
  }
  const cleanupAudio = () => {
    try { if (sp) sp.disconnect() } catch { /* already gone */ }
    try { if (src) src.disconnect() } catch { /* already gone */ }
    try { if (gain) gain.disconnect() } catch { /* already gone */ }
    if (stream) for (const t of stream.getTracks()) try { t.stop() } catch { /* already gone */ }
    stream = null
    if (ctx) { const c = ctx; ctx = null; try { void c.close() } catch { /* already gone */ } }
  }
  const fail = (msg) => {
    cleanupAudio()
    if (sessionTimer) { clearTimeout(sessionTimer); sessionTimer = null }
    const cur = ws; ws = null
    finish(onError, String(msg || 'Could not start the microphone'))
    try { if (cur) cur.close() } catch { /* already gone */ }
  }
  const paint = () => {
    lastCumulative = committed + interim
    if (onPartial) onPartial(lastCumulative)
  }
  const foldInterim = () => {
    if (!interim) return
    committed += interim; interim = ''; lastCumulative = committed
  }
  const sendFrame = (f) => { if (ws && ws.readyState === 1) ws.send(f) }
  const pump = (f) => {
    if (!stopped && !done && setupDone && ws && ws.readyState === 1) { sendFrame(f); return }
    pending.push(f)
    while (pending.length > maxPending) pending.shift() // bounded buffer, drop oldest
  }
  const flushPending = () => {
    const q = pending; pending = [] // splice-clear first: buffered gap audio sent exactly once
    for (const f of q) sendFrame(f)
  }
  async function connect() {
    if (stopped || done || connecting) return
    connecting = true
    let ticket = ''
    try { ticket = await asrTicket({ provider: 'gemini', model }) } catch (e) {
      connecting = false
      if (stopped) finish(onFinal, lastCumulative || committed || '')
      else fail(asrTicketFailText(e, 'Gemini API key not set. Add it in Settings.'))
      return
    }
    connecting = false
    if (stopped || done) return
    if (!ticket) { fail('Gemini API key not set. Add it in Settings.'); return }
    setupDone = false; wsEstablished = false
    const Ctor = window.__geminiAsrWS || window.WebSocket
    let my = null
    try { my = new Ctor(mongoWsUrl('/api/asr/gemini?ticket=' + encodeURIComponent(ticket))) } catch (e) { fail('gemini: ' + (e && e.message ? e.message : 'connection failed')); return }
    ws = my
    my.onopen = () => {
      if (ws !== my || stopped) { try { my.close() } catch { /* already gone */ } return }
      if (intentionalReconnect) { intentionalReconnect = false; try { my.close() } catch { /* gone */ } /* onclose reconnects same model */ }
      /* server sends setup frame upstream; nothing to send from here */
    }
    my.onmessage = (e) => {
      if (ws !== my || done) return
      let m = null
      try { m = JSON.parse(typeof e.data === 'string' ? e.data : String(e.data)) } catch { return }
      if (!m || typeof m !== 'object') return
      if (m.type === 'error') { fail(String(m.message || 'Gemini transcription error')); return }
      if (m.setupComplete) {
        setupDone = true; wsEstablished = true
        if (sessionTimer) clearTimeout(sessionTimer)
        sessionTimer = setTimeout(() => triggerReconnect(), isFinite(sessionMs) && sessionMs > 0 ? sessionMs : GEMINI_ASR_SESSION_MS)
        flushPending()
        return
      }
      const sc = m.serverContent || null
      if (sc && sc.goAway != null) { triggerReconnect(); return }
      if (m.goAway !== undefined && m.goAway != null) { triggerReconnect(); return }
      if (!sc) return
      const it = sc.interimInputTranscription
      if (it && typeof it.text === 'string' && it.text) { interim = it.text; gotTranscript = true; reconnectFails = 0; paint() }
      const ft = sc.inputTranscription
      if (ft && typeof ft.text === 'string' && ft.text) { committed += ft.text; interim = ''; gotTranscript = true; reconnectFails = 0; paint() }
      // Empty final segment: ignore — never wipe interim/last cumulative (FR-7).
    }
    my.onclose = (e) => { if (ws === my) handleClose(e && e.code, (e && e.reason) || '') }
    my.onerror = () => { /* close event carries the code; handling there owns fail/reconnect */ }
  }
  function triggerReconnect() {
    if (stopped || done) return
    foldInterim()
    if (sessionTimer) { clearTimeout(sessionTimer); sessionTimer = null }
    intentionalReconnect = true
    setupDone = false
    const cur = ws
    if (cur) { try { cur.close() } catch { /* already gone */ } }
    else if (connecting) { /* in-flight connect sees intentionalReconnect on open and cycles */ }
    else { intentionalReconnect = false; connect() }
    // With a live socket, onclose performs the same-model reconnect (fresh ticket).
  }
  function handleClose(code, reason) {
    if (sessionTimer) { clearTimeout(sessionTimer); sessionTimer = null }
    const wasSetup = wsEstablished
    ws = null; setupDone = false; wsEstablished = false
    if (done) return
    if (stopped) {
      if (endSent) finish(onFinal, lastCumulative || committed || '')
      return
    }
    if (intentionalReconnect) { intentionalReconnect = false; connect(); return } // same model, finals preserved
    if (endSent) { finish(onFinal, lastCumulative || committed || ''); return }
    if (gotTranscript) {
      if (wasSetup && reconnectFails < 2) { reconnectFails++; foldInterim(); connect(); return } // bounded same-model reconnect, fresh ticket
      fail('gemini: connection closed' + (code ? ' (' + code + ')' : '')); return
    }
    fail('gemini: connection closed' + (code ? ' (' + code + ')' : '') + (reason ? ' · server: ' + reason : ''))
  }
  function stop() {
    if (stopped) return
    stopped = true
    intentionalReconnect = false // stop cancels any pending reconnect
    if (sessionTimer) { clearTimeout(sessionTimer); sessionTimer = null }
    cleanupAudio()
    if (done) return
    const cur = ws
    if (cur && cur.readyState === 1) {
      endSent = true
      try { cur.send(JSON.stringify({ realtimeInput: { audioStreamEnd: true } })) } catch { /* closing below */ }
      endTimer = setTimeout(() => {
        if (done) return
        try { cur.close() } catch { /* already gone */ }
        finish(onFinal, lastCumulative || committed || '')
      }, 8000)
    } else {
      try { if (cur) cur.close() } catch { /* already gone */ }
      finish(onFinal, lastCumulative || committed || '')
    }
  }
  const liveModel = geminiLiveSibling(model) // batch value maps to its Live sibling; meta/unknown has none
  if (!liveModel) { fail('Gemini API key not set. Add it in Settings.'); return stop }
  model = liveModel
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { fail('Could not start the microphone'); return stop }
  connect()
  navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }).then((s) => {
    stream = s
    if (stopped) { cleanupAudio(); return }
    const ACtor = window.AudioContext || window.webkitAudioContext
    ctx = new ACtor()
    if (ctx.resume) { try { void ctx.resume() } catch { /* shows as silence */ } }
    src = ctx.createMediaStreamSource(s)
    sp = ctx.createScriptProcessor(4096, 1, 1)
    gain = ctx.createGain()
    gain.gain.value = 0
    sp.onaudioprocess = (e) => {
      if (stopped) return
      const down = metaDownsample(e.inputBuffer.getChannelData(0), ctx.sampleRate, 16000)
      const data = geminiPcmB64(metaToInt16(down))
      pump(JSON.stringify({ realtimeInput: { audio: { data, mimeType: 'audio/pcm;rate=16000' } } }))
    }
    src.connect(sp); sp.connect(gain); gain.connect(ctx.destination)
  }).catch((e) => fail(e && e.message ? e.message : 'Could not start the microphone'))
  return stop
}
