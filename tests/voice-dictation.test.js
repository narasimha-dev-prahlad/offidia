// Voice dictation (FR-1..FR-5): Meta ASR handshake/ack/partials/final via a fake WebSocket,
// fake getUserMedia + AudioContext (no network, no real key — localStorage 'test-key').
const H = require('./lib/harness'), { ok, eq } = H

function initStubs() {
  try {
    if (localStorage.getItem('offidia:meta-asr-key') == null) localStorage.setItem('offidia:meta-asr-key', 'test-key')
  } catch {}
  window.__fakeSPS = []
  window.__fakeWS = null
  window.__fakeWSs = []
  class FakeWS {
    constructor(url) {
      this.url = url; this.sent = []; this.readyState = 1
      window.__fakeWS = this
      window.__fakeWSs = window.__fakeWSs || []
      window.__fakeWSs.push(this)
      setTimeout(() => { if (this.onopen) this.onopen() }, 0)
    }
    send(d) { this.sent.push(d) }
    close() { this.readyState = 3; if (this.onclose) this.onclose({ code: 1000 }) }
    deliver(o) { if (this.onmessage) this.onmessage({ data: JSON.stringify(o) }) }
  }
  window.__metaAsrWS = FakeWS
  const stream = { getTracks: () => [{ stop() {} }] }
  const gum = () => Promise.resolve(stream)
  try { Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia: gum }, configurable: true }) }
  catch { navigator.mediaDevices = { getUserMedia: gum } }
  class FakeAC {
    constructor() { this.sampleRate = 48000; this.destination = {} }
    resume() {}
    close() { return Promise.resolve() }
    createMediaStreamSource() { return { connect() {}, disconnect() {} } }
    createGain() { return { gain: { value: 1 }, connect() {}, disconnect() {} } }
    createScriptProcessor() { const n = { connect() {}, disconnect() {}, onaudioprocess: null }; window.__fakeSPS.push(n); return n }
  }
  window.AudioContext = FakeAC
}

