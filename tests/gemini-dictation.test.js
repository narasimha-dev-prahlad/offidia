// Gemini Live dictation: setup shape, cumulative interim/final synthesis, empty-final
// preservation, pre-transcript chain advance, goAway same-slot reconnect flush-once, keyless toast.
const H = require('./lib/harness'), { ok, eq } = H

function initStubs() {
  window.__fakeSPS = []
  window.__geminiWSs = []
  window.__g = null
  class FakeWS {
    constructor(url) {
      this.url = url; this.sent = []; this.readyState = 1
      window.__geminiWSs.push(this)
      setTimeout(() => { if (this.onopen) this.onopen() }, 0)
    }
    send(d) { this.sent.push(d) }
    close(code) { this.readyState = 3; if (this.onclose) this.onclose({ code: code === undefined ? 1000 : code }) }
    deliver(o) { if (this.onmessage) this.onmessage({ data: JSON.stringify(o) }) }
  }
  window.__geminiAsrWS = FakeWS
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
  const wsAt = (i) => page.evaluate((n) => window.__geminiWSs[n], i)
  const start = (model, keys) => app(`(() => {
    window.__g = { partials: [], final: null, error: null, stop: null }
    window.__g.stop = geminiAsrStart({ model: ${JSON.stringify(model)}, keys: ${JSON.stringify(keys)},
      onPartial: (t) => window.__g.partials.push(t),
      onFinal: (t) => { window.__g.final = t },
      onError: (m) => { window.__g.error = m } })
    return 'started'
  })()`)
  const fireAudio = () => page.evaluate(() => {
    const sp = window.__fakeSPS[window.__fakeSPS.length - 1]
    if (sp && sp.onaudioprocess) sp.onaudioprocess({ inputBuffer: { getChannelData: () => new Float32Array(4096).fill(0.5) } })
  })
  const audioFrames = (i) => page.evaluate((n) => window.__geminiWSs[n].sent.filter((x) => typeof x === 'string' && x.includes('"audio":{"data"')).length, i)

  // Pure helpers: allowlist, siblings, chains
  const pure = await app(`(() => ({
    prefBad: geminiTranscribePref('bogus'),
    prefAbsent: (() => { const v = geminiTranscribePref(); return ['meta', 'gemini-transcribe-1', 'gemini-3.5-transcribe', 'gemini-transcribe-live-1', 'gemini-3.5-transcribe-live'].includes(v) })(),
    liveFromBatch: geminiLiveSibling('gemini-transcribe-1'),
    liveFrom35: geminiLiveSibling('gemini-3.5-transcribe'),
    liveFromLive: geminiLiveSibling('gemini-3.5-transcribe-live'),
    liveFromMeta: geminiLiveSibling('meta'),
    batchFromLive: geminiBatchSibling('gemini-3.5-transcribe-live'),
    batchFromMeta: geminiBatchSibling('meta'),
    chain35Long: geminiBatchChain('gemini-3.5-transcribe', 4000),
    chain35Short: geminiBatchChain('gemini-3.5-transcribe', 10),
    liveChain: geminiLiveChain('gemini-transcribe-1', ['k1', 'k2']).map((s) => s.model + '/' + (s.keyIndex + 1)),
  }))()`)
  eq('invalid pref behaves as meta', pure.prefBad, 'meta')
  ok(pure.prefAbsent, 'absent pref is an allowlisted value (meta default)')
  eq('batch 1 mic resolves to Live 1', pure.liveFromBatch, 'gemini-transcribe-live-1')
  eq('batch 3.5 mic resolves to Live 3.5', pure.liveFrom35, 'gemini-3.5-transcribe-live')
  eq('live resolves to itself on mic', pure.liveFromLive, 'gemini-3.5-transcribe-live')
  eq('meta has no live model', pure.liveFromMeta, '')
  eq('live 3.5 audio resolves to batch 3.5', pure.batchFromLive, 'gemini-3.5-transcribe')
  eq('meta audio defaults to Transcribe 1', pure.batchFromMeta, 'gemini-transcribe-1')
  eq('3.5 skipped for audio >3600s', pure.chain35Long, ['gemini-transcribe-1'])
  eq('3.5 kept for short audio', pure.chain35Short, ['gemini-3.5-transcribe', 'gemini-transcribe-1'])
  eq('live chain order model/key', pure.liveChain, ['gemini-transcribe-live-1/1', 'gemini-3.5-transcribe-live/1', 'gemini-transcribe-live-1/2', 'gemini-3.5-transcribe-live/2'])

  // Handshake + setup shape, no key in sent frames; audio gated until setupComplete, flushed once
  await start('gemini-transcribe-1', ['test-key-1', 'test-key-2'])
  await page.waitForFunction(() => window.__geminiWSs.length >= 1 && window.__geminiWSs[0].sent.length >= 1)
  const url0 = (await wsAt(0)).url
  ok(url0.startsWith('wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key='), 'live WS URL', url0)
  const setup0 = JSON.parse((await wsAt(0)).sent[0])
  eq('setup shape', setup0, { setup: { model: 'models/gemini-transcribe-live-1', generationConfig: { responseModalities: ['TEXT'] }, inputAudioTranscription: { languageCodes: [], mode: 'VERBATIM' } } })
  await page.waitForFunction(() => window.__fakeSPS.length >= 1)
  await fireAudio()
  eq('no audio frames before setupComplete', await audioFrames(0), 0)
  await page.evaluate(() => window.__geminiWSs[0].deliver({ setupComplete: {} }))
  eq('buffered audio flushed after setupComplete', await audioFrames(0), 1)
  const frame0 = JSON.parse((await wsAt(0)).sent.filter((x) => typeof x === 'string' && x.includes('"audio":{"data"'))[0])
  eq('audio mime 16k pcm', frame0.realtimeInput.audio.mimeType, 'audio/pcm;rate=16000')
  eq('4096@48k frame -> 1365 int16 samples at 16k (2730 bytes b64)', atob(frame0.realtimeInput.audio.data).length, 2730)
  ok(!(await wsAt(0)).sent.join('').includes('test-key'), 'no key in sent frames')

  // Cumulative synthesis: committed finals + interim; final segment clears interim (no duplication)
  await page.evaluate(() => window.__geminiWSs[0].deliver({ serverContent: { interimInputTranscription: { text: 'hello' } } }))
  await page.evaluate(() => window.__geminiWSs[0].deliver({ serverContent: { inputTranscription: { text: 'hello' } } }))
  await page.evaluate(() => window.__geminiWSs[0].deliver({ serverContent: { interimInputTranscription: { text: ' again' } } }))
  eq('cumulative partials committed+interim', await app('window.__g.partials'), ['hello', 'hello', 'hello again'])

  // Empty final preserves last cumulative through stop
  await page.evaluate(() => window.__geminiWSs[0].deliver({ serverContent: { interimInputTranscription: { text: ' keep' } } }))
  await page.evaluate(() => window.__geminiWSs[0].deliver({ serverContent: { inputTranscription: { text: '' } } }))
  await app('window.__g.stop()')
  ok((await wsAt(0)).sent.includes('{"realtimeInput":{"audioStreamEnd":true}}'), 'stop sends audioStreamEnd')
  await page.evaluate(() => window.__geminiWSs[0].close(1000)) // server close after stream end
  await page.waitForFunction(() => window.__g.final === 'hello keep')
  eq('empty final falls back to last cumulative', await app('window.__g.final'), 'hello keep')

  // Pre-transcript 1011 advances model (same key), then key (same resolved model)
  await start('gemini-transcribe-live-1', ['test-key-1', 'test-key-2'])
  await page.waitForFunction(() => window.__geminiWSs.length >= 2 && window.__geminiWSs[1].sent.length >= 1)
  await page.evaluate(() => window.__geminiWSs[1].close(1011))
  await page.waitForFunction(() => window.__geminiWSs.length >= 3 && window.__geminiWSs[2].sent.length >= 1)
  eq('1011 pre-transcript -> other live model', JSON.parse((await wsAt(2)).sent[0]).setup.model, 'models/gemini-3.5-transcribe-live')
  ok((await wsAt(2)).url.includes('test-key-1'), 'advance keeps key 1 first', (await wsAt(2)).url)
  await page.evaluate(() => window.__geminiWSs[2].close(1011))
  await page.waitForFunction(() => window.__geminiWSs.length >= 4 && window.__geminiWSs[3].sent.length >= 1)
  eq('second 1011 -> resolved model again', JSON.parse((await wsAt(3)).sent[0]).setup.model, 'models/gemini-transcribe-live-1')
  ok((await wsAt(3)).url.includes('test-key-2'), 'advance moves to key 2', (await wsAt(3)).url)
  await app('window.__g.stop()')
  await page.evaluate(() => window.__geminiWSs[3].close(1000))
  await page.waitForFunction(() => window.__g.final === '')

  // 1007 stops immediately, no advance
  await start('gemini-transcribe-live-1', ['test-key-1', 'test-key-2'])
  await page.waitForFunction(() => window.__geminiWSs.length >= 5 && window.__geminiWSs[4].sent.length >= 1)
  const before1007 = await app('window.__geminiWSs.length')
  await page.evaluate(() => window.__geminiWSs[4].close(1007))
  await page.waitForFunction(() => !!window.__g.error)
  eq('1007 creates no new socket', await app('window.__geminiWSs.length'), before1007)
  ok((await app('window.__g.error')).includes('1007'), '1007 error terminal', await app('window.__g.error'))

  // goAway reconnect: same slot, committed preserved, gap audio flushed exactly once after setupComplete
  await start('gemini-transcribe-live-1', ['test-key-1'])
  const gi = await app('window.__geminiWSs.length - 1')
  await page.waitForFunction((n) => window.__geminiWSs[n].sent.length >= 1, gi)
  await page.evaluate((n) => window.__geminiWSs[n].deliver({ setupComplete: {} }), gi)
  await page.evaluate((n) => window.__geminiWSs[n].deliver({ serverContent: { inputTranscription: { text: 'done ' } } }), gi)
  await fireAudio()
  eq('audio sent live on first socket', await audioFrames(gi), 1)
  await page.evaluate((n) => window.__geminiWSs[n].deliver({ serverContent: { goAway: { timeLeft: '5s' } } }), gi)
  await page.waitForFunction((n) => window.__geminiWSs.length > n + 1 && window.__geminiWSs[n + 1].sent.length >= 1, gi)
  eq('goAway reconnects same model', JSON.parse((await wsAt(gi + 1)).sent[0]).setup.model, 'models/gemini-transcribe-live-1')
  eq('goAway reconnects same key', (await wsAt(gi + 1)).url, (await wsAt(gi)).url)
  await fireAudio() // gap audio buffered on new socket
  eq('gap audio held until setupComplete', await audioFrames(gi + 1), 0)
  await page.evaluate((n) => window.__geminiWSs[n].deliver({ setupComplete: {} }), gi + 1)
  await page.evaluate((n) => window.__geminiWSs[n].deliver({ setupComplete: {} }), gi + 1)
  eq('gap audio flushed exactly once', await audioFrames(gi + 1), 1)
  await page.evaluate((n) => window.__geminiWSs[n].deliver({ serverContent: { interimInputTranscription: { text: 'next' } } }), gi + 1)
  eq('committed finals preserved across reconnect', (await app('window.__g.partials')).pop(), 'done next')

  // Stop during reconnect cancels pending reconnect
  await page.evaluate((n) => window.__geminiWSs[n].deliver({ serverContent: { goAway: { timeLeft: '5s' } } }), gi + 1)
  await page.waitForFunction((n) => window.__geminiWSs.length > n + 2 && window.__geminiWSs[n + 2].sent.length >= 1, gi)
  await app('window.__g.stop()')
  const afterStopCount = await app('window.__geminiWSs.length')
  await page.evaluate((n) => window.__geminiWSs[n].close(1000), afterStopCount - 1)
  await page.waitForFunction(() => window.__g.final === 'done next')
  eq('stop during reconnect creates no further socket', await app('window.__geminiWSs.length'), afterStopCount)

  // UI: keyless Gemini toast (no Meta fallthrough), then Gemini mic with starting guard
  await app(`geminiSaveKeys([])`)
  await app(`lsSet('offidia:transcribe-model', 'gemini-transcribe-live-1')`)
  await app('aiChatOpen()')
  await page.waitForSelector('.ai-mic')
  await page.evaluate(() => { const i = document.querySelector('.ai-input'); i.value = 'Hi '; i.focus(); i.setSelectionRange(3, 3) })
  const wsBeforeKeyless = await app('window.__geminiWSs.length')
  await page.click('.ai-mic')
  await page.waitForTimeout(200)
  eq('keyless Gemini toast', await page.textContent('.toast'), await app("tt('Gemini API key not set. Add it in Settings.')"))
  eq('keyless Gemini creates no socket', await app('window.__geminiWSs.length'), wsBeforeKeyless)

  await app(`geminiSaveKeys(['ui-key-1'])`)
  await page.evaluate(() => { const m = document.querySelector('.ai-mic'); m.click(); m.click() }) // double-click: starting guard no-op
  await page.waitForFunction((n) => window.__geminiWSs.length > n && window.__geminiWSs[n].sent.length >= 1, wsBeforeKeyless)
  await page.waitForTimeout(150)
  eq('double-click during start creates one socket', await app('window.__geminiWSs.length'), wsBeforeKeyless + 1)
  const uiWs = wsBeforeKeyless
  eq('UI batch pref mic uses live sibling', JSON.parse((await wsAt(uiWs)).sent[0]).setup.model, 'models/gemini-transcribe-live-1')
  await page.evaluate((n) => window.__geminiWSs[n].deliver({ setupComplete: {} }), uiWs)
  await page.evaluate((n) => window.__geminiWSs[n].deliver({ serverContent: { interimInputTranscription: { text: 'ui hello' } } }), uiWs)
  eq('UI cumulative paint replaces wholesale', await page.evaluate(() => document.querySelector('.ai-input').value), 'Hi ui hello')
  await page.click('.ai-mic')
  ok((await wsAt(uiWs)).sent.includes('{"realtimeInput":{"audioStreamEnd":true}}'), 'UI stop sends audioStreamEnd')
  await page.evaluate((n) => window.__geminiWSs[n].close(1000), uiWs)
  await page.waitForFunction(() => document.querySelector('.ai-input').value === 'Hi ui hello' && window.__ev('!AC.dict'))
  eq('UI final commits painted text', await page.evaluate(() => document.querySelector('.ai-input').value), 'Hi ui hello')

  ok(!errs.length, 'no page errors', errs)
  await H.closeAll(); process.exit(H.fails() ? 1 : 0)
})().catch((e) => { console.error(e); process.exit(1) })
