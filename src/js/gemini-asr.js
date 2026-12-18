// ---- Gemini batch transcription (mic dictation) ---------------------------------------------
// Mic records 16 kHz PCM locally first; on stop the whole clip goes to :streamGenerateContent
// (wordTimestamp + diarization, `?key=`, SSE chunks aggregated). Server mode (default) posts to
// /api/asr/transcribe-audio and the key never leaves the server. Browser mode (Settings toggle)
// fetches one temporary key from /api/asr/gemini-key, calls Google directly, then erases it.
// No Live WebSocket, no partials: final text fires once on stop. Never auto-sends.
const TRANSCRIBE_MODELS = ['meta', 'gemini-transcribe-1', 'gemini-3.5-transcribe', 'gemini-transcribe-live-1', 'gemini-3.5-transcribe-live']
const TRANSCRIBE_LIVE_MODELS = ['gemini-transcribe-live-1', 'gemini-3.5-transcribe-live']
const TRANSCRIBE_BATCH_MODELS = ['gemini-transcribe-1', 'gemini-3.5-transcribe']
const GEMINI_BATCH_PROMPT = 'Transcribe this audio verbatim in the language spoken. Output only the transcript text: no timestamps, no commentary, no translation. Preserve paragraphs.'
const GEMINI_MAX_SAMPLES = 16000 * 360 // 6 min cap: batch body limit + 3.5 model limit
/** Allowlist reader for offidia:transcribe-model pref; any other value behaves as meta. */
function geminiTranscribePref(v) {
  let val = v
  if (val === undefined) { try { val = lsGet('offidia:transcribe-model', 'meta') } catch { val = 'meta' } }
  return TRANSCRIBE_MODELS.includes(val) ? val : 'meta'
}
function transcribeModelPref(v) { return geminiTranscribePref(v) }
/** Allowlist reader for offidia:gemini-mode pref; 'server' (default) or 'browser'. */
function geminiModePref(v) {
  let val = v
  if (val === undefined) { try { val = lsGet('offidia:gemini-mode', 'server') } catch { val = 'server' } }
  return val === 'browser' ? 'browser' : 'server'
}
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
/** Aggregate transcript text from a :streamGenerateContent body (SSE data: lines or plain JSON). Mirror of server parser. */
function geminiSseText(raw) {
  const parts = (c) => (((c && c.content) || {}).parts || []).map((p) => p.text || '').join('')
  let text = ''
  if (/^data:/m.test(raw)) {
    for (const line of raw.split(/\r?\n/)) {
      const d = line.startsWith('data:') ? line.slice(5).trim() : ''
      if (!d || d === '[DONE]') continue
      try { const j = JSON.parse(d); const c = j && j.candidates && j.candidates[0]; if (c) text += parts(c) } catch { /* non-JSON keepalive */ }
    }
  } else {
    try { const j = JSON.parse(raw); const list = Array.isArray(j) ? j : [j]; for (const item of list) { const c = item && item.candidates && item.candidates[0]; if (c) text += parts(c) } } catch { text = '' }
  }
  return text.trim()
}
/** Transcribe one base64 audio clip. Server mode: own-server route. Browser mode: temp key fetched, used, erased. */
async function geminiTranscribeData({ data, mimeType, durationSec, model } = {}) {
  const chain = geminiBatchChain(model || geminiTranscribePref(), durationSec)
  const mime = mimeType || 'audio/webm'
  if (geminiModePref() === 'browser') {
    const keyFetch = window.__geminiKeyFetch || (typeof mongoApi === 'function' ? mongoApi : null)
    if (!keyFetch) throw new Error('Connect to server to transcribe audio')
    let tempKey = ''
    try {
      const r = await keyFetch('/api/asr/gemini-key')
      tempKey = String((r && r.key) || '')
      if (!tempKey) throw new Error('Gemini API key not set. Add it in Settings.')
      const doFetch = window.__geminiFetch || fetch
      let lastErr = 'Transcription failed'
      for (const m of chain) {
        let resp
        try {
          resp = await doFetch('https://generativelanguage.googleapis.com/v1beta/models/' + m + ':streamGenerateContent?alt=sse&key=' + encodeURIComponent(tempKey), {
            ...(typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? { signal: AbortSignal.timeout(120000) } : {}), // mirror server-mode 120s cap
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              contents: [{ role: 'user', parts: [{ inlineData: { mimeType: mime, data: String(data || '') } }, { text: GEMINI_BATCH_PROMPT }] }],
              generationConfig: { audioTranscriptionConfig: { wordTimestamp: true, diarization: true } },
            }),
          })
        } catch { lastErr = 'Transcription failed'; continue }
        if (resp.ok) {
          const text = geminiSseText(await resp.text().catch(() => ''))
          if (text) return text
          lastErr = 'empty'; continue
        }
        lastErr = 'gemini: http-' + resp.status
        if (resp.status !== 429 && resp.status !== 403) throw new Error(lastErr) // never advance on 400/other: no other model accepts this body
      }
      throw new Error(lastErr === 'empty' ? 'No speech heard. Try again.' : lastErr)
    } finally { tempKey = '' } // brief custody: variable dropped after the call, never stored
  }
  if (typeof mongoFetch !== 'function' || typeof MONGO === 'undefined' || !MONGO.on) throw new Error('Connect to server to transcribe audio')
  const r = await mongoFetch('/api/asr/transcribe-audio', { method: 'POST', json: { data: String(data || ''), mimeType: mime, durationSec: isFinite(durationSec) ? durationSec : 0, model: model || geminiTranscribePref() } }, 120000)
  const text = String((r && r.text) || '').trim()
  if (!text) throw new Error('empty')
  return text
}
/** Encode collected 16 kHz Int16 chunks as one WAV, base64. */
function geminiWavB64(chunks, totalSamples) {
  const bytes = new Uint8Array(44 + totalSamples * 2)
  const dv = new DataView(bytes.buffer)
  const wstr = (off, s) => { for (let i = 0; i < s.length; i++) bytes[off + i] = s.charCodeAt(i) }
  wstr(0, 'RIFF'); dv.setUint32(4, 36 + totalSamples * 2, true); wstr(8, 'WAVE'); wstr(12, 'fmt ')
  dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true)
  dv.setUint32(24, 16000, true); dv.setUint32(28, 32000, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true)
  wstr(36, 'data'); dv.setUint32(40, totalSamples * 2, true)
  let off = 44
  for (const c of chunks) { bytes.set(new Uint8Array(c.buffer, c.byteOffset, c.byteLength), off); off += c.byteLength }
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}
/**
 * Record one Gemini dictation clip, transcribe on stop.
 * Callbacks: onFinal(text) once or onError(message) once — exactly one terminal fires.
 * Returns stop() immediately. Mic stays painted while transcription runs (panel clears on terminal).
 */
