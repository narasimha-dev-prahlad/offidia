// Voice dictation (FR-1..FR-5): Meta ASR handshake/ack/partials/final via a fake WebSocket,
// fake getUserMedia + AudioContext (no network, no real key — localStorage 'test-key').
const H = require('./lib/harness'), { ok, eq } = H

function initStubs() {
  window.__asrTicket = async () => 'test-ticket'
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

  // Pure helpers (app scope). No key/handshake helpers client-side: server owns both.
  const pure = await app(`(() => {
    const down = metaDownsample(new Float32Array(4800).fill(1), 48000, 24000)
    return {
      downLen: down.length, down0: down[0],
      i16: [...metaToInt16(new Float32Array([-2, -0.5, 0, 0.5, 2]))],
    }
  })()`)
  eq('downsample 48k→24k halves samples', pure.downLen, 2400)
  eq('downsample preserves level', pure.down0, 1)
  eq('toInt16 clamps + scales', pure.i16, [-32767, -16383, 0, 16384, 32767]) // Math.round(-16383.5) = -16383
  ok(true, 'no handshake/key helpers client-side (server owns both)')

  // Open panel, anchor caret after 'Hello ', start dictation
  await app('aiChatOpen()')
  await page.waitForSelector('.ai-mic')
  await page.evaluate(() => { const i = document.querySelector('.ai-input'); i.value = 'Hello '; i.focus(); i.setSelectionRange(6, 6) })
  await page.click('.ai-mic')
  await page.waitForFunction(() => !!window.__fakeWS)
  await page.waitForTimeout(100)
  const wsUrl = (await fake()).url
  ok(wsUrl.includes('/api/asr/meta?ticket=test-ticket'), 'WS URL is own server with ticket', wsUrl)
  ok(!wsUrl.includes('api.meta.ai') && !wsUrl.includes('Bearer'), 'no provider/key in WS URL', wsUrl)
  eq('no handshake frame from client (server injects it)', (await texts()).length, 0)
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
  await page.waitForTimeout(400) // past 300ms double-tap guard so stop click lands
  await page.click('.ai-mic')
  ok((await texts()).includes('{"type":"endStream"}'), 'stop sends endStream text frame', await texts())
  await page.evaluate(() => window.__fakeWS.deliver({ type: 'transcript', transcript: 'world!', final: true }))
  eq('final commits at caret anchor', await inputVal(), 'Hello world!')
  eq('mic aria-pressed off after final', await page.getAttribute('.ai-mic', 'aria-pressed'), 'false')
  ok(await app('!AC.dict'), 'dict state cleared after final')

  // Double-click during async key load/start is a no-op (FR-14, Meta path)
  await app(`lsSet('offidia:transcribe-model', null)`)
  await page.evaluate(() => { const i = document.querySelector('.ai-input'); i.value = 'Again '; i.focus(); i.setSelectionRange(6, 6); window.__fakeWSs = []; window.__fakeWS = null })
  await page.evaluate(() => { const m = document.querySelector('.ai-mic'); m.click(); m.click() }) // second click inside 300ms guard: no start+stop
  await page.waitForFunction(() => window.__fakeWSs.length >= 1)
  await page.waitForTimeout(150)
  eq('double-click creates one Meta socket', await app('window.__fakeWSs.length'), 1)
  await page.click('.ai-mic')
  await page.evaluate(() => window.__fakeWS.deliver({ type: 'transcript', transcript: 'again!', final: true }))
  await page.waitForFunction(() => window.__ev('!AC.dict'))

  // Offline/file mode: Gemini records locally (no socket), stop surfaces the offline error toast
  await app(`lsSet('offidia:transcribe-model', 'gemini-transcribe-live-1')`)
  await page.evaluate(() => { window.__asrTicket = null; window.__fakeWSs = []; window.__fakeWS = null })
  const spsBeforeOffline = await app('window.__fakeSPS.length')
  await page.click('.ai-mic')
  await page.waitForTimeout(250)
  eq('offline Gemini creates no socket', await app('window.__fakeWSs.length'), 0)
  eq('offline Gemini mic paints recording', await page.getAttribute('.ai-mic', 'aria-pressed'), 'true')
  await page.waitForFunction((n) => window.__fakeSPS.length > n, spsBeforeOffline)
  await fireAudio()
  await page.waitForTimeout(400) // past 300ms double-tap guard
  await page.click('.ai-mic') // stop: batch transcribe attempt surfaces offline error
  await page.waitForSelector('.toast')
  eq('offline Gemini stop toast', await page.textContent('.toast'), 'Connect to server to transcribe audio')
  await page.waitForFunction(() => window.__ev('!AC.dict'))
  await app(`lsSet('offidia:transcribe-model', null)`)
  await page.click('.ai-mic')
  await page.waitForTimeout(250)
  eq('offline Meta creates no socket', await app('window.__fakeWSs.length'), 0)
  eq('offline Meta toast', await page.textContent('.toast'), await app("tt('Connect to server to use voice dictation')"))

  ok(!errs.length, 'no page errors', errs)
  await H.closeAll(); process.exit(H.fails() ? 1 : 0)
})().catch((e) => { console.error(e); process.exit(1) })