;(async () => {
  const { page, errs } = await H.open({ kind: 'empty+hook', init: initStubs })
  const app = (src) => page.evaluate((s) => window.__ev(s), src)
  const fake = () => page.evaluate(() => window.__fakeWS)
  const texts = () => page.evaluate(() => window.__fakeWS.sent.filter((x) => typeof x === 'string'))
  const bins = () => page.evaluate(() => window.__fakeWS.sent.filter((x) => x instanceof ArrayBuffer).map((x) => x.byteLength))
  const inputVal = () => page.evaluate(() => document.querySelector('.ai-input').value)
  const fireAudio = () => page.evaluate(() => {
    const sp = window.__fakeSPS[window.__fakeSPS.length - 1]
    if (sp && sp.onaudioprocess) sp.onaudioprocess({ inputBuffer: { getChannelData: () => new Float32Array(4096).fill(0.5) } })
  })

  // Pure helpers (app scope). Key contract is memory-only now: seed memo directly.
  await app(`metaAsrSetKey('test-key')`)
  const pure = await app(`(() => {
    const down = metaDownsample(new Float32Array(4800).fill(1), 48000, 24000)
    return {
      downLen: down.length, down0: down[0],
      i16: [...metaToInt16(new Float32Array([-2, -0.5, 0, 0.5, 2]))],
      biasBn: metaAsrLanguageBias('bn-IN'), biasEn: metaAsrLanguageBias('en-IN'), biasGu: metaAsrLanguageBias('gu-IN'),
      hs: metaAsrHandshake('k'),
      keyless: isMetaAsrKeyless(),
    }
  })()`)
  eq('downsample 48k→24k halves samples', pure.downLen, 2400)
  eq('downsample preserves level', pure.down0, 1)
  eq('toInt16 clamps + scales', pure.i16, [-32767, -16383, 0, 16384, 32767]) // Math.round(-16383.5) = -16383
  eq('bias bn-IN → Bengali+English', pure.biasBn, ['Bengali', 'English'])
  eq('bias en-IN → English only', pure.biasEn, ['English'])
  eq('bias gu-IN → Gujarati+Bengali', pure.biasGu, ['Gujarati', 'Bengali'])
  eq('handshake model', pure.hs.model, 'muse-voice-transcribe-1.0')
  eq('handshake mode/partial/encoding', [pure.hs.mode, pure.hs.partialMode, pure.hs.audioEncoding, pure.hs.emitAudioProgress], ['PUSH_TO_TALK', 'CUMULATIVE', 'PCM_24KHZ', false])
  eq('handshake keywords', pure.hs.keywords, ['Offidia', 'Blinkit'])
  ok(pure.hs.authorization.accessToken === 'Bearer k', 'handshake auth Bearer', pure.hs.authorization)
  ok(!pure.keyless, 'test-key set → not keyless')

  // Open panel, anchor caret after 'Hello ', start dictation
  await app('aiChatOpen()')
  await page.waitForSelector('.ai-mic')
  await page.evaluate(() => { const i = document.querySelector('.ai-input'); i.value = 'Hello '; i.focus(); i.setSelectionRange(6, 6) })
  await page.click('.ai-mic')
  await page.waitForFunction(() => window.__fakeWS && window.__fakeWS.sent.length >= 1)
  await page.waitForTimeout(100)
  const hs = JSON.parse((await texts())[0])
  ok((await fake()).url.startsWith('wss://api.meta.ai/v1/asr/realtime?sessionId='), 'WS URL + sessionId', (await fake()).url)
  eq('wire handshake fields', [hs.model, hs.mode, hs.partialMode, hs.audioEncoding], ['muse-voice-transcribe-1.0', 'PUSH_TO_TALK', 'CUMULATIVE', 'PCM_24KHZ'])
  ok(hs.authorization.accessToken.startsWith('Bearer ') && !hs.authorization.accessToken.includes('__OFFIDIA_META_ASR_KEY__'), 'wire auth Bearer, not placeholder', hs.authorization.accessToken)
  ok(hs.authorization.accessToken === 'Bearer test-key', 'wire auth uses localStorage test-key')
  eq('wire aria-pressed on', await page.getAttribute('.ai-mic', 'aria-pressed'), 'true')
  eq('wire aria-label stop', await page.getAttribute('.ai-mic', 'aria-label'), 'Stop dictation')

  // Ack gating: audio before ack is queued, nothing binary sent
  await page.waitForFunction(() => window.__fakeSPS.length >= 1)
  await fireAudio()
  eq('no binary frames before ack', (await bins()).length, 0)
  await page.evaluate(() => window.__fakeWS.deliver({ sessionId: 'sess-1' }))
  await fireAudio()
  const b = await bins()
  ok(b.length >= 1 && b[0] === 4096, 'after ack: 4096-sample@48k frame → 2048 int16 samples (4096 bytes)', b)

  // Cumulative partials replace interim at caret; never auto-send
  await page.evaluate(() => window.__fakeWS.deliver({ type: 'transcript', transcript: 'wor', final: false }))
  eq('partial 1 in input', await inputVal(), 'Hello wor')
  await page.evaluate(() => window.__fakeWS.deliver({ type: 'transcript', transcript: 'world', final: false }))
  eq('partial 2 replaces interim', await inputVal(), 'Hello world')
  ok(await app("!AC.chat || !AC.chat.messages.some((m) => m.role === 'user')"), 'no auto-send: no user message created')
  ok(!(await page.$('.ai-u')), 'no auto-send: no user bubble')

  // Stop → endStream text frame; final commits; mic restored
  await page.click('.ai-mic')
  ok((await texts()).includes('{"type":"endStream"}'), 'stop sends endStream text frame', await texts())
  await page.evaluate(() => window.__fakeWS.deliver({ type: 'transcript', transcript: 'world!', final: true }))
  eq('final commits at caret anchor', await inputVal(), 'Hello world!')
  eq('mic aria-pressed off after final', await page.getAttribute('.ai-mic', 'aria-pressed'), 'false')
  ok(await app('!AC.dict'), 'dict state cleared after final')

  // Double-click during async key load/start is a no-op (FR-14, Meta path)
  await app(`lsSet('offidia:transcribe-model', null)`)
  await page.evaluate(() => { const i = document.querySelector('.ai-input'); i.value = 'Again '; i.focus(); i.setSelectionRange(6, 6); window.__fakeWSs = []; window.__fakeWS = null })
  await page.evaluate(() => { const m = document.querySelector('.ai-mic'); m.click(); m.click() })
  await page.waitForFunction(() => window.__fakeWSs.length >= 1)
  await page.waitForTimeout(150)
  eq('double-click creates one Meta socket', await app('window.__fakeWSs.length'), 1)
  await page.click('.ai-mic')
  await page.evaluate(() => window.__fakeWS.deliver({ type: 'transcript', transcript: 'again!', final: true }))
  await page.waitForFunction(() => window.__ev('!AC.dict'))

  // Keyless Gemini pref: Gemini toast verbatim, no Meta fallthrough, no socket (FR-9)
  await app(`geminiSaveKeys([])`)
  await app(`lsSet('offidia:transcribe-model', 'gemini-transcribe-live-1')`)
  await page.evaluate(() => { window.__fakeWSs = []; window.__fakeWS = null })
  await page.click('.ai-mic')
  await page.waitForTimeout(200)
  eq('keyless Gemini creates no Meta socket', await app('window.__fakeWSs.length'), 0)
  eq('keyless Gemini toast exact', await page.textContent('.toast'), await app("tt('Gemini API key not set. Add it in Settings.')"))
  await app(`lsSet('offidia:transcribe-model', null)`)

  // Keyless: remove key → isMetaAsrKeyless true, mic click toasts, no new socket
  const wsBefore = await app('1')
  await page.evaluate(() => { localStorage.removeItem('offidia:meta-asr-key'); window.__fakeWS = null })
  await app(`metaAsrSetKey('')`)
  ok(await app('isMetaAsrKeyless()'), 'key removed → keyless')
  await page.click('.ai-mic')
  await page.waitForTimeout(150)
  ok(await page.evaluate(() => !window.__fakeWS), 'keyless: no socket created')
  ok((await page.textContent('.toast')).includes('Voice key'), 'keyless toast explains', await page.textContent('.toast'))
  eq('keyless toast exact (en UI falls back to source)', await page.textContent('.toast'), await app("tt('Voice key not set. Add it in Settings.')"))
  void wsBefore

  ok(!errs.length, 'no page errors', errs)
  await H.closeAll(); process.exit(H.fails() ? 1 : 0)
})().catch((e) => { console.error(e); process.exit(1) })
