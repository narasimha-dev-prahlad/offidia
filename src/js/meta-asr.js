// ---- Meta ASR dictation via own server ---------------------------------------------------------
// Browser sends PCM to /api/asr/meta (ticket auth, no key); server injects the handshake
// with its server-side key and forwards transcript frames back. PUSH_TO_TALK + CUMULATIVE
// partials: audio only after ack (frame with sessionId, no type), stop via
// {"type":"endStream"} then final:true commits. No key ever enters the page.
/** Stored string pref: JSON-encoded (lsSet) or raw localStorage value. '' when absent. */
function metaAsrStored(key) {
  try {
    const raw = localStorage.getItem(key)
    if (raw == null) return ''
    try { const v = JSON.parse(raw); if (typeof v === 'string') return v } catch { /* raw value */ }
    return raw
  } catch { return '' }
}
/** Resample mono float samples fromRate→toRate: box averaging down, linear interp up. */
function metaDownsample(samples, fromRate, toRate = 24000) {
  const len = samples.length
  if (!len || fromRate === toRate) return Float32Array.from(samples)
  const ratio = fromRate / toRate
  const out = new Float32Array(Math.max(1, Math.floor(len / ratio)))
  if (ratio >= 1) {
    for (let i = 0; i < out.length; i++) {
      const a = Math.floor(i * ratio), b = Math.max(a + 1, Math.floor((i + 1) * ratio))
      let s = 0, n = 0
      for (let j = a; j < b && j < len; j++) { s += samples[j]; n++ }
      out[i] = n ? s / n : 0
    }
  } else {
    const p = i * ratio, a = Math.floor(p), f = p - a
    out[i] = a + 1 < len ? samples[a] * (1 - f) + samples[a + 1] * f : samples[a] || 0
  }
  return out
}
function metaToInt16(samples) {
  const out = new Int16Array(samples.length)
  for (let i = 0; i < samples.length; i++) {
    const v = Math.max(-1, Math.min(1, samples[i]))
    out[i] = Math.round(v * 32767)
  }
  return out
}
/**
 * Start one dictation session. Callbacks: onPartial(text) cumulative interim,
 * onFinal(text) once, onError(message) once. Returns stop() immediately (ticket fetch
 * and socket connect happen async): sends endStream, keeps reading until server closes
 * (final still delivered). Exactly one of onFinal/onError fires.
 */