function geminiAsrStart({ model, onPartial, onFinal, onError, onLevel } = {}) {
  model = geminiBatchSibling(model)
  let stream = null, ctx = null, src = null, sp = null, gain = null
  let chunks = [], totalSamples = 0
  let done = false, stopped = false
  const finish = (fn, arg) => {
    if (done) return
    done = true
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
    finish(onError, String(msg || 'Could not start the microphone'))
  }
  function stop() {
    if (stopped) return
    stopped = true
    cleanupAudio()
    if (done) return
    if (!totalSamples) { finish(onFinal, ''); return }
    const data = geminiWavB64(chunks, totalSamples)
    const durationSec = totalSamples / 16000
    chunks = []
    geminiTranscribeData({ data, mimeType: 'audio/wav', durationSec, model }).then((text) => {
      if (onPartial) onPartial(text)
      finish(onFinal, text)
    }).catch((e) => {
      const m = e && e.message ? String(e.message) : 'Transcription failed'
      finish(onError, m === 'empty' ? 'No speech heard. Try again.' : m)
    })
  }
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { fail('Could not start the microphone'); return stop }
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
      if (stopped || done) return
      const ch = e.inputBuffer.getChannelData(0)
      if (onLevel) onLevel(asrLevel(ch))
      const i16 = metaToInt16(metaDownsample(ch, ctx.sampleRate, 16000))
      if (totalSamples + i16.length <= GEMINI_MAX_SAMPLES) { chunks.push(i16); totalSamples += i16.length }
    }
    src.connect(sp); sp.connect(gain); gain.connect(ctx.destination)
  }).catch((e) => fail(e && e.message ? e.message : 'Could not start the microphone'))
  return stop
}
