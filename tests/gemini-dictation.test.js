// Gemini batch dictation: record locally, transcribe whole clip on stop (server + browser mode),
// mode pref allowlist, browser temp-key custody, model advance on 429, keyless/error surfaces.
const H = require('./lib/harness'), { ok, eq } = H

function initStubs() {
  window.__fakeSPS = []
  window.__geminiWSs = [] // must stay empty: batch mic opens no Live socket
  window.__g = null
  window.__fetchCalls = []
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
  const start = (model) => app(`(() => {
    window.__g = { partials: [], final: null, error: null, stop: null }
    window.__g.stop = geminiAsrStart({ model: ${JSON.stringify(model)},
      onPartial: (t) => window.__g.partials.push(t),
      onFinal: (t) => { window.__g.final = t },
      onError: (m) => { window.__g.error = m } })
    return 'started'
  })()`)
  const fireAudio = () => page.evaluate(() => {
    const sp = window.__fakeSPS[window.__fakeSPS.length - 1]
    if (sp && sp.onaudioprocess) sp.onaudioprocess({ inputBuffer: { getChannelData: () => new Float32Array(4096).fill(0.5) } })
  })
  const recordStart = async (model) => {
    const before = await app('window.__fakeSPS.length')
    await start(model)
    await page.waitForFunction((n) => window.__fakeSPS.length > n, before)
    await fireAudio(); await fireAudio()
  }
  const stubServerText = (text) => app(`(() => {
    window.__monoCalls = []
    window.__stubMono = async (u, o) => { window.__monoCalls.push({ u: String(u), o }); if (window.__stubMonoErr) throw new Error(window.__stubMonoErr); return { text: ${JSON.stringify(text)} } }
    mongoFetch = window.__stubMono
    MONGO.on = true
    return typeof mongoFetch
  })()`)
  const sseResp = (t1, t2) => new Response('data: ' + JSON.stringify({ candidates: [{ content: { parts: [{ text: t1 }] } }] }) + '\n\ndata: ' + JSON.stringify({ candidates: [{ content: { parts: [{ text: t2 }] } }] }) + '\n\n', { headers: { 'Content-Type': 'text/event-stream' } })

  // Pure helpers: pref/mode allowlists, siblings, chains
  const pure = await app(`(() => ({
    prefBad: geminiTranscribePref('bogus'),
    prefAbsent: (() => { const v = geminiTranscribePref(); return ['meta', 'gemini-transcribe-1', 'gemini-3.5-transcribe', 'gemini-transcribe-live-1', 'gemini-3.5-transcribe-live'].includes(v) })(),
    liveFromBatch: geminiLiveSibling('gemini-transcribe-1'),
    batchFromLive: geminiBatchSibling('gemini-3.5-transcribe-live'),
    batchFromMeta: geminiBatchSibling('meta'),
    chain35Long: geminiBatchChain('gemini-3.5-transcribe', 4000),
    chain35Short: geminiBatchChain('gemini-3.5-transcribe', 10),
    modeDefault: geminiModePref(),
    modeBrowser: geminiModePref('browser'),
    modeBogus: geminiModePref('bogus-value'),
  }))()`)
  eq('invalid pref behaves as meta', pure.prefBad, 'meta')
  ok(pure.prefAbsent, 'absent pref is an allowlisted value (meta default)')
  eq('batch 1 still maps to Live sibling helper', pure.liveFromBatch, 'gemini-transcribe-live-1')
  eq('live 3.5 audio resolves to batch 3.5', pure.batchFromLive, 'gemini-3.5-transcribe')
  eq('meta audio defaults to Transcribe 1', pure.batchFromMeta, 'gemini-transcribe-1')
  eq('3.5 skipped for audio >3600s', pure.chain35Long, ['gemini-transcribe-1'])
  eq('3.5 kept for short audio', pure.chain35Short, ['gemini-3.5-transcribe', 'gemini-transcribe-1'])
  eq('mode absent defaults to server', pure.modeDefault, 'server')
  eq('mode browser read back', pure.modeBrowser, 'browser')
  eq('mode bogus falls back to server', pure.modeBogus, 'server')

  // Server mode: record -> stop -> POST whole WAV to own server -> final text once
  await app(`lsSet('offidia:gemini-mode', null)`)
  await stubServerText('hello batch')
  await recordStart('gemini-transcribe-1')
  await app('window.__g.stop()')
  await page.waitForFunction(() => window.__g.final === 'hello batch')
  eq('server mode final from batch text', await app('window.__g.final'), 'hello batch')
  eq('server mode partial paints final once', await app('window.__g.partials'), ['hello batch'])
  eq('batch mic opens no Live socket', await app('window.__geminiWSs.length'), 0)
  const mono0 = (await app('window.__monoCalls'))[0]
  ok(mono0 && mono0.u.includes('/api/asr/transcribe-audio'), 'server mode posts to transcribe-audio', JSON.stringify(mono0).slice(0, 200))
  eq('server mode mime is wav', mono0.o.json.mimeType, 'audio/wav')
  eq('server mode model is batch model', mono0.o.json.model, 'gemini-transcribe-1')
  ok(atob(mono0.o.json.data).startsWith('RIFF'), 'server mode payload is a WAV file')
  ok(mono0.o.json.durationSec > 0, 'server mode carries durationSec', mono0.o.json.durationSec)
  await app('window.__g.stop()') // double-stop: idempotent, no second transcribe call
  await page.waitForTimeout(200)
  eq('double-stop makes no second server call', (await app('window.__monoCalls')).length, 1)

  // Stop with no recorded audio: final '' and no transcribe call
  const callsBeforeEmpty = (await app('window.__monoCalls')).length
  await start('gemini-transcribe-1')
  await page.waitForTimeout(100)
  await app('window.__g.stop()')
  await page.waitForFunction(() => window.__g.final === '')
  eq('empty recording finalizes empty', await app('window.__g.final'), '')
  eq('empty recording never calls server', (await app('window.__monoCalls')).length, callsBeforeEmpty)

  // Server surfaces missing-key error verbatim
  await app(`window.__stubMonoErr = 'Gemini API key not set. Add it in Settings.'`)
  await recordStart('gemini-transcribe-1')
  await app('window.__g.stop()')
  await page.waitForFunction(() => !!window.__g.error)
  eq('missing key error reaches onError', await app('window.__g.error'), 'Gemini API key not set. Add it in Settings.')
  await app(`window.__stubMonoErr = null`)

  // Browser mode: temp key fetched from server, direct Google SSE call, key erased after
  await app(`lsSet('offidia:gemini-mode', 'browser')`)
  await app(`(() => {
    window.__keyFetches = 0
    window.__geminiKeyFetch = async (u) => { if (String(u).includes('/api/asr/gemini-key')) { window.__keyFetches++; return { key: 'temp-browser-key' } } return {} }
    window.__geminiFetch = async (url, o) => { window.__fetchCalls.push({ url: String(url), o }); return window.__nextResp() }
    window.__nextResp = () => findingsSse()
    return 'ok'
  })()`)
  await page.evaluate(() => { window.findingsSse = () => new Response('data: ' + JSON.stringify({ candidates: [{ content: { parts: [{ text: 'hello ' }] } }] }) + '\n\ndata: ' + JSON.stringify({ candidates: [{ content: { parts: [{ text: 'browser' }] } }] }) + '\n\n', { headers: { 'Content-Type': 'text/event-stream' } }) })
  await app(`window.__nextResp = () => window.findingsSse()`)
  await recordStart('gemini-transcribe-1')
  await app('window.__g.stop()')
  await page.waitForFunction(() => window.__g.final === 'hello browser')
  eq('browser mode final aggregates SSE text', await app('window.__g.final'), 'hello browser')
  eq('browser mode fetched temp key once', await app('window.__keyFetches'), 1)
  const fc0 = (await app('window.__fetchCalls'))[0]
  ok(fc0.url.startsWith('https://generativelanguage.googleapis.com/v1beta/models/gemini-transcribe-1:streamGenerateContent?alt=sse&key=temp-browser-key'), 'browser mode direct Google URL with temp key', fc0.url.slice(0, 160))
  const body0 = JSON.parse(fc0.o.body)
  eq('browser mode diarization on', body0.generationConfig.audioTranscriptionConfig.diarization, true)
  eq('browser mode wordTimestamp on', body0.generationConfig.audioTranscriptionConfig.wordTimestamp, true)
  eq('browser mode inline mime wav', body0.contents[0].parts[0].inlineData.mimeType, 'audio/wav')
  ok(atob(body0.contents[0].parts[0].inlineData.data).startsWith('RIFF'), 'browser mode payload is WAV')
  ok(!(await page.evaluate(() => JSON.stringify(localStorage))).includes('temp-browser-key'), 'temp key never stored in localStorage')
  eq('browser mode made no server transcribe call', (await app('window.__monoCalls')).length, callsBeforeEmpty + 1) // only the error-case call above added one

  // Browser mode advance: 429 on first model -> second model with same temp key
  await app(`(() => { let n = 0; window.__nextResp = () => (++n === 1 ? new Response('quota', { status: 429 }) : window.findingsSse()); window.__fetchCalls = []; return 'ok' })()`)
  await recordStart('gemini-transcribe-1')
  await app('window.__g.stop()')
  await page.waitForFunction(() => window.__g.final === 'hello browser')
  const advCalls = await app('window.__fetchCalls')
  eq('429 advances to second batch model', advCalls.length, 2)
  ok(advCalls[1].url.includes('gemini-3.5-transcribe:streamGenerateContent'), 'advance target is 3.5 batch model', advCalls[1].url.slice(0, 160))

  // Browser mode: 400 never advances (refused body), terminal error after one call
  await app(`(() => { window.__nextResp = () => new Response('bad request', { status: 400 }); window.__fetchCalls = []; return 'ok' })()`)
  await recordStart('gemini-transcribe-1')
  await app('window.__g.stop()')
  await page.waitForFunction(() => !!window.__g.error)
  eq('browser 400 terminal error', await app('window.__g.error'), 'gemini: http-400')
  eq('browser 400 makes exactly one call', (await app('window.__fetchCalls')).length, 1)

  // UI: panel mic in server mode paints on start, final text commits at caret, never auto-sends
  await app(`lsSet('offidia:gemini-mode', null)`)
  await stubServerText('ui hello')
  await app(`lsSet('offidia:transcribe-model', 'gemini-transcribe-live-1')`) // live pref resolves to batch sibling
  await app('aiChatOpen()')
  await page.waitForSelector('.ai-mic')
  await page.evaluate(() => { const i = document.querySelector('.ai-input'); i.value = 'Hi '; i.focus(); i.setSelectionRange(3, 3) })
  const spsBeforeUi = await app('window.__fakeSPS.length')
  await page.click('.ai-mic')
  eq('mic paints recording state at once', await page.getAttribute('.ai-mic', 'aria-pressed'), 'true')
  await page.waitForFunction((n) => window.__fakeSPS.length > n, spsBeforeUi)
  await fireAudio(); await fireAudio()
  await page.waitForTimeout(400) // past 300ms double-tap guard
  await page.click('.ai-mic')
  await page.waitForFunction(() => document.querySelector('.ai-input').value === 'Hi ui hello' && window.__ev('!AC.dict'))
  eq('UI final commits at caret', await page.evaluate(() => document.querySelector('.ai-input').value), 'Hi ui hello')
  eq('mic restored after final', await page.getAttribute('.ai-mic', 'aria-pressed'), 'false')
  ok(await app("!AC.chat || !AC.chat.messages.some((m) => m.role === 'user')"), 'no auto-send after batch final')

  ok(!errs.length, 'no page errors', errs)
  await H.closeAll(); process.exit(H.fails() ? 1 : 0)
})().catch((e) => { console.error(e); process.exit(1) })