/** RMS of one mic frame, 0..1, scaled so normal speech fills the mic; drives the level animation. */
function asrLevel(samples) {
  let s = 0
  for (let i = 0; i < samples.length; i++) s += samples[i] * samples[i]
  return Math.min(1, Math.sqrt(s / samples.length) * 4)
}
function metaAsrStart({ onPartial, onFinal, onError, onLevel } = {}) {
  let ws = null, stream = null, ctx = null, src = null, sp = null, gain = null
  let acked = false, queue = [], maxQueue = 12, done = false, endSent = false, stopped = false, endTimer = null
  let lastPartial = null
  const finish = (fn, arg) => { if (done) return; done = true; if (endTimer) { clearTimeout(endTimer); endTimer = null } if (fn) fn(arg) }
  const cleanupAudio = () => {
    try { if (sp) sp.disconnect() } catch { /* already gone */ }
    try { if (src) src.disconnect() } catch { /* already gone */ }
    try { if (gain) gain.disconnect() } catch { /* already gone */ }
    if (stream) for (const t of stream.getTracks()) try { t.stop() } catch { /* already gone */ }
    stream = null
    if (ctx) { const c = ctx; ctx = null; try { void c.close() } catch { /* already gone */ } }
  }
  const fail = (msg) => { cleanupAudio(); finish(onError, String(msg || 'Could not start the microphone')) }
  const sendFrame = (buf) => { if (ws && ws.readyState === 1) ws.send(buf) }
  const pump = (buf) => {
    if (acked) { sendFrame(buf); return }
    queue.push(buf)
    while (queue.length > maxQueue) queue.shift() // drop oldest, keep ≤1s queued
  }
  const onmessage = (e) => {
    let m = null
    try { m = JSON.parse(typeof e.data === 'string' ? e.data : String(e.data)) } catch { return }
    if (!acked && m.sessionId && !m.type) {
      acked = true
      for (const f of queue) sendFrame(f)
      queue = []
      return
    }
    if (m.type === 'transcript') {
      const t = m.transcript || ''
      if (m.final) { cleanupAudio(); finish(onFinal, t) } // server closes after final; do not close here (onclose would race finish with lastPartial)
      else { lastPartial = t; if (onPartial) onPartial(t) }
    } else if (m.type === 'error') fail(m.message || 'Voice transcription error')
  }
  const onclose = (e) => {
    cleanupAudio()
    if (done) return
    if (endSent && lastPartial != null) finish(onFinal, lastPartial)
    else if (e && e.code === 1000 && endSent) finish(onFinal, '')
    else fail('Voice connection closed' + (e && e.code ? ' (' + e.code + ')' : '') + (e && e.reason ? ' · server: ' + e.reason : '')) // server close reason names the provider failure
  }
  function stop() {
    if (stopped) return
    stopped = true
    cleanupAudio()
    if (!ws) return // ticket fetch still pending: async connect checks stopped and finishes with lastPartial
    try {
      if (ws.readyState === 1) { ws.send(JSON.stringify({ type: 'endStream' })); endSent = true; endTimer = setTimeout(() => { if (!done) { cleanupAudio(); try { ws.close() } catch { /* gone */ } finish(onFinal, lastPartial || '') } }, 8000) }
      else { try { ws.close() } catch { /* already gone */ } if (!done) finish(onFinal, lastPartial || '') }
    } catch { finish(onFinal, lastPartial || '') }
  }
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { fail('Could not start the microphone'); return stop }
  ;(async () => {
    let ticket = ''
    try { ticket = await asrTicket({ provider: 'meta', lang: metaAsrStored('offidia:stt-lang') || 'bn-IN' }) } catch (e) {
      if (stopped) finish(onFinal, lastPartial || '')
      else fail(asrTicketFailText(e, 'Voice connection failed'))
      return
    }
    if (stopped) { finish(onFinal, lastPartial || ''); return }
    if (!ticket) { fail('Voice connection failed'); return }
    const Ctor = window.__metaAsrWS || window.WebSocket
    try { ws = new Ctor(mongoWsUrl('/api/asr/meta?ticket=' + encodeURIComponent(ticket))) } catch (e) { fail(e.message); return }
    ws.onopen = () => { if (stopped) { try { ws.close() } catch { /* already gone */ } return } /* server injects handshake upstream */ }
    ws.onmessage = onmessage
    ws.onclose = onclose
    ws.onerror = () => { if (!done && !endSent) fail('Voice connection failed') }
    navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }).then((s) => {
      stream = s
      if (stopped) { cleanupAudio(); return }
      const ACtor = window.AudioContext || window.webkitAudioContext
      ctx = new ACtor()
      if (ctx.resume) { try { void ctx.resume() } catch { /* shows as silence */ } }
      maxQueue = Math.max(1, Math.round(ctx.sampleRate / 4096) * 5) // ~5s pre-ack buffer, slow handshake keeps first words
      src = ctx.createMediaStreamSource(s)
      sp = ctx.createScriptProcessor(4096, 1, 1)
      gain = ctx.createGain()
      gain.gain.value = 0
      sp.onaudioprocess = (e) => {
        if (stopped) return
        const ch = e.inputBuffer.getChannelData(0)
        if (onLevel) onLevel(asrLevel(ch))
        const down = metaDownsample(ch, ctx.sampleRate, 24000)
        pump(metaToInt16(down).buffer)
      }
      src.connect(sp); sp.connect(gain); gain.connect(ctx.destination)
    }).catch((e) => fail(e && e.message ? e.message : 'Could not start the microphone'))
  })()
  return stop
}
