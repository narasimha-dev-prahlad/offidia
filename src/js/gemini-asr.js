// ---- Gemini Live transcription (mic dictation) ---------------------------------------------
// BidiGenerateContent raw WS, ?key= auth (browser WS cannot set headers). Setup first frame,
// audio only after setupComplete, 16 kHz PCM16 base64. Cumulative text = committed VERBATIM
// finals + current interim. Chain advances only before first transcript (FR-12).
const TRANSCRIBE_MODELS = ['meta', 'gemini-transcribe-1', 'gemini-3.5-transcribe', 'gemini-transcribe-live-1', 'gemini-3.5-transcribe-live']
const TRANSCRIBE_BATCH_MODELS = ['gemini-transcribe-1', 'gemini-3.5-transcribe']
const TRANSCRIBE_LIVE_MODELS = ['gemini-transcribe-live-1', 'gemini-3.5-transcribe-live']
const GEMINI_ASR_SESSION_MS = 570000 // 9.5 min proactive reconnect (server cap 10 min)
const GEMINI_ASR_ADVANCE_CODES = [1008, 1011, 1006, 1012, 1013]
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
function geminiOtherLive(m) { return m === 'gemini-3.5-transcribe-live' ? 'gemini-transcribe-live-1' : 'gemini-3.5-transcribe-live' }
/** Ordered batch models for audio; gemini-3.5-transcribe skipped beyond its 3600 s limit. */
function geminiBatchChain(v, duration) {
  const first = geminiBatchSibling(v)
  return [first, geminiOtherBatch(first)].filter((m) => !(m === 'gemini-3.5-transcribe' && isFinite(duration) && duration > 3600))
}
/** Ordered Live slots: resolved+key1, other+key1, resolved+key2, other+key2. */
function geminiLiveChain(v, keys) {
  const first = geminiLiveSibling(v)
  if (!first) return []
  const models = [first, geminiOtherLive(first)]
  const slots = []
  ;(keys || []).filter(Boolean).forEach((key, ki) => models.forEach((model) => slots.push({ model, key, keyIndex: ki })))
  return slots
}
function geminiPcmB64(int16) {
  const bytes = new Uint8Array(int16.buffer, int16.byteOffset, int16.byteLength)
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}
/**
 * Start one Gemini Live dictation session. Callbacks: onPartial(cumulative), onFinal(cumulative) once,
 * onError(message) once — exactly one terminal fires. Returns stop(): sends audioStreamEnd, keeps
 * reading until server close or 8 s timeout. Never auto-sends (caller paints text only).
 */
function geminiAsrStart({ model, keys, onPartial, onFinal, onError, sessionMs } = {}) {
  const slots = geminiLiveChain(model, keys)
  let ws = null, stream = null, ctx = null, src = null, sp = null, gain = null
  let setupDone = false, wsEstablished = false, intentionalReconnect = false
  let pending = [], maxPending = 360
  let done = false, stopped = false, endSent = false, endTimer = null, sessionTimer = null
  let slotIdx = 0, committed = '', interim = '', lastCumulative = '', gotTranscript = false, reconnectFails = 0
  const slotLabel = () => { const s = slots[slotIdx]; return s ? s.model + ' key ' + (s.keyIndex + 1) : 'gemini' }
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
  function connect() {
    if (stopped || done) return
    const slot = slots[slotIdx]
    if (!slot) { fail('Gemini API key not set. Add it in Settings.'); return }
    setupDone = false; wsEstablished = false; intentionalReconnect = false
    const url = 'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=' + encodeURIComponent(slot.key)
    const Ctor = window.__geminiAsrWS || window.WebSocket
    let my = null
    try { my = new Ctor(url) } catch (e) {
      if (!gotTranscript && slotIdx + 1 < slots.length) { slotIdx++; connect(); return }
      fail(slotLabel() + ': ' + (e && e.message ? e.message : 'connection failed')); return
    }
    ws = my
    my.onopen = () => {
      if (ws !== my || stopped) { try { my.close() } catch { /* already gone */ } return }
      try {
        my.send(JSON.stringify({ setup: { model: 'models/' + slot.model, generationConfig: { responseModalities: ['TEXT'] }, inputAudioTranscription: { languageCodes: [], mode: 'VERBATIM' } } }))
      } catch (e) {
        if (!gotTranscript && slotIdx + 1 < slots.length) { slotIdx++; try { my.close() } catch { /* already gone */ } connect(); return }
        fail(slotLabel() + ': ' + (e && e.message ? e.message : 'connection failed'))
      }
    }
    my.onmessage = (e) => {
      if (ws !== my || done) return
      let m = null
      try { m = JSON.parse(typeof e.data === 'string' ? e.data : String(e.data)) } catch { return }
      if (!m || typeof m !== 'object') return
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
    my.onclose = (e) => { if (ws === my) handleClose(e && e.code) }
    my.onerror = () => { /* close event carries the code; handling there owns advance/reconnect */ }
  }
  function triggerReconnect() {
    if (stopped || done) return
    foldInterim()
    if (sessionTimer) { clearTimeout(sessionTimer); sessionTimer = null }
    intentionalReconnect = true
    setupDone = false
    const cur = ws
    if (cur) { try { cur.close() } catch { /* already gone */ } }
    else if (intentionalReconnect) { intentionalReconnect = false; connect() }
    // With a live socket, onclose performs the same-slot reconnect.
  }
  function handleClose(code) {
    if (sessionTimer) { clearTimeout(sessionTimer); sessionTimer = null }
    const wasSetup = wsEstablished
    ws = null; setupDone = false; wsEstablished = false
    if (done) return
    if (stopped) {
      if (endSent) finish(onFinal, lastCumulative || committed || '')
      return
    }
    if (intentionalReconnect) { intentionalReconnect = false; connect(); return } // same slot, finals preserved
    if (endSent) { finish(onFinal, lastCumulative || committed || ''); return }
    if (gotTranscript) {
      if (wasSetup && reconnectFails < 2) { reconnectFails++; foldInterim(); connect(); return } // same-slot reconnect, bounded
      fail(slotLabel() + ': connection closed' + (code ? ' (' + code + ')' : '')); return
    }
    if (code === 1007) { fail(slotLabel() + ': connection closed (1007)'); return }
    if (GEMINI_ASR_ADVANCE_CODES.includes(code)) {
      const label = slotLabel()
      slotIdx++
      if (slotIdx < slots.length) { connect(); return }
      fail(label + ': connection closed (' + code + ')'); return
    }
    fail(slotLabel() + ': connection closed' + (code ? ' (' + code + ')' : ''))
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
  if (!slots.length) { fail('Gemini API key not set. Add it in Settings.'); return stop }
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
